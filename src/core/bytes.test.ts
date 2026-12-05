import { describe, expect, it } from 'vitest'
import {
  ByteReader,
  ByteWriter,
  bstrToBytes,
  bytesEqual,
  bytesToBStr,
  isByteString,
  readI16,
  readU16,
  writeI16,
} from './bytes'
import { FormatError } from './format/errors'

describe('ByteString conversion', () => {
  it('round-trips all 256 byte values', () => {
    const all = Uint8Array.from({ length: 256 }, (_, i) => i)
    const s = bytesToBStr(all)
    expect(s.length).toBe(256)
    for (let i = 0; i < 256; i++) expect(s.charCodeAt(i)).toBe(i)
    expect(bytesEqual(bstrToBytes(s), all)).toBe(true)
  })

  it('handles inputs larger than the fromCharCode chunk', () => {
    const big = Uint8Array.from({ length: 50_000 }, (_, i) => (i * 7) & 0xff)
    expect(bytesEqual(bstrToBytes(bytesToBStr(big)), big)).toBe(true)
  })

  it('refuses Unicode text where bytes belong', () => {
    expect(() => bstrToBytes('café')).not.toThrow() // U+00E9 is byte 0xE9
    expect(() => bstrToBytes('☺')).toThrow(RangeError)
    expect(isByteString('abcÿ')).toBe(true)
    expect(isByteString('⌂')).toBe(false)
  })
})

describe('ByteReader (little-endian, Turbo Pascal integer = signed 16-bit, 01 §0.2)', () => {
  it('reads u8, u16, i16 little-endian', () => {
    // 64 00 = Health 100 in DEMO.ZZT (01 §0.2); FF FF = -1 (the format marker).
    const r = new ByteReader(Uint8Array.from([0x64, 0x00, 0xff, 0xff, 0x00, 0x80, 0x07]))
    expect(r.u16()).toBe(100)
    expect(r.i16()).toBe(-1)
    expect(r.offset).toBe(4)
    expect(r.i16()).toBe(-32768)
    expect(r.remaining).toBe(1)
    expect(r.u8()).toBe(7)
    expect(r.remaining).toBe(0)
  })

  it('returns copies from bytes() and rest()', () => {
    const src = Uint8Array.from([1, 2, 3, 4])
    const r = new ByteReader(src, 1)
    const b = r.bytes(2)
    b[0] = 99
    expect(src[1]).toBe(2)
    expect(Array.from(r.rest())).toEqual([4])
  })

  it('throws a FormatError naming the offset on truncation, never garbage', () => {
    const r = new ByteReader(Uint8Array.from([1]))
    expect(() => r.i16('StatCount')).toThrow(FormatError)
    try {
      r.i16('StatCount')
    } catch (e) {
      expect(e).toBeInstanceOf(FormatError)
      expect((e as FormatError).code).toBe('truncated')
      expect((e as FormatError).message).toMatch(/offset 0.*StatCount/)
    }
    expect(() => r.bytes(5)).toThrow(FormatError)
    expect(() => {
      r.offset = 9
    }).toThrow(FormatError)
  })
})

describe('ByteWriter', () => {
  it('writes little-endian and wraps like the engine (range checks off)', () => {
    const w = new ByteWriter(1)
    w.u8(0x1ff).i16(-1).u16(0x1234).i16(40000).bytes(Uint8Array.from([9, 8])).zeros(2)
    expect(Array.from(w.toUint8Array())).toEqual([0xff, 0xff, 0xff, 0x34, 0x12, 0x40, 0x9c, 9, 8, 0, 0])
    expect(w.length).toBe(11)
  })

  it('grows past its initial capacity', () => {
    const w = new ByteWriter(16)
    for (let i = 0; i < 1000; i++) w.u8(i)
    const out = w.toUint8Array()
    expect(out.length).toBe(1000)
    expect(out[999]).toBe(999 & 0xff)
  })
})

describe('random-access helpers', () => {
  it('read and write int16 fields', () => {
    const b = new Uint8Array(4)
    writeI16(b, 1, -2)
    expect(Array.from(b)).toEqual([0, 0xfe, 0xff, 0])
    expect(readI16(b, 1)).toBe(-2)
    expect(readU16(b, 1)).toBe(0xfffe)
    expect(readU16(b, 3)).toBe(0) // past the end reads as 0
  })
})
