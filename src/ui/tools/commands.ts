/**
 * WP3 Tools & services: command registrations (BUILD-PLAN §2.3, §5 row WP3;
 * keys per UI-SPEC §20.2 for the Modern, ZZT 3.2 and KevEdit presets).
 *
 * Also installs the editor services (float ops, Draw-mode plotting, gesture
 * cancel) and the clipboard listeners with the registry's state getter.
 */

import type { Command, CommandContext, CommandRegistry } from '../../state/commands'
import { commandRegistry } from '../../state/commands'
import { appStore } from '../../state/store'
import { keys } from '../../state/keymaps'
import { CATEGORY_CREATURE, CATEGORY_ITEM, CATEGORY_TERRAIN, E, getElement } from '../../core/elements'
import type { CellPos, ToolId } from '../../state/types'
import { TOOL_NUMBER_ORDER } from '../../state/types'
import {
  beginKeyPaste,
  copyToClipboard,
  hasClipboardClip,
  pasteFromClipboard,
  requestSystemCopy,
} from './clipboardService'
import type { MenuCategory } from './elementMenu'
import { openElementMenu } from './elementMenu'
import { cancelActiveGesture } from './gesture'
import {
  applyAtCursor,
  cancelShapeAnchor,
  eraseAtCursorOrSelection,
  fillAtCursorOrSelection,
  inspectAtCursor,
  pickUpAtCursor,
  toggleDrawMode,
} from './keyboardDrawing'
import { placeSingle } from './placementPrompt'
import {
  commitFloatChecked,
  commitFloatWithoutStats,
  deleteSelection,
  duplicateSelection,
  fillSelection,
  moveSelection,
  nudgeSelection,
  outlineSelection,
  randomFill,
  recolourSelection,
  selectAll,
  selectFloodAt,
  selectSimilarAt,
} from './selectionService'
import { installToolServices } from './services'
import type { GetState } from './shared'
import { clearPreview, currentBoard, isPlayerCell } from './shared'
import { toggleTextMode } from './textMode'
import { publishToolHint } from './toolRegistry'
import { toolPreviewStore } from './types'

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

const TOOL_INFO: Readonly<Record<ToolId, { title: string; letter: string; keywords: readonly string[] }>> = {
  pencil: { title: 'Pencil', letter: 'B', keywords: ['brush', 'paint', 'draw'] },
  eraser: { title: 'Eraser', letter: 'E', keywords: ['erase', 'delete', 'clear'] },
  line: { title: 'Straight line', letter: 'L', keywords: ['line', 'draw'] },
  rect: { title: 'Rectangle', letter: 'R', keywords: ['box', 'square', 'outline', 'filled'] },
  fill: { title: 'Fill', letter: 'G', keywords: ['flood', 'bucket', 'paint'] },
  select: { title: 'Select', letter: 'V', keywords: ['marquee', 'selection', 'wand'] },
  eyedropper: { title: 'Eyedropper', letter: 'I', keywords: ['pick', 'pipette', 'copy tile'] },
  text: { title: 'Text', letter: 'T', keywords: ['type', 'write', 'letters'] },
  hand: { title: 'Hand', letter: 'H', keywords: ['pan', 'scroll', 'move view'] },
}

/** Switch tools (§2.6). Pressing the active Rectangle / Fill key again toggles Outline/Filled / the match mode. */
export function selectTool(get: GetState, id: ToolId): void {
  const e = get().editor
  if (e.tool === id) {
    if (id === 'rect') {
      e.setToolOption('rectFilled', !e.toolOptions.rectFilled)
      get().view.showHud({ text: `Rectangle: ${get().editor.toolOptions.rectFilled ? 'filled' : 'outline'}`, kind: 'info', durationMs: 1000 })
    } else if (id === 'fill') {
      e.setToolOption('fillMode', e.toolOptions.fillMode === 'zzt' ? 'sameElement' : 'zzt')
      get().view.showHud({ text: `Fill: ${get().editor.toolOptions.fillMode === 'zzt' ? 'ZZT match (element and colour)' : 'same element (any colour)'}`, kind: 'info', durationMs: 1000 })
    }
    publishToolHint(get)
    return
  }
  cancelActiveGesture()
  cancelShapeAnchor(get)
  clearPreview()
  toolPreviewStore.getState().setCursor('default')
  get().editor.setTool(id)
  publishToolHint(get)
}

function toolCommands(): Command[] {
  return TOOL_NUMBER_ORDER.map((id, i) => {
    const info = TOOL_INFO[id]
    const digit = `Shift+${i + 1}`
    return {
      id: `tool.${id}`,
      title: info.title,
      category: 'Tools',
      scope: 'board',
      keys: { modern: keys(info.letter, digit), zzt: keys(digit), kevedit: keys(digit) },
      keywords: info.keywords,
      checked: (ctx: CommandContext) => ctx.get().editor.tool === id,
      run: (ctx: CommandContext) => selectTool(ctx.get, id),
    }
  })
}

// ---------------------------------------------------------------------------
// Keyboard drawing, F-menus
// ---------------------------------------------------------------------------

const hasSelection = (ctx: CommandContext): boolean => ctx.get().editor.selection !== null
const hasSelectionOrFloat = (ctx: CommandContext): boolean => ctx.get().editor.selection !== null || ctx.get().editor.float !== null

function argCell(ctx: CommandContext): CellPos {
  const a = ctx.args as Partial<CellPos> | undefined
  if (a && typeof a.x === 'number' && typeof a.y === 'number') return { x: a.x, y: a.y }
  return ctx.get().editor.cursor
}

function menuCommand(id: string, title: string, key: string, category: MenuCategory): Command {
  return {
    id,
    title,
    category: 'Draw',
    scope: 'board',
    keys: { modern: keys(key) },
    keywords: ['element', 'place', 'menu'],
    run: (ctx) => openElementMenu(ctx.get, category),
  }
}

function drawCommands(): Command[] {
  return [
    {
      id: 'draw.toggleMode',
      title: 'Draw mode',
      category: 'Draw',
      scope: 'board',
      keys: { modern: keys('Tab') },
      description: 'Every cursor move places the brush (ZZT Tab).',
      checked: (ctx) => ctx.get().editor.mode === 'draw',
      run: (ctx) => toggleDrawMode(ctx.get),
    },
    {
      id: 'draw.applyAtCursor',
      title: 'Apply tool at cursor',
      category: 'Draw',
      scope: 'board',
      keys: { modern: keys('Space') },
      description: 'Pencil places (ZZT preset: plot if empty, else erase); Line/Rectangle/Select set a corner.',
      run: (ctx) => applyAtCursor(ctx.get, ctx.preset),
    },
    {
      id: 'draw.inspectAtCursor',
      title: 'Inspect tile at cursor',
      category: 'Draw',
      scope: 'board',
      keys: { modern: keys('Enter') },
      run: (ctx) => inspectAtCursor(ctx.get, ctx.preset),
    },
    {
      id: 'draw.pickUp',
      title: 'Pick up tile at cursor',
      category: 'Draw',
      scope: 'board',
      keys: { modern: keys('Insert') },
      keywords: ['eyedropper', 'copy tile', 'brush'],
      run: (ctx) => pickUpAtCursor(ctx.get),
    },
    {
      id: 'draw.erase',
      title: 'Erase at cursor / delete selection',
      category: 'Draw',
      scope: 'board',
      keys: { modern: keys('Delete', 'Backspace') },
      run: (ctx) => {
        eraseAtCursorOrSelection(ctx.get)
      },
    },
    {
      id: 'draw.fill',
      title: 'Fill at cursor / fill selection',
      category: 'Draw',
      scope: 'board',
      keys: { modern: keys('F'), zzt: keys('X'), kevedit: keys('F') },
      keywords: ['flood', 'bucket'],
      run: (ctx) => {
        fillAtCursorOrSelection(ctx.get)
      },
    },
    {
      id: 'draw.randomFill',
      title: 'Random fill from slots',
      category: 'Draw',
      scope: 'board',
      keys: { modern: keys('Shift+F'), zzt: [], kevedit: keys('Shift+F') },
      run: (ctx) => {
        randomFill(ctx.get)
      },
    },
    menuCommand('menu.items', 'Items menu (F1)', 'F1', CATEGORY_ITEM),
    menuCommand('menu.creatures', 'Creatures menu (F2)', 'F2', CATEGORY_CREATURE),
    menuCommand('menu.terrain', 'Terrain menu (F3)', 'F3', CATEGORY_TERRAIN),
    {
      id: 'draw.textMode',
      title: 'Text mode (F4)',
      category: 'Draw',
      scope: 'board',
      keys: { modern: keys('F4') },
      checked: (ctx) => ctx.get().editor.mode === 'text',
      run: (ctx) => {
        toggleTextMode(ctx.get)
      },
    },
    {
      id: 'player.moveHere',
      title: 'Move player here',
      category: 'Board',
      scope: 'board',
      keys: {},
      description: 'args: {x, y} (default: the keyboard cursor).',
      enabled: (ctx) => {
        const c = argCell(ctx)
        return !isPlayerCell(currentBoard(ctx.get()), c.x, c.y)
      },
      run: (ctx) => {
        placeSingle(ctx.get, argCell(ctx), 'plot', { element: E.PLAYER, colour: getElement(E.PLAYER).color, source: 'default' })
      },
    },
  ]
}

// ---------------------------------------------------------------------------
// Clipboard and selection
// ---------------------------------------------------------------------------

function editCommands(): Command[] {
  return [
    {
      id: 'edit.cut',
      title: 'Cut',
      category: 'Edit',
      scope: 'board',
      keys: { modern: keys('Ctrl+X') },
      enabled: hasSelection,
      run: (ctx) => {
        if (!copyToClipboard(ctx.get, { cut: true })) return false
        // Key presses let the browser fire its cut event (system clipboard write).
        if (ctx.source === 'key') return false
        requestSystemCopy()
        return true
      },
    },
    {
      id: 'edit.copy',
      title: 'Copy',
      category: 'Edit',
      scope: 'board',
      keys: { modern: keys('Ctrl+C') },
      enabled: hasSelectionOrFloat,
      run: (ctx) => {
        if (!copyToClipboard(ctx.get)) return false
        if (ctx.source === 'key') return false
        requestSystemCopy()
        return true
      },
    },
    {
      id: 'edit.paste',
      title: 'Paste',
      category: 'Edit',
      scope: 'board',
      keys: { modern: keys('Ctrl+V') },
      description: 'Tiles from this editor (any tab) or plain text as text tiles.',
      enabled: (ctx) => ctx.source === 'key' || hasClipboardClip(),
      run: (ctx) => {
        if (ctx.source === 'key') {
          beginKeyPaste(ctx.get, false)
          return false
        }
        return pasteFromClipboard(ctx.get)
      },
    },
    {
      id: 'edit.pasteInPlace',
      title: 'Paste in place',
      category: 'Edit',
      scope: 'board',
      keys: { modern: keys('Ctrl+Shift+V') },
      enabled: (ctx) => ctx.source === 'key' || hasClipboardClip(),
      run: (ctx) => {
        if (ctx.source === 'key') {
          beginKeyPaste(ctx.get, true)
          return false
        }
        return pasteFromClipboard(ctx.get, { inPlace: true })
      },
    },
    {
      id: 'edit.duplicate',
      title: 'Duplicate',
      category: 'Edit',
      scope: 'board',
      keys: { modern: keys('Ctrl+D') },
      enabled: hasSelection,
      run: (ctx) => duplicateSelection(ctx.get),
    },
    {
      id: 'edit.delete',
      title: 'Delete',
      category: 'Edit',
      scope: 'board',
      keys: {},
      description: 'Erase every selected tile (Del / Backspace on the board).',
      enabled: hasSelectionOrFloat,
      run: (ctx) => eraseAtCursorOrSelection(ctx.get),
    },
    {
      id: 'edit.selectAll',
      title: 'Select all',
      category: 'Edit',
      scope: 'board',
      keys: { modern: keys('Ctrl+A') },
      run: (ctx) => selectAll(ctx.get),
    },
    {
      id: 'edit.selectSimilar',
      title: 'Select similar',
      category: 'Edit',
      scope: 'board',
      keys: { modern: [], zzt: [], kevedit: keys('Shift+X') },
      description: 'Every tile with the same element and colour as the one at the cursor (Shift+double-click with Select).',
      run: (ctx) => selectSimilarAt(ctx.get, argCell(ctx)),
    },
    {
      id: 'edit.selectFlood',
      title: 'Select matching area',
      category: 'Edit',
      scope: 'board',
      keys: { modern: [], zzt: [], kevedit: keys('X') },
      description: 'The connected area matching the tile at the cursor (double-click with Select).',
      keywords: ['flood select', 'magic wand'],
      run: (ctx) => selectFloodAt(ctx.get, argCell(ctx)),
    },
    {
      id: 'edit.deselect',
      title: 'Deselect',
      category: 'Edit',
      scope: 'board',
      keys: {},
      enabled: hasSelection,
      run: (ctx) => ctx.get().editor.clearSelection(),
    },
    {
      id: 'selection.move',
      title: 'Move selection',
      category: 'Selection',
      scope: 'board',
      keys: { modern: keys('M'), zzt: [], kevedit: keys('M') },
      description: 'Lift the selection into a float; arrows move it, Enter places it, Esc puts it back.',
      enabled: hasSelection,
      run: (ctx) => moveSelection(ctx.get),
    },
    ...(
      [
        ['Up', 0, -1, 'ArrowUp'],
        ['Down', 0, 1, 'ArrowDown'],
        ['Left', -1, 0, 'ArrowLeft'],
        ['Right', 1, 0, 'ArrowRight'],
      ] as const
    ).map(
      ([dir, dx, dy, key]): Command => ({
        id: `selection.nudge${dir}`,
        title: `Nudge selection ${dir.toLowerCase()}`,
        category: 'Selection',
        scope: 'board',
        keys: { modern: [{ key, alt: true }] },
        repeat: true,
        palette: false,
        enabled: hasSelectionOrFloat,
        run: (ctx) => nudgeSelection(ctx.get, dx, dy),
      }),
    ),
    {
      id: 'selection.outline',
      title: 'Outline selection with brush',
      category: 'Selection',
      scope: 'board',
      keys: { modern: [], zzt: [], kevedit: keys('E') },
      enabled: hasSelection,
      run: (ctx) => outlineSelection(ctx.get),
    },
    {
      id: 'selection.fillWithBrush',
      title: 'Fill selection with brush',
      category: 'Selection',
      scope: 'board',
      keys: {},
      enabled: hasSelection,
      run: (ctx) => fillSelection(ctx.get),
    },
    {
      id: 'selection.recolour',
      title: 'Recolour selection with brush colour',
      category: 'Selection',
      scope: 'board',
      keys: {},
      enabled: hasSelection,
      run: (ctx) => recolourSelection(ctx.get),
    },
    {
      id: 'selection.delete',
      title: 'Delete selection',
      category: 'Selection',
      scope: 'board',
      keys: {},
      palette: false,
      enabled: hasSelection,
      run: (ctx) => deleteSelection(ctx.get),
    },
    // Float actions (FloatHud buttons, palette); keys are handled in float scope (T, U, Enter, Space).
    {
      id: 'float.commit',
      title: 'Place floating tiles',
      category: 'Selection',
      scope: 'board',
      keys: {},
      enabled: (ctx) => ctx.get().editor.float !== null,
      run: (ctx) => commitFloatChecked(ctx.get),
    },
    {
      id: 'float.cancel',
      title: 'Cancel floating tiles',
      category: 'Selection',
      scope: 'board',
      keys: {},
      enabled: (ctx) => ctx.get().editor.float !== null,
      run: (ctx) => ctx.get().editor.cancelFloat(),
    },
    {
      id: 'float.toggleSkipEmpty',
      title: 'Float: skip empty tiles',
      category: 'Selection',
      scope: 'board',
      keys: {},
      enabled: (ctx) => ctx.get().editor.float !== null,
      checked: (ctx) => ctx.get().editor.float?.skipEmpty === true,
      run: (ctx) => {
        const f = ctx.get().editor.float
        if (f) ctx.get().editor.setFloatOption('skipEmpty', !f.skipEmpty)
      },
    },
    {
      id: 'float.toggleUnder',
      title: 'Float: use the destination as Under',
      category: 'Selection',
      scope: 'board',
      keys: {},
      enabled: (ctx) => ctx.get().editor.float !== null,
      checked: (ctx) => ctx.get().editor.float?.underMode === 'destination',
      run: (ctx) => {
        const f = ctx.get().editor.float
        if (f) ctx.get().editor.setFloatOption('underMode', f.underMode === 'keep' ? 'destination' : 'keep')
      },
    },
    {
      id: 'float.pasteWithoutStats',
      title: 'Paste only tiles without stats',
      category: 'Selection',
      scope: 'board',
      keys: {},
      enabled: (ctx) => ctx.get().editor.float !== null,
      run: (ctx) => commitFloatWithoutStats(ctx.get),
    },
  ]
}

/** Every WP3 command (exported for tests and the shortcut sheet). */
export function wp3Commands(): Command[] {
  return [...toolCommands(), ...drawCommands(), ...editCommands()]
}

export function registerCommands(registry: CommandRegistry): void {
  registry.registerAll(wp3Commands())
  const get = registry.context().get
  // The app registry is bound to appStore: also keep the StatusBar hint in step with tool switches made elsewhere.
  installToolServices(get, registry === commandRegistry ? { store: appStore } : {})
  publishToolHint(get)
}
