/**
 * ThumbnailService (UI-SPEC §13.1): one pixel per tile (core render +
 * src/render renderBoardThumbnail: the cell's dominant colour by glyph
 * coverage, Empty black, dark boards rendered lit), drawn into a canvas and
 * cached per board revision. Boards are immutable, so the cache is keyed by
 * the Board object itself: a new object is exactly a new `doc.boardRevs`
 * entry, and an unchanged board keeps its thumbnail when boards are
 * renumbered. Runs on the main thread (60×25 cells cost well under 1 ms);
 * the service interface lets it move to a worker without changing callers.
 *
 * `useThumbnail(boardIndex, scale)` delivers the thumbnail at `scale` device
 * pixels per tile. While a stroke is open (doc.txn) or right after an edit of
 * the board shown it keeps the previous image and re-renders 300 ms after the
 * last change (never during a stroke). Another board (a new index, or a
 * board operation that renumbered the boards) shows at once.
 */

import { useEffect, useRef, useState } from 'react'
import type { Board } from '../../core/model'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import { canUseCanvas, renderBoardThumbnail } from '../../render'
import type { ThumbnailImage } from '../../render'
import { getState, useStore } from '../../state/store'

/** Re-render delay after the last change (§13.1: 300–500 ms after idle). */
export const THUMBNAIL_IDLE_MS = 300

/** Canvas available (false in jsdom and without a DOM): the one definition in src/render. */
export { canUseCanvas }

/** The 60×25 RGBA thumbnail of a board (pure; opaque boards render their best-effort decode). */
export function thumbnailImage(board: Board): ThumbnailImage {
  return renderBoardThumbnail(board)
}

type Surface = HTMLCanvasElement

function makeCanvas(w: number, h: number): Surface | null {
  if (!canUseCanvas()) return null
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

export class ThumbnailService {
  private readonly base = new WeakMap<Board, Surface>()
  private readonly scaled = new WeakMap<Board, Map<number, Surface>>()
  /** Number of thumbnails rendered (tests, diagnostics). */
  renders = 0

  /** The cached thumbnail at `scale` px per tile, or undefined when it has not been rendered. */
  peek(board: Board, scale: number): Surface | undefined {
    return scale === 1 ? this.base.get(board) : this.scaled.get(board)?.get(scale)
  }

  /** Renders (or returns the cached) thumbnail at `scale` px per tile; null without canvas support. */
  get(board: Board, scale: number): Surface | null {
    const s = Math.max(1, Math.round(scale))
    const hit = this.peek(board, s)
    if (hit) return hit
    let base = this.base.get(board)
    if (!base) {
      const img = thumbnailImage(board)
      const c = makeCanvas(img.width, img.height)
      const ctx = c?.getContext('2d')
      if (!c || !ctx) return null
      ctx.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0)
      this.base.set(board, c)
      this.renders++
      base = c
    }
    if (s === 1) return base
    const c = makeCanvas(BOARD_WIDTH * s, BOARD_HEIGHT * s)
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return null
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(base, 0, 0, c.width, c.height)
    let byScale = this.scaled.get(board)
    if (!byScale) {
      byScale = new Map()
      this.scaled.set(board, byScale)
    }
    byScale.set(s, c)
    return c
  }
}

/** The app's thumbnail cache. */
export const thumbnailService = new ThumbnailService()

/**
 * Board thumbnail for (boardIndex, scale), cached per board revision (§13.1).
 * Returns null without canvas support (tests) or for a missing board.
 */
export function useThumbnail(boardIndex: number, scale: number): CanvasImageSource | null {
  const board = useStore((s) => s.doc.world.boards[boardIndex])
  const stroking = useStore((s) => s.doc.txn !== null)
  const px = Math.max(1, Math.round(scale))
  const [image, setImage] = useState<Surface | null>(() => (board ? thumbnailService.get(board, px) : null))
  // What is shown: the board, its place (index) and the world's boards then (read, not subscribed: no re-render per edit).
  const shown = useRef<Shown>({ board, px, index: boardIndex, boards: getState().doc.world.boards })

  useEffect(() => {
    const prev = shown.current
    const boards = getState().doc.world.boards
    if (!board) {
      shown.current = { board: undefined, px, index: boardIndex, boards }
      setImage(null)
      return
    }
    if (prev.board === board && prev.px === px && prev.index === boardIndex) return
    const cached = thumbnailService.peek(board, px)
    // Only an edit of the board shown waits for idle; another board in this place shows at once (r5-12).
    if (cached || prev.board === undefined || prev.px !== px || !isEditOf(prev, board, boardIndex, boards)) {
      shown.current = { board, px, index: boardIndex, boards }
      setImage(cached ?? thumbnailService.get(board, px))
      return
    }
    if (stroking) return // keep the previous image until the stroke ends
    const t = setTimeout(() => {
      shown.current = { board, px, index: boardIndex, boards: getState().doc.world.boards }
      setImage(thumbnailService.get(board, px))
    }, THUMBNAIL_IDLE_MS)
    return () => clearTimeout(t)
  }, [board, px, stroking, boardIndex])

  return image
}

interface Shown {
  readonly board: Board | undefined
  readonly px: number
  readonly index: number
  /** doc.world.boards when it was shown (null: not known yet). */
  readonly boards: readonly Board[] | null
}

/**
 * `board` (now at `index`) is a later revision of the board shown: same
 * place, and no board operation renumbered the boards in between (the new
 * board was not already elsewhere in the world, and the board shown is gone).
 * PgUp / PgDn (another index), inserting, deleting or moving boards are not
 * edits: they show another board.
 */
function isEditOf(prev: Shown, board: Board, index: number, boards: readonly Board[]): boolean {
  if (prev.index !== index || prev.board === undefined) return false
  if (prev.boards !== null && prev.boards.includes(board)) return false
  return !boards.includes(prev.board)
}
