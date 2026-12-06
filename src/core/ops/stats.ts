/**
 * Stat operations: the engine's stat routines (GAME.PAS GetStatIdAt,
 * AddStat, RemoveStat, MoveStat) as pure functions, plus the field, code and
 * #bind edits an editor needs (DESIGN §3.8; 04 §5).
 *
 * These are the low-level building blocks. For "what ZZT's editor does when
 * you place, erase or type", use tiles.ts / player.ts / text.ts, which add
 * BoardPrepareTileForPlacement and the editor's colour and stat rules.
 */

import { BOARD_HEIGHT, BOARD_WIDTH, MAX_STATS_INCLUDING_PLAYER, inBoard } from '../model'
import type { Board, ByteString, Stat } from '../model'
import {
  MAX_CODE_LENGTH,
  assertByte,
  assertByteString,
  assertCoord,
  assertEditable,
  assertInt16,
  assertStatIndex,
  assertTemplate,
} from './args'
import { bindGroup, codeOf, codeOwner, detachFromGroup, dropProgram, takeProgram } from './binds'
import { BoardDraft, STAT_TEMPLATE_DEFAULT } from './draft'
import type { StatTemplate } from './draft'
import type { EditResult } from './report'

export { MAX_CODE_LENGTH, STAT_TEMPLATE_DEFAULT }
export type { StatTemplate }

/**
 * GAME.PAS GetStatIdAt(x, y): the **lowest** stat index at (x, y), or -1.
 * Stat 0 (the player) therefore wins over any stat stacked under it (04 S-STACK).
 */
export function statAt(board: Board, x: number, y: number): number {
  assertCoord(x, y)
  for (let i = 0; i < board.stats.length; i++) {
    const s = board.stats[i] as Stat
    if (s.x === x && s.y === y) return i
  }
  return -1
}

/**
 * GAME.PAS AddStat(x, y, element, color, cycle, template), exactly:
 * - refused (index -1, board unchanged) when the board already has 151 stats
 *   (`if Board.StatCount < MAX_STAT`);
 * - the new stat copies the template (Step, P1-P3, **Follower and Leader**)
 *   and gets X/Y, Cycle = `cycle`, Under = the tile there now, DataPos 0 and
 *   its own copy of `template.code` (never a bind);
 * - the tile becomes `element`; its colour is `color`, except on a
 *   PlaceableOnTop tile (Water, Fake) where it is
 *   `(color and $0F) + (tile colour and $70)` (background kept, blink dropped).
 *
 * It does not clear the tile first, so a stat already there stays (a stack);
 * placeElement does the editor's BoardPrepareTileForPlacement. To copy a
 * bound stat, resolve its code first (statTemplate).
 */
export function addStat(
  board: Board,
  x: number,
  y: number,
  element: number,
  color: number,
  cycle: number,
  template: StatTemplate = STAT_TEMPLATE_DEFAULT,
): { board: Board; index: number } {
  assertCoord(x, y)
  if (!inBoard(x, y)) throw new RangeError(`addStat: (${x},${y}) is outside the ${BOARD_WIDTH}x${BOARD_HEIGHT} board`)
  assertByte(element, 'element')
  assertByte(color, 'color')
  assertInt16(cycle, 'cycle')
  assertTemplate(template)
  const d = new BoardDraft(board)
  const index = d.addStat(x, y, element, color, cycle, template)
  return { board: d.finish().board, index }
}

/**
 * GAME.PAS RemoveStat(index) (see BoardDraft.removeStat): the tile gets the
 * stat's Under back; later stats shift down one index; Leader/Follower
 * references of stats 1..n to the removed stat become -1 and higher ones are
 * decremented (stat 0's are left alone, as in the engine); bind indices are
 * renumbered and, if the removed stat owned code others are bound to, the
 * code moves to the lowest remaining member (04 S-CODE-7, S-CENT).
 * Stat 0 (the player) cannot be removed. A stat hidden under the player (a
 * passage the player stands on) hands its Under to stat 0 instead of writing
 * it over the Player tile (BoardDraft.isUnderPlayer).
 */
export function removeStat(board: Board, index: number): EditResult {
  assertStatIndex(board, index, 1)
  const d = new BoardDraft(board)
  d.removeStat(index)
  return d.finish()
}

/**
 * GAME.PAS MoveStat(index, x, y) (see BoardDraft.moveStat): the stat's tile
 * moves with it, the old cell gets the old Under, the new Under is the tile
 * that was at (x, y), and the colour follows MoveStat's rules (a Player tile
 * keeps its colour; onto Empty only the foreground is kept; otherwise the
 * destination's background, without blink, is merged in).
 *
 * Like the engine it does not check what is at (x, y): moving onto another
 * stat's tile makes a stack (04 S-STACK). A stat hidden under the player
 * takes stat 0's Under tile with it and leaves the Player tile in place
 * (BoardDraft.isUnderPlayer). Moving a stat onto its own position
 * returns the board unchanged (the engine would swap the tile with its Under;
 * no ZZT caller does that).
 */
export function moveStat(board: Board, index: number, x: number, y: number): Board {
  assertStatIndex(board, index)
  assertCoord(x, y)
  if (!inBoard(x, y)) throw new RangeError(`moveStat: (${x},${y}) is outside the ${BOARD_WIDTH}x${BOARD_HEIGHT} board`)
  const s = board.stats[index] as Stat
  if (s.x === x && s.y === y) return board
  const d = new BoardDraft(board)
  d.moveStat(index, x, y)
  return d.finish().board
}

/** The stat fields updateStat may change. Position, code and binds have their own operations. */
export type StatPatch = Partial<
  Pick<
    Stat,
    | 'stepX'
    | 'stepY'
    | 'cycle'
    | 'p1'
    | 'p2'
    | 'p3'
    | 'follower'
    | 'leader'
    | 'underElement'
    | 'underColor'
    | 'dataPos'
  >
>

const BYTE_FIELDS = new Set(['p1', 'p2', 'p3', 'underElement', 'underColor'])
const INT16_FIELDS = new Set(['stepX', 'stepY', 'cycle', 'follower', 'leader', 'dataPos'])

/**
 * Sets stat fields. Every value must fit its file field (bytes 0..255,
 * integers -32768..32767); nothing else is checked (the validator explains
 * values the engine mishandles). Returns the input board when nothing changes.
 */
export function updateStat(board: Board, index: number, patch: StatPatch): Board {
  assertEditable(board)
  assertStatIndex(board, index)
  const s = board.stats[index] as Stat
  let changed = false
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    if (BYTE_FIELDS.has(key)) assertByte(value, key)
    else if (INT16_FIELDS.has(key)) assertInt16(value, key)
    else throw new RangeError(`updateStat cannot change '${key}'`)
    if (s[key as keyof StatPatch] !== value) changed = true
  }
  if (!changed) return board
  const stats = board.stats.slice()
  stats[index] = { ...s, ...patch }
  return { ...board, stats }
}

/**
 * Sets the code stat `index` runs. In a bind group the code is shared, so
 * this writes the group owner's code and every member runs it (04 S-CODE-6).
 * A stat with an invalid bind (self/forward) gets its own code and its bind
 * cleared (a new program: no program identity, Stat.pid). Does not touch
 * DataPos (ZZT's editor does not either).
 */
export function setStatCode(board: Board, index: number, code: ByteString): Board {
  assertEditable(board)
  assertStatIndex(board, index)
  assertByteString(code, 'code', MAX_CODE_LENGTH)
  const owner = codeOwner(board.stats, index)
  const stats = board.stats.slice()
  if (owner >= 0) {
    const o = stats[owner] as Stat
    if (o.code === code) return board
    stats[owner] = { ...o, code }
  } else {
    stats[index] = dropProgram({ ...(stats[index] as Stat), code, bindIndex: 0 })
  }
  return { ...board, stats }
}

/**
 * Gives stat `index` its own copy of the code it runs and takes it out of its
 * bind group; the other members keep sharing (if `index` was the owner, the
 * lowest other member becomes the owner). No-op for a stat that shares with
 * nobody. The group keeps its program identity (Stat.pid, moved to the heir
 * when `index` owned it); `index` starts a new program (its copy has none).
 */
export function unbindStat(board: Board, index: number): Board {
  assertEditable(board)
  assertStatIndex(board, index)
  const s = board.stats[index] as Stat
  if (s.bindIndex === 0 && bindGroup(board.stats, index).length === 1) return board
  const stats = board.stats.slice()
  const { code } = detachFromGroup(stats, index)
  stats[index] = dropProgram({ ...(stats[index] as Stat), code, bindIndex: 0 })
  return { ...board, stats }
}

/**
 * Makes stat `a` run stat `b`'s code, like `#bind` executed by `a`
 * (OOP.PAS: the binder drops its own code, shares the target's, and restarts
 * at DataPos 0). `a` leaves its old group first (that group keeps its code).
 * The resulting group is normalized: its owner is its lowest index (>= 1)
 * and holds the code; every other member binds directly to it (04 S-CODE-2).
 * The group's owner takes the program identity of `b`'s group (Stat.pid);
 * `a`'s own program is discarded (its old group keeps it when `a` had
 * members). No-op when they already share code.
 */
export function bindStats(board: Board, a: number, b: number): Board {
  assertEditable(board)
  assertStatIndex(board, a, 1)
  assertStatIndex(board, b, 1)
  if (a === b) return board
  const ra = codeOwner(board.stats, a)
  if (ra >= 0 && ra === codeOwner(board.stats, b)) return board
  const code = codeOf(board.stats, b)
  const rb = codeOwner(board.stats, b)
  const program = rb >= 0 ? board.stats[rb] : undefined
  const stats = board.stats.slice()
  detachFromGroup(stats, a)
  stats[a] = dropProgram({ ...(stats[a] as Stat), code: '', bindIndex: 0 })
  const members = new Set(bindGroup(stats, b))
  members.add(a)
  const group = [...members].sort((p, q) => p - q)
  const owner = group[0] as number
  for (const m of group) {
    const s = stats[m] as Stat
    stats[m] = m === owner ? takeProgram(s, program, code) : dropProgram({ ...s, code: '', bindIndex: owner })
  }
  stats[a] = { ...(stats[a] as Stat), dataPos: 0 }
  return { ...board, stats }
}

/** The stat holding the code `index` runs (itself unless bound), or -1 for an invalid bind. */
export function codeOwnerOf(board: Board, index: number): number {
  assertStatIndex(board, index)
  return codeOwner(board.stats, index)
}

/** All stats sharing `index`'s code (ascending, including `index`): "this edit changes N objects". */
export function bindGroupOf(board: Board, index: number): number[] {
  assertStatIndex(board, index)
  return bindGroup(board.stats, index)
}

/**
 * A template that copies stat `index` the way ZZT's editor copies a stat
 * (Enter, then place; EDITOR.PAS EditorEditStat `copiedStat := Board.Stats[statId]`):
 * every template field, its cycle, and the code it runs **by value** (a bound
 * stat's shared code is resolved, so 04 X-ZZTED-1 cannot happen).
 *
 * Leader and Follower are reset to -1 unless `keepLinks`: ZZT's editor
 * copies them verbatim, so a pasted centipede part points at whatever stat
 * now has that index, or at itself, and is stuck (04 S-CENT-1/5). Fresh
 * links are what ZZT's own placement writes, and the engine links chains on
 * the head's first moves.
 */
export function statTemplate(board: Board, index: number, opts: { readonly keepLinks?: boolean } = {}): StatTemplate {
  assertStatIndex(board, index)
  const s = board.stats[index] as Stat
  const keep = opts.keepLinks === true
  return {
    stepX: s.stepX,
    stepY: s.stepY,
    p1: s.p1,
    p2: s.p2,
    p3: s.p3,
    follower: keep ? s.follower : -1,
    leader: keep ? s.leader : -1,
    code: codeOf(board.stats, index),
    cycle: s.cycle,
  }
}

export interface StatReorderReport {
  /**
   * Old stat index → new stat index (`indexMap[old] === new`), for the
   * editor-side records keyed by stat index (selection, open code tabs).
   */
  readonly indexMap: readonly number[]
  /** New indices of the stats whose Leader or Follower was renumbered. */
  readonly linksRenumbered: readonly number[]
  /** New indices of the stats whose bind index was renumbered or rewritten. */
  readonly bindsRenumbered: readonly number[]
  /**
   * Bind groups whose code moved to another member because the owner is no
   * longer the lowest index of its group: `from` is the old owner's index in
   * the input board, `to` the new owner's index in the result.
   */
  readonly codeMoves: ReadonlyArray<{ readonly from: number; readonly to: number }>
}

export interface StatReorderResult {
  /** The new board (the input board itself when `from === to`). */
  readonly board: Board
  readonly report: StatReorderReport
}

/**
 * Moves stat `from` to index `to` (both >= 1: the player stays stat 0); the
 * stats in between shift by one (UI-SPEC §10.1/§10.5, Expert "Move up/down
 * in stat order": `reorderStat(b, i, i - 1)` / `(b, i, i + 1)`). ZZT's own
 * editor cannot do this; nothing in the engine renumbers stats except
 * RemoveStat.
 *
 * Stat order is gameplay: GamePlayLoop ticks stats in index order and a stat
 * acts when `CurrentTick mod Cycle = i mod Cycle` (GAME.PAS L1572), so the
 * index sets the tick phase, and GetStatIdAt finds the lowest index on a
 * stacked tile (04 S-STACK). The validator reports what that changes.
 *
 * Every index reference follows its stat:
 * - Leader/Follower values that name a stat (0..count-1) are renumbered on
 *   every stat; -1 and out-of-range values are left as they are;
 * - bind indices are renumbered. A bind is valid only towards a lower index
 *   (04 S-CODE-2), so a group whose order the move breaks is normalized like
 *   bindStats: its lowest member becomes the owner and holds the code, the
 *   others bind to it directly (reported in `codeMoves`). Each stat keeps
 *   running the same code and keeps its own DataPos (the program identity,
 *   Stat.pid, moves with the code). A bind that was already
 *   invalid (self, forward or out of range; it loads stale memory in ZZT and
 *   the validator blocks it) is renumbered when it names a stat, so it keeps
 *   naming the same stat, and is otherwise left alone.
 */
export function reorderStat(board: Board, from: number, to: number): StatReorderResult {
  assertEditable(board)
  assertStatIndex(board, from, 1)
  assertStatIndex(board, to, 1)
  const n = board.stats.length
  const indexMap = Array.from({ length: n }, (_, v) => {
    if (v === from) return to
    if (from < to && v > from && v <= to) return v - 1
    if (from > to && v >= to && v < from) return v + 1
    return v
  })
  if (from === to) return { board, report: { indexMap, linksRenumbered: [], bindsRenumbered: [], codeMoves: [] } }
  const remap = (v: number): number => (v >= 0 && v < n ? (indexMap[v] as number) : v)

  // Bind groups of the input board (owner -> members), to normalize the ones the move breaks.
  const groups = new Map<number, number[]>()
  for (let j = 1; j < n; j++) {
    const owner = codeOwner(board.stats, j)
    if (owner < 1) continue
    const members = groups.get(owner)
    if (members === undefined) groups.set(owner, [j])
    else members.push(j)
  }

  const stats: Stat[] = new Array<Stat>(n)
  const linksRenumbered: number[] = []
  const bindsRenumbered = new Set<number>()
  board.stats.forEach((s, old) => {
    const at = indexMap[old] as number
    const follower = remap(s.follower)
    const leader = remap(s.leader)
    const bindIndex = s.bindIndex > 0 ? remap(s.bindIndex) : s.bindIndex
    if (follower !== s.follower || leader !== s.leader) linksRenumbered.push(at)
    if (bindIndex !== s.bindIndex) bindsRenumbered.add(at)
    stats[at] = follower === s.follower && leader === s.leader && bindIndex === s.bindIndex ? s : { ...s, follower, leader, bindIndex }
  })

  const codeMoves: Array<{ from: number; to: number }> = []
  for (const [owner, members] of groups) {
    if (members.length < 2) continue
    const newOwner = indexMap[owner] as number
    if (members.every((m) => codeOwner(stats, indexMap[m] as number) === newOwner)) continue
    const placed = members.map((m) => indexMap[m] as number).sort((p, q) => p - q)
    const lowest = placed[0] as number
    const from = board.stats[owner] as Stat
    const code = from.code
    for (const m of placed) {
      const s = stats[m] as Stat
      const next = m === lowest ? { code, bindIndex: 0 } : { code: '', bindIndex: lowest }
      if (s.code !== next.code || s.bindIndex !== next.bindIndex) {
        // The program (and its identity, Stat.pid) moves to the new lowest member.
        stats[m] = m === lowest ? takeProgram(s, from, code) : dropProgram({ ...s, ...next })
        bindsRenumbered.add(m)
      }
    }
    if (lowest !== newOwner) codeMoves.push({ from: owner, to: lowest })
  }

  return {
    board: { ...board, stats },
    report: {
      indexMap,
      linksRenumbered: linksRenumbered.sort((p, q) => p - q),
      bindsRenumbered: [...bindsRenumbered].sort((p, q) => p - q),
      codeMoves,
    },
  }
}

/** How many more stats the board can take before AddStat refuses (151 including the player; 04 S-CNT). */
export function freeStatSlots(board: Board): number {
  return Math.max(0, MAX_STATS_INCLUDING_PLAYER - board.stats.length)
}
