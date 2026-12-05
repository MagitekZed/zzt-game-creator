/**
 * BoardContextMenu (UI-SPEC §13.1): the ⋯ / right-click / Shift+F10 menu of a
 * board row (and of a world-map node), plus the AddBoardMenu items, the
 * "Find links to this board" dialog and board 0's "Use another board as
 * title screen…" dialog.
 */

import { useMemo, useState } from 'react'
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
  moveBoardToTitle,
  pickFile,
  setStartingBoard,
  useAsTitleScreen,
} from './boardOps'
import { requestRename } from './boardsUi'
import { boardLabel, boardNumberLabel } from './names'
import { BoardSelect } from './BoardSelect'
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
  /** Board 0 only: open the "Use another board as title screen…" dialog. */
  readonly onUseAsTitle?: () => void
}

/** Items of the board context menu (§13.1). */
export function boardMenuItems({ index, onRename, onFindLinks, onUseAsTitle }: BoardMenuOptions): MenuEntry[] {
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
  )
  if (index === 0 && onUseAsTitle) {
    items.push({ id: 'useAsTitle', label: 'Use another board as title screen…', disabled: world.boards.length < 2, onSelect: onUseAsTitle })
  }
  items.push(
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

// ---------------------------------------------------------------------------
// Use another board as title screen (board 0's menu, §13.1)
// ---------------------------------------------------------------------------

/**
 * Picks a board, explains what happens to the links (exits can't lead to
 * board 0, so exits to the chosen board become 'no exit'), then moves it to
 * board 0 (one undoable change, boardOps.useAsTitleScreen).
 */
export function TitleScreenDialog({ onClose }: { readonly onClose: () => void }) {
  const world = useStore((s) => s.doc.world)
  const [choice, setChoice] = useState(() => (world.boards.length > 1 ? 1 : 0))
  const [error, setError] = useState<string | null>(null)
  const valid = choice >= 1 && choice < world.boards.length
  const plan = useMemo(() => (valid ? moveBoardToTitle(world, choice).plan : null), [world, choice, valid])
  const exits = plan?.exitsCleared ?? []
  const confirm = () => {
    if (!valid) return
    const out = useAsTitleScreen(getState, choice)
    if (out.ok) onClose()
    else setError(out.error)
  }
  return (
    <Dialog
      open
      title="Use another board as title screen"
      width={480}
      onClose={onClose}
      footer={
        <>
          <Button size="lg" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button size="lg" variant="primary" onClick={confirm} disabled={!valid || (plan?.readOnly.length ?? 0) > 0} disabledReason={valid ? 'A read-only board holds links that would need renumbering' : 'Choose a board'}>
            Make it the title screen
          </Button>
        </>
      }
    >
      <div className={styles.dialogStack}>
        <p>ZZT shows board 0 as the title screen. The board you choose becomes board 0 and the current title screen becomes board 1; passages, exits and the starting board follow their boards.</p>
        <div>
          <BoardSelect
            label="New title screen"
            value={choice}
            exclude={[0]}
            onChange={(i) => {
              setChoice(i)
              setError(null)
            }}
          />
        </div>
        <p>
          Exits can never lead to board 0 (exit 0 means "no exit").{' '}
          {exits.length === 0
            ? 'No exit leads to this board, so none is lost.'
            : `${exits.length} ${exits.length === 1 ? 'exit leads' : 'exits lead'} to it and will become 'no exit': ${exits
                .map((r) => `${boardNumberLabel(world, toOldIndex(r.board, choice))} ${DIR_NAMES[r.dir ?? 0]}`)
                .join(', ')}.`}
        </p>
        {plan?.startsOnTitle && <p>The world starts on this board, so play would start on the title screen. Choose another starting board in World settings.</p>}
        {(plan?.readOnly.length ?? 0) > 0 && <p>A read-only board holds links that would need renumbering, so this can't be done.</p>}
        {error && <p role="alert">{error}</p>}
        <p>You can undo this.</p>
      </div>
    </Dialog>
  )
}

/** Index before the move of a board that is `newIndex` once `chosen` became board 0. */
function toOldIndex(newIndex: number, chosen: number): number {
  if (newIndex === 0) return chosen
  return newIndex <= chosen ? newIndex - 1 : newIndex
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
