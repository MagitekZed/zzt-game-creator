/**
 * Edit-time guard data (UI-SPEC §14.4) and per-cell / per-board views of the
 * diagnostics feed for the other packages:
 *
 * - `selectBoardMarkers` → `O M` canvas markers (WP2 OverlayCanvas; shape by
 *   level, never colour alone);
 * - `selectBoardSummaries` → per-board worst level and count (blocker, error,
 *   warning; WP7's ui/boards/problems.ts builds the board-row and map-node
 *   dots on it);
 * - `selectCellDiagnostics` / `selectStatDiagnostics` → Inspector problem
 *   strip and Stats-row icons (WP5);
 * - `selectEditGuards` + `GUARD_COPY` → HUD refusals and disabled reasons
 *   (WP3 tools, WP7 Add board).
 *
 * Selectors are memoized per (validation state, ignored list), so they can be
 * used with `useStore` directly and from imperative overlay code.
 */

import { MAX_BOARD_BYTES, MAX_BOARDS, MAX_STAT } from '../../core/model'
import type { RootState } from '../store'
import type { UiDiagnostic, UiLevel } from '../types'
import { LEVEL_RANK, worstLevel } from './levels'
import { oopKeyBoard } from './analyse'

export interface CellMarker {
  readonly x: number
  readonly y: number
  /** Worst level at the cell. */
  readonly level: UiLevel
  readonly count: number
  /** Title of the worst finding (tooltip / hover card). */
  readonly title: string
  readonly ids: readonly string[]
}

export interface BoardSummary {
  readonly level: UiLevel
  readonly count: number
  readonly blockers: number
}

/** Plain-language copy for the §14.4 guards (HUD pills, tooltips, toasts). */
export const GUARD_COPY = Object.freeze({
  statLimit: 'Stat limit: 150 + player',
  statLimitWhy:
    'Things that move, shoot or have settings each use a stat slot. A ZZT board holds 150 plus the player; keep about 10 free for bullets and messages during play.',
  player: 'The player stays — use Move player (F1 Z).',
  boardLimit: 'ZZT worlds hold at most 101 boards, including the title screen.',
  bytesOver: (boardIndex: number): string =>
    `Board ${boardIndex} is over ZZT's 20,000-byte limit — saving is blocked until it shrinks.`,
  passageNoDestination: 'Choose where this passage leads.',
})

export interface EditGuards {
  /** Non-player stats on the current board. */
  readonly statsUsed: number
  readonly statsFree: number
  /** 150 + player reached: tools refuse new stats. */
  readonly statLimitReached: boolean
  readonly bytes: number
  readonly bytesOver: boolean
  readonly boards: number
  readonly canAddBoard: boolean
}

export function selectEditGuards(s: RootState): EditGuards {
  const board = s.doc.world.boards[s.editor.boardIndex]
  const statsUsed = board ? Math.max(0, board.stats.length - 1) : 0
  const bytes = s.validation.meters.bytes.value
  const boards = s.doc.world.boards.length
  return {
    statsUsed,
    statsFree: Math.max(0, MAX_STAT - statsUsed),
    statLimitReached: statsUsed >= MAX_STAT,
    bytes,
    bytesOver: bytes > MAX_BOARD_BYTES,
    boards,
    canAddBoard: boards < MAX_BOARDS,
  }
}

/** Every non-ignored finding located on one board (validator + lint). */
export function boardDiagnostics(s: RootState, boardIndex: number): readonly UiDiagnostic[] {
  return memo(s, `b${boardIndex}`, () => {
    const ignored = new Set(s.doc.meta.ignoredDiagnostics)
    const out: UiDiagnostic[] = []
    for (const d of s.validation.byBoard[boardIndex] ?? []) if (!ignored.has(d.id)) out.push(d)
    for (const d of s.validation.world) if (d.location.board === boardIndex && !ignored.has(d.id)) out.push(d)
    for (const k of Object.keys(s.validation.oop)) {
      if (oopKeyBoard(k) !== boardIndex) continue
      for (const d of s.validation.oop[k] ?? []) if (!ignored.has(d.id)) out.push(d)
    }
    return out
  })
}

/** Problem markers for the `O M` overlay: one per cell, worst level first. */
export function selectBoardMarkers(s: RootState, boardIndex: number): readonly CellMarker[] {
  return memo(s, `m${boardIndex}`, () => {
    const cells = new Map<number, UiDiagnostic[]>()
    for (const d of boardDiagnostics(s, boardIndex)) {
      const { x, y } = d.location
      if (x === undefined || y === undefined || x < 1 || x > 60 || y < 1 || y > 25) continue
      if (d.level === 'style') continue
      const k = (y - 1) * 60 + (x - 1)
      let list = cells.get(k)
      if (!list) cells.set(k, (list = []))
      list.push(d)
    }
    const out: CellMarker[] = []
    for (const [k, list] of cells) {
      list.sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level])
      out.push({ x: (k % 60) + 1, y: Math.floor(k / 60) + 1, level: list[0].level, count: list.length, title: list[0].title, ids: list.map((d) => d.id) })
    }
    return out
  })
}

/** The levels board-row and map-node dots count (UI-SPEC §13.1, §14.1): tidy-ups, info and style never do. */
const SUMMARY_LEVELS: ReadonlySet<UiLevel> = new Set<UiLevel>(['blocker', 'error', 'warning'])

/**
 * Worst level + count per board (board rows, map nodes): blockers, errors and
 * warnings that are not ignored. Boards without such findings are absent.
 */
export function selectBoardSummaries(s: RootState): Readonly<Record<number, BoardSummary>> {
  return memo(s, `summaries:${s.doc.world.boards.length}`, () => {
    const out: Record<number, BoardSummary> = {}
    for (let i = 0; i < s.doc.world.boards.length; i++) {
      const list = boardDiagnostics(s, i).filter((d) => SUMMARY_LEVELS.has(d.level))
      if (list.length === 0) continue
      out[i] = {
        level: worstLevel(list.map((d) => d.level)) ?? 'warning',
        count: list.length,
        blockers: list.filter((d) => d.level === 'blocker').length,
      }
    }
    return out
  })
}

/** Findings at one cell (Inspector problem strip). */
export function selectCellDiagnostics(s: RootState, boardIndex: number, x: number, y: number): readonly UiDiagnostic[] {
  return memo(s, `c${boardIndex}:${x}:${y}`, () =>
    boardDiagnostics(s, boardIndex)
      .filter((d) => d.location.x === x && d.location.y === y)
      .sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]),
  )
}

/** Findings about one stat (Stats rows). */
export function selectStatDiagnostics(s: RootState, boardIndex: number, statIndex: number): readonly UiDiagnostic[] {
  return memo(s, `s${boardIndex}:${statIndex}`, () =>
    boardDiagnostics(s, boardIndex)
      .filter((d) => d.location.stat === statIndex)
      .sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]),
  )
}

/** Find one finding anywhere by ID. */
export function findDiagnostic(v: RootState['validation'], id: string): UiDiagnostic | undefined {
  for (const d of v.world) if (d.id === id) return d
  for (const k of Object.keys(v.byBoard)) {
    const hit = v.byBoard[Number(k)]?.find((d) => d.id === id)
    if (hit) return hit
  }
  for (const k of Object.keys(v.oop)) {
    const hit = v.oop[k]?.find((d) => d.id === id)
    if (hit) return hit
  }
  return undefined
}

// ---------------------------------------------------------------------------
// Memo: results live as long as the validation state + the ignored list.
// ---------------------------------------------------------------------------

const MEMO = new WeakMap<object, WeakMap<object, Map<string, unknown>>>()

function memo<T>(s: RootState, key: string, compute: () => T): T {
  const a = s.validation as object
  const b = s.doc.meta.ignoredDiagnostics as object
  let l1 = MEMO.get(a)
  if (!l1) MEMO.set(a, (l1 = new WeakMap()))
  let l2 = l1.get(b)
  if (!l2) l1.set(b, (l2 = new Map()))
  if (l2.has(key)) return l2.get(key) as T
  const v = compute()
  l2.set(key, v)
  return v
}
