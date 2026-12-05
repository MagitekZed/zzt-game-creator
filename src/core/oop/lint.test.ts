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
  })
  it('L18: a prose comment that #restore turns into a label', () => {
    expectRule(prog('#restore x', '#end', "'x marks the spot"), 'L18')
    expectNo(prog('#restore x', '#end', "'x"), 'L18')
    expectNo(prog('#end', "'x marks the spot"), 'L18')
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
  it('L58: named target', () => {
    expectRule(prog('#zap bob:hit'), 'L58')
    expectRule(prog('#restore bob:hit'), 'L58')
    expectNo(prog('#zap all:hit'), 'L58')
    expectNo(prog('#zap hit'), 'L58')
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
