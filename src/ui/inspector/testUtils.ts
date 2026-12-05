/**
 * Test helpers for WP5 (not used by app code): worlds built with core ops,
 * and a reset of the app store between component tests.
 */

import type { World } from '../../core/model'
import { createBoard, createWorld } from '../../core/create'
import { placeElement, updateStat } from '../../core/ops'
import type { StatPatch } from '../../core/ops'
import { appStore } from '../../state/store'
import { DEFAULT_PREFS } from '../../state/slices/prefs'
import { DEFAULT_LAYOUT } from '../../state/slices/view'
import { mapBoard } from './logic/worldEdit'

/** Title screen + n-1 titled default boards. */
export function makeWorld(n = 3): World {
  const w = createWorld()
  const boards = [w.boards[0]]
  for (let i = 1; i < n; i++) boards.push(createBoard(`Board ${i}`))
  return { ...w, boards }
}

/** Place an element with core placeElement (exact colour); returns the world and the new stat index (or -1). */
export function place(world: World, boardIndex: number, x: number, y: number, element: number, colour: number, patch?: StatPatch): { world: World; stat: number } {
  let stat = -1
  const w = mapBoard(world, boardIndex, (b) => {
    const r = placeElement(b, x, y, element, colour, { exactColor: true })
    stat = r.report.addedStats[0] ?? -1
    return patch && stat >= 0 ? updateStat(r.board, stat, patch) : r.board
  })
  return { world: w, stat }
}

/** Fresh app-store state for a component test. */
export function resetStore(world: World = makeWorld()): void {
  const s = appStore.getState()
  appStore.setState({
    prefs: { ...s.prefs, ...DEFAULT_PREFS },
    view: { ...s.view, layout: DEFAULT_LAYOUT, dialogs: [], toasts: [], hud: null },
    code: { ...s.code, buffers: [], active: -1, panelOpen: false },
    validation: { ...s.validation, byBoard: {}, world: [], oop: {} },
  })
  appStore.getState().doc.loadWorld(world, undefined, { fileName: null, mode: 'clean' })
}
