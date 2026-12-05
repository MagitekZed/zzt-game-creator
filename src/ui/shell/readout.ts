/**
 * Hover / cursor readout text (UI-SPEC §5.4), pure:
 *
 *   12,7  Lion  [■] $0C Red on black  Stat 14 · Cyc 2 · Int 5  Under Empty $00
 *
 * Coordinates are 1-based like ZZT. Basic mode hides hex. The same text
 * (as one string) feeds the screen-reader live region (§23).
 */

import type { Board, World } from '../../core/model'
import { resolveCode, tileIndex } from '../../core/model'
import { CP437_TO_UNICODE, bstrToUnicode } from '../../core/cp437'
import { E, getElement, isTextElement, textElementAttr } from '../../core/elements'
import { programName } from '../../core/oop'

/** EGA colour names (§3.2); 9–15 match ZZT-OOP. */
export const EGA_NAMES: readonly string[] = Object.freeze([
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

/** "Red on black", "White on dark blue blink". */
export function colourName(attr: number): string {
  const fg = attr & 15
  const bg = (attr >> 4) & 7
  const blink = (attr & 0x80) !== 0
  return `${EGA_NAMES[fg]} on ${EGA_NAMES[bg].toLowerCase()}${blink ? ' blink' : ''}`
}

const PARAM_SHORT: Readonly<Record<string, string>> = {
  intelligence: 'Int',
  sensitivity: 'Sens',
  'firing rate': 'Rate',
  deviance: 'Dev',
  'resting time': 'Rest',
  'duplication rate': 'Rate',
  'movement speed': 'Speed',
  'starting time': 'Start',
  period: 'Period',
  character: 'Char',
}

/** 'Intelligence?' → 'Int'; 'Duplication rate?;SF' → 'Rate'. */
export function shortParamName(prompt: string): string {
  const clean = prompt.replace(/;.*$/, '').replace(/\?$/, '').trim()
  return PARAM_SHORT[clean.toLowerCase()] ?? clean.split(/\s+/)[0] ?? clean
}

export interface ReadoutPart {
  readonly text: string
  /** label: --text-2; value: --text-1; swatch: a colour chip (attr). */
  readonly kind: 'label' | 'value' | 'swatch'
  /** Narrow status bars drop parts in order: under (1) → params (2) → cycle (3). */
  readonly drop?: 1 | 2 | 3
  readonly attr?: number
}

export interface DescribeOptions {
  readonly expert?: boolean
}

function statIndexAt(board: Board, x: number, y: number): number {
  for (let i = 0; i < board.stats.length; i++) {
    const s = board.stats[i]
    if (s.x === x && s.y === y) return i
  }
  return -1
}

function boardTitle(world: World, i: number): string {
  const b = world.boards[i]
  if (!b) return `#${i} (missing)`
  const t = bstrToUnicode(b.title)
  return t || (i === 0 ? 'Title screen' : 'Untitled')
}

/** The readout of one cell as styled parts. */
export function describeCell(world: World, boardIndex: number, x: number, y: number, opts: DescribeOptions = {}): ReadoutPart[] {
  const board = world.boards[boardIndex]
  const parts: ReadoutPart[] = [{ text: `${x},${y}`, kind: 'value' }]
  const i = tileIndex(x, y)
  if (!board || i < 0) return parts
  const expert = opts.expert === true
  const element = board.elements[i]
  const colour = board.colors[i]
  const def = getElement(element)

  if (isTextElement(element)) {
    const attr = textElementAttr(element)
    const ch = CP437_TO_UNICODE[colour] ?? '?'
    parts.push({ text: 'Text', kind: 'value' })
    parts.push({ text: '', kind: 'swatch', attr })
    parts.push({ text: `${colourName(attr).toLowerCase()} · '${ch}' (${colour})`, kind: 'label' })
    return parts
  }

  if (element === E.EMPTY) {
    parts.push({ text: 'Empty', kind: 'value' })
    if (colour !== 0x00 && colour !== 0x0f) {
      parts.push({ text: '', kind: 'swatch', attr: colour })
      parts.push({ text: `hidden colour ${expert ? `${hex2(colour)} ` : ''}${colourName(colour).toLowerCase()}`.trim(), kind: 'label' })
    }
    return parts
  }

  const name = def.displayName || `Element ${element}`
  parts.push({ text: expert ? `${name} #${element}` : name, kind: 'value' })
  parts.push({ text: '', kind: 'swatch', attr: colour })
  parts.push({ text: `${expert ? `${hex2(colour)} ` : ''}${colourName(colour)}`, kind: 'label' })

  const si = statIndexAt(board, x, y)
  if (si < 0) return parts
  const st = board.stats[si]

  // Per-element extras: object name and code size, passage destination.
  if (element === E.OBJECT || element === E.SCROLL) {
    const code = resolveCode(board, si)
    const n = programName(code)
    const bytes = code.length
    const who = n ? `@${n.toLowerCase()}` : element === E.SCROLL ? 'Scroll' : 'Object'
    parts.push({ text: `${who} · ${bytes.toLocaleString('en-US')} B`, kind: 'value' })
  } else if (element === E.PASSAGE) {
    parts.push({ text: `→ ${st.p3} ${boardTitle(world, st.p3)}`, kind: 'value' })
  }

  const stats: ReadoutPart[] = [{ text: si === 0 ? 'Player stat' : `Stat ${si}`, kind: 'label' }]
  if (si !== 0) {
    stats.push({ text: `· Cyc ${st.cycle}`, kind: 'label', drop: 3 })
    const params: string[] = []
    if (def.param1Name !== '') params.push(`${shortParamName(def.param1Name)} ${st.p1}`)
    if (def.param2Name !== '') params.push(`${shortParamName(def.param2Name)} ${st.p2 & 0x7f}`)
    if (params.length > 0) stats.push({ text: `· ${params.join(' · ')}`, kind: 'label', drop: 2 })
  }
  parts.push(...stats)

  if (st.underElement !== E.EMPTY || st.underColor !== 0) {
    const under = getElement(st.underElement).displayName || `Element ${st.underElement}`
    parts.push({ text: `Under ${under}${expert ? ` ${hex2(st.underColor)}` : ''}`, kind: 'label', drop: 1 })
  } else if (expert) {
    parts.push({ text: `Under Empty ${hex2(0)}`, kind: 'label', drop: 1 })
  }
  return parts
}

/** The readout as one sentence for screen readers: "12, 7. Lion, red on black. Active tile 14." */
export function announceCell(world: World, boardIndex: number, x: number, y: number): string {
  const board = world.boards[boardIndex]
  const i = tileIndex(x, y)
  if (!board || i < 0) return `${x}, ${y}.`
  const element = board.elements[i]
  const colour = board.colors[i]
  if (isTextElement(element)) {
    const attr = textElementAttr(element)
    return `${x}, ${y}. Text '${CP437_TO_UNICODE[colour] ?? '?'}', ${colourName(attr).toLowerCase()}.`
  }
  if (element === E.EMPTY) return `${x}, ${y}. Empty.`
  const name = getElement(element).displayName || `Element ${element}`
  const si = statIndexAt(board, x, y)
  const stat = si > 0 ? ` Active tile ${si}.` : si === 0 ? ' The player.' : ''
  return `${x}, ${y}. ${name}, ${colourName(colour).toLowerCase()}.${stat}`
}

/** Plain text of the parts (tests, tooltips). */
export function readoutText(parts: readonly ReadoutPart[]): string {
  return parts
    .filter((p) => p.kind !== 'swatch')
    .map((p) => p.text)
    .join('  ')
}
