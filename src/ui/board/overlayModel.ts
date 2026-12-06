/**
 * What the overlay canvas draws (UI-SPEC §5.3), as pure data computed from
 * the board: stat markers, stats under tiles, coloured empties, invalid
 * cells, object names, passage destinations, problem markers, blink cells
 * and marching-ants segments. No canvas here; OverlayCanvas paints these.
 */

import type { Board, World } from '../../core/model'
import { BOARD_HEIGHT, BOARD_TILES, BOARD_WIDTH, inBoard, tileIndex } from '../../core/model'
import { E, elementUsesStat, getElement, isDefinedElement } from '../../core/elements'
import { passageStats, statAt } from '../../core/ops'
import type { CellPos, Rect, Selection, UiDiagnostic, UiLevel } from '../../state/types'
import type { SelectionHandle } from '../tools/types'
import { boardTitleText } from './exits'
import { statName } from './readout'

export interface StatMarker extends CellPos {
  readonly index: number
}

/** Stat markers (`O S`): every non-player stat on the playfield. */
export function statMarkers(board: Board): StatMarker[] {
  const out: StatMarker[] = []
  board.stats.forEach((s, index) => {
    if (index === 0) return
    if (s.x < 1 || s.x > BOARD_WIDTH || s.y < 1 || s.y > BOARD_HEIGHT) return
    out.push({ x: s.x, y: s.y, index })
  })
  return out
}

export interface UnderMarker extends CellPos {
  /** Under's foreground colour index 0..15. */
  readonly fg: number
}

/** Stats under tiles (`O U`): stats whose Under is not Empty $00. */
export function underMarkers(board: Board): UnderMarker[] {
  const out: UnderMarker[] = []
  for (const s of board.stats) {
    if (s.x < 1 || s.x > BOARD_WIDTH || s.y < 1 || s.y > BOARD_HEIGHT) continue
    if (s.underElement === E.EMPTY && s.underColor === 0) continue
    out.push({ x: s.x, y: s.y, fg: s.underColor & 15 })
  }
  return out
}

export interface ColouredEmpty extends CellPos {
  readonly colour: number
}

/** Coloured empties (`O E`): Empty tiles whose hidden colour is not $00 or $0F. */
export function colouredEmpties(board: Board): ColouredEmpty[] {
  const out: ColouredEmpty[] = []
  for (let i = 0; i < BOARD_TILES; i++) {
    if (board.elements[i] !== E.EMPTY) continue
    const c = board.colors[i]
    if (c === 0x00 || c === 0x0f) continue
    out.push({ x: (i % BOARD_WIDTH) + 1, y: Math.floor(i / BOARD_WIDTH) + 1, colour: c })
  }
  return out
}

/**
 * Invalid content (§5.1): elements outside ZZT 3.2's table (> 53 and 46),
 * stat elements without a stat, and cells with stacked stats. They render
 * the element's default glyph; the overlay adds the hatch and "?".
 */
export function invalidCells(board: Board): CellPos[] {
  const statCount = new Uint8Array(BOARD_TILES)
  for (const s of board.stats) {
    const i = tileIndex(s.x, s.y)
    if (i >= 0 && statCount[i] < 255) statCount[i]++
  }
  const out: CellPos[] = []
  for (let i = 0; i < BOARD_TILES; i++) {
    const el = board.elements[i]
    const bad = !isDefinedElement(el) || (elementUsesStat(el) && statCount[i] === 0) || statCount[i] > 1
    if (bad) out.push({ x: (i % BOARD_WIDTH) + 1, y: Math.floor(i / BOARD_WIDTH) + 1 })
  }
  return out
}

export interface CellLabel extends CellPos {
  readonly text: string
  /** Longer text shown on hover (passages: "→ 4 · Cave"). */
  readonly hoverText?: string
  /** Passage without a colour-matching passage on the destination (P-PASS-4): dashed --warn border. */
  readonly warn?: boolean
}

/** Object names (`O N`): `@name` pills for objects with a named program (bind-aware). */
export function objectNameLabels(board: Board): CellLabel[] {
  const out: CellLabel[] = []
  board.stats.forEach((s, i) => {
    if (i === 0) return
    const ti = tileIndex(s.x, s.y)
    if (ti < 0 || board.elements[ti] !== E.OBJECT) return
    const name = statName(board, i)
    if (name) out.push({ x: s.x, y: s.y, text: `@${name}` })
  })
  return out
}

/** Passage destinations (`O P`): `→ 4` pills, `→ 4 · Cave` on hover, warn when no matching passage exists there. */
export function passageLabels(world: World, boardIndex: number): CellLabel[] {
  const board = world.boards[boardIndex]
  if (!board) return []
  const out: CellLabel[] = []
  const n = world.boards.length
  const player = board.stats[0]
  for (const i of passageStats(board)) {
    const s = board.stats[i]
    const ti = tileIndex(s.x, s.y)
    const colour = board.elements[ti] === E.PASSAGE ? board.colors[ti] : (player?.underColor ?? 0)
    const dest = s.p3
    const missing = dest >= n
    const targetIndex = missing ? boardIndex : dest
    const target = world.boards[targetIndex]
    let warn = missing
    if (!missing && target && target.parseError === undefined) {
      let match = false
      for (let k = 0; k < BOARD_TILES && !match; k++) if (target.elements[k] === E.PASSAGE && target.colors[k] === colour) match = true
      const tp = target.stats[0]
      if (!match && tp && tp.underElement === E.PASSAGE && tp.underColor === colour) match = true
      warn = !match
    }
    const title = missing ? 'missing' : boardTitleText(world, dest)
    out.push({ x: s.x, y: s.y, text: `→ ${dest}`, hoverText: `→ ${dest} · ${title || 'untitled'}`, warn })
  }
  return out
}

/**
 * Hide labels that would overlap an earlier one ("overlapping pills collapse
 * to hover-only", §5.3). `rect(label)` gives the pill's box in any unit.
 */
export function visibleLabels<T>(labels: readonly T[], rect: (l: T) => { x: number; y: number; w: number; h: number }): T[] {
  const placed: { x: number; y: number; w: number; h: number }[] = []
  const out: T[] = []
  for (const l of labels) {
    const r = rect(l)
    if (placed.some((p) => r.x < p.x + p.w && r.x + r.w > p.x && r.y < p.y + p.h && r.y + r.h > p.y)) continue
    placed.push(r)
    out.push(l)
  }
  return out
}

export type MarkerLevel = Extract<UiLevel, 'blocker' | 'error' | 'warning'>

export interface ProblemMarker extends CellPos {
  readonly level: MarkerLevel
}

const LEVEL_RANK: Readonly<Record<MarkerLevel, number>> = { blocker: 3, error: 2, warning: 1 }

/**
 * Problem markers (`O M`): the worst Blocker/Error/Warning per cell (Info,
 * tidy-ups and style are not shown). A diagnostic locates by x/y, or by its
 * stat's position.
 */
export function problemMarkers(diags: readonly UiDiagnostic[], board: Board, ignored: readonly string[] = []): ProblemMarker[] {
  const best = new Map<number, MarkerLevel>()
  for (const d of diags) {
    if (d.level !== 'blocker' && d.level !== 'error' && d.level !== 'warning') continue
    if (ignored.includes(d.id)) continue
    let x = d.location.x
    let y = d.location.y
    if ((x === undefined || y === undefined) && d.location.stat !== undefined) {
      const s = board.stats[d.location.stat]
      if (s) {
        x = s.x
        y = s.y
      }
    }
    if (x === undefined || y === undefined) continue
    const i = tileIndex(x, y)
    if (i < 0) continue
    const cur = best.get(i)
    if (cur === undefined || LEVEL_RANK[d.level] > LEVEL_RANK[cur]) best.set(i, d.level)
  }
  return [...best.entries()].map(([i, level]) => ({ x: (i % BOARD_WIDTH) + 1, y: Math.floor(i / BOARD_WIDTH) + 1, level }))
}

/** The element at (x, y), or Board edge outside the playfield (ZZT's Tiles[0..61][0..26] border). */
function elementAt(board: Board, x: number, y: number): number {
  return inBoard(x, y) ? board.elements[tileIndex(x, y)] : E.BOARD_EDGE
}

/**
 * The cells a Blink wall's ray covers when it fires (UI-SPEC §10.2 inspect
 * preview), following ELEMENTS.PAS ElementBlinkWallTick (L802-868): from the
 * wall it steps (StepX, StepY).
 * - Rays of this wall's colour in a run starting next to the wall are the
 *   ray already out (the wall clears that run, then fires the next time).
 * - Empty cells take the ray.
 * - A Destructible tile is damaged first (BoardDamageTile): a statless tile
 *   becomes Empty; a stat is removed, leaving its Under; either way the cell
 *   takes the ray when that leaves Empty.
 * - The player (stat 0) is hurt, then pushed aside by MoveStat — for an EW
 *   ray to the Empty cell above, else below; for an NS ray to the right when
 *   the cell right or left of it is Empty (the engine moves it right in both
 *   cases) — leaving its Under, and the ray goes on when that is Empty. With
 *   Re-enter when zapped the hurt player already went back to the start
 *   (GAME.PAS DamageStat), so the ray goes on. A boxed-in player is zapped
 *   and stops the ray.
 * - Anything else stops it: walls, the board edge, a ray of another colour
 *   or one of this colour further out.
 * Empty when (x, y) is not a Blink wall with a stat or its step is (0, 0).
 */
export function blinkRayCells(board: Board, x: number, y: number): CellPos[] {
  const i = tileIndex(x, y)
  if (i < 0 || board.elements[i] !== E.BLINK_WALL) return []
  const si = statAt(board, x, y)
  const st = si > 0 ? board.stats[si] : undefined
  if (!st || (st.stepX === 0 && st.stepY === 0)) return []
  const ray = st.stepX !== 0 ? E.BLINK_RAY_EW : E.BLINK_RAY_NS
  const colour = board.colors[i]
  const out: CellPos[] = []
  // Still in the run of this wall's rays that starts next to it (the while loop at L821-829).
  let ownRun = true
  let cx = x + st.stepX
  let cy = y + st.stepY
  while (inBoard(cx, cy) && out.length < BOARD_WIDTH + BOARD_HEIGHT) {
    const j = tileIndex(cx, cy)
    const el = board.elements[j]
    if (ownRun && el === ray && board.colors[j] === colour) {
      out.push({ x: cx, y: cy })
      cx += st.stepX
      cy += st.stepY
      continue
    }
    ownRun = false
    if (el === E.EMPTY) {
      out.push({ x: cx, y: cy })
    } else if (getElement(el).destructible) {
      const k = statAt(board, cx, cy)
      let after: number
      if (k === 0) {
        // The player: DamageStat(0), then pushed aside (or back to the start with Re-enter when zapped).
        if (el !== E.PLAYER) break // stat 0 on another element: hurt, the tile stays
        if (board.info.reenterWhenZapped !== 0) {
          after = E.EMPTY
        } else {
          const aside =
            st.stepX !== 0
              ? elementAt(board, cx, cy - 1) === E.EMPTY || elementAt(board, cx, cy + 1) === E.EMPTY
              : elementAt(board, cx + 1, cy) === E.EMPTY || elementAt(board, cx - 1, cy) === E.EMPTY
          if (!aside) break // boxed in: zapped until dead, the ray stops
          after = board.stats[0].underElement
        }
      } else {
        // BoardDamageTile: a stat is removed (RemoveStat restores its Under); a statless tile becomes Empty.
        after = k > 0 ? board.stats[k].underElement : E.EMPTY
      }
      if (after !== E.EMPTY) break
      out.push({ x: cx, y: cy })
    } else {
      break
    }
    cx += st.stepX
    cy += st.stepY
  }
  return out
}

/** Indices of cells whose drawn attribute blinks (bit 7). */
export function blinkCellIndices(cells: Uint16Array): number[] {
  const out: number[] = []
  for (let i = 0; i < cells.length; i++) if (cells[i] & 0x8000) out.push(i)
  return out
}

/** A boundary segment between cell corners (1-based corner coordinates: corner (1,1) = board top-left). */
export interface Segment {
  readonly x1: number
  readonly y1: number
  readonly x2: number
  readonly y2: number
  /** Which side of the line the marked cells are on: -1 above/left, 1 below/right. */
  readonly side: -1 | 1
}

/**
 * Marching-ants outline of a 60×25 mask placed with its cell (1,1) at board
 * cell (ox, oy): every edge between a set cell and an unset (or outside)
 * cell, merged into maximal horizontal and vertical runs. Coordinates are
 * cell corners in board space (0 = left/top edge of column/row 1).
 */
export function maskOutline(mask: Uint8Array, w: number, h: number, ox = 1, oy = 1): Segment[] {
  const at = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] !== 0
  const segs: Segment[] = []
  // Horizontal edges: between row y-1 and y, for y = 0..h.
  for (let y = 0; y <= h; y++) {
    let runStart = -1
    let runTop = false
    for (let x = 0; x <= w; x++) {
      const above = at(x, y - 1)
      const below = at(x, y)
      const edge = x < w && above !== below
      if (edge && runStart >= 0 && runTop !== above) {
        segs.push({ x1: ox - 1 + runStart, y1: oy - 1 + y, x2: ox - 1 + x, y2: oy - 1 + y, side: runTop ? -1 : 1 })
        runStart = -1
      }
      if (edge && runStart < 0) {
        runStart = x
        runTop = above
      } else if (!edge && runStart >= 0) {
        segs.push({ x1: ox - 1 + runStart, y1: oy - 1 + y, x2: ox - 1 + x, y2: oy - 1 + y, side: runTop ? -1 : 1 })
        runStart = -1
      }
    }
  }
  // Vertical edges: between column x-1 and x, for x = 0..w.
  for (let x = 0; x <= w; x++) {
    let runStart = -1
    let runLeft = false
    for (let y = 0; y <= h; y++) {
      const left = at(x - 1, y)
      const right = at(x, y)
      const edge = y < h && left !== right
      if (edge && runStart >= 0 && runLeft !== left) {
        segs.push({ x1: ox - 1 + x, y1: oy - 1 + runStart, x2: ox - 1 + x, y2: oy - 1 + y, side: runLeft ? -1 : 1 })
        runStart = -1
      }
      if (edge && runStart < 0) {
        runStart = y
        runLeft = left
      } else if (!edge && runStart >= 0) {
        segs.push({ x1: ox - 1 + x, y1: oy - 1 + runStart, x2: ox - 1 + x, y2: oy - 1 + y, side: runLeft ? -1 : 1 })
        runStart = -1
      }
    }
  }
  return segs
}

/** True for a cell holding an Object or a Scroll with a stat (double-click / Ctrl+double-click opens its code). */
export function codeStatAt(board: Board, x: number, y: number): number {
  const i = tileIndex(x, y)
  if (i < 0) return -1
  const el = board.elements[i]
  if (el !== E.OBJECT && el !== E.SCROLL) return -1
  for (let k = 1; k < board.stats.length; k++) if (board.stats[k].x === x && board.stats[k].y === y) return k
  return -1
}

/** Element display name (convenience for labels and menus). */
export function elementName(id: number): string {
  return getElement(id).displayName
}

/** A rectangular selection (every cell of its bounds set) gets 8 resize handles (§7.6). */
export function isRectangularSelection(sel: Selection | null): sel is Selection & { bounds: Rect } {
  return sel !== null && sel.bounds !== null && sel.count === sel.bounds.w * sel.bounds.h
}

export interface HandlePoint {
  readonly id: SelectionHandle
  /** Position in cell-corner units (0 = left/top edge of column/row 1). */
  readonly cx: number
  readonly cy: number
}

/** The 8 handle centres of a cell rectangle: corners and edge midpoints. */
export function selectionHandles(r: Rect): HandlePoint[] {
  const l = r.x - 1
  const t = r.y - 1
  const rr = l + r.w
  const b = t + r.h
  const mx = l + r.w / 2
  const my = t + r.h / 2
  return [
    { id: 'nw', cx: l, cy: t },
    { id: 'n', cx: mx, cy: t },
    { id: 'ne', cx: rr, cy: t },
    { id: 'e', cx: rr, cy: my },
    { id: 'se', cx: rr, cy: b },
    { id: 's', cx: mx, cy: b },
    { id: 'sw', cx: l, cy: b },
    { id: 'w', cx: l, cy: my },
  ]
}

/** Handles are 8×8 CSS px; the hit area is a little larger (12×12). */
export const HANDLE_CSS = 8
export const HANDLE_HIT_CSS = 6

/** The handle under a board-local CSS point, or undefined. */
export function handleAtPoint(r: Rect, localX: number, localY: number, cellW: number, cellH: number): SelectionHandle | undefined {
  let best: SelectionHandle | undefined
  let bestD = Infinity
  for (const h of selectionHandles(r)) {
    const dx = Math.abs(localX - h.cx * cellW)
    const dy = Math.abs(localY - h.cy * cellH)
    if (dx <= HANDLE_HIT_CSS && dy <= HANDLE_HIT_CSS && dx + dy < bestD) {
      best = h.id
      bestD = dx + dy
    }
  }
  return best
}
