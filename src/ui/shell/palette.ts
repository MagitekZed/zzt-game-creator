/**
 * Command palette logic (UI-SPEC §16.2), pure: query parsing, fuzzy
 * matching and the item sources for every mode.
 *
 *   (none) / '>'  commands (+ settings toggles); empty input = recent commands
 *   '#'           boards            '@'  objects (whole world)
 *   ':'           labels (board)    '!'  problems
 *   '?'           help topics + Help commands     '='  go to cell "=12,7"
 *   '/'           elements ("Brush: Lion")
 *   go-to base mode (Ctrl+P): an unprefixed query searches boards, @objects and :labels together.
 */

import type { CommandRegistry, KeySpec } from '../../state/commands'
import type { RootState } from '../../state/store'
import type { KeymapPreset, LocateTarget, Screen, UiDiagnostic } from '../../state/types'
import type { World } from '../../core/model'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import { bstrToUnicode } from '../../core/cp437'
import { CATEGORY_CREATURE, CATEGORY_ITEM, CATEGORY_TERRAIN, E, ELEMENTS, isTextElement } from '../../core/elements'
import { boardPrograms } from '../../core/oop'
import { selectAllDiagnostics } from '../../state/selectors'
import { locateTargetFor } from '../../state/validation/locate'
import type { PageId } from '../help/topics'
import { helpSearchApi, loadHelpSearch } from './helpSearch'
import type { PaletteBaseMode } from './shellStore'

export type PaletteMode = 'commands' | 'goto' | 'boards' | 'objects' | 'labels' | 'problems' | 'help' | 'cell' | 'elements'

const PREFIX_MODES: Readonly<Record<string, PaletteMode>> = {
  '>': 'commands',
  '#': 'boards',
  '@': 'objects',
  ':': 'labels',
  '!': 'problems',
  '?': 'help',
  '=': 'cell',
  '/': 'elements',
}

export const MODE_HINTS: Readonly<Record<PaletteMode, string>> = {
  commands: 'Type a command or setting',
  goto: 'Go to a board, @object or :label',
  boards: 'Go to a board by number or title',
  objects: 'Go to an object by @name (whole world)',
  labels: 'Go to a :label on this board',
  problems: 'Go to a problem',
  help: 'Help topics',
  cell: 'Go to a cell: column, row (e.g. 12,7)',
  elements: 'Choose an element for the brush',
}

export interface ParsedQuery {
  readonly mode: PaletteMode
  /** The query without its prefix, trimmed. */
  readonly term: string
}

export function parseQuery(text: string, base: PaletteBaseMode = 'commands'): ParsedQuery {
  const first = text.charAt(0)
  const mode = PREFIX_MODES[first]
  if (mode) return { mode, term: text.slice(1).trim() }
  return { mode: base === 'goto' ? 'goto' : 'commands', term: text.trim() }
}

// ---------------------------------------------------------------------------
// Fuzzy matching
// ---------------------------------------------------------------------------

/**
 * Subsequence match score (higher is better), or -1 when `query` is not a
 * subsequence of `text` (case-insensitive). Bonuses for matches at word
 * starts, consecutive runs and a prefix match; an empty query scores 0.
 */
export function fuzzyScore(query: string, text: string): number {
  const q = query.toLowerCase().replace(/\s+/g, ' ').trim()
  if (q === '') return 0
  const t = text.toLowerCase()
  if (t.startsWith(q)) return 1000 - t.length
  const sub = t.indexOf(q)
  if (sub >= 0) return 800 - sub - t.length / 100
  let score = 0
  let ti = 0
  let prev = -2
  for (const ch of q) {
    if (ch === ' ') continue
    const found = t.indexOf(ch, ti)
    if (found < 0) return -1
    const wordStart = found === 0 || /[\s\-_.·:@#/(]/.test(t.charAt(found - 1))
    score += wordStart ? 12 : 1
    if (found === prev + 1) score += 6
    score -= Math.min(5, found - ti) * 0.5
    prev = found
    ti = found + 1
  }
  return score
}

/** Best score of the query against several texts (title wins ties). */
export function bestScore(query: string, texts: readonly string[]): number {
  let best = -1
  texts.forEach((t, i) => {
    const s = fuzzyScore(query, t)
    if (s >= 0) best = Math.max(best, i === 0 ? s : s * 0.8)
  })
  return best
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

export type PaletteAction =
  | { readonly type: 'command'; readonly id: string }
  | { readonly type: 'board'; readonly index: number }
  | { readonly type: 'locate'; readonly target: LocateTarget }
  | { readonly type: 'element'; readonly id: number }
  /** Open the Help drawer at a topic (view.openHelp). */
  | { readonly type: 'help'; readonly topic: string }
  | { readonly type: 'none' }

export type PaletteIcon = 'command' | 'board' | 'object' | 'label' | 'problem' | 'cell' | 'element' | 'help' | 'setting'

export interface PaletteItem {
  readonly key: string
  readonly title: string
  /** Secondary text (category / location), shown in --text-3. */
  readonly detail?: string
  readonly keys?: readonly KeySpec[]
  readonly icon: PaletteIcon
  /** Element glyph preview for '/' items. */
  readonly element?: number
  readonly checked?: boolean
  readonly disabled?: boolean
  readonly action: PaletteAction
  readonly score: number
}

export interface PaletteEnv {
  readonly registry: CommandRegistry
  readonly state: RootState
  readonly preset: KeymapPreset
  /** Recently run command ids, most recent first. */
  readonly recent: readonly string[]
}

const MAX_RESULTS = 60
/** "empty input shows 8 recent commands" (§16.2). */
export const RECENT_SHOWN = 8

function sortItems(items: PaletteItem[]): PaletteItem[] {
  return items.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, MAX_RESULTS)
}

function text(b: string): string {
  return bstrToUnicode(b)
}

/** Commands from the registry (palette !== false, enabled now). */
export function commandItems(env: PaletteEnv, term: string, filter?: (category: string) => boolean): PaletteItem[] {
  const { registry, preset } = env
  const out: PaletteItem[] = []
  const init = { source: 'palette' as const, preset }
  if (term === '' && filter === undefined) {
    for (const id of env.recent) {
      const cmd = registry.get(id)
      if (!cmd || cmd.palette === false || !registry.isEnabled(id, init)) continue
      out.push({
        key: `cmd:${id}`,
        title: cmd.title,
        detail: `Recent · ${cmd.category}`,
        keys: registry.keysFor(id, preset),
        icon: cmd.category === 'Settings' ? 'setting' : 'command',
        ...(cmd.checked ? { checked: registry.isChecked(id, init) } : {}),
        action: { type: 'command', id },
        score: 0,
      })
      if (out.length >= RECENT_SHOWN) break
    }
    return out
  }
  for (const cmd of registry.all()) {
    if (cmd.palette === false) continue
    if (filter && !filter(cmd.category)) continue
    if (!registry.isEnabled(cmd.id, init)) continue
    const score = term === '' ? 0 : bestScore(term, [cmd.title, `${cmd.category} ${cmd.title}`, ...(cmd.keywords ?? []), cmd.id])
    if (score < 0) continue
    out.push({
      key: `cmd:${cmd.id}`,
      title: cmd.title,
      detail: cmd.category,
      keys: registry.keysFor(cmd.id, preset),
      icon: cmd.category === 'Settings' ? 'setting' : cmd.category === 'Help' ? 'help' : 'command',
      ...(cmd.checked ? { checked: registry.isChecked(cmd.id, init) } : {}),
      action: { type: 'command', id: cmd.id },
      score,
    })
  }
  return sortItems(out)
}

/** '#' boards: digits match indices first, then titles. */
export function boardItems(world: World, term: string, current: number): PaletteItem[] {
  const out: PaletteItem[] = []
  const digits = /^\d+$/.test(term)
  world.boards.forEach((b, i) => {
    const title = text(b.title) || (i === 0 ? 'Title screen' : 'Untitled')
    const label = `${i} · ${title}`
    let score: number
    if (term === '') score = -i
    else if (digits) score = String(i) === term ? 2000 : String(i).startsWith(term) ? 1500 - i : bestScore(term, [title])
    else score = bestScore(term, [title, label])
    if (score < 0 && term !== '') return
    out.push({
      key: `board:${i}`,
      title: label,
      detail: i === 0 ? 'Title screen' : i === world.info.currentBoard ? 'Starting board' : i === current ? 'Current board' : 'Board',
      icon: 'board',
      action: { type: 'board', index: i },
      score,
    })
  })
  return term === '' ? out.slice(0, MAX_RESULTS) : sortItems(out)
}

/** '@' objects: every named object/scroll in the world. */
export function objectItems(world: World, term: string): PaletteItem[] {
  const out: PaletteItem[] = []
  world.boards.forEach((board, bi) => {
    if (board.parseError !== undefined) return
    for (const p of boardPrograms(board)) {
      if (p.statIndex === 0 || p.name === null || p.name === '') continue
      const name = `@${p.name.toLowerCase()}`
      const score = term === '' ? -bi : bestScore(term.replace(/^@/, ''), [p.name.toLowerCase(), name])
      // An empty term lists every object; the negative score only orders them by board.
      if (score < 0 && term !== '') continue
      const st = p.stat
      out.push({
        key: `obj:${bi}:${p.statIndex}`,
        title: name,
        detail: `Board ${bi} · ${text(board.title) || 'Untitled'} · (${st.x}, ${st.y})`,
        icon: 'object',
        action: { type: 'locate', target: { boardIndex: bi, x: st.x, y: st.y, statIndex: p.statIndex } },
        score,
      })
    }
  })
  return sortItems(out)
}

/** ':' labels: active labels of every program on one board. */
export function labelItems(world: World, boardIndex: number, term: string): PaletteItem[] {
  const board = world.boards[boardIndex]
  if (!board || board.parseError !== undefined) return []
  const out: PaletteItem[] = []
  for (const p of boardPrograms(board)) {
    // Bound objects share their owner's code: list each label once, at the owner.
    if (p.statIndex === 0 || p.owner !== p.statIndex) continue
    for (const l of p.program.labels) {
      if (l.name === '') continue
      const label = `:${l.name.toLowerCase()}`
      const score = term === '' ? 0 : bestScore(term.replace(/^:/, ''), [l.name.toLowerCase(), label])
      if (score < 0) continue
      const who = p.name ? `@${p.name.toLowerCase()}` : `stat ${p.statIndex}`
      out.push({
        key: `label:${boardIndex}:${p.statIndex}:${l.line}`,
        title: label,
        detail: `${who} · line ${l.line + 1}`,
        icon: 'label',
        action: {
          type: 'locate',
          target: { boardIndex, x: p.stat.x, y: p.stat.y, statIndex: p.statIndex, code: { statIndex: p.statIndex, line: l.line + 1, col: 1 } },
        },
        score,
      })
    }
  }
  return sortItems(out)
}

export interface CellQuery {
  readonly ok: boolean
  readonly x?: number
  readonly y?: number
  readonly message: string
}

/** '=12,7': column 1–60, row 1–25 (§16.2). Accepts "12,7", "12 7", "12;7". */
export function parseCellQuery(term: string): CellQuery {
  const t = term.trim()
  if (t === '') return { ok: false, message: `Type a column (1–${BOARD_WIDTH}) and a row (1–${BOARD_HEIGHT}), e.g. 12,7` }
  const m = /^(\d{1,3})\s*[,;\s]\s*(\d{1,3})$/.exec(t)
  if (!m) {
    if (/^\d{1,3}$/.test(t)) return { ok: false, message: `Now a comma and the row (1–${BOARD_HEIGHT})` }
    return { ok: false, message: 'Use column,row — e.g. 12,7' }
  }
  const x = Number(m[1])
  const y = Number(m[2])
  if (x < 1 || x > BOARD_WIDTH) return { ok: false, message: `Columns go from 1 to ${BOARD_WIDTH}` }
  if (y < 1 || y > BOARD_HEIGHT) return { ok: false, message: `Rows go from 1 to ${BOARD_HEIGHT}` }
  return { ok: true, x, y, message: `Go to (${x}, ${y})` }
}

export function cellItems(state: RootState, term: string): PaletteItem[] {
  const q = parseCellQuery(term)
  const bi = state.editor.boardIndex
  return [
    {
      key: 'cell',
      title: q.message,
      detail: q.ok ? `Board ${bi}` : undefined,
      icon: 'cell',
      disabled: !q.ok,
      action: q.ok && q.x !== undefined && q.y !== undefined ? { type: 'locate', target: { boardIndex: bi, x: q.x, y: q.y } } : { type: 'none' },
      score: 0,
    },
  ]
}

const LEVEL_ORDER: Readonly<Record<UiDiagnostic['level'], number>> = { blocker: 0, error: 1, warning: 2, tidy: 3, info: 4, style: 5 }

/** '!' problems. */
export function problemItems(state: RootState, term: string): PaletteItem[] {
  const out: PaletteItem[] = []
  for (const d of selectAllDiagnostics(state)) {
    const where = d.location.board !== undefined ? `Board ${d.location.board}${d.location.x !== undefined ? ` (${d.location.x}, ${d.location.y})` : ''}` : 'World'
    const score = term === '' ? -LEVEL_ORDER[d.level] : bestScore(term, [d.title, d.rule, where])
    // A bare '!' lists every problem, most severe first (the negative score is the order).
    if (score < 0 && term !== '') continue
    // The same target as the Problems drawer (codeRef.col is 0-based; the code reveal is 1-based).
    const target: LocateTarget | null = locateTargetFor(d, state.doc.world)
    out.push({
      key: `problem:${d.id}`,
      title: d.title,
      detail: `${d.level === 'tidy' ? 'Tidy-up' : d.level.charAt(0).toUpperCase() + d.level.slice(1)} · ${where}`,
      icon: 'problem',
      action: target ? { type: 'locate', target } : { type: 'command', id: 'problems.open' },
      score,
    })
  }
  return sortItems(out)
}

const CATEGORY_LABEL: Readonly<Record<number, string>> = { [CATEGORY_ITEM]: 'Items', [CATEGORY_CREATURE]: 'Creatures', [CATEGORY_TERRAIN]: 'Terrain' }

/** '/' elements: "Brush: Lion". Unsafe elements (message timer, monitor) only in Expert mode. */
export function elementItems(state: RootState, term: string): PaletteItem[] {
  const expert = state.prefs.experience === 'expert'
  const out: PaletteItem[] = []
  for (const def of ELEMENTS) {
    if (!def.defined || def.id > 53) continue
    if (!expert && (def.id === E.MESSAGE_TIMER || def.id === E.MONITOR)) continue
    const name = def.displayName
    const category = CATEGORY_LABEL[def.editorCategory] ?? (isTextElement(def.id) ? 'Text' : 'Other')
    const score = term === '' ? -def.id : bestScore(term, [name, def.name, category])
    // A bare '/' lists every element in id order.
    if (score < 0 && term !== '') continue
    out.push({
      key: `el:${def.id}`,
      title: `Brush: ${name}`,
      detail: category,
      icon: 'element',
      element: def.id,
      action: { type: 'element', id: def.id },
      score,
    })
  }
  return sortItems(out)
}

/** The help pages a bare '?' lists, in the Help drawer's order (§18.1). */
const HELP_HOME_PAGES: readonly PageId[] = ['start', 'tools', 'keys', 'elements', 'oop:tutorial', 'oop:reference', 'oop:commands', 'limits', 'quirks', 'rules', 'glossary', 'about']

/** Help topics rank between strong command matches (prefix/substring, 780+) and loose ones. */
const HELP_TOPIC_BASE = 700

/**
 * '?' help topics (UI-SPEC §16): help pages and their sections, searched
 * like the Help drawer's own search; running one opens the Help drawer
 * there. The Help commands (Restart tutorial, Keyboard shortcuts, …) are
 * listed too. A bare '?' lists the Help commands and the main pages.
 */
export function helpItems(env: PaletteEnv, term: string): PaletteItem[] {
  const commands = commandItems(env, term, (c) => c === 'Help')
  // The help search is a separate chunk (q-2): until it has loaded, only the Help commands are listed.
  const help = helpSearchApi()
  if (!help) {
    void loadHelpSearch().catch(() => undefined)
    return commands
  }
  if (term === '') {
    const pages: PaletteItem[] = HELP_HOME_PAGES.map((id, i) => ({
      key: `help:page:${id}`,
      title: help.pageTitle(id),
      detail: 'Help',
      icon: 'help',
      action: { type: 'help', topic: id },
      score: -1 - i,
    }))
    return [...commands, ...pages]
  }
  const topics: PaletteItem[] = help.search(term, MAX_RESULTS).map((hit, i) => ({
    key: `help:${i}:${hit.topic}`,
    title: hit.title,
    detail: hit.section,
    icon: 'help',
    action: { type: 'help', topic: hit.topic },
    // searchHelp is already best first; keep its order.
    score: HELP_TOPIC_BASE + hit.score - i / 1000,
  }))
  return sortItems([...commands, ...topics])
}

/** Every item for a query in a base mode. */
export function paletteItems(env: PaletteEnv, query: string, base: PaletteBaseMode): { mode: PaletteMode; items: PaletteItem[] } {
  const { mode, term } = parseQuery(query, base)
  const s = env.state
  // Home (xp-4): no world is open, so only commands (the registry disables editor ones there) and help topics.
  if (!worldModeAvailable(mode, s.view.screen)) return { mode, items: [] }
  switch (mode) {
    case 'commands':
      return { mode, items: commandItems(env, term) }
    case 'help':
      return { mode, items: helpItems(env, term) }
    case 'boards':
      return { mode, items: boardItems(s.doc.world, term, s.editor.boardIndex) }
    case 'objects':
      return { mode, items: objectItems(s.doc.world, term) }
    case 'labels':
      return { mode, items: labelItems(s.doc.world, s.editor.boardIndex, term) }
    case 'problems':
      return { mode, items: problemItems(s, term) }
    case 'cell':
      return { mode, items: cellItems(s, term) }
    case 'elements':
      return { mode, items: elementItems(s, term) }
    case 'goto': {
      const items = [
        ...boardItems(s.doc.world, term, s.editor.boardIndex),
        ...(term === '' ? [] : objectItems(s.doc.world, term)),
        ...(term === '' ? [] : labelItems(s.doc.world, s.editor.boardIndex, term)),
      ]
      return { mode, items: term === '' ? items : sortItems(items) }
    }
  }
}

/** Whether a palette mode applies on a screen: the world's boards, objects, labels, problems, cells and elements only in the editor. */
export function worldModeAvailable(mode: PaletteMode, screen: Screen): boolean {
  return screen === 'editor' || mode === 'commands' || mode === 'help'
}

/** "No commands match 'xyz'." and friends (§19). */
export function emptyMessage(mode: PaletteMode, term: string, screen: Screen = 'editor'): string {
  if (!worldModeAvailable(mode, screen)) return 'Open a world first: there is nothing to search here on Home.'
  const q = term === '' ? '' : ` match '${term}'`
  switch (mode) {
    case 'commands':
      return term === '' ? 'No recent commands yet. Type to search every command.' : `No commands${q}.`
    case 'help':
      return term === '' ? 'Type to search help topics.' : `No help topics${q}.`
    case 'boards':
      return `No boards${q}.`
    case 'objects':
      return term === '' ? 'No named objects in this world yet.' : `No objects${q}.`
    case 'labels':
      return term === '' ? 'No labels on this board.' : `No labels${q} on this board.`
    case 'problems':
      return term === '' ? 'No problems. ZZT will load this world.' : `No problems${q}.`
    case 'elements':
      return `No elements${q}.`
    case 'goto':
      return `Nothing${q}.`
    case 'cell':
      return ''
  }
}
