/**
 * Find in world (UI-SPEC §2.1 BottomDrawer › Find, Ctrl+Shift+F): text in
 * code, @names, labels (active and zapped), flags (code uses and header
 * presets) and elements. Pure; every result can be located.
 *
 * Code is searched in each program once, at the stat that owns it (bound
 * copies share it); @names are listed per object, since bound objects keep
 * their own name lookups.
 */

import type { Board, World } from '../../core/model'
import { BOARD_HEIGHT, BOARD_WIDTH, MAX_ELEMENT, tileIndex } from '../../core/model'
import { bstrToUnicode } from '../../core/cp437'
import { ELEMENTS } from '../../core/elements'
import { analyzeCode, boardPrograms } from '../../core/oop'
import { tileGlyph } from '../../core/render'

export type FindKind = 'name' | 'label' | 'flag' | 'text' | 'element'

export const FIND_KINDS: readonly FindKind[] = Object.freeze(['text', 'name', 'label', 'flag', 'element'])

export const FIND_KIND_LABELS: Readonly<Record<FindKind, string>> = Object.freeze({
  text: 'Code text',
  name: '@names',
  label: 'Labels',
  flag: 'Flags',
  element: 'Elements',
})

export interface FindResult {
  readonly id: string
  readonly kind: FindKind
  /** null = the world header (preset flags). */
  readonly boardIndex: number | null
  readonly x?: number
  readonly y?: number
  /** The stat (for code: the stat that owns the program). */
  readonly statIndex?: number
  /** 1-based code line. */
  readonly line?: number
  /** 0-based offset in the line. */
  readonly col?: number
  /** Display text (Unicode). */
  readonly preview: string
  /** Highlighted range in `preview`. */
  readonly match: readonly [number, number]
  /** Short context ("#set", "zapped label", "Lion"). */
  readonly detail?: string
  /** Element results: the tile as the editor draws it. */
  readonly glyph?: { readonly char: number; readonly attr: number }
}

export interface FindQuery {
  readonly text: string
  /** Kinds to search (all when empty). */
  readonly kinds?: readonly FindKind[]
  readonly scope: 'board' | 'all'
  /** Current board (scope 'board'). */
  readonly boardIndex: number
  /** Maximum results (default 500). */
  readonly limit?: number
}

export interface FindOutput {
  readonly results: readonly FindResult[]
  readonly truncated: boolean
  readonly counts: Readonly<Record<FindKind, number>>
}

/** '@guard' searches names only, ':touch' labels only; otherwise everything. */
export function parseFindText(raw: string): { text: string; kind: FindKind | null } {
  const t = raw.trim()
  if (t.startsWith('@')) return { text: t.slice(1), kind: 'name' }
  if (t.startsWith(':')) return { text: t.slice(1), kind: 'label' }
  return { text: t, kind: null }
}

const PREVIEW_MAX = 140

/** Cuts a long line around [from, to), keeping the match visible. */
export function clipPreview(text: string, from: number, to: number): { preview: string; match: [number, number] } {
  if (text.length <= PREVIEW_MAX) return { preview: text, match: [from, to] }
  const start = Math.max(0, Math.min(from - 40, text.length - PREVIEW_MAX))
  const end = Math.min(text.length, start + PREVIEW_MAX)
  const pre = start > 0 ? '…' : ''
  const post = end < text.length ? '…' : ''
  return { preview: pre + text.slice(start, end) + post, match: [from - start + pre.length, Math.min(to, end) - start + pre.length] }
}

function emptyCounts(): Record<FindKind, number> {
  return { text: 0, name: 0, label: 0, flag: 0, element: 0 }
}

const KIND_RANK: Readonly<Record<FindKind, number>> = { name: 0, label: 1, flag: 2, text: 3, element: 4 }

function lineBounds(code: string): number[] {
  const starts = [0]
  for (let i = 0; i < code.length; i++) if (code.charCodeAt(i) === 0x0d) starts.push(i + 1)
  return starts
}

function lineOf(starts: readonly number[], offset: number): number {
  let lo = 0
  let hi = starts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (starts[mid] <= offset) lo = mid
    else hi = mid - 1
  }
  return lo
}

function lineString(code: string, starts: readonly number[], line: number): string {
  const from = starts[line] ?? code.length
  const next = starts[line + 1]
  return bstrToUnicode(code.slice(from, next === undefined ? code.length : next - 1))
}

class Collector {
  readonly results: FindResult[] = []
  readonly counts = emptyCounts()
  truncated = false
  constructor(private readonly limit: number) {}
  add(r: FindResult): boolean {
    this.counts[r.kind]++
    if (this.results.length >= this.limit) {
      this.truncated = true
      return false
    }
    this.results.push(r)
    return true
  }
}

function searchBoardCode(board: Board, bi: number, needle: string, kinds: ReadonlySet<FindKind>, out: Collector): void {
  const upper = needle.toUpperCase()
  const lower = needle.toLowerCase()
  for (const p of boardPrograms(board)) {
    const stat = p.stat
    // @names: every object whose lookup name matches (bound copies included).
    if (kinds.has('name') && p.name !== null && p.name !== '' && p.code.length > 0 && p.name.toUpperCase().includes(upper)) {
      const first = lineString(p.code, lineBounds(p.code), 0)
      const at = first.toLowerCase().indexOf(lower)
      const c = clipPreview(first, Math.max(0, at), Math.max(0, at) + (at >= 0 ? needle.length : 0))
      out.add({ id: `name|${bi}|${p.statIndex}`, kind: 'name', boardIndex: bi, x: stat.x, y: stat.y, statIndex: p.statIndex, line: 1, col: Math.max(0, at), preview: c.preview, match: c.match, detail: p.owner !== p.statIndex ? `shares #${p.owner}'s code` : undefined })
    }
    if (p.owner !== p.statIndex || p.code.length === 0) continue
    const code = p.code
    const starts = lineBounds(code)
    const owner = board.stats[p.statIndex]
    const program = kinds.has('label') || kinds.has('flag') ? analyzeCode(code) : null
    if (program && kinds.has('label')) {
      for (const l of [...program.labels, ...program.comments.filter((c) => c.looksLikeLabel)]) {
        if (l.name === '' || !l.name.includes(upper)) continue
        const text = lineString(code, starts, l.line)
        const at = text.toUpperCase().indexOf(upper)
        const c = clipPreview(text, Math.max(0, at), Math.max(0, at) + needle.length)
        out.add({ id: `label|${bi}|${p.statIndex}|${l.line}`, kind: 'label', boardIndex: bi, x: owner.x, y: owner.y, statIndex: p.statIndex, line: l.line + 1, col: 0, preview: c.preview, match: c.match, detail: l.active ? 'label' : 'zapped label' })
      }
    }
    if (program && kinds.has('flag')) {
      for (const f of program.flags) {
        if (f.flag === '' || !f.flag.includes(upper)) continue
        const text = lineString(code, starts, f.line)
        const col = f.from - (starts[f.line] ?? 0)
        const at = text.toUpperCase().indexOf(upper, Math.max(0, col))
        const c = clipPreview(text, Math.max(0, at), Math.max(0, at) + needle.length)
        out.add({ id: `flag|${bi}|${p.statIndex}|${f.line}|${col}`, kind: 'flag', boardIndex: bi, x: owner.x, y: owner.y, statIndex: p.statIndex, line: f.line + 1, col, preview: c.preview, match: c.match, detail: f.use === 'set' ? '#set' : f.use === 'clear' ? '#clear' : '#if' })
      }
    }
    if (kinds.has('text')) {
      const unicode = bstrToUnicode(code).toLowerCase()
      let from = 0
      let lastLine = -1
      for (;;) {
        const at = unicode.indexOf(lower, from)
        if (at < 0) break
        from = at + Math.max(1, lower.length)
        const line = lineOf(starts, at)
        if (line === lastLine) continue
        lastLine = line
        const text = lineString(code, starts, line)
        const col = at - starts[line]
        const c = clipPreview(text, col, col + needle.length)
        if (!out.add({ id: `text|${bi}|${p.statIndex}|${line}`, kind: 'text', boardIndex: bi, x: owner.x, y: owner.y, statIndex: p.statIndex, line: line + 1, col, preview: c.preview, match: c.match })) break
      }
    }
  }
}

function searchBoardElements(board: Board, bi: number, ids: readonly number[], needle: string, out: Collector): void {
  if (ids.length === 0) return
  const lower = needle.trim().toLowerCase()
  const wanted = new Set(ids)
  for (let y = 1; y <= BOARD_HEIGHT; y++) {
    for (let x = 1; x <= BOARD_WIDTH; x++) {
      const el = board.elements[tileIndex(x, y)]
      if (!wanted.has(el)) continue
      const name = ELEMENTS[el]?.displayName ?? `Element ${el}`
      const g = tileGlyph(board, x, y)
      const at = name.toLowerCase().indexOf(lower)
      const match: [number, number] = at >= 0 ? [at, at + lower.length] : [0, 0]
      if (!out.add({ id: `element|${bi}|${x},${y}`, kind: 'element', boardIndex: bi, x, y, preview: name, match, glyph: { char: g.char, attr: g.attr } })) return
    }
  }
}

/** Elements whose name contains the text (2+ characters; never Empty, which is everywhere). */
export function elementsMatching(text: string): number[] {
  const t = text.trim().toLowerCase()
  if (t.length < 2) return []
  const out: number[] = []
  for (let id = 1; id <= MAX_ELEMENT; id++) {
    const def = ELEMENTS[id]
    if (!def || !def.defined) continue
    if (def.displayName.toLowerCase().includes(t)) out.push(id)
  }
  return out
}

export function findInWorld(world: World, q: FindQuery): FindOutput {
  const parsed = parseFindText(q.text)
  const needle = parsed.text
  const out = new Collector(q.limit ?? 500)
  if (needle === '') return { results: [], truncated: false, counts: out.counts }
  const kinds = new Set<FindKind>(parsed.kind ? [parsed.kind] : q.kinds && q.kinds.length > 0 ? q.kinds : FIND_KINDS)
  const boards = q.scope === 'board' ? [q.boardIndex] : world.boards.map((_, i) => i)
  const elementIds = kinds.has('element') ? elementsMatching(needle) : []

  // Header flags (world scope only): the 10 preset flag slots.
  if (kinds.has('flag') && q.scope === 'all') {
    const upper = needle.toUpperCase()
    world.info.flags.forEach((f, i) => {
      if (f === '' || !f.toUpperCase().includes(upper)) return
      const text = bstrToUnicode(f)
      const at = text.toUpperCase().indexOf(upper)
      out.add({ id: `flag|world|${i}`, kind: 'flag', boardIndex: null, preview: text, match: [at, at + needle.length], detail: 'set at start' })
    })
  }
  for (const bi of boards) {
    const board = world.boards[bi]
    if (!board || board.parseError !== undefined) continue
    searchBoardCode(board, bi, needle, kinds, out)
    searchBoardElements(board, bi, elementIds, needle, out)
  }
  const results = out.results
    .map((r, i) => ({ r, i }))
    .sort(
      (a, b) =>
        (a.r.boardIndex ?? -1) - (b.r.boardIndex ?? -1) ||
        KIND_RANK[a.r.kind] - KIND_RANK[b.r.kind] ||
        a.i - b.i,
    )
    .map((e) => e.r)
  return { results, truncated: out.truncated, counts: out.counts }
}
