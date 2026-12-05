/**
 * Stat renumbering for the stat-indexed editor metadata (rg-5): ignored
 * finding IDs (`v|RULE|sev|board|stat|x,y…`, `o|RULE|board|stat|x,y|hash`)
 * and "Ignore on this line" keys (`oop:board:ownerStat:rule:hash`) name a
 * stat by its index. Removing a lower stat, Expert "Move up/down in stat
 * order" (core reorderStat) and the undo/redo of either renumber stats, so
 * these entries follow their stats here, the way board-indexed meta follows
 * board operations (ui/boards/indexMap, st-13).
 *
 * The old → new map is derived from the two boards (every world change goes
 * through history.worldChange, undo and redo included):
 * 1. the same Stat object (stats a change did not touch keep their identity);
 * 2. else the same cell and element (stats whose links/binds were renumbered
 *    are new objects in place); stacked stats pair in order;
 * 3. else the same index (moved or edited in place).
 * A stat with no counterpart was removed.
 *
 * Entries of a removed stat:
 * - finding IDs stay as they are: they carry the stat's cell, so they match
 *   nothing until the stat comes back there (undo), and never another stat;
 * - line suppressions carry no cell, so they are parked as
 *   `oop:board:@x,y:rule:hash` (never matched by suppressionsFor) and come
 *   back to the stat that reappears on that cell. A suppression never moves
 *   to another object's program.
 * Pure.
 */

import type { Board, World } from '../../core/model'
import { tileIndex } from '../../core/model'
import type { EditorMeta } from '../types'

/** Old stat index → new index (null: removed). `null` overall when nothing was renumbered. */
export type StatIndexMap = readonly (number | null)[]

function elementAt(board: Board, x: number, y: number): number {
  const i = tileIndex(x, y)
  return i < 0 ? -1 : (board.elements[i] ?? -1)
}

/** Where the stats of `before` are in `after` (same board, e.g. before and after one change); null when every stat kept its index. */
export function statIndexMap(before: Board, after: Board): StatIndexMap | null {
  const bs = before.stats
  const as = after.stats
  if (bs === as) return null
  const map: (number | null)[] = bs.map(() => null)
  const taken = new Array<boolean>(as.length).fill(false)
  // 1. Identity.
  const byObject = new Map<object, number>()
  as.forEach((s, j) => {
    if (!byObject.has(s)) byObject.set(s, j)
  })
  bs.forEach((s, i) => {
    const j = byObject.get(s)
    if (j !== undefined && !taken[j]) {
      map[i] = j
      taken[j] = true
    }
  })
  // 2. Same cell and element, in order.
  const cellKey = (b: Board, x: number, y: number): string => `${x},${y},${elementAt(b, x, y)}`
  const free = new Map<string, number[]>()
  as.forEach((s, j) => {
    if (taken[j]) return
    const k = cellKey(after, s.x, s.y)
    const list = free.get(k)
    if (list) list.push(j)
    else free.set(k, [j])
  })
  bs.forEach((s, i) => {
    if (map[i] !== null) return
    const j = free.get(cellKey(before, s.x, s.y))?.shift()
    if (j !== undefined) {
      map[i] = j
      taken[j] = true
    }
  })
  // 3. Same index.
  bs.forEach((_, i) => {
    if (map[i] === null && i < as.length && !taken[i]) {
      map[i] = i
      taken[i] = true
    }
  })
  return map.every((j, i) => j === i) && bs.length === as.length ? null : map
}

/** The numeric field `at` of an ID split at `sep`, or undefined. */
function intField(parts: readonly string[], at: number): number | undefined {
  const f = parts[at]
  return f !== undefined && /^\d+$/.test(f) ? Number(f) : undefined
}

/** `x,y` (an optional `#n` suffix dropped), or undefined for `-,-`. */
function cellField(f: string | undefined): { x: number; y: number } | undefined {
  if (f === undefined) return undefined
  const m = /^(\d+),(\d+)(?:#\d+)?$/.exec(f)
  return m ? { x: Number(m[1]), y: Number(m[2]) } : undefined
}

type MapsByBoard = (board: number) => StatIndexMap | null

/**
 * Renumbers the stat of an ignored finding ID. Only when the ID names the
 * stat that was at that index (same cell): a stale ID of a removed stat
 * keeps waiting for its stat. Removed stats keep their ID.
 */
export function remapFindingId(id: string, maps: MapsByBoard, before: World): string {
  const v = id.startsWith('v|')
  if (!v && !id.startsWith('o|')) return id
  const parts = id.split('|')
  const boardAt = v ? 3 : 2
  const board = intField(parts, boardAt)
  const stat = intField(parts, boardAt + 1)
  if (board === undefined || stat === undefined) return id
  const map = maps(board)
  const next = map?.[stat]
  if (map === null || next === undefined || next === null || next === stat) return id
  const cell = cellField(parts[boardAt + 2])
  const s = before.boards[board]?.stats[stat]
  if (cell && (!s || s.x !== cell.x || s.y !== cell.y)) return id
  parts[boardAt + 1] = String(next)
  return parts.join('|')
}

/**
 * Renumbers the owner stat of a line suppression key; parks the key of a
 * removed stat on its cell (`oop:b:@x,y:…`) and brings a parked key back to
 * a stat that appears on that cell.
 */
export function remapSuppressionStat(key: string, maps: MapsByBoard, before: World, appeared: (board: number) => ReadonlyMap<string, number>): string {
  if (!key.startsWith('oop:')) return key
  const parts = key.split(':')
  const board = intField(parts, 1)
  if (board === undefined) return key
  const owner = parts[2] ?? ''
  if (owner.startsWith('@')) {
    const j = appeared(board).get(owner.slice(1))
    if (j === undefined) return key
    parts[2] = String(j)
    return parts.join(':')
  }
  const stat = intField(parts, 2)
  const map = maps(board)
  if (stat === undefined || map === null) return key
  const next = map[stat]
  if (next === undefined || next === stat) return key
  if (next === null) {
    const s = before.boards[board]?.stats[stat]
    if (!s) return key
    parts[2] = `@${s.x},${s.y}`
    return parts.join(':')
  }
  parts[2] = String(next)
  return parts.join(':')
}

function boardsOf(list: readonly string[], field: (k: string) => number | undefined, into: Set<number>): void {
  for (const k of list) {
    const b = field(k)
    if (b !== undefined) into.add(b)
  }
}

function remapList(list: readonly string[], one: (k: string) => string): readonly string[] {
  let changed = false
  const out: string[] = []
  for (const k of list) {
    const n = one(k)
    if (n !== k) changed = true
    if (out.includes(n)) changed = true
    else out.push(n)
  }
  return changed ? out : list
}

/**
 * The stat-indexed meta (ignored finding IDs, line suppressions) after a
 * world change from `before` to `after` that kept the board numbering.
 * Returns `meta` itself when nothing moved (cheap when there is nothing to
 * remap: called on every world change).
 */
export function remapStatMeta(meta: EditorMeta, before: World, after: World): EditorMeta {
  if (before === after || (meta.ignoredDiagnostics.length === 0 && meta.suppressions.length === 0)) return meta
  const boards = new Set<number>()
  boardsOf(meta.ignoredDiagnostics, (id) => (id.startsWith('v|') ? intField(id.split('|'), 3) : id.startsWith('o|') ? intField(id.split('|'), 2) : undefined), boards)
  boardsOf(meta.suppressions, (k) => (k.startsWith('oop:') ? intField(k.split(':'), 1) : undefined), boards)
  const maps = new Map<number, StatIndexMap | null>()
  let any = false
  for (const b of boards) {
    const pb = before.boards[b]
    const nb = after.boards[b]
    const m = pb && nb && pb !== nb ? statIndexMap(pb, nb) : null
    maps.set(b, m)
    if (m) any = true
  }
  if (!any) return meta
  const mapOf: MapsByBoard = (b) => maps.get(b) ?? null
  // Stats with no old counterpart (new or restored), by cell: parked suppressions return to them.
  const appearedCache = new Map<number, Map<string, number>>()
  const appeared = (b: number): ReadonlyMap<string, number> => {
    let cells = appearedCache.get(b)
    if (cells) return cells
    cells = new Map()
    const m = mapOf(b)
    const nb = after.boards[b]
    if (m && nb) {
      const kept = new Set(m.filter((j): j is number => j !== null))
      nb.stats.forEach((s, j) => {
        const k = `${s.x},${s.y}`
        if (!kept.has(j) && !cells?.has(k)) cells?.set(k, j)
      })
    }
    appearedCache.set(b, cells)
    return cells
  }
  const ignoredDiagnostics = remapList(meta.ignoredDiagnostics, (id) => remapFindingId(id, mapOf, before))
  const suppressions = remapList(meta.suppressions, (k) => remapSuppressionStat(k, mapOf, before, appeared))
  if (ignoredDiagnostics === meta.ignoredDiagnostics && suppressions === meta.suppressions) return meta
  return { ...meta, ignoredDiagnostics, suppressions }
}
