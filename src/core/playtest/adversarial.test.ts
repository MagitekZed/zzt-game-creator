/**
 * Adversarial checks of buildPlaytest (verifier pass): edge cases re-derived
 * from the Pascal source (GAME.PAS RemoveStat, MoveStat,
 * BoardPrepareTileForPlacement, GamePlayLoop paused branch, GameTitleLoop P,
 * WorldLoad; ELEMENTS.PAS ElementPlayerTick; ZZT.PAS GameConfigure) and
 * 05 B.3.3–B.3.5.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MAX_STAT, tileIndex } from '../model'
import type { Board, Stat, World } from '../model'
import { bytesToBStr, readI16 } from '../bytes'
import { createBoard, createWorld } from '../create'
import { E } from '../elements'
import { parseWorld } from '../format'
import { checkInvariants } from '../ops'
import { PAUSED_NOTE, buildPlaytest } from './index'
import type { PlaytestBuild } from './index'

const DEMO_BYTES = new Uint8Array(readFileSync(new URL('../__fixtures__/DEMO.ZZT', import.meta.url)))
const loadDemo = (): World => parseWorld(DEMO_BYTES).world

function snapshotWorld(w: World): string {
  return JSON.stringify(w, (_k, v: unknown) => (v instanceof Uint8Array ? Array.from(v) : v))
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

function smallWorld(edit: (b: Board) => Board = (b) => b): World {
  const w = createWorld()
  return { ...w, info: { ...w.info, name: 'TEST', currentBoard: 1 }, boards: [w.boards[0] as Board, edit(createBoard('Board 1'))] }
}

function tileAt(board: Board, x: number, y: number): [number, number] {
  return [board.elements[tileIndex(x, y)] as number, board.colors[tileIndex(x, y)] as number]
}

describe('adversarial: RemoveStat during startAt (GAME.PAS RemoveStat; 05 B.3.4)', () => {
  it('re-indexes binds that point past the removed stat', () => {
    // stats: 0 player, 1 object A (code), 2 object B (target, no code), 3 object C bound to 1, 4 object D (code), 5 bound to 4.
    const w = smallWorld((b) => {
      let out = withObject(b, 5, 5, { code: '@a\r' })
      out = withObject(out, 6, 5)
      out = withObject(out, 7, 5, { bindIndex: 1 })
      out = withObject(out, 8, 5, { code: '@d\r' })
      return withObject(out, 9, 5, { bindIndex: 4 })
    })
    const r = ok(buildPlaytest(w, { startAt: { x: 6, y: 5 } }))
    const b = reparse(r).boards[1] as Board
    expect(b.stats.map((s) => [s.x, s.y, s.bindIndex])).toEqual([
      [6, 5, 0],
      [5, 5, 0],
      [7, 5, 1],
      [8, 5, 0],
      [9, 5, 3],
    ])
    expect(b.stats[4]?.code).toBe('') // bound stats store no code (DataLen < 0)
    expect(checkInvariants(b)).toEqual([])
  })

  it('re-indexes centipede links above the removed stat and cuts links to it', () => {
    // 0 player, 1 head -> 2 seg -> 3 seg; removing 2 cuts 1.follower and 3.leader; an unrelated chain 4 -> 5 shifts to 3 -> 4.
    const w = smallWorld((b) => {
      let out = b
      for (const [x, e] of [[5, E.CENTIPEDE_HEAD], [6, E.CENTIPEDE_SEGMENT], [7, E.CENTIPEDE_SEGMENT], [10, E.CENTIPEDE_HEAD], [11, E.CENTIPEDE_SEGMENT]] as const) {
        out = withTile(out, x, 5, e, 0x09)
      }
      return {
        ...out,
        stats: [
          ...out.stats,
          stat(5, 5, { cycle: 2, follower: 2 }),
          stat(6, 5, { cycle: 2, leader: 1, follower: 3 }),
          stat(7, 5, { cycle: 2, leader: 2 }),
          stat(10, 5, { cycle: 2, follower: 5 }),
          stat(11, 5, { cycle: 2, leader: 4 }),
        ],
      }
    })
    const r = ok(buildPlaytest(w, { startAt: { x: 6, y: 5 } }))
    const b = reparse(r).boards[1] as Board
    expect(b.stats.slice(1).map((s) => [s.x, s.leader, s.follower])).toEqual([
      [5, -1, -1],
      [7, -1, -1],
      [10, -1, 4],
      [11, 3, -1],
    ])
    expect(r.notes.some((n) => n.includes('centipede'))).toBe(true)
    expect(checkInvariants(b)).toEqual([])
  })

  it('says nothing about centipedes when only non-centipede links are involved (S-CENT-4 auto-fix clears them first)', () => {
    // Objects can carry Leader/Follower values; the validator's S-CENT-4 AUTO-FIX clears them before movePlayer runs.
    const w = smallWorld((b) => withObject(withObject(b, 5, 5, { follower: 2 }), 6, 5, { leader: 1 }))
    const r = ok(buildPlaytest(w, { startAt: { x: 6, y: 5 } }))
    expect(r.notes.some((n) => n.includes('centipede'))).toBe(false)
    expect(r.notes.some((n) => n.includes('Object at (6, 5) is removed'))).toBe(true)
  })

  it('leaves a second stat stacked on the target under the player, exactly like F1-Z (GetStatIdAt finds the first)', () => {
    const CR = String.fromCharCode(13)
    const w = smallWorld((b) => {
      const out = withObject(b, 10, 10, { code: `@first${CR}` })
      return { ...out, stats: [...out.stats, stat(10, 10, { code: `@second${CR}` })] }
    })
    const before = snapshotWorld(w)
    const r = buildPlaytest(w, { startAt: { x: 10, y: 10 } })
    expect(snapshotWorld(w)).toBe(before)
    // S-STACK-1 is only a warning, so the copy is written; the leftover stat is explained.
    const b = reparse(ok(r)).boards[1] as Board
    expect(b.stats[0]).toMatchObject({ x: 10, y: 10 })
    expect(b.stats.length).toBe(2)
    expect(b.stats[1]).toMatchObject({ x: 10, y: 10, code: `@second${CR}` })
    expect(r.notes.some((n) => n.startsWith('Another stat also stood at (10, 10)'))).toBe(true)
  })

  it('does not mention stacked stats when only one stat stood at the target', () => {
    const r = ok(buildPlaytest(loadDemo(), { startAt: { x: 39, y: 12 } }))
    expect(r.notes.some((n) => n.includes('also stood'))).toBe(false)
  })

  it('builds DEMO with the player moved to many cells of several boards without throwing; invariants hold', () => {
    const demo = loadDemo()
    for (const board of [1, 2, 7]) {
      for (let i = 0; i < 1500; i += 37) {
        const x = 1 + (i % 60)
        const y = 1 + Math.floor(i / 60)
        const r = buildPlaytest(demo, { startBoard: board, startAt: { x, y } })
        if (r.blocked !== undefined) continue
        const b = reparse(r).boards[board] as Board
        expect(checkInvariants(b), `board ${board} (${x},${y})`).toEqual([])
        expect(b.elements[tileIndex(b.stats[0]!.x, b.stats[0]!.y)], `board ${board} (${x},${y})`).toBe(E.PLAYER)
      }
    }
  })

  it('builds every DEMO board as start board', () => {
    const demo = loadDemo()
    for (let i = 0; i < demo.boards.length; i++) {
      const r = ok(buildPlaytest(demo, { startBoard: i }))
      expect(readI16(r.worldBytes, 0x11)).toBe(i)
    }
  })

  it('writes a legacy-header world in the ZZT 3.2 layout (-1 marker; WorldLoad)', () => {
    const demo = loadDemo()
    const r = ok(buildPlaytest({ ...demo, headerFormat: 'legacy' }))
    expect(readI16(r.worldBytes, 0)).toBe(-1)
    expect(bytesToBStr(r.worldBytes.subarray(30, 37))).toBe('ZGCTEST')
  })

  it('works on a full board of 151 stats (the player + MAX_STAT)', () => {
    const w = smallWorld((b) => {
      let out = b
      for (let i = 0; i < MAX_STAT; i++) out = withObject(out, 1 + (i % 60), 1 + Math.floor(i / 60))
      return out
    })
    expect(w.boards[1]?.stats.length).toBe(MAX_STAT + 1)
    const r = ok(buildPlaytest(w, { startAt: { x: 1, y: 1 } }))
    const b = reparse(r).boards[1] as Board
    expect(b.stats.length).toBe(MAX_STAT)
    expect(b.stats[0]).toMatchObject({ x: 1, y: 1 })
    expect(checkInvariants(b)).toEqual([])
  })

  it('moves onto a placeable-on-top tile (Water, Fake) without emptying it (BoardPrepareTileForPlacement)', () => {
    for (const element of [E.WATER, E.FAKE]) {
      const w = smallWorld((b) => withTile(b, 10, 10, element, 0x9f))
      const r = ok(buildPlaytest(w, { startAt: { x: 10, y: 10 } }))
      const b = reparse(r).boards[1] as Board
      expect(b.stats[0]).toMatchObject({ x: 10, y: 10, underElement: element, underColor: 0x9f })
      expect(tileAt(b, 10, 10)[0]).toBe(E.PLAYER)
      expect(r.notes.some((n) => n.includes('replaced'))).toBe(false)
    }
  })

  it('empties a stat-less item at the target, keeping its colour as Under colour', () => {
    const w = smallWorld((b) => withTile(b, 10, 10, E.GEM, 0x0d))
    const r = ok(buildPlaytest(w, { startAt: { x: 10, y: 10 } }))
    const b = reparse(r).boards[1] as Board
    expect(b.stats[0]).toMatchObject({ underElement: E.EMPTY, underColor: 0x0d })
    expect(r.notes.some((n) => n.includes('Gem') && n.includes('replaced'))).toBe(true)
  })

  it('leaves the old cell with the old Under when the player stood on a passage (hidden stat stays)', () => {
    // Saved right after BoardPassageTeleport: the player stands on its passage, whose tile is the player's Under.
    const w = smallWorld((b) => {
      const p = b.stats[0] as Stat
      const player: Stat = { ...p, underElement: E.PASSAGE, underColor: 0x1f }
      return { ...b, stats: [player, stat(p.x, p.y, { p3: 0, underElement: E.EMPTY, underColor: 0, cycle: 0 })] }
    })
    const r = ok(buildPlaytest(w, { startAt: { x: 20, y: 5 } }))
    const b = reparse(r).boards[1] as Board
    expect(tileAt(b, 30, 12)).toEqual([E.PASSAGE, 0x1f])
    expect(b.stats.length).toBe(2)
    expect(b.stats[1]).toMatchObject({ x: 30, y: 12 })
  })

  it('moves the player on the title board (board 0)', () => {
    const demo = loadDemo()
    const r = ok(buildPlaytest(demo, { startBoard: 0, startAt: { x: 2, y: 2 } }))
    const b = reparse(r).boards[0] as Board
    expect(b.stats[0]).toMatchObject({ x: 2, y: 2 })
    expect(r.notes).toContain('Play starts on board 0, the title screen.')
  })

  it('explains a board without a player stat', () => {
    const w = smallWorld((b) => ({ ...b, stats: [] }))
    const r = buildPlaytest(w, { startAt: { x: 3, y: 3 } })
    expect(r.notes.some((n) => n.includes('no player'))).toBe(true)
  })

  it('does not throw for an empty world with startAt', () => {
    const w = smallWorld()
    const r = buildPlaytest({ ...w, boards: [] }, { startAt: { x: 3, y: 3 } })
    expect(rules(r)).toContain('W-BC-1')
  })

  it('refuses huge but integral coordinates as off-board without throwing', () => {
    const r = ok(buildPlaytest(loadDemo(), { startAt: { x: 1e15, y: -4 } }))
    expect(r.notes.some((n) => n.includes('cannot start'))).toBe(true)
  })
})

describe('adversarial: header (05 B.3.3 table; GAMEVARS.PAS TWorldInfo)', () => {
  it('writes the int16 boundaries with the right signedness', () => {
    const r = ok(buildPlaytest(loadDemo(), { inventory: { ammo: -32768, gems: 32767, score: -1, health: 32767, torches: 0 } }))
    expect(readI16(r.worldBytes, 4)).toBe(-32768)
    expect(readI16(r.worldBytes, 6)).toBe(32767)
    expect(readI16(r.worldBytes, 27)).toBe(-1)
    expect(readI16(r.worldBytes, 15)).toBe(32767)
  })

  it('raises health -32768 to 1', () => {
    const r = ok(buildPlaytest(loadDemo(), { inventory: { health: -32768 } }))
    expect(readI16(r.worldBytes, 15)).toBe(1)
  })

  it('does not call a negative TorchTicks a lit torch (ElementPlayerTick: lit only while TorchTicks > 0)', () => {
    const w = smallWorld()
    const r = ok(buildPlaytest({ ...w, info: { ...w.info, torchTicks: -5, energizerTicks: -2 } }))
    expect(readI16(r.worldBytes, 21)).toBe(0)
    expect(readI16(r.worldBytes, 23)).toBe(0)
    expect(r.notes.some((n) => n.includes('lit torch'))).toBe(false)
    expect(r.notes.some((n) => n.includes('active energizer'))).toBe(false)
  })

  it('keeps BoardCount and the Name field consistent with a long world name', () => {
    const demo = loadDemo()
    const named: World = { ...demo, info: { ...demo.info, name: 'A_VERY_LONG_NAME_20C' } }
    const r = ok(buildPlaytest(named))
    expect(r.worldBytes[29]).toBe(7)
    // The rest of the 20-character field: clean mode writes zeros after the name.
    expect(Array.from(r.worldBytes.subarray(30 + 7, 50)).every((v) => v === 0)).toBe(true)
  })

  it('writes the flags option at slots 1..n even when "" entries separate them', () => {
    const r = ok(buildPlaytest(loadDemo(), { flags: ['', 'a', '', 'b'] }))
    expect(bytesToBStr(r.worldBytes.subarray(51, 52))).toBe('A')
    expect(r.worldBytes[50]).toBe(1)
    expect(r.worldBytes[71]).toBe(1)
    expect(bytesToBStr(r.worldBytes.subarray(72, 73))).toBe('B')
  })

  it('rejects a non-ASCII flag and a non-ASCII stem (CP437 bytes only)', () => {
    expect(rules(buildPlaytest(loadDemo(), { flags: ['ÄPFEL'] }))).toEqual(['PT-FLAGS'])
    expect(rules(buildPlaytest(loadDemo(), { stem: 'straße' }))).toEqual(['PT-STEM'])
  })

  it('accepts exactly 10 flags and an 8-character stem', () => {
    const ten = Array.from({ length: 10 }, (_, i) => `F${i}`)
    const r = ok(buildPlaytest(loadDemo(), { flags: ten, stem: 'abcdefgh' }))
    expect(r.stem).toBe('ABCDEFGH')
    expect(bytesToBStr(r.cfgBytes)).toBe('*ABCDEFGH\r\nREGISTERED\r\n')
  })
})

describe('adversarial: input immutability on every path', () => {
  it('leaves the input untouched when the build is refused after movePlayer', () => {
    const w = smallWorld((b) => withTile(withObject(b, 5, 5, { code: '@a\r' }), 20, 20, 60, 0x0f))
    const before = snapshotWorld(w)
    const r = buildPlaytest(w, { startAt: { x: 5, y: 5 }, flags: ['x'], inventory: { health: 0 } })
    expect(rules(r)).toContain('E-ID-1')
    expect(snapshotWorld(w)).toBe(before)
  })

  it('freezes: a deep-frozen DEMO builds without throwing', () => {
    const demo = loadDemo()
    const freeze = (o: unknown): void => {
      if (o === null || typeof o !== 'object' || o instanceof Uint8Array || Object.isFrozen(o)) return
      Object.freeze(o)
      for (const v of Object.values(o)) freeze(v)
    }
    freeze(demo)
    ok(buildPlaytest(demo, { startAt: { x: 39, y: 12 }, flags: ['A'], inventory: { keys: [1, 1, 1, 1, 1, 1, 1] } }))
  })
})

describe('adversarial: notes', () => {
  it('the paused note does not promise that any arrow key unpauses (GamePlayLoop: only onto a Walkable tile)', () => {
    expect(PAUSED_NOTE).toMatch(/paused/i)
    expect(PAUSED_NOTE).not.toMatch(/Your first arrow key unpauses/)
    expect(PAUSED_NOTE).toContain('first arrow key that can move the player')
  })
})

describe('adversarial: option messages are plain', () => {
  it('names header counters in words, not field identifiers', () => {
    const r = buildPlaytest(loadDemo(), { inventory: { torchTicks: 40000, energizerTicks: 1.5 } })
    expect(r.blocked?.map((d) => d.message)).toEqual([
      'Starting torch time 40000 is not a whole number from -32768 to 32767.',
      'Starting energizer time 1.5 is not a whole number from -32768 to 32767.',
    ])
  })

  it('explains a start board on a world without boards', () => {
    const w = smallWorld()
    const r = buildPlaytest({ ...w, boards: [] }, { startBoard: 0 })
    expect(r.blocked?.[0]?.message).toBe('Board 0 does not exist (the world has no boards).')
  })
})
