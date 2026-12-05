/**
 * Board tile RLE, exactly as ZZT 3.2 writes and reads it.
 *
 * Triples are (Count, Element, Color), in row-major order (x 1..60 fastest,
 * then y 1..25), covering the 1500 stored tiles (docs/research/01-file-format.md
 * §4.3-§4.4). The edge ring is never stored.
 */

import { BOARD_TILES } from '../model'
import { bytesEqual } from '../bytes'
import { ISSUE } from './errors'
import type { FormatIssue } from './errors'

/** Largest count ZZT's encoder writes (`rle.Count < 255` in BoardClose). */
export const RLE_MAX_RUN = 255

/**
 * Canonical encoder, a transcription of GAME.PAS › BoardClose:
 * greedy maximal runs of identical (Element, Color), capped at 255, crossing
 * row boundaries freely, never Count 0, closing at tile 1500.
 * Missing array entries read as 0; values are taken modulo 256.
 */
export function encodeRle(elements: ArrayLike<number>, colors: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(BOARD_TILES * 3)
  let n = 0
  let count = 1
  let el = (elements[0] ?? 0) & 0xff
  let co = (colors[0] ?? 0) & 0xff
  for (let i = 1; i <= BOARD_TILES; i++) {
    // `iy <= BOARD_HEIGHT` in BoardClose: the tile after the last one never extends a run.
    const e = i < BOARD_TILES ? (elements[i] ?? 0) & 0xff : -1
    const c = i < BOARD_TILES ? (colors[i] ?? 0) & 0xff : -1
    if (e === el && c === co && count < RLE_MAX_RUN) {
      count++
    } else {
      out[n++] = count
      out[n++] = el
      out[n++] = co
      el = e
      co = c
      count = 1
    }
  }
  return out.slice(0, n)
}

/** Number of runs the canonical encoder produces (encodeRle(...).length / 3) without allocating. */
export function canonicalRunCount(elements: ArrayLike<number>, colors: ArrayLike<number>): number {
  let runs = 0
  let count = 1
  let el = (elements[0] ?? 0) & 0xff
  let co = (colors[0] ?? 0) & 0xff
  for (let i = 1; i <= BOARD_TILES; i++) {
    const e = i < BOARD_TILES ? (elements[i] ?? 0) & 0xff : -1
    const c = i < BOARD_TILES ? (colors[i] ?? 0) & 0xff : -1
    if (e === el && c === co && count < RLE_MAX_RUN) {
      count++
    } else {
      runs++
      el = e
      co = c
      count = 1
    }
  }
  return runs
}

export interface RleDecodeResult {
  /** 1500 element IDs, row-major. Tiles not reached (truncated data) are 0. */
  elements: Uint8Array
  /** 1500 colour bytes, same indexing. */
  colors: Uint8Array
  /** Offset just past the last triple read. */
  end: number
  /** Number of triples read. */
  runs: number
  /** Tiles placed: 1500 unless the data ran out. */
  tiles: number
  /** The data ended before 1500 tiles were covered. */
  truncated: boolean
  /** Number of triples with Count 0 (each places 256 tiles). */
  zeroCountRuns: number
  /** Tiles of the last run beyond tile 1500 (ignored by the engine). */
  overshoot: number
  /** The bytes read equal ZZT's own encoding of the decoded tiles. */
  canonical: boolean
  issues: FormatIssue[]
}

/**
 * Decoder, a transcription of GAME.PAS › BoardOpen:
 *
 *   rle.Count := 0;
 *   repeat
 *     if rle.Count <= 0 then read 3 bytes into rle;
 *     Board.Tiles[ix][iy] := rle.Tile; advance;
 *     rle.Count := rle.Count - 1;      { byte arithmetic: 0 - 1 = 255 }
 *   until iy > BOARD_HEIGHT;
 *
 * So Count 0 means 256 tiles, a last run that overshoots tile 1500 is cut
 * short (the read pointer is already past it), and too few tiles make the
 * decoder consume whatever bytes follow. Unlike the engine, this decoder
 * stops at the end of `bytes` and reports `truncated` instead of reading
 * other memory. Never throws.
 */
export function decodeRle(bytes: Uint8Array, offset = 0): RleDecodeResult {
  const elements = new Uint8Array(BOARD_TILES)
  const colors = new Uint8Array(BOARD_TILES)
  const start = Math.max(0, offset)
  let pos = start
  let tile = 0
  let runs = 0
  let zeroCountRuns = 0
  let truncated = false
  let count = 0
  let el = 0
  let co = 0
  while (tile < BOARD_TILES) {
    if (count <= 0) {
      if (pos + 3 > bytes.length) {
        truncated = true
        break
      }
      count = bytes[pos] ?? 0
      el = bytes[pos + 1] ?? 0
      co = bytes[pos + 2] ?? 0
      pos += 3
      runs++
      if (count === 0) zeroCountRuns++
    }
    elements[tile] = el
    colors[tile] = co
    tile++
    count = (count - 1) & 0xff
  }
  const overshoot = truncated ? 0 : count
  const canonical =
    !truncated &&
    zeroCountRuns === 0 &&
    overshoot === 0 &&
    bytesEqual(bytes.subarray(start, pos), encodeRle(elements, colors))

  const issues: FormatIssue[] = []
  if (zeroCountRuns > 0) {
    issues.push({
      severity: 'info',
      code: ISSUE.RLE_COUNT_ZERO,
      message:
        `${zeroCountRuns} tile run(s) have Count 0, which ZZT reads as 256 tiles (BoardOpen's byte counter wraps). ` +
        `ZZT never writes Count 0 and some old tools crash on it; clean export re-encodes the tiles.`,
    })
  }
  if (overshoot > 0) {
    issues.push({
      severity: 'warning',
      code: ISSUE.RLE_OVERSHOOT,
      message:
        `The last tile run extends ${overshoot} tile(s) past tile 1500; ZZT's BoardOpen ignores the excess. ` +
        `Clean export re-encodes the tiles.`,
    })
  }
  if (truncated) {
    issues.push({
      severity: 'error',
      code: ISSUE.RLE_TRUNCATED,
      message: `The tile data ends after ${tile} of 1500 tiles; ZZT would read whatever bytes follow as tiles.`,
    })
  }
  if (!truncated && !canonical && zeroCountRuns === 0 && overshoot === 0) {
    issues.push({
      severity: 'info',
      code: ISSUE.RLE_NONCANONICAL,
      message:
        'The tile runs are valid but not split the way ZZT itself writes them (for example a run cut short). ' +
        'Preserve mode keeps these bytes; clean export uses ZZT\'s encoding.',
    })
  }
  return {
    elements,
    colors,
    end: pos,
    runs,
    tiles: tile,
    truncated,
    zeroCountRuns,
    overshoot,
    canonical,
    issues,
  }
}
