/**
 * buildPlaytest against 05 B.3.3–B.3.5 (playtest-copy recipe), the header
 * layout of 01 §3.1 / 05 B.3.3, GAME.PAS › GameTitleLoop 'P' (reload by
 * Name, CurrentBoard), WorldLoad, WorldSave, EDITOR.PAS F1-Z (movePlayer)
 * and ZZT.PAS › GameConfigure (ZZT.CFG).
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { tileIndex } from '../model'
import type { Board, Stat, World } from '../model'
import { bytesToBStr, readI16 } from '../bytes'
import { createBoard, createWorld } from '../create'
import { E } from '../elements'
import { parseWorld, serializeWorld } from '../format'
import { checkInvariants } from '../ops'
import { startPayloadProblems } from '../../playtest/protocol'
import { DEFAULT_PLAYTEST_STEM, PAUSED_NOTE, buildPlaytest } from './index'
import type { PlaytestBuild } from './index'

const DEMO_BYTES = new Uint8Array(readFileSync(new URL('../__fixtures__/DEMO.ZZT', import.meta.url)))
const loadDemo = (): World => parseWorld(DEMO_BYTES).world

// File offsets of the ZZT 3.2 header (05 B.3.3 table; 01 §3.1): int16 -1, int16 BoardCount, then TWorldInfo.
const OFS = {
  marker: 0,
  boardCount: 2,
  ammo: 4,
  gems: 6,
  keys: 8,
  health: 15,
  currentBoard: 0x11,
  torches: 19,
  torchTicks: 21,
  energizerTicks: 23,
  score: 27,
  name: 0x1d,
  flags: 50,
  boardTimeSec: 260,
  isSave: 0x108,
} as const

function pstr(bytes: Uint8Array, offset: number): string {
  const len = bytes[offset] as number
  return bytesToBStr(bytes.subarray(offset + 1, offset + 1 + len))
}

function flagAt(bytes: Uint8Array, slot: number): string {
  return pstr(bytes, OFS.flags + 21 * slot)
}

function ok(r: PlaytestBuild): PlaytestBuild {
  expect(r.blocked, JSON.stringify(r.blocked?.map((d) => `${d.rule}: ${d.message}`))).toBeUndefined()
  expect(r.worldBytes.length).toBeGreaterThan(512)
  return r
}

function reparse(r: PlaytestBuild): World {
  const parsed = parseWorld(r.worldBytes)
  expect(parsed.issues.filter((i) => i.severity === 'error')).toEqual([])
  return parsed.world
}

function rules(r: PlaytestBuild): string[] {
  return (r.blocked ?? []).map((d) => d.rule)
}

/** Deep snapshot of everything observable in a world, typed arrays and raw bytes included. */
function snapshotWorld(w: World): string {
  return JSON.stringify(w, (_k, v: unknown) => (v instanceof Uint8Array ? Array.from(v) : v))
}

function stat(x: number, y: number, fields: Partial<Stat> = {}): Stat {
  return {
    x, y, stepX: 0, stepY: 0, cycle: 3, p1: 0, p2: 0, p3: 0, follower: -1, leader: -1,
    underElement: E.EMPTY, underColor: 0, dataPos: 0, code: '', bindIndex: 0, ...fields,
  }
}

function withTile(board: Board, x: number, y: number, element: number, color: number): Board {
  const elements = board.elements.slice()
  const colors = board.colors.slice()
  elements[tileIndex(x, y)] = element
  colors[tileIndex(x, y)] = color
  return { ...board, elements, colors }
}

function withObject(board: Board, x: number, y: number, fields: Partial<Stat> = {}): Board {
  const b = withTile(board, x, y, E.OBJECT, 0x0e)
  return { ...b, stats: [...b.stats, stat(x, y, fields)] }
}

/** Title screen + one BoardCreate board ("Board 1", player at (30,12)), Name TEST, start board 1. */
function smallWorld(edit: (b: Board) => Board = (b) => b): World {
  const w = createWorld()
  return { ...w, info: { ...w.info, name: 'TEST', currentBoard: 1 }, boards: [w.boards[0] as Board, edit(createBoard('Board 1'))] }
}

function tileAt(board: Board, x: number, y: number): [number, number] {
  return [board.elements[tileIndex(x, y)] as number, board.colors[tileIndex(x, y)] as number]
}

describe('buildPlaytest: DEMO.ZZT (05 B.3.5)', () => {
  it('builds a clean, canonical copy that the playtest host accepts', () => {
    const demo = loadDemo()
    const r = ok(buildPlaytest(demo))
    expect(r.stem).toBe(DEFAULT_PLAYTEST_STEM)
    expect(r.stem).toBe('ZGCTEST')
    const copy = reparse(r)
    expect(copy.boards.length).toBe(demo.boards.length)
    copy.boards.forEach((b, i) => {
      const d = demo.boards[i] as Board
      expect(Array.from(b.elements), `board ${i} tiles`).toEqual(Array.from(d.elements))
      expect(b.stats.length, `board ${i} stats`).toBe(d.stats.length)
    })
    // Clean mode is canonical (01 §10): writing the re-parsed copy again gives the same bytes.
    expect(serializeWorld(copy, { mode: 'clean' })).toEqual(r.worldBytes)
    // ZZT.PAS › GameConfigure: line 1 = '*' (editor hidden) + startup world, line 2 = registration.
    expect(bytesToBStr(r.cfgBytes)).toBe('*ZGCTEST\r\nREGISTERED\r\n')
    expect(r.notes[0]).toBe(PAUSED_NOTE)
    // The host's own payload checks (Name = stem, -1 header, BoardCount and CurrentBoard in range).
    expect(startPayloadProblems({ worldBytes: r.worldBytes, stem: r.stem, cfgBytes: r.cfgBytes, autoPlay: true, pDelayMs: 1000 })).toEqual([])
  })

  it('writes the header fields at their exact file offsets (Name 0x1D, CurrentBoard 0x11, IsSave 0x108)', () => {
    const r = ok(buildPlaytest(loadDemo(), { startBoard: 5 }))
    const b = r.worldBytes
    expect(readI16(b, OFS.marker)).toBe(-1) // WorldSave: version := -1
    expect(readI16(b, OFS.boardCount)).toBe(15)
    expect(b[OFS.name]).toBe(7)
    expect(pstr(b, OFS.name)).toBe('ZGCTEST')
    expect(readI16(b, OFS.currentBoard)).toBe(5)
    expect(b[OFS.isSave]).toBe(0)
    expect(readI16(b, OFS.torchTicks)).toBe(0)
    expect(readI16(b, OFS.energizerTicks)).toBe(0)
    expect(readI16(b, OFS.health)).toBe(100)
    // WorldSave zero-fills the rest of the 512-byte header (GAME.PAS WorldSave FillChar).
    expect(b.subarray(4 + 261, 512).every((v) => v === 0)).toBe(true)
  })

  it("defaults CurrentBoard to the world's own starting board", () => {
    const demo = loadDemo()
    expect(demo.info.currentBoard).toBe(1)
    expect(readI16(ok(buildPlaytest(demo)).worldBytes, OFS.currentBoard)).toBe(1)
  })

  it('never modifies the input world', () => {
    const demo = loadDemo()
    const before = snapshotWorld(demo)
    const boards = demo.boards.slice()
    const stats1 = demo.boards[1]?.stats.slice()
    ok(
      buildPlaytest(demo, {
        startBoard: 1,
        startAt: { x: 39, y: 12 },
        inventory: { ammo: 50, health: 0, keys: [1, 1, 1, 1, 1, 1, 1] },
        flags: ['gotkey'],
      }),
    )
    expect(snapshotWorld(demo)).toBe(before)
    expect(demo.boards).toEqual(boards)
    demo.boards.forEach((b, i) => expect(b).toBe(boards[i]))
    expect(demo.boards[1]?.stats).toEqual(stats1)
    // Preserve mode still reproduces the original file byte for byte.
    expect(serializeWorld(demo, { mode: 'preserve' })).toEqual(DEMO_BYTES)
  })

  it('never modifies an input that needs auto-fixes', () => {
    const w = smallWorld()
    const dirty: World = { ...w, info: { ...w.info, isSave: 1, flags: ['secret', '', '', '', '', '', '', '', '', ''], boardTimeSec: 9 } }
    const before = snapshotWorld(dirty)
    const r = ok(buildPlaytest(dirty))
    expect(snapshotWorld(dirty)).toBe(before)
    // The copy got the AUTO-FIX repairs (04 W-HDR-3, W-HDR-7, O-FLAG-2) and IsSave 0.
    expect(r.worldBytes[OFS.isSave]).toBe(0)
    expect(readI16(r.worldBytes, OFS.boardTimeSec)).toBe(0)
    expect(flagAt(r.worldBytes, 0)).toBe('SECRET')
  })
})

describe('buildPlaytest: startAt (EDITOR.PAS F1-Z = BoardPrepareTileForPlacement + MoveStat; 05 B.3.4)', () => {
  it('moves the player onto an empty tile and keeps the board invariants', () => {
    const demo = loadDemo()
    expect(tileAt(demo.boards[1] as Board, 20, 10)[0]).toBe(E.EMPTY)
    const r = ok(buildPlaytest(demo, { startAt: { x: 20, y: 10 } }))
    const b = reparse(r).boards[1] as Board
    expect(b.stats[0]).toMatchObject({ x: 20, y: 10 })
    expect(tileAt(b, 20, 10)).toEqual([E.PLAYER, 0x1f])
    // MoveStat gives the old cell the old Under (Empty).
    expect(tileAt(b, 30, 12)[0]).toBe(E.EMPTY)
    // B-INFO-7 auto-fix: the stored start equals the player's position (BoardEnter rewrites it anyway).
    expect([b.info.startPlayerX, b.info.startPlayerY]).toEqual([20, 10])
    expect(checkInvariants(b)).toEqual([])
    expect(r.notes).toEqual([PAUSED_NOTE])
  })

  it('removes a stat at the target (RemoveStat) and says so', () => {
    const r = ok(buildPlaytest(loadDemo(), { startAt: { x: 39, y: 12 } }))
    const b = reparse(r).boards[1] as Board
    expect(b.stats.length).toBe(3)
    expect(b.stats[0]).toMatchObject({ x: 39, y: 12 })
    expect(b.stats.slice(1).map((s) => [s.x, s.y])).toEqual([
      [39, 10],
      [39, 14],
    ])
    expect(checkInvariants(b)).toEqual([])
    expect(r.notes.some((n) => n.includes('Passage') && n.includes('(39, 12)') && n.includes('removed'))).toBe(true)
  })

  it('keeps #bind consistent when the removed stat owned shared code (RemoveStat; 04 S-CODE-7)', () => {
    const code = '@owner\r#end\r'
    const w = smallWorld((b) => {
      let out = withObject(b, 5, 5, { code })
      out = withObject(out, 6, 5, { bindIndex: 1 })
      return withObject(out, 7, 5, { bindIndex: 1 })
    })
    const r = ok(buildPlaytest(w, { startAt: { x: 5, y: 5 } }))
    const b = reparse(r).boards[1] as Board
    expect(b.stats.map((s) => [s.x, s.y, s.bindIndex])).toEqual([
      [5, 5, 0],
      [6, 5, 0],
      [7, 5, 1],
    ])
    expect(b.stats[1]?.code).toBe(code)
    expect(checkInvariants(b)).toEqual([])
  })

  it('notes a centipede split by the removal (RemoveStat sets links to the removed stat to -1)', () => {
    const w = smallWorld((b) => {
      let out = withTile(b, 5, 5, E.CENTIPEDE_HEAD, 0x09)
      out = withTile(out, 6, 5, E.CENTIPEDE_SEGMENT, 0x09)
      return { ...out, stats: [...out.stats, stat(5, 5, { cycle: 2, follower: 2 }), stat(6, 5, { cycle: 2, leader: 1 })] }
    })
    const r = ok(buildPlaytest(w, { startAt: { x: 6, y: 5 } }))
    const b = reparse(r).boards[1] as Board
    expect(b.stats.length).toBe(2)
    expect(b.stats[1]).toMatchObject({ x: 5, y: 5, follower: -1, leader: -1 })
    expect(r.notes.some((n) => n.includes('centipede'))).toBe(true)
  })

  it('cannot move the player on a damaged (opaque) board, and the board blocks the test (W-BC-3)', () => {
    const truncated = parseWorld(DEMO_BYTES.subarray(0, DEMO_BYTES.length - 50)).world
    expect(truncated.boards[15]?.parseError).toBeDefined()
    const r = buildPlaytest(truncated, { startBoard: 15, startAt: { x: 20, y: 10 } })
    expect(rules(r)).toContain('W-BC-3')
    expect(r.notes.some((n) => n.includes('damaged'))).toBe(true)
  })

  it('replaces a wall at the target (it is not PlaceableOnTop) and says so', () => {
    const w = smallWorld((b) => withTile(b, 10, 10, E.NORMAL, 0x0e))
    const r = ok(buildPlaytest(w, { startAt: { x: 10, y: 10 } }))
    const b = reparse(r).boards[1] as Board
    expect(tileAt(b, 10, 10)).toEqual([E.PLAYER, 0x1f])
    expect(b.stats[0]).toMatchObject({ underElement: E.EMPTY, underColor: 0x0e })
    expect(r.notes.some((n) => n.includes('(10, 10)') && n.includes('replaced'))).toBe(true)
  })

  it('explains a refused target and keeps the player where it was', () => {
    const r = ok(buildPlaytest(loadDemo(), { startAt: { x: 61, y: 5 } }))
    expect(reparse(r).boards[1]?.stats[0]).toMatchObject({ x: 30, y: 12 })
    expect(r.notes.some((n) => n.includes('cannot start at (61, 5)') && n.includes('(30, 12)'))).toBe(true)
  })

  it("says nothing when the target is the player's own cell", () => {
    const r = ok(buildPlaytest(loadDemo(), { startAt: { x: 30, y: 12 } }))
    expect(r.notes).toEqual([PAUSED_NOTE])
  })

  it('warns when no neighbouring tile is walkable, so the paused game may not resume (GAME.PAS GamePlayLoop)', () => {
    // DEMO board 1, (5,20) is inside solid wall.
    const r = ok(buildPlaytest(loadDemo(), { startAt: { x: 5, y: 20 } }))
    expect(r.notes.some((n) => n.includes('replaced'))).toBe(true)
    expect(r.notes.some((n) => n.includes('no empty tile next to it'))).toBe(true)
    // A Fake wall is Walkable, so it is a way out.
    const w = smallWorld((b) => {
      let out = b
      for (const [x, y] of [[9, 10], [11, 10], [10, 9]] as const) out = withTile(out, x, y, E.NORMAL, 0x0e)
      return withTile(out, 10, 11, E.FAKE, 0x0e)
    })
    expect(ok(buildPlaytest(w, { startAt: { x: 10, y: 10 } })).notes.some((n) => n.includes('no empty tile'))).toBe(false)
  })

  it('refuses a start position that is not a pair of whole numbers', () => {
    const r = buildPlaytest(loadDemo(), { startAt: { x: 3.5, y: 2 } })
    expect(rules(r)).toEqual(['PT-START-AT'])
    expect(r.worldBytes.length).toBe(0)
  })
})

describe('buildPlaytest: start board (header CurrentBoard; GAME.PAS GameTitleLoop P)', () => {
  it('starts on the chosen board, title screen included (with a note)', () => {
    const r = ok(buildPlaytest(loadDemo(), { startBoard: 0 }))
    expect(readI16(r.worldBytes, OFS.currentBoard)).toBe(0)
    expect(r.notes).toContain('Play starts on board 0, the title screen.')
  })

  it.each([16, -1, 1.5, Number.NaN])('refuses board %s, which does not exist', (startBoard) => {
    const r = buildPlaytest(loadDemo(), { startBoard })
    expect(rules(r)).toEqual(['PT-START-BOARD'])
    expect(r.worldBytes.length).toBe(0)
    expect(r.cfgBytes.length).toBe(0)
  })

  it('moves the player on the chosen board, not on the world start board', () => {
    const r = ok(buildPlaytest(loadDemo(), { startBoard: 3, startAt: { x: 20, y: 10 } }))
    const copy = reparse(r)
    expect(copy.boards[3]?.stats[0]).toMatchObject({ x: 20, y: 10 })
    expect(copy.boards[1]?.stats[0]).toMatchObject({ x: 30, y: 12 })
  })
})

describe('buildPlaytest: inventory, health and timers (05 B.3.5 step 4)', () => {
  it('writes inventory overrides into the header', () => {
    const r = ok(
      buildPlaytest(loadDemo(), {
        inventory: { ammo: 50, gems: -3, health: 7, torches: 4, score: 1234, keys: [2, 0, 0, 1, 0, 0, 1] },
      }),
    )
    const b = r.worldBytes
    expect(readI16(b, OFS.ammo)).toBe(50)
    expect(readI16(b, OFS.gems)).toBe(-3)
    expect(readI16(b, OFS.health)).toBe(7)
    expect(readI16(b, OFS.torches)).toBe(4)
    expect(readI16(b, OFS.score)).toBe(1234)
    // Keys[1..7] are boolean bytes; ZZT writes only 0/1 (04 W-HDR-5).
    expect(Array.from(b.subarray(OFS.keys, OFS.keys + 7))).toEqual([1, 0, 0, 1, 0, 0, 1])
  })

  it('keeps health at least 1 (ElementPlayerTick ends the game at health <= 0)', () => {
    const r = ok(buildPlaytest(loadDemo(), { inventory: { health: 0 } }))
    expect(readI16(r.worldBytes, OFS.health)).toBe(1)
    expect(r.notes.some((n) => n.includes('health 0'))).toBe(true)
    const w = smallWorld()
    const sick = ok(buildPlaytest({ ...w, info: { ...w.info, health: -5 } }))
    expect(readI16(sick.worldBytes, OFS.health)).toBe(1)
  })

  it('zeroes TorchTicks and EnergizerTicks unless overridden, and says so', () => {
    const w = smallWorld()
    const lit: World = { ...w, info: { ...w.info, torchTicks: 150, energizerTicks: 40 } }
    const r = ok(buildPlaytest(lit))
    expect(readI16(r.worldBytes, OFS.torchTicks)).toBe(0)
    expect(readI16(r.worldBytes, OFS.energizerTicks)).toBe(0)
    expect(r.notes.some((n) => n.includes('torch'))).toBe(true)
    expect(r.notes.some((n) => n.includes('energizer'))).toBe(true)

    const kept = ok(buildPlaytest(lit, { inventory: { torchTicks: 200, energizerTicks: 75 } }))
    expect(readI16(kept.worldBytes, OFS.torchTicks)).toBe(200)
    expect(readI16(kept.worldBytes, OFS.energizerTicks)).toBe(75)
    expect(kept.notes).toEqual([PAUSED_NOTE])
  })

  it('refuses values that do not fit the int16 fields, and malformed keys', () => {
    expect(rules(buildPlaytest(loadDemo(), { inventory: { ammo: 40000 } }))).toEqual(['PT-INVENTORY'])
    expect(rules(buildPlaytest(loadDemo(), { inventory: { score: 1.5, gems: -32769 } }))).toEqual(['PT-INVENTORY', 'PT-INVENTORY'])
    expect(rules(buildPlaytest(loadDemo(), { inventory: { keys: [1, 1] } }))).toEqual(['PT-INVENTORY'])
    expect(rules(buildPlaytest(loadDemo(), { inventory: { keys: [1, 1, 1, 1, 1, 1, 256] } }))).toEqual(['PT-INVENTORY'])
  })
})

describe('buildPlaytest: flags (01 §3.5; 04 O-FLAG-2/3)', () => {
  it('upper-cases the flags and replaces the world flags', () => {
    const w = smallWorld()
    const preset: World = { ...w, info: { ...w.info, flags: ['OLD', '', '', '', '', '', '', '', '', ''] } }
    const r = ok(buildPlaytest(preset, { flags: ['gotkey', '', 'Door_Open'] }))
    expect(flagAt(r.worldBytes, 0)).toBe('GOTKEY')
    expect(flagAt(r.worldBytes, 1)).toBe('DOOR_OPEN')
    for (let i = 2; i < 10; i++) expect(flagAt(r.worldBytes, i)).toBe('')
    // No flags option: the world's own preset flags stay.
    expect(flagAt(ok(buildPlaytest(preset)).worldBytes, 0)).toBe('OLD')
    // An empty list clears them.
    expect(flagAt(ok(buildPlaytest(preset, { flags: [] })).worldBytes, 0)).toBe('')
  })

  it('refuses more than 10 flags and flags ZZT-OOP could never name', () => {
    const eleven = Array.from({ length: 11 }, (_, i) => `F${i}`)
    expect(rules(buildPlaytest(loadDemo(), { flags: eleven }))).toEqual(['PT-FLAGS'])
    expect(rules(buildPlaytest(loadDemo(), { flags: ['bad flag'] }))).toEqual(['PT-FLAGS'])
    expect(rules(buildPlaytest(loadDemo(), { flags: ['1ST'] }))).toEqual(['PT-FLAGS'])
    expect(rules(buildPlaytest(loadDemo(), { flags: ['A', 'a'] }))).toEqual(['PT-FLAGS'])
    expect(rules(buildPlaytest(loadDemo(), { flags: ['X'.repeat(21)] }))).toEqual(['PT-FLAGS'])
  })

  it('notes flags that #if reads as conditions', () => {
    const r = ok(buildPlaytest(loadDemo(), { flags: ['NOT'] }))
    expect(r.notes.some((n) => n.includes('NOT') && n.includes('condition'))).toBe(true)
  })
})

describe('buildPlaytest: stem and ZZT.CFG (ZZT.PAS GameConfigure; GAME.PAS GameTitleLoop P reloads by Name)', () => {
  it('upper-cases a custom stem and uses it for Name and CFG', () => {
    const r = ok(buildPlaytest(loadDemo(), { stem: 'my-test' }))
    expect(r.stem).toBe('MY-TEST')
    expect(pstr(r.worldBytes, OFS.name)).toBe('MY-TEST')
    expect(bytesToBStr(r.cfgBytes)).toBe('*MY-TEST\r\nREGISTERED\r\n')
    expect(startPayloadProblems({ worldBytes: r.worldBytes, stem: r.stem, cfgBytes: r.cfgBytes, autoPlay: false, pDelayMs: 0 })).toEqual([])
  })

  it('leaves the built-in editor enabled with hideEditor: false', () => {
    expect(bytesToBStr(ok(buildPlaytest(loadDemo(), { hideEditor: false })).cfgBytes)).toBe('ZGCTEST\r\nREGISTERED\r\n')
  })

  it.each(['', 'TOOLONGNM', 'BAD NAME', 'A.B', 'CAFÉ', 'CON', 'lpt1'])('refuses the stem %j', (stem) => {
    const r = buildPlaytest(loadDemo(), { stem })
    expect(rules(r)).toEqual(['PT-STEM'])
    expect(r.worldBytes.length).toBe(0)
    expect(r.cfgBytes.length).toBe(0)
  })
})

describe('buildPlaytest: BLOCK diagnostics (04 §0.1, §12)', () => {
  /** A board with a tile beyond element 53: E-ID-1, BLOCK without a fix. */
  const badElementWorld = (): World => smallWorld((b) => withTile(b, 10, 10, 60, 0x0f))

  it('refuses a world whose copy still has BLOCK diagnostics', () => {
    const w = badElementWorld()
    const before = snapshotWorld(w)
    const r = buildPlaytest(w)
    expect(rules(r)).toContain('E-ID-1')
    expect(r.blocked?.every((d) => d.severity === 'block')).toBe(true)
    expect(r.blocked?.find((d) => d.rule === 'E-ID-1')?.location.board).toBe(1)
    expect(r.worldBytes.length).toBe(0)
    expect(r.cfgBytes.length).toBe(0)
    expect(r.notes).not.toContain(PAUSED_NOTE)
    expect(snapshotWorld(w)).toBe(before)
  })

  it('writes the copy anyway with allowBlocked, listing each blocker in the notes', () => {
    const r = ok(buildPlaytest(badElementWorld(), { allowBlocked: true }))
    expect(parseWorld(r.worldBytes).world.boards[1]?.elements[tileIndex(10, 10)]).toBe(60)
    expect(r.notes.some((n) => n.startsWith('ZZT may crash') && n.includes('53'))).toBe(true)
  })

  it('enforces the 20,000-byte board limit (B-SIZE-1, 05 B.3.5 step 5) and refuses unwritable boards even with allowBlocked', () => {
    const code = (n: number): string => `@big\r${'\''.repeat(n)}\r`
    const big = smallWorld((b) => withObject(withObject(b, 5, 5, { code: code(12000) }), 6, 5, { code: code(12000) }))
    expect(rules(buildPlaytest(big))).toContain('B-SIZE-1')
    expect(ok(buildPlaytest(big, { allowBlocked: true })).notes.some((n) => n.startsWith('ZZT may crash'))).toBe(true)
    // Over 65,535 bytes the board's length prefix cannot describe it (format serializeWorld throws FormatError).
    const huge = smallWorld((b) => {
      let out = b
      for (let i = 0; i < 3; i++) out = withObject(out, 5 + i, 5, { code: code(30000) })
      return out
    })
    const r = buildPlaytest(huge, { allowBlocked: true })
    expect(rules(r)).toEqual(['PT-WRITE'])
    expect(r.worldBytes.length).toBe(0)
  })

  it('never overrides a starting board that does not exist (W-HDR-2)', () => {
    const w = smallWorld()
    const lost: World = { ...w, info: { ...w.info, currentBoard: 7 } }
    expect(rules(buildPlaytest(lost, { allowBlocked: true }))).toContain('W-HDR-2')
    expect(ok(buildPlaytest(lost, { startBoard: 1 })).worldBytes[OFS.currentBoard]).toBe(1)
  })

  it('refuses a world without boards (W-BC-1)', () => {
    const w = smallWorld()
    expect(rules(buildPlaytest({ ...w, boards: [] }, { allowBlocked: true }))).toContain('W-BC-1')
  })

  it('follows the validator expert mode (S-CYC-2 is BLOCK, or WARN for experts)', () => {
    const w = smallWorld((b) => withObject(b, 5, 5, { cycle: -3 }))
    expect(rules(buildPlaytest(w))).toContain('S-CYC-2')
    ok(buildPlaytest(w, { expert: true }))
  })
})
