/**
 * Cell descriptions for the hover readout (UI-SPEC §5.4), the hover card
 * (§5.5) and the screen-reader live region (§23). Pure functions of the
 * world: they read the model and core element definitions and never
 * re-implement engine rules.
 *
 *   12,7  Lion  $0C Red on black  Stat 14 · Cyc 2 · Int 5  Under Empty $00
 *
 * WP1's StatusBar can import `describeCell` + `readoutParts` / `formatReadout`
 * from src/ui/board.
 */

import type { Board, World } from '../../core/model'
import { tileIndex } from '../../core/model'
import { E, getElement, isDefinedElement, isTextElement, textElementAttr, elementUsesStat } from '../../core/elements'
import { bstrToUnicode } from '../../core/cp437'
import { statIndexAt, programName } from '../../state/slices/editor'

/** UI-SPEC §3.2 display names of the 16 EGA colours (9–15 match the ZZT-OOP words). */
export const EGA_COLOUR_NAMES: readonly string[] = Object.freeze([
  'Black',
  'Dark blue',
  'Dark green',
  'Dark cyan',
  'Dark red',
  'Dark purple',
  'Brown',
  'Light grey',
  'Dark grey',
  'Blue',
  'Green',
  'Cyan',
  'Red',
  'Purple',
  'Yellow',
  'White',
])

export function hex2(n: number): string {
  return `$${(n & 0xff).toString(16).toUpperCase().padStart(2, '0')}`
}

/** "Red on black", "White on dark blue blink" (§5.4: blinking colours end with "blink"). */
export function colourName(attr: number): string {
  const a = attr & 0xff
  const fg = EGA_COLOUR_NAMES[a & 15]
  const bg = EGA_COLOUR_NAMES[(a >> 4) & 7].toLowerCase()
  return `${fg} on ${bg}${a & 0x80 ? ' blink' : ''}`
}

/** Short label of an element prompt name ("Intelligence?" → "Int"). */
export function paramLabel(promptName: string): string {
  const clean = promptName.replace(/;.*$/, '').replace(/[?:]/g, '').trim()
  const known: Readonly<Record<string, string>> = {
    intelligence: 'Int',
    sensitivity: 'Sens',
    'resting time': 'Rest',
    'firing rate': 'Rate',
    duration: 'Dur',
    deviance: 'Dev',
    character: 'Char',
    speed: 'Speed',
    'movement speed': 'Speed',
    'duplication rate': 'Rate',
    'starting time': 'Start',
    period: 'Period',
  }
  const k = clean.toLowerCase()
  if (known[k]) return known[k]
  const first = clean.split(/\s+/)[0] ?? clean
  return first.length > 6 ? first.slice(0, 5) : first
}

export interface StatInfo {
  readonly index: number
  readonly cycle: number
  readonly p1: number
  readonly p2: number
  readonly p3: number
  readonly stepX: number
  readonly stepY: number
  /** Named parameters the element's prompts edit ("Int 5"). */
  readonly params: readonly { readonly label: string; readonly value: string }[]
  readonly underElement: number
  readonly underColour: number
  readonly underName: string
  /** Effective program (bind-aware), for objects and scrolls. */
  readonly codeBytes: number
  /** @name of the effective program ('' when none). */
  readonly name: string
  /** Bound to another stat's program (index), 0 = own code. */
  readonly boundTo: number
  /** Number of stats stacked on this cell (> 1 is invalid). */
  readonly stacked: number
}

export interface CellInfo {
  readonly x: number
  readonly y: number
  readonly element: number
  readonly elementName: string
  readonly colour: number
  /** Attribute the tile is drawn with (text elements: the fixed text attribute). */
  readonly drawAttr: number
  readonly isText: boolean
  /** Text elements: the character (colour byte). */
  readonly char?: number
  /** Empty with a colour other than $00/$0F (§5.4 "hidden colour"). */
  readonly hiddenColour: boolean
  readonly stat?: StatInfo
  readonly passage?: { readonly dest: number; readonly destTitle: string; readonly missing: boolean }
  /** Why the cell is invalid (element > 53, statted element without stat, stacked stats), or ''. */
  readonly invalid: string
}

const DIR_ARROWS: Readonly<Record<string, string>> = { '0,-1': '↑', '0,1': '↓', '-1,0': '←', '1,0': '→', '0,0': 'idle' }

function effectiveCode(board: Board, index: number): string {
  const s = board.stats[index]
  if (!s) return ''
  let k = index
  const seen = new Set<number>()
  while (board.stats[k] && board.stats[k].bindIndex > 0 && board.stats[k].bindIndex < board.stats.length && !seen.has(k)) {
    seen.add(k)
    k = board.stats[k].bindIndex
  }
  return board.stats[k]?.code ?? ''
}

/** The @name of a stat's effective program (bind-aware), '' when none. */
export function statName(board: Board, index: number): string {
  return programName(effectiveCode(board, index))
}

function boardTitle(world: World, i: number): string {
  const b = world.boards[i]
  return b ? bstrToUnicode(b.title).trim() : ''
}

/** Everything the readout, hover card and live region show for one cell; null outside the board. */
export function describeCell(world: World, boardIndex: number, x: number, y: number): CellInfo | null {
  const board = world.boards[boardIndex]
  const i = tileIndex(x, y)
  if (!board || i < 0) return null
  const element = board.elements[i]
  const colour = board.colors[i]
  const def = getElement(element)
  const text = isTextElement(element)
  const si = statIndexAt(board, x, y)
  let stacked = 0
  for (const s of board.stats) if (s.x === x && s.y === y) stacked++
  let stat: StatInfo | undefined
  if (si >= 0) {
    const s = board.stats[si]
    const params: { label: string; value: string }[] = []
    if (si > 0) {
      if (def.param1Name) {
        const isChar = /^character/i.test(def.param1Name)
        params.push({ label: paramLabel(def.param1Name), value: isChar ? charLabel(s.p1) : String(s.p1) })
      }
      if (def.param2Name) params.push({ label: paramLabel(def.param2Name), value: String(def.paramBulletTypeName ? s.p2 & 0x7f : s.p2) })
      if (def.paramBulletTypeName) params.push({ label: 'Shoots', value: s.p2 & 0x80 ? 'stars' : 'bullets' })
      if (def.paramDirName) params.push({ label: 'Dir', value: DIR_ARROWS[`${Math.sign(s.stepX)},${Math.sign(s.stepY)}`] ?? `${s.stepX},${s.stepY}` })
    }
    const code = effectiveCode(board, si)
    stat = {
      index: si,
      cycle: s.cycle,
      p1: s.p1,
      p2: s.p2,
      p3: s.p3,
      stepX: s.stepX,
      stepY: s.stepY,
      params,
      underElement: s.underElement,
      underColour: s.underColor,
      underName: getElement(s.underElement).displayName,
      codeBytes: code.length,
      name: programName(code),
      boundTo: s.bindIndex,
      stacked,
    }
  }
  let passage: CellInfo['passage']
  if (element === E.PASSAGE && stat) {
    const dest = stat.p3
    passage = { dest, destTitle: boardTitle(world, dest), missing: dest >= world.boards.length }
  }
  let invalid = ''
  if (!isDefinedElement(element)) invalid = `Element ${element} doesn't exist in ZZT 3.2`
  else if (elementUsesStat(element) && si < 0) invalid = `${def.displayName} without its stat`
  else if (stacked > 1) invalid = `${stacked} stats on one cell`
  return {
    x,
    y,
    element,
    elementName: def.displayName,
    colour,
    drawAttr: text ? textElementAttr(element) : element === E.EMPTY ? 0x0f : colour,
    isText: text,
    ...(text ? { char: colour } : {}),
    hiddenColour: element === E.EMPTY && colour !== 0x00 && colour !== 0x0f,
    ...(stat ? { stat } : {}),
    ...(passage ? { passage } : {}),
    invalid,
  }
}

/** One readout field; `drop` is the order fields disappear in when the StatusBar is narrow (1 first). */
export interface ReadoutPart {
  readonly key: 'pos' | 'element' | 'colour' | 'extra' | 'stat' | 'cycle' | 'params' | 'under' | 'invalid'
  readonly text: string
  /** 0 = always shown; higher numbers drop first (Under → params → cycle, §5.4). */
  readonly drop: number
}

export interface ReadoutOptions {
  /** Expert shows hex values (Basic hides hex but never the meaning, §23). */
  readonly expert?: boolean
}

function charLabel(c: number): string {
  const glyph = bstrToUnicode(String.fromCharCode(c & 0xff))
  return `'${glyph}' (${c & 0xff})`
}

/** The readout split into fields (§5.4). */
export function readoutParts(info: CellInfo, opts: ReadoutOptions = {}): ReadoutPart[] {
  const hex = opts.expert === true
  const parts: ReadoutPart[] = [{ key: 'pos', text: `${info.x},${info.y}`, drop: 0 }]
  if (info.isText) {
    const textName = colourName(info.drawAttr).replace(/ blink$/, '').toLowerCase()
    parts.push({ key: 'element', text: `Text ${textName}`, drop: 0 })
    parts.push({ key: 'extra', text: charLabel(info.char ?? 0), drop: 0 })
  } else if (info.element === E.EMPTY) {
    parts.push({ key: 'element', text: 'Empty', drop: 0 })
    if (info.hiddenColour) parts.push({ key: 'extra', text: `hidden colour ${hex ? hex2(info.colour) : colourName(info.colour)}`, drop: 0 })
  } else {
    parts.push({ key: 'element', text: info.elementName, drop: 0 })
    parts.push({ key: 'colour', text: `${hex ? `${hex2(info.colour)} ` : ''}${colourName(info.colour)}`, drop: 0 })
  }
  const st = info.stat
  if (st && info.element !== E.PLAYER) {
    if (st.name || st.codeBytes > 0) {
      const name = st.name ? `@${st.name}` : 'program'
      parts.push({ key: 'extra', text: `${name} · ${st.codeBytes.toLocaleString('en-US')} B`, drop: 0 })
    }
    if (info.passage) {
      parts.push({ key: 'extra', text: `→ ${info.passage.dest}${info.passage.missing ? ' (missing)' : info.passage.destTitle ? ` ${info.passage.destTitle}` : ''}`, drop: 0 })
    }
    parts.push({ key: 'stat', text: `Stat ${st.index}`, drop: 0 })
    parts.push({ key: 'cycle', text: `Cyc ${st.cycle}`, drop: 1 })
    if (st.params.length) parts.push({ key: 'params', text: st.params.map((p) => `${p.label} ${p.value}`).join(' · '), drop: 2 })
    parts.push({ key: 'under', text: `Under ${st.underName}${hex ? ` ${hex2(st.underColour)}` : ''}`, drop: 3 })
  } else if (st && info.element === E.PLAYER && st.index > 0) {
    parts.push({ key: 'stat', text: `Stat ${st.index} (player clone)`, drop: 0 })
  }
  if (info.invalid) parts.push({ key: 'invalid', text: info.invalid, drop: 0 })
  return parts
}

/**
 * The readout as one line: fields separated by two spaces; stat fields and
 * extras (name, destination, character) joined with " · ".
 */
export function formatReadout(info: CellInfo, opts: ReadoutOptions = {}): string {
  const groups: string[][] = []
  let lastKind = ''
  for (const p of readoutParts(info, opts)) {
    const kind = p.key === 'stat' || p.key === 'cycle' || p.key === 'params' ? 'stat' : p.key
    const last = groups[groups.length - 1]
    if (last && (kind === 'extra' || (kind === 'stat' && lastKind === 'stat'))) last.push(p.text)
    else groups.push([p.text])
    if (kind !== 'extra') lastKind = kind
  }
  return groups.map((g) => g.join(' · ')).join('  ')
}

/** Screen-reader sentence for the keyboard-cursor tile (§23): "12, 7. Lion, red on black. Active tile 14." */
export function announceCell(info: CellInfo): string {
  const pos = `${info.x}, ${info.y}.`
  let what: string
  if (info.isText) what = `Text ${charLabel(info.char ?? 0)}, ${colourName(info.drawAttr).toLowerCase()}.`
  else if (info.element === E.EMPTY) what = 'Empty.'
  else what = `${info.elementName}, ${colourName(info.colour).toLowerCase()}.`
  const extra: string[] = []
  if (info.stat && info.element !== E.PLAYER) {
    extra.push(`Active tile ${info.stat.index}.`)
    if (info.stat.name) extra.push(`Named ${info.stat.name}.`)
  }
  if (info.passage) extra.push(`Leads to board ${info.passage.dest}.`)
  if (info.invalid) extra.push(`${info.invalid}.`)
  return [pos, what, ...extra].join(' ')
}
