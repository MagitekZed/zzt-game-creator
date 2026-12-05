/**
 * DrawProc formulas against ELEMENTS.PAS / GAME.PAS (02-elements.md §11, §19;
 * 04-limits-and-quirks.md §1, S-CYC-3, S-STEP-1).
 */

import { describe, expect, it } from 'vitest'
import {
  BLINK_WALL_CHAR,
  LINE_CHARS,
  STATS_MINUS_ONE,
  STAR_ANIM_CHARS,
  TRANSPORTER_EW_CHARS,
  TRANSPORTER_NS_CHARS,
  UNMODELLED_GLYPH,
  bombChar,
  conveyorCcwChar,
  conveyorCwChar,
  duplicatorChar,
  lineChar,
  lineMask,
  objectChar,
  pascalStringByte,
  pusherChar,
  spinningGunChar,
  starChar,
  starColorAfterDraw,
  toInt16,
  transporterChar,
} from './drawProcs'

const ch = (s: string): number => s.charCodeAt(0)
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i)

describe('Pascal integer and string semantics', () => {
  it('toInt16 wraps like a 16-bit integer and maps non-finite to 0', () => {
    expect(toInt16(32767)).toBe(32767)
    expect(toInt16(32768)).toBe(-32768)
    expect(toInt16(65536)).toBe(0)
    expect(toInt16(-1)).toBe(-1)
    expect(toInt16(2.9)).toBe(2)
    expect(toInt16(Number.NaN)).toBe(0)
    expect(toInt16(Number.POSITIVE_INFINITY)).toBe(0)
  })

  it('pascalStringByte: [0] = length, 1..len = chars, zero tail to 255, other memory unmodelled', () => {
    const s = [65, 66, 67]
    expect(pascalStringByte(s, 0)).toBe(3)
    expect(pascalStringByte(s, 1)).toBe(65)
    expect(pascalStringByte(s, 3)).toBe(67)
    expect(pascalStringByte(s, 4)).toBe(0)
    expect(pascalStringByte(s, 255)).toBe(0)
    expect(pascalStringByte(s, 256)).toBeUndefined()
    expect(pascalStringByte(s, -1)).toBeUndefined()
  })
})

describe('constants (GAME.PAS / ELEMENTS.PAS)', () => {
  it('LineChars = #249#208#210#186#181#188#187#185#198#200#201#204#205#202#203#206', () => {
    expect(LINE_CHARS).toEqual([249, 208, 210, 186, 181, 188, 187, 185, 198, 200, 201, 204, 205, 202, 203, 206])
  })

  it("TransporterNSChars '^~^-v_v-', TransporterEWChars '(<('#179')>)'#179, StarAnimChars #179'/'#196'\\'", () => {
    expect(String.fromCharCode(...TRANSPORTER_NS_CHARS)).toBe('^~^-v_v-')
    expect(TRANSPORTER_EW_CHARS).toEqual([ch('('), ch('<'), ch('('), 179, ch(')'), ch('>'), ch(')'), 179])
    expect(STAR_ANIM_CHARS).toEqual([179, ch('/'), 196, ch('\\')])
  })

  it('Stats[-1] with an intact edge ring (02 §19, 04 §1)', () => {
    expect(STATS_MINUS_ONE).toEqual({ x: 0, y: 1, stepX: 256, stepY: 256, cycle: 256, p1: 0, p2: 1, p3: 0 })
  })
})

describe('ElementLineDraw (02 §11.1)', () => {
  it('maps every mask N=1 S=2 W=4 E=8 to its LineChars entry', () => {
    const expected = [249, 208, 210, 186, 181, 188, 187, 185, 198, 200, 201, 204, 205, 202, 203, 206]
    for (const mask of range(16)) expect(lineChar(mask)).toBe(expected[mask])
  })

  it('counts only Line (31) and Board edge (1) neighbours', () => {
    // (5,5) surrounded by: N line, S board edge, W normal wall, E blink ray.
    const at = (x: number, y: number): number =>
      x === 5 && y === 4 ? 31 : x === 5 && y === 6 ? 1 : x === 4 && y === 5 ? 22 : x === 6 && y === 5 ? 33 : 0
    expect(lineMask(5, 5, at)).toBe(1 | 2)
    expect(lineChar(lineMask(5, 5, at))).toBe(186) // ║
  })

  it('neighbour order is N, S, W, E (NeighborDeltaX/Y)', () => {
    const only = (nx: number, ny: number) => (x: number, y: number) => (x === nx && y === ny ? 31 : 0)
    expect(lineMask(5, 5, only(5, 4))).toBe(1)
    expect(lineMask(5, 5, only(5, 6))).toBe(2)
    expect(lineMask(5, 5, only(4, 5))).toBe(4)
    expect(lineMask(5, 5, only(6, 5))).toBe(8)
  })
})

describe('tick-animated DrawProcs (02 §11.2)', () => {
  it('ElementSpinningGunDraw: ↑ ↑ → → ↓ ↓ ← ← (CurrentTick mod 8), tick 0 = ↑', () => {
    expect(range(8).map(spinningGunChar)).toEqual([24, 24, 26, 26, 25, 25, 27, 27])
    expect(spinningGunChar(8)).toBe(24)
    expect(spinningGunChar(420)).toBe(25) // 420 mod 8 = 4
  })

  it('ElementConveyorCWDraw: │ / ─ \\ every 3 ticks (def Cycle 3), tick 0 = │', () => {
    expect(range(12).map(conveyorCwChar)).toEqual([179, 179, 179, 47, 47, 47, 196, 196, 196, 92, 92, 92])
  })

  it('ElementConveyorCCWDraw: \\ ─ / │ every 2 ticks (def Cycle 2), tick 0 = \\', () => {
    expect(range(8).map(conveyorCcwChar)).toEqual([92, 92, 196, 196, 47, 47, 179, 179])
  })

  it('ElementStarDraw glyph: │ / ─ \\ (CurrentTick mod 4), tick 0 = │', () => {
    expect(range(5).map(starChar)).toEqual([179, 47, 196, 92, 179])
  })

  it('negative ticks follow Turbo Pascal mod (never happens in ZZT; no throw)', () => {
    expect(spinningGunChar(-1)).toBe(27) // -1 mod 8 = -1 → else
    expect(conveyorCwChar(-3)).toBe(92) // (-3 div 3) mod 4 = -1 → else
    expect(starChar(-4)).toBe(179) // -4 mod 4 = 0 → index 1
    expect(starChar(-1)).toBe(4) // index 0 = length byte
    expect(starChar(-2)).toBe(UNMODELLED_GLYPH)
  })

  it('ElementStarDraw colour: +1 on a byte, > 15 → 9 (02 §11.2)', () => {
    expect(starColorAfterDraw(0x0f)).toBe(0x09)
    expect(starColorAfterDraw(0x09)).toBe(0x0a)
    expect(starColorAfterDraw(0x0e)).toBe(0x0f)
    expect(starColorAfterDraw(0x10)).toBe(0x09)
    expect(starColorAfterDraw(0xfe)).toBe(0x09)
    expect(starColorAfterDraw(0xff)).toBe(0x00)
    expect(starColorAfterDraw(0x00)).toBe(0x01)
    expect(starColorAfterDraw(0x08)).toBe(0x09)
  })
})

describe('ElementTransporterDraw (02 §11.2)', () => {
  const t = (stepX: number, stepY: number, cycle = 2) => ({ stepX, stepY, cycle, p1: 0 })

  it('tick 0 shows the first frame of each direction', () => {
    expect(transporterChar(t(0, -1), 0)).toBe(ch('^'))
    expect(transporterChar(t(0, 1), 0)).toBe(ch('v'))
    expect(transporterChar(t(-1, 0), 0)).toBe(ch('('))
    expect(transporterChar(t(1, 0), 0)).toBe(ch(')'))
    expect(transporterChar(t(0, 0), 0)).toBe(ch('^')) // NS index 3 (derived)
  })

  it('frame = (CurrentTick div stat Cycle) mod 4', () => {
    const north = range(8).map((tick) => transporterChar(t(0, -1, 2), tick))
    expect(String.fromCharCode(...north)).toBe('^^~~^^--')
    const south = range(4).map((tick) => transporterChar(t(0, 1, 1), tick))
    expect(String.fromCharCode(...south)).toBe('v_v-')
    expect(range(4).map((tick) => transporterChar(t(-1, 0, 1), tick))).toEqual([ch('('), ch('<'), ch('('), 179])
    expect(range(4).map((tick) => transporterChar(t(1, 0, 1), tick))).toEqual([ch(')'), ch('>'), ch(')'), 179])
    expect(String.fromCharCode(...range(4).map((tick) => transporterChar(t(0, 0, 1), tick)))).toBe('^-v_')
  })

  it('EW table whenever StepX ≠ 0, even with StepY ≠ 0', () => {
    expect(transporterChar(t(1, -1), 0)).toBe(ch(')'))
  })

  it('Cycle 0 (engine: division by zero, 04 S-CYC-3) draws frame 0 instead of throwing', () => {
    expect(transporterChar(t(0, -1, 0), 0)).toBe(ch('^'))
    expect(transporterChar(t(1, 0, 0), 7)).toBe(ch(')'))
  })

  it('steps outside −1..1 read past the string: zero tail, length byte, or unmodelled memory', () => {
    expect(transporterChar(t(0, 2, 1), 0)).toBe(ch('v')) // index 7
    expect(transporterChar(t(0, 2, 1), 2)).toBe(0) // index 9: zero tail
    expect(transporterChar(t(0, -2, 1), 1)).toBe(8) // index 0: length byte
    expect(transporterChar(t(0, -2, 1), 0)).toBe(UNMODELLED_GLYPH) // index −1
  })

  it('a stat-less transporter (Stats[-1]: StepX 256, Cycle 256) indexes 515: garbage → placeholder', () => {
    expect(transporterChar(STATS_MINUS_ONE, 0)).toBe(UNMODELLED_GLYPH)
  })
})

describe('state-dependent DrawProcs (02 §11.3)', () => {
  it('ElementBombDraw: P1 ≤ 1 → ♂ (11), else 48 + P1 as a byte', () => {
    expect(bombChar(0)).toBe(11)
    expect(bombChar(1)).toBe(11)
    expect(bombChar(2)).toBe(ch('2'))
    expect(bombChar(9)).toBe(ch('9'))
    expect(bombChar(10)).toBe(ch(':'))
    expect(bombChar(255)).toBe((48 + 255) & 0xff)
  })

  it('ElementDuplicatorDraw: P1 1..5 → · ∙ ° o O, else ·', () => {
    expect(range(7).map(duplicatorChar)).toEqual([250, 250, 249, 248, 111, 79, 250])
    expect(duplicatorChar(255)).toBe(250)
  })

  it('ElementObjectDraw: P1 is the character', () => {
    expect(objectChar(2)).toBe(2)
    expect(objectChar(0)).toBe(0)
    expect(objectChar(255)).toBe(255)
  })

  it('ElementPusherDraw: StepX 1 ►, −1 ◄, else StepY −1 ▲, else ▼', () => {
    expect(pusherChar(1, 0)).toBe(16)
    expect(pusherChar(-1, 0)).toBe(17)
    expect(pusherChar(0, -1)).toBe(30)
    expect(pusherChar(0, 1)).toBe(31)
    expect(pusherChar(0, 0)).toBe(31)
    expect(pusherChar(1, -1)).toBe(16)
    expect(pusherChar(STATS_MINUS_ONE.stepX, STATS_MINUS_ONE.stepY)).toBe(31)
  })

  it('ElementBlinkWallDraw: always ╬ (206)', () => {
    expect(BLINK_WALL_CHAR).toBe(206)
  })
})
