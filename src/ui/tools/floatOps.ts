/**
 * Float operations installed into the editor slice (BUILD-PLAN §4.3,
 * UI-SPEC §8.2–§8.4), built on core copyRegion / removeStat / eraseTile /
 * pasteClip:
 *
 * - copy: core copyRegion of the selected cells (the player is recorded as
 *   its Under tile), tagged with its source {worldId, boardIndex}, the board
 *   it came from and the player's clip cell. It records the stats'
 *   identities (state/identity.ts); the editor keeps them for a Move and
 *   strips them for anything that copies (Duplicate, Copy, pastes).
 * - lift (Move): vacated stat cells reveal their Under (core removeStat);
 *   vacated statless cells get the erase rule (core eraseTile, "Erase leaves"
 *   setting); the player's cell is skipped.
 * - stamp (pure; the canvas previews floats with it): core pasteClip with the float's Skip-empty / Under options; on the
 *   same board, code shared with a stat outside the clip stays shared when
 *   that owner still has identical code ('share-identical'); on another
 *   board each copy owns its code. A paste that needs more stats than are
 *   free is refused as a whole. **A Move keeps stat indices** (relative
 *   order of every stat, S-CYC-4): pasteClip appends, then the moved stats
 *   are put back at their original positions in the stat order (links and
 *   binds renumbered). If that would break a bind (an owner moved away from
 *   members that stayed), the appended order is kept, which is still valid.
 */

import type { Board } from '../../core/model'
import { BOARD_WIDTH, inBoard, tileIndex } from '../../core/model'
import { clipWithoutStats, copyRegion, eraseTile, freeStatSlots, pasteClip, removeStat, unbindStat } from '../../core/ops'
import type { Clip, PasteResult } from '../../core/ops'
import type { FloatOps, FloatStampResult } from '../../state/slices/editor'
import { isCoreClip, programName } from '../../state/slices/editor'
import type { ClipRef, Float, Selection } from '../../state/types'
import type { GetState } from './shared'
import { eraseColour, plural, replaceBoard, statNeedMessage } from './shared'

/** A clip as WP3 creates it: a core Clip plus where it came from. */
export interface ToolClip extends Clip {
  readonly source?: { readonly worldId: string; readonly boardIndex: number }
  /** The board the clip was copied from (before a Move lifted it). */
  readonly sourceBoard?: Board
  /** The 60×25 selection it was copied with. */
  readonly sourceMask?: Uint8Array
  /** Clip cell index (row-major) where the player stood (copied as its Under tile), or -1. */
  readonly playerCell?: number
  /** Set by a Cut: its token (state/identity CutMark; its stats keep their identities while the Cut is pastable). */
  readonly cut?: { readonly token: string }
}

let contextGet: GetState | null = null

/** Store access for prefs (Erase leaves), the world ID and notices. Set by installToolServices. */
export function setFloatOpsContext(get: GetState | null): void {
  contextGet = get
}

export function asToolClip(c: ClipRef): ToolClip | null {
  return isCoreClip(c) ? (c as ToolClip) : null
}

/** Core copyRegion of a selection, tagged for WP3 (§8.1). */
export function copySelectionClip(board: Board, selection: Selection, source?: { worldId: string; boardIndex: number }): ToolClip {
  const rect = selection.bounds ?? { x: 1, y: 1, w: BOARD_WIDTH, h: 25 }
  const clip = copyRegion(board, rect, { mask: selection.mask })
  const p = board.stats[0]
  let playerCell = -1
  if (p && inBoard(p.x, p.y) && selection.mask[tileIndex(p.x, p.y)]) {
    const cx = p.x - clip.x
    const cy = p.y - clip.y
    if (cx >= 0 && cx < clip.w && cy >= 0 && cy < clip.h) playerCell = cy * clip.w + cx
  }
  return { ...clip, ...(source ? { source } : {}), sourceBoard: board, sourceMask: selection.mask, playerCell }
}

/** Indices (ascending) of the non-player stats standing on masked cells. */
export function statsOnMask(board: Board, mask: Uint8Array): number[] {
  const out: number[] = []
  for (let i = 1; i < board.stats.length; i++) {
    const s = board.stats[i]
    const ti = tileIndex(s.x, s.y)
    if (ti >= 0 && mask[ti]) out.push(i)
  }
  return out
}

/** Move's lift (§8.2): stat cells reveal their Under, statless cells get the erase rule, the player stays. */
export function liftRegion(board: Board, mask: Uint8Array, colour?: number): Board {
  const lifted = statsOnMask(board, mask)
  const statCells = new Set(lifted.map((i) => tileIndex(board.stats[i].x, board.stats[i].y)))
  let b = board
  for (let k = lifted.length - 1; k >= 0; k--) b = removeStat(b, lifted[k]).board
  const p = board.stats[0]
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || statCells.has(i)) continue
    const x = (i % BOARD_WIDTH) + 1
    const y = Math.floor(i / BOARD_WIDTH) + 1
    if (p && p.x === x && p.y === y) continue
    b = eraseTile(b, x, y, colour === undefined ? {} : { color: colour }).board
  }
  return b
}

/**
 * Put moved stats back at their original places in the stat order (see
 * module comment). `lifted` = B indices removed by the lift; returns null
 * when the bookkeeping does not line up or a bind would become invalid.
 */
export function restoreMoveOrder(B: Board, lifted: readonly number[], result: PasteResult, clip: Clip, fx: number, fy: number): Board | null {
  const R = result.board
  const liftedSet = new Set(lifted)
  const lMap: number[] = []
  for (let i = 0; i < B.stats.length; i++) if (!liftedSet.has(i)) lMap.push(i)
  const pasteRemoved = new Set(result.report.removedStats.map((r) => r.index))
  const key: number[] = []
  for (let j = 0; j < lMap.length; j++) if (!pasteRemoved.has(j)) key.push(lMap[j])
  const refusedCells = new Set(result.report.refused.map((r) => tileIndex(r.x, r.y)))
  const placed: number[] = []
  for (const cs of clip.stats) {
    const x = fx + cs.dx
    const y = fy + cs.dy
    if (!inBoard(x, y) || refusedCells.has(tileIndex(x, y))) continue
    placed.push(cs.sourceIndex)
  }
  if (placed.length !== result.report.addedStats.length || key.length + placed.length !== R.stats.length) return null
  key.push(...placed)
  const order = R.stats.map((_, r) => r).sort((a, b) => (a === 0 ? -1 : b === 0 ? 1 : key[a] - key[b] || a - b))
  if (order[0] !== 0) return null
  if (order.every((r, n) => r === n)) return R
  const inv: number[] = new Array<number>(order.length)
  order.forEach((r, n) => {
    inv[r] = n
  })
  const map = (v: number): number => (v >= 0 && v < inv.length ? inv[v] : v)
  const stats = order.map((r) => {
    const s = R.stats[r]
    const follower = map(s.follower)
    const leader = map(s.leader)
    const bindIndex = s.bindIndex > 0 ? map(s.bindIndex) : s.bindIndex
    return follower === s.follower && leader === s.leader && bindIndex === s.bindIndex ? s : { ...s, follower, leader, bindIndex }
  })
  for (let n = 1; n < stats.length; n++) {
    const b = stats[n].bindIndex
    if (b > 0 && (b >= n || stats[b].bindIndex !== 0)) return null
  }
  return { ...R, stats }
}

/** Stats that would be removed from the target cells of a paste (non-player stats under in-board masked clip cells). */
function statsUnderTarget(board: Board, clip: Clip, fx: number, fy: number): number {
  const cells = new Set<number>()
  for (let cy = 0; cy < clip.h; cy++) {
    for (let cx = 0; cx < clip.w; cx++) {
      if (!clip.mask[cy * clip.w + cx]) continue
      const ti = tileIndex(fx + cx, fy + cy)
      if (ti >= 0) cells.add(ti)
    }
  }
  let n = 0
  for (let i = 1; i < board.stats.length; i++) {
    const ti = tileIndex(board.stats[i].x, board.stats[i].y)
    if (ti >= 0 && cells.has(ti)) n++
  }
  return n
}

export interface StampNotice {
  readonly message: string
  readonly action?: { readonly label: string; readonly commandId?: string; readonly args?: unknown; readonly run?: () => void }
}

export type StampPlan =
  | { readonly ok: true; readonly board: Board; readonly label: string; readonly messages: string[]; readonly notices: StampNotice[] }
  | { readonly ok: false; readonly reason: 'budget' | 'invalid'; readonly message: string }

function verbOf(f: Float): string {
  return f.origin === 'move' ? 'Move' : f.origin === 'duplicate' ? 'Duplicate' : 'Paste'
}

/** Pure planning of a float stamp (no side effects); `worldId` decides "same board" for binds. */
export function planStamp(board: Board, f: Float, worldId: string | undefined): StampPlan {
  const clip = asToolClip(f.clip)
  if (!clip) return { ok: false, reason: 'invalid', message: "This clip can't be pasted" }
  const sameBoard = f.origin === 'move' || (clip.source !== undefined && clip.source.boardIndex === f.boardIndex && (worldId === undefined || clip.source.worldId === worldId))
  const res = pasteClip(board, clip, f.x, f.y, {
    skipEmpty: f.skipEmpty,
    under: f.underMode,
    outsideBinds: sameBoard ? 'share-identical' : 'copy',
  })
  if (res.report.statsShort > 0) {
    const need = res.report.addedStats.length + res.report.refused.filter((r) => r.reason === 'stat-limit').length
    const free = freeStatSlots(board) + statsUnderTarget(board, clip, f.x, f.y)
    return { ok: false, reason: 'budget', message: statNeedMessage(Math.max(need, clip.stats.length), free) }
  }
  let next = res.board
  if (f.origin === 'move' && clip.sourceBoard && clip.sourceMask) {
    const lifted = statsOnMask(clip.sourceBoard, clip.sourceMask)
    // The lift is deterministic; only reorder if `board` is that lift.
    const reordered = restoreMoveOrder(clip.sourceBoard, lifted, res, clip, f.x, f.y)
    if (reordered && board.stats.length === clip.sourceBoard.stats.length - lifted.length) next = reordered
  }
  const n = clip.stats.length
  const messages: string[] = []
  const notices: StampNotice[] = []
  if (res.report.refused.some((r) => r.reason === 'player')) messages.push("The player's cell was skipped; the player stays where it is.")
  if (res.report.offBoard > 0) messages.push(`${plural(res.report.offBoard, 'cell')} outside the board ${res.report.offBoard === 1 ? 'was' : 'were'} left out.`)
  if (f.origin !== 'move' && clip.playerCell !== undefined && clip.playerCell >= 0) {
    const x = f.x + (clip.playerCell % clip.w)
    const y = f.y + Math.floor(clip.playerCell / clip.w)
    notices.push({
      message: "The player wasn't copied; each board has exactly one.",
      ...(inBoard(x, y) ? { action: { label: 'Move player here', commandId: 'player.moveHere', args: { x, y } } } : {}),
    })
  }
  if (f.origin !== 'move') {
    const added = new Set(res.report.addedStats)
    const shared = res.report.addedStats.filter((i) => {
      const b = next.stats[i]?.bindIndex ?? 0
      return b > 0 && !added.has(b)
    })
    if (shared.length > 0) {
      const owner = next.stats[next.stats[shared[0]].bindIndex]
      const name = owner ? programName(owner.code) : ''
      notices.push({
        message: `${shared.length} pasted object${shared.length === 1 ? '' : 's'} share${shared.length === 1 ? 's' : ''} code with ${name ? `@${name}` : 'an object on this board'}.`,
        action: { label: 'Make independent copies', run: () => makeIndependent(f.boardIndex, shared) },
      })
    } else if (!sameBoard) {
      const copies = clip.stats.filter((s) => s.sharedOutside && s.bindTo < 0)
      if (copies.length > 0) {
        const bytes = copies[0].code.length
        notices.push({ message: `${copies.length} object${copies.length === 1 ? '' : 's'} got ${copies.length === 1 ? 'its' : 'their'} own copy of shared code (+${bytes.toLocaleString('en-US')} B each).` })
      }
    }
  }
  const label = `${verbOf(f)} ${clip.w}×${clip.h}${n ? ` (${plural(n, 'stat')})` : ''}`
  return { ok: true, board: next, label, messages, notices }
}

/** Toast action "Make independent copies": give each listed stat its own code (core unbindStat). */
function makeIndependent(boardIndex: number, indices: readonly number[]): void {
  const get = contextGet
  if (!get) return
  get().doc.apply(
    'Make independent copies',
    (w) => {
      let b = w.boards[boardIndex]
      if (!b || b.parseError !== undefined) return w
      for (const i of indices) if (i > 0 && i < b.stats.length && b.stats[i].bindIndex > 0) b = unbindStat(b, i)
      return replaceBoard(w, boardIndex, b)
    },
    { boardIndex },
  )
}

/**
 * The float with its stat cells dropped ("Paste only tiles without stats", §8.4). It carries no stats, so
 * it is no paste of a Cut either: the Cut mark is dropped and the Cut stays pastable (c1-2).
 */
export function floatWithoutStats(f: Float): Float | null {
  const clip = asToolClip(f.clip)
  if (!clip) return null
  const { cut: _cut, ...tiles } = clipWithoutStats(clip) as ToolClip
  return { ...f, clip: { ...tiles, ...(clip.source ? { source: clip.source } : {}), playerCell: -1 } as ToolClip }
}

/** The FloatOps WP3 installs (see module comment). */
export const TOOL_FLOAT_OPS: FloatOps = Object.freeze({
  copy(board: Board, selection: Selection, source: { readonly worldId: string; readonly boardIndex: number }): ClipRef {
    return copySelectionClip(board, selection, { worldId: source.worldId, boardIndex: source.boardIndex })
  },
  lift(board: Board, selection: Selection): Board {
    const colour = contextGet ? eraseColour(contextGet()) : undefined
    return liftRegion(board, selection.mask, colour)
  },
  stamp(board: Board, f: Float): FloatStampResult {
    // Pure: the board canvas also stamps on every render to preview the float.
    const plan = planStamp(board, f, contextGet?.().doc.worldId)
    if (!plan.ok) return { refused: plan.message }
    return { board: plan.board, label: plan.label, messages: plan.messages }
  },
})
