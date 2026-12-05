/**
 * Program bytes ↔ editor text (UI-SPEC §11.2, §25.8).
 *
 * The editor shows the program decoded by src/editor `fromByteString`: one
 * UTF-16 unit per CP437 byte, CR shown as a line break, 0x01–0x1F / 0x7F as
 * their CP437 glyphs, LF as ◙, NUL as ␀, tab as ○ (the chips extension draws
 * those three as atomic chips). Offsets in the text equal byte offsets.
 *
 * ZZT ends every line with CR, the last one included. The editor therefore
 * hides the program's final CR (a trailing line break is implied) and adds it
 * back when it stores the text: `textToCode(codeToText(c))` is `c` for every
 * program that ends with CR, and a program without a final CR gets one only
 * when the author edits it (the O-CODE-2 tidy-up, applied to touched data).
 * An empty editor is an empty program.
 */

import type { ByteString } from '../../core/model'
import { CP437_TO_UNICODE } from '../../core/cp437'
import { fromByteString, toByteString } from '../../editor/byteString'
import type { UnmappableChar } from '../../editor/byteString'

/** The editor text for a stored program. */
export function codeToText(code: ByteString): string {
  if (code === '') return ''
  return fromByteString(code.endsWith('\r') ? code.slice(0, -1) : code)
}

export interface TextToCodeResult {
  readonly code: ByteString
  readonly unmappable: readonly UnmappableChar[]
}

/** The program bytes for editor text: '' when empty, otherwise the bytes plus a final CR. */
export function textToCode(text: string): TextToCodeResult {
  if (text === '') return { code: '', unmappable: [] }
  const r = toByteString(text)
  return { code: `${r.code}\r`, unmappable: r.unmappable }
}

/** True when the stored program ends with CR (or is empty): the status line's "CR ✓". */
export function hasFinalCr(code: ByteString): boolean {
  return code === '' || code.endsWith('\r')
}

/** The glyphs the editor uses for LF, NUL and tab bytes. */
export const LF_GLYPH = CP437_TO_UNICODE[0x0a] as string
export const NUL_GLYPH = CP437_TO_UNICODE[0x00] as string
export const TAB_GLYPH = CP437_TO_UNICODE[0x09] as string

export type InputNotice = 'tab' | 'nul' | 'lf' | 'control'

/** Characters typed or pasted that the editor converts (see convertInput). */
export const CONVERTIBLE_INPUT = /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f␀◙]/

/**
 * Converts typed or pasted text so it never creates bytes that break a
 * program (§11.2): LF (as ◙) becomes a line break, NUL (U+0000 or ␀) is
 * dropped, a tab becomes a space, and other control characters become the
 * CP437 glyph of the same byte. Returns the text and what was converted.
 */
export function convertInput(text: string): { text: string; notices: InputNotice[] } {
  if (!CONVERTIBLE_INPUT.test(text)) return { text, notices: [] }
  const notices = new Set<InputNotice>()
  let out = ''
  for (const ch of text) {
    const c = ch.charCodeAt(0)
    if (ch === '\n') out += ch
    else if (ch === LF_GLYPH) {
      out += '\n'
      notices.add('lf')
    } else if (c === 0 || ch === NUL_GLYPH) notices.add('nul')
    else if (c === 9) {
      out += ' '
      notices.add('tab')
    } else if (c < 0x20 || c === 0x7f) {
      out += CP437_TO_UNICODE[c] ?? '?'
      notices.add('control')
    } else out += ch
  }
  return { text: out, notices: [...notices] }
}

/** Plain-language toast text for converted input. */
export function noticeText(notices: readonly InputNotice[]): string {
  const parts: string[] = []
  if (notices.includes('lf')) parts.push('LF line breaks became ZZT line breaks (CR)')
  if (notices.includes('nul')) parts.push('NUL characters were removed (they end a ZZT program)')
  if (notices.includes('tab')) parts.push('tabs became spaces (ZZT-OOP only separates words with spaces)')
  if (notices.includes('control')) parts.push('control characters became their CP437 symbols')
  if (parts.length === 0) return ''
  const s = parts.join('; ')
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}.`
}

/** Bytes of the program the text would store (the code-size counter). */
export function codeByteLength(text: string): number {
  return text === '' ? 0 : text.length + 1
}
