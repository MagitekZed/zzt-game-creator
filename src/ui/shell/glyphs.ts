/**
 * Glyph for an element + colour outside a board (brush chip, palette rows):
 * the editor-view default character, text elements show their character in
 * the text style, Empty shows a dim ░ so it is visible. Board-accurate
 * rendering (DrawProcs, line joins) is core/render's job on the canvas.
 */

import { E, getElement, isTextElement, textElementAttr } from '../../core/elements'

export function renderTile(element: number, colour: number): { char: number; attr: number } {
  if (isTextElement(element)) return { char: colour & 0xff, attr: textElementAttr(element) }
  if (element === E.EMPTY) return { char: 0xb0, attr: 0x08 }
  const def = getElement(element, 'editor')
  return { char: def.char, attr: colour & 0xff }
}
