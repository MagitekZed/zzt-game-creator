/**
 * Commands owned by WP0a (UI-SPEC §16, §20.1, §4.3, §4.5, §5.3):
 *
 * - edit.undo / edit.redo / edit.historyJump / edit.history
 * - view.commandPalette (Ctrl+K, Ctrl+Shift+P)
 * - app.escape (the Esc cascade, bubble phase)
 * - view.cycleRegion / view.cycleRegionBack (F6 / Shift+F6)
 * - cursor.* (board scope): arrows / numpad 8 4 6 2, Home/End,
 *   Ctrl+Home/End; Shift+arrows (Modern/KevEdit extend selection, ZZT plot
 *   then move); Ctrl+Shift+arrows (ZZT extend selection). In a float, arrows
 *   move the float ±1 and Shift+arrows ±5 (§8.3). In Draw mode every move
 *   plots (EditorServices.plotAtCursor, WP3).
 * - board.followExit* (Ctrl+arrows)
 * - view.overlayLeader ('O') and view.overlay.* (O + key, §5.3; Ctrl+' is WP2's view.grid)
 */

import type { Command, CommandContext, CommandRegistry } from '../state/commands'
import { keys } from '../state/keymaps'
import { BOARD_HEIGHT, BOARD_WIDTH, EXIT_EAST, EXIT_NORTH, EXIT_SOUTH, EXIT_WEST } from '../core/model'
import type { OverlayFlags, OverlayKey } from '../state/types'
import { HIDDEN_THINGS_OVERLAYS } from '../state/types'
import { getEditorServices, rectSelection } from '../state/slices/editor'
import { canRedo, canUndo } from '../state/slices/history'
import { cycleRegion, defaultEscapeEnv, runEscapeCascade } from '../ui/input'

type Dir = 'Up' | 'Down' | 'Left' | 'Right'

/**
 * Undo / redo / history jumps act on the world in the editor only: on Home the
 * world kept in memory is detached from storage, so they are disabled there.
 */
function inEditor(ctx: CommandContext): boolean {
  return ctx.get().view.screen === 'editor'
}

const DIRS: readonly { readonly dir: Dir; readonly dx: number; readonly dy: number; readonly numpad: string; readonly exit: number; readonly name: string }[] = [
  { dir: 'Up', dx: 0, dy: -1, numpad: 'Numpad8', exit: EXIT_NORTH, name: 'north' },
  { dir: 'Down', dx: 0, dy: 1, numpad: 'Numpad2', exit: EXIT_SOUTH, name: 'south' },
  { dir: 'Left', dx: -1, dy: 0, numpad: 'Numpad4', exit: EXIT_WEST, name: 'west' },
  { dir: 'Right', dx: 1, dy: 0, numpad: 'Numpad6', exit: EXIT_EAST, name: 'east' },
]

/** Keyboard cursor movement incl. float / text-caret / Draw-mode behaviour. */
function moveCursorCommand(ctx: CommandContext, dx: number, dy: number): void {
  const e = ctx.get().editor
  if (e.float) {
    e.moveFloat(dx, dy)
    return
  }
  e.moveCursor(dx, dy)
  if (ctx.get().editor.mode === 'draw') getEditorServices().plotAtCursor?.(ctx.get)
}

/** Shift+arrows (Modern/KevEdit), Ctrl+Shift+arrows (ZZT): extend a rectangular selection from the anchor. */
function extendSelection(ctx: CommandContext, dx: number, dy: number): void {
  const e = ctx.get().editor
  if (e.float) {
    e.moveFloat(dx * 5, dy * 5)
    return
  }
  const anchor = e.selection?.anchor ?? e.cursor
  e.moveCursor(dx, dy)
  const cursor = ctx.get().editor.cursor
  ctx.get().editor.setSelection(rectSelection(anchor, cursor, anchor))
}

/** ZZT preset Shift+arrows: plot at the cursor, then move (EDITOR.PAS). */
function plotThenMove(ctx: CommandContext, dx: number, dy: number): void {
  const e = ctx.get().editor
  if (e.float) {
    e.moveFloat(dx * 5, dy * 5)
    return
  }
  getEditorServices().plotAtCursor?.(ctx.get)
  ctx.get().editor.moveCursor(dx, dy)
}

function setCursorCommand(ctx: CommandContext, x: (cx: number) => number, y: (cy: number) => number): void {
  const e = ctx.get().editor
  if (e.float) return
  e.setCursor(x(e.cursor.x), y(e.cursor.y))
  if (ctx.get().editor.mode === 'draw') getEditorServices().plotAtCursor?.(ctx.get)
}

function followExit(ctx: CommandContext, exit: number, name: string): void {
  const s = ctx.get()
  const board = s.doc.world.boards[s.editor.boardIndex]
  const dest = board?.info.exits[exit] ?? 0
  if (dest > 0 && dest < s.doc.world.boards.length) {
    s.editor.switchBoard(dest, { via: 'exit' })
    return
  }
  const text = dest > 0 ? `Exit ${name} leads to board ${dest}, which doesn't exist` : `No exit ${name} · set it in the Board tab`
  s.view.showHud({ text, kind: dest > 0 ? 'warning' : 'info', durationMs: 1200 })
}

interface OverlayDef {
  readonly key: OverlayKey
  readonly letter: string
  readonly title: string
}

const OVERLAYS: readonly OverlayDef[] = [
  { key: 'invisibleAsBlock', letter: 'I', title: 'Invisible walls as ░' },
  { key: 'statMarkers', letter: 'S', title: 'Stat markers' },
  { key: 'statsUnder', letter: 'U', title: 'Stats under tiles' },
  { key: 'colouredEmpties', letter: 'E', title: 'Coloured empties' },
  { key: 'objectNames', letter: 'N', title: 'Object names' },
  { key: 'passageDestinations', letter: 'P', title: 'Passage destinations' },
  { key: 'hidden', letter: 'H', title: 'All hidden things' },
  { key: 'problemMarkers', letter: 'M', title: 'Problem markers' },
  { key: 'darkPreview', letter: 'D', title: 'Dark preview' },
  { key: 'torchLit', letter: 'T', title: 'Torch lit' },
  { key: 'blink', letter: 'B', title: 'Blink: Animate / Still / Bright backgrounds' },
  { key: 'animateTicks', letter: 'A', title: 'Animate ticks' },
  { key: 'grid', letter: 'G', title: 'Grid' },
  { key: 'rulers', letter: 'R', title: 'Rulers' },
  { key: 'blockedEdges', letter: 'X', title: 'Blocked edge entries' },
  { key: 'crosshair', letter: 'C', title: 'Crosshair' },
  { key: 'playerStart', letter: 'L', title: 'Player start ring' },
]

function overlayChecked(o: OverlayFlags, key: OverlayKey): boolean {
  if (key === 'blink') return o.blink === 'animate'
  if (key === 'hidden') return HIDDEN_THINGS_OVERLAYS.every((k) => o[k])
  return o[key]
}

/** Command id of an overlay toggle, e.g. 'view.overlay.grid'. */
export function overlayCommandId(key: OverlayKey): string {
  return `view.overlay.${key}`
}

export function coreCommands(): Command[] {
  const cmds: Command[] = [
    {
      id: 'edit.undo',
      title: 'Undo',
      category: 'Edit',
      scope: 'global',
      keys: { modern: keys('Ctrl+Z') },
      repeat: true,
      enabled: (ctx) => inEditor(ctx) && canUndo(ctx.get()),
      run: (ctx) => ctx.get().history.undo(),
    },
    {
      id: 'edit.redo',
      title: 'Redo',
      category: 'Edit',
      scope: 'global',
      keys: { modern: keys('Ctrl+Shift+Z', 'Ctrl+Y') },
      repeat: true,
      enabled: (ctx) => inEditor(ctx) && canRedo(ctx.get()),
      run: (ctx) => ctx.get().history.redo(),
    },
    {
      id: 'edit.historyJump',
      title: 'Jump to history entry',
      category: 'Edit',
      scope: 'global',
      keys: {},
      palette: false,
      description: 'args: number of applied changes to move to (History drawer row k → k).',
      enabled: (ctx) => inEditor(ctx),
      run: (ctx) => (typeof ctx.args === 'number' ? ctx.get().history.jumpTo(ctx.args) : false),
    },
    {
      id: 'edit.history',
      title: 'History',
      category: 'Edit',
      scope: 'global',
      keys: {},
      keywords: ['undo', 'redo', 'changes'],
      run: (ctx) => ctx.get().view.openDrawer('history'),
    },
    {
      id: 'view.commandPalette',
      title: 'Command palette',
      category: 'View',
      scope: 'global',
      keys: { modern: keys('Ctrl+K', 'Ctrl+Shift+P') },
      palette: false,
      run: (ctx) => {
        const v = ctx.get().view
        if (v.paletteOpen) v.closePalette()
        else v.openPalette('')
      },
    },
    {
      id: 'app.escape',
      title: 'Cancel / back to board',
      category: 'Edit',
      scope: 'global',
      keys: { modern: keys('Escape') },
      phase: 'bubble',
      palette: false,
      run: (ctx) => {
        runEscapeCascade(defaultEscapeEnv(ctx.get, ctx.scope))
      },
    },
    {
      id: 'view.cycleRegion',
      title: 'Next region',
      category: 'View',
      scope: 'global',
      keys: { modern: keys('F6') },
      palette: false,
      run: () => cycleRegion(1) !== null,
    },
    {
      id: 'view.cycleRegionBack',
      title: 'Previous region',
      category: 'View',
      scope: 'global',
      keys: { modern: keys('Shift+F6') },
      palette: false,
      run: () => cycleRegion(-1) !== null,
    },
    {
      id: 'cursor.rowStart',
      title: 'Cursor to row start',
      category: 'Cursor',
      scope: 'board',
      keys: { modern: keys('Home') },
      palette: false,
      run: (ctx) => setCursorCommand(ctx, () => 1, (y) => y),
    },
    {
      id: 'cursor.rowEnd',
      title: 'Cursor to row end',
      category: 'Cursor',
      scope: 'board',
      keys: { modern: keys('End') },
      palette: false,
      run: (ctx) => setCursorCommand(ctx, () => BOARD_WIDTH, (y) => y),
    },
    {
      id: 'cursor.boardStart',
      title: 'Cursor to top-left corner',
      category: 'Cursor',
      scope: 'board',
      keys: { modern: keys('Ctrl+Home') },
      palette: false,
      run: (ctx) => setCursorCommand(ctx, () => 1, () => 1),
    },
    {
      id: 'cursor.boardEnd',
      title: 'Cursor to bottom-right corner',
      category: 'Cursor',
      scope: 'board',
      keys: { modern: keys('Ctrl+End') },
      palette: false,
      run: (ctx) => setCursorCommand(ctx, () => BOARD_WIDTH, () => BOARD_HEIGHT),
    },
    {
      id: 'view.overlayLeader',
      title: 'Overlay keys (O + key)',
      category: 'View',
      scope: 'board',
      keys: { modern: keys('O', 'Shift+O') },
      palette: false,
      run: (ctx) => ctx.get().editor.setLeader('O'),
    },
  ]

  for (const d of DIRS) {
    const arrow = `Arrow${d.dir}`
    cmds.push(
      {
        id: `cursor.move${d.dir}`,
        title: `Move cursor ${d.name}`,
        category: 'Cursor',
        scope: 'board',
        keys: { modern: [{ key: arrow }, { code: d.numpad }] },
        repeat: true,
        palette: false,
        run: (ctx) => moveCursorCommand(ctx, d.dx, d.dy),
      },
      {
        id: `cursor.extend${d.dir}`,
        title: `Extend selection ${d.name}`,
        category: 'Cursor',
        scope: 'board',
        keys: { modern: [{ key: arrow, shift: true }], zzt: [{ key: arrow, shift: true, ctrl: true }], kevedit: [{ key: arrow, shift: true }] },
        repeat: true,
        palette: false,
        run: (ctx) => extendSelection(ctx, d.dx, d.dy),
      },
      {
        id: `cursor.plotMove${d.dir}`,
        title: `Plot, then move ${d.name}`,
        category: 'Cursor',
        scope: 'board',
        keys: { modern: [], zzt: [{ key: arrow, shift: true }], kevedit: [] },
        repeat: true,
        palette: false,
        run: (ctx) => plotThenMove(ctx, d.dx, d.dy),
      },
      {
        id: `board.followExit${d.dir === 'Up' ? 'North' : d.dir === 'Down' ? 'South' : d.dir === 'Left' ? 'West' : 'East'}`,
        title: `Follow exit ${d.name}`,
        category: 'Board',
        scope: 'board',
        keys: { modern: [{ key: arrow, ctrl: true }] },
        run: (ctx) => followExit(ctx, d.exit, d.name),
      },
    )
  }

  for (const o of OVERLAYS) {
    cmds.push({
      id: overlayCommandId(o.key),
      title: `Overlay: ${o.title}`,
      category: 'View',
      scope: 'global',
      // Ctrl+' belongs to WP2's view.grid (BUILD-PLAN §5), which toggles the same flag at 2× and above.
      keys: { modern: keys(`O ${o.letter}`) },
      checked: (ctx) => overlayChecked(ctx.get().view.overlays, o.key),
      run: (ctx) => ctx.get().view.toggleOverlay(o.key),
    })
  }

  return cmds
}

/** Registers every WP0a command (called first by registerAll). */
export function registerCoreCommands(registry: CommandRegistry): void {
  registry.registerAll(coreCommands())
}
