/**
 * Stat rules (04 §5, §12): count, player, pairing with tiles, stacks,
 * coordinates, cycles, steps, Under, centipede links, binds, parameters.
 */

import { describe, expect, it } from 'vitest'
import { STAT_SIZE } from '../model'
import type { Board, Stat, World } from '../model'
import { createBoard, createPlayerStat } from '../create'
import { E } from '../elements'
import { parseWorld, serializeWorld } from '../format'
import { validateWorld } from './index'
import { baseWorld, expectFixed, expectNoRule, expectRule, mapBoard, patchStat, stat, withStat, withTile } from './testUtils'

const on1 = (f: (b: Board) => Board): World => mapBoard(baseWorld(), 1, f)

/** Board 1 with `count` stats in total (player included): lions in rows 2.. */
function crowded(count: number): World {
  return on1((b) => {
    let out: Board = { ...b, stats: b.stats.slice() }
    const elements = out.elements.slice()
    const colors = out.colors.slice()
    const stats = out.stats.slice()
    for (let k = 1; k < count; k++) {
      const x = ((k - 1) % 58) + 2
      const y = Math.floor((k - 1) / 58) + 2
      const ti = (y - 1) * 60 + (x - 1)
      elements[ti] = E.LION
      colors[ti] = 0x0c
      stats.push(stat(x, y, E.LION, { p1: 4 }))
    }
    out = { ...out, elements, colors, stats }
    return out
  })
}

describe('S-CNT stat count (BoardOpen, Stats[0..MAX_STAT+1], AddStat)', () => {
  it('S-CNT-1 blocks a board without stats', () => {
    expectRule(on1((b) => ({ ...b, stats: [] })), 'S-CNT-1', 'block')
  })
  it('S-CNT-2 blocks 153 stats (array overflow)', () => {
    expectRule(crowded(153), 'S-CNT-2', 'block')
  })
  it('S-CNT-3 blocks 152 stats (expert → warn)', () => {
    expectRule(crowded(152), 'S-CNT-3', 'block')
    expectRule(crowded(152), 'S-CNT-3', 'warn', { expert: true })
  })
  it('S-CNT-4 warns at StatCount >= 140 (configurable)', () => {
    expectRule(crowded(141), 'S-CNT-4', 'warn')
    expectNoRule(crowded(140), 'S-CNT-4')
    expectNoRule(crowded(151), 'S-CNT-3')
    expectNoRule(crowded(141), 'S-CNT-4', { statCountWarn: 145 })
  })
})

describe('S-PLR the player stat', () => {
  it('S-PLR-2 blocks a player outside the board', () => {
    expectRule(on1((b) => patchStat(b, 0, { x: 61, y: 5 })), 'S-PLR-2', 'block')
  })
  it('S-PLR-3 auto-fixes a player stat not on a Player tile (BoardChange / MoveStat)', () => {
    const w = on1((b) => withTile(b, 30, 12, E.EMPTY, 0))
    const fixed = expectFixed(w, expectRule(w, 'S-PLR-3', 'autofix'))
    const b = fixed.boards[1] as Board
    expect([b.elements[11 * 60 + 29], b.colors[11 * 60 + 29]]).toEqual([E.PLAYER, 0x1f])
  })
  it('S-PLR-4 blocks cycle 0 (title screen hangs, player frozen) and warns on cycle > 1', () => {
    const title = mapBoard(baseWorld(), 0, (b) => patchStat(b, 0, { cycle: 0 }))
    const d = expectRule(title, 'S-PLR-4', 'block')
    expect(d.message).toMatch(/hang/)
    expectFixed(title, d)
    expectRule(on1((b) => patchStat(b, 0, { cycle: 0 })), 'S-PLR-4', 'block')
    expectRule(on1((b) => patchStat(b, 0, { cycle: 3 })), 'S-PLR-4', 'warn')
    expectRule(on1((b) => patchStat(b, 0, { cycle: -1 })), 'S-CYC-2', 'block')
  })
  it('S-PLR-5 auto-fixes leftover values in the player stat', () => {
    const w = on1((b) => patchStat(b, 0, { stepX: 144, follower: 315, dataPos: 28752 }))
    const fixed = expectFixed(w, expectRule(w, 'S-PLR-5', 'autofix'))
    expect(fixed.boards[1]?.stats[0]).toEqual(createPlayerStat(30, 12))
  })
  it('S-PLR-DUP warns on a fake player (no stat) and on a player clone', () => {
    const fake = on1((b) => withTile(b, 5, 5, E.PLAYER, 0x1f))
    expectFixed(fake, expectRule(fake, 'S-PLR-DUP', 'warn'))
    expectRule(on1((b) => withStat(b, 5, 5, E.PLAYER, 0x1f, { cycle: 1 })), 'S-PLR-DUP', 'warn')
  })
})

describe('S-PAIR statted elements without a stat (Board.Stats[-1], 04 §5.4)', () => {
  it.each([
    [E.SCROLL, 'block'],
    [E.DUPLICATOR, 'block'],
    [E.BOMB, 'block'],
    [E.TRANSPORTER, 'block'],
    [E.OBJECT, 'block'],
    [E.SLIME, 'block'],
    [E.LION, 'block'],
    [E.BEAR, 'block'],
    [E.STAR, 'warn'],
    [E.CONVEYOR_CW, 'warn'],
    [E.BULLET, 'warn'],
    [E.BLINK_WALL, 'warn'],
    [E.SHARK, 'warn'],
    [E.SPINNING_GUN, 'warn'],
    [E.PUSHER, 'warn'],
    [E.CENTIPEDE_HEAD, 'warn'],
    [E.CENTIPEDE_SEGMENT, 'warn'],
  ] as const)('element %i without a stat: %s, fixed by adding a default stat', (element, severity) => {
    const w = on1((b) => withTile(b, 5, 5, element, 0x0e))
    const d = expectRule(w, 'S-PAIR', severity)
    expect(d.location).toMatchObject({ board: 1, x: 5, y: 5 })
    const fixed = expectFixed(w, d)
    const s = fixed.boards[1]?.stats[1] as Stat
    expect([s.x, s.y, s.underElement]).toEqual([5, 5, E.EMPTY])
  })
  it('pushable creatures become a warning with the expert override', () => {
    expectRule(on1((b) => withTile(b, 5, 5, E.TIGER, 0x0b)), 'S-PAIR', 'warn', { expert: true })
  })
})

describe('S-ORPHAN stats on the wrong element (GamePlayLoop dispatches on the tile)', () => {
  it('S-ORPHAN-1 warns on a stat on a stat-less element and removes it', () => {
    const w = on1((b) => withStat(b, 5, 5, E.NORMAL, 0x0e))
    const fixed = expectFixed(w, expectRule(w, 'S-ORPHAN-1', 'warn'))
    expect(fixed.boards[1]?.stats.length).toBe(1)
  })
  it('S-ORPHAN-2 blocks a stat on a Monitor tile (expert → warn)', () => {
    const w = on1((b) => withStat(b, 5, 5, E.MONITOR, 0x07, { cycle: 1 }))
    expectFixed(w, expectRule(w, 'S-ORPHAN-2', 'block'))
    expectRule(w, 'S-ORPHAN-2', 'warn', { expert: true })
  })
})

describe('S-STACK-1 stacked stats (GetStatIdAt returns the lowest index)', () => {
  it('warns on two stats in one cell', () => {
    const w = on1((b) => ({ ...withStat(b, 5, 5, E.LION, 0x0c), stats: [...withStat(b, 5, 5, E.LION, 0x0c).stats, stat(5, 5, E.LION)] }))
    const d = expectRule(w, 'S-STACK-1', 'warn')
    expect(d.location.stat).toBe(2)
  })
  /** Board 1: a Ruffian tile at (5,5) with stat 1 (Under Empty) and stat 2 stacked on it with the given Under. */
  const stacked = (upperUnder: number): World =>
    on1((b) => {
      const one = withStat(b, 5, 5, E.RUFFIAN, 0x0d)
      return { ...one, stats: [...one.stats, stat(5, 5, E.RUFFIAN, { underElement: upperUnder, underColor: 0x0b })] }
    })
  it('says the lower stat starts behaving as the upper stat\'s creature Under once the upper one leaves (MoveStat restores Under)', () => {
    const d = expectRule(stacked(E.TIGER), 'S-STACK-1', 'warn')
    expect(d.explanation).toMatch(/if stat 2 leaves first, its Under is a Tiger, so stat 1 starts behaving as a Tiger/)
    // The other way round: stat 1's Under is empty floor, so stat 2 is left as an orphan.
    expect(d.explanation).toMatch(/if stat 1 leaves first, stat 2 is left on an? \w+ tile as an orphan/)
    expect(d.explanation).not.toMatch(/restored floor/)
  })
  it('says the lower stat carries on as the same creature when the upper Under is the tile\'s own element', () => {
    const d = expectRule(stacked(E.RUFFIAN), 'S-STACK-1', 'warn')
    expect(d.explanation).toMatch(/so stat 1 carries on as a Ruffian/)
  })
  it('says the lower stat is left as an orphan when the upper Under is not a statted element', () => {
    const d = expectRule(stacked(E.EMPTY), 'S-STACK-1', 'warn')
    expect(d.explanation).toMatch(/if stat 2 leaves first, stat 1 is left on an? \w+ tile as an orphan/)
    // A statted Under on a stacked tile is not a stat-less creature waiting to appear (S-UNDER-2 stays quiet).
    expectNoRule(stacked(E.TIGER), 'S-UNDER-2')
  })
  it('only explains the passage a player stands on (BoardPassageTeleport)', () => {
    const w = on1((b) => {
      const withPassage: Board = { ...b, stats: [...b.stats, stat(30, 12, E.PASSAGE, { p3: 2 })] }
      return patchStat(withPassage, 0, { underElement: E.PASSAGE, underColor: 0x1f })
    })
    const all = validateWorld(mapBoard(w, 2, (b) => withStat(b, 9, 9, E.PASSAGE, 0x1f, { p3: 1 })))
    expect(all.filter((d) => d.severity !== 'info')).toEqual([])
    expect(all.some((d) => d.rule === 'S-STACK-1' && d.severity === 'info')).toBe(true)
  })
})

describe('S-POS stat coordinates', () => {
  it('S-POS-1 blocks a stat outside the board', () => {
    const w = on1((b) => ({ ...b, stats: [...b.stats, stat(70, 5, E.LION)] }))
    expectFixed(w, expectRule(w, 'S-POS-1', 'block'))
  })
  it('S-POS-2 auto-fixes a leftover message timer at (0,0) and its message', () => {
    const w = on1((b) => ({ ...b, info: { ...b.info, message: 'Hi' }, stats: [...b.stats, stat(0, 0, E.MESSAGE_TIMER, { cycle: 1, p2: 20, underElement: 1 })] }))
    const fixed = expectFixed(w, expectRule(w, 'S-POS-2', 'autofix'))
    expect(fixed.boards[1]?.stats.length).toBe(1)
    expect(fixed.boards[1]?.info.message).toBe('')
  })
})

describe('S-CYC cycles (GamePlayLoop: Cycle <> 0 and CurrentTick mod Cycle = i mod Cycle)', () => {
  it('S-CYC-1 warns on cycle 0 except for passages', () => {
    expectFixed(on1((b) => withStat(b, 5, 5, E.LION, 0x0c, { cycle: 0 })), expectRule(on1((b) => withStat(b, 5, 5, E.LION, 0x0c, { cycle: 0 })), 'S-CYC-1', 'warn'))
    expectNoRule(on1((b) => withStat(b, 5, 5, E.PASSAGE, 0x1f, { cycle: 0, p3: 1 })), 'S-CYC-1')
  })
  it('S-CYC-2 blocks negative cycles (expert → warn)', () => {
    const w = on1((b) => withStat(b, 5, 5, E.LION, 0x0c, { cycle: -2 }))
    const fixed = expectFixed(w, expectRule(w, 'S-CYC-2', 'block'))
    expect(fixed.boards[1]?.stats[1]?.cycle).toBe(2)
    expectRule(w, 'S-CYC-2', 'warn', { expert: true })
  })
  it('S-CYC-3 blocks a transporter with cycle 0 (division by zero in ElementTransporterDraw)', () => {
    const w = on1((b) => withStat(b, 5, 5, E.TRANSPORTER, 0x0f, { cycle: 0, stepX: 1 }))
    expect(expectFixed(w, expectRule(w, 'S-CYC-3', 'block')).boards[1]?.stats[1]?.cycle).toBe(2)
  })
  it('S-CYC-6 warns above 420', () => {
    expectRule(on1((b) => withStat(b, 5, 5, E.LION, 0x0c, { cycle: 500 })), 'S-CYC-6', 'warn')
  })
})

describe('S-STEP steps (04 §5.9)', () => {
  it('S-STEP-1 blocks large steps on elements that move along them, auto-fixes them elsewhere', () => {
    const bullet = on1((b) => withStat(b, 5, 5, E.BULLET, 0x0f, { stepX: 2, stepY: 0, p1: 1 }))
    const fixed = expectFixed(bullet, expectRule(bullet, 'S-STEP-1', 'block'))
    expect([fixed.boards[1]?.stats[1]?.stepX, fixed.boards[1]?.stats[1]?.stepY]).toEqual([1, 0])
    const lion = on1((b) => withStat(b, 5, 5, E.LION, 0x0c, { stepX: 5, stepY: -3 }))
    expectFixed(lion, expectRule(lion, 'S-STEP-1', 'autofix'))
  })
  it('S-STEP-1 only warns for a transporter: its step is compared with the mover\'s ±1 delta, never used to index the board', () => {
    const w = on1((b) => withStat(b, 5, 5, E.TRANSPORTER, 0x0f, { cycle: 2, stepX: 0, stepY: 2 }))
    const d = expectRule(w, 'S-STEP-1', 'warn')
    expect(d.message).toMatch(/never transports/)
    expect(d.fixId).toBe('stat-step-clamp')
    const fixed = expectFixed(w, d)
    expect([fixed.boards[1]?.stats[1]?.stepX, fixed.boards[1]?.stats[1]?.stepY]).toEqual([0, 1])
    expect(validateWorld(w).filter((x) => x.rule === 'S-STEP-1' && x.severity === 'block')).toEqual([])
    const far = on1((b) => withStat(b, 5, 5, E.TRANSPORTER, 0x0f, { cycle: 2, stepX: -32768, stepY: 0 }))
    expectRule(far, 'S-STEP-1', 'warn')
    // The elements that do index Tiles[X + StepX] stay BLOCK.
    for (const e of [E.BULLET, E.DUPLICATOR, E.PUSHER, E.BLINK_WALL, E.OBJECT, E.RUFFIAN, E.CENTIPEDE_HEAD, E.CENTIPEDE_SEGMENT]) {
      expectRule(on1((b) => withStat(b, 5, 5, e, 0x0f, { cycle: 2, stepX: 0, stepY: -2 })), 'S-STEP-1', 'block')
    }
  })
  it('S-STEP-2 warns on diagonal steps', () => {
    expectRule(on1((b) => withStat(b, 5, 5, E.PUSHER, 0x0e, { stepX: 1, stepY: 1 })), 'S-STEP-2', 'warn')
  })
  it('S-STEP-3 warns on (0,0) for transporters, pushers, duplicators, blink walls', () => {
    expectRule(on1((b) => withStat(b, 5, 5, E.PUSHER, 0x0e)), 'S-STEP-3', 'warn')
    expectRule(on1((b) => withStat(b, 5, 5, E.BLINK_WALL, 0x0e)), 'S-STEP-3', 'warn')
  })
})

describe('S-UNDER Under tiles (MoveStat / RemoveStat restore them)', () => {
  it('S-UNDER-1 blocks elements above 53', () => {
    const w = on1((b) => withStat(b, 5, 5, E.LION, 0x0c, { underElement: 60 }))
    expectFixed(w, expectRule(w, 'S-UNDER-1', 'block'))
  })
  it('S-UNDER-2 blocks statted Under elements', () => {
    const w = on1((b) => withStat(b, 5, 5, E.LION, 0x0c, { underElement: E.BOMB, underColor: 0x0f }))
    expectFixed(w, expectRule(w, 'S-UNDER-2', 'block'))
  })
  it('S-UNDER-3 warns on board-edge Under; E-ID-2 on element 46', () => {
    expectRule(on1((b) => withStat(b, 5, 5, E.LION, 0x0c, { underElement: E.BOARD_EDGE })), 'S-UNDER-3', 'warn')
    expectRule(on1((b) => withStat(b, 5, 5, E.LION, 0x0c, { underElement: 46 })), 'E-ID-2', 'warn')
  })
})

describe('S-CENT centipede links (ElementCentipedeHeadTick / SegmentTick)', () => {
  /** Head at (10,5) = stat 1, segments at (11,5) = 2 and (12,5) = 3. */
  function centipede(links: Array<[number, number]>): World {
    return on1((b) => {
      let out = withStat(b, 10, 5, E.CENTIPEDE_HEAD, 0x0c)
      out = withStat(out, 11, 5, E.CENTIPEDE_SEGMENT, 0x0c)
      out = withStat(out, 12, 5, E.CENTIPEDE_SEGMENT, 0x0c)
      links.forEach(([f, l], k) => {
        out = patchStat(out, k + 1, { follower: f, leader: l })
      })
      return out
    })
  }
  it('accepts unlinked parts and a valid mutual chain', () => {
    expect(validateWorld(centipede([[-1, -1], [-1, -1], [-1, -1]]))).toEqual([])
    expect(validateWorld(centipede([[2, -1], [3, 1], [-1, 2]]))).toEqual([])
    expect(validateWorld(centipede([[-1, -1], [-1, -2], [-1, -1]]))).toEqual([]) // transient leader -2
  })
  it('S-CENT-1 blocks follower 0, self links and missing stats', () => {
    expectFixed(centipede([[0, -1], [-1, -1], [-1, -1]]), expectRule(centipede([[0, -1], [-1, -1], [-1, -1]]), 'S-CENT-1', 'block'))
    expectRule(centipede([[1, -1], [-1, -1], [-1, -1]]), 'S-CENT-1', 'block')
    expectRule(centipede([[9, -1], [-1, -1], [-1, -1]]), 'S-CENT-1', 'block')
    expectRule(centipede([[-2, -1], [-1, -1], [-1, -1]]), 'S-CENT-1', 'block')
    expectRule(centipede([[-1, -1], [-1, 0], [-1, -1]]), 'S-CENT-1', 'block')
  })
  it('S-CENT-2 blocks one-sided links and links to non-centipedes', () => {
    const w = centipede([[2, -1], [-1, -1], [-1, -1]])
    const fixed = expectFixed(w, expectRule(w, 'S-CENT-2', 'block'))
    expectNoRule(fixed, 'S-CENT-2')
    expectRule(centipede([[-1, -1], [-1, 1], [-1, -1]]), 'S-CENT-2', 'block')
    const withLion = mapBoard(centipede([[4, -1], [-1, -1], [-1, -1]]), 1, (b) => withStat(b, 20, 20, E.LION, 0x0c, { leader: 1 }))
    expectRule(withLion, 'S-CENT-2', 'block')
  })
  it('S-CENT-3 blocks loops (the chain walk never ends)', () => {
    const w = centipede([[2, 3], [3, 1], [1, 2]])
    const d = expectRule(w, 'S-CENT-3', 'block')
    expect(d.location.stat).toBe(1)
    const fixed = expectFixed(w, d)
    expectNoRule(fixed, 'S-CENT-3')
  })
  it('S-CENT-4 auto-fixes links on non-centipede stats', () => {
    const w = on1((b) => withStat(b, 5, 5, E.LION, 0x0c, { follower: 3 }))
    const fixed = expectFixed(w, expectRule(w, 'S-CENT-4', 'autofix'))
    expect(fixed.boards[1]?.stats[1]?.follower).toBe(-1)
  })
})

describe('S-CODE code and binds', () => {
  it('S-CODE-2 blocks self and forward binds (BoardOpen L261–263)', () => {
    const self = on1((b) => withStat(b, 5, 5, E.OBJECT, 0x0e, { bindIndex: 1 }))
    const fixed = expectFixed(self, expectRule(self, 'S-CODE-2', 'block'))
    expect(fixed.boards[1]?.stats[1]?.bindIndex).toBe(0)
    expectRule(on1((b) => withStat(b, 5, 5, E.OBJECT, 0x0e, { bindIndex: 4 })), 'S-CODE-2', 'block')
    const player = on1((b) => patchStat(b, 0, { bindIndex: 1 }))
    expectFixed(player, expectRule(player, 'S-CODE-2', 'block'))
    let valid = withStat(createBoard('B'), 5, 5, E.OBJECT, 0x0e, { code: '#end\r' })
    valid = withStat(valid, 6, 5, E.OBJECT, 0x0e, { bindIndex: 1 })
    expectNoRule(mapBoard(baseWorld(), 1, () => valid), 'S-CODE-2')
  })
  it('S-CODE-3 warns on code that never runs', () => {
    expectRule(on1((b) => withStat(b, 5, 5, E.LION, 0x0c, { code: '#end\r' })), 'S-CODE-3', 'warn')
    expectNoRule(on1((b) => withStat(b, 5, 5, E.SCROLL, 0x0f, { code: 'Hi\r' })), 'S-CODE-3')
  })
  it('S-CODE-4 warns on objects starting mid-program', () => {
    const w = on1((b) => withStat(b, 5, 5, E.OBJECT, 0x0e, { code: '#end\r', dataPos: 3 }))
    expectFixed(w, expectRule(w, 'S-CODE-4', 'warn'))
    expectNoRule(on1((b) => withStat(b, 5, 5, E.OBJECT, 0x0e, { code: '#end\r', dataPos: -1 })), 'S-CODE-4')
  })
  it('S-CODE-5 auto-fixes leftover pointer bytes (01 §4.7)', () => {
    const w0 = on1((b) => withStat(b, 5, 5, E.OBJECT, 0x0e, { code: '#end\r' }))
    const parsed = parseWorld(serializeWorld(w0, { mode: 'clean' })).world
    const b1 = parsed.boards[1] as Board
    const rec = (b1.stats[1] as Stat).raw?.slice() ?? new Uint8Array(STAT_SIZE)
    rec.set([7, 0, 0xd3, 0x39], 17)
    const w = mapBoard(parsed, 1, (b) => patchStat(b, 1, { raw: rec }))
    const fixed = expectFixed(w, expectRule(w, 'S-CODE-5', 'autofix'))
    const bytes = serializeWorld(fixed, { mode: 'preserve' })
    expect(bytes).toEqual(serializeWorld(w0, { mode: 'clean' }))
  })
})

describe('S-PARAM per-element parameters (04 §5.13)', () => {
  it('blocks a duplicator rate of 9+ (Cycle = (9 - P2) * 3), expert → warn', () => {
    const w = on1((b) => withStat(b, 5, 5, E.DUPLICATOR, 0x0f, { stepY: -1, p2: 9 }))
    expect(expectFixed(w, expectRule(w, 'S-PARAM', 'block')).boards[1]?.stats[1]?.p2).toBe(8)
    expectRule(w, 'S-PARAM', 'warn', { expert: true })
  })
  it.each([
    ['lit bomb', E.BOMB, { p1: 5 }],
    ['bomb that vanishes', E.BOMB, { p1: 1 }],
    ['locked object', E.OBJECT, { p2: 1 }],
    ['walking object', E.OBJECT, { stepX: 1 }],
    ['ruffian that never moves', E.RUFFIAN, { p2: 9 }],
    ['bear that never moves', E.BEAR, { p1: 9 }],
    ['star with lifetime 0', E.STAR, { p2: 0, stepX: 1 }],
    ['blink wall mid-cycle', E.BLINK_WALL, { p3: 3, stepX: 1 }],
    ['duplicator phase > 5', E.DUPLICATOR, { p1: 7, stepY: -1 }],
  ] as const)('warns on a %s', (_name, element, fields) => {
    const w = on1((b) => withStat(b, 5, 5, element, 0x0e, { ...fields }))
    expectFixed(w, expectRule(w, 'S-PARAM', 'warn'))
  })
})
