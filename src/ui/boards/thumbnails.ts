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
 * pixels per tile. While a stroke is open (doc.txn) or right after a change
 * it keeps the previous image and re-renders 300 ms after the last change
 * (never during a stroke).
 */

import { useEffect, useRef, useState } from 'react'
import type { Board } from '../../core/model'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import { renderBoardThumbnail } from '../../render'
import type { ThumbnailImage } from '../../render'
import { useStore } from '../../state/store'

/** Re-render delay after the last change (§13.1: 300–500 ms after idle). */
export const THUMBNAIL_IDLE_MS = 300

/** Canvas available (false in jsdom and without a DOM). */
export function canUseCanvas(): boolean {
  if (typeof document === 'undefined') return false
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return false
  return true
}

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
  const shown = useRef<{ board: Board | undefined; px: number }>({ board, px })

  useEffect(() => {
    const prev = shown.current
    if (!board) {
      shown.current = { board: undefined, px }
      setImage(null)
      return
    }
    if (prev.board === board && prev.px === px) return
    const cached = thumbnailService.peek(board, px)
    if (cached || prev.board === undefined || prev.px !== px) {
      shown.current = { board, px }
      setImage(cached ?? thumbnailService.get(board, px))
      return
    }
    if (stroking) return // keep the previous image until the stroke ends
    const t = setTimeout(() => {
      shown.current = { board, px }
      setImage(thumbnailService.get(board, px))
    }, THUMBNAIL_IDLE_MS)
    return () => clearTimeout(t)
  }, [board, px, stroking])

  return image
}
