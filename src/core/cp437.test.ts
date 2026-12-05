import { describe, expect, it } from 'vitest'
import { CP437_TO_UNICODE, bstrToUnicode, unicodeCharToCp437, unicodeToBstr } from './cp437'

const ALL_BYTES = Array.from({ length: 256 }, (_, i) => String.fromCharCode(i)).join('')

describe('CP437_TO_UNICODE (graphic code page 437, 01 §5: all 256 values are glyphs)', () => {
  it('has 256 single-code-point entries and is injective', () => {
    expect(CP437_TO_UNICODE).toHaveLength(256)
    for (const ch of CP437_TO_UNICODE) expect(Array.from(ch)).toHaveLength(1)
    expect(new Set(CP437_TO_UNICODE).size).toBe(256)
  })

  it('maps the special positions to visible, distinct characters', () => {
    expect(CP437_TO_UNICODE[0x00]).toBe('␀') // placeholder for NUL
    expect(CP437_TO_UNICODE[0x01]).toBe('☺') // ☺
    expect(CP437_TO_UNICODE[0x02]).toBe('☻') // ☻ (the player glyph)
    expect(CP437_TO_UNICODE[0x0a]).toBe('◙') // ◙ (LF is just a glyph to ZZT)
    expect(CP437_TO_UNICODE[0x0d]).toBe('♪') // ♪
    expect(CP437_TO_UNICODE[0x1f]).toBe('▼') // ▼
    expect(CP437_TO_UNICODE[0x20]).toBe(' ')
    expect(CP437_TO_UNICODE[0x41]).toBe('A')
    expect(CP437_TO_UNICODE[0x7e]).toBe('~')
    expect(CP437_TO_UNICODE[0x7f]).toBe('⌂') // ⌂
    expect(CP437_TO_UNICODE[0xb0]).toBe('░') // ░ (Invisible in the editor)
    expect(CP437_TO_UNICODE[0xb2]).toBe('▓') // ▓ (Normal wall)
    expect(CP437_TO_UNICODE[0xdb]).toBe('█') // █ (Solid wall)
    expect(CP437_TO_UNICODE[0xe1]).toBe('ß') // ß
    expect(CP437_TO_UNICODE[0xfe]).toBe('■') // ■
    expect(CP437_TO_UNICODE[0xff]).toBe(' ') // NBSP
  })

  it('contains no control characters', () => {
    for (const ch of CP437_TO_UNICODE) {
      const cp = ch.codePointAt(0) ?? 0
      expect(cp < 0x20 || (cp >= 0x7f && cp < 0xa0)).toBe(false)
    }
  })
})

describe('bstrToUnicode / unicodeToBstr', () => {
  it('round-trips all 256 bytes without options', () => {
    const text = bstrToUnicode(ALL_BYTES)
    const back = unicodeToBstr(text)
    expect(back.unmappable).toEqual([])
    expect(back.value).toBe(ALL_BYTES)
  })

  it('round-trips all 256 bytes in code mode (CR <-> newline)', () => {
    const text = bstrToUnicode(ALL_BYTES, { crAsNewline: true })
    expect(text).toContain('\n')
    expect(text).not.toContain('♪')
    const back = unicodeToBstr(text, { newlineAsCr: true })
    expect(back.unmappable).toEqual([])
    expect(back.value).toBe(ALL_BYTES)
  })

  it('shows ZZT-OOP code with CR-only line breaks (01 §5)', () => {
    const code = '@guard\r#walk n\r:touch\rHello!\r'
    expect(bstrToUnicode(code, { crAsNewline: true })).toBe('@guard\n#walk n\n:touch\nHello!\n')
    // LF stays a glyph: ZZT does not treat 0x0A as a line break.
    expect(bstrToUnicode('a\nb', { crAsNewline: true })).toBe('a◙b')
  })

  it('stores \\n, \\r and \\r\\n as one CR in code mode', () => {
    expect(unicodeToBstr('a\nb\r\nc\rd', { newlineAsCr: true }).value).toBe('a\rb\rc\rd')
  })

  it('reports ♪ in code mode instead of silently turning it into a line break', () => {
    const r = unicodeToBstr('la ♪ la', { newlineAsCr: true })
    expect(r.unmappable).toEqual(['♪'])
    expect(r.value).toBe('la ? la')
    // Outside code mode ♪ is simply byte 0x0D.
    expect(unicodeToBstr('♪').value).toBe('\r')
  })

  it('reports line breaks when newlines are not allowed (single-line fields)', () => {
    const r = unicodeToBstr('two\nlines')
    expect(r.unmappable).toEqual(['\n'])
    expect(r.value).toBe('two?lines')
  })

  it('reports tab and other ASCII control characters instead of converting them silently', () => {
    const r = unicodeToBstr('a\tb\u0001c\u007fd\u0000', { newlineAsCr: true })
    expect(r.unmappable).toEqual(['\t', '\u0001', '\u007f', '\u0000'])
    expect(r.value).toBe('a?b?c?d?')
  })

  it('reports each unmappable character once, in order, and honours the replacement option', () => {
    const r = unicodeToBstr('\u{1f600}x€y\u{1f600}', { replacement: '' })
    expect(r.unmappable).toEqual(['\u{1f600}', '€'])
    expect(r.value).toBe('xy')
  })

  it('maps the visible NUL placeholder back to byte 0', () => {
    expect(unicodeToBstr('␀').value).toBe('\u0000')
  })

  it('accepts common look-alikes on input (β -> ß, μ -> µ, Ω ohm -> Ω)', () => {
    expect(unicodeToBstr('βμΩ').value).toBe('áæê')
  })

  it('maps Latin-1 text through the CP437 table, not by code point', () => {
    // é is U+00E9 but CP437 0x82.
    expect(unicodeToBstr('café').value).toBe('caf\u0082')
    expect(bstrToUnicode('caf\u0082')).toBe('café')
  })
})

describe('unicodeCharToCp437', () => {
  it('maps single glyphs', () => {
    expect(unicodeCharToCp437('☻')).toBe(2)
    expect(unicodeCharToCp437('A')).toBe(0x41)
    expect(unicodeCharToCp437(' ')).toBe(0xff)
    expect(unicodeCharToCp437('\t')).toBeUndefined()
    expect(unicodeCharToCp437('AB')).toBeUndefined()
    expect(unicodeCharToCp437('')).toBeUndefined()
  })
})

describe('adversarial: unicodeToBstr edge cases (01 §5: CR-only code, bytes not code points)', () => {
  it('matches every CP437 glyph in the 0x80..0xFF half to the standard code page (spot checks)', () => {
    expect(CP437_TO_UNICODE[0x9e]).toBe('₧')
    expect(CP437_TO_UNICODE[0xe1]).toBe('ß')
    expect(CP437_TO_UNICODE[0xe6]).toBe('µ')
    expect(CP437_TO_UNICODE[0xf9]).toBe('∙')
    expect(CP437_TO_UNICODE[0xfa]).toBe('·')
    expect(CP437_TO_UNICODE[0x14]).toBe('¶')
    expect(CP437_TO_UNICODE[0x15]).toBe('§')
  })

  it('an astral character is one unmappable character, a lone surrogate too', () => {
    const r = unicodeToBstr('a😀b\ud800c')
    expect(r.value).toBe('a?b?c')
    expect(r.unmappable).toEqual(['😀', '\ud800'])
  })

  it('"\r\r\n" is two line breaks; "\n\r" is two as well (only \r\n pairs collapse)', () => {
    expect(unicodeToBstr('a\r\r\nb', { newlineAsCr: true }).value).toBe('a\r\rb')
    expect(unicodeToBstr('a\n\rb', { newlineAsCr: true }).value).toBe('a\r\rb')
  })

  it('code-mode display never contains \r, so a display -> store round trip cannot double CRs', () => {
    const code = '@x\r\r\n#end\r\x0a'
    const shown = bstrToUnicode(code, { crAsNewline: true })
    expect(shown.includes('\r')).toBe(false)
    expect(unicodeToBstr(shown, { newlineAsCr: true }).value).toBe(code)
  })

  it('space and no-break space stay distinct bytes (0x20 vs 0xFF), and NUL has its own glyph', () => {
    const r = unicodeToBstr(' \u00a0\u2400')
    expect(Array.from(r.value, (c) => c.charCodeAt(0))).toEqual([0x20, 0xff, 0x00])
    expect(r.unmappable).toEqual([])
  })

  it('a replacement of "" drops unmappable characters but still reports them', () => {
    const r = unicodeToBstr('a\tb', { replacement: '' })
    expect(r.value).toBe('ab')
    expect(r.unmappable).toEqual(['\t'])
  })
})
