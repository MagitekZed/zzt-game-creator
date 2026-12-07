/**
 * INKWELL BOARD KIT: one board = a 60x25 character map + a legend + one call per stat.
 *
 * Builders: read this header and boards/b00.ts (the worked example). Nothing else in this file.
 *
 * QUICK START
 *   import { E, board, stat, tile, zzt } from '../kit'
 *   const MAP = [ 25 strings of exactly 60 characters ]  // the spec map without ruler rows and 'NN  ' prefixes
 *   export function buildB07(): Board {
 *     const b = board(7, MAP, { '#': tile(E.SOLID, 0x07), L: stat(E.OBJECT) })
 *     b.player()                                                   // stat 0, always first
 *     b.object(22, 5, { char: 9, color: 0x0e, code: zzt`...` })   // then the spec's Stat order
 *     b.text(30, 17, 'EASTMOOR LIGHT', E.TEXT_YELLOW)
 *     return b.finish()
 *   }
 *
 * SETTINGS come from spec.ts (spec §5): title, dark, MaxShots, time limit, re-enter, exits, and
 * StartPlayerX/Y = the park position. Board files never set them.
 *
 * MAP: 25 strings (row 1 first), each exactly 60 characters. Every character must be in the legend.
 *   In TS strings, escape backslashes and the quote character you use.
 *
 * LEGEND = GLOBAL_LEGEND (spec §0) with the board's own entries on top (the board wins):
 *   ' ' Empty $00   '"' Forest $20   '&' Normal $0A   '_' text cell (see b.text)   '@' player cell
 *   'g' Gem $0E   'a' Ammo $03   't' Torch $06   'E' Energizer $05   (element defaults; gem = app default)
 *   'B' Bomb stat slot (Cycle 6, P1 0, colour $0E unless given)
 *   '#' Solid  '%' Normal  ':' Breakable  '~' Water  '+' Line  'K' Key  'D' Door: no colour here. A board
 *       that uses one must give it, e.g. '#': tile(E.SOLID, 0x07), 'K': tile(E.KEY, 0x09).
 *   Entry makers:
 *   tile(element, colour?)   a statless tile. Colour default: the element's fixed colour, else the app's
 *                            default placement colour ($0E yellow; $6F for a door).
 *   stat(element, params?)   a cell that a stat call below fills; params are defaults for that call.
 *   (x, y) => entry          a per-cell choice, e.g. '~': (x, y) => tile(E.WATER, y >= 19 ? 0x19 : 0x3b).
 *   TEXT, PLAYER             what '_' and '@' mean, if you need them under another character.
 *   b.set(x, y, tile(..))    a one-off statless override of one map cell.
 *
 * STATS: one call per stat, in the spec's "Stat order" line. The call order IS the stat index.
 *   b.player()                                 stat 0 at the spec park position (the cell must be '@' or ' ').
 *   b.object(x, y, { char, color, code, cycle?, p2?, p3?, step?, under? })   P1 = char; code line 1 = @name.
 *   b.bind(x, y, 'name', { char, color, cycle? })  an object whose whole program is "#bind name"; an
 *                                              earlier stat must be @name (rule 4.1.3).
 *   b.scroll(x, y, { code, color? })           colour default $0F (the scroll's own colour).
 *   b.passage(x, y)                            colour and destination (P3) come from spec.ts.
 *   b.creature(x, y, params?)                  every other statted element: creatures, bombs, conveyors,
 *                                              pushers, transporters, blink walls, duplicators, slime,
 *                                              centipede heads and segments, spinning guns.
 *   b.creatures('r', params?)                  a creature() for every cell of that map character, in reading
 *                                              order (top to bottom, then left to right); returns the indices.
 *   Every call returns the new stat index. The (x, y) cell must be a stat(...) slot of a matching element
 *   (objects/bind: E.OBJECT, scroll: E.SCROLL, passage: E.PASSAGE, creature: anything else).
 *   Params: color, cycle, p1, p2, p3, step ('n' | 's' | 'w' | 'e' or [stepX, stepY]), under (a tile(),
 *   default Empty $00), leader and follower (default -1). Unset fields take the app's own defaults
 *   (src/core/elements.ts): Cycle = the element's default; P1/P2/P3 = ZZT's editor seeds (P1 4, P2 4, bear
 *   P1 8) where ZZT's editor prompts for them, else 0. Directional elements (transporter, pusher, blink
 *   wall, duplicator) must be given `step`. On a Water or Fake `under`, the tile keeps the under's
 *   background (GAME.PAS AddStat).
 *
 * TEXT: b.text(x, y, 'TEXT', E.TEXT_WHITE) writes one run of text tiles; every cell it covers must be '_'.
 *   Elements: TEXT_BLUE 47, TEXT_GREEN 48, TEXT_CYAN 49, TEXT_RED 50, TEXT_PURPLE 51, TEXT_YELLOW 52
 *   (white on brown), TEXT_WHITE 53. Printable ASCII only.
 *
 * CODE: zzt`...` (a tag) or program('...'): LF becomes CR, a trailing CR is added, tabs and non-ASCII are
 *   rejected. With zzt`, start the program on the line after the backtick and put the closing backtick at
 *   the start of its own line: that first line break and any spaces before the closing backtick are
 *   dropped. Nothing is dedented, so program lines start at column 0. Backslashes are literal.
 *
 * finish() checks that the player was placed, every stat slot, '_' cell and '@' cell was filled, every
 * stat sits on its element, and checkInvariants is clean. It throws with the whole list of problems.
 *
 * ALLOWLIST: a board file may export
 *   export const ALLOW: readonly Allowance[] = [{ rule: 'L54', stat: 3, reason: 'OOP.PAS 741-756: ...' }]
 *   for a lint rule (L..) or validator rule (S-.., P-.., ...) the spec needs to break. `stat` narrows it to
 *   one stat. The reason is one line and must cite GAME.PAS, ELEMENTS.PAS or OOP.PAS. An entry that
 *   matches nothing fails the test, so remove it when it is no longer needed.
 *
 * DEVIATIONS: record every change from the spec in a DEVIATIONS: list in the board file's header comment
 *   (BRIEF §3).
 */

import { BOARD_HEIGHT, BOARD_TILES, BOARD_WIDTH, inBoard, tileIndex } from '../../core/model'
import type { Board, BoardInfo } from '../../core/model'
import {
  E,
  EDITOR_DEFAULT_COLOR,
  editorPlacementColor,
  editorPlacementStatParams,
  elementUsesStat,
  getElement,
  isTextElement,
} from '../../core/elements'
import { createBoardInfo, createPlayerStat } from '../../core/create'
import { addStat, checkInvariants, setTileRaw, typeText } from '../../core/ops'
import { programName } from '../../core/oop'
import { BOARD_SPECS } from './spec'
import type { BoardSpec } from './spec'

export { E }
export type { Board }

// ---------------------------------------------------------------------------
// Legend entries
// ---------------------------------------------------------------------------

export type Dir = 'n' | 's' | 'w' | 'e'
export type Step = Dir | readonly [stepX: number, stepY: number]

/** Stat fields. Unset fields take the app's defaults (see the header). */
export interface StatParams {
  /** Tile colour byte. */
  readonly color?: number
  readonly cycle?: number
  readonly p1?: number
  readonly p2?: number
  readonly p3?: number
  readonly step?: Step
  /** The tile under the stat (a statless tile()); default Empty $00. */
  readonly under?: TileEntry
  readonly leader?: number
  readonly follower?: number
}

export interface TileEntry {
  readonly kind: 'tile'
  readonly element: number
  readonly color: number
}
/** A global legend character whose colour each board must give. */
export interface NeedsEntry {
  readonly kind: 'needs'
  readonly element: number
}
export interface SlotEntry {
  readonly kind: 'slot'
  readonly element: number
  readonly params: StatParams
}
export interface TextEntry {
  readonly kind: 'text'
}
export interface PlayerEntry {
  readonly kind: 'player'
}
export type Entry = TileEntry | NeedsEntry | SlotEntry | TextEntry | PlayerEntry
export type LegendValue = Entry | ((x: number, y: number) => Entry)
export type Legend = Readonly<Record<string, LegendValue>>

/** A lint or validator finding a board is allowed to keep (see the header). */
export interface Allowance {
  /** Lint rule ('L54') or validator rule ('S-CNT-4'). */
  readonly rule: string
  /** Only this stat; omit for any stat on the board. */
  readonly stat?: number
  /** One line, citing GAME.PAS, ELEMENTS.PAS or OOP.PAS. */
  readonly reason: string
}

function hex(n: number): string {
  return `$${n.toString(16).toUpperCase().padStart(2, '0')}`
}

function elementLabel(element: number): string {
  const def = getElement(element)
  return def.constName !== '' ? `E.${def.constName.slice(2)}` : `element ${element}`
}

function assertByteValue(v: number, what: string): void {
  if (!Number.isInteger(v) || v < 0 || v > 255) throw new RangeError(`${what} must be a byte 0..255, got ${v}`)
}

/** The colour the app places an element with when none is given: its fixed colour, else ZZT's editor default ($0E). */
function defaultColor(element: number): number {
  if (element === E.EMPTY) return 0x00
  const def = getElement(element).color
  if (def >= 0xf0 && def !== 0xfd && def !== 0xfe && def !== 0xff) {
    throw new Error(`${elementLabel(element)} has no usable default colour (${hex(def)}); give one`)
  }
  return editorPlacementColor(element, EDITOR_DEFAULT_COLOR)
}

/** A statless tile. Colour default: the element's fixed colour, else the app's default placement colour ($0E; $6F for a door). */
export function tile(element: number, color?: number): TileEntry {
  const def = getElement(element)
  if (!def.defined) throw new RangeError(`tile(): element ${element} is not a ZZT element`)
  if (isTextElement(element)) throw new Error(`tile(): text elements are written with b.text()`)
  if (elementUsesStat(element)) {
    throw new Error(`tile(): ${elementLabel(element)} needs a stat; use stat(${elementLabel(element)}) and a stat call`)
  }
  const c = color ?? defaultColor(element)
  assertByteValue(c, `tile(${elementLabel(element)}) colour`)
  return Object.freeze({ kind: 'tile', element, color: c })
}

/** A cell filled by a stat call; `params` are defaults for that call. */
export function stat(element: number, params: StatParams = {}): SlotEntry {
  const def = getElement(element)
  if (!def.defined || !elementUsesStat(element) || element === E.PLAYER || element === E.MONITOR) {
    throw new Error(`stat(): ${elementLabel(element)} is not an element a board stat call can place`)
  }
  return Object.freeze({ kind: 'slot', element, params: Object.freeze({ ...params }) })
}

function needs(element: number): NeedsEntry {
  return Object.freeze({ kind: 'needs', element })
}

export const TEXT: TextEntry = Object.freeze({ kind: 'text' })
export const PLAYER: PlayerEntry = Object.freeze({ kind: 'player' })

const EMPTY_FLOOR = tile(E.EMPTY, 0x00)

/** Spec §0, the global map legend. Boards override or extend it. */
export const GLOBAL_LEGEND: Legend = Object.freeze({
  ' ': EMPTY_FLOOR,
  '#': needs(E.SOLID),
  '%': needs(E.NORMAL),
  '&': tile(E.NORMAL, 0x0a),
  ':': needs(E.BREAKABLE),
  '~': needs(E.WATER),
  '"': tile(E.FOREST),
  '+': needs(E.LINE),
  _: TEXT,
  g: tile(E.GEM),
  a: tile(E.AMMO),
  t: tile(E.TORCH),
  E: tile(E.ENERGIZER),
  B: stat(E.BOMB),
  K: needs(E.KEY),
  D: needs(E.DOOR),
  '@': PLAYER,
})

// ---------------------------------------------------------------------------
// Program code
// ---------------------------------------------------------------------------

/**
 * A ZZT-OOP program as stored: CR line ends (CRLF and LF become CR), ending
 * with CR. Throws on tabs, control characters and anything outside printable
 * ASCII (spec §0: plain ASCII, straight quotes, '-' for dashes).
 */
export function program(text: string): string {
  const s = text.replace(/\r\n?/g, '\n')
  let line = 1
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c === 10) {
      line++
      continue
    }
    if (c === 9) throw new Error(`program line ${line}: tab character (use spaces)`)
    if (c < 32 || c > 126) {
      throw new Error(`program line ${line}: character U+${c.toString(16).toUpperCase().padStart(4, '0')} is not printable ASCII`)
    }
  }
  if (s.trim() === '') throw new Error('program: empty program')
  const out = s.replace(/\n/g, '\r')
  return out.endsWith('\r') ? out : `${out}\r`
}

/**
 * Template tag for programs: String.raw (backslashes stay literal), drops the
 * line break right after the opening backtick and the spaces before the
 * closing one, then program().
 */
export function zzt(strings: TemplateStringsArray, ...values: unknown[]): string {
  let raw = String.raw({ raw: strings.raw }, ...values)
  if (raw.startsWith('\n')) raw = raw.slice(1)
  raw = raw.replace(/\n[ ]+$/, '\n')
  return program(raw)
}

// ---------------------------------------------------------------------------
// The board builder
// ---------------------------------------------------------------------------

const STEPS: Readonly<Record<Dir, readonly [number, number]>> = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }

function toStep(step: Step): readonly [number, number] {
  if (typeof step === 'string') {
    const s = STEPS[step]
    if (s === undefined) throw new RangeError(`step must be 'n', 's', 'w', 'e' or [stepX, stepY], got '${step}'`)
    return s
  }
  return step
}

function boardInfo(spec: BoardSpec): BoardInfo {
  return {
    ...createBoardInfo(),
    maxShots: spec.maxShots,
    isDark: spec.dark ? 1 : 0,
    exits: [...spec.exits],
    reenterWhenZapped: spec.reenter ? 1 : 0,
    message: '',
    startPlayerX: spec.park.x,
    startPlayerY: spec.park.y,
    timeLimitSec: spec.timeLimitSec,
  }
}

/** Board -> the element each stat was placed as (index = stat index), for boards made by the kit. */
const MANIFEST = new WeakMap<Board, readonly number[]>()

/** The element each stat of a kit-built board was placed as (stat 0: Player), or undefined for other boards. */
export function statElementsOf(board: Board): readonly number[] | undefined {
  return MANIFEST.get(board)
}

type StatKind = 'object' | 'scroll' | 'passage' | 'creature'

const KIND_ELEMENT: Readonly<Record<Exclude<StatKind, 'creature'>, number>> = {
  object: E.OBJECT,
  scroll: E.SCROLL,
  passage: E.PASSAGE,
}

export interface ObjectParams extends Omit<StatParams, 'p1' | 'color'> {
  /** P1: the character the object shows. */
  readonly char: number
  readonly color: number
  /** The program; line 1 must be the @name line. */
  readonly code: string
}

export interface BindParams extends Omit<StatParams, 'p1' | 'color'> {
  readonly char: number
  readonly color: number
}

export interface ScrollParams extends Omit<StatParams, 'p1' | 'p2' | 'p3' | 'step'> {
  readonly code: string
}

function mergeParams(a: StatParams, b: StatParams): StatParams {
  const out: Record<string, unknown> = { ...a }
  for (const [k, v] of Object.entries(b)) if (v !== undefined) out[k] = v
  return out as StatParams
}

export class BoardKit {
  readonly index: number
  readonly spec: BoardSpec
  readonly tag: string
  private readonly chars: string[] = []
  private readonly entries: Entry[] = []
  private readonly done = new Uint8Array(BOARD_TILES)
  private readonly statElements: number[] = []
  private current: Board
  private finished = false

  constructor(index: number, map: readonly string[], legend: Legend = {}) {
    const spec = BOARD_SPECS[index]
    if (spec === undefined) throw new RangeError(`board ${index} is not in spec.ts`)
    this.index = index
    this.spec = spec
    this.tag = `B${String(index).padStart(2, '0')}`
    if (map.length !== BOARD_HEIGHT) throw new Error(`${this.tag}: the map has ${map.length} rows; it needs ${BOARD_HEIGHT}`)
    map.forEach((row, i) => {
      if (row.length !== BOARD_WIDTH) {
        throw new Error(`${this.tag}: map row ${i + 1} has ${row.length} characters; it needs ${BOARD_WIDTH}`)
      }
    })
    for (const key of Object.keys(legend)) {
      if (key.length !== 1) throw new Error(`${this.tag}: legend key '${key}' must be one character`)
    }
    const merged: Legend = { ...GLOBAL_LEGEND, ...legend }
    const elements = new Uint8Array(BOARD_TILES)
    const colors = new Uint8Array(BOARD_TILES)
    const problems: string[] = []
    const reported = new Set<string>()
    for (let y = 1; y <= BOARD_HEIGHT; y++) {
      for (let x = 1; x <= BOARD_WIDTH; x++) {
        const ch = (map[y - 1] as string)[x - 1] as string
        const ti = tileIndex(x, y)
        this.chars[ti] = ch
        const value = merged[ch]
        if (value === undefined) {
          if (!reported.has(ch)) problems.push(`'${ch}' at (${x},${y}) is not in the legend`)
          reported.add(ch)
          this.entries[ti] = EMPTY_FLOOR
          continue
        }
        const entry = typeof value === 'function' ? value(x, y) : value
        this.entries[ti] = entry
        if (entry.kind === 'needs') {
          if (!reported.has(ch)) {
            problems.push(`'${ch}' (${elementLabel(entry.element)}) has no colour on this board; add '${ch}': tile(${elementLabel(entry.element)}, 0x..) to the legend`)
          }
          reported.add(ch)
        } else if (entry.kind === 'tile') {
          elements[ti] = entry.element
          colors[ti] = entry.color
        }
      }
    }
    if (problems.length > 0) throw new Error(`${this.tag} map:\n - ${problems.join('\n - ')}`)
    this.current = { title: spec.title, elements, colors, info: boardInfo(spec), stats: [] }
  }

  private fail(message: string): never {
    throw new Error(`${this.tag}: ${message}`)
  }

  private cell(x: number, y: number, what: string): number {
    if (this.finished) this.fail(`${what} after finish()`)
    if (!Number.isInteger(x) || !Number.isInteger(y) || !inBoard(x, y)) this.fail(`${what}: (${x},${y}) is outside the board`)
    return tileIndex(x, y)
  }

  /** Stat 0: the player (the Monitor on board 0) at the spec park position. Call it first. */
  player(): number {
    const { x, y } = this.spec.park
    const ti = this.cell(x, y, 'player()')
    if (this.current.stats.length > 0) this.fail('player() was already called')
    const entry = this.entries[ti] as Entry
    const floor = entry.kind === 'tile' && entry.element === E.EMPTY
    if (entry.kind !== 'player' && !floor) {
      this.fail(`the park position (${x},${y}) is '${this.chars[ti]}' on the map; it must be '@' or floor`)
    }
    const elements = this.current.elements.slice()
    const colors = this.current.colors.slice()
    elements[ti] = E.PLAYER
    colors[ti] = getElement(E.PLAYER).color
    this.current = { ...this.current, elements, colors, stats: [createPlayerStat(x, y)] }
    this.statElements[0] = E.PLAYER
    this.done[ti] = 1
    return 0
  }

  private place(kind: StatKind, x: number, y: number, params: StatParams, code: string): number {
    const what = `${kind}(${x}, ${y})`
    const ti = this.cell(x, y, what)
    if (this.current.stats.length === 0) this.fail(`${what}: call player() first (stat 0 is the player)`)
    const entry = this.entries[ti] as Entry
    if (entry.kind !== 'slot') this.fail(`${what}: the map has '${this.chars[ti]}' there, not a stat(...) slot`)
    if (this.done[ti] === 1) this.fail(`${what}: a stat is already placed there`)
    const element = entry.element
    if (kind === 'creature') {
      if (element === E.OBJECT || element === E.SCROLL || element === E.PASSAGE) {
        this.fail(`${what}: '${this.chars[ti]}' is ${elementLabel(element)}; use the ${element === E.OBJECT ? 'object' : element === E.SCROLL ? 'scroll' : 'passage'}() call`)
      }
    } else if (element !== KIND_ELEMENT[kind]) {
      this.fail(`${what}: '${this.chars[ti]}' is a ${elementLabel(element)} slot, not ${elementLabel(KIND_ELEMENT[kind])}`)
    }
    const p = mergeParams(entry.params, params)
    const def = getElement(element)
    const base = editorPlacementStatParams(element)
    if (base === undefined) this.fail(`${what}: ${elementLabel(element)} has no stat`)
    let step: readonly [number, number]
    if (p.step !== undefined) step = toStep(p.step)
    else if (def.paramDirName !== '') this.fail(`${what}: ${elementLabel(element)} needs step ('n', 's', 'w', 'e' or [stepX, stepY])`)
    else step = [base.stepX, base.stepY]
    const color = p.color ?? defaultColor(element)
    const under = p.under ?? EMPTY_FLOOR
    if (under.kind !== 'tile') this.fail(`${what}: under must be a tile()`)
    let board = setTileRaw(this.current, x, y, under.element, under.color)
    const added = addStat(board, x, y, element, color, p.cycle ?? base.cycle, {
      stepX: step[0],
      stepY: step[1],
      p1: p.p1 ?? base.p1,
      p2: p.p2 ?? base.p2,
      p3: p.p3 ?? base.p3,
      follower: p.follower ?? -1,
      leader: p.leader ?? -1,
      code,
    })
    if (added.index < 0) this.fail(`${what}: the board already has 151 stats`)
    board = added.board
    this.current = board
    this.statElements[added.index] = element
    this.done[ti] = 1
    return added.index
  }

  /** An object. P1 = char; the code's first line must be its @name line (spec rule 4.1.1). */
  object(x: number, y: number, o: ObjectParams): number {
    const { char, code, ...rest } = o
    const prog = program(code)
    if (!prog.startsWith('@')) this.fail(`object(${x}, ${y}): line 1 of the program must be its @name line`)
    return this.place('object', x, y, { ...rest, p1: char }, prog)
  }

  /** A #bind stub: an object whose whole program is "#bind name". An earlier stat must be @name (spec rule 4.1.3). */
  bind(x: number, y: number, name: string, o: BindParams): number {
    const word = name.toUpperCase()
    const found = this.current.stats.some((s, i) => i > 0 && programName(s.code) === word)
    if (!found) this.fail(`bind(${x}, ${y}, '${name}'): no earlier stat is @${name}; place the original first`)
    const { char, ...rest } = o
    return this.place('object', x, y, { ...rest, p1: char }, program(`#bind ${name}`))
  }

  /** A scroll. Colour default $0F. */
  scroll(x: number, y: number, o: ScrollParams): number {
    const { code, ...rest } = o
    return this.place('scroll', x, y, rest, program(code))
  }

  /** A passage; its colour and destination come from spec.ts. */
  passage(x: number, y: number): number {
    const ps = this.spec.passages.find((q) => q.x === x && q.y === y)
    if (ps === undefined) {
      const list = this.spec.passages.map((q) => `(${q.x},${q.y})`).join(' ') || 'none'
      this.fail(`passage(${x}, ${y}): spec.ts has no passage there (spec passages: ${list})`)
    }
    return this.place('passage', x, y, { color: ps.color, p3: ps.to }, '')
  }

  /** Any other statted element; the legend slot at (x, y) says which. */
  creature(x: number, y: number, params: StatParams = {}): number {
    return this.place('creature', x, y, params, '')
  }

  /** creature() for every cell of map character `ch` not yet placed, in reading order. Returns the stat indices. */
  creatures(ch: string, params: StatParams = {}): number[] {
    const out: number[] = []
    for (let y = 1; y <= BOARD_HEIGHT; y++) {
      for (let x = 1; x <= BOARD_WIDTH; x++) {
        const ti = tileIndex(x, y)
        if (this.chars[ti] === ch && this.done[ti] === 0) out.push(this.creature(x, y, params))
      }
    }
    if (out.length === 0) this.fail(`creatures('${ch}'): no unplaced '${ch}' cell on the map`)
    return out
  }

  /** One run of text tiles of `element` (47..53) from (x, y) rightwards; every cell must be '_'. */
  text(x: number, y: number, s: string, element: number): void {
    const what = `text(${x}, ${y}, '${s}')`
    this.cell(x, y, what)
    if (!isTextElement(element)) this.fail(`${what}: element ${element} is not a text element (47..53)`)
    if (s.length === 0) this.fail(`${what}: empty text`)
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i)
      if (c < 32 || c > 126) this.fail(`${what}: character ${i + 1} is not printable ASCII`)
      const cx = x + i
      if (cx > BOARD_WIDTH) this.fail(`${what}: runs past column ${BOARD_WIDTH}`)
      const ti = tileIndex(cx, y)
      if ((this.entries[ti] as Entry).kind !== 'text') this.fail(`${what}: (${cx},${y}) is '${this.chars[ti]}' on the map, not '_'`)
      if (this.done[ti] === 1) this.fail(`${what}: (${cx},${y}) already holds text`)
    }
    const r = typeText(this.current, x, y, s, element)
    if (r.report.written !== s.length) this.fail(`${what}: only ${r.report.written} characters were written`)
    this.current = r.board
    for (let i = 0; i < s.length; i++) this.done[tileIndex(x + i, y)] = 1
  }

  /** Overrides one map cell with a statless tile. */
  set(x: number, y: number, t: TileEntry): void {
    const ti = this.cell(x, y, `set(${x}, ${y})`)
    const entry = this.entries[ti] as Entry
    if (entry.kind !== 'tile') this.fail(`set(${x}, ${y}): the map has '${this.chars[ti]}' there; set() only replaces plain tiles`)
    if (x === this.spec.park.x && y === this.spec.park.y) this.fail(`set(${x}, ${y}): that is the player's park position`)
    if (t.kind !== 'tile') this.fail(`set(${x}, ${y}): give a tile()`)
    this.entries[ti] = t
    this.current = setTileRaw(this.current, x, y, t.element, t.color)
  }

  /** Checks the board (see the header) and returns it. Throws with every problem found. */
  finish(): Board {
    if (this.finished) this.fail('finish() was already called')
    const problems: string[] = []
    const board = this.current
    if (board.stats.length === 0) problems.push('player() was never called')
    for (let ti = 0; ti < BOARD_TILES; ti++) {
      if (this.done[ti] === 1) continue
      const entry = this.entries[ti] as Entry
      const x = (ti % BOARD_WIDTH) + 1
      const y = Math.floor(ti / BOARD_WIDTH) + 1
      const ch = this.chars[ti] as string
      if (entry.kind === 'slot') problems.push(`'${ch}' at (${x},${y}): no stat placed (${elementLabel(entry.element)})`)
      else if (entry.kind === 'text') problems.push(`'_' at (${x},${y}): no text written`)
      else if (entry.kind === 'player') {
        problems.push(`'${ch}' at (${x},${y}) is a player cell, but the park position is (${this.spec.park.x},${this.spec.park.y})`)
      }
    }
    board.stats.forEach((s, i) => {
      const element = board.elements[tileIndex(s.x, s.y)]
      if (element !== this.statElements[i]) {
        problems.push(`stat ${i} at (${s.x},${s.y}) sits on element ${element}, not ${this.statElements[i]}`)
      }
    })
    for (const v of checkInvariants(board)) problems.push(`invariant ${v.rule}: ${v.message}`)
    if (problems.length > 0) throw new Error(`${this.tag} build failed:\n - ${problems.join('\n - ')}`)
    this.finished = true
    MANIFEST.set(board, Object.freeze(this.statElements.slice()))
    return board
  }
}

/** Starts a board from its map and legend. Settings come from spec.ts. */
export function board(index: number, map: readonly string[], legend: Legend = {}): BoardKit {
  return new BoardKit(index, map, legend)
}
