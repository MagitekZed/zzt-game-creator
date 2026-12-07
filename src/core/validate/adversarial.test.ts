/**
 * Adversarial edge cases for the validator, each re-derived from the
 * Reconstruction of ZZT source (commit ef32f44): centipede states that the
 * engine itself produces, stat-less and out-of-range data, signed fields,
 * 151/152-stat boards, removals through fixes with binds and links, board 0,
 * empty strings and DEMO.ZZT.
 */

import { describe, expect, it } from 'vitest'
import { MAX_BOARD_BYTES, tileIndex } from '../model'
import type { Board, Stat, World } from '../model'
import { E } from '../elements'
import { boardByteSize, parseWorld, serializeWorld } from '../format'
import { applyFix, autoFixAll, boardBudget, canSave, validateBoard, validateWorld, worldBudget } from './index'
import type { Diagnostic } from './index'
import { baseWorld, expectFixed, expectNoRule, expectRule, loadDemo, mapBoard, patchInfo, patchStat, stat, withStat, withTile } from './testUtils'

const on1 = (f: (b: Board) => Board): World => mapBoard(baseWorld(), 1, f)
const blocks = (ds: readonly Diagnostic[]): Diagnostic[] => ds.filter((d) => d.severity === 'block')
const rules = (w: World): string[] => validateWorld(w).map((d) => `${d.rule}/${d.severity}`)

/** Board 1 with a head (stat 1) and two segments (stats 2, 3) in a row, links as given per stat [follower, leader]. */
function centipede(links: Array<[number, number]>, elements: number[] = [E.CENTIPEDE_HEAD, E.CENTIPEDE_SEGMENT, E.CENTIPEDE_SEGMENT]): World {
  return on1((b) => {
    let out = b
    elements.forEach((e, k) => {
      const [follower, leader] = links[k] as [number, number]
      out = withStat(out, 10 + k, 5, e, 0x0c, { follower, leader })
    })
    return out
  })
}

describe('S-CENT: states ZZT itself produces are not blocked (ELEMENTS.PAS ElementCentipedeHeadTick L246–254)', () => {
  it('a reversed centipede (the new head keeps Leader = its follower) is valid', () => {
    // Before reversal: head 1 -> 2 -> 3. The reversal loop (L245–253) sets 1.Leader := -1, swaps
    // Follower/Leader along the chain and finally 3.Follower := 3.Leader; tile 3 becomes the head,
    // tile 1 a segment. Result: 1 = (F -1, L 2), 2 = (F 1, L 3), 3 = (F 2, L 2).
    const w = centipede(
      [
        [-1, 2],
        [1, 3],
        [2, 2],
      ],
      [E.CENTIPEDE_SEGMENT, E.CENTIPEDE_SEGMENT, E.CENTIPEDE_HEAD],
    )
    expect(blocks(validateWorld(w))).toEqual([])
    expectNoRule(w, 'S-CENT-2')
  })
  it("a head's Leader is never read (reset to -1 before the reversal, L246), so any value is harmless", () => {
    const w = centipede([
      [2, 7],
      [3, 1],
      [-1, 2],
    ])
    expectNoRule(w, 'S-CENT-1')
    expectNoRule(w, 'S-CENT-2')
  })
  it('a segment with a one-sided leader is still blocked', () => {
    expectRule(
      centipede([
        [-1, -1],
        [-1, 1],
        [-1, -1],
      ]),
      'S-CENT-2',
      'block',
    )
  })
  it('a head whose follower is 0 or itself is still blocked (the chain walk only stops at -1)', () => {
    expectRule(centipede([[0, -1], [-1, -1], [-1, -1]]), 'S-CENT-1', 'block')
    expectRule(centipede([[1, -1], [-1, -1], [-1, -1]]), 'S-CENT-1', 'block')
  })
  it('a lone segment with Leader -32768 is the legal "becomes a head" transient (SegmentTick L307–317)', () => {
    const w = on1((b) => withStat(b, 10, 5, E.CENTIPEDE_SEGMENT, 0x0c, { leader: -32768 }))
    expect(validateWorld(w)).toEqual([])
  })
})

describe('S-STEP-1 star: ElementStarTick overwrites Step with CalcDirectionSeek before every use (L681–684)', () => {
  it('a large star step is not a BLOCK (it is never read)', () => {
    const w = on1((b) => withStat(b, 10, 10, E.STAR, 0x0f, { stepX: 5, stepY: -3, p2: 50 }))
    expect(blocks(validateWorld(w))).toEqual([])
    const d = expectRule(w, 'S-STEP-1', 'autofix')
    expectFixed(w, d)
  })
  it('a large bullet step is still a BLOCK (ElementBulletTick moves along Step)', () => {
    expectRule(on1((b) => withStat(b, 10, 10, E.BULLET, 0x0f, { stepX: 2 })), 'S-STEP-1', 'block')
  })
})

describe('S-UNDER-2 severity follows the stat-less hazard of the restored element (04 §5.4)', () => {
  it('blocks an Under that becomes a stat-less scroll/object/passage', () => {
    for (const e of [E.SCROLL, E.OBJECT, E.PASSAGE, E.SLIME]) {
      expectRule(on1((b) => withStat(b, 10, 10, E.LION, 0x0c, { underElement: e, underColor: 0x0f })), 'S-UNDER-2', 'block')
    }
  })
  it('only warns for an Under that becomes an inert stat-less conveyor or star', () => {
    for (const e of [E.CONVEYOR_CW, E.STAR, E.CENTIPEDE_SEGMENT]) {
      const w = on1((b) => withStat(b, 10, 10, E.LION, 0x0c, { underElement: e, underColor: 0x0f }))
      expect(blocks(validateWorld(w))).toEqual([])
      expectRule(w, 'S-UNDER-2', 'warn')
    }
  })
  it('follows the expert override for pushable creatures', () => {
    const w = on1((b) => withStat(b, 10, 10, E.LION, 0x0c, { underElement: E.BEAR, underColor: 0x06 }))
    expectRule(w, 'S-UNDER-2', 'block')
    expectRule(w, 'S-UNDER-2', 'warn', { expert: true })
  })
})

describe('player cycle', () => {
  it('a negative player cycle follows the expert override like every S-CYC-2', () => {
    const w = on1((b) => patchStat(b, 0, { cycle: -1 }))
    expectRule(w, 'S-CYC-2', 'block')
    expectRule(w, 'S-CYC-2', 'warn', { expert: true })
  })
  it('board 0 cycle 0 blocks (R-TITLE-1) and the fix restores 1', () => {
    const w = mapBoard(baseWorld(), 0, (b) => patchStat(b, 0, { cycle: 0 }))
    const d = expectRule(w, 'S-PLR-4', 'block')
    expect(d.location.board).toBe(0)
    expectFixed(w, d)
  })
})

describe('fixes that remove stats keep binds and links consistent (RemoveStat via ops)', () => {
  it('removing a stat outside the board (S-POS-1) does not throw', () => {
    for (const [x, y] of [
      [61, 5],
      [0, 5],
      [5, 26],
      [200, 200],
    ] as Array<[number, number]>) {
      const w = on1((b) => ({ ...b, stats: [...b.stats, stat(x, y, E.LION)] }))
      const d = expectRule(w, 'S-POS-1', 'block')
      const fixed = applyFix(w, d)
      expect((fixed.boards[1] as Board).stats.length).toBe(1)
    }
  })
  it('removing a Monitor stat that owns bound code passes the code on (S-CODE-7)', () => {
    const w = on1((b) => {
      let out = withStat(b, 10, 10, E.MONITOR, 0x07, { code: '@a\r#end\r' })
      out = withStat(out, 11, 10, E.OBJECT, 0x0e, { bindIndex: 1 })
      return out
    })
    const d = expectRule(w, 'S-ORPHAN-2', 'block')
    const fixed = applyFix(w, d)
    const b = fixed.boards[1] as Board
    expect(b.stats.length).toBe(2)
    expect((b.stats[1] as Stat).code).toBe('@a\r#end\r')
    expect((b.stats[1] as Stat).bindIndex).toBe(0)
    expect(blocks(validateWorld(fixed))).toEqual([])
  })
  it('autoFixAll drops a message timer in front of a centipede and renumbers its links', () => {
    const w = on1((b) => {
      let out: Board = { ...b, stats: [...b.stats, stat(0, 0, E.MESSAGE_TIMER, { cycle: 1, p2: 5, underElement: E.BOARD_EDGE })] }
      out = withStat(out, 10, 5, E.CENTIPEDE_HEAD, 0x0c, { follower: 3 })
      out = withStat(out, 11, 5, E.CENTIPEDE_SEGMENT, 0x0c, { leader: 2 })
      return patchInfo(out, { message: 'Hi' })
    })
    expect(blocks(validateWorld(w))).toEqual([])
    const fixed = autoFixAll(w)
    const b = fixed.boards[1] as Board
    expect(b.stats.length).toBe(3)
    expect((b.stats[1] as Stat).follower).toBe(2)
    expect((b.stats[2] as Stat).leader).toBe(1)
    expect(b.info.message).toBe('')
    expect(validateWorld(fixed)).toEqual([])
  })
  it('autoFixAll removes two message timers', () => {
    const timer = stat(0, 0, E.MESSAGE_TIMER, { cycle: 1, p2: 5, underElement: E.BOARD_EDGE })
    const w = on1((b) => ({ ...b, stats: [...b.stats, timer, timer] }))
    const fixed = autoFixAll(w)
    expect((fixed.boards[1] as Board).stats.length).toBe(1)
    expect(validateWorld(fixed)).toEqual([])
  })
})

describe('151 and 152 stats (AddStat `StatCount < MAX_STAT`, Stats[0..MAX_STAT+1])', () => {
  function full(count: number): World {
    return on1((b) => {
      const elements = b.elements.slice()
      const colors = b.colors.slice()
      const stats = b.stats.slice()
      for (let k = 1; k < count; k++) {
        const x = ((k - 1) % 58) + 2
        const y = Math.floor((k - 1) / 58) + 2
        elements[tileIndex(x, y)] = E.OBJECT
        colors[tileIndex(x, y)] = 0x0e
        stats.push(stat(x, y, E.OBJECT, { p1: 2, code: k === 1 ? '@first\r#end\r' : '', bindIndex: k === 1 ? 0 : 1 }))
      }
      return { ...b, elements, colors, stats }
    })
  }
  it('151 stats with 150 objects bound to one program: no BLOCK, budget matches the serializer', () => {
    const w = full(151)
    expect(blocks(validateWorld(w))).toEqual([])
    const b = w.boards[1] as Board
    expect(boardBudget(b).bytes).toBe(boardByteSize(b, 'clean'))
    expect(boardBudget(b).stats).toBe(151)
    expectRule(w, 'S-CNT-4', 'warn')
  })
  it('152 stats block saving', () => {
    expect(canSave(full(152)).ok).toBe(false)
  })
  it('validateBoard on a 151-stat board with code is fast (UI runs it on every edit)', () => {
    const w = full(151)
    const big = mapBoard(w, 1, (b) => ({ ...b, stats: b.stats.map((s, i) => (i === 0 ? s : { ...s, bindIndex: 0, code: `@o${i}\r:touch\r#end\r`.repeat(3) })) }))
    validateBoard(big, 1)
    // Best of 20 uncached runs (a new board object each time): the validator's own cost,
    // which a GC pause or a preempted test worker during one run does not inflate.
    let best = Number.POSITIVE_INFINITY
    for (let k = 0; k < 20; k++) {
      const fresh = mapBoard(big, 1, (b) => ({ ...b }))
      const t0 = performance.now()
      validateBoard(fresh, 1)
      best = Math.min(best, performance.now() - t0)
    }
    expect(best).toBeLessThan(5)
  })
})

describe('invalid bytes and signed fields', () => {
  it('element 255 tiles and Under 255 block (E-ID-1, S-UNDER-1)', () => {
    expectRule(on1((b) => withTile(b, 5, 5, 255, 0)), 'E-ID-1', 'block')
    const w = on1((b) => withStat(b, 5, 5, E.LION, 0x0c, { underElement: 255 }))
    expectFixed(w, expectRule(w, 'S-UNDER-1', 'block'))
  })
  it('a stat on an element-200 tile does not crash the checks', () => {
    const w = on1((b) => withStat(b, 5, 5, 200, 0x0c))
    expectRule(w, 'E-ID-1', 'block')
  })
  it('int16 extremes on steps and cycles', () => {
    const w = on1((b) => withStat(b, 5, 5, E.PUSHER, 0x0f, { stepX: -32768, stepY: 0 }))
    const d = expectRule(w, 'S-STEP-1', 'block')
    const fixed = applyFix(w, d)
    expect((fixed.boards[1] as Board).stats[1]?.stepX).toBe(-1)
    expectRule(on1((b) => withStat(b, 5, 5, E.LION, 0x0c, { cycle: -32768 })), 'S-CYC-2', 'block')
  })
  it('a bind index that does not fit DataLen blocks saving', () => {
    const w = on1((b) => withStat(b, 5, 5, E.OBJECT, 0x0e, { bindIndex: 40000 }))
    expectRule(w, 'S-CODE-2', 'block')
  })
})

describe('board 0 and empty strings', () => {
  it('a passage on board 0 to board 0 and exits on board 0 do not report reciprocity', () => {
    const w = mapBoard(baseWorld(), 0, (b) => patchInfo(b, { exits: [1, 0, 0, 0] }))
    expectNoRule(w, 'P-EXIT-2')
  })
  it('an empty title warns; an empty world name warns without a file name', () => {
    expectRule(on1((b) => ({ ...b, title: '' })), 'B-INFO-1', 'warn')
    expectRule({ ...baseWorld(), info: { ...baseWorld().info, name: '' } }, 'W-NAME-1', 'warn')
  })
  it('an empty file stem blocks', () => {
    expectRule(baseWorld(), 'W-NAME-2', 'block', { fileStem: '' })
  })
})

describe('DEMO.ZZT', () => {
  it('auto-fixed DEMO keeps every board under 20,000 bytes and re-parses to the same model', () => {
    const fixed = autoFixAll(loadDemo())
    const bytes = serializeWorld(fixed, { mode: 'clean' })
    expect(worldBudget(fixed).fileBytes).toBe(bytes.length)
    const again = parseWorld(bytes).world
    expect(serializeWorld(again, { mode: 'clean' })).toEqual(bytes)
    for (const b of again.boards) expect(boardByteSize(b, 'clean')).toBeLessThanOrEqual(MAX_BOARD_BYTES)
    expect(validateWorld(again).filter((d) => d.severity !== 'warn')).toEqual([])
  })
  it('DEMO is free of block, warn-level engine problems except the official name', () => {
    expect(rules(loadDemo()).filter((r) => !r.endsWith('/autofix'))).toEqual(['W-NAME-3/warn'])
  })
  it('DEMO opened from DEMO.ZZT (the sample) has no warnings: the official name is only explained', () => {
    const found = validateWorld(loadDemo(), { fileStem: 'DEMO' }).map((d) => `${d.rule}/${d.severity}`)
    expect(found.filter((r) => !r.endsWith('/autofix'))).toEqual(['W-NAME-3/info'])
  })
})

describe('W-NAME with an unusable file name', () => {
  it('blocks the stem and does not offer to copy it into Name', () => {
    const w = baseWorld()
    expectRule(w, 'W-NAME-2', 'block', { fileStem: 'TOOLONGNAME' })
    expectNoRule(w, 'W-NAME-1', { fileStem: 'TOOLONGNAME' })
    expect(autoFixAll(w, { fileStem: 'TOOLONGNAME' })).toBe(w)
    expectNoRule(w, 'W-NAME-1', { fileStem: 'my game' })
  })
  it('a lower-case stem is upper-cased into Name', () => {
    const fixed = autoFixAll(baseWorld(), { fileStem: 'quest-2' })
    expect(fixed.info.name).toBe('QUEST-2')
  })
})

describe('stale diagnostics and bind fixes', () => {
  it('a fix for a stat that has since moved changes nothing', () => {
    const w = on1((b) => withStat(b, 5, 5, E.LION, 0x0c, { cycle: -3 }))
    const d = expectRule(w, 'S-CYC-2', 'block')
    const moved = mapBoard(w, 1, (b) => patchStat(b, 1, { x: 6 }))
    expect(applyFix(moved, d)).toBe(moved)
  })
  it('unbinding a forward bind leaves the stat without code and the owner untouched', () => {
    const w = on1((b) => {
      let out = withStat(b, 5, 5, E.OBJECT, 0x0e, { bindIndex: 2 })
      out = withStat(out, 6, 5, E.OBJECT, 0x0e, { code: '@b\r#end\r' })
      return out
    })
    const d = expectRule(w, 'S-CODE-2', 'block')
    const fixed = applyFix(w, d)
    const b = fixed.boards[1] as Board
    expect((b.stats[1] as Stat).bindIndex).toBe(0)
    expect((b.stats[1] as Stat).code).toBe('')
    expect((b.stats[2] as Stat).code).toBe('@b\r#end\r')
    expect(blocks(validateWorld(fixed))).toEqual([])
  })
  it('a fake player is erased by its fix (eraseTile treats GetStatIdAt = -1 like any tile)', () => {
    const w = on1((b) => withTile(b, 5, 5, E.PLAYER, 0x1f))
    const fixed = expectFixed(w, expectRule(w, 'S-PLR-DUP', 'warn'))
    expect((fixed.boards[1] as Board).elements[tileIndex(5, 5)]).toBe(E.EMPTY)
  })
})
