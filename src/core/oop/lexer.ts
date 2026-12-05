/**
 * ZZT-OOP lexical primitives, transcribed from OOP.PAS (docs/research/03-zzt-oop.md §1).
 *
 * Every reader works on the whole program ByteString with absolute byte
 * offsets, exactly like the engine's `position` variable. Words never cross a
 * CR, because CR is neither a space nor a word character, so line-local
 * analysis built on these readers is exact.
 *
 * One deliberate simplification: at the very end of the data the engine's
 * `OopReadChar` does not advance, and `OopReadWord` then still steps back one
 * byte (03 §1.3 item 5, Q30). That quirk only matters for programs that do not
 * end in CR, which the validator reports (O-CODE-2); here end-of-data behaves
 * like a CR.
 */

import type { ByteString } from '../model'

export const CR = 0x0d
export const NUL = 0x00
export const SPACE = 0x20
export const TAB = 0x09
const CH_0 = 0x30
const CH_9 = 0x39
const CH_A = 0x41
const CH_Z = 0x5a
const CH_a = 0x61
const CH_z = 0x7a
const CH_COLON = 0x3a
const CH_UNDERSCORE = 0x5f

/** `OopWord` is `string[20]` (GAMEVARS.PAS): longer words are silently truncated (03 §1.3). */
export const OOP_WORD_MAX = 20
/** Pascal `string` limit for OopReadLineToEnd results (03 §1.5). */
export const PASCAL_STRING_MAX = 255

/** `OopReadChar`: the byte at `pos`, or NUL past either end (OOP.PAS:49). */
export function charAt(code: ByteString, pos: number): number {
  return pos >= 0 && pos < code.length ? code.charCodeAt(pos) : NUL
}

/** Turbo Pascal `UpCase`: maps only a-z (03 §1.2). */
export function upCase(c: number): number {
  return c >= CH_a && c <= CH_z ? c - 0x20 : c
}

/** Uppercases a ByteString with Turbo Pascal `UpCase` (bytes >= 0x80 unchanged). */
export function upCaseString(s: ByteString): ByteString {
  let out = ''
  for (let i = 0; i < s.length; i++) out += String.fromCharCode(upCase(s.charCodeAt(i)))
  return out
}

export function isDigit(c: number): boolean {
  return c >= CH_0 && c <= CH_9
}

export function isLetter(c: number): boolean {
  const u = upCase(c)
  return u >= CH_A && u <= CH_Z
}

/** Word characters of `OopReadWord` after UpCase: A-Z, ':', 0-9, '_' (OOP.PAS:69-70; 03 §1.2). */
export function isWordChar(c: number): boolean {
  const u = upCase(c)
  return (u >= CH_A && u <= CH_Z) || u === CH_COLON || (u >= CH_0 && u <= CH_9) || u === CH_UNDERSCORE
}

/** Characters that make `OopFindString` reject a match ("word continues"): A-Z, a-z, '_' (OOP.PAS:202; 03 §10.3). */
export function isLabelContinuation(c: number): boolean {
  const u = upCase(c)
  return (u >= CH_A && u <= CH_Z) || u === CH_UNDERSCORE
}

/** The result of one `OopReadWord`. */
export interface WordRead {
  /** `OopWord`: uppercased, at most 20 characters, '' when the first non-space byte is a digit or not a word character. */
  readonly word: string
  /** Offset of the first byte after the skipped spaces (where the word starts, or the un-read terminator). */
  readonly from: number
  /** Offset just past the last consumed word byte (the un-read terminator). Equals `from` for an empty word. */
  readonly to: number
  /** The exact bytes consumed as the word, untruncated and not uppercased. */
  readonly raw: ByteString
  /** True when `raw` is longer than 20 characters and `word` is therefore truncated. */
  readonly truncated: boolean
}

/**
 * `OopReadWord` (OOP.PAS:61-79; 03 §1.3): skip spaces only, then read
 * [A-Z0-9:_] (case-insensitive) unless the first byte is a digit. The
 * terminator is un-read, so the next read starts at `to`.
 */
export function readWord(code: ByteString, pos: number): WordRead {
  let p = pos
  while (charAt(code, p) === SPACE) p++
  const from = p
  let word = ''
  const first = upCase(charAt(code, p))
  if (!isDigit(first)) {
    while (isWordChar(charAt(code, p))) {
      if (word.length < OOP_WORD_MAX) word += String.fromCharCode(upCase(charAt(code, p)))
      p++
    }
  }
  const raw = code.slice(from, p)
  return { word, from, to: p, raw, truncated: raw.length > OOP_WORD_MAX }
}

/** The result of one `OopReadValue`. */
export interface ValueRead {
  /**
   * `OopValue`: -1 when no digit was read ("no number"), otherwise the
   * decimal value of the first 20 digits. Values above 32767 do not fit the
   * engine's 16-bit integer (behaviour UNVERIFIED, 03 §1.4).
   */
  readonly value: number
  readonly from: number
  readonly to: number
  readonly raw: ByteString
}

/** `OopReadValue` (OOP.PAS:81-105; 03 §1.4): skip spaces, read digits; no sign. */
export function readValue(code: ByteString, pos: number): ValueRead {
  let p = pos
  while (charAt(code, p) === SPACE) p++
  const from = p
  let digits = ''
  while (isDigit(charAt(code, p))) {
    if (digits.length < OOP_WORD_MAX) digits += String.fromCharCode(charAt(code, p)) // s: string[20]
    p++
  }
  return { value: digits === '' ? -1 : Number.parseInt(digits, 10), from, to: p, raw: code.slice(from, p) }
}

/** Offset of the next CR at or after `pos`, or `code.length` (the end of the current line). */
export function lineEndFrom(code: ByteString, pos: number): number {
  const i = code.indexOf('\r', pos)
  return i < 0 ? code.length : i
}

/**
 * `OopStringToWord` (OOP.PAS:334-348; 03 §1.2): keep A-Z and 0-9, upcase a-z,
 * drop everything else. Applied to element and colour names.
 */
export function oopStringToWord(input: string): string {
  let out = ''
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i)
    if ((c >= CH_A && c <= CH_Z) || (c >= CH_0 && c <= CH_9)) out += input[i]
    else if (c >= CH_a && c <= CH_z) out += String.fromCharCode(c - 0x20)
  }
  return out
}

/**
 * `OopFindString(statId, s)` (OOP.PAS:182-215; 03 §10.3): the first offset
 * `pos` in 0..DataLen where `s` matches case-insensitively and the byte after
 * the match (NUL past the end) is not A-Z, a-z or '_'; -1 if none.
 */
export function findString(code: ByteString, s: ByteString): number {
  if (s.length === 0) return 0
  const first = upCase(s.charCodeAt(0))
  const matchesAt = (pos: number): boolean => {
    for (let k = 1; k < s.length; k++) {
      if (upCase(s.charCodeAt(k)) !== upCase(charAt(code, pos + k))) return false
    }
    return !isLabelContinuation(charAt(code, pos + s.length))
  }
  if (first === CR) {
    // Fast path for label searches (every search string starts with #13): only CR offsets can match.
    for (let pos = code.indexOf('\r'); pos >= 0; pos = code.indexOf('\r', pos + 1)) if (matchesAt(pos)) return pos
    return -1
  }
  for (let pos = 0; pos <= code.length; pos++) {
    if (upCase(charAt(code, pos)) === first && matchesAt(pos)) return pos
  }
  return -1
}

/** Label search prefix for active labels (`#13':'`, OopSend) and zapped ones (`#13''''`, #RESTORE). */
export const ACTIVE_LABEL_PREFIX = '\r:'
export const ZAPPED_LABEL_PREFIX = "\r'"

/**
 * Where a send of `label` lands in a program (OopFindLabel's search, 03
 * §10.3/§10.5): 0 for `RESTART` (compared case-sensitively, before and
 * independently of the prefix, so #restore restart also yields 0,
 * OOP.PAS:289-290), otherwise the offset of the CR before the first matching
 * label, or -1.
 */
export function findLabel(code: ByteString, label: ByteString, zapped = false): number {
  if (label === 'RESTART') return 0
  return findString(code, (zapped ? ZAPPED_LABEL_PREFIX : ACTIVE_LABEL_PREFIX) + label)
}

/**
 * Whether label text (the bytes after ':' up to the end of the line) is
 * matched by a send of `label` (§10.3): case-insensitive prefix, and the byte
 * after it is not a letter or '_' (a line end accepts).
 */
export function labelTextMatches(text: ByteString, label: ByteString): boolean {
  if (label.length > text.length) return false
  for (let k = 0; k < label.length; k++) {
    if (upCase(label.charCodeAt(k)) !== upCase(text.charCodeAt(k))) return false
  }
  return !isLabelContinuation(label.length < text.length ? text.charCodeAt(label.length) : CR)
}

/** Splits a send word at its first ':' (OopFindLabel, 03 §10.2). `target` is null when there is no ':'. */
export function splitSendWord(word: ByteString): { target: ByteString | null; label: ByteString } {
  const i = word.indexOf(':')
  if (i < 0) return { target: null, label: word }
  return { target: word.slice(0, i), label: word.slice(i + 1) }
}

/** The `@` name of a program (§12, OopIterateStat): '' when byte 0 is '@' but the word is empty; null without '@'. */
export function programName(code: ByteString): string | null {
  if (charAt(code, 0) !== 0x40) return null
  return readWord(code, 1).word
}
