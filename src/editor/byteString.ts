/**
 * Program text <-> ByteString (CP437 bytes, CR line ends), without any
 * CodeMirror dependency: the inspector, validation and code-text helpers use
 * these in the entry chunk while CodeMirror loads with the Code panel
 * (BUILD-PLAN §7, Stage 4). zztOop.ts re-exports them.
 */

import type { ByteString } from '../core/model'
import { bstrToUnicode, unicodeCharToCp437 } from '../core/cp437'

/** A character of the editor text that has no CP437 byte. */
export interface UnmappableChar {
  /** The character (a surrogate pair counts as one character). */
  readonly char: string
  /** Offsets in the text (UTF-16 code units). */
  readonly from: number
  readonly to: number
}

export interface ToByteStringResult {
  /** The program bytes. Unmappable characters are stored as '?' (one per UTF-16 code unit). */
  readonly code: ByteString
  readonly unmappable: readonly UnmappableChar[]
}

/** The editor text for a program: CP437 glyphs, CR shown as a line break (offsets map 1:1). */
export function fromByteString(code: ByteString): string {
  return bstrToUnicode(code, { crAsNewline: true })
}

/**
 * Encodes editor text back to program bytes: '\n' (and a lone '\r') become
 * CR, every other character its CP437 byte (graphic table plus the input
 * aliases of cp437.ts). The mapping is one byte per UTF-16 code unit, so
 * offsets in the result equal offsets in the text; characters with no byte
 * (tab, control characters, '♪' which is CR's glyph, characters outside
 * CP437) are reported and stored as '?'. CodeMirror documents never contain
 * '\r'; for other text, normalise line breaks first.
 */
export function toByteString(text: string): ToByteStringResult {
  const unmappable: UnmappableChar[] = []
  let code = ''
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i)
    if (unit === 0x0a || unit === 0x0d) {
      code += '\r'
      continue
    }
    const isHigh = unit >= 0xd800 && unit <= 0xdbff && i + 1 < text.length
    const ch = isHigh ? text.slice(i, i + 2) : text[i] ?? ''
    const b = ch === '♪' ? undefined : unicodeCharToCp437(ch)
    if (b === undefined) {
      unmappable.push({ char: ch, from: i, to: i + ch.length })
      code += '?'.repeat(ch.length)
      i += ch.length - 1
      continue
    }
    code += String.fromCharCode(b)
  }
  return { code, unmappable }
}
