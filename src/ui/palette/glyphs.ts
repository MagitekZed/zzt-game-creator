/**
 * What a brush or palette element looks like, computed by the core renderer
 * (never re-implemented here):
 *
 * - `elementGlyph(id)`: the element's default character in the editor table
 *   (ZZT's F-menus show `ElementDefs[].Character`, 02 §2.2; Invisible as ░).
 * - `brushGlyph(brush)`: what placing the brush on a board would draw:
 *   the brush is placed on a scratch board with core `placeElement` and read
 *   back with core `tileGlyph` (editor view, DrawProcs at tick 0, text
 *   elements, the player's colour…). A Line wall is drawn joined on all four
 *   sides (╬), as ZZT's pattern 5 is shown.
 */

import type { Board } from '../../core/model'
import { E, getElement, isTextElement, textElementAttr } from '../../core/elements'
import { createBoard } from '../../core/create'
import { placeElement } from '../../core/ops'
import type { StatTemplate as CoreStatTemplate } from '../../core/ops'
import { tileGlyph } from '../../core/render'
import type { Brush, StatTemplate } from '../../state/types'

export interface CellGlyph {
  readonly char: number
  readonly attr: number
}

/** CP437 ▒, drawn for Empty in swatches and the colour matrix (§6.3). */
export const EMPTY_SWATCH_CHAR = 177

/** Default character of an element (editor table) — the F-menu sample glyph. */
export function elementGlyphChar(element: number): number {
  return getElement(element, 'editor').char
}

/** A brush stat template in core terms (code by value; Leader/Follower never carried). */
export function toCoreTemplate(t: StatTemplate): CoreStatTemplate {
  return {
    cycle: t.cycle,
    p1: t.p1,
    p2: t.p2,
    p3: t.p3,
    stepX: t.stepX,
    stepY: t.stepY,
    ...(t.code !== undefined ? { code: t.code } : {}),
  }
}

const SCRATCH_X = 5
const SCRATCH_Y = 5
let scratch: Board | null = null

function scratchBoard(): Board {
  if (!scratch) scratch = createBoard()
  return scratch
}

const cache = new Map<string, CellGlyph>()

function cacheKey(b: Pick<Brush, 'element' | 'colour' | 'stat'>): string {
  const s = b.stat
  return s ? `${b.element}:${b.colour}:${s.p1}:${s.p2}:${s.p3}:${s.stepX}:${s.stepY}` : `${b.element}:${b.colour}`
}

function place(board: Board, x: number, y: number, element: number, colour: number, stat?: StatTemplate): Board {
  return placeElement(board, x, y, element, colour, { exactColor: true, ...(stat ? { template: toCoreTemplate(stat) } : {}) }).board
}

/** What the brush draws on the board (exact colour byte, stat-dependent DrawProcs, text). */
export function brushGlyph(brush: Pick<Brush, 'element' | 'colour' | 'stat'>): CellGlyph {
  const key = cacheKey(brush)
  const hit = cache.get(key)
  if (hit) return hit
  let result: CellGlyph
  if (isTextElement(brush.element)) {
    result = { char: brush.colour & 0xff, attr: textElementAttr(brush.element) }
  } else {
    let board = scratchBoard()
    try {
      if (brush.element === E.LINE) {
        for (const [dx, dy] of [
          [0, -1],
          [0, 1],
          [-1, 0],
          [1, 0],
        ]) {
          board = place(board, SCRATCH_X + dx, SCRATCH_Y + dy, E.LINE, brush.colour)
        }
      }
      board = place(board, SCRATCH_X, SCRATCH_Y, brush.element, brush.colour, brush.element === E.PLAYER ? undefined : brush.stat)
      const g = tileGlyph(board, SCRATCH_X, SCRATCH_Y)
      result = { char: g.char, attr: g.attr }
    } catch {
      result = { char: elementGlyphChar(brush.element), attr: brush.colour & 0xff }
    }
  }
  if (cache.size > 2048) cache.clear()
  cache.set(key, result)
  return result
}

/**
 * Glyph for a swatch / matrix cell drawing the brush in another colour
 * (§6.3): Empty shows ▒ in the colour itself so the hidden colour is visible.
 */
export function swatchGlyph(brush: Pick<Brush, 'element' | 'stat'>, element: number, colour: number): CellGlyph {
  if (element === E.EMPTY) return { char: EMPTY_SWATCH_CHAR, attr: colour & 0xff }
  return brushGlyph({ element, colour, stat: brush.stat })
}
