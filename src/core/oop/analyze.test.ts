import { describe, expect, it } from 'vitest'
import { analyzeCode, lineAt, resolveLabel, resolveZappedLabel, commandOps } from './analyze'
import type { OopCommandOp, OopLine, OopOp, OopTextOp, Program } from './analyze'
import { prog, demoWorld } from './testWorld'

function line(code: string, i = 0): OopLine {
  const l = analyzeCode(code).lines[i]
  if (!l) throw new Error(`no line ${i}`)
  return l
}

function ops(code: string, i = 0): readonly OopOp[] {
  return line(code, i).ops
}

function cmd(op: OopOp | undefined): OopCommandOp {
  if (!op || op.type !== 'command') throw new Error(`not a command: ${op?.type}`)
  return op
}

function describeOps(code: string, i = 0): string[] {
  return ops(code, i).map((o) => {
    const c = o.conditional ? '?' : ''
    if (o.type === 'command') return `${o.command ?? `send:${o.word.word}`}${c}`
    if (o.type === 'text') return `text:${o.style}:${o.origin}${c}`
    if (o.type === 'blank') return `blank:${o.origin}${c}`
    return `${o.type}${c}`
  })
}

function tokens(p: Program, i: number): string[] {
  const l = p.lines[i]
  return (l?.tokens ?? []).map((t) => `${t.kind}:${p.code.slice(t.from, t.to)}`)
}

describe('line dispatch on the first byte (OopExecute, 03 §2)', () => {
  it.each([
    [':touch', 'label'],
    ["'comment", 'comment'],
    ['/n', 'move'],
    ['?n', 'move'],
    ['#end', 'command'],
    ['', 'blank'],
    ['\x00', 'end'],
    ['!yes;Yes', 'hyperlink'],
    ['$Centred', 'centeredText'],
    [' #go n', 'text'],
    ['Hello', 'text'],
    ['123', 'text'],
    ['\tTab', 'text'],
    ['\x82t\x82', 'text'],
  ])('%j is a %s line', (text, kind) => {
    expect(line(`#end\r${text}\r`, 1).kind).toBe(kind)
  })

  it("'@' names the object only on byte 0; elsewhere it is ignored (03 §2.1)", () => {
    const p = analyzeCode('@Big Guy\r@other\r')
    expect(p.lines[0]?.kind).toBe('name')
    expect(p.lines[1]?.kind).toBe('nameIgnored')
    expect(p.name).toMatchObject({ word: 'BIG', title: 'Big Guy', wordFrom: 1, wordTo: 4 })
    expect(analyzeCode('@ 7up\r').name?.word).toBe('')
    expect(analyzeCode(' @x\r').name).toBeNull()
    expect(analyzeCode('@' + 'x'.repeat(60) + '\r').name?.title.length).toBe(50)
  })

  it('a text line starting with a space stays text even if it looks like a command (03 §2)', () => {
    expect(describeOps(' #go n\r')).toEqual(['text:plain:line'])
  })

  it('splits lines on CR only; LF is an ordinary character (03 §1.1)', () => {
    const p = analyzeCode('#end\r\n#go n\r')
    expect(p.lines.length).toBe(2)
    expect(p.lines[1]?.kind).toBe('text')
  })

  it('an empty program has no lines; the trailing CR does not create a line', () => {
    expect(analyzeCode('').lines).toEqual([])
    expect(analyzeCode('#end\r').lines.length).toBe(1)
    expect(analyzeCode('#end').endsWithCr).toBe(false)
  })
})

describe('re-dispatch inside a line (03 §2.4, §2.5, §7.2, §9)', () => {
  it('#if runs the rest of the line as a command, # optional', () => {
    expect(describeOps('#if x #go n\r')).toEqual(['IF', 'GO?'])
    expect(describeOps('#if x go n\r')).toEqual(['IF', 'GO?'])
    expect(describeOps('#if x then go n\r')).toEqual(['IF', 'GO?'])
    expect(describeOps('#if x then #go n\r')).toEqual(['IF', 'GO?'])
    expect(describeOps('#if x /n\r')).toEqual(['IF', 'move?'])
    // The failed-#give 'else' is the empty rest of the line: the CR is re-dispatched (Q41).
    expect(describeOps('#if a if b give gems 1\r')).toEqual(['IF', 'IF?', 'GIVE?', 'blank:command?'])
    expect(cmd(ops('#if x go n\r')[1]).hash).toBe(-1)
    expect(cmd(ops('#if x #go n\r')[1]).hash).toBe(6)
  })

  it('an empty command word re-dispatches the byte it stopped at (Q38)', () => {
    expect(describeOps('#!x;Hi\r')).toEqual(['text:hyperlink:command'])
    expect(describeOps('#123\r')).toEqual(['text:plain:command'])
    expect(describeOps('#\r')).toEqual(['blank:command'])
    expect(describeOps("#'note\r")).toEqual([])
    expect(describeOps('#if x !a;b\r')).toEqual(['IF', 'text:hyperlink:command?'])
  })

  it('nothing after #if re-dispatches the CR as a blank line (Q41)', () => {
    expect(describeOps('#if x\r')).toEqual(['IF', 'blank:command?'])
    expect(describeOps('#try n\r')).toEqual(['TRY', 'blank:command?'])
  })

  it('THEN is skipped once; a second THEN is a command word', () => {
    expect(describeOps('#then end\r')).toEqual(['END'])
    expect(describeOps('#if x then then go n\r')).toEqual(['IF', 'send:THEN?'])
  })

  it('moves chain; the rest after a direction is the next instruction (03 §2.4)', () => {
    expect(describeOps('/n/n?e#shoot s\r')).toEqual(['move', 'move', 'move', 'SHOOT'])
    expect(describeOps('/n hello\r')).toEqual(['move', 'text:plain:move'])
    expect(describeOps("/n'comment\r")).toEqual(['move'])
    expect(describeOps('/n!a;b\r')).toEqual(['move', 'text:hyperlink:move'])
    expect(describeOps('/i\r')).toEqual(['move'])
  })

  it('#try runs the rest when blocked; a bare direction there is a command word (Q15)', () => {
    expect(describeOps('#try n s\r')).toEqual(['TRY', 'send:S?'])
    expect(describeOps('#try n /s\r')).toEqual(['TRY', 'move?'])
    const [tryOp, else_] = ops('#try n go s\r')
    expect(cmd(else_).guard).toBe(tryOp)
  })

  it('#give/#take: else-command only with a known counter and an amount > 0 (03 §9)', () => {
    expect(describeOps('#take gems 5 notenough\r')).toEqual(['TAKE', 'send:NOTENOUGH?'])
    expect(describeOps('#take gems 5 #foo\r')).toEqual(['TAKE', 'send:FOO?'])
    expect(describeOps("#take gems 5 'pay\r")).toEqual(['TAKE'])
    expect(describeOps('#take gems 5x\r')).toEqual(['TAKE', 'send:X?'])
    expect(describeOps('#take gem 5 foo\r')).toEqual(['TAKE'])
    expect(describeOps('#give gems 0 foo\r')).toEqual(['GIVE'])
    expect(describeOps('#give gems -5 foo\r')).toEqual(['GIVE'])
    expect(cmd(ops('#take gems 5 x\r')[0]).hasElse).toBe(true)
    expect(cmd(ops('#take gem 5 x\r')[0]).hasElse).toBe(false)
  })

  it('#play consumes the line: # is a sharp, not a command', () => {
    const op = cmd(ops('#play c#d #end\r')[0])
    // ' #end': '#' and 'n' are ignored, 'e' and 'd' are notes.
    expect(op.music?.scan.notes.map((n) => n.tone)).toEqual([1, 2, 4, 2])
    expect(describeOps('#play c#d #end\r')).toEqual(['PLAY'])
  })

  it('#play receives at most 255 bytes of the line (OopReadLineToEnd)', () => {
    const op = cmd(ops(`#play ${'c'.repeat(300)}\r`)[0])
    expect(op.music?.text.length).toBe(255)
  })

  it('records trailing words that ZZT skips', () => {
    const op = cmd(ops('#end now please\r')[0])
    expect(op.trailing).toEqual({ from: 5, to: 15 })
    expect(cmd(ops('#end\r')[0]).trailing).toBeUndefined()
  })

  it('a bad direction stops the line (runtime error)', () => {
    const op = cmd(ops('#go ne #end\r')[0])
    expect(op.failed).toBe(true)
    expect(ops('#go ne #end\r').length).toBe(1)
  })
})

describe('directions (OopParseDirection, 03 §6)', () => {
  const dir = (text: string) => {
    const op = cmd(ops(`#walk ${text}\r`)[0])
    if (!op.direction) throw new Error('no direction')
    return op.direction
  }
  it.each([
    ['n', 0, -1],
    ['north', 0, -1],
    ['s', 0, 1],
    ['e', 1, 0],
    ['WEST', -1, 0],
    ['i', 0, 0],
    ['idle', 0, 0],
    ['cw n', 1, 0],
    ['ccw n', -1, 0],
    ['opp n', 0, 1],
    ['cw cw n', 0, 1],
    ['ccw e', 0, -1],
    ['opp cw w', 0, 1],
    ['opp i', 0, 0],
    ['cw i', 0, 0],
    ['rndp i', 0, 0],
  ])('%s = (%i, %i)', (text, dx, dy) => {
    const d = dir(text)
    expect(d.valid).toBe(true)
    expect(d.vector).toEqual({ dx, dy })
    expect(d.zero).toBe(dx === 0 && dy === 0 ? 'always' : 'never')
  })
  it('seek, rnd, rndns, rndne and rndp n are never (0,0); flow depends on walking', () => {
    for (const t of ['seek', 'rnd', 'rndns', 'rndne', 'rndp n', 'opp seek']) expect(dir(t)).toMatchObject({ valid: true, zero: 'never' })
    expect(dir('flow').zero).toBe('flow')
    expect(dir('cw flow').zero).toBe('flow')
  })
  it.each(['ne', 'up', 'random', '', 'cw', 'cw foo', 'n:', 'n2', '5'])('%j is invalid', (text) => {
    const d = dir(text)
    expect(d.valid).toBe(false)
  })
  it('reports the word that failed', () => {
    expect(dir('cw foo').badWord?.word).toBe('FOO')
    expect(dir('').badWord?.word).toBe('')
  })
})

describe('kinds (OopParseTile, 03 §8)', () => {
  const kind = (text: string, n = 0) => {
    const k = cmd(ops(`#change ${text}\r`)[0]).kinds?.[n]
    if (!k) throw new Error('no kind')
    return k
  }
  it('reads an optional colour and an element word', () => {
    expect(kind('red door')).toMatchObject({ elementId: 9, colour: { value: 12 } })
    expect(kind('gem')).toMatchObject({ elementId: 7 })
    expect(kind('gem').colour).toBeUndefined()
    expect(kind('blinkwall').elementId).toBe(29)
    expect(kind('sliderns').elementId).toBe(25)
    expect(kind('spinninggun').elementId).toBe(39)
    expect(kind('empty').elementId).toBe(0)
  })
  it('an empty element word is the board edge (03 §8.2)', () => {
    expect(kind('gem', 1)).toMatchObject({ elementId: 1, element: { word: '' } })
    expect(cmd(ops('#put n red\r')[0]).kinds?.[0]).toMatchObject({ elementId: 1, colour: { value: 12 } })
  })
  it('unknown names fail (no aliases, no underscores, no colour+colour)', () => {
    expect(kind('wall').elementId).toBeNull()
    expect(kind('blink_wall').elementId).toBeNull()
    expect(kind('red blue gem').elementId).toBeNull()
    expect(kind('text').elementId).toBeNull()
  })
})

describe('conditions (OopCheckCondition, 03 §7)', () => {
  const cond = (text: string) => {
    const c = cmd(ops(`#if ${text}\r`)[0]).condition
    if (!c) throw new Error('no condition')
    return c
  }
  it('parses keywords, nested not, and flags', () => {
    expect(cond('alligned').type).toBe('alligned')
    expect(cond('aligned')).toMatchObject({ type: 'flag', word: { word: 'ALIGNED' } })
    expect(cond('not not x')).toMatchObject({ type: 'not', inner: { type: 'not', inner: { type: 'flag' } } })
    expect(cond('blocked n')).toMatchObject({ type: 'blocked', ok: true, direction: { zero: 'never' } })
    expect(cond('any red gem')).toMatchObject({ type: 'any', ok: true, kind: { elementId: 7 } })
    expect(cond('any foo').ok).toBe(false)
    expect(cond('blocked foo').ok).toBe(false)
    expect(cond('')).toMatchObject({ type: 'flag', word: { word: '' } })
  })
})

describe('hyperlinks (TXTWIND.PAS TextWindowSelect, 03 §13.4)', () => {
  const link = (text: string) => {
    const op = ops(`#end\r${text}\r`, 1)[0] as OopTextOp
    if (!op.hyperlink) throw new Error('no hyperlink')
    return op.hyperlink
  }
  it('splits the link at the first ";" and the target at the first ":"', () => {
    expect(link('!yes;Yes please')).toMatchObject({ link: 'yes', label: 'yes', target: null, display: 'Yes please', hasSemicolon: true })
    expect(link('!ALL:hi;Text')).toMatchObject({ target: 'ALL', label: 'hi' })
    expect(link('!;Cancel')).toMatchObject({ link: '', label: '' })
  })
  it('keeps only the first 20 bytes before looking for ";"', () => {
    expect(link('!abcdefghijklmnopqrstuvw;x')).toMatchObject({ link: 'abcdefghijklmnopqrst', rawLink: 'abcdefghijklmnopqrstuvw', truncated: true })
    expect(link('!abcdefghijklmnopqrst;x')).toMatchObject({ link: 'abcdefghijklmnopqrst', truncated: false })
  })
  it('without ";" the whole line is displayed', () => {
    expect(link('!x')).toMatchObject({ hasSemicolon: false, display: '!x' })
  })
  it('recognises help-file links', () => {
    expect(link('!-help;Read').file).toBe(true)
  })
})

describe('tokens (highlighting, 03 §18.1)', () => {
  const code = prog(
    '@Big Guy',
    '#end',
    ':touch \'note',
    "'zapped",
    "'a comment here",
    '#if not alligned then #go seek',
    '/n/n?e#shoot s',
    '#take gems 5 notenough',
    '!yes;Yes please',
    '$Centred',
    '#play q.c#d!x3+e7',
    '#put n red door junk',
    '#send others:hi',
    '#give gemz 5',
    'plain text',
  )
  const p = analyzeCode(code)
  it('classifies every part of every line', () => {
    expect(tokens(p, 0)).toEqual(['objectName:@Big Guy'])
    expect(tokens(p, 2)).toEqual(['label::touch', "comment: 'note"])
    expect(tokens(p, 3)).toEqual(["zappedLabel:'zapped"])
    expect(tokens(p, 4)).toEqual(["comment:'a comment here"])
    expect(tokens(p, 5)).toEqual([
      'punctuation:#', 'command:if', 'condition:not', 'condition:alligned', 'keyword:then', 'punctuation:#', 'command:go', 'direction:seek',
    ])
    expect(tokens(p, 6)).toEqual([
      'punctuation:/', 'direction:n', 'punctuation:/', 'direction:n', 'punctuation:?', 'direction:e', 'punctuation:#', 'command:shoot', 'direction:s',
    ])
    expect(tokens(p, 7)).toEqual(['punctuation:#', 'command:take', 'counter:gems', 'number:5', 'labelRef:notenough'])
    expect(tokens(p, 8)).toEqual(['hyperlink:!', 'hyperlinkLabel:yes', 'hyperlink:;', 'hyperlinkText:Yes please'])
    expect(tokens(p, 9)).toEqual(['punctuation:$', 'centeredText:Centred'])
    expect(tokens(p, 10)).toEqual([
      'punctuation:#', 'command:play', 'musicDuration:q', 'musicDuration:.', 'musicNote:c#', 'musicNote:d!', 'musicRest:x', 'musicDuration:3', 'musicOctave:+', 'musicNote:e', 'musicDrum:7',
    ])
    expect(tokens(p, 11)).toEqual(['punctuation:#', 'command:put', 'direction:n', 'colour:red', 'kind:door', 'ignored:junk'])
    expect(tokens(p, 12)).toEqual(['punctuation:#', 'command:send', 'target:others', 'punctuation::', 'labelRef:hi'])
    expect(tokens(p, 13)).toEqual(['punctuation:#', 'command:give', 'error:gemz', 'ignored:5'])
    expect(tokens(p, 14)).toEqual(['text:plain text'])
  })
  it('tokens are sorted, non-empty and never overlap or cross a line end', () => {
    let last = 0
    for (const t of p.tokens) {
      expect(t.to).toBeGreaterThan(t.from)
      expect(t.from).toBeGreaterThanOrEqual(last)
      expect(code.slice(t.from, t.to)).not.toContain('\r')
      last = t.to
    }
  })
  it('every DEMO.ZZT program tokenises cleanly', () => {
    for (const board of demoWorld().boards) {
      for (const s of board.stats) {
        const q = analyzeCode(s.code)
        let end = 0
        for (const t of q.tokens) {
          expect(t.from).toBeGreaterThanOrEqual(end)
          end = t.to
        }
        expect(q.tokens.some((t) => t.kind === 'error')).toBe(false)
      }
    }
  })
})

describe('program summary', () => {
  const p = analyzeCode(
    prog(':first', '#end', ':touch', ':touch2', "'touch", "'some prose", '#send bob:hit', '#zap touch', '#restore all:touch', '#bind bob', '#x', '!no;No', '#set a', '#clear b', '#if not c d'),
  )
  it('lists labels with the CR a send lands on', () => {
    expect(p.labels.map((l) => [l.name, l.crPos])).toEqual([
      ['FIRST', -1],
      ['TOUCH', 11],
      ['TOUCH2', 18],
    ])
    expect(resolveLabel(p, 'TOUCH')?.name).toBe('TOUCH')
    expect(resolveLabel(p, 'FIRST')).toBeUndefined()
    expect(resolveZappedLabel(p, 'TOUCH')?.line).toBe(4)
  })
  it("marks \"'\" lines that look like zapped labels", () => {
    expect(p.comments.map((c) => [c.name, c.looksLikeLabel])).toEqual([
      ['TOUCH', true],
      ['SOME', false],
    ])
  })
  it('collects messages and flags', () => {
    expect(p.messages.map((m) => [m.kind, m.target, m.label])).toEqual([
      ['send', 'BOB', 'HIT'],
      ['zap', null, 'TOUCH'],
      ['restore', 'ALL', 'TOUCH'],
      ['bind', null, 'BOB'],
      ['jump', null, 'X'],
      ['hyperlink', null, 'no'],
      ['jump', null, 'D'], // #if not c d: the command after the condition
    ])
    expect(p.flags.map((f) => [f.use, f.flag])).toEqual([
      ['set', 'A'],
      ['clear', 'B'],
      ['test', 'C'],
    ])
    expect(commandOps(p, 'SEND').length).toBe(1)
  })
  it('lineAt finds the line of an offset (the CR belongs to its line)', () => {
    expect(lineAt(p, 0)?.index).toBe(0)
    expect(lineAt(p, 6)?.index).toBe(0)
    expect(lineAt(p, 7)?.index).toBe(1)
    expect(lineAt(p, 100000)).toBeUndefined()
  })
  it('caches results per code string', () => {
    expect(analyzeCode(p.code)).toBe(p)
  })
})
