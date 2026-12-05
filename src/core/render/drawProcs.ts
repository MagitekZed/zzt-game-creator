/**
 * Every DrawProc of ZZT 3.2 (ELEMENTS.PAS), as pure functions of the inputs
 * the Pascal routine reads. No board mutation, no DOM.
 *
 * Source: Reconstruction of ZZT ELEMENTS.PAS (ElementLineDraw L398–411,
 * ElementSpinningGunDraw L389–396, ElementConveyorCWDraw L512–519,
 * ElementConveyorCCWDraw L529–536, ElementBombDraw L546–553,
 * ElementTransporterDraw L659–667, ElementStarDraw L669–675,
 * ElementBlinkWallDraw L797–800, ElementDuplicatorDraw L920–930,
 * ElementObjectDraw L949–952, ElementPusherDraw L1124–1136,
 * ElementDefaultDraw L57–60) and GAME.PAS (LineChars, NeighborDeltaX/Y).
 * Research: docs/research/02-elements.md §11, §19; 04-limits-and-quirks.md §1, §5.4.
 *
 * Integer semantics: ZZT's `integer` is 16-bit and Turbo Pascal's `div`
 * truncates toward zero while `mod` takes the sign of the dividend, exactly
 * like JavaScript's `Math.trunc(a / b)` and `a % b`. Range checking is off
 * in ZZT, so out-of-range string indexes read neighbouring memory; see
 * pascalStringByte for what we model and what we approximate.
 */

import type { Stat } from '../model'
import { E, getElement } from '../elements'

/** Wraps a number to a Turbo Pascal 16-bit `integer` (−32768..32767). Non-finite → 0. */
export function toInt16(n: number): number {
  if (!Number.isFinite(n)) return 0
  return (Math.trunc(n) << 16) >> 16
}

/** Turbo Pascal `a div b` on integers (truncates toward zero; b ≠ 0). */
function pascalDiv(a: number, b: number): number {
  return toInt16(Math.trunc(a / b))
}

/** Turbo Pascal `a mod b` (sign of the dividend), same as JavaScript `%` on integers. */
function pascalMod(a: number, b: number): number {
  return a % b
}

/**
 * The glyph we show where ZZT would read memory we do not model (an
 * out-of-range string index). It is what ZZT's own ElementDefaultDraw
 * returns (`ch := Ord('?')`, ELEMENTS.PAS L57–60). **Safe approximation**,
 * not engine output; the validator flags every data shape that reaches it.
 */
export const UNMODELLED_GLYPH = 63 // '?'

/**
 * Byte `i` of a Turbo Pascal typed constant declared as `string`
 * (= string[255]) whose characters are `chars`:
 * - `i = 0` is the length byte (Turbo Pascal string layout).
 * - `1..len` are the characters.
 * - `len+1..255` → 0: a typed constant occupies the full 256 bytes of its type
 *   and the unused tail is zero-filled **(derived from Turbo Pascal's
 *   typed-constant storage; UNVERIFIED in ZZT.EXE)**.
 * - Anything outside 0..255 is other memory, which we do not model:
 *   returns undefined (callers draw UNMODELLED_GLYPH).
 */
export function pascalStringByte(chars: readonly number[], i: number): number | undefined {
  if (i === 0) return chars.length
  if (i >= 1 && i <= chars.length) return chars[i - 1]
  if (i > chars.length && i <= 255) return 0
  return undefined
}

// ---------------------------------------------------------------------------
// Constants (GAME.PAS / ELEMENTS.PAS)
// ---------------------------------------------------------------------------

/**
 * GAME.PAS `LineChars: string[16] = #249#208#210#186#181#188#187#185#198#200#201#204#205#202#203#206`,
 * as a 0-based array indexed by the neighbour mask (Pascal index = mask + 1).
 */
export const LINE_CHARS: readonly number[] = Object.freeze([
  249, 208, 210, 186, 181, 188, 187, 185, 198, 200, 201, 204, 205, 202, 203, 206,
])

/** GAME.PAS `NeighborDeltaX: array[0..3] = (0, 0, -1, 1)`: N, S, W, E. */
export const NEIGHBOR_DELTA_X: readonly number[] = Object.freeze([0, 0, -1, 1])
/** GAME.PAS `NeighborDeltaY: array[0..3] = (-1, 1, 0, 0)`: N, S, W, E. */
export const NEIGHBOR_DELTA_Y: readonly number[] = Object.freeze([-1, 1, 0, 0])

/** ELEMENTS.PAS `TransporterNSChars: string = '^~^-v_v-'` (CP437 codes). */
export const TRANSPORTER_NS_CHARS: readonly number[] = Object.freeze([...'^~^-v_v-'].map((c) => c.charCodeAt(0)))
/** ELEMENTS.PAS `TransporterEWChars: string = '(<('#179')>)'#179`. */
export const TRANSPORTER_EW_CHARS: readonly number[] = Object.freeze([40, 60, 40, 179, 41, 62, 41, 179])
/** ELEMENTS.PAS `StarAnimChars: string = #179'/'#196'\'`. */
export const STAR_ANIM_CHARS: readonly number[] = Object.freeze([179, 47, 196, 92])

/** ElementBlinkWallDraw: always ╬ (206). */
export const BLINK_WALL_CHAR = 206

/** The stat fields DrawProcs read. */
export type DrawStat = Pick<Stat, 'stepX' | 'stepY' | 'cycle' | 'p1'>

/**
 * What `Board.Stats[-1]` reads as (GetStatIdAt returns −1 for a tile with no
 * stat and the DrawProcs index Stats with it unchecked). Stats[−1] is the 33
 * bytes before Stats[0] in TBoard: the last 31 bytes of the in-memory edge
 * column (x = 61, every tile Element 1, Colour 0) then StatCount. With the
 * ring intact: X 0, Y 1, StepX = StepY = Cycle = 256, P1 0, P2 1, P3 0.
 * **(derived from the record layout, 02 §19 / 04 §1; not observed)**
 * Draw consequences: Bomb ♂, Duplicator ·, Object Chr(0), Pusher ▼,
 * Transporter a garbage glyph (index 515.. is outside its string).
 */
export const STATS_MINUS_ONE: Readonly<Pick<Stat, 'x' | 'y' | 'stepX' | 'stepY' | 'cycle' | 'p1' | 'p2' | 'p3'>> = Object.freeze({
  x: 0,
  y: 1,
  stepX: 256,
  stepY: 256,
  cycle: 256,
  p1: 0,
  p2: 1,
  p3: 0,
})

// ---------------------------------------------------------------------------
// DrawProcs
// ---------------------------------------------------------------------------

/**
 * ElementLineDraw: `ch := LineChars[mask + 1]` where mask has bit 1 = North,
 * 2 = South, 4 = West, 8 = East set when that neighbour is E_LINE or
 * E_BOARD_EDGE (02 §11.1). `mask` is taken mod 16.
 */
export function lineChar(mask: number): number {
  return LINE_CHARS[mask & 15]
}

/**
 * The Line neighbour mask for (x, y) given a neighbour-element lookup.
 * Only Line (31) and Board edge (1) count; `elementAt` must return
 * E_BOARD_EDGE outside the 60x25 playfield (the in-memory edge ring,
 * GAME.PAS TileBoardEdge), so lines join outward at the board's border.
 */
export function lineMask(x: number, y: number, elementAt: (x: number, y: number) => number): number {
  let v = 0
  let shift = 1
  for (let i = 0; i < 4; i++) {
    const e = elementAt(x + NEIGHBOR_DELTA_X[i], y + NEIGHBOR_DELTA_Y[i])
    if (e === E.LINE || e === E.BOARD_EDGE) v += shift
    shift <<= 1
  }
  return v
}

/** ElementSpinningGunDraw: `case CurrentTick mod 8 of 0,1: 24; 2,3: 26; 4,5: 25; else 27` (↑ → ↓ ←). */
export function spinningGunChar(tick: number): number {
  switch (pascalMod(toInt16(tick), 8)) {
    case 0:
    case 1:
      return 24
    case 2:
    case 3:
      return 26
    case 4:
    case 5:
      return 25
    default:
      return 27
  }
}

/**
 * ElementConveyorCWDraw: `case (CurrentTick div ElementDefs[E_CONVEYOR_CW].Cycle) mod 4 of
 * 0: 179; 1: 47; 2: 196; else 92` — the element definition's Cycle (3), not the stat's.
 */
export function conveyorCwChar(tick: number): number {
  switch (pascalMod(pascalDiv(toInt16(tick), getElement(E.CONVEYOR_CW).cycle), 4)) {
    case 0:
      return 179
    case 1:
      return 47
    case 2:
      return 196
    default:
      return 92
  }
}

/**
 * ElementConveyorCCWDraw: `case (CurrentTick div ElementDefs[E_CONVEYOR_CCW].Cycle) mod 4 of
 * 3: 179; 2: 47; 1: 196; else 92` — def Cycle 2.
 */
export function conveyorCcwChar(tick: number): number {
  switch (pascalMod(pascalDiv(toInt16(tick), getElement(E.CONVEYOR_CCW).cycle), 4)) {
    case 3:
      return 179
    case 2:
      return 47
    case 1:
      return 196
    default:
      return 92
  }
}

/**
 * ElementTransporterDraw (stat's own Cycle and Step):
 * ```pascal
 * if StepX = 0 then ch := Ord(TransporterNSChars[StepY * 2 + 3 + (CurrentTick div Cycle) mod 4])
 * else ch := Ord(TransporterEWChars[StepX * 2 + 3 + (CurrentTick div Cycle) mod 4]);
 * ```
 * Approximations (flagged, 02 §11.2 / 04 S-CYC-3, S-STEP-1):
 * - Cycle 0: ZZT divides by zero (runtime error 200: the game AND ZZT's
 *   editor crash as soon as the tile is drawn). We draw frame 0 instead.
 *   (`-32768 div -1` overflows the same way; it also lands on frame 0.)
 * - Step outside −1..1: the index leaves the 8-character string; see
 *   pascalStringByte (zero tail modelled, other memory → UNMODELLED_GLYPH).
 */
export function transporterChar(stat: DrawStat, tick: number): number {
  const cycle = toInt16(stat.cycle)
  const stepX = toInt16(stat.stepX)
  const stepY = toInt16(stat.stepY)
  const frame = cycle === 0 ? 0 : pascalMod(pascalDiv(toInt16(tick), cycle), 4)
  const table = stepX === 0 ? TRANSPORTER_NS_CHARS : TRANSPORTER_EW_CHARS
  const index = toInt16((stepX === 0 ? stepY : stepX) * 2 + 3 + frame)
  return pascalStringByte(table, index) ?? UNMODELLED_GLYPH
}

/**
 * ElementStarDraw glyph: `ch := Ord(StarAnimChars[(CurrentTick mod 4) + 1])` (│ / ─ \).
 * Negative ticks never occur in ZZT (CurrentTick is 0..420); they index
 * outside the string (index 0 = length byte 4, below that UNMODELLED_GLYPH).
 */
export function starChar(tick: number): number {
  return pascalStringByte(STAR_ANIM_CHARS, pascalMod(toInt16(tick), 4) + 1) ?? UNMODELLED_GLYPH
}

/**
 * The colour ElementStarDraw leaves in the tile (BoardDrawTile then draws
 * with it): `Color := Color + 1; if Color > 15 then Color := 9` on a byte, so
 * $FF wraps to $00, $00..$0E count up, $0F..$FE become $09 (02 §11.2). The
 * engine stores this back into the board on every draw; we never do — the
 * renderer shows the result of ONE draw of the stored colour.
 */
export function starColorAfterDraw(color: number): number {
  const c = (color + 1) & 0xff
  return c > 15 ? 9 : c
}

/** ElementBombDraw: `if P1 <= 1 then ch := 11 else ch := 48 + P1` (♂, or the countdown digit; byte result). */
export function bombChar(p1: number): number {
  const p = p1 & 0xff
  return p <= 1 ? 11 : (48 + p) & 0xff
}

/** ElementDuplicatorDraw: `case P1 of 1: 250; 2: 249; 3: 248; 4: 111; 5: 79; else 250`. */
export function duplicatorChar(p1: number): number {
  switch (p1 & 0xff) {
    case 1:
      return 250
    case 2:
      return 249
    case 3:
      return 248
    case 4:
      return 111
    case 5:
      return 79
    default:
      return 250
  }
}

/** ElementObjectDraw: `ch := Stats[GetStatIdAt(x, y)].P1` — the object's character, any byte. */
export function objectChar(p1: number): number {
  return p1 & 0xff
}

/** ElementPusherDraw: `if StepX = 1 then 16 else if StepX = -1 then 17 else if StepY = -1 then 30 else 31` (► ◄ ▲ ▼). */
export function pusherChar(stepX: number, stepY: number): number {
  const sx = toInt16(stepX)
  if (sx === 1) return 16
  if (sx === -1) return 17
  if (toInt16(stepY) === -1) return 30
  return 31
}
