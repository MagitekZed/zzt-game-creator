/**
 * Little-endian byte reading/writing and ByteString conversion.
 *
 * ZZT 3.2 was built with Turbo Pascal 5.5 for the 8086: every multi-byte
 * integer is little-endian, `integer` is a signed 16-bit value and `byte`,
 * `char` and `boolean` are one byte (docs/research/01-file-format.md §0.2).
 * Range checking is off in the engine, so writes wrap like the engine's own
 * arithmetic: `i16` and `u16` keep the low 16 bits, `u8` the low 8 bits.
 */

import type { ByteString } from './model'
import { FormatError } from './format/errors'

const FROM_CHAR_CODE_CHUNK = 0x2000

/** Converts raw bytes to a ByteString (one UTF-16 code unit per byte, value 0..255). */
export function bytesToBStr(u8: Uint8Array): ByteString {
  let out = ''
  for (let i = 0; i < u8.length; i += FROM_CHAR_CODE_CHUNK) {
    out += String.fromCharCode(...u8.subarray(i, i + FROM_CHAR_CODE_CHUNK))
  }
  return out
}

/**
 * Converts a ByteString back to bytes. Throws a RangeError if a code unit is
 * above 0xFF, because that means Unicode text was stored where CP437 bytes
 * belong (use cp437.ts unicodeToBstr at the UI boundary).
 */
export function bstrToBytes(s: ByteString): Uint8Array {
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c > 0xff) {
      throw new RangeError(
        `Not a ByteString: code unit U+${c.toString(16).toUpperCase().padStart(4, '0')} at index ${i} is above 0xFF`,
      )
    }
    out[i] = c
  }
  return out
}

/** True when every code unit of `s` is 0..255. */
export function isByteString(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 0xff) return false
  return true
}

// ---------------------------------------------------------------------------
// Random-access helpers (no bounds checks beyond what Uint8Array gives: reads
// past the end return 0, writes past the end are ignored).
// ---------------------------------------------------------------------------

export function readU8(bytes: Uint8Array, offset: number): number {
  return bytes[offset] ?? 0
}

export function readU16(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8)
}

export function readI16(bytes: Uint8Array, offset: number): number {
  const v = readU16(bytes, offset)
  return v >= 0x8000 ? v - 0x10000 : v
}

export function writeU8(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff
}

/** Writes the low 16 bits of `value` little-endian (so it serves both int16 and word fields). */
export function writeU16(bytes: Uint8Array, offset: number, value: number): void {
  const v = value & 0xffff
  bytes[offset] = v & 0xff
  bytes[offset + 1] = v >>> 8
}

export const writeI16 = writeU16

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

// ---------------------------------------------------------------------------
// Sequential reader / writer
// ---------------------------------------------------------------------------

/**
 * Sequential little-endian reader. Every read checks the remaining length and
 * throws a FormatError (code 'truncated') naming the offset instead of
 * returning garbage. Callers that must never fail (the world parser) check
 * `remaining` first.
 */
export class ByteReader {
  private readonly buf: Uint8Array
  private pos: number

  constructor(buf: Uint8Array, offset = 0) {
    this.buf = buf
    this.pos = 0
    this.offset = offset
  }

  get offset(): number {
    return this.pos
  }

  set offset(value: number) {
    if (!Number.isInteger(value) || value < 0 || value > this.buf.length) {
      throw new FormatError('truncated', `Cannot seek to offset ${value}: data is ${this.buf.length} bytes long`)
    }
    this.pos = value
  }

  get length(): number {
    return this.buf.length
  }

  get remaining(): number {
    return this.buf.length - this.pos
  }

  private need(n: number, what: string): void {
    if (n < 0 || this.remaining < n) {
      throw new FormatError(
        'truncated',
        `Unexpected end of data at offset ${this.pos} while reading ${what}: needed ${n} byte(s), ${this.remaining} left`,
      )
    }
  }

  u8(what = 'a byte'): number {
    this.need(1, what)
    return this.buf[this.pos++] ?? 0
  }

  u16(what = 'a word'): number {
    this.need(2, what)
    const v = readU16(this.buf, this.pos)
    this.pos += 2
    return v
  }

  i16(what = 'an integer'): number {
    this.need(2, what)
    const v = readI16(this.buf, this.pos)
    this.pos += 2
    return v
  }

  /** Returns a copy of the next `n` bytes. */
  bytes(n: number, what = `${n} bytes`): Uint8Array {
    this.need(n, what)
    const out = this.buf.slice(this.pos, this.pos + n)
    this.pos += n
    return out
  }

  /** Returns a copy of everything from the current offset to the end. */
  rest(): Uint8Array {
    const out = this.buf.slice(this.pos)
    this.pos = this.buf.length
    return out
  }

  skip(n: number, what = `${n} bytes`): void {
    this.need(n, what)
    this.pos += n
  }
}

/** Growable little-endian writer. */
export class ByteWriter {
  private buf: Uint8Array
  private len = 0

  constructor(initialCapacity = 1024) {
    this.buf = new Uint8Array(Math.max(16, initialCapacity))
  }

  get length(): number {
    return this.len
  }

  private ensure(extra: number): void {
    const needed = this.len + extra
    if (needed <= this.buf.length) return
    let cap = this.buf.length * 2
    while (cap < needed) cap *= 2
    const next = new Uint8Array(cap)
    next.set(this.buf.subarray(0, this.len))
    this.buf = next
  }

  u8(value: number): this {
    this.ensure(1)
    this.buf[this.len++] = value & 0xff
    return this
  }

  /** Writes the low 16 bits of `value` (two's complement for negative int16 values). */
  i16(value: number): this {
    this.ensure(2)
    writeU16(this.buf, this.len, value)
    this.len += 2
    return this
  }

  u16(value: number): this {
    return this.i16(value)
  }

  bytes(data: Uint8Array): this {
    this.ensure(data.length)
    this.buf.set(data, this.len)
    this.len += data.length
    return this
  }

  zeros(n: number): this {
    this.ensure(n)
    this.buf.fill(0, this.len, this.len + n)
    this.len += n
    return this
  }

  /** A copy of the bytes written so far. */
  toUint8Array(): Uint8Array {
    return this.buf.slice(0, this.len)
  }
}
