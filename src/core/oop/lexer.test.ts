import { describe, expect, it } from 'vitest'
import {
  findLabel,
  findString,
  labelTextMatches,
  oopStringToWord,
  programName,
  readValue,
  readWord,
  splitSendWord,
  upCase,
} from './lexer'

describe('readWord (OOP.PAS OopReadWord, 03 §1.3)', () => {
  it('skips spaces only, uppercases and stops at the first non-word byte', () => {
    const w = readWord('#  Go north', 1)
    expect(w).toMatchObject({ word: 'GO', from: 3, to: 5, raw: 'Go', truncated: false })
    expect(readWord('#  Go north', w.to)).toMatchObject({ word: 'NORTH', from: 6, to: 11 })
  })

  it('reads A-Z 0-9 : _ as word characters', () => {
    expect(readWord('bob:hit_2x-y', 0).word).toBe('BOB:HIT_2X')
  })

  it('returns an empty word when the first byte is a digit, without consuming it', () => {
    expect(readWord('  7up', 0)).toMatchObject({ word: '', from: 2, to: 2 })
  })

  it('returns an empty word for punctuation, tab and high bytes (tab is not a separator, Q32)', () => {
    expect(readWord('!x', 0).word).toBe('')
    expect(readWord('\tgo', 0)).toMatchObject({ word: '', from: 0, to: 0 })
    expect(readWord('\x82te', 0).word).toBe('')
    expect(readWord('go\tn', 0)).toMatchObject({ word: 'GO', to: 2 })
  })

  it('truncates to 20 characters but consumes the whole word (string[20])', () => {
    const w = readWord('abcdefghijklmnopqrstuvwxyz rest', 0)
    expect(w.word).toBe('ABCDEFGHIJKLMNOPQRST')
    expect(w.to).toBe(26)
    expect(w.truncated).toBe(true)
  })

  it('UpCase maps only a-z', () => {
    expect(upCase(0x61)).toBe(0x41)
    expect(upCase(0x87)).toBe(0x87)
  })
})

describe('readValue (OOP.PAS OopReadValue, 03 §1.4)', () => {
  it('reads digits after spaces', () => {
    expect(readValue('  42 gems', 0)).toMatchObject({ value: 42, from: 2, to: 4, raw: '42' })
  })
  it('has no sign: -5 is "no number" (-1)', () => {
    expect(readValue('-5', 0)).toMatchObject({ value: -1, from: 0, to: 0 })
  })
  it('stops at the first non-digit (10x reads 10)', () => {
    expect(readValue('10x', 0)).toMatchObject({ value: 10, to: 2 })
  })
  it('keeps only 20 digits', () => {
    expect(readValue('1234567890123456789012', 0).raw.length).toBe(22)
  })
})

describe('findString / findLabel (OOP.PAS OopFindString, 03 §10.3 table)', () => {
  const code = ':first\rtext\r:hit2\r:hit \'note\r:hits\r:hit_me\r:hit\r'
  it('never finds a label on line 1 (no CR before it)', () => {
    expect(findLabel(code, 'FIRST')).toBe(-1)
  })
  it('accepts a match followed by a digit, space, colon, punctuation or end', () => {
    expect(findLabel(code, 'HIT')).toBe(code.indexOf('\r:hit2'))
    expect(findLabel(':x\r:hit:x\r', 'HIT')).toBe(2)
    expect(findLabel(':x\r:hit-me\r', 'HIT')).toBe(2)
    expect(findLabel(':x\r:hit\x82\r', 'HIT')).toBe(2)
    expect(findLabel(':x\r:hit', 'HIT')).toBe(2)
  })
  it('rejects a match followed by a letter or underscore', () => {
    expect(findLabel(':x\r:hits\r:hit_me\r', 'HIT')).toBe(-1)
  })
  it('is case-insensitive', () => {
    expect(findLabel(':x\r:Touch\r', 'TOUCH')).toBe(2)
    expect(findString(':x\r:TOUCH\r', '\r:touch')).toBe(2)
  })
  it('#send hit2 also reaches :hit23', () => {
    expect(findLabel(':x\r:hit23\r', 'HIT2')).toBe(2)
  })
  it('RESTART is position 0 (case-sensitive), lowercase searches a label', () => {
    expect(findLabel('#end\r', 'RESTART')).toBe(0)
    expect(findLabel('#end\r', 'restart')).toBe(-1)
    expect(findLabel('#end\r:restart\r', 'restart')).toBe(4)
  })
  it('finds zapped labels with the "\'" prefix', () => {
    expect(findLabel('#end\r\'touch\r', 'TOUCH', true)).toBe(4)
    expect(findLabel('#end\r\'touch\r', 'TOUCH')).toBe(-1)
  })
  it('an empty label matches the first label not starting with a letter or _ (Q42)', () => {
    expect(findLabel('#end\r:a\r:1st\r: x\r', '')).toBe(7)
    expect(findLabel('#end\r:a\r: x\r', '')).toBe(7)
    expect(findLabel('#end\r:a\r', '')).toBe(-1)
  })
  it('works for non-CR search strings', () => {
    expect(findString('abc', 'b')).toBe(-1)
    expect(findString('ab1', 'b')).toBe(1)
  })
})

describe('helpers', () => {
  it('oopStringToWord keeps A-Z 0-9 and drops everything else (03 §1.2)', () => {
    expect(oopStringToWord('Slider (NS)')).toBe('SLIDERNS')
    expect(oopStringToWord('Blink wall')).toBe('BLINKWALL')
    expect(oopStringToWord('blink_wall')).toBe('BLINKWALL')
    expect(oopStringToWord('')).toBe('')
  })
  it('labelTextMatches uses the §10.3 boundary', () => {
    expect(labelTextMatches('touch 2', 'TOUCH')).toBe(true)
    expect(labelTextMatches('touchy', 'TOUCH')).toBe(false)
    expect(labelTextMatches('tou', 'TOUCH')).toBe(false)
  })
  it('splitSendWord splits at the first colon (03 §10.2)', () => {
    expect(splitSendWord('A:B:C')).toEqual({ target: 'A', label: 'B:C' })
    expect(splitSendWord('HIT')).toEqual({ target: null, label: 'HIT' })
    expect(splitSendWord(':X')).toEqual({ target: '', label: 'X' })
  })
  it('programName reads the word after @ on byte 0 only (03 §12)', () => {
    expect(programName('@Big Guy\r')).toBe('BIG')
    expect(programName('@ 7up\r')).toBe('')
    expect(programName('@foo:bar\r')).toBe('FOO:BAR')
    expect(programName(' @x\r')).toBeNull()
    expect(programName('')).toBeNull()
  })
})
