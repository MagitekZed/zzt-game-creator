/**
 * Board index bookkeeping for board operations (UI-SPEC §13.2): core ops
 * (addBoard, deleteBoard, moveBoard) renumber every reference inside the
 * world; these pure helpers renumber the editor-side records that are keyed
 * by board index (doc.meta.atlasPositions, doc.meta.cursorByBoard, and the
 * board field of ignored diagnostic IDs and lint suppression keys) and tell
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

/** Board `index` became the title screen (board 0); the boards before it move down by one. */
export function toTitleMap(index: number): IndexMap {
  return (v) => (v === index ? 0 : v < index ? v + 1 : v)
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

/** Applies `map` to the numeric field `at` of a `sep`-separated key; null when its board is gone. Other keys are kept. */
function remapField(key: string, sep: string, at: number, map: IndexMap): string | null {
  const parts = key.split(sep)
  const field = parts[at]
  if (field === undefined || !/^\d+$/.test(field)) return key
  const next = map(Number(field))
  if (next === null) return null
  parts[at] = String(next)
  return parts.join(sep)
}

/**
 * Renumbers the board of an ignored diagnostic ID (state/validation/ids.ts):
 * validator `v|RULE|severity|board|…` (world findings `w` stay), lint
 * `o|RULE|board|…`; any `#n` suffix is kept. Null when the board was deleted.
 */
export function remapDiagnosticId(id: string, map: IndexMap): string | null {
  if (id.startsWith('v|')) return remapField(id, '|', 3, map)
  if (id.startsWith('o|')) return remapField(id, '|', 2, map)
  return id
}

/** Renumbers the board of a lint suppression key `oop:board:stat:rule:hash` (ui/code/problems.ts). Null when the board was deleted. */
export function remapSuppressionKey(key: string, map: IndexMap): string | null {
  return key.startsWith('oop:') ? remapField(key, ':', 1, map) : key
}

function remapList(list: readonly string[], one: (k: string) => string | null): readonly string[] {
  let changed = false
  const out: string[] = []
  for (const k of list) {
    const n = one(k)
    if (n !== k) changed = true
    if (n !== null && !out.includes(n)) out.push(n)
    else if (n !== null) changed = true
  }
  return changed ? out : list
}

/** Renumbers the board-indexed parts of the editor metadata (atlas positions, cursor per board, ignored findings, lint suppressions). */
export function remapMeta(meta: EditorMeta, map: IndexMap): EditorMeta {
  return {
    ...meta,
    atlasPositions: remapRecord(meta.atlasPositions, map),
    cursorByBoard: remapRecord(meta.cursorByBoard, map),
    ignoredDiagnostics: remapList(meta.ignoredDiagnostics, (id) => remapDiagnosticId(id, map)),
    suppressions: remapList(meta.suppressions, (k) => remapSuppressionKey(k, map)),
  }
}
