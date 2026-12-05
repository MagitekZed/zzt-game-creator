/**
 * Adversarial verification of the ZZT-OOP tooling against the Pascal source
 * (reference/reconstruction-of-zzt/SRC/OOP.PAS, SOUNDS.PAS, TXTWIND.PAS,
 * GAME.PAS) rather than against the implementation's own comments.
 */
import { describe, expect, it } from 'vitest'
import { analyzeCode } from './analyze'
import { lintCode, lintStat } from './lint'
import type { OopLintOptions } from './lint'
import { completeAt } from './complete'
import { hoverAt } from './hover'
import { findReferences } from './references'
import { parsePlay, scanPlay } from './play'
import { ELEMENT_WORDS, COLOUR_WORDS } from './vocab'
import { boardWith, demoWorld, prog, worldWith } from './testWorld'
import type { TestStat } from './testWorld'
import { E } from '../elements'

const ids = (code: string, ctx: OopLintOptions = {}): string[] => lintCode(code, ctx).map((d) => d.rule)
const errors = (code: string, ctx: OopLintOptions = {}): string[] =>
  lintCode(code, ctx)
    .filter((d) => d.severity === 'error')
    .map((d) => d.rule)

function onBoard(stats: readonly TestStat[], filler = 0): OopLintOptions {
  return { world: worldWith([boardWith(stats, { filler })]), boardIndex: 1, statIndex: 1 }
}

describe('vocabulary against ELEMENTS.PAS InitElementDefs + OopStringToWord (03 §8.1)', () => {
  it('maps exactly the 03 §18.2 kind words, first index wins, empty word = board edge', () => {
    const expected: Record<string, number> = {
      EMPTY: 0, '': 1, MONITOR: 3, PLAYER: 4, AMMO: 5, TORCH: 6, GEM: 7, KEY: 8, DOOR: 9, SCROLL: 10,
      PASSAGE: 11, DUPLICATOR: 12, BOMB: 13, ENERGIZER: 14, STAR: 15, CLOCKWISE: 16, COUNTER: 17,
      BULLET: 18, WATER: 19, FOREST: 20, SOLID: 21, NORMAL: 22, BREAKABLE: 23, BOULDER: 24,
      SLIDERNS: 25, SLIDEREW: 26, FAKE: 27, INVISIBLE: 28, BLINKWALL: 29, TRANSPORTER: 30, LINE: 31,
      RICOCHET: 32, BEAR: 34, RUFFIAN: 35, OBJECT: 36, SLIME: 37, SHARK: 38, SPINNINGGUN: 39,
      PUSHER: 40, LION: 41, TIGER: 42, HEAD: 44, SEGMENT: 45,
    }
    expect(Object.fromEntries(ELEMENT_WORDS)).toEqual(expected)
  })
  it('colour words are ColorNames[i] + 8 (GAME.PAS:92, OOP.PAS:359-365)', () => {
    expect(Object.fromEntries(COLOUR_WORDS)).toEqual({ BLUE: 9, GREEN: 10, CYAN: 11, RED: 12, PURPLE: 13, YELLOW: 14, WHITE: 15 })
  })
})

describe('dispatch corner cases (OOP.PAS:554-822)', () => {
  it('#then alone skips THEN and re-dispatches the CR (no command, no error)', () => {
    const p = analyzeCode(prog('#then'))
    expect(p.ops.map((o) => o.type)).toEqual(['blank'])
    expect(errors(prog('#then'))).toEqual([])
  })
  it('a second THEN is a command word: Bad command THEN (03 §7.2)', () => {
    expect(errors(prog('#if x then then go n'))).toContain('L30')
    expect(errors(prog('#if x then then go n', ':then'))).not.toContain('L30')
  })
  it('#:x sends to the empty target and is never a Bad command', () => {
    const p = analyzeCode(prog('#:x'))
    const op = p.ops[0]
    expect(op?.type === 'command' && op.send).toEqual({ target: '', label: 'X' })
    expect(errors(prog('#:x'))).toEqual([])
  })
  it('## re-dispatches the second # (a command)', () => {
    const p = analyzeCode(prog('##go n'))
    expect(p.ops.map((o) => (o.type === 'command' ? o.command : o.type))).toEqual(['GO'])
  })
  it('empty program and empty lines', () => {
    expect(analyzeCode('').lines).toEqual([])
    expect(lintCode('')).toEqual([])
    expect(completeAt('', 0)).toBeNull()
    expect(hoverAt('', 0)).toBeNull()
    expect(lintCode('\r\r\r')).toEqual([])
  })
  it('#try n s: S is a label jump; Bad command when :s is missing', () => {
    expect(errors(prog('#try n s'))).toContain('L30')
    expect(ids(prog('#try n s', ':s'))).toContain('L49')
  })
})

describe('#change (OopPlaceTile keeps the stat when the element is unchanged, OOP.PAS:426-427)', () => {
  it('recolouring objects cannot remove a stat: no L56', () => {
    expect(ids(prog('#change object red object'))).not.toContain('L56')
    expect(ids(prog('#change blue object red object'))).not.toContain('L56')
    expect(ids(prog('#change object gem'))).toContain('L56')
  })
})

describe('#play (SOUNDS.PAS SoundParse / SoundQueue)', () => {
  it('parsePlay returns what SoundParse can store: at most 127 complete notes from at most 255 characters', () => {
    expect(parsePlay('c'.repeat(200)).length).toBe(127)
    expect(scanPlay('c'.repeat(200)).notes.length).toBe(200)
    // SoundParse receives a 255-character Pascal string (OopReadLineToEnd)
    expect(parsePlay(`${'x'.repeat(254)}x`).length).toBe(127)
  })
  it('L103 follows SoundQueue: a dropped line leaves the queue unchanged', () => {
    const line = (n: number): string => `#play ${'c'.repeat(n)}`
    const d = lintCode(prog(line(100), line(50), line(50))).filter((x) => x.rule === 'L103')
    expect(d.map((x) => x.line)).toEqual([1, 2])
    const ok = lintCode(prog(line(100), line(100), line(20))).filter((x) => x.rule === 'L103')
    expect(ok.map((x) => x.line)).toEqual([1])
  })
  it('L104 does not suggest a fix that changes the octave of later notes', () => {
    const d = lintCode(prog('#play b#c')).find((x) => x.rule === 'L104')
    expect(d?.message).not.toMatch(/Use \+c instead/)
    expect(d?.message).toMatch(/\+c and then -/)
    expect(lintCode(prog('#play +++b#')).find((x) => x.rule === 'L104')?.message).toMatch(/no higher octave/)
    expect(lintCode(prog('#play -c!')).find((x) => x.rule === 'L104')?.message).toMatch(/-b and then \+/)
  })
})

describe('stat limit (AddStat: StatCount < MAX_STAT, GAME.PAS:900)', () => {
  it('L113 fires at StatCount 150 (151 stats) only', () => {
    expect(ids(prog('#end'), onBoard([{ code: prog('#end') }], 149))).toContain('L113') // 1 + 1 + 149 = 151
    expect(ids(prog('#end'), onBoard([{ code: prog('#end') }], 148))).not.toContain('L113')
  })
})

describe('hyperlinks (TXTWIND.PAS TextWindowSelect)', () => {
  it('an empty hyperlink target has a readable message', () => {
    const d = lintCode(prog('!:x;Go', 'Text'), onBoard([{ code: prog('!:x;Go', 'Text') }])).find((x) => x.rule === 'L64')
    expect(d?.message).not.toMatch(/named ,/)
  })
  it('a 20-character link followed by ; is not truncated', () => {
    expect(ids(prog('!abcdefghijklmnopqrst;Go', 'x', ':abcdefghijklmnopqrst'))).not.toContain('L83')
    expect(ids(prog('!abcdefghijklmnopqrstu;Go', 'x', ':abcdefghijklmnopqrstu'))).toContain('L83')
  })
})

describe('DEMO.ZZT: every program on every board, board 0 included', () => {
  it('produces no ERROR', () => {
    const world = demoWorld()
    const found: string[] = []
    world.boards.forEach((board, b) => {
      board.stats.forEach((_, s) => {
        for (const d of lintStat(world, b, s)) if (d.severity === 'error') found.push(`${b}/${s} ${d.rule} ${d.message}`)
      })
    })
    expect(found).toEqual([])
  })
  it('findReferences works on every board and every site of DEMO resolves or is a deliberate no-op', () => {
    const world = demoWorld()
    for (let b = 0; b < world.boards.length; b++) {
      const r = findReferences(world, b)
      for (const s of r.sites) expect(typeof s.resolved).toBe('boolean')
    }
  })
})

describe('robustness: invalid model data', () => {
  it('stats on invalid elements, out-of-board positions, forward/self binds', () => {
    const board = boardWith([{ code: prog('@a', '#send b:x') }, { code: prog('@b', ':x', '#end') }])
    const weird = {
      ...board,
      stats: [
        ...board.stats,
        { ...board.stats[1]!, x: 0, y: 0, code: prog('@c'), bindIndex: 0 },
        { ...board.stats[1]!, code: '', bindIndex: 9 },
        { ...board.stats[1]!, code: '', bindIndex: -3 },
      ],
    }
    const elements = new Uint8Array(weird.elements)
    elements[0] = 200
    const world = worldWith([{ ...weird, elements }])
    for (let s = 0; s < weird.stats.length; s++) expect(() => lintStat(world, 1, s)).not.toThrow()
    expect(() => findReferences(world, 1)).not.toThrow()
    expect(lintStat(world, 7, 1)).toEqual([])
    expect(lintStat(world, 1, 99)).toEqual([])
  })
  it('board 0 objects are linted like any other board', () => {
    const world = worldWith([])
    const title = boardWith([{ code: prog('@t', '#go x') }])
    const w2 = { ...world, boards: [title] }
    expect(lintStat(w2, 0, 1).map((d) => d.rule)).toContain('L31')
  })
  it('E.OBJECT constant sanity', () => {
    expect(E.OBJECT).toBe(36)
  })
})

describe('#zap / #restore with a named target (OopWord overwritten by OopIterateStat, OOP.PAS:702-724, 03 §10.7)', () => {
  it('affects only the first object with that name and label, then a label named after the target in the executor', () => {
    const board = boardWith([
      { code: prog('@bob', '#end', ':hit', ':hit') }, // stat 1
      { code: prog('@bob', '#end', ':hit') }, // stat 2
      { code: prog('@me', '#zap bob:hit', '#restore bob:hit', '#end', ':bob', "'bob") }, // stat 3
    ])
    const refs = findReferences(worldWith([board]), 1)
    const zap = refs.sites.find((s) => s.statIndex === 3 && s.kind === 'zap')
    expect(zap?.recipients.map((r) => r.statIndex)).toEqual([1, 3])
    const restore = refs.sites.find((s) => s.statIndex === 3 && s.kind === 'restore')
    // no bob has a zapped 'hit, so the loop never gets to the executor
    expect(restore?.recipients).toEqual([])
  })
  it('no follow-up search when the named object has a higher index than the executor', () => {
    const board = boardWith([
      { code: prog('@me', '#zap bob:hit', '#end', ':bob') }, // stat 1
      { code: prog('@bob', '#end', ':hit') }, // stat 2
      { code: prog('@bob', '#end', ':hit') }, // stat 3
    ])
    const zap = findReferences(worldWith([board]), 1).sites.find((s) => s.kind === 'zap')
    expect(zap?.recipients.map((r) => r.statIndex)).toEqual([2])
  })
})

describe('#bind (OOP.PAS:791-799, 03 §4.2, L61-L63)', () => {
  it('L61 when the executor is the lowest-index object with that name; not for a later duplicate', () => {
    const stats = [{ code: prog('@bob', '#bind bob') }, { code: prog('@bob', '#bind bob') }]
    const world = worldWith([boardWith(stats)])
    expect(lintStat(world, 1, 1).map((d) => d.rule)).toContain('L61')
    expect(lintStat(world, 1, 2).map((d) => d.rule)).not.toContain('L61')
  })
  it('L62 for a name nobody has, L63 when the executor code is shared', () => {
    const world = worldWith([boardWith([{ code: prog('@a', '#bind b') }, { bindIndex: 1 }, { code: prog('@b', '#end') }])])
    expect(lintStat(world, 1, 1).map((d) => d.rule)).toContain('L63')
    expect(lintStat(world, 1, 2).map((d) => d.rule)).toContain('L63')
    const lone = worldWith([boardWith([{ code: prog('@a', '#bind zed') }])])
    expect(lintStat(lone, 1, 1).map((d) => d.rule)).toContain('L62')
  })
})

describe('L56 with board context (Q8: removing a lower-index stat shifts the stat list)', () => {
  it('reports a lower-index lion only when the colour matches', () => {
    const lionFirst = [{ element: E.LION, code: '' }, { code: prog('@me', '#change lion gem') }]
    const world = worldWith([boardWith(lionFirst)])
    expect(lintStat(world, 1, 2).map((d) => d.rule)).toContain('L56')
    const lionLast = [{ code: prog('@me', '#change lion gem') }, { element: E.LION, code: '' }]
    expect(lintStat(worldWith([boardWith(lionLast)]), 1, 1).map((d) => d.rule)).not.toContain('L56')
  })
})

describe('restore and comments (03 §10.7, L18, L60)', () => {
  it("L18: a prose comment that #restore would turn into a label", () => {
    expect(ids(prog('#restore touch', "'touch me gently", ':x'))).toContain('L18')
    expect(ids(prog('#restore touch', "'touch", ':x'))).not.toContain('L18')
  })
  it("L60: later exact copies followed by a line starting with a letter are skipped", () => {
    const code = prog('#restore hit', '#end', "'hit", 'Ouch', "'hit", 'Ow')
    expect(lintCode(code).filter((d) => d.rule === 'L60').map((d) => d.line)).toEqual([4])
    expect(ids(prog('#restore hit', '#end', "'hit", 'Ouch', "'hit", '#end'))).not.toContain('L60')
  })
  it('a label that exists only zapped is fine when the program restores it (03 §16.3)', () => {
    expect(errors(prog('#restore touch', '#touch', '#end', "'touch", 'Hi'))).toEqual([])
    expect(errors(prog('#touch', '#end', "'touch", 'Hi'))).toEqual([])
    expect(ids(prog('#touch', '#end', "'touch", 'Hi'))).toContain('L30')
  })
})

describe('completion with board context', () => {
  const board = boardWith([
    { code: prog('@me', '#end', ':touch', '!|') },
    { code: prog('@bob', '#end', ':wave') },
  ])
  const ctx = { world: worldWith([board]), boardIndex: 1, statIndex: 1 }
  it('hyperlink targets are offered in upper case (they are case-sensitive)', () => {
    const code = prog('@me', '#end', ':touch', '!')
    const c = completeAt(code, code.length - 1, ctx)
    expect(c?.slot).toBe('hyperlink')
    expect(c?.items.map((i) => i.label)).toEqual(expect.arrayContaining(['BOB:', 'OTHERS:', 'touch']))
    expect(c?.items.map((i) => i.label)).not.toContain('bob:')
    const code2 = prog('@me', '#end', ':touch', '!bob:')
    const c2 = completeAt(code2, code2.length - 1, ctx)
    expect(c2?.items.map((i) => i.label)).toContain('BOB:WAVE')
  })
})

describe('music preview length cap', () => {
  it('playText plays what ZZT plays: at most 127 events', () => {
    expect(parsePlay(`q${'c'.repeat(300)}`).every((n) => n.durationTicks === 8)).toBe(true)
    expect(parsePlay(`q${'c'.repeat(300)}`).length).toBe(127)
  })
})

describe('hover text', () => {
  it('an @ line with no title shows the Interaction fallback (OOP.PAS:838-839)', () => {
    expect(hoverAt(prog('@', '#end'), 0)?.doc).toMatch(/Interaction/)
    expect(hoverAt(prog('@Big Guy', '#end'), 0)?.doc).toMatch(/"Big Guy"/)
  })
})
