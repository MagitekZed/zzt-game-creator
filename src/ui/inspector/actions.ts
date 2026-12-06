/**
 * Store actions used by the inspector. Every world change goes through
 * doc.apply with a pure core operation (BUILD-PLAN §2.2). Core refusals
 * (read-only board, out-of-range value) become a HUD message instead of an
 * exception.
 */

import type { Board, World } from '../../core/model'
import { E, getElement } from '../../core/elements'
import { applyFix } from '../../core/validate'
import { statElement } from '../../core/validate/util'
import { removeStat, reorderStat, updateStat } from '../../core/ops'
import type { StatPatch } from '../../core/ops'
import { appStore } from '../../state/store'
import type { RootState } from '../../state/store'
import type { EditorMeta, StatTemplate } from '../../state/types'
import { revealRightDock } from '../shell/dockAccess'
import type { ShownProblem } from './logic/diagnostics'
import { mapBoard } from './logic/worldEdit'

function get() {
  return appStore.getState()
}

/** Show a refusal at the cursor/HUD for an exception thrown by a core op. */
export function reportError(e: unknown): void {
  const text = e instanceof Error ? e.message : String(e)
  get().view.showHud({ text, kind: 'refusal' })
}

export interface EditOptions {
  /** Merge with the previous change with the same key (slider drags, typing). */
  readonly coalesceKey?: string
  readonly coalesceWindowMs?: number
  readonly meta?: (m: EditorMeta) => EditorMeta
  readonly boardIndex?: number
}

/** One undoable world change; false when nothing changed or the change was refused. */
export function applyWorld(label: string, fn: (w: World) => World, opts: EditOptions = {}): boolean {
  try {
    return get().doc.apply(label, fn, opts)
  } catch (e) {
    reportError(e)
    return false
  }
}

/** One undoable change of board `boardIndex`. */
export function applyBoard(label: string, boardIndex: number, fn: (b: Board) => Board, opts: EditOptions = {}): boolean {
  return applyWorld(label, (w) => mapBoard(w, boardIndex, fn), { boardIndex, ...opts })
}

const TEMPLATE_FIELDS = new Set(['cycle', 'p1', 'p2', 'p3', 'stepX', 'stepY'])

/**
 * Edit stat fields (core updateStat). Parameter edits also become the
 * element's remembered brush template (§10.2, ZZT's EditorStatSettings),
 * undoable together with the change.
 */
export function editStat(boardIndex: number, statIndex: number, patch: StatPatch, opts: { label?: string; coalesceKey?: string } = {}): boolean {
  const board = get().doc.world.boards[boardIndex]
  const stat = board?.stats[statIndex]
  if (!board || !stat) return false
  const element = elementOfStat(board, statIndex)
  const touchesTemplate = Object.keys(patch).some((k) => TEMPLATE_FIELDS.has(k))
  const remember = touchesTemplate && statIndex > 0 && element >= 0 && element !== E.PLAYER && getElement(element).cycle >= 0
  const meta = remember
    ? (m: EditorMeta): EditorMeta => {
        const next = { ...stat, ...patch }
        const prev = m.elementTemplates[element]
        const t: StatTemplate = { ...(prev ?? {}), cycle: next.cycle, p1: next.p1, p2: next.p2, p3: next.p3, stepX: next.stepX, stepY: next.stepY }
        return { ...m, elementTemplates: { ...m.elementTemplates, [element]: t } }
      }
    : undefined
  const label = opts.label ?? `${getElement(element < 0 ? 0 : element).displayName}: edit`
  return applyBoard(label, boardIndex, (b) => updateStat(b, statIndex, patch), {
    ...(opts.coalesceKey ? { coalesceKey: opts.coalesceKey } : {}),
    ...(meta ? { meta } : {}),
  })
}

/** The element a stat stands on (-1 off-board). */
export function elementOfStat(board: Board, statIndex: number): number {
  return statElement(board, statIndex)
}

/** Remove a stat (core removeStat: Under shows through, indices shift, links/binds renumbered). */
export function deleteStat(boardIndex: number, statIndex: number): boolean {
  const board = get().doc.world.boards[boardIndex]
  if (!board || statIndex <= 0 || !board.stats[statIndex]) return false
  const e = elementOfStat(board, statIndex)
  const ok = applyBoard(`Delete ${e >= 0 ? getElement(e).displayName : 'stat'} #${statIndex}`, boardIndex, (b) => removeStat(b, statIndex).board)
  if (ok) {
    const ins = get().editor.inspected
    if (ins && ins.boardIndex === boardIndex && ins.statIndex !== undefined) {
      get().editor.inspect({ boardIndex: ins.boardIndex, x: ins.x, y: ins.y })
    }
  }
  return ok
}

/** True when Expert "Move up/down in stat order" can move stat `statIndex` by `dir` (never stat 0, never past the ends). */
export function canMoveStat(board: Board | undefined, statIndex: number, dir: -1 | 1): boolean {
  if (!board || board.parseError !== undefined) return false
  const to = statIndex + dir
  return statIndex >= 1 && to >= 1 && to < board.stats.length
}

/**
 * Expert "Move up/down in stat order" (UI-SPEC §10.1 header ⋯, §10.5
 * Alt+↑/↓): one undoable core reorderStat (links and binds follow their
 * stats; the order sets the tick phase). The inspection follows the stat.
 * Returns its new index, or -1 when nothing moved.
 */
export function moveStatInOrder(boardIndex: number, statIndex: number, dir: -1 | 1): number {
  const board = get().doc.world.boards[boardIndex]
  if (!canMoveStat(board, statIndex, dir)) return -1
  let indexMap: readonly number[] = []
  const ok = applyBoard(`Move stat #${statIndex} ${dir < 0 ? 'up' : 'down'}`, boardIndex, (b) => {
    const r = reorderStat(b, statIndex, statIndex + dir)
    indexMap = r.report.indexMap
    return r.board
  })
  if (!ok) return -1
  const at = indexMap[statIndex] ?? statIndex + dir
  const s = get().doc.world.boards[boardIndex]?.stats[at]
  if (s) get().editor.inspect({ boardIndex, x: s.x, y: s.y, statIndex: at })
  return at
}

/** Apply one fix of a shown problem (feed fixes go through the validation slice, core ones through core applyFix). */
export function applyProblemFix(p: ShownProblem, fixId: string): void {
  if (p.source === 'feed') {
    get().validation.applyFix(p.id, fixId)
    return
  }
  const d = p.core
  if (!d) return
  const expert = get().prefs.experience === 'expert'
  applyWorld(`Fix: ${p.title}`, (w) => applyFix(w, d, { expert }), d.location.board !== undefined ? { boardIndex: d.location.board } : {})
}

/** Open the program of a stat in the Code panel. */
export function openCode(boardIndex: number, statIndex: number): void {
  get().code.openCode({ boardIndex, statIndex })
}

/** Locate a stat on the board (switch board, cursor, inspect, flash). Off-board stats are only inspected. */
export function locateStat(boardIndex: number, statIndex: number): void {
  const s = get().doc.world.boards[boardIndex]?.stats[statIndex]
  if (!s) return
  if (s.x >= 1 && s.x <= 60 && s.y >= 1 && s.y <= 25) {
    get().view.locate({ boardIndex, x: s.x, y: s.y, statIndex })
  } else {
    if (get().editor.boardIndex !== boardIndex) get().editor.switchBoard(boardIndex, { via: 'locate' })
    get().editor.inspect({ boardIndex, x: s.x, y: s.y, statIndex })
  }
}

/**
 * Show an inspector tab (closing the Code panel and expanding a collapsed
 * dock). Below 1280 px it opens the right flyout, and it leaves Focus mode
 * (bb-6, r5-9): re-asking for the tab already shown changes nothing in the
 * layout, so the shell's own reveal can't see it.
 */
export function showInspectorTab(tab: 'tile' | 'board' | 'stats', getState: () => RootState = get): void {
  const s = getState()
  if (s.code.panelOpen) s.code.closePanel()
  getState().view.setLayout({ rightTab: tab, rightCollapsed: false })
  revealRightDock(getState)
}
