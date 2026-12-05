/**
 * Board dialogs (UI-SPEC §13.2, §15.4): DeleteBoardDialog (lists the links
 * that will be cut, passage redirect), ClearBoardDialog, TransferDialog
 * (.BRD Import / Export tabs) and BrdImportDialog (Add as new / Replace).
 * Each takes `{ dialog, onClose }` (BUILD-PLAN §6) and is rendered by WP1's
 * DialogHost for kinds deleteBoard, clearBoard, transfer and brdImport.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { DragEvent, ReactNode } from 'react'
import { PLAYER_START_X, PLAYER_START_Y } from '../../core/create'
import { boardByteSize, parseBrd, FormatError } from '../../core/format'
import { findBoardReferences } from '../../core/ops'
import type { BoardRef } from '../../core/ops'
import { getState, useStore } from '../../state/store'
import type { DialogState } from '../../state/types'
import { Button, ConfirmDialog, Dialog, Input, TabPanel, Tabs, cx } from '../primitives'
import { UploadIcon } from '../icons'
import { BoardSelect } from './BoardSelect'
import {
  DIR_NAMES,
  clearBoardAt,
  deleteBoardAt,
  downloadBytes,
  exportBrdBytes,
  importBrdBytes,
  pickFile,
  readFileBytes,
} from './boardOps'
import type { ImportMode } from './boardOps'
import { boardLabel, boardNumberLabel, brdStem, filterBrdStem, formatBytes } from './names'
import styles from './BoardDialogs.module.css'

export interface BoardDialogProps {
  readonly dialog: DialogState
  readonly onClose: () => void
}

function propBoard(dialog: DialogState): number {
  const v = dialog.props?.boardIndex
  return typeof v === 'number' && Number.isInteger(v) ? v : getState().editor.boardIndex
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

/** The references to board `index` that deleting it would cut (its own links to itself excluded). */
export function referencesToBoard(refs: readonly BoardRef[], index: number): BoardRef[] {
  return refs.filter((r) => r.board !== index)
}

function describeRef(world: ReturnType<typeof getState>['doc']['world'], r: BoardRef): string {
  if (r.kind === 'startBoard') return 'The world starts here (it will start on the title screen instead)'
  const where = boardNumberLabel(world, r.board)
  if (r.kind === 'exit') return `${where} — ${DIR_NAMES[r.dir ?? 0]} exit`
  return `${where} — passage at (${r.x}, ${r.y})`
}

/** "1 exit leads here." / "2 passages and 1 exit lead here." (the verb agrees with the total). */
export function leadsHereText(passages: number, exits: number): string {
  if (exits + passages === 0) return 'No exits or passages lead here.'
  const what = [passages ? plural(passages, 'passage') : '', exits ? plural(exits, 'exit') : ''].filter(Boolean).join(' and ')
  return `${what} ${exits + passages === 1 ? 'leads' : 'lead'} here.`
}

export function DeleteBoardDialog({ dialog, onClose }: BoardDialogProps) {
  const index = propBoard(dialog)
  const world = useStore((s) => s.doc.world)
  const board = world.boards[index]
  const [redirect, setRedirect] = useState(0)
  const cancelRef = useRef<HTMLButtonElement | null>(null)
  const refs = useMemo(() => referencesToBoard(findBoardReferences(world, index), index), [world, index])
  const exits = refs.filter((r) => r.kind === 'exit').length
  const passages = refs.filter((r) => r.kind === 'passage').length
  const readOnly = refs.filter((r) => r.board >= 0 && world.boards[r.board]?.parseError !== undefined).length
  const name = `'${boardLabel(board, index)}'`
  const canDelete = index !== 0 && board !== undefined

  const confirm = () => {
    if (!canDelete) return
    const out = deleteBoardAt(getState, index, redirect)
    if (out.ok) onClose()
  }

  const leads = leadsHereText(passages, exits)

  return (
    <Dialog
      open
      role="alertdialog"
      title={canDelete ? `Delete board ${index} ${name}?` : "The title screen can't be deleted"}
      width={480}
      initialFocus={cancelRef}
      closeOnScrim={false}
      onClose={onClose}
      footer={
        <>
          <Button ref={cancelRef} size="lg" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button size="lg" variant="danger" onClick={confirm} disabled={!canDelete} disabledReason="Board 0 is the title screen; a world always has one.">
            Delete board
          </Button>
        </>
      }
    >
      {canDelete ? (
        <div className={styles.stack}>
          <p className={styles.text}>
            {leads} {exits > 0 && "Exits become 'no exit'. "}Later boards move up one; every link is updated. You can undo this.
          </p>
          {refs.length > 0 && (
            <ul className={styles.refList} aria-label="Links that will be cut">
              {refs.map((r, k) => (
                <li key={k}>{describeRef(world, r)}</li>
              ))}
            </ul>
          )}
          {readOnly > 0 && (
            <p className={cx(styles.text, styles.warn)}>
              {plural(readOnly, 'link')} {readOnly === 1 ? 'is' : 'are'} on read-only boards and can't be updated; they will point at the wrong board.
            </p>
          )}
          {passages > 0 && (
            <div className={styles.field}>
              <span className={styles.label}>Passages that lead here go to</span>
              <BoardSelect
                label="Passages that lead here go to"
                value={redirect}
                exclude={[index]}
                note={(i) => (i === 0 ? '(title screen)' : undefined)}
                onChange={setRedirect}
              />
              <p className={styles.hint}>Destination 0 is the title screen. You can point them somewhere else later in the Tile inspector.</p>
            </div>
          )}
        </div>
      ) : (
        <p className={styles.text}>Board 0 is the title screen; every ZZT world has one.</p>
      )}
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Clear
// ---------------------------------------------------------------------------

export function ClearBoardDialog({ dialog, onClose }: BoardDialogProps) {
  const index = propBoard(dialog)
  const board = useStore((s) => s.doc.world.boards[index])
  const [reset, setReset] = useState(false)
  const checkId = useId()
  if (!board) return null
  const stats = board.stats.length - 1
  const readOnly = board.parseError !== undefined
  return (
    <ConfirmDialog
      open
      tone="danger"
      title={`Clear board ${index} '${boardLabel(board, index)}'?`}
      message={
        readOnly
          ? 'This board could not be read and is read-only.'
          : `Removes every tile${stats > 0 ? ` and ${plural(stats, 'stat')}` : ''}. The player returns to (${PLAYER_START_X},${PLAYER_START_Y}). ${reset ? 'Title and settings are reset too.' : 'Title and settings are kept.'}`
      }
      confirmLabel="Clear board"
      confirmDisabled={readOnly}
      confirmDisabledReason="Read-only board"
      onCancel={onClose}
      onConfirm={() => {
        if (clearBoardAt(getState, index, reset).ok) onClose()
      }}
    >
      <label className={styles.check} htmlFor={checkId}>
        <input id={checkId} type="checkbox" checked={reset} onChange={(e) => setReset(e.target.checked)} />
        <span>
          Also reset board settings (ZZT behaviour)
          <span className={styles.hint}>Title, exits, darkness, shots and time limit go back to a new board's defaults.</span>
        </span>
      </label>
    </ConfirmDialog>
  )
}

// ---------------------------------------------------------------------------
// .BRD import
// ---------------------------------------------------------------------------

interface PickedBrd {
  readonly name: string
  readonly bytes: Uint8Array
  readonly title?: string
  readonly stats?: number
  readonly size?: number
  readonly error?: string
}

/** Reads and previews a .BRD (core parseBrd) without changing the world. */
export function previewBrd(name: string, bytes: Uint8Array): PickedBrd {
  try {
    const { board } = parseBrd(bytes)
    return { name, bytes, title: boardLabel(board, 1), stats: board.stats.length - 1, size: board.parseError === undefined ? boardByteSize(board) : bytes.length - 2 }
  } catch (e) {
    return { name, bytes, error: e instanceof FormatError ? e.message : "This file isn't a ZZT board." }
  }
}

function useBrdFile(initial: { file?: unknown; bytes?: unknown; name?: unknown }): [PickedBrd | null, (f: File) => void] {
  const [picked, setPicked] = useState<PickedBrd | null>(() =>
    initial.bytes instanceof Uint8Array ? previewBrd(typeof initial.name === 'string' ? initial.name : 'board.brd', initial.bytes) : null,
  )
  const load = useCallback((f: File) => {
    readFileBytes(f).then(
      (bytes) => setPicked(previewBrd(f.name, bytes)),
      () => setPicked({ name: f.name, bytes: new Uint8Array(), error: "This file couldn't be read." }),
    )
  }, [])
  useEffect(() => {
    if (typeof Blob !== 'undefined' && initial.file instanceof Blob) load(initial.file as File)
    // Load the file handed in by the opener once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return [picked, load]
}

function ImportForm({
  picked,
  onPick,
  mode,
  setMode,
  target,
  error,
}: {
  picked: PickedBrd | null
  onPick: (f: File) => void
  mode: ImportMode
  setMode: (m: ImportMode) => void
  target: number
  error: string | null
}) {
  const world = useStore((s) => s.doc.world)
  const [over, setOver] = useState(false)
  const full = world.boards.length >= 101
  const targetBoard = world.boards[target]
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setOver(false)
    const f = e.dataTransfer.files?.[0]
    if (f) onPick(f)
  }
  const choose = async () => {
    const f = await pickFile('.brd,.BRD')
    if (f) onPick(f)
  }
  return (
    <div className={styles.stack}>
      <div
        className={cx(styles.drop, over && styles.dropOver)}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        {picked ? (
          <div className={styles.picked}>
            <span className={styles.mono}>{picked.name}</span>
            {picked.error ? (
              <span className={cx(styles.hint, styles.error)} role="alert">
                {picked.error}
              </span>
            ) : (
              <span className={styles.hint}>
                '{picked.title}' · {plural(picked.stats ?? 0, 'stat')} · {formatBytes(picked.size ?? 0)}
              </span>
            )}
          </div>
        ) : (
          <span className={styles.hint}>Drop a .BRD file here, or choose one.</span>
        )}
        <Button variant="secondary" icon={<UploadIcon />} onClick={() => void choose()}>
          {picked ? 'Choose another…' : 'Choose a .BRD file…'}
        </Button>
      </div>
      <fieldset className={styles.field}>
        <legend className={styles.label}>Import as</legend>
        <Radio name="brd-mode" checked={mode === 'add'} disabled={full} onSelect={() => setMode('add')} label="Add as new board" description={full ? 'This world already has 101 boards, the most ZZT allows.' : `It becomes board ${world.boards.length}.`} />
        <Radio
          name="brd-mode"
          checked={mode === 'replace'}
          disabled={targetBoard === undefined}
          onSelect={() => setMode('replace')}
          label={`Replace board ${target} '${boardLabel(targetBoard, target)}'`}
          description="Its tiles, stats and settings are replaced; links to it stay."
        />
      </fieldset>
      <p className={styles.hint}>As in ZZT, the imported board's exits are cleared; passages keep their destinations. The world is checked right after.</p>
      {error && (
        <p className={cx(styles.text, styles.error)} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

function Radio({ name, checked, onSelect, label, description, disabled }: { name: string; checked: boolean; onSelect: () => void; label: ReactNode; description: ReactNode; disabled?: boolean }) {
  const id = useId()
  return (
    <div className={cx(styles.radioRow, disabled && styles.disabled)}>
      <input id={id} type="radio" name={name} checked={checked} disabled={disabled} onChange={onSelect} className={styles.radio} aria-describedby={`${id}-d`} />
      <label htmlFor={id} className={styles.radioLabel}>
        {label}
        <span id={`${id}-d`} className={styles.hint}>
          {description}
        </span>
      </label>
    </div>
  )
}

function runImport(picked: PickedBrd | null, mode: ImportMode, target: number): string | null {
  if (!picked || picked.error) return picked?.error ?? 'Choose a .BRD file first.'
  const out = importBrdBytes(getState, picked.bytes, mode, target)
  return out.ok ? null : out.error
}

/** "Add as new board" (default) / "Replace current board" for a .BRD picked or dropped elsewhere (§13.2, §15.3). */
export function BrdImportDialog({ dialog, onClose }: BoardDialogProps) {
  const target = propBoard(dialog)
  const [picked, load] = useBrdFile(dialog.props ?? {})
  const full = useStore((s) => s.doc.world.boards.length >= 101)
  const initialMode = dialog.props?.mode === 'replace' || full ? 'replace' : 'add'
  const [mode, setMode] = useState<ImportMode>(initialMode)
  const [error, setError] = useState<string | null>(null)
  return (
    <Dialog
      open
      title="Import board (.BRD)"
      width={480}
      onClose={onClose}
      footer={
        <>
          <Button size="lg" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="lg"
            variant="primary"
            disabled={!picked || picked.error !== undefined}
            disabledReason="Choose a readable .BRD file first"
            onClick={() => {
              const err = runImport(picked, mode, target)
              if (err) setError(err)
              else onClose()
            }}
          >
            {mode === 'add' ? 'Add as new board' : 'Replace board'}
          </Button>
        </>
      }
    >
      <ImportForm picked={picked} onPick={load} mode={mode} setMode={setMode} target={target} error={error} />
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Transfer (Import / Export tabs)
// ---------------------------------------------------------------------------

type TransferTab = 'import' | 'export'

export function TransferDialog({ dialog, onClose }: BoardDialogProps) {
  const initialBoard = propBoard(dialog)
  const [tab, setTab] = useState<TransferTab>(dialog.props?.tab === 'export' ? 'export' : 'import')
  const tabsId = useId()
  // Import
  const [picked, load] = useBrdFile(dialog.props ?? {})
  const full = useStore((s) => s.doc.world.boards.length >= 101)
  const [mode, setMode] = useState<ImportMode>(full ? 'replace' : 'add')
  const [importError, setImportError] = useState<string | null>(null)
  // Export
  const world = useStore((s) => s.doc.world)
  const saveMode = useStore((s) => s.files.saveMode)
  const [exportBoard, setExportBoard] = useState(initialBoard)
  const [stem, setStem] = useState(() => brdStem(boardLabel(getState().doc.world.boards[initialBoard], initialBoard), initialBoard))
  const [stemTouched, setStemTouched] = useState(false)
  const [stemFlash, setStemFlash] = useState(false)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (flashTimer.current) clearTimeout(flashTimer.current)
  }, [])

  const chooseExportBoard = (i: number) => {
    setExportBoard(i)
    if (!stemTouched) setStem(brdStem(boardLabel(world.boards[i], i), i))
  }

  const doExport = () => {
    const name = `${stem || brdStem('', exportBoard)}.BRD`
    const bytes = exportBrdBytes(world, exportBoard, saveMode)
    downloadBytes(bytes, name)
    getState().view.toast({ kind: 'success', message: `Exported board ${exportBoard} as ${name} · ${formatBytes(bytes.length)}` })
    onClose()
  }

  const primary =
    tab === 'import' ? (
      <Button
        size="lg"
        variant="primary"
        disabled={!picked || picked.error !== undefined}
        disabledReason="Choose a readable .BRD file first"
        onClick={() => {
          const err = runImport(picked, mode, initialBoard)
          if (err) setImportError(err)
          else onClose()
        }}
      >
        {mode === 'add' ? 'Add as new board' : 'Replace board'}
      </Button>
    ) : (
      <Button size="lg" variant="primary" onClick={doExport} disabled={stem === ''} disabledReason="Give the file a name">
        Download {stem || 'BOARD'}.BRD
      </Button>
    )

  return (
    <Dialog
      open
      title="Transfer board (.BRD)"
      description="A .BRD file holds one board, for moving boards between worlds."
      width={520}
      onClose={onClose}
      footer={
        <>
          <Button size="lg" variant="secondary" onClick={onClose}>
            Close
          </Button>
          {primary}
        </>
      }
    >
      <Tabs
        id={tabsId}
        value={tab}
        onChange={setTab}
        aria-label="Transfer"
        items={[
          { id: 'import', label: 'Import' },
          { id: 'export', label: 'Export' },
        ]}
      />
      <TabPanel tabsId={tabsId} value="import" selected={tab === 'import'} className={styles.tabPanel}>
        <ImportForm picked={picked} onPick={load} mode={mode} setMode={setMode} target={initialBoard} error={importError} />
      </TabPanel>
      <TabPanel tabsId={tabsId} value="export" selected={tab === 'export'} className={styles.tabPanel}>
        <div className={styles.stack}>
          <div className={styles.field}>
            <span className={styles.label}>Board</span>
            <BoardSelect label="Board to export" value={exportBoard} onChange={chooseExportBoard} />
          </div>
          <Input
            size="lg"
            mono
            label="File name"
            value={stem}
            maxLength={8}
            autoComplete="off"
            spellCheck={false}
            trailing={<span className={styles.mono}>.BRD</span>}
            onChange={(e) => {
              const r = filterBrdStem(e.target.value)
              if (r.rejected) {
                setStemFlash(true)
                if (flashTimer.current) clearTimeout(flashTimer.current)
                flashTimer.current = setTimeout(() => setStemFlash(false), 1200)
              }
              setStemTouched(true)
              setStem(r.value)
            }}
            error={stemFlash ? 'Letters, digits and – only (8 at most)' : undefined}
            hint="DOS file names: up to 8 letters, digits or –."
          />
          <p className={styles.hint}>
            {saveMode === 'preserve'
              ? "The board is written as it was read where you haven't changed it, exits included."
              : 'The board is written the canonical way, exits included. ZZT clears them when the board is imported.'}
          </p>
        </div>
      </TabPanel>
    </Dialog>
  )
}
