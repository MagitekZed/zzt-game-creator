/**
 * Placement prompts (UI-SPEC §10.4), WP3 side: what happens right after a
 * single stat element was placed. Setting `prefs.placementPrompts`:
 *
 * - **Never**: commit; defaults/templates apply silently.
 * - **Essentials** (default): a single-click Passage opens the passage
 *   destination popover (WP5) through the store prompt (`editor.startPrompt`,
 *   fields ['board']); placing an Object or Scroll commits, inspects it on
 *   the Tile tab with the HUD hint "Enter to write its program" (and opens
 *   the code when "Open code after placing" is on).
 * - **Always (ZZT)**: after placing any stat element from an F-menu or the
 *   palette (and Object/Scroll/Passage single clicks) the store prompt runs
 *   through ZZT's fields; Esc removes the placed stat with no history.
 *
 * Protocol (BUILD-PLAN §4.3): the placement is made inside an OPEN doc
 * transaction (doc.begin + doc.update); `concludePlacement` either hands that
 * transaction to the prompt (editor.startPrompt; advance/accept commit,
 * cancel cancels) or commits it.
 *
 * State machine:
 *
 *   placed (txn open) ──Never──────────────────────────────▶ committed
 *        │ ──Essentials & Passage & click/menu/palette──▶ prompt('board') ─Enter/accept─▶ committed
 *        │                                                        └─Esc (popover: accept; cascade: cancel)
 *        │ ──Essentials & Object/Scroll──▶ committed + inspect + HUD (+ open code)
 *        └ ──Always & has fields──▶ prompt(fields…) ─Enter…─▶ committed │ Esc ─▶ removed, no history
 */

import { E, elementUsesStat } from '../../core/elements'
import { statAt } from '../../core/ops'
import { promptFieldsFor } from '../../state/slices/editor'
import type { RootState } from '../../state/store'
import type { Brush, CellPos, CellRef } from '../../state/types'
import type { GetState } from './shared'
import {
  announceRefusals,
  currentBoard,
  elementName,
  followCursor,
  onTopOf,
  placeBrush,
  refuseIfReadOnly,
  rememberRecentElement,
  replaceComputedBoard,
} from './shared'

/**
 * Where a single placement came from: 'click' = Pencil single click; 'key' =
 * Space with the Pencil (the keyboard click); 'menu' = F1–F3; 'palette' =
 * palette double-click / drop; 'plot' = ZZT-style plotting (ZZT preset Space,
 * Move player here), which never prompts.
 */
export type PlacementOrigin = 'click' | 'key' | 'menu' | 'palette' | 'plot'

export type PromptDecision = 'prompt' | 'inspect' | 'none'

/** Elements whose single-click placement triggers the prompt per setting (§7.1). */
const CLICK_PROMPT_ELEMENTS: ReadonlySet<number> = new Set([E.OBJECT, E.SCROLL, E.PASSAGE])

/** The prompt behaviour for a freshly placed stat element (pure; see module comment). */
export function promptDecision(s: RootState, element: number, origin: PlacementOrigin): PromptDecision {
  if (!elementUsesStat(element) || element === E.PLAYER) return 'none'
  const mode = s.prefs.placementPrompts
  if (mode === 'never' || origin === 'plot') return 'none'
  const fromMenu = origin === 'menu' || origin === 'palette'
  if (mode === 'always') {
    if (!fromMenu && !CLICK_PROMPT_ELEMENTS.has(element)) return 'none'
    return promptFieldsFor(element).length > 0 ? 'prompt' : 'none'
  }
  // Essentials
  if (element === E.PASSAGE) return 'prompt'
  if (element === E.OBJECT || element === E.SCROLL) return 'inspect'
  return 'none'
}

/**
 * How WP5 should present the open prompt: the passage destination popover
 * (Essentials) or the "Placing Lion" banner (Always). In Essentials, closing
 * the popover with Esc keeps the passage (call `acceptPrompt`).
 */
export function promptStyle(s: RootState): 'passagePopover' | 'banner' | null {
  const p = s.editor.placementPrompt
  if (!p) return null
  return s.prefs.placementPrompts === 'essentials' && p.element === E.PASSAGE ? 'passagePopover' : 'banner'
}

/** "Open code after placing an object or scroll" (setting; ZZT preset on). */
function opensCodeAfterPlacing(s: RootState): boolean {
  return s.prefs.openCodeAfterPlacing
}

/**
 * Finish a single placement whose transaction is still open (see module
 * comment). `ref` is the placed cell. Returns the decision taken.
 */
export function concludePlacement(get: GetState, ref: CellRef, element: number, origin: PlacementOrigin): PromptDecision {
  const s = get()
  const decision = promptDecision(s, element, origin)
  const board = s.doc.world.boards[ref.boardIndex]
  const statIndex = board ? statAt(board, ref.x, ref.y) : -1
  if (decision === 'prompt' && statIndex > 0) {
    s.view.setLayout({ rightTab: 'tile', rightCollapsed: false })
    get().editor.startPrompt({ ...ref, statIndex })
    return 'prompt'
  }
  if (get().doc.txn) get().doc.commit()
  if (statIndex > 0) get().editor.inspect({ ...ref, statIndex }, { auto: true })
  if (decision === 'inspect' && statIndex > 0) {
    get().view.setLayout({ rightTab: 'tile', rightCollapsed: false })
    const what = element === E.SCROLL ? 'its text' : 'its program'
    get().view.showHud({ text: `${elementName(element)} placed · Enter to write ${what}`, kind: 'info' })
    if (opensCodeAfterPlacing(get())) get().code.openCode({ boardIndex: ref.boardIndex, statIndex })
    return 'inspect'
  }
  return 'none'
}

/**
 * Place the brush (default: the current brush) at one cell as a single
 * placement (F-menu choice, palette double-click/drop, Space), then run the
 * prompt flow. Returns false when nothing was placed (refused / no-op).
 */
export function placeSingle(get: GetState, at: CellPos, origin: PlacementOrigin, brush: Brush = get().editor.brush): boolean {
  if (refuseIfReadOnly(get)) return false
  const s = get()
  const bi = s.editor.boardIndex
  const before = currentBoard(s)
  const res = placeBrush(before, at.x, at.y, brush)
  if (res.report.refused.length > 0) {
    announceRefusals(get, res.report.refused)
    return false
  }
  if (res.board === before) return false
  const label = brush.element === E.PLAYER ? 'Move player' : `Place ${elementName(brush.element)}`
  const onTop = onTopOf(before, at.x, at.y, brush)
  // begin seals an open float or transaction first: then the placement is computed again on the board as it is now.
  if (!s.doc.begin(label, undefined, { boardIndex: bi })) return false
  get().doc.update((w) => replaceComputedBoard(w, bi, before, res.board, (b) => placeBrush(b, at.x, at.y, brush).board))
  rememberRecentElement(get, brush.element)
  followCursor(get, at)
  const decision = concludePlacement(get, { boardIndex: bi, x: at.x, y: at.y }, brush.element, origin)
  if (onTop && decision !== 'inspect') get().view.showHud({ text: `${elementName(brush.element)} on ${onTop}`, kind: 'info', durationMs: 1600 })
  return true
}
