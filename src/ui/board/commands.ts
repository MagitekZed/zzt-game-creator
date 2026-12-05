/**
 * WP2 Board canvas commands (BUILD-PLAN §5, UI-SPEC §2.3, §5.3, §8.2, §20):
 *
 * - view.zoomIn (Ctrl+=), view.zoomOut (Ctrl+−), view.zoomFit (Ctrl+0),
 *   view.zoom1x … view.zoom4x (View › Zoom; nearest offered device step);
 * - view.grid (Ctrl+', View › Grid; disabled below 2×). WP0a's
 *   view.overlay.grid (O G) toggles the same flag;
 * - view.boardOrMap (Shift+M, all presets; toggles view.centerMode) plus a
 *   hidden atlas-scope twin so Shift+M also comes back from the map;
 * - edit.findOnBoard (Ctrl+F, all presets);
 * - board.contextMenu (Shift+F10 / ContextMenu key at the keyboard cursor).
 *
 * F1/F2/F3 (menu.items / menu.creatures / menu.terrain) belong to WP3, which
 * opens WP2's ElementMenuPopover through openElementMenu.
 */

import type { Command, CommandContext, CommandRegistry } from '../../state/commands'
import { keys } from '../../state/keymaps'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import type { RootState } from '../../state/store'
import { boardUiStore } from './boardUiStore'
import { cssScale, nextZoomStep, stepForCssScale } from './geometry'

/** The display's device pixel ratio as the viewport last measured it. */
export function currentDpr(): number {
  const g = boardUiStore.getState().geometry
  if (g) return g.dpr
  return typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1
}

/**
 * Anchor a keyboard zoom at the keyboard cursor when it is visible in the
 * well, otherwise at the board point under the well's centre.
 */
function anchorKeyboardZoom(get: () => RootState): void {
  const g = boardUiStore.getState().geometry
  if (!g) return
  const c = get().editor.cursor
  const boardW = g.cellW * BOARD_WIDTH
  const boardH = g.cellH * BOARD_HEIGHT
  const cx = g.boardClientX + (c.x - 0.5) * g.cellW
  const cy = g.boardClientY + (c.y - 0.5) * g.cellH
  const visible = cx >= g.well.x && cx <= g.well.x + g.well.width && cy >= g.well.y && cy <= g.well.y + g.well.height
  if (visible) {
    boardUiStore.getState().setZoomAnchor({ u: (c.x - 0.5) / BOARD_WIDTH, v: (c.y - 0.5) / BOARD_HEIGHT, px: cx - g.well.x, py: cy - g.well.y })
    return
  }
  const mx = g.well.x + g.well.width / 2
  const my = g.well.y + g.well.height / 2
  const u = Math.max(0, Math.min(1, (mx - g.boardClientX) / boardW))
  const v = Math.max(0, Math.min(1, (my - g.boardClientY) / boardH))
  boardUiStore.getState().setZoomAnchor({ u, v, px: g.well.width / 2, py: g.well.height / 2 })
}

function zoomTo(ctx: CommandContext, step: number): boolean {
  const v = ctx.get().view
  if (step === v.zoomStep && !v.fit) return true
  anchorKeyboardZoom(ctx.get)
  ctx.get().view.setZoom(step)
  return true
}

function onBoardScreen(ctx: CommandContext): boolean {
  const v = ctx.get().view
  return v.screen === 'editor'
}

const ZOOM_PRESETS: readonly number[] = [1, 2, 3, 4]

export function boardCommands(): Command[] {
  const cmds: Command[] = [
    {
      id: 'view.zoomIn',
      title: 'Zoom in',
      category: 'View',
      scope: 'global',
      keys: { modern: keys('Ctrl+=', 'Ctrl++') },
      keywords: ['bigger', 'magnify'],
      enabled: onBoardScreen,
      run: (ctx) => zoomTo(ctx, nextZoomStep(ctx.get().view.zoomStep, 1, currentDpr())),
    },
    {
      id: 'view.zoomOut',
      title: 'Zoom out',
      category: 'View',
      scope: 'global',
      keys: { modern: keys('Ctrl+-') },
      keywords: ['smaller'],
      enabled: onBoardScreen,
      run: (ctx) => zoomTo(ctx, nextZoomStep(ctx.get().view.zoomStep, -1, currentDpr())),
    },
    {
      id: 'view.zoomFit',
      title: 'Fit board',
      category: 'View',
      scope: 'global',
      keys: { modern: keys('Ctrl+0') },
      keywords: ['zoom', 'fit'],
      enabled: onBoardScreen,
      checked: (ctx) => ctx.get().view.fit,
      run: (ctx) => {
        ctx.get().view.fitZoom()
        ctx.get().view.setScroll(0, 0)
      },
    },
    ...ZOOM_PRESETS.map(
      (k): Command => ({
        id: `view.zoom${k}x`,
        title: `Zoom ${k}×`,
        category: 'View',
        scope: 'global',
        keys: {},
        keywords: ['zoom'],
        description: `Nearest pixel-exact zoom to ${k}× for this display.`,
        enabled: onBoardScreen,
        checked: (ctx) => !ctx.get().view.fit && ctx.get().view.zoomStep === stepForCssScale(k, currentDpr()),
        run: (ctx) => zoomTo(ctx, stepForCssScale(k, currentDpr())),
      }),
    ),
    {
      id: 'view.grid',
      title: 'Grid',
      category: 'View',
      scope: 'global',
      keys: { modern: keys("Ctrl+'") },
      keywords: ['lines', 'cells'],
      description: 'Lines between cells (2× and larger). Also O G.',
      enabled: (ctx) => cssScale(ctx.get().view.zoomStep, currentDpr()) >= 2 - 1e-9,
      checked: (ctx) => ctx.get().view.overlays.grid,
      run: (ctx) => ctx.get().view.toggleOverlay('grid'),
    },
    {
      id: 'view.boardOrMap',
      title: 'Board / World map',
      category: 'View',
      scope: 'board',
      keys: { modern: keys('Shift+M') },
      keywords: ['atlas', 'map', 'world'],
      enabled: onBoardScreen,
      checked: (ctx) => ctx.get().view.centerMode === 'map',
      run: (ctx) => {
        const v = ctx.get().view
        v.setCenterMode(v.centerMode === 'board' ? 'map' : 'board')
      },
    },
    {
      id: 'view.boardFromMap',
      title: 'Back to the board',
      category: 'View',
      scope: 'atlas',
      keys: { modern: keys('Shift+M') },
      palette: false,
      run: (ctx) => {
        if (ctx.get().view.centerMode !== 'map') return false
        ctx.get().view.setCenterMode('board')
        return true
      },
    },
    {
      id: 'edit.findOnBoard',
      title: 'Find on board…',
      category: 'Edit',
      scope: 'board',
      keys: { modern: keys('Ctrl+F') },
      keywords: ['search', 'select', 'element', 'name', 'code'],
      enabled: onBoardScreen,
      run: (ctx) => {
        if (ctx.get().view.centerMode !== 'board') ctx.get().view.setCenterMode('board')
        boardUiStore.getState().openFind()
      },
    },
    {
      id: 'board.contextMenu',
      title: 'Cell menu',
      category: 'Board',
      scope: 'board',
      keys: { modern: keys('Shift+F10', 'ContextMenu') },
      palette: false,
      run: (ctx) => {
        const g = boardUiStore.getState().geometry
        if (!g || ctx.get().view.centerMode !== 'board') return false
        const c = ctx.get().editor.cursor
        boardUiStore.getState().openContextMenu({
          clientX: g.boardClientX + c.x * g.cellW,
          clientY: g.boardClientY + c.y * g.cellH,
          cell: { x: c.x, y: c.y },
        })
        return true
      },
    },
  ]
  return cmds
}

export function registerCommands(registry: CommandRegistry): void {
  registry.registerAll(boardCommands())
}
