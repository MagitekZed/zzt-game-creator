/**
 * Stat and program identity (BUILD-PLAN §7.3 "Stat tracking"; DESIGN §3.2).
 *
 * Editor metadata that is about a stat or a program (ignored findings, "Ignore
 * on this line" keys, Code panel tabs, the inspected stat) names it by an
 * identity instead of its index, so it follows the stat through every edit
 * by construction instead of being re-guessed after each change:
 *
 * - `Stat.id` (sid): this stat. Every stat >= 1 of the live document has one,
 *   unique across the world (invariant I1).
 * - `Stat.pid`: the program a code owner (bindIndex 0) runs. Every owner >= 1
 *   has one, unique among owners; a bound member never has one (I2). Core
 *   moves it with the code when a bind group's program passes to another
 *   member (binds.takeProgram) and drops it when a stat starts a new program
 *   (binds.dropProgram).
 *
 * Both are opaque tokens (`[0-9a-z.]`, never all digits, so board-index
 * parsers `^\d+$` pass them through): a random tag per page load plus a
 * counter. They live on the Stat objects of the document, so history
 * snapshots, the autosave record (a structured clone of the World) and
 * version snapshots carry them; nothing writes them to .ZZT / .BRD bytes.
 *
 * Core never mints. The state layer mints at its two entry points:
 * `doc.loadWorld` (ensureIdentity(null, world)) and `history.worldChange`
 * (ensureIdentity(prev, next, boardMap)), which every apply, update, cancel,
 * undo, redo and jump goes through. Object spreads keep identities; copies
 * never carry them (Copy clips, Duplicate board, .BRD parses), so a copy is a
 * new stat running a new program. A Move float and the first paste of a Cut
 * that is still in effect put the same stats back (prepareClipForPaste,
 * settleStampedIdentity); a Cut is tied to its document's history by a
 * token (registerCut), so a second paste, or a paste after undoing the Cut,
 * is a copy.
 *
 * ensureIdentity is also the safety net: an identity found twice (a missed
 * copy path) stays with the occurrence that existed before the change and
 * the newcomer gets a fresh one, so two stats never share an entry. It counts
 * those repairs (identityCounters) for tests and warns in development.
 *
 * Pure except for the token counter, the Cut registry, the caches (WeakMaps keyed by immutable
 * objects) and the diagnostic counters.
 */

import type { Board, ByteString, Stat, World } from '../core/model'
import { resolveCode, tileIndex } from '../core/model'
import { bstrToUnicode } from '../core/cp437'
import type { Clip, ClipStat } from '../core/ops'
import { codeOwner } from '../core/ops/binds'
import type { BoardIndexTable } from './slices/history'

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

/** What an identity token looks like (also used to validate decoded clipboard clips). */
export const IDENTITY_TOKEN = /^[0-9a-z]{1,16}\.[0-9a-z]{1,12}$/

function randomTag(): string {
  const c = globalThis.crypto as Crypto | undefined
  let out = ''
  if (c && typeof c.getRandomValues === 'function') {
    const bytes = new Uint8Array(8)
    c.getRandomValues(bytes)
    for (const b of bytes) out += (b % 36).toString(36)
  } else {
    for (let i = 0; i < 8; i++) out += Math.floor(Math.random() * 36).toString(36)
  }
  return out
}

/** Random per page load: tokens of two sessions never collide (36^8 tags). */
const PAGE_TAG = randomTag()
let mintCount = 0

/** A fresh identity token, unique within this page and (by its random tag) across sessions. */
export function mintId(): string {
  mintCount++
  return `${PAGE_TAG}.${mintCount.toString(36)}`
}

// ---------------------------------------------------------------------------
// Diagnostics
// ---------------------------------------------------------------------------

export interface IdentityCounters {
  /** Identities found twice and repaired (a copy path that forgot to drop them). */
  duplicates: number
  /** Program identities found on a bound member and removed (I2). */
  strips: number
  /** Changes where an identified stat left a board while an unidentified one arrived on it (see ensureIdentity). */
  replacements: number
}

/** Running totals (tests assert that normal operations never repair anything). */
export const identityCounters: IdentityCounters = { duplicates: 0, strips: 0, replacements: 0 }

export function resetIdentityCounters(): void {
  identityCounters.duplicates = 0
  identityCounters.strips = 0
  identityCounters.replacements = 0
}

type RepairListener = (kind: 'duplicate' | 'strip', detail: string) => void
let onRepair: RepairListener | null = null

/** Tests: be told (e.g. throw) whenever ensureIdentity has to repair a duplicate or a member's program identity. */
export function setIdentityRepairListener(l: RepairListener | null): void {
  onRepair = l
}

function repaired(kind: 'duplicate' | 'strip', detail: string): void {
  if (kind === 'duplicate') identityCounters.duplicates++
  else identityCounters.strips++
  onRepair?.(kind, detail)
  if (import.meta.env?.DEV && import.meta.env?.MODE !== 'test') console.warn(`[identity] repaired ${kind}: ${detail}`)
}

// ---------------------------------------------------------------------------
// Lookups (cached per immutable object)
// ---------------------------------------------------------------------------

export interface BoardIdentity {
  /** Stat identity → its index (first occurrence; stats >= 1). */
  readonly sids: ReadonlyMap<string, number>
  /** Program identity → the index of its owner (code owners >= 1). */
  readonly pids: ReadonlyMap<string, number>
}

const BOARD_IDS = new WeakMap<readonly Stat[], BoardIdentity>()

/** The identities on a board (cached per stats array, so unchanged boards cost nothing). */
export function boardIdentity(board: Board): BoardIdentity {
  const stats = board.stats
  let e = BOARD_IDS.get(stats)
  if (e) return e
  const sids = new Map<string, number>()
  const pids = new Map<string, number>()
  for (let j = 1; j < stats.length; j++) {
    const s = stats[j] as Stat
    if (s.id !== undefined && !sids.has(s.id)) sids.set(s.id, j)
    if (s.pid !== undefined && s.bindIndex <= 0 && !pids.has(s.pid)) pids.set(s.pid, j)
  }
  e = { sids, pids }
  BOARD_IDS.set(stats, e)
  return e
}

export interface StatLocation {
  readonly boardIndex: number
  readonly statIndex: number
}

interface WorldIdentity {
  readonly sids: ReadonlyMap<string, StatLocation>
  readonly pids: ReadonlyMap<string, StatLocation>
}

const WORLD_IDS = new WeakMap<World, WorldIdentity>()

function worldIdentity(world: World): WorldIdentity {
  let e = WORLD_IDS.get(world)
  if (e) return e
  const sids = new Map<string, StatLocation>()
  const pids = new Map<string, StatLocation>()
  world.boards.forEach((b, boardIndex) => {
    const ids = boardIdentity(b)
    for (const [t, statIndex] of ids.sids) if (!sids.has(t)) sids.set(t, { boardIndex, statIndex })
    for (const [t, statIndex] of ids.pids) if (!pids.has(t)) pids.set(t, { boardIndex, statIndex })
  })
  e = { sids, pids }
  WORLD_IDS.set(world, e)
  return e
}

/** Where stat `sid` is now, or null when it is not in the world. */
export function locateStat(world: World, sid: string): StatLocation | null {
  return worldIdentity(world).sids.get(sid) ?? null
}

/** The owner of program `pid` now, or null when no stat runs it. */
export function locateProgram(world: World, pid: string): StatLocation | null {
  return worldIdentity(world).pids.get(pid) ?? null
}

/** The program identity stat `i` of `board` runs (its code owner's), or undefined (no stat, an invalid bind, no identity). */
export function programIdAt(board: Board | undefined, i: number): string | undefined {
  if (!board || i < 1) return undefined
  const owner = codeOwner(board.stats, i)
  return owner >= 1 ? board.stats[owner]?.pid : undefined
}

/** The identity of stat `i` of `board`, or undefined. */
export function statIdAt(board: Board | undefined, i: number): string | undefined {
  return board && i >= 1 ? board.stats[i]?.id : undefined
}

// ---------------------------------------------------------------------------
// ensureIdentity
// ---------------------------------------------------------------------------

interface Fix {
  newId: boolean
  newPid: boolean
  dropPid: boolean
  /** Stat 0 (the player) never has an identity. */
  dropAll: boolean
}

interface Occurrence {
  readonly i: number
  readonly j: number
}

/** Worlds ensureIdentity returned (or found complete): O(1) the next time (undo, redo, jump, cancel). */
const NORMALIZED = new WeakSet<World>()

function invertTable(table: BoardIndexTable, count: number): (number | null)[] {
  const out: (number | null)[] = Array.from({ length: count }, () => null)
  table.forEach((to, from) => {
    if (to !== null && to >= 0 && to < count) out[to] = from
  })
  return out
}

function push(m: Map<string, number[]>, k: string, j: number): void {
  const l = m.get(k)
  if (l) l.push(j)
  else m.set(k, [j])
}

/**
 * `next` with every stat >= 1 identified (I1) and every code owner's program
 * identified (I2); `next` itself when nothing was missing (the common case,
 * and always for worlds it already returned). `prev` is the world before the
 * change (null on load); `forward` its board renumbering (old index → new),
 * when the change renumbered boards.
 *
 * - New stats (AddStat, a copy) get a fresh `id`; a new owner gets a fresh
 *   `pid` (the same token when both are new). A bound member loses a `pid`.
 * - An identity found twice: within a board, the occurrence at the index
 *   that held it in the previous board keeps it, else the lowest index;
 *   across boards, the occurrence that existed before the change keeps it,
 *   else the lowest board and index. The others get fresh ones.
 *
 * Cost: boards whose stats array did not change are skipped; a changed board
 * costs one pass over its stats; the whole world is looked at only when an
 * identity arrived on a board it was not on before (a Move stamp, a paste of
 * a Cut, a restore, a load).
 */
export function ensureIdentity(prev: World | null, next: World, forward?: BoardIndexTable): World {
  if (prev === next || NORMALIZED.has(next)) return next
  const back = prev && forward ? invertTable(forward, next.boards.length) : null
  const prevBoardOf = (i: number): Board | undefined => {
    if (!prev) return undefined
    const pi = back ? (back[i] ?? -1) : i
    return pi >= 0 ? prev.boards[pi] : undefined
  }
  const fixes = new Map<number, Map<number, Fix>>()
  const fix = (i: number, j: number): Fix => {
    let m = fixes.get(i)
    if (!m) fixes.set(i, (m = new Map()))
    let f = m.get(j)
    if (!f) m.set(j, (f = { newId: false, newPid: false, dropPid: false, dropAll: false }))
    return f
  }
  /** Changed boards: each identity's keeper index after the within-board pass. */
  const kept = new Map<number, { readonly s: Map<string, number>; readonly p: Map<string, number> }>()
  let arrived = false

  next.boards.forEach((nb, i) => {
    const pb = prevBoardOf(i)
    if (pb && (nb === pb || nb.stats === pb.stats)) return
    const pIds = pb ? boardIdentity(pb) : null
    const stats = nb.stats
    const p0 = stats[0]
    if (p0 && (p0.id !== undefined || p0.pid !== undefined)) fix(i, 0).dropAll = true
    const sidAt = new Map<string, number[]>()
    const pidAt = new Map<string, number[]>()
    let fresh = 0
    for (let j = 1; j < stats.length; j++) {
      const s = stats[j] as Stat
      if (s.id === undefined) {
        fix(i, j).newId = true
        fresh++
      } else push(sidAt, s.id, j)
      if (s.bindIndex <= 0) {
        if (s.pid === undefined) fix(i, j).newPid = true
        else push(pidAt, s.pid, j)
      } else if (s.pid !== undefined) {
        fix(i, j).dropPid = true
        repaired('strip', `board ${i} stat ${j} is bound (bindIndex ${s.bindIndex}) but carried a program identity`)
      }
    }
    const keepers = { s: new Map<string, number>(), p: new Map<string, number>() }
    kept.set(i, keepers)
    const dedupe = (at: Map<string, number[]>, before: ReadonlyMap<string, number> | undefined, kind: 's' | 'p'): void => {
      for (const [token, js] of at) {
        let keeper = js[0] as number
        if (js.length > 1) {
          const held = before?.get(token)
          if (held !== undefined && js.includes(held)) keeper = held
          for (const j of js) {
            if (j === keeper) continue
            if (kind === 's') fix(i, j).newId = true
            else fix(i, j).newPid = true
            repaired('duplicate', `${kind === 's' ? 'stat' : 'program'} identity ${token} twice on board ${i}`)
          }
        }
        keepers[kind].set(token, keeper)
        if (!before?.has(token)) arrived = true
      }
    }
    dedupe(sidAt, pIds?.sids, 's')
    dedupe(pidAt, pIds?.pids, 'p')
    // A diagnostic only (a legitimate replacement, e.g. placing over an object, does the same); skipped when stats were only added.
    if (pIds && pb && fresh > 0 && stats.length - fresh < pb.stats.length) {
      for (const t of pIds.sids.keys()) {
        if (!sidAt.has(t)) {
          identityCounters.replacements++
          break
        }
      }
    }
  })

  if (arrived) {
    // An identity that arrived on a board may be on another board too (a missed copy path, a pasted board).
    const occ = { s: new Map<string, Occurrence[]>(), p: new Map<string, Occurrence[]>() }
    const add = (m: Map<string, Occurrence[]>, t: string, o: Occurrence): void => {
      const l = m.get(t)
      if (l) l.push(o)
      else m.set(t, [o])
    }
    next.boards.forEach((nb, i) => {
      const k = kept.get(i)
      const ids = k ? null : boardIdentity(nb)
      for (const [t, j] of k ? k.s : (ids as BoardIdentity).sids) add(occ.s, t, { i, j })
      for (const [t, j] of k ? k.p : (ids as BoardIdentity).pids) add(occ.p, t, { i, j })
    })
    for (const kind of ['s', 'p'] as const) {
      for (const [token, list] of occ[kind]) {
        if (list.length < 2) continue
        const existed = (o: Occurrence): boolean => {
          const pb = prevBoardOf(o.i)
          if (!pb) return false
          const ids = boardIdentity(pb)
          return kind === 's' ? ids.sids.has(token) : ids.pids.has(token)
        }
        const keeper = list.find(existed) ?? list[0]
        for (const o of list) {
          if (o === keeper) continue
          if (kind === 's') fix(o.i, o.j).newId = true
          else fix(o.i, o.j).newPid = true
          repaired('duplicate', `${kind === 's' ? 'stat' : 'program'} identity ${token} on boards ${keeper.i} and ${o.i}`)
        }
      }
    }
  }

  if (fixes.size === 0) {
    NORMALIZED.add(next)
    return next
  }
  const boards = next.boards.slice()
  for (const [i, m] of fixes) {
    const board = boards[i] as Board
    const stats = board.stats.slice()
    for (const [j, f] of m) {
      const s = stats[j] as Stat
      const { id: oldId, pid: oldPid, ...rest } = s
      if (f.dropAll) {
        stats[j] = rest
        continue
      }
      const id = f.newId || oldId === undefined ? mintId() : oldId
      let pid: string | undefined
      if (s.bindIndex <= 0 && !f.dropPid) pid = f.newPid || oldPid === undefined ? (f.newId || oldId === undefined ? id : mintId()) : oldPid
      stats[j] = pid !== undefined ? { ...rest, id, pid } : { ...rest, id }
    }
    boards[i] = { ...board, stats }
  }
  const out: World = { ...next, boards }
  NORMALIZED.add(out)
  return out
}

/** The board with every stat's identities removed (a copy: Duplicate board); the same board when none had one. */
export function withoutIdentity(board: Board): Board {
  if (!board.stats.some((s) => s.id !== undefined || s.pid !== undefined)) return board
  return {
    ...board,
    stats: board.stats.map((s) => {
      if (s.id === undefined && s.pid === undefined) return s
      const { id: _id, pid: _pid, ...rest } = s
      return rest
    }),
  }
}

/** The world without any identity (tests: bytes and structure compare equal). */
export function worldWithoutIdentity(world: World): World {
  const boards = world.boards.map(withoutIdentity)
  return boards.every((b, i) => b === world.boards[i]) ? world : { ...world, boards }
}

// ---------------------------------------------------------------------------
// Clips
// ---------------------------------------------------------------------------

/**
 * A Cut's mark on its clip: a token naming the Cut in this page's registry
 * (registerCut), which ties it to the history of the document it was cut
 * from. The clip's identities are honoured only while that Cut is in effect
 * and not yet pasted (cutIsPastable).
 */
export interface CutMark {
  readonly token: string
}

/** A clip as the editor handles it: core's Clip plus an optional Cut mark. */
export type MarkedClip = Clip & { readonly cut?: CutMark }

function clipStatWithout(s: ClipStat, drop: (s: ClipStat) => { id: boolean; pid: boolean }): ClipStat {
  const d = drop(s)
  if (!(d.id && s.id !== undefined) && !(d.pid && s.pid !== undefined)) return s
  const { id, pid, ...rest } = s
  return { ...rest, ...(!d.id && id !== undefined ? { id } : {}), ...(!d.pid && pid !== undefined ? { pid } : {}) }
}

function mapClipStats<C extends Clip>(clip: C, drop: (s: ClipStat) => { id: boolean; pid: boolean }): C {
  let changed = false
  const stats = clip.stats.map((s) => {
    const n = clipStatWithout(s, drop)
    if (n !== s) changed = true
    return n
  })
  return changed ? { ...clip, stats } : clip
}

/** The clip with its identities and Cut mark removed: pasting it makes new stats running new programs. */
export function clipWithoutIdentity<C extends MarkedClip>(clip: C): C {
  const out = mapClipStats(clip, () => ({ id: true, pid: true }))
  if (out.cut === undefined) return out
  const { cut: _cut, ...rest } = out
  return rest as C
}

// --- Cuts --------------------------------------------------------------------

interface CutRecord {
  /** The world the Cut produced (doc.world right after it). */
  readonly after: World
  /** The world produced by the paste that put the cut stats back (null: none yet). */
  pasted: World | null
}

/** Cuts of this page, newest last (bounded: an older Cut's clip pastes as a copy). */
const CUTS = new Map<string, CutRecord>()
const MAX_CUTS = 16

/** Where a Cut stands: the live world and the undo stack of its document (history.past). */
export interface CutLineage {
  readonly world: World
  readonly past: readonly { readonly world: World }[]
  /**
   * The base of an open transaction (doc.txn.base): the world it started
   * from, which its commit puts on the undo stack and its cancel makes live
   * again (c1-1: the Code panel keeps one open up to 2 s after blur).
   */
  readonly base?: World
}

/** True when `w` is the live world or one the live world was made from (an open transaction's base, or still on the undo stack). */
function inLineage(w: World, l: CutLineage): boolean {
  if (w === l.world || w === l.base) return true
  for (let k = l.past.length - 1; k >= 0; k--) if ((l.past[k] as { world: World }).world === w) return true
  return false
}

/** Record a Cut: `after` is the world it produced. Its clip's mark names `token`. */
export function registerCut(token: string, after: World): void {
  CUTS.delete(token)
  CUTS.set(token, { after, pasted: null })
  while (CUTS.size > MAX_CUTS) CUTS.delete(CUTS.keys().next().value as string)
}

/** A paste of the Cut `token` put its stats back and produced `world`: later pastes are copies while it stands. */
export function noteCutPasted(token: string, world: World): void {
  const r = CUTS.get(token)
  if (r) r.pasted = world
}

/**
 * True while a Cut's clip may put the cut stats back: the Cut is in effect
 * (its world is the live one, an open transaction's base or on the undo
 * stack, so it was not undone and this is the same document) and no paste
 * that put them back is in effect (noteCutPasted is called only for a paste
 * that put at least one of them back: stampPutBackIdentity).
 * A second paste, a paste after undoing the Cut (even if the stats left the
 * world again later), a Cut from another page or an earlier session, or one
 * this session's history no longer holds: false (the paste is a copy).
 */
export function cutIsPastable(mark: CutMark | undefined, l: CutLineage): boolean {
  if (!mark) return false
  const r = CUTS.get(mark.token)
  if (!r || !inLineage(r.after, l)) return false
  return r.pasted === null || !inLineage(r.pasted, l)
}

/**
 * The clip a paste may stamp: a Cut's identities are kept only while the Cut
 * is pastable (cutIsPastable), so only the first paste of a Cut that is still
 * in effect puts the same stats back; anything else is a copy (new stats
 * running new programs). Identities the world still holds are settled after
 * the stamp (settleStampedIdentity).
 */
export function prepareClipForPaste<C extends MarkedClip>(clip: C, l: CutLineage): C {
  return cutIsPastable(clip.cut, l) ? clip : clipWithoutIdentity(clip)
}

/**
 * The indices of the stats of `stamped` that a float stamp at (fx, fy) put
 * there with an identity of `clip`: a stat standing on the cell a clip stat
 * lands on and carrying that clip stat's identity. Clip stats the stamp did
 * not place (the player's cell, off the board, "Paste only tiles without
 * stats") have none.
 */
function stampedClipStats(stamped: Board, clip: Clip, fx: number, fy: number): Set<number> {
  const pasted = new Set<number>()
  // The clip stats' identities by the cell they land on.
  const atCell = new Map<number, ClipStat[]>()
  for (const cs of clip.stats) {
    if (cs.id === undefined && cs.pid === undefined) continue
    const k = tileIndex(fx + cs.dx, fy + cs.dy)
    if (k < 0) continue
    const l = atCell.get(k)
    if (l) l.push(cs)
    else atCell.set(k, [cs])
  }
  if (atCell.size === 0) return pasted
  for (let j = 1; j < stamped.stats.length; j++) {
    const s = stamped.stats[j] as Stat
    if (s.id === undefined && s.pid === undefined) continue
    const l = atCell.get(tileIndex(s.x, s.y))
    if (l && l.some((cs) => (cs.id !== undefined && cs.id === s.id) || (cs.pid !== undefined && cs.pid === s.pid))) pasted.add(j)
  }
  return pasted
}

/**
 * True when the stamped (and settled) board holds a stat the stamp put back
 * with one of the clip's identities: the paste of a Cut that actually put a
 * cut stat back (identity.noteCutPasted). A paste that placed none of them
 * (on the player's cell, tiles only) leaves the Cut pastable (c1-2).
 */
export function stampPutBackIdentity(stamped: Board, clip: Clip, fx: number, fy: number): boolean {
  return stampedClipStats(stamped, clip, fx, fy).size > 0
}

/**
 * The stamped board of a float (a Move, or the paste of a Cut) with the
 * clip's identities settled against the rest of the world. The stamp writes
 * the clip's identities onto the pasted stats; one the world still holds
 * elsewhere after the stamp (a moved bind owner's program kept by the heir
 * that stayed, a moved member's group program that stayed with its owner) is
 * removed from the pasted stat, which then runs a new program. One whose
 * last holder the stamp itself removed (a Move onto the moved stat's own
 * bind partner) stays with the pasted stat: it is the only stat still
 * running that program. `world` is the world before the stamp.
 */
export function settleStampedIdentity(world: World, boardIndex: number, stamped: Board, clip: Clip, fx: number, fy: number): Board {
  const pasted = stampedClipStats(stamped, clip, fx, fy)
  if (pasted.size === 0) return stamped
  // Held by another stat of the stamped board, or by another board (the world's cached maps; I1 / I2 hold there).
  const sids = new Set<string>()
  const pids = new Set<string>()
  for (let j = 1; j < stamped.stats.length; j++) {
    if (pasted.has(j)) continue
    const s = stamped.stats[j] as Stat
    if (s.id !== undefined) sids.add(s.id)
    if (s.pid !== undefined && s.bindIndex <= 0) pids.add(s.pid)
  }
  const onOtherBoard = (at: StatLocation | null): boolean => at !== null && at.boardIndex !== boardIndex
  let stats: Stat[] | null = null
  for (const j of pasted) {
    const s = stamped.stats[j] as Stat
    const dropId = s.id !== undefined && (sids.has(s.id) || onOtherBoard(locateStat(world, s.id)))
    const dropPid = s.pid !== undefined && (pids.has(s.pid) || onOtherBoard(locateProgram(world, s.pid)))
    if (!dropId && !dropPid) continue
    const { id, pid, ...rest } = s
    stats ??= stamped.stats.slice()
    stats[j] = { ...rest, ...(!dropId && id !== undefined ? { id } : {}), ...(!dropPid && pid !== undefined ? { pid } : {}) }
  }
  return stats ? { ...stamped, stats } : stamped
}

/** The identity tokens a clip carries (`s<id>`, `p<pid>`): entries about them are "floating", not gone. */
export function clipIdentityTokens(clip: { readonly stats?: readonly ClipStat[] } | null | undefined): ReadonlySet<string> {
  const out = new Set<string>()
  for (const s of clip?.stats ?? []) {
    if (s.id !== undefined) out.add(`s${s.id}`)
    if (s.pid !== undefined) out.add(`p${s.pid}`)
  }
  return out
}

// ---------------------------------------------------------------------------
// References that follow their stat / program
// ---------------------------------------------------------------------------

/**
 * The board of a reference whose stat is away on no board: the board it was
 * on was deleted (or no longer exists) while the reference named it (c1-4),
 * or a change replaced the world with one that does not hold the stat (a
 * version restore, or undo / redo / a jump across one: k1-1). Such a
 * reference has `sid` and no `statIndex`, and shows nothing (no cell of
 * another board) until that stat is back.
 */
export const NO_BOARD = -1

/** A cell reference that may name a stat (editor.inspected, a placement prompt's ref; state/types CellRef). */
export interface StatCellRef {
  readonly boardIndex: number
  readonly x: number
  readonly y: number
  readonly statIndex?: number
  /** The identity of a stat this reference named that is not in the world now (lifted by a Move float, cut, its board deleted, left out by a restored version). */
  readonly sid?: string
}

/**
 * A cell reference with an optional stat (editor.inspected, a placement
 * prompt's ref) after a world change: the stat it named in `prevBoard` is
 * found again in `next` by its identity (index and cell follow it, also onto
 * another board). A stat that left the world drops `statIndex`, keeps the
 * cell and remembers its identity in `sid`; when that stat comes back (the
 * Move's stamp, the paste of a Cut, undo, cancel, a version restore) the
 * reference names it again wherever it is. `ref.boardIndex` must already be
 * in the new numbering; NO_BOARD when the reference's board is gone (a
 * deleted board), and then also while its stat is away. A reference whose
 * stat is away goes on NO_BOARD too when `next` has no board with its number
 * (a version restore with fewer boards, or undo / redo / a jump across one or
 * across an append: no boardMap said so), so it keeps its identity instead of
 * being dropped (c2-2). With `replacesWorld` the change replaced the whole
 * world (a version restore, or undo / redo / a jump across one:
 * HistoryEntry.replacesWorld): no board numbering connects `ref.boardIndex`
 * to `next`, so a stat that `next` does not hold goes on NO_BOARD wherever
 * the reference was, never onto the cell of the board that has its number
 * now (k1-1); one it holds is named where it is, as always. Returns `ref`
 * itself when nothing changed. A reference that names no identified stat (a
 * cell, the player) is returned as it is: the caller drops it when its board
 * is gone, and across a world replacement unless it is on the board shown,
 * whose number it keeps together with the view (history.worldChange, k2-1;
 * after Undo / Redo / a jump, the board they show: f1-1).
 */
export function followStatRef<T extends StatCellRef>(ref: T, prevBoard: Board | undefined, next: World, replacesWorld = false): T {
  const i = ref.statIndex
  if (i === undefined) {
    if (ref.sid === undefined) return ref
    const back = locateStat(next, ref.sid)
    if (!back) return ref.boardIndex >= 0 && (replacesWorld || next.boards[ref.boardIndex] === undefined) ? { ...ref, boardIndex: NO_BOARD } : ref
    const s = next.boards[back.boardIndex]?.stats[back.statIndex] as Stat
    const { sid: _sid, ...rest } = ref
    return { ...rest, boardIndex: back.boardIndex, statIndex: back.statIndex, x: s.x, y: s.y } as T
  }
  const nextBoard = ref.boardIndex >= 0 ? next.boards[ref.boardIndex] : undefined
  if (!prevBoard || (nextBoard && prevBoard.stats === nextBoard.stats)) return ref
  const sid = prevBoard.stats[i]?.id
  if (sid === undefined) return ref
  if (nextBoard) {
    const same = nextBoard.stats[i]
    if (same?.id === sid) return same.x === ref.x && same.y === ref.y ? ref : { ...ref, x: same.x, y: same.y }
    const j = boardIdentity(nextBoard).sids.get(sid)
    if (j !== undefined) {
      const s = nextBoard.stats[j] as Stat
      return { ...ref, statIndex: j, x: s.x, y: s.y }
    }
  }
  const elsewhere = locateStat(next, sid)
  if (elsewhere) {
    const s = next.boards[elsewhere.boardIndex]?.stats[elsewhere.statIndex] as Stat
    return { ...ref, boardIndex: elsewhere.boardIndex, statIndex: elsewhere.statIndex, x: s.x, y: s.y }
  }
  const { statIndex: _gone, ...cell } = ref
  return { ...cell, ...(nextBoard && !replacesWorld ? {} : { boardIndex: NO_BOARD }), sid } as T
}

/** A program reference that carries the identities it was opened with (code.CodeBufferRef). */
export interface IdentifiedRef extends StatLocation {
  /** The program it shows (Stat.pid of its code owner). */
  readonly pid?: string
  /** The stat it was opened on (Stat.id). */
  readonly sid?: string
}

/** `ref` with the identities of the stat and program it points at in `world` (the same object when it already has them). */
export function identifyRef<T extends IdentifiedRef>(world: World, ref: T): T {
  const board = world.boards[ref.boardIndex]
  const sid = statIdAt(board, ref.statIndex)
  const pid = programIdAt(board, ref.statIndex)
  if (sid === ref.sid && pid === ref.pid) return ref
  const { sid: _s, pid: _p, ...rest } = ref
  return { ...rest, ...(pid !== undefined ? { pid } : {}), ...(sid !== undefined ? { sid } : {}) } as T
}

/**
 * Where an identified program reference points in `world`: the program
 * (`pid`) shown on the stat it was opened on (`sid`) while that stat still
 * runs it, else on the program's owner. Null when the program is not in the
 * world (erased, cut, lifted by a Move: parked). A reference without a
 * program identity (a stat with an invalid bind runs no identified program)
 * follows its stat (`sid`): null while that stat is not in the world. One
 * with neither (an id-less world) cannot be followed: null unless `world`
 * still has the very same stat object at its place (`prev` given).
 */
export function resolveProgramRef(world: World, ref: IdentifiedRef, prev?: World): StatLocation & { readonly sid?: string } | null {
  const pid = ref.pid
  if (pid === undefined) {
    if (ref.sid !== undefined) {
      const board = world.boards[ref.boardIndex]
      if (board && ref.statIndex >= 1 && board.stats[ref.statIndex]?.id === ref.sid) return ref
      const at = locateStat(world, ref.sid)
      return at ? { ...at, sid: ref.sid } : null
    }
    if (!prev) return null
    const s = prev.boards[ref.boardIndex]?.stats[ref.statIndex]
    return s !== undefined && world.boards[ref.boardIndex]?.stats[ref.statIndex] === s ? ref : null
  }
  const hint = world.boards[ref.boardIndex]
  if (hint && ref.statIndex >= 1 && (ref.sid === undefined || hint.stats[ref.statIndex]?.id === ref.sid) && programIdAt(hint, ref.statIndex) === pid) return ref
  if (ref.sid !== undefined) {
    const at = locateStat(world, ref.sid)
    if (at && programIdAt(world.boards[at.boardIndex], at.statIndex) === pid) return { ...at, sid: ref.sid }
  }
  const owner = locateProgram(world, pid)
  if (!owner) return null
  const sid = statIdAt(world.boards[owner.boardIndex], owner.statIndex)
  return sid !== undefined ? { ...owner, sid } : owner
}

/** A short name for a program that left the world ("@guard" or "Object"), from the board it was last on. */
export function programLabel(board: Board | undefined, statIndex: number): string {
  if (!board || !board.stats[statIndex]) return 'Object'
  const code = resolveCode(board, statIndex)
  if (code.startsWith('@')) {
    const end = code.indexOf('\r')
    const name = bstrToUnicode(code.slice(1, end < 0 ? undefined : end)).trim()
    if (name !== '') return `@${name}`
  }
  return 'Object'
}

// ---------------------------------------------------------------------------
// Where a parked identity was last seen (history worlds)
// ---------------------------------------------------------------------------

export interface LastSeen {
  /**
   * Its board in the live board numbering. 'deleted' when a board operation
   * since deleted that board (a boardMap removed it, or the boards kept their
   * numbers and the live world has no such board: the undo of an append);
   * 'unknown' when a change since replaced the world (a version restore, or
   * undo / redo / a jump across one), so no numbering leads to the live
   * world: the board may be another one there, or there under another
   * number (c2-1).
   */
  readonly board: number | 'deleted' | 'unknown'
  /** The title of that board where it was last seen (names a deleted board). */
  readonly boardTitle: string
  readonly x: number
  readonly y: number
  /** Its program's name when it is a program ("@guard"). */
  readonly label: string
  /** For a program (`p<pid>`): its bytes there, so a row can name the line an entry is about (br-6). */
  readonly code?: ByteString
}

/** A history stack entry as lastSeen reads it (history.HistoryEntry). */
interface StackEntry {
  readonly world: World
  /** `boardMap[i]`: the index in `world` of board i on the entry's other side (toward the live world); absent when boards kept their numbers. */
  readonly boardMap?: readonly (number | null)[]
  /** The entry replaced the whole world (a version restore): no numbering connects its two sides. */
  readonly replacesWorld?: boolean
}

interface HistoryLike {
  readonly past: readonly StackEntry[]
  readonly future: readonly StackEntry[]
}

const LAST_SEEN = new WeakMap<object, Map<string, LastSeen | null>>()
/** History worlds searched for a parked identity (newest first). */
export const LAST_SEEN_DEPTH = 100

/**
 * Board `board` of `stack[k].world` in the live numbering: carried across
 * each entry from k toward the live world (the end of the stack) through
 * the inverse of its board renumbering. 'unknown' when one of them replaced
 * the world (a version restore: no numbering crosses it, so not even a
 * deletion before it says anything about the live world); else 'deleted'
 * when one of them deleted that board (or a world on the way has no board
 * with that number).
 */
function toLiveBoard(stack: readonly StackEntry[], k: number, board: number, live: World | undefined): LastSeen['board'] {
  for (let m = k; m < stack.length; m++) if ((stack[m] as StackEntry).replacesWorld) return 'unknown'
  let b = board
  for (let m = k; m < stack.length; m++) {
    const e = stack[m] as StackEntry
    if (e.boardMap) {
      b = e.boardMap.indexOf(b)
      if (b < 0) return 'deleted'
    }
    const other = m + 1 < stack.length ? (stack[m + 1] as StackEntry).world : live
    if (other && b >= other.boards.length) return 'deleted'
  }
  return b
}

function titleOf(board: Board): string {
  const t = bstrToUnicode(board.title).trim()
  return t === '' ? 'Untitled' : t
}

/**
 * Where an identity (`s<id>` or `p<pid>`) was last in this session's
 * history (the newest undo, then redo, world that holds it), for the
 * location of a "no longer in the world" row, with its board in the live
 * numbering (`live`, the current world; boards renumbered since are
 * followed, a board deleted since gives `board: 'deleted'`, c1-3, and a
 * version restore since `board: 'unknown'`, c2-1). Null when history does
 * not have it (e.g. after a reload). Memoized per history state.
 */
export function lastSeen(history: HistoryLike, token: string, live?: World): LastSeen | null {
  let memo = LAST_SEEN.get(history)
  if (!memo) LAST_SEEN.set(history, (memo = new Map()))
  const key = `${token}|${live ? live.boards.length : -1}`
  if (memo.has(key)) return memo.get(key) ?? null
  const kind = token[0]
  const t = token.slice(1)
  let found: LastSeen | null = null
  let searched = 0
  search: for (const stack of [history.past, history.future]) {
    for (let k = stack.length - 1; k >= 0 && searched < LAST_SEEN_DEPTH; k--, searched++) {
      const w = (stack[k] as StackEntry).world
      const at = kind === 's' ? locateStat(w, t) : kind === 'p' ? locateProgram(w, t) : null
      if (!at) continue
      const b = w.boards[at.boardIndex] as Board
      const s = b.stats[at.statIndex] as Stat
      found = { board: toLiveBoard(stack, k, at.boardIndex, live), boardTitle: titleOf(b), x: s.x, y: s.y, label: programLabel(b, at.statIndex), ...(kind === 'p' ? { code: resolveCode(b, at.statIndex) } : {}) }
      break search
    }
  }
  memo.set(key, found)
  return found
}
