/**
 * The canvas context menu (UI-SPEC §4.7; 220 w, 28 h rows, shortcuts
 * right-aligned): Inspect · Edit code… · Go to destination · Follow exit ·
 * Pick up as brush · Copy tile · Select similar · Select in Stats · Find
 * references to @name · Move player here · Play from here · Delete. With a
 * selection under the pointer, Cut / Copy / Paste / Paste in place / Delete
 * / Fill with brush / Recolour with brush colour / Duplicate come first.
 *
 * Items that belong to other packages run their registered commands (and
 * are left out when nobody registered them); board actions go through
 * doc.apply with core operations (placement.ts).
 */

import { useStore as useVanillaStore } from 'zustand'
import { E } from '../../core/elements'
import { BOARD_HEIGHT, BOARD_WIDTH, EXIT_EAST, EXIT_NORTH, EXIT_SOUTH, EXIT_WEST, tileIndex } from '../../core/model'
import type { CommandRegistry } from '../../state/commands'
import { useCommandRegistry } from '../../state/commands'
import { formatKeys } from '../../state/keymaps'
import { rectSelection, statIndexAt } from '../../state/slices/editor'
import type { RootState } from '../../state/store'
import { appStore } from '../../state/store'
import type { CellPos } from '../../state/types'
import { ContextMenu } from '../primitives'
import type { MenuEntry, MenuItem } from '../primitives'
import { inspectCell } from '../tools/tools/common'
import { boardUiStore } from './boardUiStore'
import { EXIT_NAMES, boardTitleText } from './exits'
import { eraseAt, movePlayerTo } from './placement'
import { statName } from './readout'

type Registry = Pick<CommandRegistry, 'has' | 'isEnabled' | 'keysFor' | 'run' | 'platform'>

function shortcut(registry: Registry, id: string, preset: RootState['prefs']['keymap']): string | undefined {
  const label = formatKeys(registry.keysFor(id, preset).slice(0, 1), registry.platform)
  return label || undefined
}

/** Builds the §4.7 items for `cell` (exported for tests). */
export function buildContextMenuItems(get: () => RootState, registry: Registry, cell: CellPos): MenuEntry[] {
  const s = get()
  const bi = s.editor.boardIndex
  const world = s.doc.world
  const board = world.boards[bi]
  if (!board) return []
  const preset = s.prefs.keymap
  const { x, y } = cell
  const i = tileIndex(x, y)
  const element = board.elements[i]
  const statIndex = statIndexAt(board, x, y)
  const player = board.stats[0]
  const isPlayerCell = player !== undefined && player.x === x && player.y === y
  const readOnly = board.parseError !== undefined
  const cmd = (id: string, label: string, args?: unknown): MenuItem | null =>
    registry.has(id)
      ? {
          id,
          label,
          ...(shortcut(registry, id, preset) ? { shortcut: shortcut(registry, id, preset) } : {}),
          disabled: !registry.isEnabled(id, { source: 'menu' }),
          onSelect: () => {
            registry.run(id, { source: 'menu', ...(args !== undefined ? { args } : {}) })
          },
        }
      : null
  const out: MenuEntry[] = []
  const push = (item: MenuItem | null): void => {
    if (item) out.push(item)
  }

  const sel = s.editor.selection
  if (sel && i >= 0 && sel.mask[i]) {
    push(cmd('edit.cut', 'Cut'))
    push(cmd('edit.copy', 'Copy'))
    push(cmd('edit.paste', 'Paste'))
    push(cmd('edit.pasteInPlace', 'Paste in place'))
    push(cmd('edit.delete', 'Delete'))
    push(cmd('selection.fillWithBrush', 'Fill with brush'))
    push(cmd('selection.recolour', 'Recolour with brush colour'))
    push(cmd('edit.duplicate', 'Duplicate'))
    if (out.length) out.push({ type: 'separator' })
  }

  out.push({
    id: 'inspect',
    label: 'Inspect',
    shortcut: 'Ctrl+click',
    // Exactly Ctrl+click (§4.6): cursor there, inspect, reveal the Tile tab of an open right dock.
    onSelect: () => inspectCell(get, x, y, { reveal: true }),
  })
  if ((element === E.OBJECT || element === E.SCROLL) && statIndex > 0) {
    out.push({
      id: 'code',
      label: 'Edit code…',
      ...(shortcut(registry, 'code.toggle', preset) ? { shortcut: shortcut(registry, 'code.toggle', preset) } : {}),
      onSelect: () => {
        get().editor.inspect({ boardIndex: bi, x, y, statIndex })
        get().code.openCode({ boardIndex: bi, statIndex })
      },
    })
  }
  if (element === E.PASSAGE && statIndex > 0) {
    const dest = board.stats[statIndex].p3
    const exists = dest < world.boards.length
    out.push({
      id: 'passage',
      label: exists ? `Go to destination (${dest} · ${boardTitleText(world, dest) || 'untitled'})` : `Go to destination (board ${dest} is missing)`,
      disabled: !exists || dest === bi,
      onSelect: () => get().editor.switchBoard(dest, { via: 'passage' }),
    })
  }
  const edges: Array<[boolean, number]> = [
    [y === 1, EXIT_NORTH],
    [y === BOARD_HEIGHT, EXIT_SOUTH],
    [x === 1, EXIT_WEST],
    [x === BOARD_WIDTH, EXIT_EAST],
  ]
  for (const [onEdge, dir] of edges) {
    const dest = board.info.exits[dir] ?? 0
    if (!onEdge || dest === 0) continue
    const ok = dest < world.boards.length
    out.push({
      id: `exit-${dir}`,
      label: `Follow exit ${EXIT_NAMES[dir as 0 | 1 | 2 | 3]} (${dest}${ok ? ` · ${boardTitleText(world, dest) || 'untitled'}` : ', missing'})`,
      disabled: !ok || dest === bi,
      onSelect: () => get().editor.switchBoard(dest, { via: 'exit' }),
    })
  }
  out.push({ id: 'pickup', label: 'Pick up as brush', shortcut: 'Alt+click', onSelect: () => get().editor.pickTile(x, y, { source: 'pickup' }) })
  if (registry.has('edit.copy')) {
    out.push({
      id: 'copyTile',
      label: 'Copy tile',
      onSelect: () => {
        get().editor.setSelection(rectSelection({ x, y }, { x, y }))
        registry.run('edit.copy', { source: 'menu' })
      },
    })
  }
  out.push({ id: 'similar', label: 'Select similar', onSelect: () => get().editor.selectSimilar(x, y) })
  if (statIndex >= 0) {
    out.push({
      id: 'stats',
      label: 'Select in Stats',
      onSelect: () => {
        get().editor.inspect({ boardIndex: bi, x, y, statIndex })
        get().view.setLayout({ rightTab: 'stats', rightCollapsed: false })
      },
    })
  }
  if (element === E.OBJECT && statIndex > 0 && registry.has('code.findReferences')) {
    const name = statName(board, statIndex)
    if (name) {
      out.push({
        id: 'refs',
        label: `Find references to @${name}`,
        ...(shortcut(registry, 'code.findReferences', preset) ? { shortcut: shortcut(registry, 'code.findReferences', preset) } : {}),
        onSelect: () => {
          get().editor.inspect({ boardIndex: bi, x, y, statIndex })
          registry.run('code.findReferences', { source: 'menu', args: { boardIndex: bi, statIndex, name } })
        },
      })
    }
  }
  out.push({ type: 'separator' })
  if (!isPlayerCell && !readOnly) out.push({ id: 'movePlayer', label: 'Move player here', onSelect: () => movePlayerTo(get, x, y) })
  if (registry.has('playtest.cursor')) {
    out.push({
      id: 'playHere',
      label: 'Play from here',
      ...(shortcut(registry, 'playtest.cursor', preset) ? { shortcut: shortcut(registry, 'playtest.cursor', preset) } : {}),
      onSelect: () => {
        get().editor.setCursor(x, y)
        registry.run('playtest.cursor', { source: 'menu' })
      },
    })
  }
  if (!isPlayerCell && !readOnly) {
    out.push({ id: 'delete', label: 'Delete', shortcut: 'Del', danger: true, onSelect: () => eraseAt(get, x, y) })
  }
  while (out.length && (out[out.length - 1] as MenuEntry).type === 'separator') out.pop()
  return out
}

export function BoardContextMenu() {
  const registry = useCommandRegistry()
  const req = useVanillaStore(boardUiStore, (s) => s.contextMenu)
  const items = req ? buildContextMenuItems(appStore.getState, registry, req.cell) : []
  return (
    <ContextMenu
      items={items}
      position={req ? { x: req.clientX, y: req.clientY } : null}
      onClose={() => boardUiStore.getState().closeContextMenu()}
      aria-label={req ? `Cell ${req.cell.x}, ${req.cell.y}` : 'Cell menu'}
    />
  )
}
