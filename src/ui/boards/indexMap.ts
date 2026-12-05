/**
 * Board index bookkeeping for board operations (UI-SPEC §13.2): core ops
 * (addBoard, deleteBoard, moveBoard) renumber every reference inside the
 * world; these pure helpers renumber the editor-side records that are keyed
 * by board index (doc.meta.atlasPositions, doc.meta.cursorByBoard) and tell
 * the UI where the board the user was looking at ended up.
 */

import type { EditorMeta } from '../../state/types'

/** Old board index → new board index, or null when the board is gone. */
export type IndexMap = (oldIndex: number) => number | null

/** A board was inserted at `at`: indices >= at move up by one. */
export function insertMap(at: number): IndexMap {
  return (v) => (v >= at ? v + 1 : v)
}

/** Board `index` was deleted: it maps to null, later boards move down by one. */
export function deleteMap(index: number): IndexMap {
  return (v) => (v === index ? null : v > index ? v - 1 : v)
}

/** Board `from` moved to position `to` (core moveBoard semantics). */
export function moveMap(from: number, to: number): IndexMap {
  return (v) => {
    if (v === from) return to
    if (from < to && v > from && v <= to) return v - 1
    if (from > to && v >= to && v < from) return v + 1
    return v
  }
}

/** Renumbers the keys of a board-indexed record; entries of removed boards are dropped. */
export function remapRecord<T>(rec: Readonly<Record<number, T>>, map: IndexMap): Record<number, T> {
  const out: Record<number, T> = {}
  for (const [k, v] of Object.entries(rec)) {
    const n = map(Number(k))
    if (n !== null) out[n] = v
  }
  return out
}

/** Renumbers the board-indexed parts of the editor metadata (atlas positions, cursor per board). */
export function remapMeta(meta: EditorMeta, map: IndexMap): EditorMeta {
  return {
    ...meta,
    atlasPositions: remapRecord(meta.atlasPositions, map),
    cursorByBoard: remapRecord(meta.cursorByBoard, map),
  }
}
