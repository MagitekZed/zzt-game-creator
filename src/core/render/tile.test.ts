/**
 * BoardDrawTile (GAME.PAS L366–398) on synthetic boards: 02-elements.md §7,
 * §10, §11, §14.4, §15, §16, §19.
 */

import { describe, expect, it } from 'vitest'
import { BOARD_HEIGHT, BOARD_WIDTH, tileIndex, type Board, type Stat } from '../model'
import { E } from '../elements'
import { createBoard, createPlayerStat } from '../create'
import {
  BOARD_EDGE_GLYPH,
  DARKNESS_GLYPH,
  EMPTY_GLYPH,
  cellAttr,
  cellChar,
  inTorchLight,
  monochromeAttr,
  packCell,
  renderBoardCells,
  tileGlyph,
  type RenderOptions,
} from './tile'
import { UNMODELLED_GLYPH } from './drawProcs'

type TileSpec = readonly [x: number, y: number, element: number, color: number]

/** A copy of `base` (default: BoardCreate) with tiles overwritten and stats appended. Never mutates `base`. */
function boardWith(tiles: readonly TileSpec[], stats: ReadonlyArray<Partial<Stat>> = [], base: Board = createBoard()): Board {
  const elements = base.elements.slice()
  const colors = base.colors.slice()
  for (const [x, y, e, c] of tiles) {
    elements[tileIndex(x, y)] = e
    colors[tileIndex(x, y)] = c
  }
  return { ...base, elements, colors, stats: [...base.stats, ...stats.map((s) => ({ ...createPlayerStat(0, 0), ...s }))] }
}

/** An all-Empty board (no border) with only the player stat at (30, 12) and no player tile. */
function blankBoard(): Board {
  const b = createBoard()
  return { ...b, elements: new Uint8Array(1500), colors: new Uint8Array(1500) }
}

const EDITOR: RenderOptions = { mode: 'editor' }
const GAME: RenderOptions = { mode: 'game' }
const ch = (s: string): number => s.charCodeAt(0)

describe('BoardDrawTile basics (02 §10)', () => {
  it('player from BoardCreate: ☻ (2) on $1F', () => {
    const b = createBoard()
    expect(tileGlyph(b, 30, 12, EDITOR)).toEqual({ char: 2, attr: 0x1f })
    expect(tileGlyph(b, 30, 12, GAME)).toEqual({ char: 2, attr: 0x1f })
  })

  it('Empty is always a space on $0F, whatever its stored colour', () => {
    const b = boardWith([
      [10, 10, E.EMPTY, 0x70],
      [11, 10, E.EMPTY, 0xff],
      [12, 10, E.EMPTY, 0x00],
    ])
    for (const x of [10, 11, 12]) {
      expect(tileGlyph(b, x, 10, EDITOR)).toEqual(EMPTY_GLYPH)
      expect(tileGlyph(b, x, 10, GAME)).toEqual({ char: 32, attr: 0x0f })
    }
  })

  it('plain elements draw Character in the tile colour, blink bit kept', () => {
    const b = boardWith([
      [5, 5, E.NORMAL, 0x0e],
      [6, 5, E.WATER, 0xf9],
      [7, 5, E.SOLID, 0x4c],
      [8, 5, E.FAKE, 0x0a],
      [9, 5, E.GEM, 0x8d],
    ])
    expect(tileGlyph(b, 5, 5)).toEqual({ char: 178, attr: 0x0e })
    expect(tileGlyph(b, 6, 5)).toEqual({ char: 176, attr: 0xf9 })
    expect(tileGlyph(b, 7, 5)).toEqual({ char: 219, attr: 0x4c })
    expect(tileGlyph(b, 8, 5)).toEqual({ char: 178, attr: 0x0a })
    expect(tileGlyph(b, 9, 5)).toEqual({ char: 4, attr: 0x8d })
  })

  it('elements 1, 2, 3 and 46 inside the board draw a space in the tile colour (02 §10 step 6, 04 E-ID-2)', () => {
    const b = boardWith([
      [5, 5, E.BOARD_EDGE, 0x4e],
      [6, 5, E.MESSAGE_TIMER, 0x1f],
      [7, 5, E.MONITOR, 0x07],
      [8, 5, 46, 0x2a],
    ])
    expect(tileGlyph(b, 5, 5)).toEqual({ char: 32, attr: 0x4e })
    expect(tileGlyph(b, 6, 5)).toEqual({ char: 32, attr: 0x1f })
    expect(tileGlyph(b, 7, 5)).toEqual({ char: 32, attr: 0x07 })
    expect(tileGlyph(b, 8, 5)).toEqual({ char: 32, attr: 0x2a })
  })

  it('coordinates outside the playfield return the edge-ring tile and never throw', () => {
    const b = createBoard()
    expect(tileGlyph(b, 0, 1)).toEqual(BOARD_EDGE_GLYPH)
    expect(tileGlyph(b, 61, 25)).toEqual(BOARD_EDGE_GLYPH)
    expect(tileGlyph(b, 1, 26)).toEqual(BOARD_EDGE_GLYPH)
    expect(tileGlyph(b, 1.5, 3)).toEqual(BOARD_EDGE_GLYPH)
  })
})

describe('Invisible (28): editor ░ vs game space (02 §7)', () => {
  const b = boardWith([[20, 5, E.INVISIBLE, 0x0e]])
  it('editor (InitElementsEditor): ░ (176) in the tile colour', () => {
    expect(tileGlyph(b, 20, 5, EDITOR)).toEqual({ char: 176, attr: 0x0e })
  })
  it('game (InitElementsGame): space in the tile colour', () => {
    expect(tileGlyph(b, 20, 5, GAME)).toEqual({ char: 32, attr: 0x0e })
  })
})

describe('text elements 47..53 (02 §16)', () => {
  it('glyph = colour byte; attribute $1F..$6F, 53 → $0F', () => {
    const tiles: TileSpec[] = [47, 48, 49, 50, 51, 52, 53].map((e, i) => [10 + i, 3, e, ch('A') + i])
    const b = boardWith(tiles)
    const attrs = [0x1f, 0x2f, 0x3f, 0x4f, 0x5f, 0x6f, 0x0f]
    tiles.forEach(([x, y], i) => {
      expect(tileGlyph(b, x, y, EDITOR)).toEqual({ char: ch('A') + i, attr: attrs[i] })
      expect(tileGlyph(b, x, y, GAME)).toEqual({ char: ch('A') + i, attr: attrs[i] })
    })
  })

  it('any byte is drawn, including 0 and 255', () => {
    const b = boardWith([
      [5, 5, E.TEXT_RED, 0x00],
      [6, 5, E.TEXT_WHITE, 0xff],
    ])
    expect(tileGlyph(b, 5, 5)).toEqual({ char: 0, attr: 0x4f })
    expect(tileGlyph(b, 6, 5)).toEqual({ char: 255, attr: 0x0f })
  })

  it('monochrome: 47..52 use ((e − 47) + 1) * 16, then the BW80 mapping → $70; 53 stays $0F', () => {
    const b = boardWith([
      [5, 5, E.TEXT_BLUE, ch('x')],
      [6, 5, E.TEXT_YELLOW, ch('y')],
      [7, 5, E.TEXT_WHITE, ch('z')],
    ])
    const mono: RenderOptions = { mode: 'editor', monochrome: true }
    expect(tileGlyph(b, 5, 5, mono)).toEqual({ char: ch('x'), attr: 0x70 })
    expect(tileGlyph(b, 6, 5, mono)).toEqual({ char: ch('y'), attr: 0x70 })
    expect(tileGlyph(b, 7, 5, mono)).toEqual({ char: ch('z'), attr: 0x0f })
  })
})

describe('element IDs 54..255 (04 E-ID-1; derived, UNVERIFIED)', () => {
  it('take the text branch with the byte-truncated attribute and never throw', () => {
    const b = boardWith([
      [5, 5, 54, 0x41],
      [6, 5, 255, 0x42],
      [7, 5, 100, 0x43],
    ])
    expect(tileGlyph(b, 5, 5)).toEqual({ char: 0x41, attr: 0x8f }) // (8 * 16 + 15)
    expect(tileGlyph(b, 6, 5)).toEqual({ char: 0x42, attr: 0x1f }) // (209 * 16 + 15) mod 256
    expect(tileGlyph(b, 7, 5)).toEqual({ char: 0x43, attr: (54 * 16 + 15) & 0xff })
  })
})

describe('ElementLineDraw on a board (02 §11.1)', () => {
  it('isolated line → ∙ (249); horizontal run middle → ═; walls do not join', () => {
    const b = boardWith([
      [10, 10, E.LINE, 0x0f],
      [20, 10, E.LINE, 0x0f],
      [21, 10, E.LINE, 0x0f],
      [22, 10, E.LINE, 0x0f],
      [23, 10, E.NORMAL, 0x0f],
      [22, 9, E.SOLID, 0x0f],
      [22, 11, E.BLINK_RAY_NS, 0x0f],
    ])
    expect(tileGlyph(b, 10, 10)).toEqual({ char: 249, attr: 0x0f })
    expect(tileGlyph(b, 21, 10).char).toBe(205) // ═ (W, E)
    expect(tileGlyph(b, 20, 10).char).toBe(198) // ╞ (E only)
    expect(tileGlyph(b, 22, 10).char).toBe(181) // ╡ (W only; wall, solid and ray ignored)
  })

  it('a Board edge element inside the board joins', () => {
    const b = boardWith([
      [10, 10, E.LINE, 0x0f],
      [10, 9, E.BOARD_EDGE, 0x00],
    ])
    expect(tileGlyph(b, 10, 10).char).toBe(208) // ╨ (N)
  })

  it('outside the playfield counts as board edge: corners and borders join outward', () => {
    const lines: TileSpec[] = [
      [1, 1, E.LINE, 0x0f],
      [60, 1, E.LINE, 0x0f],
      [1, 25, E.LINE, 0x0f],
      [60, 25, E.LINE, 0x0f],
      [30, 1, E.LINE, 0x0f],
      [1, 12, E.LINE, 0x0f],
    ]
    const b = boardWith(lines, [], blankBoard())
    expect(tileGlyph(b, 1, 1).char).toBe(188) // N + W = ╝
    expect(tileGlyph(b, 60, 1).char).toBe(200) // N + E = ╚
    expect(tileGlyph(b, 1, 25).char).toBe(187) // S + W = ╗
    expect(tileGlyph(b, 60, 25).char).toBe(201) // S + E = ╔
    expect(tileGlyph(b, 30, 1).char).toBe(208) // N = ╨
    expect(tileGlyph(b, 1, 12).char).toBe(181) // W = ╡
  })

  it('every one of the 16 neighbour masks', () => {
    const expected = [249, 208, 210, 186, 181, 188, 187, 185, 198, 200, 201, 204, 205, 202, 203, 206]
    const offsets = [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ] as const
    for (let mask = 0; mask < 16; mask++) {
      const tiles: TileSpec[] = [[30, 12, E.LINE, 0x0b]]
      offsets.forEach(([dx, dy], bit) => {
        if (mask & (1 << bit)) tiles.push([30 + dx, 12 + dy, E.LINE, 0x0b])
      })
      expect(tileGlyph(boardWith(tiles, [], blankBoard()), 30, 12)).toEqual({ char: expected[mask], attr: 0x0b })
    }
  })
})

describe('tick-animated DrawProcs on a board (02 §11.2)', () => {
  const b = boardWith(
    [
      [5, 5, E.CONVEYOR_CW, 0x0c],
      [6, 5, E.CONVEYOR_CCW, 0x0b],
      [7, 5, E.SPINNING_GUN, 0x0a],
      [8, 5, E.STAR, 0x0f],
      [9, 5, E.TRANSPORTER, 0x0e],
      [10, 5, E.TRANSPORTER, 0x0e],
    ],
    [
      { x: 5, y: 5, cycle: 3 },
      { x: 6, y: 5, cycle: 2 },
      { x: 7, y: 5, cycle: 2 },
      { x: 8, y: 5, cycle: 1 },
      { x: 9, y: 5, cycle: 2, stepX: 0, stepY: -1 },
      { x: 10, y: 5, cycle: 1, stepX: 1, stepY: 0 },
    ],
  )

  it('tick 0 frames (the editor view): │ \\ ↑ │ ^ )', () => {
    expect(tileGlyph(b, 5, 5)).toEqual({ char: 179, attr: 0x0c })
    expect(tileGlyph(b, 6, 5)).toEqual({ char: 92, attr: 0x0b })
    expect(tileGlyph(b, 7, 5)).toEqual({ char: 24, attr: 0x0a })
    expect(tileGlyph(b, 8, 5).char).toBe(179)
    expect(tileGlyph(b, 9, 5)).toEqual({ char: ch('^'), attr: 0x0e })
    expect(tileGlyph(b, 10, 5)).toEqual({ char: ch(')'), attr: 0x0e })
  })

  it('opts.tick drives the animation', () => {
    const at = (x: number, tick: number) => tileGlyph(b, x, 5, { mode: 'game', tick }).char
    expect(at(5, 3)).toBe(47)
    expect(at(6, 2)).toBe(196)
    expect(at(7, 2)).toBe(26)
    expect(at(8, 2)).toBe(196)
    expect(at(9, 2)).toBe(ch('~'))
    expect(at(10, 1)).toBe(ch('>'))
    expect(at(7, 65536)).toBe(24) // CurrentTick is a 16-bit integer
  })

  it('star: attribute is the colour after ElementStarDraw (+1, > 15 → 9); the board is not changed', () => {
    const before = b.colors.slice()
    expect(tileGlyph(b, 8, 5).attr).toBe(0x09)
    const s = boardWith([[8, 5, E.STAR, 0x0b]], [{ x: 8, y: 5 }])
    expect(tileGlyph(s, 8, 5).attr).toBe(0x0c)
    expect(tileGlyph(boardWith([[8, 5, E.STAR, 0xff]], [{ x: 8, y: 5 }]), 8, 5).attr).toBe(0x00)
    renderBoardCells(b, GAME)
    expect(b.colors).toEqual(before)
  })
})

describe('state-dependent DrawProcs read the lowest-index stat at the tile (GetStatIdAt)', () => {
  it('bomb digit, duplicator frames, object P1, pusher direction, blink wall', () => {
    const b = boardWith(
      [
        [5, 5, E.BOMB, 0x0d],
        [6, 5, E.BOMB, 0x0d],
        [7, 5, E.DUPLICATOR, 0x0f],
        [8, 5, E.DUPLICATOR, 0x0f],
        [9, 5, E.OBJECT, 0x0e],
        [10, 5, E.PUSHER, 0x0a],
        [11, 5, E.PUSHER, 0x0a],
        [12, 5, E.PUSHER, 0x0a],
        [13, 5, E.PUSHER, 0x0a],
        [14, 5, E.BLINK_WALL, 0x0c],
      ],
      [
        { x: 5, y: 5, p1: 0 },
        { x: 6, y: 5, p1: 7 },
        { x: 7, y: 5, p1: 0 },
        { x: 8, y: 5, p1: 4 },
        { x: 9, y: 5, p1: 1 },
        { x: 10, y: 5, stepX: 1, stepY: 0 },
        { x: 11, y: 5, stepX: -1, stepY: 0 },
        { x: 12, y: 5, stepX: 0, stepY: -1 },
        { x: 13, y: 5, stepX: 0, stepY: 1 },
        { x: 14, y: 5 },
      ],
    )
    expect(tileGlyph(b, 5, 5)).toEqual({ char: 11, attr: 0x0d })
    expect(tileGlyph(b, 6, 5)).toEqual({ char: ch('7'), attr: 0x0d })
    expect(tileGlyph(b, 7, 5)).toEqual({ char: 250, attr: 0x0f })
    expect(tileGlyph(b, 8, 5)).toEqual({ char: 111, attr: 0x0f })
    expect(tileGlyph(b, 9, 5)).toEqual({ char: 1, attr: 0x0e }) // object uses P1
    expect(tileGlyph(b, 10, 5).char).toBe(16)
    expect(tileGlyph(b, 11, 5).char).toBe(17)
    expect(tileGlyph(b, 12, 5).char).toBe(30)
    expect(tileGlyph(b, 13, 5).char).toBe(31)
    expect(tileGlyph(b, 14, 5)).toEqual({ char: 206, attr: 0x0c })
  })

  it('stacked stats: the lowest index wins (GetStatIdAt scans upward)', () => {
    const b = boardWith(
      [[9, 5, E.OBJECT, 0x0e]],
      [
        { x: 9, y: 5, p1: ch('A') },
        { x: 9, y: 5, p1: ch('B') },
      ],
    )
    expect(tileGlyph(b, 9, 5).char).toBe(ch('A'))
    // Stat 0 (the player) on a bomb tile is found first.
    const p = boardWith([[30, 12, E.BOMB, 0x0d]], [{ x: 30, y: 12, p1: 5 }])
    expect(tileGlyph(p, 30, 12).char).toBe(11) // player's P1 = 0
  })

  it('stat-less tiles draw from the derived Stats[−1] (02 §19): ♂ · Chr(0) ▼, transporter placeholder', () => {
    const b = boardWith([
      [5, 5, E.BOMB, 0x0d],
      [6, 5, E.DUPLICATOR, 0x0f],
      [7, 5, E.OBJECT, 0x0e],
      [8, 5, E.PUSHER, 0x0a],
      [9, 5, E.TRANSPORTER, 0x0b],
    ])
    expect(tileGlyph(b, 5, 5)).toEqual({ char: 11, attr: 0x0d })
    expect(tileGlyph(b, 6, 5)).toEqual({ char: 250, attr: 0x0f })
    expect(tileGlyph(b, 7, 5)).toEqual({ char: 0, attr: 0x0e })
    expect(tileGlyph(b, 8, 5)).toEqual({ char: 31, attr: 0x0a })
    expect(tileGlyph(b, 9, 5)).toEqual({ char: UNMODELLED_GLYPH, attr: 0x0b })
  })

  it('transporter with Cycle 0 does not throw (engine: division by zero, 04 S-CYC-3)', () => {
    const b = boardWith([[9, 5, E.TRANSPORTER, 0x0b]], [{ x: 9, y: 5, cycle: 0, stepX: 0, stepY: 1 }])
    expect(tileGlyph(b, 9, 5, { mode: 'game', tick: 17 })).toEqual({ char: ch('v'), attr: 0x0b })
  })
})

describe('dark boards (02 §15)', () => {
  // Dark board: player at (30, 12); a torch at (2, 2), a passage at (59, 24), walls elsewhere.
  const base = createBoard()
  const dark: Board = boardWith(
    [
      [2, 2, E.TORCH, 0x06],
      [59, 24, E.PASSAGE, 0x1f],
      [37, 12, E.NORMAL, 0x0e],
      [38, 12, E.NORMAL, 0x0e],
      [20, 20, E.INVISIBLE, 0x0e],
    ],
    [{ x: 59, y: 24, p3: 1 }],
    { ...base, info: { ...base.info, isDark: 1 } },
  )

  it('editor mode: ForceDarknessOff, everything lit', () => {
    expect(tileGlyph(dark, 10, 10, EDITOR)).toEqual({ char: 32, attr: 0x0f })
    expect(tileGlyph(dark, 1, 1, EDITOR)).toEqual({ char: 178, attr: 0x0e })
  })

  it('game mode: unlit tiles (Empty included) are ░ $07; only Player, Torch, Passage are visible', () => {
    expect(tileGlyph(dark, 10, 10, GAME)).toEqual(DARKNESS_GLYPH)
    expect(tileGlyph(dark, 1, 1, GAME)).toEqual({ char: 176, attr: 0x07 })
    expect(tileGlyph(dark, 30, 12, GAME)).toEqual({ char: 2, attr: 0x1f })
    expect(tileGlyph(dark, 2, 2, GAME)).toEqual({ char: 157, attr: 0x06 })
    expect(tileGlyph(dark, 59, 24, GAME)).toEqual({ char: 240, attr: 0x1f })
  })

  it("torch 'player': lit iff dx² + 2·dy² < 50 around Stats[0]", () => {
    const opts: RenderOptions = { mode: 'game', torch: 'player' }
    expect(tileGlyph(dark, 37, 12, opts)).toEqual({ char: 178, attr: 0x0e }) // dx 7: 49 < 50
    expect(tileGlyph(dark, 38, 12, opts)).toEqual(DARKNESS_GLYPH) // dx 8: 64
    expect(tileGlyph(dark, 34, 16, opts).char).toBe(32) // dx 4, dy 4: 48 → lit Empty
    expect(tileGlyph(dark, 35, 16, opts)).toEqual(DARKNESS_GLYPH) // 25 + 32 = 57
    expect(tileGlyph(dark, 30, 17, opts)).toEqual(DARKNESS_GLYPH) // dy 5: 50, not < 50
    const cells = renderBoardCells(dark, opts)
    let lit = 0
    for (let y = 1; y <= BOARD_HEIGHT; y++) {
      for (let x = 1; x <= BOARD_WIDTH; x++) {
        if (inTorchLight(30, 12, x, y)) {
          lit++
          expect(cells[tileIndex(x, y)]).not.toBe(packCell(176, 0x07))
        }
      }
    }
    expect(lit).toBe(107) // 02 §15
  })

  it('torch at an explicit position; torch on a board without stats is ignored', () => {
    expect(tileGlyph(dark, 3, 3, { mode: 'game', torch: { x: 5, y: 5 } }).char).toBe(32)
    expect(tileGlyph(dark, 30, 12, { mode: 'game', torch: { x: 5, y: 5 } }).char).toBe(2) // player still visible
    const noStats: Board = { ...dark, stats: [] }
    expect(tileGlyph(noStats, 30, 13, { mode: 'game', torch: 'player' })).toEqual(DARKNESS_GLYPH)
  })

  it('dark override: false lights a dark board in game mode; true previews darkness in editor mode', () => {
    expect(tileGlyph(dark, 10, 10, { mode: 'game', dark: false })).toEqual(EMPTY_GLYPH)
    expect(tileGlyph(dark, 10, 10, { mode: 'editor', dark: true })).toEqual(DARKNESS_GLYPH)
    expect(tileGlyph(dark, 30, 12, { mode: 'editor', dark: true }).char).toBe(2)
    const lightBoard = createBoard()
    expect(tileGlyph(lightBoard, 10, 10, { mode: 'game', dark: true })).toEqual(DARKNESS_GLYPH)
  })

  it('Invisible in the torch light: editor-mode darkness preview keeps ░, game shows space', () => {
    const torch = { x: 20, y: 20 } as const
    expect(tileGlyph(dark, 20, 20, { mode: 'game', torch })).toEqual({ char: 32, attr: 0x0e })
    expect(tileGlyph(dark, 20, 20, { mode: 'editor', dark: true, torch })).toEqual({ char: 176, attr: 0x0e })
  })
})

describe('monochrome (VideoWriteTextBW80, 02 §14.4)', () => {
  it('maps attributes to $0F/$7F/$07/$70', () => {
    expect(monochromeAttr(0x0f)).toBe(0x0f)
    expect(monochromeAttr(0x08)).toBe(0x0f)
    expect(monochromeAttr(0x1f)).toBe(0x7f)
    expect(monochromeAttr(0xf9)).toBe(0x7f)
    expect(monochromeAttr(0x07)).toBe(0x07)
    expect(monochromeAttr(0x01)).toBe(0x07)
    expect(monochromeAttr(0x70)).toBe(0x70)
    expect(monochromeAttr(0x10)).toBe(0x70)
    expect(monochromeAttr(0x00)).toBe(0x70)
  })

  it('applies to every drawn tile', () => {
    const b = createBoard()
    const mono: RenderOptions = { mode: 'game', monochrome: true }
    expect(tileGlyph(b, 30, 12, mono)).toEqual({ char: 2, attr: 0x7f })
    expect(tileGlyph(b, 1, 1, mono)).toEqual({ char: 178, attr: 0x0f }) // $0E: bright on black
    expect(tileGlyph(b, 10, 10, mono)).toEqual({ char: 32, attr: 0x0f })
  })
})

describe('renderBoardCells', () => {
  it('returns 1500 cells (attr << 8) | char in tile order, equal to tileGlyph', () => {
    const b = boardWith(
      [
        [3, 3, E.OBJECT, 0x0e],
        [4, 3, E.LINE, 0x0f],
        [5, 3, E.TEXT_CYAN, ch('Q')],
      ],
      [{ x: 3, y: 3, p1: ch('@') }],
    )
    const cells = renderBoardCells(b)
    expect(cells).toBeInstanceOf(Uint16Array)
    expect(cells).toHaveLength(1500)
    expect(cells[tileIndex(30, 12)]).toBe(0x1f02)
    expect(cellChar(cells[tileIndex(3, 3)])).toBe(ch('@'))
    expect(cellAttr(cells[tileIndex(5, 3)])).toBe(0x3f)
    for (let y = 1; y <= BOARD_HEIGHT; y++) {
      for (let x = 1; x <= BOARD_WIDTH; x++) {
        const g = tileGlyph(b, x, y)
        expect(cells[tileIndex(x, y)]).toBe(packCell(g.char, g.attr))
      }
    }
  })

  it('defaults to the editor view', () => {
    const b = boardWith([[5, 5, E.INVISIBLE, 0x0e]])
    expect(renderBoardCells(b)[tileIndex(5, 5)]).toBe(packCell(176, 0x0e))
  })
})

describe('robustness: arbitrary bytes and stats never throw (04 §1, E-ID-1)', () => {
  /** Deterministic xorshift32. */
  function rng(seed: number): () => number {
    let s = seed >>> 0 || 1
    return () => {
      s ^= s << 13
      s >>>= 0
      s ^= s >>> 17
      s ^= s << 5
      s >>>= 0
      return s
    }
  }

  it('random boards render identically through tileGlyph and renderBoardCells in every mode', () => {
    const next = rng(0x5eed)
    for (let round = 0; round < 25; round++) {
      const elements = new Uint8Array(1500)
      const colors = new Uint8Array(1500)
      for (let i = 0; i < 1500; i++) {
        // Bias toward the interesting IDs (0..60) but include everything.
        elements[i] = next() % 4 === 0 ? next() & 0xff : next() % 61
        colors[i] = next() & 0xff
      }
      const stats: Stat[] = []
      const n = next() % 200
      for (let i = 0; i < n; i++) {
        const int16 = (): number => ((next() & 0xffff) << 16) >> 16
        stats.push({
          ...createPlayerStat(next() % 64, next() % 28),
          stepX: next() % 3 === 0 ? int16() : (next() % 3) - 1,
          stepY: next() % 3 === 0 ? int16() : (next() % 3) - 1,
          cycle: next() % 4 === 0 ? 0 : int16(),
          p1: next() & 0xff,
        })
      }
      const base = createBoard()
      const board: Board = { ...base, elements, colors, stats, info: { ...base.info, isDark: next() & 1 } }
      const variants: RenderOptions[] = [
        { mode: 'editor' },
        { mode: 'game', tick: next() % 421 },
        { mode: 'game', tick: -(next() % 1000), torch: 'player', monochrome: true },
        { mode: 'editor', dark: true, torch: { x: next() % 70, y: next() % 30 }, tick: 1e9 },
      ]
      for (const opts of variants) {
        const cells = renderBoardCells(board, opts)
        for (let t = 0; t < 1500; t += 7) {
          const g = tileGlyph(board, (t % 60) + 1, Math.floor(t / 60) + 1, opts)
          expect(cells[t]).toBe(packCell(g.char, g.attr))
          expect(g.char).toBeGreaterThanOrEqual(0)
          expect(g.char).toBeLessThanOrEqual(255)
          expect(g.attr).toBeGreaterThanOrEqual(0)
          expect(g.attr).toBeLessThanOrEqual(255)
        }
      }
    }
  })
})
