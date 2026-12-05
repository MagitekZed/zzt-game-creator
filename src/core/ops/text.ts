/**
 * Text entry (ZZT's F4 mode; EDITOR.PAS EditorLoop `drawMode = TextEntry`;
 * 02 §13.6, §16; 05 A.1.5).
 */

import { BOARD_WIDTH, inBoard } from '../model'
import type { Board, ByteString } from '../model'
import { isTextElement } from '../elements'
import { assertByteString, assertCoord } from './args'
import { BoardDraft } from './draft'
import type { EditReport } from './report'

export interface TypeTextReport extends EditReport {
  /** Characters written. */
  readonly written: number
  /** Characters not written: past column 60, or from the player's cell on. */
  readonly dropped: number
}

export interface TypeTextResult {
  readonly board: Board
  readonly report: TypeTextReport
}

/**
 * Writes `text` from (x, y) rightwards as text tiles of `textElement`
 * (47 blue .. 53 white), one character per cell, like typing in F4 mode:
 * `if EditorPrepareModifyTile(x, y) then begin Element := textElement;
 * Color := Ord(key) end`, then the cursor moves right. **The character goes
 * in the colour byte** (02 §16).
 *
 * - Stops at the right edge: characters that would land past column 60 are
 *   dropped (ZZT's cursor would stay on column 60 and overwrite it).
 * - Stops at the player's cell (ZZT cannot overwrite it and its cursor stays
 *   there), reporting the refusal.
 * - A stat on a cell is removed (its Under shows through first).
 * - Any byte 0..255 is accepted; ZZT's keyboard only produces 32..127
 *   (05 A.1.5), but the engine draws every byte (04 §6.5).
 *
 * `textElement` is the element, not the editor colour; for ZZT's mapping
 * from the editor colour use elements.ts editorTextElement.
 */
export function typeText(board: Board, x: number, y: number, text: ByteString, textElement: number): TypeTextResult {
  assertCoord(x, y)
  assertByteString(text, 'text')
  if (!isTextElement(textElement)) throw new RangeError(`textElement must be a text element 47..53, got ${textElement}`)
  const d = new BoardDraft(board)
  let written = 0
  let dropped = 0
  if (!inBoard(x, y)) {
    if (text.length > 0) d.refuse(x, y, 'out-of-board')
    dropped = text.length
  } else {
    for (let i = 0; i < text.length; i++) {
      const cx = x + i
      if (cx > BOARD_WIDTH) {
        dropped = text.length - i
        break
      }
      if (!d.prepareTileForPlacement(cx, y)) {
        d.refuse(cx, y, 'player')
        dropped = text.length - i
        break
      }
      d.setTile(cx, y, textElement, text.charCodeAt(i))
      written++
    }
  }
  const { board: result, report } = d.finish()
  return { board: result, report: { ...report, written, dropped } }
}
