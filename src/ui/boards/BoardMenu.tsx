/**
 * BoardContextMenu (UI-SPEC §13.1): the ⋯ / right-click / Shift+F10 menu of a
 * board row (and of a world-map node), plus the AddBoardMenu items and the
 * "Find links to this board" dialog.
 */

import { useMemo } from 'react'
import { MAX_BOARDS } from '../../core/model'
import { findBoardReferences } from '../../core/ops'
import type { BoardRef } from '../../core/ops'
import { commandRegistry } from '../../state/commands'
import { formatKeys } from '../../state/keymaps'
import { getState, useStore } from '../../state/store'
import { focusRegion } from '../input/focus'
import { Button, Dialog } from '../primitives'
import type { MenuEntry } from '../primitives'
import { CopyIcon, DownloadIcon, LocateIcon, PlusIcon, TrashIcon, UploadIcon } from '../icons'
import {
  DIR_LABELS,
  DIR_NAMES,
  addLinkedBoard,
  addNewBoard,
  duplicateBoardAt,
  pickFile,
  setStartingBoard,
} from './boardOps'
import { requestRename } from './boardsUi'
import { boardLabel, boardNumberLabel } from './names'
import styles from './BoardsTab.module.css'

function keyLabel(id: string): string | undefined {
  const preset = getState().prefs.keymap
  const label = formatKeys(commandRegistry.keysFor(id, preset), commandRegistry.platform)
  return label || undefined
}

/** Show board `index` and move keyboard focus to the board canvas. */
export function openBoard(index: number): void {
  const s = getState()
  s.editor.switchBoard(index, { via: 'list' })
  if (s.view.centerMode !== 'board') s.view.setCenterMode('board')
  const focus = () => focusRegion('board')
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(focus)
  else focus()
}

/** Show board `index` with the RightDock on its Board tab. */
export function openBoardSettings(index: number): void {
  const s = getState()
  s.editor.switchBoard(index, { via: 'list' })
  if (commandRegistry.has('board.settings')) commandRegistry.run('board.settings', { source: 'menu' })
  else s.view.setLayout({ rightTab: 'board', rightCollapsed: false })
}

/** Adds a board after `after` and asks the Boards tab for its inline rename. */
export function addBoardAndRename(after: number, kind: 'walls' | 'empty' = 'walls'): void {
  const out = addNewBoard(getState, { after, kind })
  if (out.ok) requestRename(out.value)
}

async function importReplace(index: number): Promise<void> {
  const file = await pickFile('.brd,.BRD')
  if (file) getState().view.openDialog({ kind: 'brdImport', props: { file, boardIndex: index, mode: 'replace' } })
}

export interface BoardMenuOptions {
  readonly index: number
  /** Inline rename (Boards tab only). */
  readonly onRename?: () => void
  readonly onFindLinks: () => void
}

/** Items of the board context menu (§13.1). */
export function boardMenuItems({ index, onRename, onFindLinks }: BoardMenuOptions): MenuEntry[] {
  const s = getState()
  const world = s.doc.world
  const board = world.boards[index]
  const readOnly = board?.parseError !== undefined
  const full = world.boards.length >= MAX_BOARDS
  const isStart = world.info.currentBoard === index
  const items: MenuEntry[] = [
    { id: 'open', label: 'Open', shortcut: 'Enter', onSelect: () => openBoard(index) },
  ]
  if (onRename) items.push({ id: 'rename', label: 'Rename', shortcut: 'F2', disabled: readOnly, onSelect: onRename })
  items.push(
    { id: 'settings', label: 'Board settings', shortcut: keyLabel('board.settings'), onSelect: () => openBoardSettings(index) },
    { type: 'separator' },
    { id: 'duplicate', label: 'Duplicate', icon: <CopyIcon />, shortcut: 'Ctrl+D', disabled: full, onSelect: () => duplicateBoardAt(getState, index) },
    { id: 'insert', label: 'Insert board after', icon: <PlusIcon />, shortcut: 'Insert', disabled: full, onSelect: () => addBoardAndRename(index) },
    { id: 'start', label: isStart ? 'Starting board (play begins here)' : 'Set as starting board', disabled: isStart, onSelect: () => setStartingBoard(getState, index) },
    { type: 'separator' },
    {
      id: 'export',
      label: 'Export .BRD…',
      icon: <DownloadIcon />,
      onSelect: () => getState().view.openDialog({ kind: 'transfer', props: { tab: 'export', boardIndex: index } }),
    },
    { id: 'import', label: 'Import .BRD (replace)…', icon: <UploadIcon />, onSelect: () => void importReplace(index) },
    { id: 'links', label: 'Find links to this board', icon: <LocateIcon />, onSelect: onFindLinks },
    { type: 'separator' },
    {
      id: 'delete',
      label: 'Delete…',
      icon: <TrashIcon />,
      danger: true,
      shortcut: 'Del',
      disabled: index === 0,
      onSelect: () => getState().view.openDialog({ kind: 'deleteBoard', props: { boardIndex: index } }),
    },
  )
  return items
}

/** Items of the [+ Add ▾] split button (§13.1 toolbar). */
export function addMenuItems(current: number): MenuEntry[] {
  const s = getState()
  const world = s.doc.world
  const full = world.boards.length >= MAX_BOARDS
  const board = world.boards[current]
  const linkable = current !== 0 && board !== undefined && board.parseError === undefined
  return [
    { id: 'walls', label: 'Board with walls (ZZT default)', disabled: full, onSelect: () => addBoardAndRename(current) },
    { id: 'empty', label: 'Empty board', disabled: full, onSelect: () => addBoardAndRename(current, 'empty') },
    { id: 'dup', label: 'Duplicate current', icon: <CopyIcon />, disabled: full, onSelect: () => duplicateBoardAt(getState, current) },
    {
      id: 'linked',
      label: 'Linked board',
      disabled: full || !linkable,
      submenu: DIR_LABELS.map((label, dir) => {
        const taken = (board?.info.exits[dir] ?? 0) !== 0
        return {
          id: `linked-${dir}`,
          label: taken ? `${label} (exit taken)` : `${label} of board ${current}`,
          disabled: taken,
          onSelect: () => {
            const out = addLinkedBoard(getState, current, dir)
            if (out.ok) requestRename(out.value)
          },
        }
      }),
    },
    { type: 'separator' },
    { id: 'import', label: 'Import .BRD…', icon: <UploadIcon />, onSelect: () => commandRegistry.run('board.import', { source: 'menu' }) },
  ]
}

// ---------------------------------------------------------------------------
// Find links
// ---------------------------------------------------------------------------

function refText(r: BoardRef, world: ReturnType<typeof getState>['doc']['world']): string {
  if (r.kind === 'startBoard') return 'The world starts on this board'
  const where = boardNumberLabel(world, r.board)
  if (r.kind === 'exit') return `${where} — ${DIR_NAMES[r.dir ?? 0]} exit`
  return `${where} — passage at (${r.x}, ${r.y})`
}

function locateRef(r: BoardRef, onClose: () => void): void {
  const s = getState()
  onClose()
  if (r.kind === 'startBoard') {
    s.view.openDialog({ kind: 'worldSettings', props: { section: 'general' } })
    return
  }
  if (r.kind === 'passage') {
    s.view.locate({ boardIndex: r.board, x: r.x, y: r.y, statIndex: r.stat })
    return
  }
  openBoardSettings(r.board)
}

/** "Find links to this board": every exit, passage and the starting board that lead to it. */
export function BoardLinksDialog({ index, onClose }: { readonly index: number; readonly onClose: () => void }) {
  const world = useStore((s) => s.doc.world)
  const refs = useMemo(() => findBoardReferences(world, index).filter((r) => r.board !== index), [world, index])
  return (
    <Dialog
      open
      title={`Links to board ${index} '${boardLabel(world.boards[index], index)}'`}
      width={480}
      onClose={onClose}
      footer={
        <Button size="lg" variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {refs.length === 0 ? (
        <p className={styles.dialogText}>No exits or passages lead here{index === 0 ? '. Exits can never lead to the title screen.' : '.'}</p>
      ) : (
        <ul className={styles.linkList}>
          {refs.map((r, k) => (
            <li key={k} className={styles.linkRow}>
              <span>{refText(r, world)}</span>
              <Button size="sm" variant="ghost" icon={<LocateIcon />} onClick={() => locateRef(r, onClose)}>
                {r.kind === 'startBoard' ? 'World settings' : 'Go there'}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}
