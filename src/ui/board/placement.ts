/**
 * Board actions the canvas needs outside the tool modules (UI-SPEC §4.7
 * context menu, §7.10 F-menus, §4.6 palette drop): place the brush, move
 * the player, erase a cell. Each is one undoable change through
 * doc.apply with the core operation (placeElement / movePlayer / eraseTile),
 * so ZZT's rules (player protection, stat limit, Under, colour) come from
 * src/core. Refusals are explained in the cursor HUD.
 *
 * When WP3 has installed `plotAtCursor` (EditorServices), placing at the
 * keyboard cursor goes through it instead, so placement prompts and tool
 * options apply exactly as for Space. A palette-row drop goes through the
 * palette's own drop placement after the Unsafe-element gate (§9.1).
 */

import type { Board, World } from '../../core/model'
import { E, getElement } from '../../core/elements'
import { eraseTile, movePlayer, placeElement } from '../../core/ops'
import type { EditResult } from '../../core/ops'
import type { RootState } from '../../state/store'
import type { CellPos } from '../../state/types'
import { getEditorServices } from '../../state/slices/editor'
import { elementLabel, isUnsafeElement } from '../palette/catalog'
import { dropElementAt } from '../palette/placement'

type Get = () => RootState

function replaceBoard(world: World, i: number, board: Board): World {
  if (world.boards[i] === board) return world
  const boards = world.boards.slice()
  boards[i] = board
  return { ...world, boards }
}

const PLAYER_HINT = 'The player stays — use Move player (F1 Z) to move it.'

/** Run a core edit on the current board as one undoable change; explains refusals. Returns true when the board changed. */
export function applyBoardEdit(get: Get, label: string, edit: (board: Board) => EditResult): boolean {
  const s = get()
  const bi = s.editor.boardIndex
  const board = s.doc.world.boards[bi]
  if (!board) return false
  if (board.parseError !== undefined) {
    s.view.showHud({ text: "This board couldn't be read completely, so it can't be edited.", kind: 'refusal' })
    return false
  }
  let result: EditResult | null = null
  let changed = false
  try {
    changed = s.doc.apply(
      label,
      (w) => {
        const b = w.boards[bi]
        if (!b) return w
        result = edit(b)
        return replaceBoard(w, bi, result.board)
      },
      { boardIndex: bi },
    )
  } catch (err) {
    get().view.showHud({ text: err instanceof Error ? err.message : String(err), kind: 'refusal' })
    return false
  }
  const r = result as EditResult | null
  const refused = r?.report.refused[0]
  if (refused && !changed) {
    get().view.showHud({ text: refused.reason === 'player' ? PLAYER_HINT : refused.message, kind: 'refusal' })
  }
  return changed
}

/** Place the current brush at (x, y) on the current board (core placeElement, exact brush colour and stat template). */
export function placeBrushAt(get: Get, x: number, y: number): boolean {
  const brush = get().editor.brush
  if (brush.element === E.PLAYER) return movePlayerTo(get, x, y)
  const name = getElement(brush.element).displayName
  const t = brush.stat
  return applyBoardEdit(get, `Place ${name}`, (b) =>
    placeElement(b, x, y, brush.element, brush.colour, {
      exactColor: true,
      ...(t
        ? {
            template: {
              cycle: t.cycle,
              p1: t.p1,
              p2: t.p2,
              p3: t.p3,
              stepX: t.stepX,
              stepY: t.stepY,
              ...(t.code !== undefined ? { code: t.code } : {}),
            },
          }
        : {}),
    }),
  )
}

/** Move the player (stat 0) to (x, y): ZZT's F1 then Z (core movePlayer). */
export function movePlayerTo(get: Get, x: number, y: number): boolean {
  const p = get().doc.world.boards[get().editor.boardIndex]?.stats[0]
  if (p && p.x === x && p.y === y) return false
  return applyBoardEdit(get, 'Move player', (b) => movePlayer(b, x, y))
}

/** Erase (x, y) with ZZT's erase semantics; Settings "Erase leaves: Empty $00" writes colour 0 (§7.0.5). */
export function eraseAt(get: Get, x: number, y: number): boolean {
  const zero = get().prefs.eraseLeaves === 'zero'
  return applyBoardEdit(get, 'Erase', (b) => eraseTile(b, x, y, zero ? { color: 0 } : {}))
}

/**
 * Place the brush at the keyboard cursor: WP3's plotAtCursor when installed
 * (placement prompts, tool semantics), otherwise placeBrushAt.
 */
export function plotBrushAtCursor(get: Get): void {
  const plot = getEditorServices().plotAtCursor
  if (plot) {
    plot(get)
    return
  }
  const c = get().editor.cursor
  placeBrushAt(get, c.x, c.y)
}

/** What a palette-row drop on the canvas did (§4.6, §9.1). */
export type DropOutcome = 'placed' | 'refused' | 'confirm'

/**
 * A palette row dropped on `cell` follows the same rules as choosing the row
 * (§9.1): an Unsafe element (Message timer, Monitor) is refused outside
 * Expert mode, and in Expert it needs the "Place anyway?" confirmation first
 * ('confirm': nothing changes yet — open the popover, then call
 * placeDroppedElement on acceptance). Anything else is placed at once.
 */
export function dropElementOnCell(get: Get, element: number, cell: CellPos): DropOutcome {
  if (isUnsafeElement(element)) {
    if (get().prefs.experience !== 'expert') {
      get().view.showHud({ text: `${elementLabel(element)} can only be placed in Expert mode.`, kind: 'refusal' })
      return 'refused'
    }
    return 'confirm'
  }
  placeDroppedElement(get, element, cell)
  return 'placed'
}

/**
 * Place a dropped (and, for Unsafe elements, confirmed) palette row: the
 * keyboard cursor moves to the cell and the palette's drop placement runs
 * (brush source 'drop', placement prompts; the Player row moves the player).
 */
export function placeDroppedElement(get: Get, element: number, cell: CellPos): boolean {
  get().editor.setCursor(cell.x, cell.y)
  return dropElementAt(get, element, cell.x, cell.y)
}
