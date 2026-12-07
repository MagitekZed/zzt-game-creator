import { describe, expect, it } from 'vitest'
import { lintCode, lintStat } from './lint'
import type { OopDiagnostic, OopLintOptions } from './lint'
import { OOP_RULES, OOP_RULE_LIST } from './rules'
import { boardWith, demoWorld, prog, worldWith } from './testWorld'
import type { TestStat } from './testWorld'
import { E } from '../elements'

const ids = (code: string, ctx: OopLintOptions = {}): string[] => lintCode(code, ctx).map((d) => d.rule)
const find = (code: string, rule: string, ctx: OopLintOptions = {}): OopDiagnostic[] => lintCode(code, ctx).filter((d) => d.rule === rule)

function expectRule(code: string, rule: string, ctx: OopLintOptions = {}): OopDiagnostic {
  const d = find(code, rule, ctx)[0]
  if (!d) throw new Error(`expected ${rule} for ${JSON.stringify(code)}, got ${JSON.stringify(ids(code, ctx))}`)
  expect(d.severity).toBe(OOP_RULES.get(rule)?.severity)
  return d
}

function expectNo(code: string, rule: string, ctx: OopLintOptions = {}): void {
  expect(ids(code, ctx), JSON.stringify(code)).not.toContain(rule)
}

/** Lint context for stat 1 of a one-board world with these stats (board index 1). */
function onBoard(stats: readonly TestStat[], opts: { flags?: string[]; filler?: number; extraBoards?: TestStat[][] } = {}): OopLintOptions {
  const boards = [boardWith(stats, { filler: opts.filler ?? 0 }), ...(opts.extraBoards ?? []).map((s) => boardWith(s))]
  return { world: worldWith(boards, opts.flags ?? []), boardIndex: 1, statIndex: 1 }
}

describe('rule table (03 §16.2)', () => {
  it('has every statically checkable rule except the validator-owned L01-L03 and L112', () => {
    for (const id of ['L01', 'L02', 'L03', 'L112']) expect(OOP_RULES.has(id)).toBe(false)
    expect(OOP_RULE_LIST.length).toBe(78) // 82 rules in 03 §16.2 minus L01-L03 and L112
    for (const r of OOP_RULE_LIST) expect(r.explanation).toMatch(/03 §|wiki/)
  })
})

describe('lines and labels (L04, L05, L10-L18)', () => {
  it('L04: lines over 255 bytes (not plain text, which L80 covers)', () => {
    const d = expectRule(prog('#end', `#play ${'c'.repeat(300)}`), 'L04')
    expect(d.message).toMatch(/#play/)
    expectRule(prog(`#if x ${'y'.repeat(300)}`), 'L04')
    expectNo(prog('#end', 'x'.repeat(300)), 'L04')
    expectNo(prog('#play cde'), 'L04')
  })
  it('L05: a tab between command words', () => {
    expectRule(prog('#go\tn'), 'L05')
    expectNo(prog('Hello\tworld'), 'L05')
    expectNo(prog('#play c\td'), 'L05')
  })
  it('L10: @ not on byte 0', () => {
    expectRule(prog('#end', '@name'), 'L10')
    expectRule(prog(' @name', '#end'), 'L10')
    expectNo(prog('@name', '#end'), 'L10')
  })
  it('L11: label on line 1', () => {
    expectRule(prog(':touch', '#end'), 'L11')
    expectNo(prog('#end', ':touch'), 'L11')
    expectNo(prog(':restart', '#end'), 'L11')
  })
  it('L12: label not starting with a letter or _', () => {
    expectRule(prog('#end', ': touch'), 'L12')
    expectRule(prog('#end', ':1st'), 'L12')
    expectRule(prog('#end', ':'), 'L12')
    expectNo(prog('#end', ':touch'), 'L12')
    expectNo(prog('#end', ':_x'), 'L12')
  })
  it('L13: label over 20 characters whose 21st is a letter or _', () => {
    expectRule(prog('#end', `:${'a'.repeat(21)}`), 'L13')
    expectNo(prog('#end', ':abcdefghijklmnopqrst1'), 'L13')
    expectNo(prog('#end', ':abcdefghijklmnopqrst'), 'L13')
  })
  it('L14: label named like a command or THEN', () => {
    expectRule(prog('#end', ':go'), 'L14')
    expectRule(prog('#end', ':die'), 'L14')
    expectRule(prog('#end', ':then'), 'L14')
    expectNo(prog('#end', ':go2'), 'L14')
    expectNo(prog('#end', ':touch'), 'L14')
  })
  it('L15: :restart (unless a lowercase !restart hyperlink reaches it)', () => {
    expectRule(prog('#end', ':restart'), 'L15')
    expectNo(prog('#end', ':touch', '!restart;Again', 'Bye', '#end', ':restart'), 'L15')
  })
  it('L16: a send reaching another label first', () => {
    const d = expectRule(prog('#send hit', '#end', ':hit2', ':hit'), 'L16')
    expect(d.message).toMatch(/line 3/)
    expectRule(prog('#end', ':touch', '!hit;Hit', 'x', ':hit2', ':hit'), 'L16')
    expectNo(prog('#send hit', '#end', ':hit', ':hit2'), 'L16')
    // 03 §16.3: labels with trailing digits are fine when nothing shadows them.
    expectNo(prog('#send hit', '#end', ':hit2'), 'L16')
    expectNo(prog('#send hit', '#end', ":hit 'note"), 'L16')
  })
  it('L17: duplicate label never zapped', () => {
    expectRule(prog('#end', ':a', '#end', ':a'), 'L17')
    expectRule(prog('#end', ':a', '#end', ":a 'second"), 'L17')
    expectNo(prog('#end', ':a', '#zap a', '#end', ':a'), 'L17')
    expectNo(prog('#end', ':go away', '#end', ':go there'), 'L17')
    const ctx = onBoard([{ code: prog('@me', '#end', ':a', '#end', ':a') }, { code: prog('#zap all:a') }])
    expectNo(prog('@me', '#end', ':a', '#end', ':a'), 'L17', ctx)
    // Its own #zap others:a reaches this code only through a stat that shares it (OOP.PAS:228-236, 706-711).
    const others = prog('@me', '#zap others:a', '#end', ':a', '#end', ':a')
    expectRule(others, 'L17', onBoard([{ code: others }]))
    expectNo(others, 'L17', onBoard([{ code: others }, { bindIndex: 1 }]))
  })
  it('L18: a prose comment that #restore turns into a label', () => {
    expectRule(prog('#restore x', '#end', "'x marks the spot"), 'L18')
    expectNo(prog('#restore x', '#end', "'x"), 'L18')
    expectNo(prog('#end', "'x marks the spot"), 'L18')
    const others = prog('@me', '#restore others:x', '#end', "'x marks the spot")
    expectNo(others, 'L18', onBoard([{ code: others }]))
    expectRule(others, 'L18', onBoard([{ code: others }, { bindIndex: 1 }]))
  })
})

describe('moves (L20, L21)', () => {
  it('L20: bad direction after / or ?', () => {
    expectRule(prog('/ne'), 'L20')
    expectRule(prog('?'), 'L20')
    expectRule(prog('/cw'), 'L20')
    for (const ok of ['/n', '/i', '?seek', '/opp rndp flow']) expectNo(prog(ok), 'L20')
  })
  it('L21: text after a move', () => {
    expectRule(prog('/n hello'), 'L21')
    expectRule(prog('/n!a;b'), 'L21')
    for (const ok of ['/n/n', "/n'comment", '/n#shoot s', '/n@x', '/n?e']) expectNo(prog(ok), 'L21')
  })
})

describe('commands (L30-L56)', () => {
  it('L30: bare #word with no label is a Bad command error', () => {
    const d = expectRule(prog('#end', '#foo'), 'L30')
    expect(d.message).toMatch(/Bad command FOO/)
    expectRule(prog('#take gems 5 notenough'), 'L30')
    expectRule(prog('#if x then then go n'), 'L30')
    expectNo(prog('#foo', ':foo'), 'L30')
    expectNo(prog('#bob:hit'), 'L30')
    expectNo(prog('#take gems 5 notenough', '#end', ':notenough'), 'L30')
  })
  it('L30 downgrades to WARNING with #bind or a zapped-only label', () => {
    expect(find(prog('#bind x', '#foo'), 'L30')[0]?.severity).toBe('warning')
    expect(find(prog('#foo', "'foo"), 'L30')[0]?.severity).toBe('warning')
    // 03 §16.3: not flagged at all when the program restores it.
    expectNo(prog('#restore foo', '#foo', "'foo"), 'L30')
  })
  it('L31: missing or bad direction', () => {
    for (const bad of ['#go', '#go ne', '#walk cw', '#shoot foo', '#put x gem', '#if blocked foo then end', '#try up', '#throwstar']) {
      expectRule(prog(bad), 'L31')
    }
    for (const ok of ['#go seek', '#walk i', '#if blocked n then end', '#shoot opp seek']) expectNo(prog(ok), 'L31')
  })
  it('L32: #put with a (0,0) direction', () => {
    expectRule(prog('#put i gem'), 'L32')
    expectRule(prog('#put opp i gem'), 'L32')
    expectNo(prog('#put n gem'), 'L32')
    expectNo(prog('#put flow gem'), 'L32')
  })
  it('L33: unknown element word', () => {
    expectRule(prog('#put n wall'), 'L33')
    expect(expectRule(prog('#become blink_wall'), 'L33').message).toMatch(/blinkwall/)
    expectRule(prog('#change red blue gem'), 'L33')
    expectRule(prog('#if any foo then end'), 'L33')
    expect(find(prog('#change foo gem'), 'L33').length).toBe(1)
    expectNo(prog('#put n blinkwall'), 'L33')
    expectNo(prog('#become empty'), 'L33')
  })
  it('L34: missing element means board edge', () => {
    for (const bad of ['#put n', '#put n red', '#change gem', '#become']) expectRule(prog(bad), 'L34')
    expect(find(prog('#change'), 'L34').length).toBe(1)
    expectNo(prog('#put n gem'), 'L34')
  })
  it('L35: unknown counter', () => {
    expectRule(prog('#give gemz 5'), 'L35')
    expectRule(prog('#take keys 1'), 'L35')
    expectRule(prog('#give'), 'L35')
    expectNo(prog('#give gems 5'), 'L35')
  })
  it('L36: missing, zero or signed amount', () => {
    for (const bad of ['#give gems', '#give gems 0', '#take gems -5', '#give gems x']) expectRule(prog(bad), 'L36')
    expect(find(prog('#take gems -5'), 'L36')[0]?.message).toMatch(/sign/)
    expectNo(prog('#give gems 1'), 'L36')
  })
  it('L37: numbers above 32767', () => {
    expectRule(prog('#give score 40000'), 'L37')
    expectRule(prog('#cycle 99999'), 'L37')
    expectNo(prog('#give score 32767'), 'L37')
  })
  it('L38: an else-command that looks like prose', () => {
    expectRule(prog('#take gems 5 notenough please', '#end', ':notenough'), 'L38')
    expectNo(prog('#take gems 5 notenough', '#end', ':notenough'), 'L38')
    // Without the label it is the L30 error, with a prose hint instead.
    expect(expectRule(prog('#take gems 5 You need more'), 'L30').message).toMatch(/looks like text/)
  })
  it('L39: TIME counts elapsed seconds', () => {
    expectRule(prog('#give time 10'), 'L39')
    expectRule(prog('#take time 10'), 'L39')
    expectNo(prog('#give gems 10'), 'L39')
  })
  it('L40-L42: #char and #cycle values', () => {
    for (const bad of ['#char', '#char 0', '#char 256']) expectRule(prog(bad), 'L40')
    for (const ok of ['#char 1', '#char 255']) expectNo(prog(ok), 'L40')
    for (const bad of ['#cycle', '#cycle 0']) expectRule(prog(bad), 'L41')
    expectNo(prog('#cycle 1'), 'L41')
    expectRule(prog('#cycle 421'), 'L42')
    expectNo(prog('#cycle 420'), 'L42')
  })
  it('L43-L46: flag names', () => {
    for (const bad of ['#set', '#clear 5x', '#if 1 end', '#if not']) expectRule(prog(bad), 'L43')
    expectNo(prog('#set door'), 'L43')
    expectRule(prog('#set abcdefghijklmnopqrstuvwxyz'), 'L44')
    expectNo(prog('#set abcdefghijklmnopqrst'), 'L44')
    expectRule(prog('#set contact'), 'L45')
    expectRule(prog('#clear any'), 'L45')
    expectNo(prog('#set aligned'), 'L45')
    expect(expectRule(prog('#if aligned end'), 'L46').message).toMatch(/alligned/)
    expectRule(prog('#if contacts end'), 'L46')
    expectRule(prog('#if not energised end'), 'L46')
    // The built-in label is :energize, but the condition is ENERGIZED (OopCheckCondition).
    expect(expectRule(prog('@obj', '#if energize #die'), 'L46').message).toBe(
      'energize is not a condition, so this tests a flag named ENERGIZE. Did you mean energized?',
    )
    expectRule(prog('#if energise end'), 'L46')
    expectNo(prog('#if energized end'), 'L46')
    expectNo(prog('#set energize', '#if energize end'), 'L46')
    expectNo(prog('#if alligned end'), 'L46')
    expectNo(prog('#set aligned', '#if aligned end'), 'L46')
  })
  it('L47-L48: flags across the world (W)', () => {
    const tested = prog('@me', '#if door end', '#clear key')
    const ctx = onBoard([{ code: tested }])
    expect(find(tested, 'L47', ctx).length).toBe(2)
    expectNo(tested, 'L47') // no world: rule skipped
    expectNo(tested, 'L47', onBoard([{ code: tested }], { extraBoards: [[{ code: prog('#set door', '#set key') }]] }))
    expectNo(tested, 'L47', onBoard([{ code: tested }], { flags: ['DOOR', 'KEY'] }))
    const eleven = prog(...Array.from({ length: 11 }, (_, i) => `#set f${i}`))
    expectRule(eleven, 'L48', onBoard([{ code: eleven }]))
    const ten = prog(...Array.from({ length: 10 }, (_, i) => `#set f${i}`))
    expectNo(ten, 'L48', onBoard([{ code: ten }]))
  })
  it('L49: a bare direction after #try', () => {
    expectRule(prog('#try n s', '#end', ':s'), 'L49')
    expect(expectRule(prog('#try n s'), 'L30').message).toMatch(/\/s or go s/)
    expectNo(prog('#try n /s'), 'L49')
    expectNo(prog('#try n go s'), 'L49')
  })
  it('L50: #go that never moves', () => {
    expectRule(prog('#go i'), 'L50')
    expectRule(prog('#go opp i'), 'L50')
    expectRule(prog('#if x go i'), 'L50')
    expect(find(prog('#go flow'), 'L50')[0]?.severity).toBe('style')
    expectNo(prog('#go n'), 'L50')
  })
  it('L51: constant outcomes', () => {
    for (const bad of ['#try i', '#shoot i', '#throwstar idle', '#if blocked i end', '#if any player end']) expectRule(prog(bad), 'L51')
    for (const ok of ['#try n', '#if any gem end', '#if blocked n end']) expectNo(prog(ok), 'L51')
  })
  it('L52: colour + fixed-colour element can never match', () => {
    expectRule(prog('#if any red lion end'), 'L52')
    expectRule(prog('#change white scroll gem'), 'L52')
    expectNo(prog('#if any red gem end'), 'L52')
    expectNo(prog('#change red door blue door'), 'L52')
    expectNo(prog('#put n red lion'), 'L52')
  })
  it('L53: colour ignored when placing a fixed-colour element', () => {
    expectRule(prog('#put n red lion'), 'L53')
    expectRule(prog('#become blue bear'), 'L53')
    expectRule(prog('#change gem red scroll'), 'L53')
    expectNo(prog('#put n red gem'), 'L53')
  })
  it('L54: surprising all-zero stats', () => {
    for (const bad of ['#put n player', '#put n monitor', '#change gem passage', '#become scroll', '#put n star', '#put n duplicator', '#put n bullet']) {
      expectRule(prog(bad), 'L54')
    }
    for (const ok of ['#put n lion', '#put n bomb', '#put n gem', '#become object']) expectNo(prog(ok), 'L54')
  })
  it('L54: #change to the element it matches only recolours (OopPlaceTile, OOP.PAS:426-431)', () => {
    for (const ok of ['#change passage cyan passage', '#change blue passage passage', '#change object red object', '#change red star blue star', '#change scroll scroll']) {
      expectNo(prog(ok), 'L54')
    }
    for (const bad of ['#change gem red passage', '#change red passage object', '#change scroll player']) expectRule(prog(bad), 'L54')
    for (const bad of ['#put n red passage', '#become red passage']) expectRule(prog(bad), 'L54')
  })
  it('L55: #become object', () => {
    expectRule(prog('#become object'), 'L55')
    expectRule(prog('#become red object'), 'L55')
    expectNo(prog('#become gem'), 'L55')
  })
  it('L56: #change can remove this object or a lower-index stat', () => {
    expectRule(prog('#change object gem'), 'L56')
    expectNo(prog('#change gem red gem'), 'L56')
    const code = prog('@me', '#change lion gem')
    const lowerLion = onBoard([{ element: E.LION }, { code }])
    expect(find(code, 'L56', { ...lowerLion, statIndex: 2 }).length).toBe(1)
    const higherLion = onBoard([{ code }, { element: E.LION }])
    expectNo(code, 'L56', higherLion)
  })
})

describe('messages, zap, restore, bind (L57-L68)', () => {
  it('L57: #zap/#restore restart', () => {
    expectRule(prog('#zap restart'), 'L57')
    expectRule(prog('#restore all:restart'), 'L57')
    expectNo(prog('#zap touch'), 'L57')
  })
  describe('L58: the named #zap/#restore engine bug, only where it shows (B; OOP.PAS:217-301, 702-724)', () => {
    const blue = prog('@blue', '#end', ':hit', "'hit")
    it('(a) several objects share the name: only the first one with the label is affected', () => {
      for (const cmd of ['#zap blue:hit', '#restore blue:hit']) {
        const code = prog('@me', cmd, '#end')
        const d = expectRule(code, 'L58', onBoard([{ code }, { code: blue }, { code: blue }]))
        expect(d.message).toMatch(/first object named BLUE that has the label/)
        expect(d.message).toMatch(/2 objects have this name: stats 2, 3/)
      }
    })
    it('(b) a same-named object comes first and this object has a label named after the target', () => {
      const zap = prog('@me', '#zap bob:hit', '#end', ':bob', '#end')
      const d = expectRule(zap, 'L58', { ...onBoard([{ code: prog('@bob', '#end', ':hit') }, { code: zap }]), statIndex: 2 })
      expect(d.message).toMatch(/stat 1, which comes before this object, it then also zaps this object's own :bob label/)
      const restore = prog('@me', '#restore bob:hit', '#end', "'bob", '#end')
      expect(find(restore, 'L58', { ...onBoard([{ code: prog('@bob', '#end', "'hit") }, { code: restore }]), statIndex: 2 })[0]?.message).toMatch(
        /also restores this object's own 'bob label/,
      )
    })
    it('(c) #restore also restores an exact \'name line in the object found (OOP.PAS:723)', () => {
      const code = prog('@me', '#restore door:hit', '#end')
      const d = expectRule(code, 'L58', onBoard([{ code }, { code: prog('@door', '#end', "'hit", "'door", '#end') }]))
      expect(d.message).toMatch(/exact 'door line/)
    })
    it('not when the quirk cannot change anything', () => {
      // One object with the name, after this one: the second OopFindLabel never searches this object (iStat < statId fails).
      const zap = prog('@me', '#zap bob:hit', '#end', ':bob', '#end')
      expectNo(zap, 'L58', onBoard([{ code: zap }, { code: prog('@bob', '#end', ':hit') }]))
      // One earlier object with the name, but this object has no :bob label for the stray search to hit.
      const plain = prog('@me', '#zap bob:hit', '#restore bob:hit', '#end')
      expectNo(plain, 'L58', { ...onBoard([{ code: prog('@bob', '#end', ':hit') }, { code: plain }]), statIndex: 2 })
      // #zap only hits an active ':bob', #restore only a zapped "'bob".
      const wrongForm = prog('@me', '#zap bob:hit', '#restore bob:hit', '#end', "'bob", '#end')
      const ctx = { ...onBoard([{ code: prog('@bob', '#end', ':hit') }, { code: wrongForm }]), statIndex: 2 }
      expect(find(wrongForm, 'L58', ctx).map((d) => d.line)).toEqual([2])
      // An exact 'door line is not surprising when that is the label being restored.
      const same = prog('@me', '#restore door:door', '#end')
      expectNo(same, 'L58', onBoard([{ code: same }, { code: prog('@door', '#end', "'door", '#end') }]))
    })
    it('(a) counts objects with their own code that hold the label, not stats named alike', () => {
      for (const cmd of ['#zap blue:hit', '#restore blue:hit']) {
        const code = prog('@me', cmd, '#end')
        // Stat 3 is bound to stat 2: zapping the first zaps their shared code, so both are affected as written.
        expectNo(code, 'L58', onBoard([{ code }, { code: blue }, { bindIndex: 2 }]))
        // Only stat 2 holds :hit in any form; OopFindLabel skips stat 3 (goto FindNextStat, OOP.PAS:284-295).
        expectNo(code, 'L58', onBoard([{ code }, { code: blue }, { code: prog('@blue', '#end', ':other') }]))
        // Either form counts, since #zap and #restore toggle it at run time.
        expectRule(code, 'L58', onBoard([{ code }, { code: prog('@blue', '#end', "'hit") }, { code: prog('@blue', '#end', ':hit') }]))
      }
    })
    it('(b) needs a holder before this object: an earlier same-named object without the label does not count', () => {
      const zap = prog('@me', '#zap bob:hit', '#end', ':bob', '#end')
      const ctx = { ...onBoard([{ code: prog('@bob', '#end', ':other') }, { code: zap }, { code: prog('@bob', '#end', ':hit') }]), statIndex: 2 }
      expectNo(zap, 'L58', ctx)
    })
    it('counts a stat that opens with #bind as the object it binds to (its name, labels and code; OOP.PAS:791-799, 243-251)', () => {
      const zap = prog('@me', '#end', ':touch', '#zap knob:hit', '#end', ':knob', '#end')
      const holder = prog('@knob', '#end', ':hit')
      // (b): the lower-index stub is the first KNOB that holds :hit, so the zap then also hits this object's :knob.
      expectRule(zap, 'L58', { ...onBoard([{ code: prog('#bind knob') }, { code: zap }, { code: holder }]), statIndex: 2 })
      // The holder alone, after this object: the outcome is as written.
      expectNo(zap, 'L58', onBoard([{ code: zap }, { code: holder }]))
      // (a): a stub shares the holder's code, so it adds no second owner.
      const plain = prog('@me', '#zap knob:hit', '#end')
      expectNo(plain, 'L58', onBoard([{ code: plain }, { code: holder }, { code: prog('#bind knob') }]))
    })
    it('never together with L64, never without board context, never for special targets', () => {
      const code = prog('@me', '#zap hatch:touch', '#end', ':hatch')
      const ctx = onBoard([{ code }, { code: prog('@hatchlid', '#end', ':touch') }])
      expectRule(code, 'L64', ctx)
      expectNo(code, 'L58', ctx)
      expectNo(prog('#zap bob:hit'), 'L58')
      expectNo(prog('#restore bob:hit'), 'L58')
      expectNo(prog('#zap all:hit'), 'L58')
      expectNo(prog('#zap hit'), 'L58')
    })
  })
  it('L59: targeted #restore restores one copy per object', () => {
    expectRule(prog('#restore all:hit'), 'L59')
    expectRule(prog('#restore self:hit'), 'L59')
    expectNo(prog('#restore hit'), 'L59')
  })
  it('L60: copies #restore skips', () => {
    const d = expectRule(prog('#restore x', '#end', "'x", '#end', "'x", 'text'), 'L60')
    expect(d.line).toBe(4)
    expectNo(prog('#restore x', '#end', "'x", '#end', "'x", '#end'), 'L60')
  })
  it('L61: #bind to itself', () => {
    for (const bad of ['#bind self', '#bind all', '#bind others']) expectRule(prog(bad), 'L61')
    const code = prog('@bob', '#bind bob')
    expectRule(code, 'L61', onBoard([{ code }, { code: prog('@bob', '#end') }]))
    const other = prog('@me', '#bind bob')
    expectNo(other, 'L61', onBoard([{ code: other }, { code: prog('@bob', '#end') }]))
  })
  it('L62: #bind to a name nobody has (B)', () => {
    const code = prog('@me', '#bind nobody')
    expectRule(code, 'L62', onBoard([{ code }]))
    expectNo(code, 'L62')
    const ok = prog('@me', '#bind bob')
    expectNo(ok, 'L62', onBoard([{ code: ok }, { code: prog('@bob', '#end') }]))
  })
  it('L63: #bind on shared code (B)', () => {
    const code = prog('@me', '#bind bob')
    const shared = onBoard([{ code }, { bindIndex: 1 }, { code: prog('@bob', '#end') }])
    expectRule(code, 'L63', shared)
    expectNo(code, 'L63', onBoard([{ code }, { code: prog('@bob', '#end') }]))
  })
  it('L64: target name nobody has (B)', () => {
    for (const bad of ['#send nobody:hi', '#nobody:hi', '!NOBODY:hi;x', '#zap nobody:hi']) {
      const code = prog('@me', bad, 'more')
      expectRule(code, 'L64', onBoard([{ code }]))
    }
    const ok = prog('@me', '#send bob:hi', '#all:hi')
    expectNo(ok, 'L64', onBoard([{ code: ok }, { code: prog('@bob', '#end', ':hi') }]))
  })
  it('L65: send to a missing label', () => {
    expectRule(prog('#send nothere'), 'L65')
    expectRule(prog('#send self:nothere'), 'L65')
    expectRule(prog('#send'), 'L65')
    expectNo(prog('#send restart'), 'L65')
    expectNo(prog('#send hit', '#end', ':hit'), 'L65')
    const code = prog('@me', '#send all:nothere', '#all:restart')
    expect(find(code, 'L65', onBoard([{ code }, { code: prog('@bob', '#end') }])).length).toBe(1)
  })
  describe('L65 (B): a label the recipient holds zapped counts when a program on the board restores it (OOP.PAS:712-724)', () => {
    const coffer = prog('@coffer', '#end', ':rest', "'spin", '#end')
    it('restored by the sender (by name), by a third object (ALL or OTHERS), or by the holder itself', () => {
      const toggler = prog('@keeper', '#end', ':a', '#send coffer:spin', '#end', ':b', '#restore coffer:spin', '#end')
      expectNo(toggler, 'L65', onBoard([{ code: toggler }, { code: coffer }]))
      const sender = prog('@keeper', '#send coffer:spin', '#end')
      for (const restorer of ['#restore all:spin', '#restore others:spin', '#restore coffer:spin']) {
        expectNo(sender, 'L65', onBoard([{ code: sender }, { code: coffer }, { code: prog('@ctl', '#end', ':go', restorer) }]))
      }
      for (const own of ['#restore spin', '#restore self:spin', '#restore all:spin', '#restore coffer:spin']) {
        expectNo(sender, 'L65', onBoard([{ code: sender }, { code: prog('@coffer', '#end', ':rest', own, "'spin", '#end') }]))
      }
    })
    it('still fires when nothing restores it for that holder', () => {
      const sender = prog('@keeper', '#send coffer:spin', '#end')
      const d = expectRule(sender, 'L65', onBoard([{ code: sender }, { code: coffer }]))
      expect(d.message).toMatch(/No object reached by 'coffer:' has a label :spin/)
      // OTHERS from the holder skips the holder; a restore of another label or another name does not help.
      expectRule(sender, 'L65', onBoard([{ code: sender }, { code: prog('@coffer', '#end', ':rest', '#restore others:spin', "'spin", '#end') }]))
      for (const restorer of ['#restore coffer:rest', '#restore keeper:spin', '#restore ctl:spin']) {
        expectRule(sender, 'L65', onBoard([{ code: sender }, { code: coffer }, { code: prog('@ctl', '#end', ':go', restorer) }]))
      }
    })
  })
  describe('L65 (B): a stat whose program opens with #bind holds the bound code\'s labels (OOP.PAS:791-799)', () => {
    const relay = prog('@relay', '#send others:pulse', '#end', ':pulse', '#end')
    // ALL and a send to the bound code's name always visit the bind target itself, so OTHERS sent by the
    // bind target is where this matters.
    it('OTHERS from the bound code reaches the stats that bind to it', () => {
      for (const binder of [prog('#bind relay'), prog("'shares the code", '', 'Hello', '#bind relay'), prog('@stub', '#bind relay')]) {
        expectNo(relay, 'L65', onBoard([{ code: relay }, { code: binder }]))
      }
      const link = prog('@relay', 'Go?', '!OTHERS:pulse;Go', '#end', ':pulse', '#end')
      expectNo(link, 'L84', onBoard([{ code: link }, { code: prog('#bind relay') }]))
      expectRule(link, 'L84', onBoard([{ code: link }, { code: prog('#end', '#bind relay') }]))
    })
    it('still fires when the bind does not run first, or when the target name is the binder\'s old name', () => {
      for (const binder of [prog('@stub', ':touch', '#bind relay'), prog('@stub', '#end', '#bind relay'), prog('@stub', '#if x bind relay'), prog('@stub', '#bind nobody')]) {
        expectRule(relay, 'L65', onBoard([{ code: relay }, { code: binder }]))
      }
      expectRule(relay, 'L65', onBoard([{ code: relay }, { code: prog('#bind relay'), cycle: 0 }]))
      // A negative Cycle still ticks, like its absolute value (GAME.PAS:1572).
      expectNo(relay, 'L65', onBoard([{ code: relay }, { code: prog('#bind relay'), cycle: -2 }]))
      // After the bind the stat answers to RELAY, so STUB: reaches only its own (label-less) code.
      const named = prog('@me', '#send stub:pulse', '#end')
      expectRule(named, 'L65', onBoard([{ code: named }, { code: prog('@relay', '#end', ':pulse') }, { code: prog('@stub', '#bind relay') }]))
    })
  })
  it('L66: send word over 20 characters', () => {
    expectRule(prog('#send abcdefghijklmnopqrstuvwxyz'), 'L66')
    // 03 §10.8: LONGOBJECTNAME:LONGL keeps its target but loses the label.
    expect(expectRule(prog('#send longobjectname:longlabel'), 'L66').message).toMatch(/longobjectname:longl/)
    expect(expectRule(prog('#send averyveryverylongname:x'), 'L66').message).toMatch(/":" is cut off/)
    expectRule(prog('#zap abcdefghijklmnopqrstuv'), 'L66')
    expectNo(prog('#send abcdefghijklmnopqrst1', '#end', ':abcdefghijklmnopqrst1'), 'L66')
    expectNo(prog('#send bob:hit'), 'L66')
  })
  it('L67: unaddressable names', () => {
    for (const bad of ['@all', '@foo:bar', '@ 7up', '@']) expectRule(prog(bad, '#end'), 'L67')
    expectNo(prog('@bob', '#end'), 'L67')
  })
  it('L68: shared names (B)', () => {
    const code = prog('@bob', '#end')
    expectRule(code, 'L68', onBoard([{ code }, { code }]))
    expectNo(code, 'L68', onBoard([{ code }]))
  })
})

describe('flow (L69, L70, L88-L92)', () => {
  it('L69: #lock without #unlock before stopping', () => {
    expectRule(prog('#end', ':touch', '#lock', '#end'), 'L69')
    expectRule(prog('#lock'), 'L69')
    for (const ok of [prog('#lock', '#unlock', '#end'), prog('#lock', '#send x', ':x'), prog('#lock', '#die'), prog('#lock', '#if x end', '#unlock')]) {
      expectNo(ok, 'L69')
    }
  })
  it('L69: #endgame on the path ends the game like #die (OOP.PAS:695-696); a guarded one does not', () => {
    expectNo(prog('#end', ':touch', '#lock', 'You win!', '#endgame', '#end'), 'L69')
    expectNo(prog('#end', ':touch', '#lock', '#endgame'), 'L69')
    expectRule(prog('#end', ':touch', '#lock', '#if x endgame', '#end'), 'L69')
  })
  it('L69 (B): STYLE when no other object on the board sends to it (the one-shot idiom), WARNING when one does', () => {
    const door = prog('@door', '#end', ':touch', '#lock', 'Opened.', '#end')
    for (const quiet of [[{ code: door }], [{ code: door }, { code: prog('@ctl', '#send ctl:x', '#self:x', '#send bob:x', '#end', ':x') }]]) {
      const d = find(door, 'L69', onBoard(quiet))
      expect(d.map((x) => x.severity)).toEqual(['style'])
      expect(d[0]?.message).toMatch(/one-shot/)
    }
    for (const sender of ['#send door:touch', '#door:touch', '#send all:x', '#others:x', '!DOOR:touch;Knock']) {
      const ctx = onBoard([{ code: door }, { code: prog('@ctl', 'Hi', sender, '#end') }])
      expect(find(door, 'L69', ctx).map((x) => x.severity), sender).toEqual(['warning'])
    }
    // Without board context nothing is known about other objects: the warning stays.
    expectRule(door, 'L69')
  })
  it('L69 (B): a stat that opens with #bind sends what the bound code sends (OOP.PAS:791-799)', () => {
    const guard = prog('@sentry', '#end', ':touch', '#lock', '#send others:alarm', '#end', ':alarm', 'Alarm!', '#end')
    expect(find(guard, 'L69', onBoard([{ code: guard }, { code: prog('#bind sentry') }])).map((x) => x.severity)).toEqual(['warning'])
    expect(find(guard, 'L69', onBoard([{ code: guard }])).map((x) => x.severity)).toEqual(['style'])
    // The stub's own lines after the #bind never run: a send there reaches nobody.
    const door = prog('@door', '#end', ':touch', '#lock', 'Opened.', '#end')
    const ctx = onBoard([{ code: door }, { code: prog('@q', '#end') }, { code: prog('#bind q', '#send door:touch') }])
    expect(find(door, 'L69', ctx).map((x) => x.severity)).toEqual(['style'])
    // Its lines after a label still count: a send can reach that label before the stub's first tick (OOP.PAS:507-513).
    const raced = onBoard([{ code: door }, { code: prog('@q', '#end') }, { code: prog('#bind q', ':go', '#send door:touch') }])
    expect(find(door, 'L69', raced).map((x) => x.severity)).toEqual(['warning'])
    const later = onBoard([{ code: door }, { code: prog('@q', '#end') }, { code: prog('#bind q', ':go', '#if blocked n bind q', '#send door:touch') }])
    expect(find(door, 'L69', later).map((x) => x.severity)).toEqual(['warning'])
  })
  it('L69 (B): WARNING when the lock also silences another engine message it handles (ENERGIZE, BOMBED, THUD while walking)', () => {
    // ENERGIZE is sent with statId 0 (ELEMENTS.PAS:723), BOMBED and THUD with a negative one (ELEMENTS.PAS:1282, 944):
    // the P2 test in OopSend (OOP.PAS:508) blocks all three for a locked object.
    for (const handler of [[':energize', '#become empty'], [':bombed', '#die'], [':thud', '#walk cw seek']]) {
      const code = prog('@door', '#walk n', '#end', ':touch', '#lock', 'Boo!', '#end', ...handler)
      const d = find(code, 'L69', onBoard([{ code }]))
      expect(d.map((x) => x.severity), handler[0]).toEqual(['warning'])
      expect(d[0]?.message).toContain(`Its ${handler[0]} handler can never run again`)
    }
    const both = prog('@door', '#end', ':touch', '#lock', '#end', ':energize', ':bombed', '#die')
    expect(find(both, 'L69', onBoard([{ code: both }]))[0]?.message).toMatch(/Its :energize and :bombed handlers/)
    // THUD only reaches an object that walks; #walk i never does.
    for (const walk of ['#end', '#walk i']) {
      const code = prog('@door', walk, '#end', ':touch', '#lock', 'Boo!', '#end', ':thud', '#die')
      expect(find(code, 'L69', onBoard([{ code }])).map((x) => x.severity), walk).toEqual(['style'])
    }
  })
  it('L69: #endgame is no way out when a #give health later in the same turn revives the player (ELEMENTS.PAS:1340)', () => {
    expectRule(prog('#end', ':touch', '#lock', '#endgame', '#give health 5', '#end'), 'L69')
    expectRule(prog('#end', ':touch', '#lock', '#endgame', '#if x give health 5', '#end'), 'L69')
    // In a later turn it is too late: the player's tick has already ended the game.
    expectNo(prog('#end', ':touch', '#lock', '#endgame', '/i', '#give health 5', '#end'), 'L69')
    expectNo(prog('#end', ':touch', '#lock', '#endgame', '#end', ':x', '#give health 5'), 'L69')
  })
  it('L70: commands after #endgame', () => {
    expectRule(prog('#endgame', '#give score 10'), 'L70')
    expectNo(prog('#endgame', '#end'), 'L70')
    expectNo(prog('#endgame', 'Game over!', '#end'), 'L70')
  })
  it('L88: a single ! or $ line is shown raw in the message bar', () => {
    expectRule(prog('#end', ':touch', '!yes;Yes', '#end', ':yes'), 'L88')
    expectRule(prog('#end', ':touch', '$Hello', '#end'), 'L88')
    expectNo(prog('#end', ':touch', '!yes;Yes', '!no;No', '#end', ':yes', ':no'), 'L88')
    expectNo(prog('#end', ':touch', '!yes;Yes', '', '#end', ':yes'), 'L88')
    expectNo(prog('#end', ':touch', 'Hello', '#end'), 'L88')
    expectNo(prog('#end', ':touch', '#if x !yes;Yes', '#end', ':yes'), 'L88')
  })
  it('L89: one text line plus a blank line', () => {
    expectRule(prog('#end', ':touch', 'Hello', '', '#end'), 'L89')
    expectNo(prog('#end', ':touch', 'Hello', 'World', '#end'), 'L89')
    expectNo(prog('#end', ':touch', '!yes;Yes', '', '#end', ':yes'), 'L89')
    expectNo(prog('#end', ':touch', '', 'Hello', '#end'), 'L89')
  })
  it('L90: words after a command are ignored', () => {
    for (const bad of ['#end now', '#set x y', '#go n hello', '#lock it']) expectRule(prog(bad), 'L90')
    for (const ok of ["#end 'comment", '#give gems 5 foo', '#if x foo', '#play abc def']) expectNo(prog(ok), 'L90')
  })
  it('L91: unreachable lines', () => {
    expect(expectRule(prog('#end', 'Hello', 'World', ':touch', '#end'), 'L91').message).toMatch(/2 lines/)
    expectRule(prog('#restart', '#go n'), 'L91')
    expectRule(prog('#send x', '#go n', ':x'), 'L91')
    expectRule(prog('#go i', '#go n'), 'L91')
    expectNo(prog('#end', ':touch', 'Hello'), 'L91')
    expectNo(prog('#restore touch', '#end', "'touch", '#go n'), 'L91')
    expectNo(prog('#if x end', 'Hello'), 'L91')
    expectNo(prog('#end', '', "'comment"), 'L91')
  })
  describe('L91: a self-send to a label that can be zapped falls through (counted loop; OOP.PAS:702-710, 729-732)', () => {
    it('not after a send whose label this program zaps (bare, self:, all: or its own name)', () => {
      for (const zap of ['#zap loop', '#zap self:loop', '#zap all:loop', '#zap c:loop']) {
        expectNo(prog('@c', '#end', ':touch', ':loop', ':loop', ':loop', zap, '#send loop', 'All done.', '#end'), 'L91')
        expectNo(prog('@c', '#end', ':touch', ':loop', zap, 'Again!', '#self:loop', 'Done.'), 'L91')
      }
    })
    it('still after a bare #loop: with every copy zapped it is a "Bad command" that stops the object (OOP.PAS:40-47, 800-807)', () => {
      for (const zap of ['#zap loop', '#zap self:loop', '#zap all:loop', '#zap c:loop']) {
        expect(find(prog('@c', '#end', ':touch', ':loop', zap, 'Again!', '#loop', 'Done.'), 'L91').map((d) => d.line), zap).toEqual([7])
      }
    })
    it('not after a send whose label another object zaps with a target that reaches this one', () => {
      const code = prog('@c', '#end', ':go', ':loop', '#send loop', 'Done.')
      for (const zap of ['#zap c:loop', '#zap all:loop', '#zap others:loop']) {
        expectNo(code, 'L91', onBoard([{ code }, { code: prog('@z', '#end', ':tick', zap) }]))
      }
      expectRule(code, 'L91', onBoard([{ code }, { code: prog('@z', '#end', ':tick', '#zap self:loop', '#zap y:loop', '#zap other') }]))
    })
    it('still when the other object\'s zap sits where its own program never runs', () => {
      const code = prog('@c', '#end', ':go', ':loop', '#send loop', 'Done.')
      for (const other of [prog('@z', '#end', '#zap c:loop'), prog('@z', ':tick', '#die', 'Bye.', '#zap all:loop'), prog('@z', '#end', ':t', '#restart', '#zap others:loop')]) {
        expectRule(code, 'L91', onBoard([{ code }, { code: other }]))
      }
      // Any "'" line there may be restored into a label, so it is an entry point.
      expectNo(code, 'L91', onBoard([{ code }, { code: prog('@z', '#end', "'tick", '#zap c:loop') }]))
      // Its own self-sends are not followed (whether they land depends on the whole board): the zap counts.
      expectNo(code, 'L91', onBoard([{ code }, { code: prog('@z', '#end', ':t', '#send t', '#zap c:loop') }]))
    })
    it('not when this code\'s own #zap others: reaches a stat that shares the code (GAME.PAS:261-263, OOP.PAS:228-236, 795-797)', () => {
      const code = prog('@nm', '#end', ':stop', '#zap others:lp', '#end', ':lp', '/n', '#send lp', 'Freed.')
      expectRule(code, 'L91', onBoard([{ code }]))
      expectRule(code, 'L91', onBoard([{ code }, { code: prog('@other', '#end') }]))
      // A copy bound in the file: either stat's #zap others:lp writes into the one shared buffer.
      expectNo(code, 'L91', onBoard([{ code }, { bindIndex: 1 }]))
      expectNo(code, 'L91', { ...onBoard([{ code }, { bindIndex: 1 }]), statIndex: 2 })
      // A stat whose program opens with #bind nm runs this code from its first tick on.
      expectNo(code, 'L91', onBoard([{ code }, { code: prog('#bind nm') }]))
      expectRule(code, 'L91', onBoard([{ code }, { code: prog('#bind nm'), cycle: 0 }]))
      // #restore others: likewise turns a comment of the shared code into an entry point.
      const restored = prog('@nm', '#end', ':go', '#restore others:back', '#end', ':lp', '/n', '#send lp', "'back", 'Back.')
      expectRule(restored, 'L91', onBoard([{ code: restored }]))
      expectNo(restored, 'L91', onBoard([{ code: restored }, { bindIndex: 1 }]))
    })
    it('still after a send nothing zaps, after #end, #die, #become, and after a zap that cannot reach the label', () => {
      expectRule(prog('#end', ':loop', '#send loop', 'Done.'), 'L91')
      expectRule(prog('#end', ':loop', '#zap other', '#send loop', 'Done.'), 'L91')
      expectRule(prog('@c', '#end', ':loop', '#zap others:loop', '#send loop', 'Done.'), 'L91')
      expectRule(prog('#end', ':loop', ':loop', '#zap loop', '#send loop', '#end', 'Dead.'), 'L91')
      expectRule(prog('#end', ':loop', '#zap loop', '#die', 'Dead.'), 'L91')
      expectRule(prog('#end', ':loop', '#zap loop', '#become gem', 'Dead.'), 'L91')
      // The zap reaches :loop2 only; the send of LOOP still always lands on :loop.
      expectRule(prog('#end', ':loop', ':loop2', '#zap loop2', '#send loop', 'Dead.'), 'L91')
    })
    it('still when the only zap cannot run before the send: after it, in dead code, or undone at once by #restore', () => {
      // The exit check written after the jump: the send always lands, so the #zap and what follows never run.
      const after = prog('@c', '#end', ':touch', ':loop', '/n', '#send loop', '#zap loop', 'Done.')
      expect(find(after, 'L91').map((d) => [d.line, d.message])).toEqual([[6, 'These 2 lines can never run.']])
      expectRule(prog('#end', ':loop', '/n', '#send loop', '#zap all:loop', 'Done.'), 'L91')
      // A zap after #end (no entry point first) never runs.
      expect(find(prog('#end', ':x', '#end', '#zap loop', ':loop', '/n', '#send loop', 'Dead.'), 'L91').map((d) => d.line)).toEqual([3, 7])
      // A zap in the tail of another send that always lands never runs either (both tails are dead).
      expect(find(prog('#end', ':a', '/n', '#send a', '#zap b', ':b', '/n', '#send b', 'Dead.'), 'L91').map((d) => d.line)).toEqual([4, 8])
      // Two loops whose only zaps sit in each other's tails: the labels are the only ways in and each send always
      // lands, so neither #zap ever runs (the largest consistent set of dead ends; OOP.PAS:487-515, 729-732).
      const lamp = prog('@lamp', '#end', ':on', '#char 15', '/i', '#send on', '#zap off', ':off', '#char 7', '/i', '#send off', '#zap on')
      expect(find(lamp, 'L91').map((d) => d.line)).toEqual([6, 11])
      expect(find(prog('#end', ':a', '/n', '#send a', '#zap b', 'Dead.', ':b', '/s', '#send b', '#zap a'), 'L91').map((d) => [d.line, d.message])).toEqual([
        [4, 'These 2 lines can never run.'],
        [9, 'This line can never run.'],
      ])
      // Three in a ring, and a loop whose only zap sits behind a dead end that is itself such a loop.
      expect(find(prog('#end', ':a', '/n', '#send a', '#zap b', ':b', '/n', '#send b', '#zap c', ':c', '/n', '#send c', '#zap a'), 'L91').map((d) => d.line)).toEqual([4, 8, 12])
      expect(find(prog('#end', ':a', '/n', '#send a', '#zap a', '#zap b', ':b', '/n', '#send b', 'Dead.'), 'L91').map((d) => d.line)).toEqual([4, 9])
      // #zap then #restore of the same word in this object, nothing in between: the count never drops (OOP.PAS:702-724).
      for (const restore of ['#restore lp', '#restore self:lp', '#restore all:lp']) {
        expectRule(prog('#end', ':lp', '#zap lp', restore, '/n', '#send lp', 'Dead.'), 'L91')
        expectRule(prog('#end', ':lp', '#zap lp', 'Zapped!', '', restore, '#send lp', 'Dead.'), 'L91')
      }
    })
    it('not when the zap can run first: under another entry point, or not undone at once', () => {
      expectNo(prog('#end', ':loop', '/n', '#send loop', 'Escaped.', ':stop', '#zap loop', '#end'), 'L91')
      expectNo(prog('#end', ':lp', ':lp', '#zap lp', '#if x restore lp', '#send lp', 'Done.'), 'L91')
      expectNo(prog('#end', ':lp', ':lp', '#zap lp', '/n', '#restore lp', '#send lp', 'Done.'), 'L91')
      expectNo(prog('@c', '#end', ':lp', ':lp', '#zap lp', '#restore c:lp', '#send lp', 'Done.'), 'L91')
    })
    it('a #zap/#restore pair counts when the #restore may turn back another line (the first zapped line the word matches, OOP.PAS:712-724)', () => {
      // An earlier zapped line the word matches is restored instead, so :lp2 stays zapped and the send falls through.
      expectNo(prog('@nm', "'lp", ':lp2', '/n', '#zap lp', '#restore lp', '#send lp2', 'Reached'), 'L91')
      // The restore turns back 'qa2; #zap qa2 then removes the last copy of :qa.
      expectNo(prog('@nm', "'qa2", ':qa', 'Tick', '#zap qa', '#restore qa', '#zap qa2', '/n', '#send qa', 'Reached'), 'L91')
      // Nothing else matches the word: the pair changes nothing and the send always lands.
      expectRule(prog('@nm', ':lp2', '/n', '#zap lp', '#restore lp', '#send lp2', 'Reached'), 'L91')
    })
    it('(B) a #zap all:/others: pair counts on shared code: the ZAP loop zaps a line for each stat that runs it (OOP.PAS:702-710)', () => {
      const code = prog('@n', '#end', ':touch', '#zap all:lp', '#restore lp', '#end', ':lp', '#end', ':go', ':lp2', '/n', '#send lp2', 'Freed.')
      // A bound copy, or a stub that opens with #bind n: :lp and :lp2 are both zapped, one #restore lp brings back only :lp.
      expectNo(code, 'L91', onBoard([{ code }, { bindIndex: 1 }]))
      expectNo(code, 'L91', onBoard([{ code }, { code: prog('#bind n') }]))
      // Not shared: the zap reaches one line, the restore turns it back, and #send lp2 always lands.
      expectRule(code, 'L91', onBoard([{ code }]))
      const others = prog('@n', '#end', ':touch', '#zap others:lp', '#restore lp', '#end', ':lp', '#end', ':go', ':lp2', '/n', '#send lp2', 'Freed.')
      expectNo(others, 'L91', onBoard([{ code: others }, { bindIndex: 1 }, { bindIndex: 1 }]))
    })
    it("(B) not counting another program's #zap after its own opening #bind, which never runs (OOP.PAS:791-799)", () => {
      const loop = prog('@nm', '#end', ':lp', '/n', '#send lp', 'Dead.')
      expectRule(loop, 'L91', onBoard([{ code: loop }, { code: prog('@q', '#end') }, { code: prog('#bind q', '#zap nm:lp') }]))
      // After a label it counts: a send can reach that label before the stub's first tick, and the #bind never runs.
      expectNo(loop, 'L91', onBoard([{ code: loop }, { code: prog('@q', '#end') }, { code: prog('#bind q', ':go', '#zap nm:lp') }]))
      // Only the opening #bind ends the flow: a later conditional one, or one to a missing name, falls through.
      for (const later of ['#if blocked n bind q', '#bind nobodyzz']) {
        expectNo(loop, 'L91', onBoard([{ code: loop }, { code: prog('@q', '#end') }, { code: prog('#bind q', ':go', later, '#zap nm:lp') }]))
      }
      expectNo(loop, 'L91', onBoard([{ code: loop }, { code: prog('@q', '#end') }, { code: prog('@z', '#end', ':go', '#zap nm:lp') }]))
    })
  })
  it('L92: more than 1024 text lines in one turn', () => {
    expectRule(prog('#end', ':touch', ...Array.from({ length: 1025 }, () => 'x')), 'L92')
    expectNo(prog('#end', ':touch', ...Array.from({ length: 1024 }, () => 'x')), 'L92')
  })
})

describe('text windows (L80-L87)', () => {
  it('L80: text lines over 42 (and 50) characters', () => {
    expectRule(prog('#end', ':t', 'a'.repeat(43), 'b'), 'L80')
    expect(find(prog('#end', ':t', 'a'.repeat(51), 'b'), 'L80')[0]?.message).toMatch(/cut off/)
    expectNo(prog('#end', ':t', 'a'.repeat(42), 'b'), 'L80')
  })
  describe('L80: the only line of a turn goes to the message bar (OOP.PAS:850-851, 03 §13.6)', () => {
    const MID = 'Grey moths gather on the lamp glass at nightfall.' // 49: past a window's 42, within the bar's 50
    const OVER = 'Grey moths gather on the lamp glass at nightfall, humming low.' // 62
    const atBar = (code: string, ctx: OopLintOptions = {}): void => expectNo(code, 'L80', ctx)
    const inWindow = (code: string, ctx: OopLintOptions = {}): void => {
      const d = expectRule(code, 'L80', ctx)
      expect(d.from).toBe(code.indexOf(MID) + 42)
      expect(d.message).toMatch(/window frame/)
    }
    it('a line that is certainly alone in its turn is flagged only past 50 characters', () => {
      atBar(prog('#end', ':touch', MID, '#end'))
      atBar(prog(MID)) // a scroll's only line
      atBar(prog('#end', ':touch', '', MID, '#end')) // leading blank lines are dropped
      atBar(prog('#end', ':touch', MID, '/i', 'Hush.', '#end')) // the move ends the turn first
      atBar(prog('#end', ':touch', MID, '#send all:quill', '#end')) // no :quill here, so no jump
      atBar(prog('#end', ':touch', '#send quill', '#end', ':quill', MID, '#end')) // a jump with nothing pending
      const code = prog('#end', ':touch', OVER, '#end')
      const d = expectRule(code, 'L80')
      expect(d.from).toBe(code.indexOf(OVER) + 50)
      expect(d.message).toMatch(/message bar/)
    })
    it('a send that falls through once its labels are zapped reaches the line alone', () => {
      atBar(prog('#end', ':chime', ':chime', '#zap chime', '#send chime', MID, '#end'))
      // The landing re-reads the CR before :chime, a blank line after the pending text.
      inWindow(prog('#end', ':chime', 'Hush.', ':chime', '#zap chime', '#send chime', MID, '#end'))
      // A send that always lands never falls through: no turn shows the line, so the window rule stays.
      inWindow(prog('#end', ':touch', '#send quill', MID, '#end', ':quill', '#end'))
    })
    it('a line that may share a window keeps the 42-character rule', () => {
      inWindow(prog('#end', ':touch', MID, 'Hush.', '#end'))
      inWindow(prog('#end', ':touch', MID, '', '#end')) // a blank line after it opens a window (L89)
      inWindow(prog('#end', ':touch', MID, '#quill', ':quill', '#end')) // the self-jump adds a blank line
      inWindow(prog('#end', ':touch', MID, '#try n', 'Hush.', '#end')) // blocked, the turn goes on
      inWindow(prog('#end', ':touch', MID, '#if lit', '#end')) // the empty word re-reads the CR (Q41)
      inWindow(prog('#end', ':touch', MID, '#if lit "Hush."', '#end'))
      inWindow(prog('#end', ':touch', MID, '#bind gullwing', '#end')) // the turn may go on in other code
      expect(find(prog('#end', ':touch', OVER, 'Hush.'), 'L80')[0]?.message).toMatch(/after 50 is cut off/)
    })
    it('every turn that reaches the line must show it alone (mixed entries)', () => {
      // From :tidewrack the line follows another one; from :glim (a send from elsewhere) it is alone.
      inWindow(prog('#end', ':tidewrack', 'Hush.', ':glim', MID, '#end'))
      // A jump made with text pending carries that text into the label's turn.
      inWindow(prog('#end', ':tidewrack', 'Hush.', '#send glim', '#end', ':glim', MID, '#end'))
      inWindow(prog('#end', ':tidewrack', 'Hush.', '#if lit glim', '#end', ':glim', MID, '#end'))
      // #restart goes back to the top with the text still pending.
      inWindow(prog(MID, '#end', ':tidewrack', 'Hush.', '#restart'))
    })
    it('(B) an object that #binds to this code with text pending shares its window', () => {
      const code = prog('@lanternfish', MID, '#end')
      inWindow(code, onBoard([{ code }, { code: prog('@reedling', '#end', ':touch', 'Hush.', '#bind lanternfish') }]))
      atBar(code, onBoard([{ code }, { code: prog('@reedling', '#bind lanternfish') }]))
      atBar(code, onBoard([{ code }]))
    })
  })
  it('L81: hyperlink text over 37, centred text over 43', () => {
    expectRule(prog('#end', ':t', `!x;${'a'.repeat(38)}`, 'b', ':x'), 'L81')
    expectNo(prog('#end', ':t', `!x;${'a'.repeat(37)}`, 'b', ':x'), 'L81')
    expectRule(prog('#end', ':t', `$${'a'.repeat(44)}`, 'b'), 'L81')
    expectNo(prog('#end', ':t', `$${'a'.repeat(43)}`, 'b'), 'L81')
  })
  it('L82: hyperlink targets and RESTART must be upper case', () => {
    for (const bad of ['!all:hi;x', '!Bob:hi;x', '!restart;Again', '!BIG GUY:hi;x']) expectRule(prog('#end', ':t', bad, 'y'), 'L82')
    for (const ok of ['!ALL:hi;x', '!RESTART;x']) expectNo(prog('#end', ':t', ok, 'y'), 'L82')
    expectNo(prog('#end', ':t', '!restart;x', 'y', ':restart'), 'L82')
  })
  it('L83: link part over 20 characters', () => {
    expectRule(prog('#end', ':t', '!abcdefghijklmnopqrstuvw;x', 'y'), 'L83')
    expectNo(prog('#end', ':t', '!abcdefghijklmnopqrst1;x', 'y', ':abcdefghijklmnopqrst1'), 'L83')
    expectNo(prog('#end', ':t', '!abcdefghijklmnopqrst;x', 'y', ':abcdefghijklmnopqrst'), 'L83')
  })
  it('L84: hyperlink to a missing label', () => {
    expectRule(prog('#end', ':t', '!nope;x', 'y'), 'L84')
    for (const ok of ['!yes;x', '!;Cancel', '!-help;x', '!RESTART;x']) expectNo(prog('#end', ':t', ok, 'y', ':yes'), 'L84')
    const code = prog('@me', '#end', ':t', '!ALL:nope;x', 'y')
    expectRule(code, 'L84', onBoard([{ code }, { code: prog('@bob', '#end', ':hi') }]))
  })
  it('L84 (B): OTHERS from the only stat on the board besides the player reaches nobody (OopIterateStat, OOP.PAS:222, 228-236)', () => {
    const code = prog('@me', 'Pick:', '!OTHERS:go;Go', '#end', ':go')
    const d = expectRule(code, 'L84', onBoard([{ code }]))
    expect(d.message).toMatch(/only stat on the board besides the player/)
    expectNo(code, 'L84', onBoard([{ code }, { code: prog('@bob', '#end', ':go') }]))
    // L65 keeps its old scope: a #send others:x that reaches nobody is not reported.
    const send = prog('@me', '#send others:go', '#end', ':go')
    expectNo(send, 'L65', onBoard([{ code: send }]))
  })
  it('L85: hyperlink labels match literally', () => {
    expectRule(prog('#end', ':t', '! yes;x', 'y', ':yes'), 'L85')
    expectRule(prog('#end', ':t', '!yes please;x', 'y', ':yes'), 'L85')
    expectNo(prog('#end', ':t', '!go away;x', 'y', ':go away'), 'L85')
  })
  it('L86, L87: no ";" and help-file links', () => {
    expectRule(prog('#end', ':t', '!yes', 'y', ':yes'), 'L86')
    expectNo(prog('#end', ':t', '!yes;Yes', 'y', ':yes'), 'L86')
    expectRule(prog('#end', ':t', '!-help;Help', 'y'), 'L87')
    expectNo(prog('#end', ':t', '!help;Help', 'y', ':help'), 'L87')
  })
})

describe('scrolls (L95, L96)', () => {
  const scroll = (code: string): OopLintOptions => onBoard([{ code, element: E.SCROLL }])
  it('L95: scroll moving or replacing itself', () => {
    for (const bad of ['/n', '#go n', '#try n', '#die', '#become gem', '#become bear']) {
      const code = prog('Text', bad)
      expectRule(code, 'L95', scroll(code))
      expectNo(code, 'L95', onBoard([{ code }]))
    }
    expect(find(prog('#become bear'), 'L95', scroll(prog('#become bear')))[0]?.message).toMatch(/immediately removed/)
  })
  it('L96: pointless in a scroll', () => {
    for (const bad of ['#idle', '#shoot n', '#walk n', '#cycle 1', '#char 2', '#lock', '#bind x', ':touch']) {
      const code = prog('Text', bad, 'More')
      expectRule(code, 'L96', scroll(code))
    }
    const ok = prog('Text', '#give gems 1', 'More')
    expectNo(ok, 'L96', scroll(ok))
  })
})

describe('#play (L100-L105)', () => {
  it('L100-L102, L104', () => {
    expectRule(prog('#play t3c'), 'L100')
    expectNo(prog('#play tc'), 'L100')
    expectRule(prog('#play w......c'), 'L101')
    expectNo(prog('#play w.c'), 'L101')
    expectRule(prog(`#play ${'c'.repeat(128)}`), 'L102')
    expectNo(prog(`#play ${'c'.repeat(127)}`), 'L102')
    expectRule(prog('#play b#'), 'L104')
    expectRule(prog('#play c!'), 'L104')
    expectNo(prog('#play c#'), 'L104')
  })
  it('L103: too many notes queued in one turn', () => {
    const line = `#play ${'c'.repeat(100)}`
    expectRule(prog(line, line), 'L103')
    expectNo(prog(line, '/i', line), 'L103')
  })
  it('L105: octave limits and 3 outside a duration', () => {
    expectRule(prog('#play +++++c'), 'L105')
    expectRule(prog('#play c3d'), 'L105')
    expectRule(prog('#play 123'), 'L105')
    for (const ok of ['#play q3c', '#play i.3c', '#play c|d', '#play hello world']) expectNo(prog(ok), 'L105')
  })
})

describe('stats (L110, L111, L113)', () => {
  it('L110: object with Cycle 0', () => {
    const code = prog('@me', '#end')
    expectRule(code, 'L110', onBoard([{ code, cycle: 0 }]))
    expectNo(code, 'L110', onBoard([{ code }]))
  })
  it('L111: object starting locked', () => {
    const code = prog('@me', '#end')
    expectRule(code, 'L111', onBoard([{ code, p2: 1 }]))
    expectNo(code, 'L111', onBoard([{ code }]))
  })
  it('L113: 150 stats on the board', () => {
    const code = prog('@me', '#end')
    expectRule(code, 'L113', onBoard([{ code }], { filler: 149 }))
    expectNo(code, 'L113', onBoard([{ code }], { filler: 148 }))
  })
})

describe('things the linter must NOT flag (03 §16.3)', () => {
  const quiet = (code: string, ctx: OopLintOptions = {}): void => {
    const loud = lintCode(code, ctx).filter((d) => d.severity !== 'style')
    expect(loud, `${JSON.stringify(code)}: ${loud.map((d) => `${d.rule} ${d.message}`).join('; ')}`).toEqual([])
  }
  it.each([
    ['#if x go n'],
    ['#if x then go n'],
    ['#if x #go n'],
    ['#if x /n'],
    ['#if x label', ':label'],
    ['#if x others:label'],
    ['#if a if b give gems 1'],
    ['#GiVe GeMs 1', ':Touch'],
    ['#then end'],
    ['/n/n?e#shoot s'],
    ["/n'comment"],
    ['#take gems 5 notenough', ':notenough'],
    ['#give gems 1 #x', ':x'],
    ['#send touch2', ':touch2'],
    ['#send hit', ":hit 'note"],
    ['#send restart'],
    ['#all:restart'],
    ['#send all:x'],
    ['#send others:x'],
    ['#self:x', ':x'],
    ['!;Cancel', 'Bye'],
    ['   Indented text', 'More text'],
    ['#walk i'],
    ['/i'],
    ['?i'],
    ['#become empty'],
    ['Goodbye', 'Cruel world', '#die'],
    ['#put n gem'],
    ['#put e breakable'],
    ['#play c-d;e f+g'],
    ['#restore touch', '#send touch', "'touch"],
  ])('%s', (...lines: string[]) => {
    quiet(prog('@Big Guy', ...lines))
  })
  it('a program without #end at the end', () => {
    quiet(prog('@x', 'Hello', 'World'))
  })
})

describe('DEMO.ZZT (official demo world)', () => {
  it('no object or scroll produces an ERROR', () => {
    const world = demoWorld()
    let linted = 0
    world.boards.forEach((board, b) =>
      board.stats.forEach((s, i) => {
        if (s.code === '') return
        linted++
        const errors = lintStat(world, b, i).filter((d) => d.severity === 'error')
        expect(errors, `board ${b} stat ${i}: ${errors.map((d) => d.message).join('; ')}`).toEqual([])
      }),
    )
    expect(linted).toBe(9)
  })
  it('reports only the three objects sharing the name AN (STYLE L68)', () => {
    const world = demoWorld()
    const all = world.boards.flatMap((board, b) => board.stats.flatMap((s, i) => (s.code ? lintStat(world, b, i) : [])))
    expect(all.map((d) => `${d.rule}:${d.severity}`)).toEqual(['L68:style', 'L68:style', 'L68:style'])
  })
})

describe('diagnostics', () => {
  it('carry rule, severity, byte range, line, message and explanation', () => {
    const d = find(prog('#end', '#foo'), 'L30')[0]
    expect(d).toMatchObject({ rule: 'L30', severity: 'error', from: 6, to: 9, line: 1 })
    expect(d?.explanation).toMatch(/Bad command/)
  })
  it('are sorted by position', () => {
    const ds = lintCode(prog('#foo', '#go ne', '#char 0'))
    expect(ds.map((d) => d.from)).toEqual([...ds.map((d) => d.from)].sort((a, b) => a - b))
  })
  it('suppressions hide warnings and style per line, never errors', () => {
    const code = prog('#end', ':touch', 'Hello', '', '/n hello', '#foo')
    expect(ids(code)).toEqual(expect.arrayContaining(['L89', 'L21', 'L30']))
    const suppressed = lintCode(code, { suppressions: [{ rule: 'L21', line: 4 }, { rule: 'L89' }, { rule: 'L30' }] }).map((d) => d.rule)
    expect(suppressed).not.toContain('L21')
    expect(suppressed).not.toContain('L89')
    expect(suppressed).toContain('L30')
    expect(lintCode(code, { suppressions: [{ rule: 'L21', line: 3 }] }).map((d) => d.rule)).toContain('L21')
  })
  it('lintStat lints bound stats through the code they share', () => {
    const world = worldWith([boardWith([{ code: prog('@a', '#foo') }, { bindIndex: 1 }])])
    expect(lintStat(world, 1, 2).map((d) => d.rule)).toContain('L30')
    expect(lintStat(world, 9, 1)).toEqual([])
  })
})
