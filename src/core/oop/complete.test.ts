import { describe, expect, it } from 'vitest'
import { completeAt } from './complete'
import type { OopCompletion } from './complete'
import type { OopContext } from './context'
import { boardWith, prog, worldWith } from './testWorld'

/** Completes at the '|' marker. */
function at(textWithCursor: string, ctx: OopContext = {}): OopCompletion | null {
  const offset = textWithCursor.indexOf('|')
  const code = textWithCursor.slice(0, offset) + textWithCursor.slice(offset + 1)
  return completeAt(code, offset, ctx)
}

function labels(c: OopCompletion | null): string[] {
  return (c?.items ?? []).map((i) => i.label)
}

const board = boardWith([
  { code: prog('@me', '#end', ':touch', ':hit', "'zapped", '#set door') },
  { code: prog('@bob', '#end', ':wave', ':hit') },
  { code: prog('@bob', '#end', '#set door') },
])
const ctx: OopContext = {
  world: worldWith([board, boardWith([{ code: prog('#set key', '#if gate end') }])], ['PRESET']),
  boardIndex: 1,
  statIndex: 1,
}

describe('completeAt: what the engine expects at the cursor (03 §18.2)', () => {
  it('after # offers the 27 commands, then, labels and targets', () => {
    const c = at('@me\r#|\r:touch\r')
    expect(c).toMatchObject({ slot: 'command', from: 5, to: 5, prefix: '' })
    expect(labels(c)).toEqual(expect.arrayContaining(['go', 'send', 'throwstar', 'then', 'touch', 'all:', 'others:', 'self:']))
    expect(c?.items.filter((i) => i.kind === 'command').length).toBe(27)
    expect(c?.items.find((i) => i.label === 'give')?.detail).toBe('#give <counter> <n> [command]')
  })
  it('completes a partial command word and replaces the whole word', () => {
    expect(at('#g|o n\r')).toMatchObject({ slot: 'command', from: 1, to: 3, prefix: 'g' })
    expect(at('#go|\r')).toMatchObject({ slot: 'command', prefix: 'go' })
  })
  it('offers directions after #go, #walk, /, ? and modifiers', () => {
    for (const t of ['#go |\r', '#walk |\r', '/|\r', '?|\r', '#go cw |\r', '#if blocked |\r', '#shoot |\r']) {
      const c = at(t)
      expect(c?.slot, t).toBe('direction')
      expect(labels(c)).toEqual(expect.arrayContaining(['n', 'north', 'seek', 'flow', 'rndne', 'cw', 'opp', 'rndp']))
    }
  })
  it('offers colours and kinds for #put, #become, #change and #if any; kinds only after a colour', () => {
    for (const t of ['#put n |\r', '#become |\r', '#change |\r', '#change gem |\r', '#if any |\r']) {
      const c = at(t)
      expect(c?.slot, t).toBe('kind')
      expect(labels(c)).toEqual(expect.arrayContaining(['red', 'white', 'gem', 'blinkwall', 'spinninggun', 'sliderns']))
    }
    const el = at('#put n red |\r')
    expect(el?.slot).toBe('element')
    expect(labels(el)).toContain('door')
    expect(labels(el)).not.toContain('red')
  })
  it('offers conditions and world flags after #if and not', () => {
    const c = at('@me\r#if |\r', ctx)
    expect(c?.slot).toBe('condition')
    expect(labels(c)).toEqual(expect.arrayContaining(['not', 'alligned', 'contact', 'blocked', 'energized', 'any', 'door', 'key', 'preset']))
    expect(labels(c)).not.toContain('gate') // tested but never set
    expect(at('#if not |\r')?.slot).toBe('condition')
  })
  it('offers commands after #if <cond>, #try <dir> and #give <counter> <n>', () => {
    for (const t of ['#if x |\r', '#try n |\r', '#take gems 5 |\r', '#if x then |\r']) expect(at(t)?.slot, t).toBe('elseCommand')
  })
  it('offers counters after #give/#take and nothing for numbers', () => {
    expect(labels(at('#give |\r'))).toEqual(['health', 'ammo', 'gems', 'torches', 'score', 'time'])
    expect(at('#give gems |\r')).toBeNull()
    expect(at('#char |\r')).toBeNull()
  })
  it('offers labels, targets, built-in labels and restart after #send', () => {
    const c = at('@me\r#send |\r#end\r:touch\r:hit\r', ctx)
    expect(c?.slot).toBe('send')
    expect(labels(c)).toEqual(expect.arrayContaining(['touch', 'hit', 'all:', 'others:', 'self:', 'bob:', 'shot', 'restart']))
    expect(labels(c)).toContain('me:') // this object's own name is a valid target too
  })
  it('completes labels of a target after "target:"', () => {
    const c = at('@me\r#send bob:|\r', ctx)
    expect(labels(c)).toEqual(expect.arrayContaining(['bob:wave', 'bob:hit', 'bob:touch', 'bob:restart']))
    expect(c?.from).toBe(10)
    expect(labels(at('@me\r#all:|\r', ctx))).toEqual(expect.arrayContaining(['all:wave', 'all:hit']))
    expect(labels(at('@me\r#all:|\r#end\r:mine\r', ctx))).toContain('all:mine')
    expect(labels(at('@me\r#others:|\r#end\r:mine\r', ctx))).not.toContain('others:mine')
  })
  it('#zap offers active labels; #restore offers zapped ones', () => {
    const code = '#zap |\r#restore \r#end\r:touch\r\'gone\r'
    expect(labels(at(code))).toContain('touch')
    expect(labels(at(code))).not.toContain('gone')
    const clean = code.replace('|', '')
    const r = completeAt(clean, clean.indexOf('#restore ') + 9)
    expect(r?.slot).toBe('restore')
    expect(labels(r)).toContain('gone')
  })
  it('#bind offers object names on the board', () => {
    expect(labels(at('@me\r#bind |\r', ctx))).toEqual(['me', 'bob'])
  })
  it('#set offers every flag in the world; #clear only flags that are set', () => {
    expect(labels(at('@me\r#set |\r', ctx))).toEqual(expect.arrayContaining(['door', 'key', 'gate', 'preset']))
    expect(labels(at('@me\r#clear |\r', ctx))).not.toContain('gate')
    expect(labels(at('#set a\r#clear |\r'))).toEqual(['a'])
  })
  it('#play offers the notation palette at the cursor', () => {
    const c = at('#play c|d\r')
    expect(c).toMatchObject({ slot: 'music', from: 7, to: 7 })
    expect(labels(c)).toEqual(expect.arrayContaining(['q', '.', '3', '+', 'c', '#', 'x', '0', '9']))
    expect(labels(c)).not.toContain('3x')
  })
  it('hyperlinks offer labels and UPPER-CASE targets (03 §13.4)', () => {
    const c = at('@me\r!|\r#end\r:yes\r', ctx)
    expect(c?.slot).toBe('hyperlink')
    expect(labels(c)).toEqual(expect.arrayContaining(['yes', 'ALL:', 'BOB:']))
    expect(labels(at('@me\r!BOB:|;Wave\r', ctx))).toEqual(expect.arrayContaining(['BOB:WAVE']))
  })
  it('label lines offer built-in labels and labels that are sent but not defined', () => {
    const c = at('#send hit\r!yes;Yes\r#end\r:|\r')
    expect(c?.slot).toBe('labelDef')
    expect(labels(c)).toEqual(expect.arrayContaining(['hit', 'yes', 'touch', 'shot', 'bombed', 'thud', 'energize']))
    const fromOthers = at('@bob\r#end\r:|\r', { ...ctx, statIndex: 2 })
    expect(labels(fromOthers)).toEqual(expect.arrayContaining(['touch']))
  })
  it('returns null in text, comments and empty programs', () => {
    expect(at('Hel|lo\r')).toBeNull()
    expect(at("'com|ment\r")).toBeNull()
    expect(at('|')).toBeNull()
  })
})
