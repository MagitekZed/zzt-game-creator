/**
 * Adversarial verification of the tile renderer against an INDEPENDENT
 * re-derivation of GAME.PAS BoardDrawTile (L366–398) and the ELEMENTS.PAS
 * DrawProcs, written straight from the Pascal source (not from tile.ts).
 *
 * The reference simulates the in-memory TBoard (GAMEVARS.PAS L130–136):
 * `Tiles: array[0..61] of array[0..26] of TTile` with the BoardCreate edge
 * ring (GAME.PAS L291–298), then `StatCount`, then `Stats[0..]`. Stats[−1]
 * (GetStatIdAt → −1, 02 §19 / 04 §1) is decoded from the simulated bytes,
 * not from a hard-coded record. Integer arithmetic is 16-bit (Turbo Pascal
 * `integer`, overflow checks off).
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BOARD_HEIGHT, BOARD_WIDTH, MAX_STATS_INCLUDING_PLAYER, tileIndex, type Board, type Stat } from '../model'
import { E, getElement } from '../elements'
import { createBoard, createPlayerStat } from '../create'
import { parseWorld } from '../format'
import { DARKNESS_GLYPH, cellAttr, cellChar, inTorchLight, packCell, renderBoardCells, tileGlyph, type RenderOptions } from './tile'
import { STATS_MINUS_ONE, UNMODELLED_GLYPH } from './drawProcs'

// ---------------------------------------------------------------------------
// Reference implementation
// ---------------------------------------------------------------------------

const i16 = (n: number): number => (n << 16) >> 16
/** Turbo Pascal `div` / `mod` on 16-bit integers; null = runtime error 200 (division by zero / overflow). */
const tpDiv = (a: number, b: number): number | null => (b === 0 || (a === -32768 && b === -1) ? null : i16(Math.trunc(a / b)))
const tpMod = (a: number, b: number): number => a % b

/** A typed constant `s: string = '...'` occupies 256 bytes: [0] = length, then chars, zero tail (UNVERIFIED tail). */
function tpConstString(chars: number[]): (i: number) => number | null {
  return (i) => (i === 0 ? chars.length : i >= 1 && i <= chars.length ? chars[i - 1] : i > chars.length && i <= 255 ? 0 : null)
}
const LineChars = tpConstString([249, 208, 210, 186, 181, 188, 187, 185, 198, 200, 201, 204, 205, 202, 203, 206])
const TransporterNSChars = tpConstString([...'^~^-v_v-'].map((c) => c.charCodeAt(0)))
const TransporterEWChars = tpConstString([...'(<('].map((c) => c.charCodeAt(0)).concat([179], [...')>)'].map((c) => c.charCodeAt(0)), [179]))
const StarAnimChars = tpConstString([179, '/'.charCodeAt(0), 196, '\\'.charCodeAt(0)])
const NeighborDeltaX = [0, 0, -1, 1]
const NeighborDeltaY = [-1, 1, 0, 0]

interface RefStat {
  X: number
  Y: number
  StepX: number
  StepY: number
  Cycle: number
  P1: number
}

/** The simulated `Board` global, as BoardOpen leaves it after a BoardCreate (edge ring intact). */
class Mem {
  readonly tiles: Uint8Array // [x][y] → (x * 27 + y) * 2: Element, Color
  readonly stats: Stat[]
  constructor(board: Board) {
    this.tiles = new Uint8Array(62 * 27 * 2)
    for (let x = 0; x <= 61; x++) {
      for (let y = 0; y <= 26; y++) {
        const o = (x * 27 + y) * 2
        if (x === 0 || x === 61 || y === 0 || y === 26) {
          this.tiles[o] = E.BOARD_EDGE // TileBoardEdge = (E_BOARD_EDGE, $00)
          this.tiles[o + 1] = 0
        } else {
          this.tiles[o] = board.elements[tileIndex(x, y)]
          this.tiles[o + 1] = board.colors[tileIndex(x, y)]
        }
      }
    }
    this.stats = board.stats
  }
  get statCount(): number {
    return this.stats.length - 1
  }
  element(x: number, y: number): number {
    return this.tiles[(x * 27 + y) * 2]
  }
  color(x: number, y: number): number {
    return this.tiles[(x * 27 + y) * 2 + 1]
  }
  /** Stats[-1]: the 33 bytes before Stats[0] = last 31 bytes of Tiles + StatCount (int16 LE). */
  statMinusOne(): RefStat {
    const b = new Uint8Array(33)
    b.set(this.tiles.subarray(this.tiles.length - 31), 0)
    b[31] = this.statCount & 0xff
    b[32] = (this.statCount >> 8) & 0xff
    const w = (o: number): number => i16(b[o] | (b[o + 1] << 8))
    return { X: b[0], Y: b[1], StepX: w(2), StepY: w(4), Cycle: w(6), P1: b[8] }
  }
  stat(i: number): RefStat {
    if (i === -1) return this.statMinusOne()
    const s = this.stats[i]
    return { X: s.x, Y: s.y, StepX: s.stepX, StepY: s.stepY, Cycle: s.cycle, P1: s.p1 }
  }
  /** GetStatIdAt, line by line (Stats[StatCount + 1] is compared but the result is −1 anyway). */
  getStatIdAt(x: number, y: number): number {
    let i = -1
    for (;;) {
      i = i + 1
      const s = this.stats[i]
      const match = s !== undefined && s.x === x && s.y === y
      if (match || i > this.statCount) break
    }
    return i > this.statCount ? -1 : i
  }
}

interface RefOpts {
  editor: boolean
  tick: number
  /** Board.Info.IsDark and not ForceDarknessOff. */
  darkness: boolean
  /** TorchTicks > 0 with the torch at Stats[0]. */
  torch: boolean
  mono: boolean
}

/** BoardDrawTile; null = the engine has no defined result (crash or unmodelled memory). */
function refDrawTile(m: Mem, x: number, y: number, o: RefOpts): { char: number; attr: number } | null {
  const element = m.element(x, y)
  const def = getElement(element, o.editor ? 'editor' : 'game')
  const p = m.stats[0]
  const torchLit =
    o.torch && p !== undefined && i16(i16(i16(p.x - x) * i16(p.x - x)) + i16(i16(i16(p.y - y) * i16(p.y - y)) * 2)) < 50
  const mono = (c: number): number =>
    !o.mono ? c & 0xff : (c & 0x08) === 0x08 ? ((c & 0xf0) === 0 ? 0x0f : 0x7f) : (c & 0x07) !== 0 ? 0x07 : 0x70
  if (!(!o.darkness || def.visibleInDark || torchLit)) return { char: 176, attr: mono(0x07) }
  if (element === E.EMPTY) return { char: 32, attr: mono(0x0f) }
  if (def.hasDrawProc) {
    let ch: number | null
    let color = m.color(x, y)
    switch (element) {
      case E.SPINNING_GUN: {
        const r = tpMod(o.tick, 8)
        ch = r === 0 || r === 1 ? 24 : r === 2 || r === 3 ? 26 : r === 4 || r === 5 ? 25 : 27
        break
      }
      case E.LINE: {
        let v = 1
        let shift = 1
        for (let i = 0; i <= 3; i++) {
          const n = m.element(x + NeighborDeltaX[i], y + NeighborDeltaY[i])
          if (n === E.LINE || n === E.BOARD_EDGE) v = v + shift
          shift = shift << 1
        }
        ch = LineChars(v)
        break
      }
      case E.CONVEYOR_CW: {
        const f = tpMod(tpDiv(o.tick, 3)!, 4)
        ch = f === 0 ? 179 : f === 1 ? 47 : f === 2 ? 196 : 92
        break
      }
      case E.CONVEYOR_CCW: {
        const f = tpMod(tpDiv(o.tick, 2)!, 4)
        ch = f === 3 ? 179 : f === 2 ? 47 : f === 1 ? 196 : 92
        break
      }
      case E.BOMB: {
        const s = m.stat(m.getStatIdAt(x, y))
        ch = s.P1 <= 1 ? 11 : (48 + s.P1) & 0xff
        break
      }
      case E.TRANSPORTER: {
        const s = m.stat(m.getStatIdAt(x, y))
        const d = tpDiv(o.tick, s.Cycle)
        if (d === null) return null // runtime error 200
        const f = tpMod(d, 4)
        ch = s.StepX === 0 ? TransporterNSChars(i16(i16(s.StepY * 2) + 3 + f)) : TransporterEWChars(i16(i16(s.StepX * 2) + 3 + f))
        break
      }
      case E.STAR:
        ch = StarAnimChars(tpMod(o.tick, 4) + 1)
        color = (color + 1) & 0xff
        if (color > 15) color = 9
        break
      case E.BLINK_WALL:
        ch = 206
        break
      case E.DUPLICATOR: {
        const p1 = m.stat(m.getStatIdAt(x, y)).P1
        ch = p1 === 1 ? 250 : p1 === 2 ? 249 : p1 === 3 ? 248 : p1 === 4 ? 111 : p1 === 5 ? 79 : 250
        break
      }
      case E.OBJECT:
        ch = m.stat(m.getStatIdAt(x, y)).P1
        break
      case E.PUSHER: {
        const s = m.stat(m.getStatIdAt(x, y))
        ch = s.StepX === 1 ? 16 : s.StepX === -1 ? 17 : s.StepY === -1 ? 30 : 31
        break
      }
      default:
        ch = 63 // ElementDefaultDraw
    }
    if (ch === null) return null // string index outside the 256-byte constant
    return { char: ch, attr: mono(color) }
  }
  if (element < E.TEXT_BLUE) return { char: def.char, attr: mono(m.color(x, y)) }
  if (element > E.TEXT_WHITE) return null // ElementDefs past the array: garbage
  if (element === E.TEXT_WHITE) return { char: m.color(x, y), attr: mono(0x0f) }
  if (o.mono) return { char: m.color(x, y), attr: mono((element - E.TEXT_BLUE + 1) * 16) }
  return { char: m.color(x, y), attr: mono((element - E.TEXT_BLUE + 1) * 16 + 0x0f) }
}

function refOpts(board: Board, opts: RenderOptions): RefOpts {
  const editor = opts.mode === 'editor'
  return {
    editor,
    tick: i16(opts.tick ?? 0),
    darkness: opts.dark ?? (!editor && board.info.isDark !== 0),
    torch: opts.torch === 'player',
    mono: opts.monochrome === true,
  }
}

/** Compares renderBoardCells with the reference on every tile; returns the number of tiles compared. */
function diffBoard(board: Board, opts: RenderOptions): number {
  const m = new Mem(board)
  const ro = refOpts(board, opts)
  const cells = renderBoardCells(board, opts)
  let compared = 0
  const mismatches: string[] = []
  for (let y = 1; y <= BOARD_HEIGHT; y++) {
    for (let x = 1; x <= BOARD_WIDTH; x++) {
      const want = refDrawTile(m, x, y, ro)
      const got = cells[tileIndex(x, y)]
      if (want === null) {
        // Engine-undefined: the renderer must still give a byte pair.
        expect(got).toBeGreaterThanOrEqual(0)
        continue
      }
      compared++
      if (got !== packCell(want.char, want.attr) && mismatches.length < 10) {
        mismatches.push(
          `(${x},${y}) e=${board.elements[tileIndex(x, y)]} c=${board.colors[tileIndex(x, y)]}: got ${cellChar(got)}/$${cellAttr(got).toString(16)} want ${want.char}/$${want.attr.toString(16)}`,
        )
      }
    }
  }
  expect(mismatches, JSON.stringify(opts)).toEqual([])
  return compared
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

const DEMO = new Uint8Array(readFileSync(new URL('../__fixtures__/DEMO.ZZT', import.meta.url)))
const demo = parseWorld(DEMO).world

const VIEWS: RenderOptions[] = [
  { mode: 'editor' },
  { mode: 'game' },
  { mode: 'game', torch: 'player' },
  { mode: 'game', dark: true, torch: 'player', monochrome: true },
  { mode: 'editor', dark: true, torch: 'player' },
  { mode: 'editor', monochrome: true },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 13, 419, 420].map((tick): RenderOptions => ({ mode: 'game', tick })),
]

describe('independent BoardDrawTile reference (GAME.PAS L366–398)', () => {
  it('Stats[-1] decoded from the simulated TBoard bytes equals STATS_MINUS_ONE (02 §19, 04 §1)', () => {
    const s = new Mem(createBoard()).statMinusOne()
    expect(s).toEqual({
      X: STATS_MINUS_ONE.x,
      Y: STATS_MINUS_ONE.y,
      StepX: STATS_MINUS_ONE.stepX,
      StepY: STATS_MINUS_ONE.stepY,
      Cycle: STATS_MINUS_ONE.cycle,
      P1: STATS_MINUS_ONE.p1,
    })
  })

  it('matches every tile of every DEMO.ZZT board in every view', () => {
    let compared = 0
    for (const b of demo.boards) for (const opts of VIEWS) compared += diffBoard(b, opts)
    expect(compared).toBe(demo.boards.length * VIEWS.length * 1500)
  })

  it('matches random boards with arbitrary element/colour bytes and hostile stats', () => {
    let s = 0x1234567
    const next = (): number => {
      s ^= s << 13
      s >>>= 0
      s ^= s >>> 17
      s ^= s << 5
      s >>>= 0
      return s
    }
    for (let round = 0; round < 40; round++) {
      const elements = new Uint8Array(1500)
      const colors = new Uint8Array(1500)
      for (let i = 0; i < 1500; i++) {
        elements[i] = next() % 5 === 0 ? next() & 0xff : next() % 54
        colors[i] = next() & 0xff
      }
      const stats: Stat[] = []
      const n = 1 + (next() % 170)
      for (let i = 0; i < n; i++) {
        const small = (): number => (next() % 5) - 2
        const any = (): number => i16(next() & 0xffff)
        stats.push({
          ...createPlayerStat(next() % 4 === 0 ? next() & 0xff : 1 + (next() % 60), next() % 4 === 0 ? next() & 0xff : 1 + (next() % 25)),
          stepX: next() % 4 === 0 ? any() : small(),
          stepY: next() % 4 === 0 ? any() : small(),
          cycle: next() % 6 === 0 ? 0 : next() % 3 === 0 ? any() : 1 + (next() % 4),
          p1: next() & 0xff,
        })
      }
      const base = createBoard()
      const board: Board = { ...base, elements, colors, stats, info: { ...base.info, isDark: next() & 1 } }
      const tick = i16(next() & 0xffff)
      for (const opts of [
        { mode: 'editor' },
        { mode: 'game', tick },
        { mode: 'game', tick: next() % 421, torch: 'player' },
        { mode: 'game', dark: true, torch: 'player', monochrome: true, tick: -(next() % 50) },
      ] as RenderOptions[]) {
        diffBoard(board, opts)
      }
    }
  })
})

describe('signedness and overflow edge cases', () => {
  const blank = (): Board => {
    const b = createBoard()
    return { ...b, elements: new Uint8Array(1500), colors: new Uint8Array(1500) }
  }

  it('torch test wraps like 16-bit Sqr: a player stat at X 255 (invalid) lights far tiles in the engine', () => {
    // Sqr(255 - 60) = 38025 → −27511 as a 16-bit integer, so the sum is < 50.
    const b: Board = { ...blank(), info: { ...blank().info, isDark: 1 }, stats: [{ ...createPlayerStat(255, 1) }] }
    expect(inTorchLight(255, 1, 60, 1)).toBe(true)
    expect(tileGlyph(b, 60, 1, { mode: 'game', torch: 'player' })).toEqual({ char: 32, attr: 0x0f })
    // |dx| ≤ 181 does not overflow: X 200 at x 60 → dx 140 → 19600, unlit.
    expect(inTorchLight(200, 1, 60, 1)).toBe(false)
    // The normal ellipse is unchanged.
    expect(inTorchLight(30, 12, 37, 12)).toBe(true)
    expect(inTorchLight(30, 12, 38, 12)).toBe(false)
    diffBoard(b, { mode: 'game', torch: 'player' })
  })

  it('stat fields given as unsigned 16-bit words read as signed integers', () => {
    const b = blank()
    const e = b.elements.slice()
    e[tileIndex(5, 5)] = E.PUSHER
    e[tileIndex(6, 5)] = E.PUSHER
    e[tileIndex(7, 5)] = E.TRANSPORTER
    const board: Board = {
      ...b,
      elements: e,
      stats: [
        ...b.stats,
        { ...createPlayerStat(5, 5), stepX: 0xffff, stepY: 0 }, // −1 → ◄
        { ...createPlayerStat(6, 5), stepX: 0, stepY: 0xffff }, // ▲
        { ...createPlayerStat(7, 5), stepX: 0, stepY: 0xffff, cycle: 0xffff }, // north, Cycle −1
      ],
    }
    expect(tileGlyph(board, 5, 5).char).toBe(17)
    expect(tileGlyph(board, 6, 5).char).toBe(30)
    expect(tileGlyph(board, 7, 5).char).toBe('^'.charCodeAt(0))
    // tick 1, Cycle −1: 1 div −1 = −1, −1 mod 4 = −1 → index 0 = the length byte (8).
    expect(tileGlyph(board, 7, 5, { mode: 'game', tick: 1 }).char).toBe(8)
  })

  it('bomb P1 255 → Chr((48 + 255) mod 256) = "/"', () => {
    const b = blank()
    const e = b.elements.slice()
    e[tileIndex(5, 5)] = E.BOMB
    const board: Board = { ...b, elements: e, stats: [...b.stats, { ...createPlayerStat(5, 5), p1: 255 }] }
    expect(tileGlyph(board, 5, 5).char).toBe(47)
  })

  it('a full 151-stat board and an over-full 200-stat board: the lowest stat index at a tile wins', () => {
    const b = blank()
    const e = b.elements.slice()
    for (let i = 1; i <= 60; i++) e[tileIndex(i, 3)] = E.OBJECT
    const stats: Stat[] = [b.stats[0]]
    for (let i = 1; i < 200; i++) stats.push({ ...createPlayerStat(((i - 1) % 60) + 1, 3), p1: i & 0xff })
    const full: Board = { ...b, elements: e, stats: stats.slice(0, MAX_STATS_INCLUDING_PLAYER) }
    const over: Board = { ...b, elements: e, stats }
    expect(tileGlyph(full, 1, 3).char).toBe(1)
    expect(tileGlyph(full, 30, 3).char).toBe(30)
    expect(renderBoardCells(over)[tileIndex(1, 3)] & 0xff).toBe(1) // stat 1, not 61 or 121
    diffBoard(full, { mode: 'editor' })
    diffBoard(over, { mode: 'game', tick: 7 })
  })

  it('a board with no stats (StatCount −1) draws stat-dependent elements from Stats[-1]', () => {
    const b = blank()
    const e = b.elements.slice()
    e[tileIndex(5, 5)] = E.OBJECT
    e[tileIndex(6, 5)] = E.BOMB
    e[tileIndex(7, 5)] = E.TRANSPORTER
    const board: Board = { ...b, elements: e, stats: [] }
    expect(tileGlyph(board, 5, 5).char).toBe(0)
    expect(tileGlyph(board, 6, 5).char).toBe(11)
    expect(tileGlyph(board, 7, 5).char).toBe(UNMODELLED_GLYPH)
    expect(tileGlyph(board, 7, 5, { mode: 'game', torch: 'player', dark: true })).toEqual(DARKNESS_GLYPH)
  })

  it('a stat placed on the in-memory edge (x 0 or 61) never matches a playfield tile', () => {
    const b = blank()
    const e = b.elements.slice()
    e[tileIndex(1, 1)] = E.OBJECT
    const board: Board = { ...b, elements: e, stats: [...b.stats, { ...createPlayerStat(0, 1), p1: 65 }, { ...createPlayerStat(61, 1), p1: 66 }] }
    expect(tileGlyph(board, 1, 1).char).toBe(0) // Stats[-1].P1
    diffBoard(board, { mode: 'editor' })
  })

  it('short or empty tile arrays do not throw (treated as Empty / colour 0)', () => {
    const b = createBoard()
    const broken: Board = { ...b, elements: new Uint8Array(10), colors: new Uint8Array(0) }
    expect(() => renderBoardCells(broken, { mode: 'game', torch: 'player', dark: true })).not.toThrow()
    expect(tileGlyph(broken, 60, 25)).toEqual({ char: 32, attr: 0x0f })
  })

  it('non-integer, NaN and infinite ticks and coordinates never throw', () => {
    const b = createBoard()
    for (const tick of [NaN, Infinity, -Infinity, 1.5, 1e12, -32769]) {
      expect(() => renderBoardCells(b, { mode: 'game', tick })).not.toThrow()
    }
    for (const [x, y] of [
      [NaN, 1],
      [1.5, 1],
      [0, 0],
      [61, 26],
      [-1e9, 1e9],
    ]) {
      expect(() => tileGlyph(b, x, y)).not.toThrow()
    }
  })
})
