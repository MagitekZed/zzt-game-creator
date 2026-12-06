/**
 * Copy, paste and delete of board regions (DESIGN §3.8, UI-SPEC §8).
 *
 * ZZT's own editor has no block copy; these operations follow the engine's
 * rules for every cell they touch: the player is never copied or overwritten,
 * stats removed from the target go through RemoveStat, the stat limit is
 * AddStat's, and code travels by value (04 X-ZZTED-1 avoided).
 */

import { BOARD_HEIGHT, BOARD_TILES, BOARD_WIDTH, MAX_STATS_INCLUDING_PLAYER, inBoard, tileIndex } from '../model'
import type { Board, ByteString, Stat } from '../model'
import { E, getElement } from '../elements'
import { assertByte, assertCoord, assertInteger } from './args'
import { codeOf, codeOwner } from './binds'
import { BoardDraft } from './draft'
import type { EditReport } from './report'
import { eraseOnDraft } from './tiles'

/** A rectangle of cells: top-left (x, y), 1-based, and its size w x h. */
export interface Rect {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

/** A stat carried by a Clip. Position and links are relative to the clip. */
export interface ClipStat {
  /** 0-based column and row inside the clip. */
  readonly dx: number
  readonly dy: number
  /** Its index on the board it was copied from (informational). */
  readonly sourceIndex: number
  readonly stepX: number
  readonly stepY: number
  readonly cycle: number
  readonly p1: number
  readonly p2: number
  readonly p3: number
  /** Index into Clip.stats of the linked stat, or the source's negative value (-1 none, <= -2 transient; 04 S-CENT-1). */
  readonly follower: number
  readonly leader: number
  readonly underElement: number
  readonly underColor: number
  readonly dataPos: number
  /** The code the stat runs, by value (resolved through #bind). */
  readonly code: ByteString
  /** Index into Clip.stats of the earlier clip stat it shares code with, or -1 when it heads its group in the clip. */
  readonly bindTo: number
  /** On the source board its code was shared with a stat outside the clip. */
  readonly sharedOutside: boolean
  /**
   * Editor identity of the copied stat (Stat.id) and, on the head of a clip
   * group (`bindTo` -1), of the program the group ran on the source board
   * (Stat.pid of its code owner: the head itself, or an owner outside the
   * clip). Opaque to core: copyRegion records them, pasteClip writes them
   * back. The editor decides whether a paste keeps them (a Move or the paste
   * of a Cut) or strips them first (a copy is a new stat and a new program),
   * and settles a program identity the board still holds elsewhere.
   */
  readonly id?: string
  readonly pid?: string
}

/**
 * Copied cells (DESIGN §3.8, UI-SPEC §8.1). Arrays are row-major, w x h.
 * Raw pointer/pad bytes are not carried.
 */
export interface Clip {
  readonly w: number
  readonly h: number
  /** Board position the clip was copied from (top-left). */
  readonly x: number
  readonly y: number
  /** 1 = the cell is part of the clip; 0 = not selected (paste leaves the target cell alone). */
  readonly mask: Uint8Array
  readonly elements: Uint8Array
  readonly colors: Uint8Array
  /** In source index order (relative tick order is kept, 04 S-CYC-4). */
  readonly stats: readonly ClipStat[]
}

function clampRect(rect: Rect): { left: number; top: number; right: number; bottom: number } {
  assertInteger(rect.x, 'rect.x')
  assertInteger(rect.y, 'rect.y')
  assertInteger(rect.w, 'rect.w')
  assertInteger(rect.h, 'rect.h')
  const left = Math.max(1, rect.x)
  const top = Math.max(1, rect.y)
  const right = Math.min(BOARD_WIDTH, rect.x + rect.w - 1)
  const bottom = Math.min(BOARD_HEIGHT, rect.y + rect.h - 1)
  if (rect.w < 1 || rect.h < 1 || left > right || top > bottom) {
    throw new RangeError(`rect ${JSON.stringify(rect)} covers no cell of the board`)
  }
  return { left, top, right, bottom }
}

function assertBoardMask(mask: Uint8Array | undefined): void {
  if (mask !== undefined && mask.length !== BOARD_TILES) {
    throw new RangeError(`a selection mask has ${BOARD_TILES} cells (60x25), got ${mask.length}`)
  }
}

/**
 * Copies the cells of `rect` (clipped to the board) that are selected in
 * `opts.mask` (a 60x25 selection, index (y-1)*60+(x-1); default: all).
 * - Tiles and colours as stored; **the player is never copied**: the player's
 *   cell holds stat 0's Under tile (UI-SPEC §8.2).
 * - Every non-player stat whose X/Y is a copied cell, in index order, with
 *   all fields, Under and DataPos.
 * - Code by value. Members of one bind group inside the clip stay one group
 *   (the first copied member heads it); a member whose group owner is outside
 *   the clip carries the code itself (`sharedOutside` records it).
 * - Leader/Follower pointing at a copied stat become clip indices; links to
 *   anything else (including the player) become -1; negative values are kept.
 * - The editor identities are recorded, never interpreted: every stat's
 *   Stat.id, and on each clip group head the Stat.pid of the program its
 *   group runs (also when that program's owner is outside the clip).
 * Reading a read-only (undecodable) board is allowed; its best-effort decode is copied.
 */
export function copyRegion(board: Board, rect: Rect, opts: { readonly mask?: Uint8Array } = {}): Clip {
  const { left, top, right, bottom } = clampRect(rect)
  assertBoardMask(opts.mask)
  const w = right - left + 1
  const h = bottom - top + 1
  const mask = new Uint8Array(w * h)
  const elements = new Uint8Array(w * h)
  const colors = new Uint8Array(w * h)
  const player = board.stats[0]
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const bi = tileIndex(x, y)
      if (opts.mask !== undefined && opts.mask[bi] === 0) continue
      const ci = (y - top) * w + (x - left)
      mask[ci] = 1
      if (player !== undefined && player.x === x && player.y === y) {
        elements[ci] = player.underElement
        colors[ci] = player.underColor
      } else {
        elements[ci] = board.elements[bi] as number
        colors[ci] = board.colors[bi] as number
      }
    }
  }

  const copied: number[] = []
  for (let i = 1; i < board.stats.length; i++) {
    const s = board.stats[i] as Stat
    if (s.x < left || s.x > right || s.y < top || s.y > bottom) continue
    if (mask[(s.y - top) * w + (s.x - left)] === 0) continue
    copied.push(i)
  }
  const clipIndex = new Map<number, number>(copied.map((src, k) => [src, k]))
  const owners = board.stats.map((_, i) => codeOwner(board.stats, i))
  const groupHead = new Map<number, number>()
  const remapLink = (v: number): number => (v < 0 ? v : (clipIndex.get(v) ?? -1))

  const stats: ClipStat[] = copied.map((src, k) => {
    const s = board.stats[src] as Stat
    const owner = owners[src] as number
    let bindTo = -1
    let sharedOutside = false
    if (owner >= 0) {
      const head = groupHead.get(owner)
      if (head === undefined) groupHead.set(owner, k)
      else bindTo = head
      sharedOutside = owners.some((o, j) => o === owner && j !== src && !clipIndex.has(j))
    }
    // The program the group runs, on its clip head (opaque editor identity).
    const pid = bindTo < 0 && owner >= 1 ? board.stats[owner]?.pid : undefined
    return {
      dx: s.x - left,
      dy: s.y - top,
      sourceIndex: src,
      stepX: s.stepX,
      stepY: s.stepY,
      cycle: s.cycle,
      p1: s.p1,
      p2: s.p2,
      p3: s.p3,
      follower: remapLink(s.follower),
      leader: remapLink(s.leader),
      underElement: s.underElement,
      underColor: s.underColor,
      dataPos: s.dataPos,
      code: codeOf(board.stats, src),
      bindTo,
      sharedOutside,
      ...(s.id !== undefined ? { id: s.id } : {}),
      ...(pid !== undefined ? { pid } : {}),
    }
  })
  return { w, h, x: left, y: top, mask, elements, colors, stats }
}

/** The same clip without its stats and the cells they stand on ("Paste only tiles without stats", UI-SPEC §8.4). */
export function clipWithoutStats(clip: Clip): Clip {
  const mask = clip.mask.slice()
  for (const s of clip.stats) mask[s.dy * clip.w + s.dx] = 0
  return { ...clip, mask, stats: [] }
}

export interface PasteOptions {
  /** Clip cells holding Empty and no stat leave the target unchanged (UI-SPEC §8.3 "Skip empty tiles"). */
  readonly skipEmpty?: boolean
  /**
   * 'keep' (default): pasted stats keep their copied Under and tile colour.
   * 'destination': each stat is put on the target like AddStat after
   * BoardPrepareTileForPlacement: Under = the target tile (Water/Fake stay,
   * anything else becomes Empty keeping its colour) and on a PlaceableOnTop
   * tile the colour takes its background (`(c and $0F) + (bg and $70)`).
   */
  readonly under?: 'keep' | 'destination'
  /**
   * 'copy' (default): a pasted group whose owner was outside the clip gets
   * its own copy of the code. 'share-identical': it binds instead to an
   * existing code owner on the target board that has byte-identical code, if
   * there is one (the lowest such stat; UI-SPEC §8.4).
   */
  readonly outsideBinds?: 'copy' | 'share-identical'
}

export interface PasteReport extends EditReport {
  /** Selected clip cells that fell outside the board. */
  readonly offBoard: number
  /** Stats the paste needed beyond the free slots (0 when every stat fit). */
  readonly statsShort: number
}

export interface PasteResult {
  readonly board: Board
  readonly report: PasteReport
}

function assertClip(clip: Clip): void {
  const n = clip.w * clip.h
  assertInteger(clip.w, 'clip.w')
  assertInteger(clip.h, 'clip.h')
  if (clip.w < 1 || clip.h < 1 || clip.mask.length !== n || clip.elements.length !== n || clip.colors.length !== n) {
    throw new RangeError('malformed clip: w x h does not match its arrays')
  }
  clip.stats.forEach((s, k) => {
    if (s.dx < 0 || s.dx >= clip.w || s.dy < 0 || s.dy >= clip.h) throw new RangeError(`clip stat ${k} lies outside the clip`)
    if (s.bindTo >= k) throw new RangeError(`clip stat ${k} binds forward to ${s.bindTo}`)
    if (s.leader >= clip.stats.length || s.follower >= clip.stats.length) throw new RangeError(`clip stat ${k} links outside the clip`)
  })
}

interface TargetCell {
  readonly ci: number
  readonly bx: number
  readonly by: number
  /** Clip stat indices standing on this cell. */
  readonly clipStats: readonly number[]
}

/**
 * Pastes `clip` with its top-left cell at (x, y) (DESIGN §3.8, UI-SPEC §8.4):
 * - Selected clip cells outside the board are dropped (counted in `offBoard`).
 * - The player's cell is never overwritten: that clip cell (and any stat on
 *   it) is skipped and reported as refused.
 * - Every non-player stat on a target cell is removed with RemoveStat
 *   (in descending index order, so code ownership passes on and links are
 *   cut as the engine would).
 * - Clip stats are appended in clip order (relative tick order kept).
 *   Binds inside the clip are re-pointed to the pasted copies (the first
 *   pasted member of a group owns the code); a member whose group head is not
 *   pasted owns a copy. Leader/Follower links are remapped, links to stats
 *   that were not pasted become -1.
 * - Editor identities carried by the clip (ClipStat.id / pid) are written
 *   back: every pasted stat keeps its `id`; the pasted owner of a group gets
 *   the program identity its clip group head carried. A member, also one
 *   bound to an existing owner by 'share-identical', never gets one. (The
 *   editor removes a program identity the board still holds elsewhere.)
 * - Stat limit: statted cells are accepted in clip order while the board
 *   stays within 151 stats (counting the stats each cell's removal frees);
 *   the others are not placed at all (the target cell is left untouched) and
 *   are refused with 'stat-limit' (`statsShort` says how many slots were missing).
 */
export function pasteClip(board: Board, clip: Clip, x: number, y: number, opts: PasteOptions = {}): PasteResult {
  assertCoord(x, y)
  assertClip(clip)
  const d = new BoardDraft(board)
  const player = board.stats[0]
  const statsAt = new Map<number, number[]>()
  clip.stats.forEach((s, k) => {
    const ci = s.dy * clip.w + s.dx
    const list = statsAt.get(ci)
    if (list) list.push(k)
    else statsAt.set(ci, [k])
  })

  // 1. Target cells.
  let offBoard = 0
  const cells: TargetCell[] = []
  for (let cy = 0; cy < clip.h; cy++) {
    for (let cx = 0; cx < clip.w; cx++) {
      const ci = cy * clip.w + cx
      if (clip.mask[ci] === 0) continue
      const bx = x + cx
      const by = y + cy
      if (!inBoard(bx, by)) {
        offBoard++
        continue
      }
      const clipStats = statsAt.get(ci) ?? []
      if (opts.skipEmpty === true && clip.elements[ci] === E.EMPTY && clipStats.length === 0) continue
      if (player !== undefined && player.x === bx && player.y === by) {
        d.refuse(bx, by, 'player')
        continue
      }
      cells.push({ ci, bx, by, clipStats })
    }
  }

  // 2. Stat budget (AddStat's limit, 151 including the player).
  const existingAt = new Map<number, number[]>()
  board.stats.forEach((s, i) => {
    if (i === 0) return
    const bi = tileIndex(s.x, s.y)
    if (bi < 0) return
    const list = existingAt.get(bi)
    if (list) list.push(i)
    else existingAt.set(bi, [i])
  })
  const has = (c: TargetCell): number => existingAt.get(tileIndex(c.bx, c.by))?.length ?? 0
  let total = board.stats.length
  for (const c of cells) if (c.clipStats.length === 0) total -= has(c)
  const statted = cells
    .filter((c) => c.clipStats.length > 0)
    .sort((a, b) => (a.clipStats[0] as number) - (b.clipStats[0] as number))
  const refusedCells = new Set<TargetCell>()
  let statsShort = 0
  for (const c of statted) {
    const delta = c.clipStats.length - has(c)
    if (total + delta <= MAX_STATS_INCLUDING_PLAYER) total += delta
    else {
      refusedCells.add(c)
      statsShort += total + delta - MAX_STATS_INCLUDING_PLAYER
      d.refuse(c.bx, c.by, 'stat-limit')
    }
  }
  const accepted = cells.filter((c) => !refusedCells.has(c))

  // 3. Remove the target's stats (descending, so lower indices stay valid).
  const targetTiles = new Set(accepted.map((c) => tileIndex(c.bx, c.by)))
  const toRemove: number[] = []
  board.stats.forEach((s, i) => {
    if (i > 0 && targetTiles.has(tileIndex(s.x, s.y))) toRemove.push(i)
  })
  for (let k = toRemove.length - 1; k >= 0; k--) d.removeStat(toRemove[k] as number)

  // 4. Tiles, and the Under each pasted stat gets.
  const destUnder = new Map<number, { element: number; color: number }>()
  for (const c of accepted) {
    const element = clip.elements[c.ci] as number
    let color = clip.colors[c.ci] as number
    if (c.clipStats.length > 0 && opts.under === 'destination') {
      let t = d.tile(c.bx, c.by)
      if (!getElement(t.element).placeableOnTop) {
        d.setTile(c.bx, c.by, E.EMPTY, t.color)
        t = { element: E.EMPTY, color: t.color }
      }
      destUnder.set(c.ci, t)
      if (getElement(t.element).placeableOnTop) color = (color & 0x0f) + (t.color & 0x70)
    }
    d.setTile(c.bx, c.by, element, color)
  }

  // 5. Stats, appended in clip order.
  const placed = new Map<number, TargetCell>()
  for (const c of accepted) for (const k of c.clipStats) placed.set(k, c)
  const finalIndex = new Array<number>(clip.stats.length).fill(-1)
  let next = d.stats.length
  clip.stats.forEach((_, k) => {
    if (placed.has(k)) finalIndex[k] = next++
  })
  const groupRoot: number[] = []
  const groupOutside: boolean[] = []
  clip.stats.forEach((s, k) => {
    groupRoot[k] = s.bindTo >= 0 ? (groupRoot[s.bindTo] as number) : k
    const root = groupRoot[k] as number
    groupOutside[root] = (groupOutside[root] ?? false) || s.sharedOutside
  })
  const groupOwner = new Map<number, number>()
  const link = (v: number): number => (v < 0 ? v : (finalIndex[v] as number))
  clip.stats.forEach((s, k) => {
    const c = placed.get(k)
    if (c === undefined) return
    const root = groupRoot[k] as number
    let owner = groupOwner.get(root)
    if (owner === undefined && opts.outsideBinds === 'share-identical' && groupOutside[root] === true && s.code !== '') {
      const match = d.stats.findIndex((t, i) => i > 0 && t.bindIndex === 0 && t.code === s.code)
      if (match > 0) {
        owner = match
        groupOwner.set(root, match)
      }
    }
    const under = destUnder.get(c.ci) ?? { element: s.underElement, color: s.underColor }
    const pid = owner === undefined ? clip.stats[root]?.pid : undefined
    const stat: Stat = {
      x: c.bx,
      y: c.by,
      stepX: s.stepX,
      stepY: s.stepY,
      cycle: s.cycle,
      p1: s.p1,
      p2: s.p2,
      p3: s.p3,
      follower: link(s.follower),
      leader: link(s.leader),
      underElement: under.element,
      underColor: under.color,
      dataPos: s.dataPos,
      code: owner === undefined ? s.code : '',
      bindIndex: owner ?? 0,
      ...(s.id !== undefined ? { id: s.id } : {}),
      ...(pid !== undefined ? { pid } : {}),
    }
    const index = d.pushStat(stat)
    if (owner === undefined) groupOwner.set(root, index)
  })

  const { board: result, report } = d.finish()
  return { board: result, report: { ...report, offBoard, statsShort } }
}

/**
 * Erases every cell of `rect` (selected in `opts.mask`) with the editor's
 * erase rule (tiles.ts eraseTile: stats removed, Empty keeping the colour
 * unless `opts.color`), row by row. The player's cell is skipped (reported).
 */
export function deleteRegion(
  board: Board,
  rect: Rect,
  opts: { readonly mask?: Uint8Array; readonly color?: number } = {},
): { board: Board; report: EditReport } {
  const { left, top, right, bottom } = clampRect(rect)
  assertBoardMask(opts.mask)
  if (opts.color !== undefined) assertByte(opts.color, 'color')
  const d = new BoardDraft(board)
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      if (opts.mask !== undefined && opts.mask[tileIndex(x, y)] === 0) continue
      eraseOnDraft(d, x, y, opts.color)
    }
  }
  return d.finish()
}
