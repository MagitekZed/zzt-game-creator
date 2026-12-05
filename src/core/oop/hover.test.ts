import { describe, expect, it } from 'vitest'
import { hoverAt } from './hover'
import type { OopHover } from './hover'
import type { OopContext } from './context'
import { boardWith, prog, worldWith } from './testWorld'

function at(textWithCursor: string, ctx: OopContext = {}): OopHover | null {
  const offset = textWithCursor.indexOf('|')
  const code = textWithCursor.slice(0, offset) + textWithCursor.slice(offset + 1)
  return hoverAt(code, offset, ctx)
}

describe('hoverAt', () => {
  it('explains commands, THEN, directions, conditions, kinds, colours and counters', () => {
    expect(at('#g|o n\r')).toMatchObject({ title: '#go <direction>', from: 1, to: 3 })
    expect(at('#if x th|en end\r')?.doc).toMatch(/noise word/)
    expect(at('#go s|eek\r')?.title).toBe('toward the player')
    expect(at('#go c|w n\r')?.title).toBe('cw <direction>')
    expect(at('#if al|ligned end\r')?.doc).toMatch(/two Ls/)
    expect(at('#put n red bl|inkwall\r')?.title).toMatch(/Blink wall \(element 29\)/)
    expect(at('#put n r|ed gem\r')?.title).toMatch(/colour 12/)
    expect(at('#give ti|me 5\r')?.doc).toMatch(/ELAPSED/)
  })
  it('tells where a send lands', () => {
    expect(at('#send h|it\r#end\r:hit\r')?.doc).toBe('Jumps to the label on line 3.')
    expect(at('#send n|ope\r')?.doc).toMatch(/no label :nope/)
    expect(at('#send rest|art\r')?.doc).toMatch(/first line/)
    expect(at('#zap h|it\r#end\r:hit\r')?.doc).toMatch(/^Zaps/)
    expect(at("#restore h|it\r#end\r'hit\r")?.doc).toMatch(/^Restores/)
    expect(at('!y|es;Yes\r#end\r:yes\r')?.doc).toBe('Jumps to the label on line 3.')
  })
  it('lists the objects a target reaches (with a board)', () => {
    const board = boardWith([{ code: prog('@me', '#send bob:hi') }, { code: prog('@bob', '#end', ':hi') }, { code: prog('@bob', '#end') }])
    const ctx: OopContext = { world: worldWith([board]), boardIndex: 1, statIndex: 1 }
    expect(at('@me\r#send b|ob:hi\r', ctx)?.doc).toBe('Objects at stat 2, 3.')
    expect(at('@me\r#send bob:h|i\r', ctx)?.doc).toBe('Reaches stat 2.')
    expect(at('@me\r#send a|ll:hi\r', ctx)?.title).toBe('all:<label>')
    expect(at('@me\r!b|ob:hi;x\r', ctx)?.doc).toMatch(/case-sensitive/)
  })
  it('describes labels, names, flags and notes', () => {
    expect(at('#send touch\r#end\r:to|uch\r')?.doc).toMatch(/player touches.*Reached by 1 send/)
    expect(at(':to|uch\r')?.doc).toMatch(/first line/)
    expect(at('@Big| Guy\r')).toMatchObject({ title: '@big' })
    expect(at('@Big| Guy\r')?.doc).toMatch(/window title "Big Guy"/)
    const world = worldWith([boardWith([{ code: prog('#if lit end') }, { code: prog('#set lit') }])])
    expect(at('#if l|it end\r', { world, boardIndex: 1, statIndex: 1 })?.doc).toMatch(/Set in 1, cleared in 0 and tested in 1/)
    expect(at('#play |qa\r')?.title).toBe('quarter note (8 ticks)')
    expect(at('#play |+a\r')?.title).toBe('octave up')
    expect(at('#play qa|\r')).toBeNull()
  })
  it('gives note frequencies and durations', () => {
    expect(at('#play q|a\r')).toMatchObject({ title: 'A3', doc: '430 Hz for 8 ticks (0.44 s).' })
    expect(at('#play q|x\r')).toMatchObject({ title: 'rest', doc: 'Silence for 8 ticks (0.44 s).' })
    expect(at('#play b|#\r')?.doc).toMatch(/unfilled/)
    expect(at('#play |7\r')?.title).toBe('drum: low tom')
  })
  it('returns null outside tokens', () => {
    expect(at('#go| n\r')).toBeNull()
    expect(at('Hel|lo\r')?.title).toBe('text')
  })
})
