/**
 * Plain-language formatting shared by the inspector (UI-SPEC §3.2 colour
 * names, §10.1 speed helper, sizes, directions, element glyphs).
 */

import type { Board } from '../../../core/model'
import { BOARD_HEIGHT, BOARD_WIDTH, inBoard } from '../../../core/model'
import { CATEGORY_NONE, COLOR_NAMES, E, EDITOR_PATTERNS, getElement, isDefinedElement, isTextElement, textElementAttr } from '../../../core/elements'
import { CP437_TO_UNICODE, bstrToUnicode } from '../../../core/cp437'
import { tileGlyph } from '../../../core/render'

/** EGA display names (UI-SPEC §3.2); 9–15 match the ZZT-OOP colour words. */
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

/** '$0C' style hex byte. */
export function hex2(n: number): string {
  return `$${(n & 0xff).toString(16).toUpperCase().padStart(2, '0')}`
}

/** 'Red on black', '… (blinking)'. */
export function colourName(byte: number): string {
  const fg = byte & 15
  const bg = (byte >> 4) & 7
  const name = `${EGA_NAMES[fg]} on ${(EGA_NAMES[bg] ?? '').toLowerCase()}`
  return byte & 0x80 ? `${name} (blinking)` : name
}

/** Swatch label for the colour radiogroups (§23): "Foreground 12, Red (OOP: RED)". */
export function swatchLabel(kind: 'Foreground' | 'Background', index: number): string {
  const oop = index >= 9 ? ` (OOP: ${(EGA_NAMES[index] ?? '').toUpperCase()})` : ''
  return `${kind} ${index}, ${EGA_NAMES[index] ?? ''}${oop}`
}

/** Colour word of a passage/door colour (its background, ZZT's ColorNames), lower-case: 'purple'. */
export function passageColourWord(byte: number): string {
  const bg = (byte >> 4) & 7
  if (bg === 0) return 'black'
  return (COLOR_NAMES.find((c) => c.index === bg)?.name ?? '').toLowerCase()
}

/** 1,204 */
export function fmtInt(n: number): string {
  return n.toLocaleString('en-US')
}

/** '1,204 B' */
export function fmtBytes(n: number): string {
  return `${fmtInt(n)} B`
}

/** Compact code size for the Stats list: '0', '87', '1.2k', '12k'. */
export function fmtCodeSize(n: number): string {
  if (n < 1000) return String(n)
  if (n < 10000) return `${(n / 1000).toFixed(1)}k`
  return `${Math.round(n / 1000)}k`
}

/** Seconds per game tick at ZZT's normal speed (glossary: "about 1/9 s"). */
export const TICK_SECONDS = 1 / 9

/** Speed helper (§10.1): "Acts once every 3 ticks (≈ 0.33 s at normal speed). 1 is fastest." */
export function cycleHelp(cycle: number, isDefault = false): string {
  if (cycle === 0) return 'Never acts: a speed of 0 means this stat never takes a turn.'
  if (cycle < 0) return `Negative speeds act like ${Math.abs(cycle)}; ZZT never writes them.`
  const secs = (cycle * TICK_SECONDS).toFixed(2)
  const every = cycle === 1 ? 'Acts every tick' : `Acts once every ${fmtInt(cycle)} ticks`
  return `${every} (≈ ${secs} s at normal speed${isDefault ? ', the default' : ''}). 1 is fastest.`
}

/** Speed presets menu (§10.1). */
export const CYCLE_PRESETS: readonly { readonly label: string; readonly value: number }[] = Object.freeze([
  { label: 'Very fast', value: 1 },
  { label: 'Fast', value: 2 },
  { label: 'Normal', value: 3 },
  { label: 'Slow', value: 6 },
  { label: 'Very slow', value: 12 },
])

export type DirectionName = 'north' | 'south' | 'west' | 'east' | 'idle'

export const DIRECTION_STEPS: Readonly<Record<DirectionName, readonly [number, number]>> = Object.freeze({
  north: [0, -1],
  south: [0, 1],
  west: [-1, 0],
  east: [1, 0],
  idle: [0, 0],
})

export const OPPOSITE: Readonly<Record<Exclude<DirectionName, 'idle'>, Exclude<DirectionName, 'idle'>>> = Object.freeze({
  north: 'south',
  south: 'north',
  west: 'east',
  east: 'west',
})

/** The cardinal direction (or idle) of a step, or null for diagonal / long steps. */
export function directionOf(stepX: number, stepY: number): DirectionName | null {
  for (const [name, [dx, dy]] of Object.entries(DIRECTION_STEPS) as [DirectionName, readonly [number, number]][]) {
    if (dx === stepX && dy === stepY) return name
  }
  return null
}

/** Exit index (EXIT_NORTH..EXIT_EAST) → name. */
export const EXIT_DIR_NAMES: readonly ('north' | 'south' | 'west' | 'east')[] = Object.freeze(['north', 'south', 'west', 'east'])

export function capitalise(s: string): string {
  return s.length ? s[0].toUpperCase() + s.slice(1) : s
}

/** Board title as display text ('' → 'Untitled'). */
export function boardTitle(board: Board | undefined): string {
  if (!board) return ''
  const t = bstrToUnicode(board.title)
  return t.trim() === '' ? 'Untitled' : t
}

/** '3 · Dungeon entrance' */
export function boardLabel(board: Board | undefined, index: number): string {
  return `${index} · ${boardTitle(board)}`
}

/** CP437 character as display text. */
export function charText(code: number): string {
  return CP437_TO_UNICODE[code & 0xff] ?? '?'
}

/** The glyph an element is drawn with on its own (palette rows, Under previews): char + attribute. */
export function elementGlyph(element: number, colour: number): { char: number; attr: number } {
  if (isTextElement(element)) return { char: colour & 0xff, attr: textElementAttr(element) }
  if (element === E.EMPTY) return { char: 0x20, attr: colour & 0xff }
  if (!isDefinedElement(element)) return { char: 0x3f, attr: 0x4f }
  return { char: getElement(element, 'editor').char, attr: colour & 0xff }
}

/** The glyph of a board cell exactly as the board shows it (editor view). */
export function cellGlyph(board: Board, x: number, y: number): { char: number; attr: number } {
  if (!inBoard(x, y)) return { char: 0x20, attr: 0x00 }
  const g = tileGlyph(board, x, y)
  return { char: g.char, attr: g.attr }
}

/** Display name of an element (with an explicit label for undefined ids). */
export function elementName(element: number): string {
  return getElement(element).displayName
}

/**
 * Non-standard element (badge "NS"): defined, but not offered by ZZT's own
 * editor menus or patterns (Star, Bullet, Monitor, Board edge, blink rays, …).
 */
export function isNonStandard(element: number): boolean {
  if (!isDefinedElement(element)) return false
  if (element === E.EMPTY || isTextElement(element) || EDITOR_PATTERNS.includes(element)) return false
  return getElement(element).editorCategory === CATEGORY_NONE
}

/** Board edge strings for exits: 'board 4 west edge'. */
export function inBoardRange(x: number, y: number): boolean {
  return x >= 1 && x <= BOARD_WIDTH && y >= 1 && y <= BOARD_HEIGHT
}

/** '(12, 7)' */
export function fmtCell(x: number, y: number): string {
  return `(${x}, ${y})`
}
