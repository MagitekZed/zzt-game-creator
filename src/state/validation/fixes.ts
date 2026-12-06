/**
 * FixRegistry (UI-SPEC §24.3 WP9): maps a fix ID to what it does.
 *
 * - Core fixes: every `fixId` of core/validate, applied with core `applyFix`
 *   inside one undoable `doc.apply` (core re-checks that the finding still
 *   applies, so a stale row is harmless).
 * - UI fixes (`ui.*`): repairs that need an editor decision or a dialog, built
 *   only from core ops (`placeElement`) and store actions.
 *
 * Labels are the button text in Problems, the Inspector problem strip and the
 * export gate.
 */

import type { Board, World } from '../../core/model'
import { inBoard, tileIndex } from '../../core/model'
import { E, EDITOR_STAT_DEFAULTS } from '../../core/elements'
import { placeElement, statAt, updateStat } from '../../core/ops'
import { applyFix as coreApplyFix } from '../../core/validate'
import type { Diagnostic, FixId } from '../../core/validate'
import type { RootState } from '../store'
import type { CoreDiagnostic, FixRef, UiDiagnostic } from '../types'
import { validateOptionsFor } from './options'
import { requestInspectorField } from './inspectorRequest'

/** Button labels of every core fix (exhaustive over core's FixId). */
export const CORE_FIX_LABELS: Readonly<Record<FixId, string>> = Object.freeze({
  'world-header-zzt32': 'Use the ZZT 3.2 header',
  'world-start-board': 'Start on board 1',
  'world-is-save-zero': 'Mark it as a world, not a saved game',
  'world-keys-boolean': 'Normalise the keys',
  'world-ticks-zero': 'Reset torch and energizer timers',
  'world-board-time-zero': 'Reset the board timer',
  'world-unused-zero': 'Clear unused header bytes',
  'world-name-from-file': 'Use the file name',
  'world-name-field': 'Repair the name field',
  'flags-upper-case': 'Upper-case the flags',
  'flags-truncate': 'Shorten the flag names',
  'board-use-decoded': 'Keep the readable part',
  'board-rle-recode': 'Re-encode the tiles',
  'board-title-truncate': 'Shorten the title',
  'board-booleans': 'Normalise the settings',
  'board-message-clear': 'Clear the message',
  'board-start-position': 'Reset the start position',
  'board-unused-zero': 'Clear unused bytes',
  'board-stat-pointers-zero': 'Clear stat pointers',
  'exit-clear-n': 'Remove the exit',
  'exit-clear-s': 'Remove the exit',
  'exit-clear-w': 'Remove the exit',
  'exit-clear-e': 'Remove the exit',
  'exit-reciprocal-n': 'Make two-way',
  'exit-reciprocal-s': 'Make two-way',
  'exit-reciprocal-w': 'Make two-way',
  'exit-reciprocal-e': 'Make two-way',
  'tile-erase': 'Erase the tile',
  'player-tile': 'Put the player tile back',
  'player-cycle': 'Reset the player speed',
  'player-canonical': 'Reset the player settings',
  'stat-add': 'Give it its stat',
  'stat-remove': 'Remove the stat',
  'stat-remove-message-timer': 'Remove the message timer',
  'stat-cycle-default': 'Use the default speed',
  'stat-step-zero': 'Reset the step',
  'stat-step-clamp': 'Limit the step',
  'stat-under-empty': 'Set the floor to empty',
  'stat-links-clear': 'Clear the links',
  'centipede-unlink': 'Unlink the centipede',
  'stat-unbind': 'Give it its own copy of the code',
  'stat-datapos-zero': 'Start the program from the top',
  'duplicator-rate-max': 'Use the fastest valid rate',
  'duplicator-phase-zero': 'Reset the duplicator',
  'bomb-unlit': 'Unlight the bomb',
  'object-unlock': 'Unlock the object',
  'ruffian-rest-max': 'Use the longest valid rest',
  'bear-sensitivity-max': 'Use the highest valid sensitivity',
  'star-lifetime': 'Give it a normal lifetime',
  'blink-wall-counter-zero': 'Reset the blink counter',
  'code-line-endings': 'Fix the line endings',
  'code-trailing-cr': 'Add the final line ending',
  'code-strip-nul': 'Remove NUL bytes',
  'code-lf-to-cr': 'Convert the line endings',
})

export function isCoreFixId(id: string | undefined): id is FixId {
  return id !== undefined && Object.prototype.hasOwnProperty.call(CORE_FIX_LABELS, id)
}

/** World settings sections a world-level finding opens (WP7 WorldSettingsDialog `props.focus`). */
export type WorldSettingsFocus = 'name' | 'startBoard' | 'inventory' | 'flags' | 'general'

export function worldSettingsFocusFor(rule: string): WorldSettingsFocus {
  if (rule.startsWith('W-NAME')) return 'name'
  if (rule === 'W-HDR-2') return 'startBoard'
  if (rule === 'W-HDR-5' || rule === 'W-HDR-6') return 'inventory'
  if (rule.startsWith('O-FLAG') || rule === 'W-HDR-8') return 'flags'
  return 'general'
}

export interface FixContext {
  readonly get: () => RootState
}

/** A repair that is not a core fixId. */
export interface UiFix {
  readonly id: string
  readonly label: string
  /** Offered for this finding in this world? */
  applies(d: CoreDiagnostic, world: World): boolean
  /** Performs it (through doc.apply or a dialog); true when something happened. */
  run(ctx: FixContext, d: CoreDiagnostic): boolean
}

// ---------------------------------------------------------------------------
// P-PASS-4: "No matching passage on 'Cave'. [Add matching passage]" (§14.3)
// ---------------------------------------------------------------------------

interface PassageInfo {
  readonly from: number
  readonly target: number
  readonly colour: number
  readonly x: number
  readonly y: number
}

/** The passage a P-PASS-4 finding is about, when its destination board exists and is editable. */
export function passageForFinding(world: World, d: CoreDiagnostic): PassageInfo | null {
  const bi = d.location.board
  const si = d.location.stat
  if (bi === undefined || si === undefined) return null
  const board = world.boards[bi]
  const stat = board?.stats[si]
  if (!board || !stat || !inBoard(stat.x, stat.y)) return null
  const ti = tileIndex(stat.x, stat.y)
  const player = board.stats[0]
  // The same colour ZZT compares (the tile's, or the floor under the player standing on it).
  const colour = board.elements[ti] === E.PASSAGE ? board.colors[ti] : player && player.x === stat.x && player.y === stat.y ? player.underColor : -1
  if (colour < 0) return null
  const target = stat.p3
  if (target >= world.boards.length || target === bi) return null
  const tb = world.boards[target]
  if (!tb || tb.parseError !== undefined) return null
  return { from: bi, target, colour, x: stat.x, y: stat.y }
}

/** Nearest Empty cell without a stat, starting at (x, y) and growing square rings outward. */
export function nearestFreeCell(board: Board, x: number, y: number): { x: number; y: number } | null {
  for (let r = 0; r < 60; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
        const cx = x + dx
        const cy = y + dy
        if (!inBoard(cx, cy)) continue
        if (board.elements[tileIndex(cx, cy)] !== E.EMPTY) continue
        if (statAt(board, cx, cy) >= 0) continue
        return { x: cx, y: cy }
      }
    }
  }
  return null
}

/**
 * Places a passage of the same colour, leading back, on the destination
 * board (the same cell when free, else the nearest free one). Core
 * `placeElement` creates the stat exactly as ZZT's editor does.
 */
export function addMatchingPassage(world: World, d: CoreDiagnostic): { world: World; at: { boardIndex: number; x: number; y: number } } | null {
  const p = passageForFinding(world, d)
  if (!p) return null
  const tb = world.boards[p.target]
  const cell = nearestFreeCell(tb, p.x, p.y)
  if (!cell) return null
  const r = placeElement(tb, cell.x, cell.y, E.PASSAGE, p.colour, {
    exactColor: true,
    statDefaults: { ...EDITOR_STAT_DEFAULTS[E.PASSAGE], p3: p.from },
  })
  if (r.report.refused.length > 0 || r.board === tb) return null
  const boards = world.boards.slice()
  boards[p.target] = r.board
  return { world: { ...world, boards }, at: { boardIndex: p.target, x: cell.x, y: cell.y } }
}

// ---------------------------------------------------------------------------
// P-PASS-2: "The passage leads to board 50, which does not exist." (§8.4)
// ---------------------------------------------------------------------------

interface StrandedPassage {
  readonly boardIndex: number
  readonly statIndex: number
  readonly x: number
  readonly y: number
}

/** The passage a P-PASS-2 finding is about, while its destination is still past the last board and its board is editable. */
export function strandedPassage(world: World, d: CoreDiagnostic): StrandedPassage | null {
  const bi = d.location.board
  const si = d.location.stat
  if (bi === undefined || si === undefined) return null
  const board = world.boards[bi]
  const stat = board?.stats[si]
  if (!board || !stat || si < 1 || board.parseError !== undefined) return null
  if (stat.p3 < world.boards.length) return null
  return { boardIndex: bi, statIndex: si, x: stat.x, y: stat.y }
}

/**
 * Points a stranded passage at its own board. Same gameplay as now: ZZT's
 * BoardOpen re-opens the current board for a destination past the last board
 * (GAME.PAS L222-223), so the player still arrives at this board's matching
 * passage; but adding boards later no longer changes where it leads.
 */
export function passageToThisBoard(world: World, d: CoreDiagnostic): World {
  const p = strandedPassage(world, d)
  if (!p) return world
  const board = world.boards[p.boardIndex] as Board
  const next = updateStat(board, p.statIndex, { p3: p.boardIndex })
  if (next === board) return world
  const boards = world.boards.slice()
  boards[p.boardIndex] = next
  return { ...world, boards }
}

export const UI_FIXES: readonly UiFix[] = Object.freeze([
  {
    id: 'ui.addMatchingPassage',
    label: 'Add matching passage',
    applies: (d, world) => d.rule === 'P-PASS-4' && passageForFinding(world, d) !== null,
    run({ get }, d) {
      let placed: { boardIndex: number; x: number; y: number } | null = null
      // Whether the change ran: doc.apply refuses without running it in a read-only tab (its HUD says why).
      let computed = false
      const ok = get().doc.apply(
        'Add matching passage',
        (w) => {
          computed = true
          const r = addMatchingPassage(w, d)
          if (!r) return w
          placed = r.at
          return r.world
        },
        { boardIndex: passageForFinding(get().doc.world, d)?.target },
      )
      const at = placed as { boardIndex: number; x: number; y: number } | null
      if (ok && at) {
        get().view.toast({
          kind: 'success',
          message: `Added a matching passage at (${at.x}, ${at.y}) on board ${at.boardIndex}.`,
          actions: [{ label: 'Show', run: () => get().view.locate({ boardIndex: at.boardIndex, x: at.x, y: at.y }) }],
        })
      } else if (!ok && computed) {
        get().view.toast({ kind: 'warning', message: 'There is no free cell for a passage on that board.' })
      }
      return ok
    },
  },
  {
    id: 'ui.choosePassageDestination',
    label: 'Choose destination…',
    applies: (d, world) => d.rule === 'P-PASS-2' && strandedPassage(world, d) !== null,
    run({ get }, d) {
      const p = strandedPassage(get().doc.world, d)
      if (!p) return false
      const s = get()
      // The Inspector shares the RightDock with the Code panel: show the passage's Tile tab.
      if (s.code.panelOpen) s.code.closePanel()
      s.view.setLayout({ rightTab: 'tile', rightCollapsed: false })
      s.view.locate({ boardIndex: p.boardIndex, x: p.x, y: p.y, statIndex: p.statIndex })
      // The passage editor's "Leads to" board picker opens on this request.
      requestInspectorField(p.boardIndex, p.statIndex, 'p3')
      return true
    },
  },
  {
    id: 'ui.passageToThisBoard',
    label: 'Lead to this board',
    applies: (d, world) => d.rule === 'P-PASS-2' && strandedPassage(world, d) !== null,
    run({ get }, d) {
      const p = strandedPassage(get().doc.world, d)
      if (!p) return false
      return get().doc.apply(`Passage leads to board ${p.boardIndex}`, (w) => passageToThisBoard(w, d), { boardIndex: p.boardIndex })
    },
  },
  {
    id: 'ui.chooseStartBoard',
    label: 'Choose starting board…',
    applies: (d) => d.rule === 'W-HDR-2',
    run({ get }) {
      get().view.openDialog({ kind: 'worldSettings', props: { focus: 'startBoard' } })
      return true
    },
  },
  {
    id: 'ui.renameWorld',
    label: 'Rename world…',
    // About the world's Name (not about the file name, which Save as changes).
    applies: (d) => d.rule.startsWith('W-NAME') && d.fixId === undefined && !d.message.startsWith('The file name'),
    run({ get }) {
      get().view.openDialog({ kind: 'worldSettings', props: { focus: 'name' } })
      return true
    },
  },
])

const UI_FIX_BY_ID: ReadonlyMap<string, UiFix> = new Map(UI_FIXES.map((f) => [f.id, f]))

export function getUiFix(id: string): UiFix | undefined {
  return UI_FIX_BY_ID.get(id)
}

/** The fixes offered for a validator finding: its core fix first, then UI fixes. */
export function fixesFor(d: CoreDiagnostic, world: World): FixRef[] {
  const out: FixRef[] = []
  if (isCoreFixId(d.fixId)) out.push({ id: d.fixId, label: CORE_FIX_LABELS[d.fixId] })
  for (const f of UI_FIXES) if (f.applies(d, world)) out.push({ id: f.id, label: f.label })
  return out
}

/** Whether the fix changes the world by itself (no dialog): used by "Fix automatically". */
export function isDirectFix(id: string): boolean {
  return isCoreFixId(id) || id === 'ui.addMatchingPassage' || id === 'ui.passageToThisBoard'
}

/** The world after a core fix (pure). */
export function applyCoreFix(world: World, d: CoreDiagnostic, fixId: FixId, s: RootState): World {
  const diag: Diagnostic = { rule: d.rule, severity: d.severity, message: d.message, explanation: d.explanation, location: { ...d.location }, fixId }
  return coreApplyFix(world, diag, validateOptionsFor(s))
}

/**
 * Runs a fix for a diagnostic (default: its first fix). Core fixes are one
 * undoable change labelled "Fix: <label>". Returns true when something
 * happened.
 */
export function runFix(ctx: FixContext, d: UiDiagnostic, fixId?: string): boolean {
  const id = fixId ?? d.fixes[0]?.id
  if (id === undefined) return false
  if (isCoreFixId(id)) {
    if (d.fixId !== id) return false
    const s = ctx.get()
    return s.doc.apply(`Fix: ${CORE_FIX_LABELS[id]}`, (w) => applyCoreFix(w, d, id, ctx.get()), {
      ...(d.location.board !== undefined ? { boardIndex: d.location.board } : {}),
    })
  }
  const ui = getUiFix(id)
  return ui ? ui.run(ctx, d) : false
}

/** Safe order for applying several fixes in one pass (core autoFixAll's order): world first, then by board; per board, board-level fixes, then stats from the highest index down (a removal never shifts a stat still to be fixed). */
export function fixOrder(a: CoreDiagnostic, b: CoreDiagnostic): number {
  const ba = a.location.board ?? -1
  const bb = b.location.board ?? -1
  if (ba !== bb) return ba - bb
  const sa = a.location.stat ?? Number.POSITIVE_INFINITY
  const sb = b.location.stat ?? Number.POSITIVE_INFINITY
  return sa === sb ? 0 : sb > sa ? 1 : -1
}

/**
 * "Fix automatically" (export gate): applies the first direct fix of every
 * finding as ONE undoable change. Returns true when the world changed.
 */
export function applyDirectFixes(ctx: FixContext, diags: readonly UiDiagnostic[], label: string): boolean {
  const todo = diags.filter((d) => d.fixes.some((f) => isDirectFix(f.id))).sort(fixOrder)
  if (todo.length === 0) return false
  return ctx.get().doc.apply(label, (w) => {
    let world = w
    for (const d of todo) {
      const f = d.fixes.find((x) => isDirectFix(x.id))
      if (!f) continue
      if (isCoreFixId(f.id)) {
        if (d.fixId === f.id) world = applyCoreFix(world, d, f.id, ctx.get())
      } else if (f.id === 'ui.addMatchingPassage') {
        world = addMatchingPassage(world, d)?.world ?? world
      } else if (f.id === 'ui.passageToThisBoard') {
        world = passageToThisBoard(world, d)
      }
    }
    return world
  })
}
