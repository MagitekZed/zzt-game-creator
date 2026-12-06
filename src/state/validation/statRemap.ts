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
 * 2. else, when the change kept the stat order (as many stats, every
 *    untouched stat at its index) and moved stats to cells no stat had
 *    (undo / redo of the app's Move, which keeps stat indices, and the
 *    Inspector's X / Y fields), the same index with the same program and
 *    element (fc1-1: a stat moved onto another one's old cell is still
 *    itself);
 * 3. else the same cell and element (stats whose links/binds were renumbered
 *    are new objects in place); stacked stats pair in order;
 * 4. else the same index (moved or edited in place).
 * A stat with no counterpart was removed.
 *
 * A lint ID names its stat's cell, so it follows a stat that keeps its index
 * but changes cell (fc1-1). Validator IDs (`v|…`) keep their cell: they match
 * again when the stat is back there.
 *
 * Entries of a removed stat:
 * - validator finding IDs (`v|…`) stay as they are: they carry the stat's
 *   cell, so they match nothing until the stat comes back there (undo), and
 *   never another stat;
 * - code entries follow their program, both stores alike (xp-13, rg-3): line
 *   suppressions are parked as `oop:board:@x,y~codeHash~stat:rule:hash`
 *   (never matched by suppressionsFor) and lint finding IDs as
 *   `o|RULE|board|@x,y~codeHash~stat|x,y|lineHash` (never matched by a
 *   finding): the removed program's cell, a hash of its bytes and its stat
 *   index (`~stat` is missing in entries parked before Stage 5 final fix #2).
 *
 * A departed program (a parked entry's, or a stat this change removed)
 * returns to a program with the same bytes that arrived in this change
 * (fc1-2, fc1-3), in this order:
 * 1. on its own board, along the change's common offset: the offset from
 *    departed to arrived programs that explains the most arrivals (then:
 *    the most arrivals at their departed stat index, as the app's Move keeps
 *    stat indices), when only one does (a Move or Paste of several objects,
 *    identical copies too: each entry follows its own object);
 * 2. on its own board, the arrived program on its cell (undo / redo of an
 *    erase), else the only one left with those bytes, else the only one of
 *    those at its stat index;
 * 3. a kept stat that came back to its cell with that program (undo of a
 *    Move whose entries were parked);
 * 4. on another board, along a common offset only (Cut, then Paste on
 *    another board, and the undo of both).
 * A lint ID then names the new board, stat and cell (its `#n` suffix kept).
 * An entry never moves to another object's program (other bytes), and a
 * parked entry stays parked while two candidates are equally likely.
 * Problems › Ignored lists the entries still parked (parked.ts).
 *
 * Keys and lint IDs name the code owner. When a reorder breaks a bind group,
 * core moves the program to the group's lowest member (reorderStat
 * `codeMoves`), so an entry whose stat became a bound member follows the
 * program to its new owner (and, for IDs, to the owner's cell).
 * Pure.
 */

import type { Board, World } from '../../core/model'
import { tileIndex } from '../../core/model'
import type { EditorMeta } from '../types'
import { hashString } from './ids'

/** Old stat index → new index (null: removed). `null` overall when nothing was renumbered or moved. */
export type StatIndexMap = readonly (number | null)[]

function elementAt(board: Board, x: number, y: number): number {
  const i = tileIndex(x, y)
  return i < 0 ? -1 : (board.elements[i] ?? -1)
}

/**
 * Where the stats of `before` are in `after` (same board, e.g. before and
 * after one change); null when every stat kept its index and its cell.
 */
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
  // 2. The order was kept and stats moved to new cells (a Move's undo / redo, the Inspector's X / Y): same index, program and element.
  if (bs.length === as.length && map.every((j, i) => j === null || j === i)) {
    const occupied = new Set(bs.map((s) => `${s.x},${s.y}`))
    if (as.some((s, j) => !taken[j] && !occupied.has(`${s.x},${s.y}`))) {
      bs.forEach((s, i) => {
        const t = as[i]
        if (map[i] !== null || taken[i] || !t || t.code !== s.code) return
        if (elementAt(after, t.x, t.y) !== elementAt(before, s.x, s.y)) return
        map[i] = i
        taken[i] = true
      })
    }
  }
  // 3. Same cell and element, in order.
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
  // 4. Same index.
  bs.forEach((_, i) => {
    if (map[i] === null && i < as.length && !taken[i]) {
      map[i] = i
      taken[i] = true
    }
  })
  const unchanged = bs.length === as.length && map.every((j, i) => j === i && bs[i]?.x === as[i]?.x && bs[i]?.y === as[i]?.y)
  return unchanged ? null : map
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

/** A parked owner / stat field `@x,y~hash[~stat]`, or null (a key parked before the hash was kept has none). */
export function parkedField(f: string | undefined): { x: number; y: number; hash: string; index?: number } | null {
  const m = f === undefined ? null : /^@(\d+),(\d+)~([0-9a-z]+)(?:~(\d+))?$/.exec(f)
  if (!m) return null
  const at = { x: Number(m[1]), y: Number(m[2]), hash: m[3] as string }
  return m[4] === undefined ? at : { ...at, index: Number(m[4]) }
}

/** The parked owner / stat field of a program that left cell (x, y) as stat `index`. */
function parkedAs(d: Departure): string {
  return `@${d.x},${d.y}~${d.hash}${d.index === undefined ? '' : `~${d.index}`}`
}

/** True for a parked lint ID (`o|RULE|board|@x,y~hash[~stat]|…`). */
export function isParkedFindingId(id: string): boolean {
  return id.startsWith('o|') && (id.split('|')[3] ?? '').startsWith('@')
}

/** True for a parked line suppression key (`oop:board:@x,y~hash[~stat]:…`). */
export function isParkedSuppressionKey(key: string): boolean {
  return key.startsWith('oop:') && (key.split(':')[2] ?? '').startsWith('@')
}

type MapsByBoard = (board: number) => StatIndexMap | null

/**
 * The stat whose code stat `i` runs (ZZT binds only towards a lower index;
 * core/oop codeOwner, kept local so the history slice does not load the OOP
 * analyser).
 */
export function codeOwnerOf(board: Board | undefined, i: number): number {
  if (!board) return i
  let at = i
  for (let guard = 0; guard <= board.stats.length; guard++) {
    const s = board.stats[at]
    if (!s || s.bindIndex <= 0 || s.bindIndex >= at) return at
    at = s.bindIndex
  }
  return at
}

/** The hash a parked suppression keeps of its program's bytes. */
export function programHash(board: Board | undefined, ownerStat: number): string {
  return hashString(board?.stats[codeOwnerOf(board, ownerStat)]?.code ?? '')
}

// ---------------------------------------------------------------------------
// Departed and arrived programs
// ---------------------------------------------------------------------------

/** A program that left its cell: a parked entry's, or the program of a stat this change removed. */
interface Departure {
  readonly board: number
  readonly x: number
  readonly y: number
  readonly hash: string
  /** Its stat index when it left (unknown for entries parked before it was kept). */
  readonly index?: number
}

/** A program that arrived in this change: a new stat, or (`kept`) a stat that moved to its cell or got its program. */
interface Arrival {
  readonly board: number
  readonly index: number
  readonly x: number
  readonly y: number
  readonly hash: string
  readonly kept: boolean
}

function departureKey(d: Departure): string {
  return `${d.board}|${d.x},${d.y}~${d.hash}`
}

/** Departure → the arrival it returns to. */
type Returns = ReadonlyMap<string, Arrival>

interface RemapContext {
  readonly before: World
  readonly after: World
  readonly maps: MapsByBoard
  readonly returns: Returns
}

/** The departure a lint ID waits on: its parked program, or its stat's program when this change removed that stat (null otherwise). */
function findingDeparture(id: string, maps: MapsByBoard, before: World): Departure | null {
  if (!id.startsWith('o|')) return null
  const parts = id.split('|')
  const board = intField(parts, 2)
  if (board === undefined) return null
  const parked = parkedField(parts[3])
  if (parked) return { board, ...parked }
  const stat = intField(parts, 3)
  if (stat === undefined || maps(board)?.[stat] !== null) return null
  const cell = cellField(parts[4])
  const pb = before.boards[board]
  const s = pb?.stats[stat]
  if (!cell || !s || s.x !== cell.x || s.y !== cell.y) return null
  return { board, x: s.x, y: s.y, hash: programHash(pb, stat), index: stat }
}

/** The departure a line suppression key waits on (see findingDeparture). */
function keyDeparture(key: string, maps: MapsByBoard, before: World): Departure | null {
  if (!key.startsWith('oop:')) return null
  const parts = key.split(':')
  const board = intField(parts, 1)
  if (board === undefined) return null
  const parked = parkedField(parts[2])
  if (parked) return { board, ...parked }
  const stat = intField(parts, 2)
  if (stat === undefined || maps(board)?.[stat] !== null) return null
  const pb = before.boards[board]
  const s = pb?.stats[stat]
  return s ? { board, x: s.x, y: s.y, hash: programHash(pb, stat), index: stat } : null
}

/** Programs that arrived on the boards a change touched (code owners with code only). */
function arrivalsOf(maps: ReadonlyMap<number, StatIndexMap | null>, before: World, after: World): Arrival[] {
  const out: Arrival[] = []
  for (const [b, m] of maps) {
    const pb = before.boards[b]
    const nb = after.boards[b]
    if (!m || !pb || !nb) continue
    const from = new Array<number>(nb.stats.length).fill(-1)
    m.forEach((j, i) => {
      if (j !== null) from[j] = i
    })
    nb.stats.forEach((s, j) => {
      if (j < 1 || s.code === '' || codeOwnerOf(nb, j) !== j) return
      const hash = hashString(s.code)
      const i = from[j] ?? -1
      if (i < 0) {
        out.push({ board: b, index: j, x: s.x, y: s.y, hash, kept: false })
        return
      }
      const o = pb.stats[i]
      if (o && (o.x !== s.x || o.y !== s.y || programHash(pb, i) !== hash)) out.push({ board: b, index: j, x: s.x, y: s.y, hash, kept: true })
    })
  }
  return out
}

/**
 * Pairs `deps` with `arrs` along the offset (per departure board when
 * `acrossBoards`) that explains the most arrivals, then the most arrivals at
 * their departed stat index, when exactly one does.
 */
function alongOffset(deps: readonly Departure[], arrs: readonly Arrival[], out: Map<string, Arrival>, used: Set<Arrival>, acrossBoards: boolean): void {
  if (deps.length === 0 || arrs.length === 0) return
  const byHash = new Map<string, Departure[]>()
  for (const d of deps) byHash.set(d.hash, [...(byHash.get(d.hash) ?? []), d])
  /** Per offset: [arrivals it explains, of those at their departed stat index]. */
  const score = new Map<string, [number, number]>()
  for (const a of arrs) {
    const seen = new Map<string, boolean>()
    for (const d of byHash.get(a.hash) ?? []) {
      const k = `${acrossBoards ? d.board : a.board}|${a.x - d.x}|${a.y - d.y}`
      seen.set(k, seen.get(k) === true || d.index === a.index)
    }
    for (const [k, sameIndex] of seen) {
      const n = score.get(k) ?? [0, 0]
      score.set(k, [n[0] + 1, n[1] + (sameIndex ? 1 : 0)])
    }
  }
  let best: [number, number] = [0, 0]
  let bestKey: string | null = null
  let tie = false
  for (const [k, n] of score) {
    const cmp = n[0] - best[0] || n[1] - best[1]
    if (cmp > 0) {
      best = n
      bestKey = k
      tie = false
    } else if (cmp === 0) tie = true
  }
  if (bestKey === null || tie) return
  const [board, dx, dy] = bestKey.split('|').map(Number) as [number, number, number]
  for (const d of deps) {
    if (acrossBoards && d.board !== board) continue
    const a = arrs.find((x) => x.hash === d.hash && x.x === d.x + dx && x.y === d.y + dy)
    if (!a) continue
    out.set(departureKey(d), a)
    used.add(a)
  }
}

/** Where each departed program went in this change (see the module comment for the order). */
function pairDepartures(deps: readonly Departure[], arrivals: readonly Arrival[]): Returns {
  const out = new Map<string, Arrival>()
  const used = new Set<Arrival>()
  const left = (): Departure[] => deps.filter((d) => !out.has(departureKey(d)))
  const fresh = arrivals.filter((a) => !a.kept)
  const boards = [...new Set(fresh.map((a) => a.board))]
  // 1–2. Same board: along the common offset, then the arrival on the departure's cell, else the only one left with its bytes.
  for (const b of boards) {
    const here = fresh.filter((a) => a.board === b)
    alongOffset(
      left().filter((d) => d.board === b),
      here,
      out,
      used,
      false,
    )
    for (const d of left()) {
      if (d.board !== b) continue
      const same = here.filter((a) => a.hash === d.hash && !used.has(a))
      const atIndex = same.filter((a) => a.index === d.index)
      const pick = same.find((a) => a.x === d.x && a.y === d.y) ?? (same.length === 1 ? same[0] : atIndex.length === 1 ? atIndex[0] : undefined)
      if (pick) out.set(departureKey(d), pick)
    }
  }
  // 3. A kept stat back on the departure's cell with its program.
  for (const d of left()) {
    const k = arrivals.find((a) => a.kept && a.board === d.board && a.x === d.x && a.y === d.y && a.hash === d.hash)
    if (k) out.set(departureKey(d), k)
  }
  // 4. Another board: along a common offset only.
  for (const b of boards) {
    const taken = new Set(out.values())
    alongOffset(
      left().filter((d) => d.board !== b),
      fresh.filter((a) => a.board === b && !taken.has(a)),
      out,
      used,
      true,
    )
  }
  return out
}

/** `parts` of an ID (board field at `boardAt`) set to `to`'s board and stat, and its cell to that stat's cell (a `#n` on the cell kept). */
function withStatAndCell(parts: string[], boardAt: number, to: { readonly board: number; readonly index: number }, after: World): string {
  parts[boardAt] = String(to.board)
  parts[boardAt + 1] = String(to.index)
  const o = after.boards[to.board]?.stats[to.index]
  if (o) {
    const suffix = /#\d+$/.exec(parts[boardAt + 2] ?? '')?.[0] ?? ''
    parts[boardAt + 2] = `${o.x},${o.y}${suffix}`
  }
  return parts.join('|')
}

/**
 * Renumbers the stat of an ignored finding ID. Only when the ID names the
 * stat that was at that index (same cell): a stale ID of a removed stat
 * keeps waiting for its stat. A removed stat's validator ID stays; its lint
 * IDs follow the program (rg-3, like line suppressions): to the program it
 * returns to (pairDepartures), else parked as
 * `o|RULE|board|@x,y~codeHash~stat|x,y|lineHash` until one appears. A lint ID
 * follows its stat to another cell (fc1-1), and a lint ID whose stat became
 * a bound member (a reorder normalised its bind group) follows the program
 * to its new owner and that owner's cell.
 */
function remapFindingId(id: string, ctx: RemapContext): string {
  const v = id.startsWith('v|')
  if (!v && !id.startsWith('o|')) return id
  const parts = id.split('|')
  const boardAt = v ? 3 : 2
  const statAt = boardAt + 1
  const board = intField(parts, boardAt)
  if (board === undefined) return id
  if (!v && parkedField(parts[statAt])) {
    // Parked lint ID: back to its program when it appears again.
    const d = findingDeparture(id, ctx.maps, ctx.before)
    const to = d ? ctx.returns.get(departureKey(d)) : undefined
    return to ? withStatAndCell(parts, boardAt, to, ctx.after) : id
  }
  const stat = intField(parts, statAt)
  if (stat === undefined) return id
  const mapped = ctx.maps(board)?.[stat]
  if (mapped === undefined) return id
  const cell = cellField(parts[statAt + 1])
  const s = ctx.before.boards[board]?.stats[stat]
  // A stale ID (it names another cell than the stat's) keeps waiting for its stat.
  if (cell && (!s || s.x !== cell.x || s.y !== cell.y)) return id
  if (mapped === null) {
    // Removed: a validator ID waits for its stat; a lint ID (of this very stat) follows its program.
    const d = v ? null : findingDeparture(id, ctx.maps, ctx.before)
    if (!d) return id
    const to = ctx.returns.get(departureKey(d))
    if (to) return withStatAndCell(parts, boardAt, to, ctx.after)
    parts[statAt] = parkedAs(d)
    return parts.join('|')
  }
  if (v) {
    if (mapped === stat) return id
    parts[statAt] = String(mapped)
    return parts.join('|')
  }
  // A lint ID names the program's owner and the owner's cell: it follows a move (fc1-1) and a bind group's new owner.
  const next = codeOwnerOf(ctx.after.boards[board], mapped)
  const o = ctx.after.boards[board]?.stats[next]
  if (next === stat && (!cell || !o || (o.x === cell.x && o.y === cell.y))) return id
  if (cell) return withStatAndCell(parts, boardAt, { board, index: next }, ctx.after)
  parts[statAt] = String(next)
  return parts.join('|')
}

/**
 * Renumbers the owner stat of a line suppression key; parks the key of a
 * removed stat with its cell, program hash and index (`oop:b:@x,y~hash~stat:…`) and
 * brings a parked key back to the program it returns to (pairDepartures).
 * A key whose stat became a bound member follows the program to its new
 * owner.
 */
function remapSuppressionStat(key: string, ctx: RemapContext): string {
  if (!key.startsWith('oop:')) return key
  const parts = key.split(':')
  const board = intField(parts, 1)
  if (board === undefined) return key
  const owner = parts[2] ?? ''
  if (owner.startsWith('@')) {
    // Parked: `@x,y~hash[~stat]` (a key parked before the hash was kept matches nothing).
    const d = keyDeparture(key, ctx.maps, ctx.before)
    const to = d ? ctx.returns.get(departureKey(d)) : undefined
    if (!to) return key
    parts[1] = String(to.board)
    parts[2] = String(to.index)
    return parts.join(':')
  }
  const stat = intField(parts, 2)
  const map = ctx.maps(board)
  if (stat === undefined || map === null) return key
  const mapped = map[stat]
  if (mapped === undefined) return key
  if (mapped === null) {
    const d = keyDeparture(key, ctx.maps, ctx.before)
    if (!d) return key
    // Removed and re-added by the same change (undo / redo of a Move with renumbering): it goes straight to the program.
    const to = ctx.returns.get(departureKey(d))
    if (to) {
      parts[1] = String(to.board)
      parts[2] = String(to.index)
    } else parts[2] = parkedAs(d)
    return parts.join(':')
  }
  const next = codeOwnerOf(ctx.after.boards[board], mapped)
  if (next === stat) return key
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
  const mapBoard = (b: number): void => {
    if (maps.has(b)) return
    const pb = before.boards[b]
    const nb = after.boards[b]
    const m = pb && nb && pb !== nb ? statIndexMap(pb, nb) : null
    maps.set(b, m)
    if (m) any = true
  }
  for (const b of boards) mapBoard(b)
  // A parked program may come back on any board (Cut, then Paste on another board, fc1-3).
  if (meta.ignoredDiagnostics.some(isParkedFindingId) || meta.suppressions.some(isParkedSuppressionKey)) {
    after.boards.forEach((nb, b) => {
      if (before.boards[b] !== nb) mapBoard(b)
    })
  }
  if (!any) return meta
  const mapOf: MapsByBoard = (b) => maps.get(b) ?? null
  const deps = new Map<string, Departure>()
  const depart = (d: Departure | null): void => {
    // Entries of one program share a departure; keep the one that knows its stat index.
    if (d && (d.index !== undefined || !deps.has(departureKey(d)))) deps.set(departureKey(d), d)
  }
  for (const id of meta.ignoredDiagnostics) depart(findingDeparture(id, mapOf, before))
  for (const k of meta.suppressions) depart(keyDeparture(k, mapOf, before))
  const returns = deps.size === 0 ? new Map<string, Arrival>() : pairDepartures([...deps.values()], arrivalsOf(maps, before, after))
  const ctx: RemapContext = { before, after, maps: mapOf, returns }
  const ignoredDiagnostics = remapList(meta.ignoredDiagnostics, (id) => remapFindingId(id, ctx))
  const suppressions = remapList(meta.suppressions, (k) => remapSuppressionStat(k, ctx))
  if (ignoredDiagnostics === meta.ignoredDiagnostics && suppressions === meta.suppressions) return meta
  return { ...meta, ignoredDiagnostics, suppressions }
}
