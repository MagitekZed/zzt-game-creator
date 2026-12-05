/**
 * Code page 437 <-> Unicode, lossless.
 *
 * ZZT stores text as raw bytes and shows them by writing them straight into
 * text-mode video memory, so every one of the 256 values is a visible glyph of
 * the adapter's ROM font (docs/research/01-file-format.md §5, VIDEO.PAS ›
 * VideoWriteText). The table below is therefore the *graphic* CP437 mapping:
 * 0x01-0x1F are the smileys, card suits, arrows... rather than C0 controls.
 *
 * The table is injective, so bytes -> Unicode -> bytes is the identity:
 * - 0x00 (a blank cell on screen; "end of program" inside ZZT-OOP code, 01 §5)
 *   maps to U+2400 SYMBOL FOR NULL so it stays visible and distinct from 0x20
 *   and 0xFF.
 * - 0x7F maps to U+2302 HOUSE.
 * - 0xFF maps to U+00A0 NO-BREAK SPACE.
 *
 * Model text is always a ByteString; convert only at the UI boundary.
 */

import type { ByteString } from './model'

/* prettier-ignore */
const LOW_GLYPHS: readonly number[] = [
  0x2400, 0x263a, 0x263b, 0x2665, 0x2666, 0x2663, 0x2660, 0x2022, // 00-07 ␀☺☻♥♦♣♠•
  0x25d8, 0x25cb, 0x25d9, 0x2642, 0x2640, 0x266a, 0x266b, 0x263c, // 08-0F ◘○◙♂♀♪♫☼
  0x25ba, 0x25c4, 0x2195, 0x203c, 0x00b6, 0x00a7, 0x25ac, 0x21a8, // 10-17 ►◄↕‼¶§▬↨
  0x2191, 0x2193, 0x2192, 0x2190, 0x221f, 0x2194, 0x25b2, 0x25bc, // 18-1F ↑↓→←∟↔▲▼
]

/* prettier-ignore */
const HIGH_GLYPHS: readonly number[] = [
  0x00c7, 0x00fc, 0x00e9, 0x00e2, 0x00e4, 0x00e0, 0x00e5, 0x00e7, // 80-87 Çüéâäàåç
  0x00ea, 0x00eb, 0x00e8, 0x00ef, 0x00ee, 0x00ec, 0x00c4, 0x00c5, // 88-8F êëèïîìÄÅ
  0x00c9, 0x00e6, 0x00c6, 0x00f4, 0x00f6, 0x00f2, 0x00fb, 0x00f9, // 90-97 ÉæÆôöòûù
  0x00ff, 0x00d6, 0x00dc, 0x00a2, 0x00a3, 0x00a5, 0x20a7, 0x0192, // 98-9F ÿÖÜ¢£¥₧ƒ
  0x00e1, 0x00ed, 0x00f3, 0x00fa, 0x00f1, 0x00d1, 0x00aa, 0x00ba, // A0-A7 áíóúñÑªº
  0x00bf, 0x2310, 0x00ac, 0x00bd, 0x00bc, 0x00a1, 0x00ab, 0x00bb, // A8-AF ¿⌐¬½¼¡«»
  0x2591, 0x2592, 0x2593, 0x2502, 0x2524, 0x2561, 0x2562, 0x2556, // B0-B7 ░▒▓│┤╡╢╖
  0x2555, 0x2563, 0x2551, 0x2557, 0x255d, 0x255c, 0x255b, 0x2510, // B8-BF ╕╣║╗╝╜╛┐
  0x2514, 0x2534, 0x252c, 0x251c, 0x2500, 0x253c, 0x255e, 0x255f, // C0-C7 └┴┬├─┼╞╟
  0x255a, 0x2554, 0x2569, 0x2566, 0x2560, 0x2550, 0x256c, 0x2567, // C8-CF ╚╔╩╦╠═╬╧
  0x2568, 0x2564, 0x2565, 0x2559, 0x2558, 0x2552, 0x2553, 0x256b, // D0-D7 ╨╤╥╙╘╒╓╫
  0x256a, 0x2518, 0x250c, 0x2588, 0x2584, 0x258c, 0x2590, 0x2580, // D8-DF ╪┘┌█▄▌▐▀
  0x03b1, 0x00df, 0x0393, 0x03c0, 0x03a3, 0x03c3, 0x00b5, 0x03c4, // E0-E7 αßΓπΣσµτ
  0x03a6, 0x0398, 0x03a9, 0x03b4, 0x221e, 0x03c6, 0x03b5, 0x2229, // E8-EF ΦΘΩδ∞φε∩
  0x2261, 0x00b1, 0x2265, 0x2264, 0x2320, 0x2321, 0x00f7, 0x2248, // F0-F7 ≡±≥≤⌠⌡÷≈
  0x00b0, 0x2219, 0x00b7, 0x221a, 0x207f, 0x00b2, 0x25a0, 0x00a0, // F8-FF °∙·√ⁿ²■nbsp
]

function buildTable(): readonly string[] {
  const table: string[] = []
  for (const cp of LOW_GLYPHS) table.push(String.fromCodePoint(cp))
  for (let b = 0x20; b <= 0x7e; b++) table.push(String.fromCharCode(b))
  table.push('⌂') // 7F ⌂
  for (const cp of HIGH_GLYPHS) table.push(String.fromCodePoint(cp))
  return Object.freeze(table)
}

/** CP437_TO_UNICODE[byte] is the Unicode glyph for that byte. 256 entries, injective. */
export const CP437_TO_UNICODE: readonly string[] = buildTable()

/**
 * Extra Unicode characters accepted on input because they are commonly typed
 * or pasted for a CP437 glyph. They never appear in output, so the table stays
 * injective.
 */
const INPUT_ALIASES: ReadonlyArray<readonly [number, number]> = [
  [0x03b2, 0xe1], // β GREEK SMALL BETA -> ß (CP437 E1 doubles as beta)
  [0x03bc, 0xe6], // μ GREEK SMALL MU -> µ
  [0x2126, 0xea], // Ω OHM SIGN -> Ω
  [0x2208, 0xee], // ∈ ELEMENT OF -> ε
  [0x03d5, 0xed], // ϕ GREEK PHI SYMBOL -> φ
  [0x2205, 0xed], // ∅ EMPTY SET -> φ
]

const UNICODE_TO_CP437: ReadonlyMap<number, number> = (() => {
  const m = new Map<number, number>()
  CP437_TO_UNICODE.forEach((ch, b) => m.set(ch.codePointAt(0) ?? 0, b))
  for (const [cp, b] of INPUT_ALIASES) if (!m.has(cp)) m.set(cp, b)
  return m
})()

const CR = 0x0d
/** The glyph CP437 shows for byte 0x0D. */
const CR_GLYPH = '♪'

export interface BstrToUnicodeOptions {
  /**
   * Show byte 0x0D as '\n'. Use for ZZT-OOP code, whose line separator is CR
   * only (01 §5). Byte 0x0A stays ◙ because LF is not special to ZZT.
   */
  crAsNewline?: boolean
}

/** Converts a ByteString to displayable Unicode. Lossless (see unicodeToBstr). */
export function bstrToUnicode(s: ByteString, opts: BstrToUnicodeOptions = {}): string {
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const b = s.charCodeAt(i)
    if (b === CR && opts.crAsNewline) out += '\n'
    else out += b <= 0xff ? CP437_TO_UNICODE[b] : '�'
  }
  return out
}

export interface UnicodeToBstrOptions {
  /**
   * Accept line breaks ('\n', '\r' or '\r\n') and store each as a single 0x0D,
   * ZZT-OOP's line separator (01 §5). In this mode the ♪ glyph (which is how
   * CP437 shows byte 0x0D) is reported as unmappable, because storing it would
   * silently become a line break.
   * Without this option every line break is unmappable.
   */
  newlineAsCr?: boolean
  /** What to store for an unmappable character. Default '?'. Use '' to drop it. */
  replacement?: ByteString
}

export interface UnicodeToBstrResult {
  value: ByteString
  /**
   * Distinct characters (in order of first appearance) that have no CP437
   * byte. This includes ASCII control characters such as tab, which are never
   * converted silently: ZZT has no tab stops, and bytes 0x01-0x1F are glyphs.
   */
  unmappable: string[]
}

/** Converts Unicode text to a ByteString, reporting every character that cannot be stored. */
export function unicodeToBstr(s: string, opts: UnicodeToBstrOptions = {}): UnicodeToBstrResult {
  const replacement = opts.replacement ?? '?'
  const unmappable: string[] = []
  const seen = new Set<string>()
  const report = (ch: string): void => {
    if (!seen.has(ch)) {
      seen.add(ch)
      unmappable.push(ch)
    }
  }
  let out = ''
  const chars = Array.from(s)
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i] ?? ''
    if (ch === '\n' || ch === '\r') {
      if (opts.newlineAsCr) {
        if (ch === '\r' && chars[i + 1] === '\n') i++
        out += '\r'
      } else {
        report(ch)
        out += replacement
      }
      continue
    }
    if (opts.newlineAsCr && ch === CR_GLYPH) {
      report(ch)
      out += replacement
      continue
    }
    const cp = ch.codePointAt(0) ?? 0
    // C0 controls and DEL typed as characters (tab, form feed, ...) are not glyphs.
    const b = cp < 0x20 || cp === 0x7f ? undefined : UNICODE_TO_CP437.get(cp)
    if (b === undefined) {
      report(ch)
      out += replacement
    } else {
      out += String.fromCharCode(b)
    }
  }
  return { value: out, unmappable }
}

/** The CP437 byte for one Unicode character (glyph table plus input aliases), or undefined. */
export function unicodeCharToCp437(ch: string): number | undefined {
  const cp = ch.codePointAt(0)
  if (cp === undefined || cp < 0x20 || cp === 0x7f) return undefined
  if (String.fromCodePoint(cp) !== ch) return undefined
  return UNICODE_TO_CP437.get(cp)
}
