/**
 * Paints a grid of CP437 cells with the board's EGA 8×14 font and blitter
 * (src/render), at an integer device scale, nearest-neighbour: the text
 * window preview, the CP437 picker and the maximised mini board.
 */

import { blitCells } from '../../render/canvas'
import { EGA_8X14, EGA_8X14_CELL_H, EGA_8X14_CELL_W } from '../../render/font'
import type { CellGrid } from './textWindow'

/** jsdom has no canvas: skip drawing quietly. */
export function canDraw(): boolean {
  return typeof navigator === 'undefined' || !/jsdom/i.test(navigator.userAgent)
}

/** Sizes the canvas to the grid at device scale `k` (CSS size = device size / dpr) and paints it. */
export function paintGrid(canvas: HTMLCanvasElement, grid: CellGrid, k: number, dpr: number, blinkOn = true): void {
  const w = grid.cols * EGA_8X14_CELL_W
  const h = grid.rows * EGA_8X14_CELL_H
  if (canvas.width !== w * k) canvas.width = w * k
  if (canvas.height !== h * k) canvas.height = h * k
  canvas.style.width = `${(w * k) / dpr}px`
  canvas.style.height = `${(h * k) / dpr}px`
  if (!canDraw()) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  if (k === 1) {
    blitCells(ctx, grid.cells, grid.cols, grid.rows, EGA_8X14, EGA_8X14_CELL_W, EGA_8X14_CELL_H, blinkOn)
    return
  }
  const off = document.createElement('canvas')
  off.width = w
  off.height = h
  const octx = off.getContext('2d')
  if (!octx) return
  blitCells(octx, grid.cells, grid.cols, grid.rows, EGA_8X14, EGA_8X14_CELL_W, EGA_8X14_CELL_H, blinkOn)
  ctx.imageSmoothingEnabled = false
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(off, 0, 0, w * k, h * k)
}
