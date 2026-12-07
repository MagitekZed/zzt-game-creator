/**
 * Board-level rules (04 §3.4, §4, §6, §7, §9.1, §9.5, §12): one minimal
 * failing board per rule.
 */

import { describe, expect, it } from 'vitest'
import { BOARD_INFO_SIZE, STAT_SIZE } from '../model'
import type { Board, World } from '../model'
import { createBoard } from '../create'
import { E } from '../elements'
import { parseBoardBlock, parseWorld, serializeBoard, serializeWorld } from '../format'
import { validateBoard, validateWorld } from './index'
import { baseWorld, expectFixed, expectNoRule, expectRule, mapBoard, patchInfo, patchStat, stat, withStat, withTile } from './testUtils'

const on1 = (f: (b: Board) => Board): World => mapBoard(baseWorld(), 1, f)

describe('W-BC-3 damaged board blocks', () => {
  it('blocks a board the parser could not decode; the fix keeps the decoded part', () => {
    const bytes = serializeWorld(baseWorld(), { mode: 'clean' })
    const parsed = parseWorld(bytes.subarray(0, bytes.length - 40)).world
    expect(parsed.boards[2]?.parseError).toBeDefined()
    const d = expectRule(parsed, 'W-BC-3', 'block')
    expect(d.location.board).toBe(2)
    const fixed = expectFixed(parsed, d)
    expect(fixed.boards[2]?.parseError).toBeUndefined()
  })
})

describe('B-SIZE board size (GAMEVARS.PAS TIoTmpBuf = array[0..19999]; BoardClose)', () => {
  it('B-SIZE-1 blocks a board above 20,000 bytes (clean BoardLen) and names the largest program', () => {
    const w = on1((b) => withStat(b, 10, 10, E.OBJECT, 0x0e, { code: `${'x'.repeat(19_999)}\r` }))
    const d = expectRule(w, 'B-SIZE-1', 'block')
    expect(d.location).toMatchObject({ board: 1, stat: 1, x: 10, y: 10 })
  })
  it('B-SIZE-2 warns above 19,000 bytes', () => {
    const w = on1((b) => withStat(b, 10, 10, E.OBJECT, 0x0e, { code: `${'x'.repeat(18_900)}\r` }))
    expectRule(w, 'B-SIZE-2', 'warn')
    expectNoRule(w, 'B-SIZE-2', { boardSizeWarnBytes: 19_500 })
  })
  it('B-SIZE-2 warns for a duplicator copying a stat with code (ElementDuplicatorTick → AddStat)', () => {
    let b = withStat(createBoard('Dup'), 10, 10, E.DUPLICATOR, 0x0f, { stepX: 0, stepY: -1, p2: 4 })
    b = withStat(b, 10, 9, E.OBJECT, 0x0e, { code: '#end\r' })
    const d = expectRule(mapBoard(baseWorld(), 1, () => b), 'B-SIZE-2', 'warn')
    expect(d.location).toMatchObject({ stat: 1, x: 10, y: 10 })
  })
})

describe('B-RLE-2 run count 0 (BoardOpen reads it as 256)', () => {
  it('auto-fixes reused original RLE bytes with count-0 runs', () => {
    const base = createBoard('RLE')
    const block = serializeBoard(base, 'clean')
    // Rebuild the block with a hand-made RLE: player at (1,1) then 5 x 256 + 219 empties.
    const rle = new Uint8Array([1, E.PLAYER, 0x1f, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 219, 0, 0])
    const info = new Uint8Array(BOARD_INFO_SIZE)
    info[0] = 255
    info[66] = 1
    info[67] = 1
    const player = new Uint8Array(STAT_SIZE)
    player[0] = 1
    player[1] = 1
    player[6] = 1 // cycle
    player[11] = 0xff
    player[12] = 0xff // follower -1
    player[13] = 0xff
    player[14] = 0xff // leader -1
    const crafted = new Uint8Array([...block.subarray(0, 51), ...rle, ...info, 0, 0, ...player])
    const parsed = parseBoardBlock(crafted, { boardIndex: 1 }).board
    expect(parsed.raw?.rle.length).toBe(rle.length)
    const w = mapBoard(baseWorld(), 1, () => parsed)
    const d = expectRule(w, 'B-RLE-2', 'autofix')
    const fixed = expectFixed(w, d)
    const out = serializeBoard(fixed.boards[1] as Board, 'preserve')
    const reparsed = parseBoardBlock(out).board
    for (let k = 0; k < (reparsed.raw?.rle.length ?? 0); k += 3) expect(reparsed.raw?.rle[k]).not.toBe(0)
  })
})

describe('B-INFO board settings (04 §4.4)', () => {
  it('B-INFO-1 blocks titles over 50, warns over 42 and on empty titles', () => {
    const long = on1((b) => ({ ...b, title: 'T'.repeat(51) }))
    expect(expectFixed(long, expectRule(long, 'B-INFO-1', 'block')).boards[1]?.title.length).toBe(50)
    expectRule(on1((b) => ({ ...b, title: 'T'.repeat(43) })), 'B-INFO-1', 'warn')
    expectRule(on1((b) => ({ ...b, title: '' })), 'B-INFO-1', 'warn')
    expectNoRule(on1((b) => ({ ...b, title: 'T'.repeat(42) })), 'B-INFO-1')
  })
  it('B-INFO-1 on an empty title does not claim ZZT\'s editor never makes one (Clear board calls BoardCreate, Name := \'\')', () => {
    const d = expectRule(on1((b) => ({ ...b, title: '' })), 'B-INFO-1', 'warn')
    expect(d.explanation).not.toMatch(/never creates/)
    expect(d.explanation).toMatch(/Clear board/)
    expect(d.explanation).toMatch(/never shown in play/)
  })
  it('B-INFO-1 blocks a raw title length byte above 50 that preserve mode would keep', () => {
    const bytes = serializeWorld(baseWorld(), { mode: 'clean' })
    const parsed = parseWorld(bytes).world
    const b1 = parsed.boards[1] as Board
    const title = (b1.raw as NonNullable<Board['raw']>).title.slice()
    title.fill(0x41, 1)
    title[0] = 60
    const odd: Board = { ...b1, title: 'A'.repeat(50), raw: { ...(b1.raw as NonNullable<Board['raw']>), title } }
    const w = mapBoard(parsed, 1, () => odd)
    const fixed = expectFixed(w, expectRule(w, 'B-INFO-1', 'block'))
    expect(serializeBoard(fixed.boards[1] as Board, 'preserve')[0]).toBe(50)
  })
  it('B-INFO-3 auto-fixes non-boolean flags and warns on a dark title screen', () => {
    const w = on1((b) => patchInfo(b, { isDark: 2, reenterWhenZapped: 7 }))
    const fixed = expectFixed(w, expectRule(w, 'B-INFO-3', 'autofix'))
    expect([fixed.boards[1]?.info.isDark, fixed.boards[1]?.info.reenterWhenZapped]).toEqual([1, 1])
    expectRule(mapBoard(baseWorld(), 0, (b) => patchInfo(b, { isDark: 1 })), 'B-INFO-3', 'warn')
  })
  it('B-INFO-6 blocks messages over 58 and auto-fixes leftover messages', () => {
    const long = on1((b) => patchInfo(b, { message: 'm'.repeat(59) }))
    expectFixed(long, expectRule(long, 'B-INFO-6', 'block'))
    const w = on1((b) => patchInfo(b, { message: 'Hello' }))
    expect(expectFixed(w, expectRule(w, 'B-INFO-6', 'autofix')).boards[1]?.info.message).toBe('')
  })
  it('B-INFO-6 says when the stored message can show: never without a timer at (0,0); with one, only if tile (0,0) still holds a timer', () => {
    const none = expectRule(on1((b) => patchInfo(b, { message: 'Hello' })), 'B-INFO-6', 'autofix')
    expect(none.explanation).toMatch(/this board has none, so ZZT never shows it/)
    const timer = stat(0, 0, E.MESSAGE_TIMER, { cycle: 1, p2: 9, underElement: E.BOARD_EDGE })
    const withTimer = (b: Board): Board => ({ ...patchInfo(b, { message: 'Hello' }), stats: [...b.stats, timer] })
    const d = expectRule(on1(withTimer), 'B-INFO-6', 'autofix')
    expect(d.explanation).toMatch(/only if tile \(0,0\), which loading a board never resets, still holds a message timer/)
    expect(d.explanation).toMatch(/leaving a board while its message was flashing/)
    expect(d.explanation).not.toMatch(/title screen/)
    // Board 0: GamePlayLoop's DisplayMessage(0, '') removes the timer before the title screen ticks it.
    const t = expectRule(mapBoard(baseWorld(), 0, withTimer), 'B-INFO-6', 'autofix')
    expect(t.explanation).toMatch(/On the title screen ZZT removes the timer before it ever ticks/)
  })
  it('B-INFO-7 auto-fixes StartPlayerX/Y to the player position (BoardEnter L1309–1310)', () => {
    const w = on1((b) => patchInfo(b, { startPlayerX: 0, startPlayerY: 0 }))
    const fixed = expectFixed(w, expectRule(w, 'B-INFO-7', 'autofix'))
    expect([fixed.boards[1]?.info.startPlayerX, fixed.boards[1]?.info.startPlayerY]).toEqual([30, 12])
  })
  it('B-INFO-8 warns on a negative time limit and blocks values outside int16', () => {
    expectRule(on1((b) => patchInfo(b, { timeLimitSec: -5 })), 'B-INFO-8', 'warn')
    expectRule(on1((b) => patchInfo(b, { timeLimitSec: 40_000 })), 'B-INFO-8', 'block')
  })
  it('B-INFO-9 auto-fixes non-zero unkPad bytes', () => {
    const parsed = parseWorld(serializeWorld(baseWorld(), { mode: 'clean' })).world
    const b1 = parsed.boards[1] as Board
    const raw = b1.raw as NonNullable<Board['raw']>
    const info = raw.info.slice()
    info[80] = 0x5a
    const w = mapBoard(parsed, 1, () => ({ ...b1, raw: { ...raw, info } }))
    const fixed = expectFixed(w, expectRule(w, 'B-INFO-9', 'autofix'))
    expect(fixed.boards[1]?.raw?.info[80]).toBe(0)
  })
})

describe('E-ID element IDs (ElementDefs[0..53], no range check)', () => {
  it('E-ID-1 blocks elements above 53 (aggregated per board)', () => {
    const w = on1((b) => withTile(withTile(b, 5, 5, 60, 0), 6, 5, 200, 0))
    const d = expectRule(w, 'E-ID-1', 'block')
    expect(d.location).toMatchObject({ board: 1, x: 5, y: 5 })
    expect(d.message).toMatch(/60, 200/)
  })
  it('E-ID-2 warns on element 46 tiles', () => {
    expectRule(on1((b) => withTile(b, 5, 5, 46, 0x0f)), 'E-ID-2', 'warn')
  })
})

describe('E-SPEC special elements', () => {
  it('blocks a message-timer tile (expert → warn) and offers erasing it', () => {
    const w = on1((b) => withTile(b, 5, 5, E.MESSAGE_TIMER, 0))
    expectFixed(w, expectRule(w, 'E-SPEC', 'block'))
    expectRule(w, 'E-SPEC', 'warn', { expert: true })
  })
  it('warns on Monitor tiles without a stat, board-edge tiles, placed stars and bullets', () => {
    expectRule(on1((b) => withTile(b, 5, 5, E.MONITOR, 0x07)), 'E-SPEC', 'warn')
    expectRule(on1((b) => withTile(b, 5, 5, E.BOARD_EDGE, 0)), 'E-SPEC', 'warn')
    expectRule(on1((b) => withStat(b, 5, 5, E.STAR, 0x0f, { p2: 100 })), 'E-SPEC', 'warn')
    expectRule(on1((b) => withStat(b, 5, 5, E.BULLET, 0x0f, { stepX: 1 })), 'E-SPEC', 'warn')
  })
})

describe('E-KEY-1 black keys and doors (ElementKeyTouch / ElementDoorTouch)', () => {
  it('warns on a key with colour mod 8 = 0 and a door with background 0', () => {
    expectRule(on1((b) => withTile(b, 5, 5, E.KEY, 0x08)), 'E-KEY-1', 'warn')
    expectRule(on1((b) => withTile(b, 5, 5, E.DOOR, 0x0f)), 'E-KEY-1', 'warn')
    expectNoRule(on1((b) => withTile(withTile(b, 5, 5, E.KEY, 0x09), 6, 5, E.DOOR, 0x1f)), 'E-KEY-1')
  })
})

describe('P-PASS passages (GAME.PAS BoardPassageTeleport L1321–1352)', () => {
  const passage = (b: Board, x: number, y: number, color: number, dest: number): Board => withStat(b, x, y, E.PASSAGE, color, { p3: dest })
  it('P-PASS-1 blocks a passage without a stat and adds one', () => {
    const w = on1((b) => withTile(b, 5, 5, E.PASSAGE, 0x1f))
    const fixed = expectFixed(w, expectRule(w, 'P-PASS-1', 'block'))
    expect(fixed.boards[1]?.stats.length).toBe(2)
  })
  it('P-PASS-2 warns on a destination past the last board', () => {
    expectRule(on1((b) => passage(b, 5, 5, 0x1f, 9)), 'P-PASS-2', 'warn')
  })
  it('P-PASS-3 warns on destination 0 (the title screen)', () => {
    expectRule(on1((b) => passage(b, 5, 5, 0x1f, 0)), 'P-PASS-3', 'warn')
  })
  it('P-PASS-4 warns when the destination has no passage of the same colour byte', () => {
    let w = on1((b) => passage(b, 5, 5, 0x1f, 2))
    w = mapBoard(w, 2, (b) => passage(b, 7, 7, 0x2f, 1))
    expectRule(w, 'P-PASS-4', 'warn')
  })
  it('P-PASS-5 tells which of several matching passages receives the player (column-major, last match)', () => {
    let w = on1((b) => passage(b, 5, 5, 0x1f, 2))
    w = mapBoard(w, 2, (b) => passage(passage(b, 10, 20, 0x1f, 1), 50, 5, 0x1f, 1))
    const d = expectRule(w, 'P-PASS-5', 'info')
    expect(d.message).toMatch(/\(50,5\)/)
  })
  it('P-PASS-6 explains a passage to its own board', () => {
    expectRule(on1((b) => passage(b, 5, 5, 0x1f, 1)), 'P-PASS-6', 'info')
  })
  it('re-validates a board when the destination board changes (incremental cache)', () => {
    let w = on1((b) => passage(b, 5, 5, 0x1f, 2))
    w = mapBoard(w, 2, (b) => passage(b, 7, 7, 0x1f, 1))
    expectNoRule(w, 'P-PASS-4')
    const w2 = mapBoard(w, 2, (b) => withTile(b, 7, 7, E.PASSAGE, 0x2f))
    expect(w2.boards[1]).toBe(w.boards[1])
    expectRule(w2, 'P-PASS-4', 'warn')
  })
})

describe('P-PASS-4/5 on the title screen (board 0; GameTitleLoop: stat 0 is the Monitor, which never touches a passage)', () => {
  const passage = (b: Board, x: number, y: number, color: number, dest: number): Board => withStat(b, x, y, E.PASSAGE, color, { p3: dest })
  /** Board 0 holds a passage ($1F) to board 1, which has no passage of that colour. */
  const title = (): World => mapBoard(baseWorld(), 0, (b) => passage(b, 5, 5, 0x1f, 1))
  const onBoard0 = (w: World, rule: string): string[] =>
    validateWorld(w)
      .filter((d) => d.rule === rule && d.location.board === 0)
      .map((d) => d.severity)
  const program = (code: string) => (b: Board): Board => withStat(b, 9, 9, E.OBJECT, 0x0e, { code })

  it('skips them while play can never enter board 0', () => {
    expect(onBoard0(title(), 'P-PASS-4')).toEqual([])
    const two = mapBoard(title(), 1, (b) => passage(passage(b, 10, 20, 0x1f, 2), 50, 5, 0x1f, 2))
    expect(onBoard0(two, 'P-PASS-5')).toEqual([])
    // Other boards are unaffected.
    expect(validateWorld(mapBoard(baseWorld(), 1, (b) => passage(b, 5, 5, 0x1f, 2))).some((d) => d.rule === 'P-PASS-4')).toBe(true)
  })
  it('reports them when a passage on another board leads to board 0', () => {
    const w = mapBoard(title(), 2, (b) => passage(b, 7, 7, 0x2f, 0))
    expect(onBoard0(w, 'P-PASS-4')).toEqual(['warn'])
    const two = mapBoard(w, 1, (b) => passage(passage(b, 10, 20, 0x1f, 2), 50, 5, 0x1f, 2))
    expect(onBoard0(two, 'P-PASS-5')).toEqual(['info'])
  })
  it('reports them when play starts on board 0 (CurrentBoard = 0)', () => {
    const w = title()
    expect(onBoard0({ ...w, info: { ...w.info, currentBoard: 0 } }, 'P-PASS-4')).toEqual(['warn'])
  })
  it('reports them when a program elsewhere can create a passage (#put, #become, #change make passages to board 0)', () => {
    for (const code of ['#put n passage\r', '@door\r#become passage\r#end\r', '#if blocked n #change empty red passage\r', '/n#put s passage\r']) {
      expect(onBoard0(mapBoard(title(), 2, program(code)), 'P-PASS-4'), code).toEqual(['warn'])
    }
    // Not a passage-creating command: the source kind of #change, a #change from passage to passage (only recolours,
    // OOP.PAS L426–427; lint L54 agrees), a text line, a comment, a send.
    for (const code of ['#change passage empty\r', '#change passage cyan passage\r', '#change blue passage passage\r', 'Put the passage back!\r', "'#put n passage\r", '#send passage\r']) {
      expect(onBoard0(mapBoard(title(), 2, program(code)), 'P-PASS-4'), code).toEqual([])
    }
    // Board 0's own programs do not count. They do run on the title screen (GameTitleLoop ticks board 0's stats with the
    // Monitor as stat 0, GAME.PAS L1620–1622, L1565–1575), but a passage they create stays on board 0, where no player
    // touches it, and leads back to board 0: it is no way in from another board.
    expect(onBoard0(mapBoard(title(), 0, program('#put n passage\r')), 'P-PASS-4')).toEqual([])
  })
  it('reads the command as ZZT does: words after it do not matter (OOP.PAS L812–813), a scroll\'s #become does not last', () => {
    for (const code of ['#put n passage then more\r', "#become passage 'a note\r", '#put n red passage now\r', '#if any gem put n red passage\r', '#if x change gem passage\r', '#change gem passage at once\r']) {
      expect(onBoard0(mapBoard(title(), 2, program(code)), 'P-PASS-4'), code).toEqual(['warn'])
    }
    // #put i is Bad #PUT (OOP.PAS L742–744); #change passage … passage only recolours, whatever follows.
    for (const code of ['#put i passage\r', '#change passage cyan passage then more\r', '#put n passageway\r']) {
      expect(onBoard0(mapBoard(title(), 2, program(code)), 'P-PASS-4'), code).toEqual([])
    }
    // A scroll's #become passage is created and removed straight away (ElementScrollTouch L1036–1039); its #put lasts.
    const scroll = (code: string) => (b: Board): Board => withStat(b, 9, 9, E.SCROLL, 0x0f, { code })
    expect(onBoard0(mapBoard(title(), 2, scroll('#become passage\r')), 'P-PASS-4')).toEqual([])
    expect(onBoard0(mapBoard(title(), 2, scroll('#put n passage\r')), 'P-PASS-4')).toEqual(['warn'])
    // An object bound to that scroll's code runs the same #become and keeps the passage.
    const bound = (b: Board): Board => withStat(b, 12, 9, E.OBJECT, 0x0e, { bindIndex: b.stats.length - 1 })
    expect(onBoard0(mapBoard(title(), 2, (b) => bound(scroll('#become passage\r')(b))), 'P-PASS-4')).toEqual(['warn'])
  })
  it('re-validates board 0 when another board gains or loses a way to it (incremental cache)', () => {
    const w = title()
    expect(onBoard0(w, 'P-PASS-4')).toEqual([])
    const w2 = mapBoard(w, 2, (b) => passage(b, 7, 7, 0x2f, 0))
    expect(w2.boards[0]).toBe(w.boards[0])
    expect(onBoard0(w2, 'P-PASS-4')).toEqual(['warn'])
    const w3 = mapBoard(w2, 2, (b) => patchStat(b, 1, { p3: 1 }))
    expect(onBoard0(w3, 'P-PASS-4')).toEqual([])
    expect(onBoard0({ ...w3, info: { ...w3.info, currentBoard: 0 } }, 'P-PASS-4')).toEqual(['warn'])
    expect(onBoard0(w3, 'P-PASS-4')).toEqual([])
  })
})

describe('P-EXIT board exits (ElementBoardEdgeTouch L1214–1258)', () => {
  it('P-EXIT-1 warns on an exit past the last board and clears it', () => {
    const w = on1((b) => patchInfo(b, { exits: [9, 0, 0, 0] }))
    const fixed = expectFixed(w, expectRule(w, 'P-EXIT-1', 'warn'))
    expect(fixed.boards[1]?.info.exits).toEqual([0, 0, 0, 0])
  })
  it('P-EXIT-2 warns on one-way exits and makes them reciprocal', () => {
    const w = on1((b) => patchInfo(b, { exits: [0, 0, 0, 2] }))
    const d = expectRule(w, 'P-EXIT-2', 'warn')
    expect(d.fixId).toBe('exit-reciprocal-e')
    const fixed = expectFixed(w, d)
    expect(fixed.boards[2]?.info.exits).toEqual([0, 0, 1, 0])
    expectNoRule(fixed, 'P-EXIT-2')
  })
  it('P-EXIT-2 offers no fix when the reverse exit already leads elsewhere; ignores self-links', () => {
    let w = on1((b) => patchInfo(b, { exits: [2, 0, 0, 0] }))
    w = mapBoard(w, 2, (b) => patchInfo(b, { exits: [0, 2, 0, 0] }))
    const ds = validateWorld(w).filter((d) => d.rule === 'P-EXIT-2')
    expect(ds.map((d) => d.location.board)).toEqual([1])
    expect(ds[0]?.fixId).toBeUndefined()
  })
})

describe('R-TITLE-3 and R-DARK-2', () => {
  it('R-TITLE-3 explains stats that run on the title screen', () => {
    expectRule(mapBoard(baseWorld(), 0, (b) => withStat(b, 5, 5, E.LION, 0x0c)), 'R-TITLE-3', 'info')
  })
  it('R-DARK-2 warns on a dark board in a world without torches', () => {
    const w = on1((b) => patchInfo(b, { isDark: 1 }))
    expectRule(w, 'R-DARK-2', 'warn')
    expectNoRule({ ...w, info: { ...w.info, torches: 2 } }, 'R-DARK-2')
    expectNoRule(mapBoard(w, 2, (b) => withTile(b, 3, 3, E.TORCH, 0x06)), 'R-DARK-2')
  })
})

describe('validateBoard', () => {
  it('returns frozen diagnostics with the board in every location', () => {
    const ds = validateWorld(on1((b) => withTile(withTile(b, 5, 5, 46, 0), 6, 6, E.OBJECT, 0x0e)))
    expect(ds.length).toBe(2)
    for (const d of ds) {
      expect(Object.isFrozen(d)).toBe(true)
      expect(d.location.board).toBe(1)
    }
  })
  it('returns only that board’s diagnostics and rejects a missing board', () => {
    const w = on1((b) => withTile(b, 5, 5, 46, 0))
    expect(validateBoard(w, 1).map((d) => d.rule)).toEqual(['E-ID-2'])
    expect(validateBoard(w, 2)).toEqual([])
    expect(() => validateBoard(w, 3)).toThrow(RangeError)
  })
})
