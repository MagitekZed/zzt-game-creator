import { describe, expect, it } from 'vitest'
import {
  DEFAULT_HEALTH,
  DEFAULT_MAX_SHOTS,
  PLAYER_START_X,
  PLAYER_START_Y,
  TILE_BOARD_EDGE,
  TILE_BORDER,
  TITLE_SCREEN_TITLE,
  createBoard,
  createBoardInfo,
  createPlayerStat,
  createWorld,
  createWorldInfo,
} from './create'
import { E, ELEMENTS } from './elements'
import { BOARD_HEIGHT, BOARD_TILES, BOARD_WIDTH, KEY_NAMES, MAX_FLAG, tileIndex, type Board } from './model'

const tile = (b: Board, x: number, y: number) => {
  const i = tileIndex(x, y)
  return { element: b.elements[i], color: b.colors[i] }
}

describe('GAME.PAS typed constants', () => {
  it('TileBorder = (E_NORMAL, $0E); TileBoardEdge = (E_BOARD_EDGE, $00)', () => {
    expect(TILE_BORDER).toEqual({ element: 22, color: 0x0e })
    expect(TILE_BOARD_EDGE).toEqual({ element: 1, color: 0x00 })
  })

  it('player start = (BOARD_WIDTH div 2, BOARD_HEIGHT div 2) = (30, 12)', () => {
    expect(PLAYER_START_X).toBe(30)
    expect(PLAYER_START_Y).toBe(12)
  })
})

describe('createBoard (GAME.PAS BoardCreate)', () => {
  const board = createBoard()

  it('title defaults to "" (Board.Name := \'\') and can be given', () => {
    expect(board.title).toBe('')
    expect(createBoard('Cave').title).toBe('Cave')
  })

  it('tile arrays are 60x25', () => {
    expect(board.elements).toBeInstanceOf(Uint8Array)
    expect(board.colors).toBeInstanceOf(Uint8Array)
    expect(board.elements).toHaveLength(BOARD_TILES)
    expect(board.colors).toHaveLength(BOARD_TILES)
  })

  it('border of TileBorder (Normal $0E) on rows 1 and 25 and columns 1 and 60', () => {
    for (let x = 1; x <= BOARD_WIDTH; x++) {
      expect(tile(board, x, 1)).toEqual({ element: E.NORMAL, color: 0x0e })
      expect(tile(board, x, BOARD_HEIGHT)).toEqual({ element: E.NORMAL, color: 0x0e })
    }
    for (let y = 1; y <= BOARD_HEIGHT; y++) {
      expect(tile(board, 1, y)).toEqual({ element: E.NORMAL, color: 0x0e })
      expect(tile(board, BOARD_WIDTH, y)).toEqual({ element: E.NORMAL, color: 0x0e })
    }
  })

  it('player tile (E_PLAYER, ElementDefs[E_PLAYER].Color = $1F) at (30, 12)', () => {
    expect(tile(board, 30, 12)).toEqual({ element: E.PLAYER, color: 0x1f })
  })

  it('every other tile is Empty with colour 0', () => {
    let border = 0
    let player = 0
    for (let y = 1; y <= BOARD_HEIGHT; y++) {
      for (let x = 1; x <= BOARD_WIDTH; x++) {
        const t = tile(board, x, y)
        const onBorder = x === 1 || x === BOARD_WIDTH || y === 1 || y === BOARD_HEIGHT
        if (onBorder) border++
        else if (x === 30 && y === 12) player++
        else expect(t).toEqual({ element: E.EMPTY, color: 0 })
      }
    }
    expect(border).toBe(2 * 60 + 2 * 23)
    expect(player).toBe(1)
  })

  it('has exactly one stat: the canonical player stat (01 §4.7 "Our writer")', () => {
    expect(board.stats).toHaveLength(1) // StatCount := 0
    const s = board.stats[0]!
    expect(s.x).toBe(30) // BoardCreate: Stats[0].X := BOARD_WIDTH div 2
    expect(s.y).toBe(12) // Stats[0].Y := BOARD_HEIGHT div 2
    expect(s.stepX).toBe(0) // stale in ZZT; canonical 0
    expect(s.stepY).toBe(0)
    expect(s.cycle).toBe(1) // Stats[0].Cycle := 1
    expect(s.p1).toBe(0)
    expect(s.p2).toBe(0)
    expect(s.p3).toBe(0)
    expect(s.follower).toBe(-1)
    expect(s.leader).toBe(-1)
    expect(s.underElement).toBe(E.EMPTY) // Under.Element := E_EMPTY
    expect(s.underColor).toBe(0) // Under.Color := 0
    expect(s.dataPos).toBe(0)
    expect(s.code).toBe('') // Data := nil; DataLen := 0
    expect(s.bindIndex).toBe(0)
    expect(s.raw).toBeUndefined()
    expect(Object.keys(s).sort()).toEqual(
      ['bindIndex', 'code', 'cycle', 'dataPos', 'follower', 'leader', 'p1', 'p2', 'p3', 'stepX', 'stepY', 'underColor', 'underElement', 'x', 'y'].sort(),
    )
  })

  it('board info field by field (BoardCreate; StartPlayerX/Y per 04 B-INFO-7)', () => {
    const info = board.info
    expect(info.maxShots).toBe(255) // Board.Info.MaxShots := 255
    expect(info.isDark).toBe(0) // IsDark := false
    expect(info.exits).toEqual([0, 0, 0, 0]) // NeighborBoards[0..3] := 0
    expect(info.reenterWhenZapped).toBe(0) // ReenterWhenZapped := false
    expect(info.message).toBe('') // Message := ''
    expect(info.startPlayerX).toBe(30) // not set by BoardCreate; = player position (B-INFO-7)
    expect(info.startPlayerY).toBe(12)
    expect(info.timeLimitSec).toBe(0) // TimeLimitSec := 0
    expect(DEFAULT_MAX_SHOTS).toBe(255)
    expect(info).toEqual(createBoardInfo())
  })

  it('is a fresh editor board: no raw bytes, no parse error', () => {
    expect(board.raw).toBeUndefined()
    expect(board.parseError).toBeUndefined()
  })

  it('every call returns independent objects', () => {
    const a = createBoard()
    const b = createBoard()
    expect(a).toEqual(b)
    expect(a.elements).not.toBe(b.elements)
    expect(a.colors).not.toBe(b.colors)
    expect(a.stats).not.toBe(b.stats)
    expect(a.stats[0]).not.toBe(b.stats[0])
    expect(a.info.exits).not.toBe(b.info.exits)
  })

  it('stat 0 stands on its player tile (01 §4.7)', () => {
    const s = board.stats[0]!
    expect(tile(board, s.x, s.y).element).toBe(E.PLAYER)
  })
})

describe('createPlayerStat', () => {
  it('defaults to (30, 12) and accepts a position', () => {
    expect(createPlayerStat()).toMatchObject({ x: 30, y: 12, cycle: 1 })
    expect(createPlayerStat(5, 7)).toMatchObject({ x: 5, y: 7, cycle: 1, follower: -1, leader: -1 })
  })
})

describe('createWorld (GAME.PAS WorldCreate)', () => {
  const world = createWorld()

  it('uses the ZZT 3.2 header layout and has no raw bytes', () => {
    expect(world.headerFormat).toBe('zzt32')
    expect(world.rawHeader).toBeUndefined()
    expect(world.trailing).toBeUndefined()
  })

  it('has one board (BoardCount 0) titled "Title screen", otherwise BoardCreate', () => {
    expect(world.boards).toHaveLength(1)
    expect(world.boards[0]!.title).toBe('Title screen') // Board.Name := 'Title screen'
    expect(TITLE_SCREEN_TITLE).toBe('Title screen')
    expect(world.boards[0]).toEqual(createBoard('Title screen'))
  })

  it('world info field by field', () => {
    const info = world.info
    expect(info.ammo).toBe(0) // Ammo := 0
    expect(info.gems).toBe(0) // Gems := 0
    expect(info.keys).toEqual([0, 0, 0, 0, 0, 0, 0]) // Keys[1..7] := false
    expect(info.health).toBe(100) // Health := 100
    expect(DEFAULT_HEALTH).toBe(100)
    expect(info.currentBoard).toBe(0) // CurrentBoard := 0
    expect(info.torches).toBe(0) // Torches := 0
    expect(info.torchTicks).toBe(0) // TorchTicks := 0
    expect(info.energizerTicks).toBe(0) // EnergizerTicks := 0
    expect(info.unk1).toBe(0) // not set by WorldCreate; canonical 0 (01 §10)
    expect(info.score).toBe(0) // Score := 0
    expect(info.name).toBe('') // World.Info.Name := ''
    expect(info.flags).toEqual(['', '', '', '', '', '', '', '', '', '']) // Flags[1..MAX_FLAG] := ''
    expect(info.flags).toHaveLength(MAX_FLAG)
    expect(info.boardTimeSec).toBe(0) // BoardTimeSec := 0
    expect(info.boardTimeHsec).toBe(0) // BoardTimeHsec := 0
    expect(info.isSave).toBe(0) // IsSave := false
    expect(Object.keys(info).sort()).toEqual(
      ['ammo', 'boardTimeHsec', 'boardTimeSec', 'currentBoard', 'energizerTicks', 'flags', 'gems', 'health', 'isSave', 'keys', 'name', 'score', 'torchTicks', 'torches', 'unk1'].sort(),
    )
    expect(info).toEqual(createWorldInfo())
  })

  it('every call returns independent objects', () => {
    const a = createWorld()
    const b = createWorld()
    expect(a).toEqual(b)
    expect(a.info.keys).not.toBe(b.info.keys)
    expect(a.info.flags).not.toBe(b.info.flags)
    expect(a.boards[0]).not.toBe(b.boards[0])
  })
})

// ---------------------------------------------------------------------------
// Adversarial verification (re-derived from GAME.PAS BoardCreate / WorldCreate / BoardChange)
// ---------------------------------------------------------------------------

describe('adversarial: createBoard tile census and boundaries (GAME.PAS BoardCreate)', () => {
  const board = createBoard()

  it('exact tile census: 166 border walls, 1 player, 1333 empty; no other bytes', () => {
    const count = new Map<string, number>()
    for (let i = 0; i < BOARD_TILES; i++) {
      const k = `${board.elements[i]}/${board.colors[i]}`
      count.set(k, (count.get(k) ?? 0) + 1)
    }
    expect(Object.fromEntries(count)).toEqual({
      [`${E.NORMAL}/${0x0e}`]: 2 * BOARD_WIDTH + 2 * (BOARD_HEIGHT - 2), // 166
      [`${E.PLAYER}/${0x1f}`]: 1,
      [`${E.EMPTY}/0`]: BOARD_TILES - 166 - 1,
    })
  })

  it('first/last array slots and the four corners are border; the tiles just inside are empty', () => {
    expect([board.elements[0], board.colors[0]]).toEqual([E.NORMAL, 0x0e]) // (1,1)
    expect([board.elements[BOARD_TILES - 1], board.colors[BOARD_TILES - 1]]).toEqual([E.NORMAL, 0x0e]) // (60,25)
    for (const [x, y] of [[1, 1], [60, 1], [1, 25], [60, 25], [30, 1], [30, 25], [1, 12], [60, 12]] as const) {
      expect(tile(board, x, y)).toEqual({ element: E.NORMAL, color: 0x0e })
    }
    for (const [x, y] of [[2, 2], [59, 2], [2, 24], [59, 24], [29, 12], [31, 12], [30, 11], [30, 13]] as const) {
      expect(tile(board, x, y)).toEqual({ element: E.EMPTY, color: 0 })
    }
  })

  it('player tile uses the element table colour and matches stat 0 / StartPlayerX/Y (BoardChange invariant)', () => {
    const s = board.stats[0]!
    expect(tile(board, s.x, s.y)).toEqual({ element: E.PLAYER, color: ELEMENTS[E.PLAYER]!.color })
    expect([board.info.startPlayerX, board.info.startPlayerY]).toEqual([s.x, s.y])
  })

  it('keeps a full-length CP437 byte-string title verbatim (no normalisation)', () => {
    const title = '\u00ff'.repeat(50)
    expect(createBoard(title).title).toBe(title)
  })

  it('mutating one created board does not leak into later ones; exported tile constants are frozen', () => {
    const a = createBoard()
    a.elements[tileIndex(5, 5)] = E.GEM
    a.colors[tileIndex(5, 5)] = 0x0c
    a.stats[0]!.x = 1
    a.info.exits[0] = 3
    const b = createBoard()
    expect(tile(b, 5, 5)).toEqual({ element: E.EMPTY, color: 0 })
    expect(b.stats[0]!.x).toBe(30)
    expect(b.info.exits).toEqual([0, 0, 0, 0])
    expect(Object.isFrozen(TILE_BORDER)).toBe(true)
    expect(Object.isFrozen(TILE_BOARD_EDGE)).toBe(true)
  })

  it('player stat int16 fields use -1 (not 65535) for "no follower/leader"', () => {
    const s = createPlayerStat()
    expect(s.follower).toBe(-1)
    expect(s.leader).toBe(-1)
    expect(Number.isInteger(s.stepX) && Number.isInteger(s.stepY)).toBe(true)
  })
})

describe('adversarial: createWorld (GAME.PAS WorldCreate)', () => {
  it('keys has exactly KEY_NAMES.length (7) raw boolean bytes, all 0; flags exactly MAX_FLAG empty slots', () => {
    const w = createWorld()
    expect(w.info.keys).toHaveLength(KEY_NAMES.length)
    expect(w.info.keys.every((k) => k === 0)).toBe(true)
    expect(w.info.flags).toHaveLength(MAX_FLAG)
  })

  it('board 0 tile arrays are not shared with any other createBoard/createWorld result', () => {
    const w1 = createWorld()
    const w2 = createWorld()
    expect(w1.boards[0]!.elements).not.toBe(w2.boards[0]!.elements)
    expect(w1.boards[0]!.colors).not.toBe(w2.boards[0]!.colors)
    expect(w1.boards[0]!.info).not.toBe(w2.boards[0]!.info)
  })

  it('board 0 still satisfies the BoardChange(0) re-stamp: tile under stat 0 is (E_PLAYER, $1F)', () => {
    const b = createWorld().boards[0]!
    const s = b.stats[0]!
    expect(tile(b, s.x, s.y)).toEqual({ element: 4, color: 0x1f })
  })
})
