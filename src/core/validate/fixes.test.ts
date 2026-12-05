/**
 * autoFixAll / canSave / budgets on DEMO.ZZT and on a world with every kind
 * of AUTO-FIX problem (01 §10.1, 04 §12).
 */

import { describe, expect, it } from 'vitest'
import { STAT_SIZE } from '../model'
import type { Board, Stat, World } from '../model'
import { E } from '../elements'
import { parseWorld, serializeBoard, serializeWorld } from '../format'
import {
  autoFixAll,
  boardBudget,
  canSave,
  estimateMemory,
  validateBoard,
  validateWorld,
  worldBudget,
} from './index'
import type { Diagnostic } from './index'
import { DEMO_BYTES, baseWorld, loadDemo, mapBoard, patchInfo, patchStat, stat, withStat, withTile } from './testUtils'

const autofixes = (ds: readonly Diagnostic[]): Diagnostic[] => ds.filter((d) => d.severity === 'autofix')
const blocks = (ds: readonly Diagnostic[]): Diagnostic[] => ds.filter((d) => d.severity === 'block')

/** A world with (at least) one instance of every AUTO-FIX rule. */
function messyWorld(): World {
  // Raw-based problems need parsed boards: start from a clean round trip.
  let w = baseWorld()
  w = mapBoard(w, 1, (b) => {
    let out = withStat(b, 5, 5, E.LION, 0x0c, { stepX: 5, follower: 3 })
    out = withStat(out, 6, 5, E.OBJECT, 0x0e, { code: '@door\r\n:touch\r\n#end' })
    out = withStat(out, 7, 5, E.PUSHER, 0x0e, { stepX: 1 })
    return out
  })
  const parsed = parseWorld(serializeWorld(w, { mode: 'clean' })).world
  let m: World = {
    ...parsed,
    headerFormat: 'legacy',
    info: {
      ...parsed.info,
      isSave: 1,
      keys: [3, 0, 0, 0, 0, 0, 0],
      boardTimeSec: 5,
      boardTimeHsec: 99,
      unk1: 4,
      flags: ['gotkey', '', '', '', '', '', '', '', '', ''],
    },
  }
  m = mapBoard(m, 1, (b) => {
    const raw = b.raw as NonNullable<Board['raw']>
    const info = raw.info.slice()
    info[75] = 1 // unkPad
    const rec = ((b.stats[2] as Stat).raw ?? new Uint8Array(STAT_SIZE)).slice()
    rec.set([7, 0, 0xd3, 0x39], 17) // Data pointer junk on the object
    let out: Board = { ...b, raw: { ...raw, info } }
    out = patchInfo(out, { isDark: 3, message: 'Leftover', startPlayerX: 1, startPlayerY: 1 })
    out = patchStat(out, 2, { raw: rec })
    out = patchStat(out, 0, { stepX: 144, leader: -30208, p1: 7 })
    out = { ...out, stats: [...out.stats, stat(0, 0, E.MESSAGE_TIMER, { cycle: 1, p2: 9, underElement: E.BOARD_EDGE })] }
    return out
  })
  // Player stat on a non-player tile on board 2.
  m = mapBoard(m, 2, (b) => withTile(b, 30, 12, E.EMPTY, 0))
  return m
}

describe('DEMO.ZZT', () => {
  it('has no BLOCK diagnostics and can be saved', () => {
    const demo = loadDemo()
    expect(blocks(validateWorld(demo))).toEqual([])
    expect(canSave(demo)).toEqual({ ok: true, blocking: [] })
    expect(canSave(demo, { fileStem: 'DEMO' }).ok).toBe(true)
  })
  it('validation does not mutate the world', () => {
    const demo = loadDemo()
    validateWorld(demo)
    expect(serializeWorld(demo, { mode: 'preserve' })).toEqual(DEMO_BYTES)
  })
  it('autoFixAll output re-validates without AUTO-FIX diagnostics and round-trips through clean mode', () => {
    const demo = loadDemo()
    expect(autofixes(validateWorld(demo)).length).toBeGreaterThan(0) // ZZT leaves junk in the player stats
    const fixed = autoFixAll(demo)
    expect(autofixes(validateWorld(fixed))).toEqual([])
    expect(blocks(validateWorld(fixed))).toEqual([])
    const clean = serializeWorld(fixed, { mode: 'clean' })
    const reparsed = parseWorld(clean)
    expect(reparsed.issues.filter((i) => i.severity === 'error')).toEqual([])
    expect(serializeWorld(reparsed.world, { mode: 'clean' })).toEqual(clean)
    expect(autofixes(validateWorld(reparsed.world))).toEqual([])
    // The fixes are real data changes, so preserve mode writes them too.
    const preserved = parseWorld(serializeWorld(fixed, { mode: 'preserve' })).world
    expect(autofixes(validateWorld(preserved))).toEqual([])
  })
  it('after autoFixAll, preserve and clean exports decode to the same world', () => {
    const fixed = autoFixAll(loadDemo())
    const viaPreserve = parseWorld(serializeWorld(fixed, { mode: 'preserve' })).world
    const viaClean = parseWorld(serializeWorld(fixed, { mode: 'clean' })).world
    expect(serializeWorld(viaPreserve, { mode: 'clean' })).toEqual(serializeWorld(viaClean, { mode: 'clean' }))
  })
})

describe('autoFixAll', () => {
  it('fixes every AUTO-FIX rule of a messy world and leaves the rest', () => {
    const m = messyWorld()
    const before = validateWorld(m, { fileStem: 'messy' })
    const rules = new Set(autofixes(before).map((d) => d.rule))
    for (const r of ['W-HDR-1', 'W-HDR-3', 'W-HDR-5', 'W-HDR-7', 'W-HDR-9', 'W-NAME-1', 'O-FLAG-2', 'B-INFO-3', 'B-INFO-6', 'B-INFO-7', 'B-INFO-9', 'S-PLR-3', 'S-PLR-5', 'S-POS-2', 'S-STEP-1', 'S-CENT-4', 'S-CODE-5', 'O-CODE-1', 'O-CODE-2']) {
      expect(rules.has(r), r).toBe(true)
    }
    const fixed = autoFixAll(m, { fileStem: 'messy' })
    const after = validateWorld(fixed, { fileStem: 'messy' })
    expect(autofixes(after)).toEqual([])
    expect(blocks(after)).toEqual([])
    expect(fixed.info.name).toBe('MESSY')
    expect(fixed.boards[1]?.stats.length).toBe(4) // message timer dropped
    expect(fixed.boards[1]?.stats[2]?.code).toBe('@door\r:touch\r#end\r')
    // Warnings are not auto-fixed.
    const warnRules = before.filter((d) => d.severity === 'warn').map((d) => d.rule)
    expect(after.filter((d) => d.severity === 'warn').map((d) => d.rule)).toEqual(warnRules)

    const clean = serializeWorld(fixed, { mode: 'clean' })
    const reparsed = parseWorld(clean).world
    expect(serializeWorld(reparsed, { mode: 'clean' })).toEqual(clean)
    expect(autofixes(validateWorld(reparsed, { fileStem: 'MESSY' }))).toEqual([])
    expect(autofixes(validateWorld(parseWorld(serializeWorld(fixed, { mode: 'preserve' })).world, { fileStem: 'MESSY' }))).toEqual([])
  })
  it('returns the same world when nothing needs fixing, and is idempotent', () => {
    const w = baseWorld()
    expect(autoFixAll(w)).toBe(w)
    const once = autoFixAll(messyWorld(), { fileStem: 'MESSY' })
    expect(autoFixAll(once, { fileStem: 'MESSY' })).toBe(once)
  })
  it('does not apply BLOCK fixes', () => {
    const w = mapBoard(baseWorld(), 1, (b) => withTile(b, 5, 5, E.OBJECT, 0x0e))
    expect(autoFixAll(w)).toBe(w)
    expect(canSave(w).ok).toBe(false)
  })
})

describe('canSave', () => {
  it('lists the BLOCK diagnostics', () => {
    const w = mapBoard(baseWorld(), 1, (b) => withStat(b, 10, 10, E.OBJECT, 0x0e, { code: `${'x'.repeat(20_000)}\r` }))
    const r = canSave(w)
    expect(r.ok).toBe(false)
    expect(r.blocking.map((d) => d.rule)).toEqual(['B-SIZE-1'])
  })
})

describe('budgets (04 §4.2, W-MEM)', () => {
  it('boardBudget.bytes equals the clean serializer length for every DEMO board', () => {
    const demo = loadDemo()
    for (const b of demo.boards) {
      const bud = boardBudget(b)
      expect(bud.bytes).toBe(serializeBoard(b, 'clean').length)
      expect(bud.stats).toBe(b.stats.length)
      expect([bud.maxBytes, bud.maxStats, bud.warnBytes, bud.warnStats]).toEqual([20_000, 151, 19_000, 141])
    }
  })
  it('worldBudget.fileBytes equals the clean world file length', () => {
    for (const w of [loadDemo(), baseWorld(), messyWorld()]) {
      const bud = worldBudget(w)
      expect(bud.fileBytes).toBe(serializeWorld(w, { mode: 'clean' }).length)
      expect(bud.boards).toBe(w.boards.length)
      expect(bud.boardBudgets.map((b) => b.bytes)).toEqual(w.boards.map((b) => serializeBoard(b, 'clean').length))
    }
    expect(worldBudget(messyWorld()).flags).toBe(1)
    expect(worldBudget(baseWorld(), { memoryFreeBytes: 432_770 }).memoryFreeBytes).toBe(432_770)
  })
  it('estimates memory as Σ BoardLen + the largest board code + IoTmpBuf, in 8-byte blocks', () => {
    const w = mapBoard(baseWorld(), 2, (b) => withStat(b, 5, 5, E.OBJECT, 0x0e, { code: 'abc\r' }))
    const lens = w.boards.map((b) => Math.ceil(serializeBoard(b, 'clean').length / 8) * 8)
    expect(estimateMemory(w)).toBe(20_000 + lens.reduce((a, b) => a + b, 0) + 8)
    expect(worldBudget(w).estimatedMemory).toBe(estimateMemory(w))
  })
})

describe('performance', () => {
  it('validateBoard runs well under 5 ms on a typical board (uncached)', () => {
    const demo = loadDemo()
    // Warm up.
    for (let k = 0; k < 3; k++) for (let i = 0; i < demo.boards.length; i++) validateBoard(fresh(demo, i), i)
    // Best of 10 passes: the algorithm's own cost, not a GC pause or a preempted worker.
    const pass = bestMs(10, () => {
      for (let i = 0; i < demo.boards.length; i++) validateBoard(fresh(demo, i), i)
    })
    expect(pass / demo.boards.length).toBeLessThan(2)
  })
  it('re-validating an unchanged world hits the cache and gives identical results', () => {
    const demo = loadDemo()
    const a = validateWorld(demo)
    const b = validateWorld(demo)
    expect(b).toEqual(a)
    // Board diagnostics come last, from the per-board cache: the very same frozen objects, not recomputed ones.
    const cached = demo.boards.flatMap((_, i) => validateBoard(demo, i))
    expect(cached.length).toBeGreaterThan(0)
    const tail = (ds: readonly Diagnostic[]): Diagnostic[] => ds.slice(ds.length - cached.length)
    const [ta, tb] = [tail(a), tail(b)]
    tb.forEach((d, k) => {
      expect(d).toBe(ta[k])
      expect(d).toBe(cached[k])
    })
    // A new board object is a cache miss: equal diagnostics, new objects.
    const i = demo.boards.findIndex((_, j) => validateBoard(demo, j).length > 0)
    const recomputed = validateBoard(fresh(demo, i), i)
    expect(recomputed).toEqual(validateBoard(demo, i))
    expect(recomputed[0]).not.toBe(validateBoard(demo, i)[0])
  })
})

/**
 * Best (minimum) wall time of `runs` calls of `f`, in ms: an estimate of the
 * code's own cost that a GC pause or a preempted test worker during one call
 * does not inflate (unlike a single-shot or average measurement).
 */
function bestMs(runs: number, f: () => void): number {
  let best = Number.POSITIVE_INFINITY
  for (let k = 0; k < runs; k++) {
    const t0 = performance.now()
    f()
    best = Math.min(best, performance.now() - t0)
  }
  return best
}

/** The world with board `i` replaced by a shallow copy (a new object, so no cached result applies). */
function fresh(world: World, i: number): World {
  return mapBoard(world, i, (b) => ({ ...b }))
}
