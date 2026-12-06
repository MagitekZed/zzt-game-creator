/**
 * Editor metadata on undo / redo (UI-SPEC §16.1, ba-2). A history entry with
 * an undoable meta change (doc.apply opts.meta: board operations renumber the
 * board-indexed records) keeps two snapshots:
 *
 * - `snapshot` (HistoryEntry.meta): the meta on the entry's side, in the
 *   numbering of the entry's world;
 * - `other` (HistoryEntry.metaOther): the meta on the other side right after
 *   the change (as it was set live when the entry was made or crossed).
 *
 * The live meta may have changed since through non-undoable edits (doc.setMeta:
 * Ignore / Unignore, "Ignore on this line", world-map positions, favourites,
 * brush templates, recent elements, cursor moves). Restoring the snapshot
 * alone would silently revert those, so the restore is a three-way merge:
 * the snapshot plus whatever changed between `other` and the live meta,
 * renumbered into the entry's board numbering (`boardMap`). A field nothing
 * touched since comes back exactly as the snapshot. The origin (file name and
 * save mode) always stays live.
 *
 * Pure; shared by the history slice only.
 */

import type { EditorMeta } from '../types'

/** `table[i]`: the index in the entry's world of the board numbered i on the live side (null: gone there). */
type BoardTable = readonly (number | null)[]

/** Live board index → index in the entry's numbering (null: that board does not exist there). */
type BoardMapFn = (board: number) => number | null

function boardMapFn(table: BoardTable | undefined): BoardMapFn | null {
  if (!table) return null
  return (b) => (b >= 0 && b < table.length ? (table[b] ?? null) : null)
}

/** Shallow structural equality (records hold small flat objects: cursors, map positions, stat templates). */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  if (ka.length !== kb.length) return false
  const ra = a as Record<string, unknown>
  const rb = b as Record<string, unknown>
  return ka.every((k) => ra[k] === rb[k])
}

/** Renumbers the numeric board field `at` of a `sep`-separated key; null when its board is gone. Keys without one are kept. */
function mapKeyBoard(key: string, sep: string, at: number, map: BoardMapFn): string | null {
  const parts = key.split(sep)
  const field = parts[at]
  if (field === undefined || !/^\d+$/.test(field)) return key
  const next = map(Number(field))
  if (next === null) return null
  if (next === Number(field)) return key
  parts[at] = String(next)
  return parts.join(sep)
}

/**
 * Ignored finding IDs (state/validation/ids.ts): positional validator IDs
 * `v|RULE|sev|board|…` follow their board; identity IDs (`o|RULE|p…|hash`,
 * `v|RULE|sev|s…`) and world findings (`w`) have no board field (kept).
 */
export function mapDiagnosticBoard(id: string, map: BoardMapFn): string | null {
  if (id.startsWith('v|')) return mapKeyBoard(id, '|', 3, map)
  if (id.startsWith('o|')) return mapKeyBoard(id, '|', 2, map)
  return id
}

/** Line suppression keys: identity keys `oop:p<pid>:rule:hash` are kept; positional `oop:board:stat:…` ones follow their board. */
export function mapSuppressionBoard(key: string, map: BoardMapFn): string | null {
  return key.startsWith('oop:') ? mapKeyBoard(key, ':', 1, map) : key
}

/**
 * A list field: the snapshot plus the entries added / minus the entries
 * removed between `other` and `live` (renumbered by `mapKey`; an entry whose
 * board is gone in the entry's numbering is dropped). `identity`: the keys do
 * not depend on the board numbering, so a field the entry did not change
 * comes back as the live list (its order kept).
 */
function mergeList<T>(snap: readonly T[], other: readonly T[], live: readonly T[], mapKey: ((k: T) => T | null) | null): readonly T[] {
  if (live === other) return snap
  if (snap === other && mapKey === null) return live
  const inOther = new Set(other)
  const inLive = new Set(live)
  const removed = new Set<T>()
  for (const k of other) {
    if (inLive.has(k)) continue
    const m = mapKey ? mapKey(k) : k
    if (m !== null) removed.add(m)
  }
  const added: T[] = []
  for (const k of live) {
    if (inOther.has(k)) continue
    const m = mapKey ? mapKey(k) : k
    if (m !== null) added.push(m)
  }
  if (removed.size === 0 && added.length === 0) return snap
  const out = snap.filter((k) => !removed.has(k))
  for (const k of added) if (!out.includes(k)) out.push(k)
  return out
}

/** A record field keyed by number (a board, or an element for templates): keys whose value changed between `other` and `live` are set / deleted in the snapshot. */
function mergeRecord<T>(
  snap: Readonly<Record<number, T>>,
  other: Readonly<Record<number, T>>,
  live: Readonly<Record<number, T>>,
  mapKey: BoardMapFn | null,
): Readonly<Record<number, T>> {
  if (live === other) return snap
  if (snap === other && mapKey === null) return live
  let out: Record<number, T> | null = null
  const keys = new Set([...Object.keys(other), ...Object.keys(live)])
  for (const k of keys) {
    const n = Number(k)
    const has = Object.prototype.hasOwnProperty.call(live, k)
    const lv = has ? live[n] : undefined
    const hadOther = Object.prototype.hasOwnProperty.call(other, k)
    if (has === hadOther && sameValue(lv, other[n])) continue
    const m = mapKey ? mapKey(n) : n
    if (m === null) continue
    out ??= { ...snap }
    if (has) out[m] = lv as T
    else delete out[m]
  }
  return out ?? snap
}

/**
 * The meta to restore when crossing a history entry: `snapshot` plus the
 * changes made to the live meta since `other` (see the module comment).
 * `boardTable` is the entry's boardMap (live board → the entry's board);
 * absent, the board numbering is the same on both sides. Entries about
 * stats and programs name their identities and need no renumbering.
 */
export function mergeMeta(snapshot: EditorMeta, other: EditorMeta, live: EditorMeta, boardTable?: BoardTable): EditorMeta {
  if (live === other) return live.origin === snapshot.origin ? snapshot : { ...snapshot, origin: live.origin }
  const byBoard = boardMapFn(boardTable)
  return {
    ...snapshot,
    atlasPositions: mergeRecord(snapshot.atlasPositions, other.atlasPositions, live.atlasPositions, byBoard),
    cursorByBoard: mergeRecord(snapshot.cursorByBoard, other.cursorByBoard, live.cursorByBoard, byBoard),
    ignoredDiagnostics: mergeList(snapshot.ignoredDiagnostics, other.ignoredDiagnostics, live.ignoredDiagnostics, byBoard ? (id) => mapDiagnosticBoard(id, byBoard) : null),
    suppressions: mergeList(snapshot.suppressions, other.suppressions, live.suppressions, byBoard ? (k) => mapSuppressionBoard(k, byBoard) : null),
    elementTemplates: mergeRecord(snapshot.elementTemplates, other.elementTemplates, live.elementTemplates, null),
    favourites: mergeList(snapshot.favourites, other.favourites, live.favourites, null),
    recentElements: mergeList(snapshot.recentElements, other.recentElements, live.recentElements, null),
    playtestOptions: live.playtestOptions === other.playtestOptions ? snapshot.playtestOptions : live.playtestOptions,
    origin: live.origin,
  }
}
