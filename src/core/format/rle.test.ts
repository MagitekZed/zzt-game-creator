import { describe, expect, it } from 'vitest'
import { BOARD_TILES } from '../model'
import { ISSUE } from './errors'
import { canonicalRunCount, decodeRle, encodeRle } from './rle'
import { DEFAULT_RLE, makeRng, rleBytes } from './testUtils'

function grid(fill: (i: number) => [number, number]): { elements: Uint8Array; colors: Uint8Array } {
  const elements = new Uint8Array(BOARD_TILES)
  const colors = new Uint8Array(BOARD_TILES)
  for (let i = 0; i < BOARD_TILES; i++) {
    const [e, c] = fill(i)
    elements[i] = e
    colors[i] = c
  }
  return { elements, colors }
}

function triples(bytes: Uint8Array): number[][] {
  const out: number[][] = []
  for (let i = 0; i < bytes.length; i += 3) out.push([bytes[i] ?? -1, bytes[i + 1] ?? -1, bytes[i + 2] ?? -1])
  return out
}

describe('encodeRle (GAME.PAS › BoardClose)', () => {
  it('encodes the 01 §11 board: 255, 255, 179, player, 255, 255, 255, 45', () => {
    const player = (12 - 1) * 60 + (30 - 1)
    const g = grid((i) => (i === player ? [4, 0x1f] : [0, 0]))
    expect(triples(encodeRle(g.elements, g.colors))).toEqual(DEFAULT_RLE)
  })

  it('caps runs at 255, crosses rows, never writes Count 0, and ends at tile 1500', () => {
    const g = grid(() => [22, 0x0e])
    const out = triples(encodeRle(g.elements, g.colors))
    // 1500 = 5 x 255 + 225: the minimum of 6 runs (01 §4.10).
    expect(out).toEqual([
      [255, 22, 14],
      [255, 22, 14],
      [255, 22, 14],
      [255, 22, 14],
      [255, 22, 14],
      [225, 22, 14],
    ])
  })

  it('splits runs when either the element or the colour differs (01 §4.3 step 2)', () => {
    const g = grid((i) => (i < 750 ? [0, 0] : [0, 7]))
    expect(triples(encodeRle(g.elements, g.colors))).toEqual([
      [255, 0, 0],
      [255, 0, 0],
      [240, 0, 0],
      [255, 0, 7],
      [255, 0, 7],
      [240, 0, 7],
    ])
  })

  it('writes 1500 runs (4500 bytes) for a checkerboard', () => {
    const g = grid((i) => [i % 2, 0])
    const out = encodeRle(g.elements, g.colors)
    expect(out.length).toBe(4500)
    expect(canonicalRunCount(g.elements, g.colors)).toBe(1500)
  })
})

describe('decodeRle (GAME.PAS › BoardOpen)', () => {
  it('decodes canonical data with no issues', () => {
    const r = decodeRle(Uint8Array.from(rleBytes(DEFAULT_RLE)))
    expect(r.truncated).toBe(false)
    expect(r.end).toBe(24)
    expect(r.runs).toBe(8)
    expect(r.canonical).toBe(true)
    expect(r.issues).toEqual([])
    expect(r.elements[689]).toBe(4)
    expect(r.colors[689]).toBe(0x1f)
  })

  it('reads Count 0 as 256 tiles (byte wrap-around, 01 §4.4)', () => {
    // 5 x 256 + 220 = 1500
    const bytes = Uint8Array.from([0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 3, 4, 220, 5, 6])
    const r = decodeRle(bytes)
    expect(r.truncated).toBe(false)
    expect(r.zeroCountRuns).toBe(5)
    expect(r.elements[255]).toBe(1)
    expect(r.elements[1024]).toBe(3)
    expect(r.elements[1279]).toBe(3)
    expect(r.elements[1280]).toBe(5)
    expect(r.issues.map((i) => i.code)).toEqual([ISSUE.RLE_COUNT_ZERO])
    expect(r.canonical).toBe(false)
  })

  it('tolerates an overshooting last run and stops reading after it', () => {
    // 1400 + 200: the last run overshoots by 100; the byte after it is not read.
    const bytes = Uint8Array.from([255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0, 125, 0, 0, 200, 7, 7, 0xaa])
    const r = decodeRle(bytes)
    expect(r.truncated).toBe(false)
    expect(r.overshoot).toBe(100)
    expect(r.end).toBe(21)
    expect(r.elements[1499]).toBe(7)
    expect(r.issues.map((i) => i.code)).toEqual([ISSUE.RLE_OVERSHOOT])
  })

  it('accepts split runs (valid but non-canonical) and reports them as info', () => {
    const split: Array<[number, number, number]> = [[100, 0, 0], [155, 0, 0], ...DEFAULT_RLE.slice(1)]
    const r = decodeRle(Uint8Array.from(rleBytes(split)))
    expect(r.truncated).toBe(false)
    expect(r.canonical).toBe(false)
    expect(r.issues.map((i) => [i.code, i.severity])).toEqual([[ISSUE.RLE_NONCANONICAL, 'info']])
    const canonical = decodeRle(Uint8Array.from(rleBytes(DEFAULT_RLE)))
    expect(Array.from(r.elements)).toEqual(Array.from(canonical.elements))
  })

  it('reports truncated data without throwing and keeps the tiles decoded so far', () => {
    const r = decodeRle(Uint8Array.from([255, 9, 1, 10, 3]))
    expect(r.truncated).toBe(true)
    expect(r.tiles).toBe(255)
    expect(r.end).toBe(3)
    expect(r.elements[254]).toBe(9)
    expect(r.elements[255]).toBe(0)
    expect(r.issues.map((i) => i.code)).toEqual([ISSUE.RLE_TRUNCATED])
    expect(decodeRle(new Uint8Array(0)).truncated).toBe(true)
  })

  it('starts at the given offset', () => {
    const bytes = Uint8Array.from([0xde, 0xad, ...rleBytes(DEFAULT_RLE), 0xff])
    const r = decodeRle(bytes, 2)
    expect(r.end).toBe(26)
    expect(r.canonical).toBe(true)
  })
})

describe('encodeRle / decodeRle round trip', () => {
  it('decode(encode(tiles)) = tiles and encode is canonical, for random grids', () => {
    const rng = makeRng(437)
    for (let round = 0; round < 200; round++) {
      const palette = Array.from({ length: rng.int(1, 6) }, () => [rng.int(0, 255), rng.int(0, 255)] as const)
      const elements = new Uint8Array(BOARD_TILES)
      const colors = new Uint8Array(BOARD_TILES)
      let i = 0
      while (i < BOARD_TILES) {
        const [e, c] = rng.pick(palette)
        const len = rng.chance(0.2) ? rng.int(200, 700) : rng.int(1, 30)
        for (let k = 0; k < len && i < BOARD_TILES; k++, i++) {
          elements[i] = e
          colors[i] = c
        }
      }
      const enc = encodeRle(elements, colors)
      expect(enc.length).toBe(3 * canonicalRunCount(elements, colors))
      const dec = decodeRle(enc)
      expect(dec.truncated).toBe(false)
      expect(dec.canonical).toBe(true)
      expect(dec.end).toBe(enc.length)
      expect(dec.issues).toEqual([])
      expect(Array.from(dec.elements)).toEqual(Array.from(elements))
      expect(Array.from(dec.colors)).toEqual(Array.from(colors))
      for (let r = 0; r < enc.length; r += 3) {
        expect(enc[r]).toBeGreaterThanOrEqual(1)
        expect(enc[r]).toBeLessThanOrEqual(255)
      }
    }
  })
})
