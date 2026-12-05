/**
 * F1 / F2 / F3 element menus (UI-SPEC §7.10, §9.2), WP3 side. WP2 owns the
 * ElementMenuPopover (rendering, its key layer, ZZT's rows) and its open
 * state (`boardUiStore.openElementMenu`); the menu.items / menu.creatures /
 * menu.terrain commands (commands.ts) open it.
 *
 * Choosing (`chooseMenuElement`): in keyboard modality (or the ZZT preset)
 * the element becomes the brush AND is placed at the keyboard cursor as a
 * single placement (placement prompt per setting, §10.4); in mouse modality
 * it only sets the brush. Z (Player) moves the player to the cursor.
 * WP2's popover places through EditorServices.plotAtCursor, which treats
 * the first plot of a freshly chosen menu/palette brush the same way
 * (keyboardDrawing.plotAtCursor).
 */

import { CATEGORY_CREATURE, CATEGORY_ITEM, CATEGORY_TERRAIN, E, ELEMENTS, getElement } from '../../core/elements'
import { boardUiStore } from '../board/boardUiStore'
import { placeSingle } from './placementPrompt'
import type { GetState } from './shared'
import { refuseIfReadOnly } from './shared'

export type MenuCategory = typeof CATEGORY_ITEM | typeof CATEGORY_CREATURE | typeof CATEGORY_TERRAIN

export interface ElementMenuEntry {
  readonly element: number
  /** ZZT's EditorShortcut ('A', 'T', '1', …). */
  readonly key: string
  readonly name: string
  /** ZZT CategoryName printed before this row ('Conveyors:', 'Beasts:', …), or ''. */
  readonly header: string
}

/** The menu of a category, exactly ZZT's (EditorCategory filter, ascending element ID). */
export function menuEntries(category: MenuCategory): ElementMenuEntry[] {
  return ELEMENTS.filter((d) => d.defined && d.editorCategory === category && d.editorShortcut !== '').map((d) => ({
    element: d.id,
    key: d.editorShortcut.toUpperCase(),
    name: d.displayName,
    header: d.categoryName,
  }))
}

/** Open WP2's ElementMenuPopover for a category (the board view comes forward). */
export function openElementMenu(get: GetState, category: MenuCategory): void {
  if (get().view.centerMode !== 'board') get().view.setCenterMode('board')
  boardUiStore.getState().openElementMenu(category)
}

/** Does choosing place at the cursor (keyboard modality or the ZZT preset), or only set the brush? */
export function menuPlacesAtCursor(get: GetState): boolean {
  const s = get()
  return s.editor.modality === 'keyboard' || s.prefs.keymap === 'zzt'
}

/** Choose an element from an F-menu (see module comment). Returns true when something happened. */
export function chooseMenuElement(get: GetState, element: number, place: boolean = menuPlacesAtCursor(get)): boolean {
  const at = get().editor.cursor
  if (element === E.PLAYER) {
    if (refuseIfReadOnly(get)) return false
    return placeSingle(get, at, 'menu', { element: E.PLAYER, colour: getElement(E.PLAYER).color, source: 'menu' })
  }
  get().editor.setElement(element, 'menu')
  if (!place) {
    get().view.showHud({ text: `Brush: ${getElement(element).displayName}`, kind: 'info', durationMs: 1200 })
    return true
  }
  if (refuseIfReadOnly(get)) return true
  placeSingle(get, at, 'menu')
  return true
}
