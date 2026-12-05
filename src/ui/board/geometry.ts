/**
 * Board viewport maths (UI-SPEC §2.3, §4.6, §25 note 1): device-pixel exact
 * zoom steps and labels, Fit, the layout of the board inside the canvas
 * well (rulers, exit-chip zones, frame label, bottom-drawer padding), pan
 * clamping, zoom anchoring and pointer → cell mapping. Pure: no DOM.
 *
 * Zoom is an integer DEVICE scale `s`: the board's backing store is
 * 480·s × 350·s device px and its CSS size is that divided by the DPR, so
 * one font pixel is always a whole number of device pixels.
 */

import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import { EGA_8X14_CELL_H, EGA_8X14_CELL_W } from '../../render/font'
import type { CellPos, Rect } from '../../state/types'

export const CELL_W = EGA_8X14_CELL_W
export const CELL_H = EGA_8X14_CELL_H
/** Board size in font pixels (scale 1). */
export const BOARD_PX_W = BOARD_WIDTH * CELL_W
export const BOARD_PX_H = BOARD_HEIGHT * CELL_H

/** Ruler strip (§5.2). */
export const RULER_PX = 16
/** Exit-chip zone outside each ruler (§5.2). */
export const CHIP_ZONE_PX = 28
/** Frame label row above the board (§2.3: "+24 for the frame label"). */
export const FRAME_LABEL_PX = 24
/** Margin around the board in Focus mode (§2.3). */
export const FOCUS_MARGIN_PX = 8
/** Offered zoom steps keep the board's CSS width within these bounds (§2.3). */
export const MIN_BOARD_CSS_W = 240
export const MAX_BOARD_CSS_W = 1920

/** Space reserved around the board: `pad` on every side plus `labelH` on top. */
export interface BoardMargins {
  readonly pad: number
  readonly labelH: number
}

export function boardMargins(focusMode: boolean): BoardMargins {
  return focusMode ? { pad: FOCUS_MARGIN_PX, labelH: 0 } : { pad: RULER_PX + CHIP_ZONE_PX, labelH: FRAME_LABEL_PX }
}

function validDpr(dpr: number): number {
  return Number.isFinite(dpr) && dpr > 0 ? dpr : 1
}

/** Every device scale whose CSS board width is within 240..1920 (§2.3), ascending; never empty. */
export function zoomSteps(dpr: number): number[] {
  const d = validDpr(dpr)
  const out: number[] = []
  for (let s = 1; (BOARD_PX_W * s) / d <= MAX_BOARD_CSS_W + 1e-9; s++) {
    if ((BOARD_PX_W * s) / d >= MIN_BOARD_CSS_W - 1e-9) out.push(s)
    if (s > 64) break
  }
  if (out.length === 0) out.push(Math.max(1, Math.round(d)))
  return out
}

/** CSS scale of a device step. */
export function cssScale(step: number, dpr: number): number {
  return step / validDpr(dpr)
}

/** Zoom label: the CSS scale rounded to 0.01 without trailing zeros, e.g. "2×", "1.33×", "0.8×" (§2.3). */
export function zoomLabel(step: number, dpr: number): string {
  const v = Math.round(cssScale(step, dpr) * 100) / 100
  return `${String(v)}×`
}

/** The offered step closest to CSS scale `k` (ties pick the smaller), e.g. View › Zoom › 2×. */
export function stepForCssScale(k: number, dpr: number): number {
  const d = validDpr(dpr)
  let best = zoomSteps(d)[0]
  let bestErr = Infinity
  for (const s of zoomSteps(d)) {
    const err = Math.abs(s / d - k)
    if (err < bestErr - 1e-9) {
      best = s
      bestErr = err
    }
  }
  return best
}

/** The next offered step above (dir 1) or below (dir -1) `current`, clamped to the offered range. */
export function nextZoomStep(current: number, dir: 1 | -1, dpr: number): number {
  const steps = zoomSteps(dpr)
  if (dir > 0) return steps.find((s) => s > current) ?? steps[steps.length - 1]
  for (let i = steps.length - 1; i >= 0; i--) if (steps[i] < current) return steps[i]
  return steps[0]
}

/** CSS size of the board at a step. */
export function boardCssSize(step: number, dpr: number): { width: number; height: number } {
  const k = cssScale(step, dpr)
  return { width: BOARD_PX_W * k, height: BOARD_PX_H * k }
}

/**
 * Fit (§2.3): the largest offered step with `boardW + 2·pad ≤ wellW` and
 * `boardH + 2·pad + label ≤ wellH` (pad 44 = 16 px ruler + 28 px chip zone;
 * Focus mode: 8 px margins, no label). Falls back to the smallest step.
 */
export function fitStep(wellW: number, wellH: number, dpr: number, focusMode = false): number {
  const { pad, labelH } = boardMargins(focusMode)
  const steps = zoomSteps(dpr)
  let best = steps[0]
  for (const s of steps) {
    const { width, height } = boardCssSize(s, dpr)
    if (width + 2 * pad <= wellW + 1e-6 && height + 2 * pad + labelH <= wellH + 1e-6) best = s
  }
  return best
}

export interface LayoutInput {
  readonly wellW: number
  readonly wellH: number
  readonly step: number
  readonly dpr: number
  readonly focusMode: boolean
  /** Requested pan offset (CSS px); clamped by the layout. */
  readonly scroll: { readonly x: number; readonly y: number }
  /** Height covered at the bottom (open BottomDrawer): extra scroll room so Locate can lift a target above it (§2.1). */
  readonly bottomInset?: number
}

export interface ViewportLayout {
  /** Board top-left in well coordinates (CSS px, not yet device-snapped). */
  readonly boardLeft: number
  readonly boardTop: number
  readonly boardW: number
  readonly boardH: number
  /** CSS size of one cell. */
  readonly cellW: number
  readonly cellH: number
  readonly contentW: number
  readonly contentH: number
  readonly maxScrollX: number
  readonly maxScrollY: number
  /** The clamped pan offset actually used. */
  readonly scrollX: number
  readonly scrollY: number
  readonly margins: BoardMargins
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

/**
 * Where the board sits in the well. Content (board + margins) smaller than
 * the well is centred on that axis; larger content pans, clamped so the
 * margins are the limit. The bottom inset adds scroll room without moving a
 * centred board.
 */
export function computeLayout(i: LayoutInput): ViewportLayout {
  const margins = boardMargins(i.focusMode)
  const { width: boardW, height: boardH } = boardCssSize(i.step, i.dpr)
  const contentW = boardW + 2 * margins.pad
  const contentH = boardH + 2 * margins.pad + margins.labelH
  const offX0 = contentW <= i.wellW ? (i.wellW - contentW) / 2 : 0
  const offY0 = contentH <= i.wellH ? (i.wellH - contentH) / 2 : 0
  const inset = Math.max(0, i.bottomInset ?? 0)
  const maxScrollX = Math.max(0, contentW - i.wellW)
  const maxScrollY = Math.max(0, offY0 + contentH - (i.wellH - inset))
  const scrollX = clamp(Number.isFinite(i.scroll.x) ? i.scroll.x : 0, 0, maxScrollX)
  const scrollY = clamp(Number.isFinite(i.scroll.y) ? i.scroll.y : 0, 0, maxScrollY)
  return {
    boardLeft: offX0 - scrollX + margins.pad,
    boardTop: offY0 - scrollY + margins.labelH + margins.pad,
    boardW,
    boardH,
    cellW: boardW / BOARD_WIDTH,
    cellH: boardH / BOARD_HEIGHT,
    contentW,
    contentH,
    maxScrollX,
    maxScrollY,
    scrollX,
    scrollY,
    margins,
  }
}

/** The scroll offset that puts the board's top-left at (left, top) in well coordinates (inverse of computeLayout). */
export function scrollForBoardOrigin(layout: ViewportLayout, wellW: number, wellH: number, left: number, top: number): { x: number; y: number } {
  const offX0 = layout.contentW <= wellW ? (wellW - layout.contentW) / 2 : 0
  const offY0 = layout.contentH <= wellH ? (wellH - layout.contentH) / 2 : 0
  return {
    x: clamp(offX0 + layout.margins.pad - left, 0, layout.maxScrollX),
    y: clamp(offY0 + layout.margins.labelH + layout.margins.pad - top, 0, layout.maxScrollY),
  }
}

/**
 * Snap a CSS coordinate inside a container to whole device pixels:
 * `origin` is the container's own viewport position (its fractional device
 * offset is compensated), `pos` the coordinate inside it (§2.3 "translate
 * snapped to whole device pixels").
 */
export function snapToDevice(pos: number, origin: number, dpr: number): number {
  const d = validDpr(dpr)
  return Math.round((origin + pos) * d) / d - origin
}

/**
 * Board cell under a point given in board-local CSS px (0,0 = the board's
 * top-left): 1-based, clamped to 1..60 × 1..25, with `inside` false when the
 * point is outside the playfield.
 */
export function cellAtPoint(localX: number, localY: number, cellW: number, cellH: number): { cell: CellPos; inside: boolean } {
  const fx = Math.floor(localX / cellW) + 1
  const fy = Math.floor(localY / cellH) + 1
  const inside = localX >= 0 && localY >= 0 && fx >= 1 && fx <= BOARD_WIDTH && fy >= 1 && fy <= BOARD_HEIGHT
  return { cell: { x: clamp(fx, 1, BOARD_WIDTH), y: clamp(fy, 1, BOARD_HEIGHT) }, inside }
}

/** Board-local CSS rectangle of a cell rectangle (1-based cells). */
export function cellsToLocalRect(r: Rect, cellW: number, cellH: number): { left: number; top: number; width: number; height: number } {
  return { left: (r.x - 1) * cellW, top: (r.y - 1) * cellH, width: r.w * cellW, height: r.h * cellH }
}

/**
 * The smallest pan change that brings a cell rectangle (plus `margin` CSS px)
 * inside the visible well area (the area above `bottomInset`). Returns the
 * new requested scroll (computeLayout clamps it).
 */
export function scrollToReveal(
  layout: ViewportLayout,
  wellW: number,
  wellH: number,
  r: Rect,
  margin = 8,
  bottomInset = 0,
): { x: number; y: number } {
  const local = cellsToLocalRect(r, layout.cellW, layout.cellH)
  const left = layout.boardLeft + local.left - margin
  const right = layout.boardLeft + local.left + local.width + margin
  const top = layout.boardTop + local.top - margin
  const bottom = layout.boardTop + local.top + local.height + margin
  const visibleBottom = wellH - Math.max(0, bottomInset)
  let x = layout.scrollX
  let y = layout.scrollY
  if (right - left > wellW) x += left
  else if (left < 0) x += left
  else if (right > wellW) x += right - wellW
  if (bottom - top > visibleBottom) y += top
  else if (top < 0) y += top
  else if (bottom > visibleBottom) y += bottom - visibleBottom
  return { x: clamp(x, 0, layout.maxScrollX), y: clamp(y, 0, layout.maxScrollY) }
}

/** True when the cell rectangle is fully visible in the well (above the bottom inset). */
export function isRectVisible(layout: ViewportLayout, wellW: number, wellH: number, r: Rect, bottomInset = 0): boolean {
  const local = cellsToLocalRect(r, layout.cellW, layout.cellH)
  const left = layout.boardLeft + local.left
  const top = layout.boardTop + local.top
  return left >= 0 && top >= 0 && left + local.width <= wellW && top + local.height <= wellH - Math.max(0, bottomInset)
}

/**
 * Zoom anchoring (§4.6 "zoom one step anchored at the pointer cell"): the
 * scroll that keeps the board point at fraction (u, v) of the board under
 * well point (px, py) after the zoom.
 */
export function anchoredScroll(next: ViewportLayout, wellW: number, wellH: number, u: number, v: number, px: number, py: number): { x: number; y: number } {
  const left = px - u * next.boardW
  const top = py - v * next.boardH
  return scrollForBoardOrigin(next, wellW, wellH, left, top)
}

/** Ruler label columns/rows: 1, 5, 10 … (multiples of 10 only below 2×, §5.2). */
export function rulerLabels(count: number, cssScaleValue: number): number[] {
  const out: number[] = []
  for (let i = 1; i <= count; i++) {
    if (cssScaleValue >= 2 - 1e-9 ? i === 1 || i % 5 === 0 : i % 10 === 0) out.push(i)
  }
  return out
}
