/**
 * Turbo Pascal `string[N]` fields: N+1 bytes, a length byte then N characters
 * whose tail after the length is undefined junk that ZZT writes back
 * unchanged (docs/research/01-file-format.md §0.3). ZZT never validates the
 * length byte, so a value above N must be representable on read.
 */

import type { ByteString } from '../model'
import { bstrToBytes, bytesToBStr } from '../bytes'

export interface DecodedPString {
  /** The characters inside the field: min(L, N) of them (fewer if the bytes are truncated). */
  value: ByteString
  /** The raw length byte L. */
  length: number
  /** L > N: ZZT would read past the field (01 §6.1). */
  overCapacity: boolean
}

/** Reads a string[capacity] at `offset`. Never throws; missing bytes read as absent. */
export function decodePString(bytes: Uint8Array, offset: number, capacity: number): DecodedPString {
  const length = bytes[offset] ?? 0
  const n = Math.min(length, capacity)
  const start = offset + 1
  const end = Math.min(start + n, bytes.length, offset + 1 + capacity)
  return {
    value: start < end ? bytesToBStr(bytes.subarray(start, end)) : '',
    length,
    overCapacity: length > capacity,
  }
}

/**
 * Writes `value` as a fresh string[capacity]: length byte, characters, zeroed
 * tail (01 §0.3 writer recommendation). Values longer than the capacity are
 * cut to the capacity, because a writer must keep L <= N (01 §0.3).
 */
export function encodePString(target: Uint8Array, offset: number, capacity: number, value: ByteString): void {
  const bytes = bstrToBytes(value.length > capacity ? value.slice(0, capacity) : value)
  target[offset] = bytes.length
  target.set(bytes, offset + 1)
  target.fill(0, offset + 1 + bytes.length, offset + 1 + capacity)
}

/**
 * Preserve-mode overlay (01 §10.1): `target` already holds the original field
 * bytes. If they decode to `value`, they are left untouched (keeping the junk
 * tail and even an over-capacity length byte); otherwise the field is
 * rewritten with encodePString.
 */
export function patchPString(target: Uint8Array, offset: number, capacity: number, value: ByteString): void {
  if (decodePString(target, offset, capacity).value === value) return
  encodePString(target, offset, capacity, value)
}
