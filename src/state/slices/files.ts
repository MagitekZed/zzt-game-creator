/**
 * Files and persistence slice (UI-SPEC §15, §24.2). Owned by WP8.
 *
 * New / open / save / save as / export clean copy / .BRD import-export /
 * version history / crash recovery / recent worlds / multi-tab lock. Every
 * document change goes through `doc.apply` or `doc.loadWorld`; every engine
 * rule comes from src/core (parseWorld, serializeWorld, canSave,
 * autoFixAll, importBoard, setWorldName…). Storage, autosave, the tab lock
 * and the heartbeat live in src/state/persistence (`getPersistence()`); when
 * persistence has not been started (store-only tests) the actions still
 * work, without storage.
 */

import type { World } from '../../core/model'
import { FormatError, ISSUE, parseBrd, serializeBrd } from '../../core/format'
import type { FormatIssue, SaveMode } from '../../core/format'
import { bstrToUnicode } from '../../core/cp437'
import { E } from '../../core/elements'
import { applyFix, validateWorld } from '../../core/validate'
import type { Diagnostic } from '../../core/validate'
import { importBoard, setWorldName } from '../../core/ops'
import type { SliceCreator, StoreGet } from '../store'
import type { EditorMeta, WorldOrigin } from '../types'
import type { SnapshotSummary, WorldSummary } from '../persistence/types'
import { buildNewWorld as buildTemplateWorld } from '../persistence/templates'
import type { StartingPoint } from '../persistence/templates'
import { SAMPLE_FILES, defaultFetchSample, getPersistence, newWorldKey } from '../persistence/runtime'
import type { SampleId } from '../persistence/runtime'
import { summarize, worldDisplayName } from '../persistence/repository'
import { analyzeOpen, hasLegacyHeader, isProtectedWorld, seriousIssues } from '../persistence/openWorld'
import type { TruncatedBoard } from '../persistence/openWorld'
import { checkWorldName, isValidStem, sanitizeStem, stemOf, upcase, worldFileName } from '../persistence/naming'
import { formatSize, prepareSave } from '../persistence/saveFlow'
import {
  downloadBytes,
  ensurePermission,
  isAbortError,
  pickFileToOpen,
  pickSaveLocation,
  queryPermission,
  readFileBytes,
  supportsFileSystemAccess,
  writeToHandle,
} from '../persistence/fileAccess'
import type { FsFileHandle } from '../persistence/fileAccess'
import { flushPendingInput } from '../pendingInput'
import { isEditLocked, refuseIfEditLocked } from './docLock'

export type HandleState = 'none' | 'granted' | 'prompt'
export type AutosaveState = 'idle' | 'pending' | 'writing' | 'error'

/** A stored world as the Home screen lists it. */
export type RecentEntry = WorldSummary
/** One version-history snapshot. */
export type SnapshotEntry = SnapshotSummary

export interface NewWorldOptions {
  /** World name = file stem (1–8 of A–Z 0–9 -). */
  readonly name: string
  /** §15.2 starting point (default 'titleAndBoard'). */
  readonly start?: StartingPoint
  readonly writeNameOnTitle?: boolean
}

export interface SaveAsOptions {
  readonly name?: string
  readonly mode?: SaveMode
  readonly destination?: 'picker' | 'download'
  /** Expert "Export anyway" from the export gate. */
  readonly force?: boolean
}

export interface SaveOptions {
  /** Expert "Export anyway" from the export gate. */
  readonly force?: boolean
}

export type SaveStatus = 'saved' | 'cancelled' | 'blocked' | 'failed' | 'dialog' | 'invalidName'

export interface SaveOutcome {
  readonly status: SaveStatus
  /** The file written, or the invalid file name the user chose. */
  readonly fileName?: string
  readonly message?: string
}

/** A file, a File System Access handle, or raw bytes with a file name. */
export type OpenSource = File | FsFileHandle | { readonly name: string; readonly data: Uint8Array }

export type NoticeKind = 'problems' | 'legacy' | 'protected' | 'readonly' | 'storageFull' | 'storageMemory' | 'allowAccess'
export type NoticeAction = 'review' | 'takeLock' | 'save' | 'allowAccess'

/** A banner in the editor (§15.3, §15.5); the text is composed by the FileNotices component. */
export interface FileNotice {
  readonly id: string
  readonly kind: NoticeKind
  readonly tone: 'info' | 'warning' | 'block'
  /** Extra text (e.g. the first problem). */
  readonly message: string
  readonly action?: NoticeAction
  readonly count?: number
}

export interface RecoveryInfo {
  readonly key: string
  readonly name: string
  readonly editedAt: number
  /** A version written to a file exists ("Open last saved file"). */
  readonly hasLastSaved: boolean
}

/** Modal messages rendered by OpenController (WP8-local, not in view.dialogs). */
export type FilesPrompt =
  | { readonly kind: 'error'; readonly title: string; readonly message: string; readonly detail?: string; readonly retry?: 'open' }
  | {
      readonly kind: 'truncated'
      readonly fileName: string
      readonly boards: readonly TruncatedBoard[]
      readonly world: World
      readonly issues: readonly FormatIssue[]
      readonly handle: FsFileHandle | null
      readonly lastModified: number | null
    }
  | { readonly kind: 'close'; readonly name: string }
  | { readonly kind: 'delete'; readonly id: string; readonly name: string }

export interface FilesState {
  readonly handle: FsFileHandle | null
  readonly handleState: HandleState
  readonly saveMode: SaveMode
  /** doc.rev at the last file write; null = never written; -1 = written in an earlier session, changed since. */
  readonly savedRev: number | null
  /**
   * The World the file holds (written by the last save, or loaded unchanged
   * from it); null when unknown. Whenever the document is this very object
   * again (undo / redo back to it), the persistence runtime moves `savedRev`
   * to the current doc.rev, so "saved" follows the undo position.
   */
  readonly savedWorld: World | null
  readonly savedAt: number | null
  readonly autosave: { readonly state: AutosaveState; readonly at: number | null }
  readonly recent: readonly RecentEntry[]
  /** Version history of the open world, newest first. */
  readonly snapshots: readonly SnapshotEntry[]
  readonly lock: 'owner' | 'readonly'
  // --- WP8 additions ---
  /** Storage key of the open world (null: not stored yet, or on Home). */
  readonly currentKey: string | null
  /** Recent worlds and recovery state are loaded. */
  readonly ready: boolean
  readonly storage: 'indexeddb' | 'memory' | 'none'
  /** World open in the previous session (Continue card). */
  readonly lastKey: string | null
  readonly recovery: RecoveryInfo | null
  readonly notices: readonly FileNotice[]
  readonly prompt: FilesPrompt | null
  /** A long file operation (2 px progress bar after 300 ms). */
  readonly busy: { readonly kind: 'open' | 'save'; readonly since: number } | null
  /** File System Access available (Chromium): Save writes in place; otherwise Save downloads. */
  readonly fsAccess: boolean
  /** A download happened this session (the rename hint is shown once). */
  readonly downloadedOnce: boolean
  /**
   * The stored world this tab left for Home while its latest changes could
   * not be stored (autosave failed, e.g. browser storage full): they exist
   * only in this tab's memory. Continue / Open resumes that document instead
   * of reloading the older stored copy (ba-1). Null otherwise; cleared when
   * another document is loaded.
   */
  readonly unstoredKey: string | null
}

export interface FilesActions {
  newWorld(opts: NewWorldOptions): void
  open(source: OpenSource): Promise<void>
  /** File › Open…: the picker (FS Access or <input type=file>), then open. */
  openPicker(): Promise<void>
  /**
   * Home "Open the demo world" (default) and the example game card: opens a
   * bundled world (SAMPLE_FILES). Resolves true when it is the open world.
   */
  openSample(id?: SampleId): Promise<boolean>
  openRecent(id: string): Promise<void>
  /** SavDialog: open a .SAV's world as a new world named `name` (IsSave cleared). */
  openSavAsWorld(world: World, name: string, opts?: { readonly tidyUps?: boolean }): void
  /** Truncated-board prompt: open the readable boards. */
  confirmTruncatedOpen(): void
  save(opts?: SaveOptions): Promise<SaveOutcome>
  saveAs(opts?: SaveAsOptions): Promise<SaveOutcome>
  exportClean(opts?: SaveAsOptions): Promise<SaveOutcome>
  setSaveMode(mode: SaveMode): void
  importBrd(file: File, mode: 'add' | 'replace'): Promise<void>
  /** File › Import board: pick a .BRD, then the Import dialog (WP7 'brdImport'). */
  pickBrd(): Promise<void>
  exportBrd(boardIndex: number, opts?: { readonly stem?: string }): Promise<void>
  restoreSnapshot(id: string, mode: 'here' | 'new'): Promise<void>
  refreshSnapshots(): Promise<void>
  downloadSnapshot(id: string): Promise<void>
  /** Adds a version-history snapshot of the current document (other packages may call it before destructive operations). */
  snapshotNow(reason: string): Promise<void>
  recover(): Promise<void>
  discardRecovery(): Promise<void>
  openLastSaved(): Promise<void>
  takeLock(): Promise<void>
  /** Banner "Allow access to CASTLE.ZZT to save in place" (inside the click). */
  allowAccess(): Promise<void>
  refreshRecent(): Promise<void>
  downloadRecent(id: string): Promise<void>
  /** Drops a world that is saved to a file from the list (the file is untouched). */
  removeRecent(id: string): Promise<void>
  /** Asks, then deletes the copy stored in this browser. */
  requestDelete(id: string): void
  deleteRecent(id: string): Promise<void>
  /** File › Close world: asks first. */
  requestClose(): void
  /** Close the world: autosave, back to Home. */
  closeWorld(): Promise<void>
  /** Store the open (unstored) document as a new world (lazy adopt on first edit). */
  adoptCurrentWorld(): void
  dismissNotice(id: string): void
  closePrompt(): void
}

export type FilesSlice = FilesState & FilesActions

/** A new world per §15.2 (kept for callers of the WP0a stub). */
export function buildNewWorld(opts: NewWorldOptions): World {
  return buildTemplateWorld(opts)
}

function fileNameOf(source: OpenSource): string {
  return source.name
}

async function readSource(source: OpenSource): Promise<{ name: string; bytes: Uint8Array; handle: FsFileHandle | null; lastModified: number | null }> {
  if ('getFile' in source && typeof source.getFile === 'function') {
    const file = await source.getFile()
    return { name: file.name, bytes: await readFileBytes(file), handle: source, lastModified: file.lastModified || null }
  }
  if (typeof Blob !== 'undefined' && source instanceof Blob) {
    const f = source as File
    return { name: f.name, bytes: await readFileBytes(f), handle: null, lastModified: f.lastModified || null }
  }
  const raw = source as { name: string; data: Uint8Array }
  return { name: raw.name, bytes: raw.data, handle: null, lastModified: null }
}

function fmtTime(t: number): string {
  const d = new Date(t)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
}

/** The sticky "rename DEMO (1).ZZT" hint after a download (one toast, updated in place). */
export const RENAME_HINT_TOAST_ID = 'files-rename-hint'

/** S-POS-2 (message timer stat) and S-CODE-4 (program positions) tidy-ups offered when opening a .SAV as a world. */
export const SAV_TIDY_RULES: readonly string[] = ['S-POS-2', 'S-CODE-4']

/** Applies the .SAV tidy-ups (core applyFix) and clears IsSave. */
export function savToWorld(world: World, name: string, tidyUps: boolean): World {
  let w: World = { ...world, info: { ...world.info, isSave: 0 } }
  const renamed = setWorldName(w, name)
  if (renamed.ok) w = renamed.world
  if (tidyUps) {
    for (let pass = 0; pass < 3; pass++) {
      const todo = validateWorld(w).filter((d) => SAV_TIDY_RULES.includes(d.rule) && d.fixId !== undefined)
      if (todo.length === 0) break
      const before = w
      for (const d of todo) w = applyFix(w, d)
      if (w === before) break
    }
  }
  return w
}

/** Diagnostics a .SAV copy would tidy (SavDialog shows the count). */
export function savTidyCount(world: World): number {
  return validateWorld(world).filter((d) => SAV_TIDY_RULES.includes(d.rule) && d.fixId !== undefined).length
}

export const createFilesSlice: SliceCreator<FilesSlice> = (set, get) => {
  const setFiles = (p: Partial<FilesState> | ((f: FilesState) => Partial<FilesState>)): void =>
    set((s) => ({ files: { ...s.files, ...(typeof p === 'function' ? p(s.files) : p) } }))

  const helpers = makeHelpers(get, setFiles)

  return {
    handle: null,
    handleState: 'none',
    saveMode: 'clean',
    savedRev: null,
    savedWorld: null,
    savedAt: null,
    autosave: { state: 'idle', at: null },
    recent: [],
    snapshots: [],
    lock: 'owner',
    currentKey: null,
    ready: false,
    storage: 'none',
    lastKey: null,
    recovery: null,
    notices: [],
    prompt: null,
    busy: null,
    fsAccess: false,
    downloadedOnce: false,
    unstoredKey: null,

    newWorld(opts) {
      const s = get()
      const prevName = s.view.screen === 'editor' && s.files.currentKey ? worldDisplayName(s.doc.world) : null
      const world = buildTemplateWorld(opts)
      helpers.adopt(world, undefined, { fileName: null, mode: 'clean' }, {
        key: newWorldKey(),
        saveMode: 'clean',
        saved: false,
        savedAt: null,
        handle: null,
        fileName: null,
        store: true,
      })
      // §15.2: board 1 at Fit with Pencil + Solid wall in Yellow.
      const ed = get().editor
      ed.setTool('pencil')
      ed.setChoice({ fg: 14, bg: 0, blink: false })
      ed.setElement(E.SOLID, 'default')
      get().view.fitZoom()
      if (prevName) get().view.toast({ kind: 'info', message: `${prevName || 'Your previous world'} is in Recent worlds.` })
    },

    async open(source) {
      setFiles({ busy: { kind: 'open', since: Date.now() } })
      try {
        let read
        try {
          read = await readSource(source)
        } catch {
          setFiles({ prompt: { kind: 'error', title: "Couldn't read the file", message: `${fileNameOf(source)} could not be read. It may have been moved or deleted.`, retry: 'open' } })
          return
        }
        const { name, bytes, handle, lastModified } = read
        let a
        try {
          a = analyzeOpen(name, bytes)
        } catch (e) {
          setFiles({ prompt: { kind: 'error', title: "Couldn't open the file", message: e instanceof Error ? e.message : String(e), retry: 'open' } })
          return
        }
        if (a.kind === 'error') {
          setFiles({ prompt: { kind: 'error', title: a.title, message: a.message, ...(a.detail ? { detail: a.detail } : {}), retry: 'open' } })
          return
        }
        if (a.kind === 'brd') {
          helpers.offerBrd(new File([bytes.slice()], name))
          return
        }
        if (a.kind === 'sav') {
          get().view.openDialog({ kind: 'sav', props: { world: a.world, issues: a.issues, fileName: name } })
          return
        }
        if (a.truncated.length > 0) {
          setFiles({ prompt: { kind: 'truncated', fileName: name, boards: a.truncated, world: a.world, issues: a.issues, handle, lastModified } })
          return
        }
        helpers.finishOpen(a.world, a.issues, name, handle, lastModified)
      } finally {
        setFiles({ busy: null })
      }
    },

    async openPicker() {
      let picked
      try {
        picked = await pickFileToOpen('any')
      } catch {
        picked = null
      }
      if (!picked) return
      await get().files.open(picked.handle ?? picked.file)
    },

    async openSample(id = 'demo') {
      const rt = getPersistence()
      const what = id === 'example' ? 'the example game' : 'the demo world'
      setFiles({ busy: { kind: 'open', since: Date.now() } })
      try {
        const bytes = rt ? await rt.fetchSample(id) : await defaultFetchSample(id)
        await get().files.open({ name: SAMPLE_FILES[id], data: bytes })
      } catch (e) {
        setFiles({ prompt: { kind: 'error', title: `Couldn't load ${what}`, message: e instanceof Error ? e.message : `${what[0].toUpperCase()}${what.slice(1)} could not be downloaded. Check your connection and try again.` } })
        return false
      } finally {
        setFiles({ busy: null })
      }
      // open() reports its own problems (a prompt) and leaves the editor closed when it refuses.
      return get().view.screen === 'editor' && get().files.prompt === null
    },

    async openRecent(id) {
      const rt = getPersistence()
      if (rt && get().files.unstoredKey === id && get().files.currentKey === null) {
        // ba-1: this tab still holds the world with changes autosave couldn't store (storage full). The stored copy
        // is older: going back to the editor re-attaches the document in memory (and retries storing it).
        get().view.setScreen('editor')
        if (get().files.recovery?.key === id) setFiles({ recovery: null })
        const name = worldDisplayName(get().doc.world) || 'The world'
        if (get().files.notices.some((n) => n.kind === 'storageFull')) {
          get().view.toast({ kind: 'warning', message: `${name} is back with every change, but browser storage is still full. Save a .ZZT to keep them.` })
        }
        await get().files.refreshSnapshots()
        return
      }
      const repo = rt ? await rt.repo() : null
      if (!repo) return
      const [doc, summary] = await Promise.all([repo.loadDoc(id), repo.getSummary(id)])
      if (!doc || !summary) {
        get().view.toast({ kind: 'error', message: 'That world is no longer stored in this browser.' })
        await get().files.refreshRecent()
        return
      }
      const handle = (await repo.getHandle(id)) as FsFileHandle | null
      helpers.adopt(doc.world, doc.meta, doc.meta.origin, {
        key: id,
        saveMode: summary.saveMode,
        saved: !summary.unsaved,
        savedAt: summary.savedAt,
        handle,
        fileName: summary.fileName,
        store: false,
      })
      if (get().files.recovery?.key === id) setFiles({ recovery: null })
      if (handle) {
        const perm = await queryPermission(handle)
        if (get().files.currentKey !== id) return
        setFiles((f) => ({
          handleState: perm === 'granted' ? 'granted' : 'prompt',
          notices:
            perm === 'granted'
              ? f.notices
              : [...f.notices.filter((n) => n.kind !== 'allowAccess'), { id: 'allowAccess', kind: 'allowAccess', tone: 'info', message: handle.name, action: 'allowAccess' }],
        }))
      }
      await get().files.refreshSnapshots()
    },

    openSavAsWorld(world, name, opts = {}) {
      const w = savToWorld(world, name, opts.tidyUps !== false)
      helpers.adopt(w, undefined, { fileName: null, mode: 'preserve' }, {
        key: newWorldKey(),
        saveMode: 'preserve',
        saved: false,
        savedAt: null,
        handle: null,
        fileName: null,
        store: true,
      })
      get().view.toast({ kind: 'success', message: `Opened a copy of the saved game as ${upcase(name)}. Save writes ${worldFileName(name)}.` })
    },

    confirmTruncatedOpen() {
      const p = get().files.prompt
      if (p?.kind !== 'truncated') return
      setFiles({ prompt: null })
      helpers.finishOpen(p.world, p.issues, p.fileName, p.handle, p.lastModified)
    },

    async save(opts = {}) {
      const s = get()
      if (s.view.screen !== 'editor') return { status: 'cancelled' }
      if (helpers.refuseReadOnly()) return { status: 'blocked', message: 'readonly' }
      // The code editor's last ≤300 ms of typing belongs in the file (st-9).
      flushPendingInput()
      s.editor.settleFloat()
      const name = worldDisplayName(get().doc.world)
      if (!checkWorldName(name).ok) {
        get().view.openDialog({ kind: 'saveAs', props: { purpose: 'saveAs', reason: 'Give the world a name first: ZZT loads worlds by file name.' } })
        return { status: 'dialog' }
      }
      const handle = get().files.handle
      if (handle && stemOf(handle.name) === upcase(name)) {
        return helpers.writeWorld({ action: 'save', name, mode: get().files.saveMode, destination: 'handle', handle, force: opts.force === true })
      }
      if (!supportsFileSystemAccess()) {
        return helpers.writeWorld({ action: 'save', name, mode: get().files.saveMode, destination: 'download', handle: null, force: opts.force === true })
      }
      get().view.openDialog({ kind: 'saveAs', props: { purpose: 'saveAs' } })
      return { status: 'dialog' }
    },

    async saveAs(opts) {
      const s = get()
      if (s.view.screen !== 'editor') return { status: 'cancelled' }
      if (helpers.refuseReadOnly()) return { status: 'blocked', message: 'readonly' }
      if (!opts || (opts.name === undefined && opts.destination === undefined && opts.mode === undefined)) {
        s.view.openDialog({ kind: 'saveAs', props: { purpose: 'saveAs' } })
        return { status: 'dialog' }
      }
      // The code editor's last ≤300 ms of typing belongs in the file (st-9).
      flushPendingInput()
      s.editor.settleFloat()
      const name = upcase(opts.name ?? worldDisplayName(get().doc.world))
      const check = checkWorldName(name)
      if (!check.ok) return { status: 'failed', message: check.error }
      const destination = opts.destination ?? (supportsFileSystemAccess() ? 'picker' : 'download')
      return helpers.writeWorld({ action: 'saveAs', name, mode: opts.mode ?? get().files.saveMode, destination, handle: null, force: opts.force === true })
    },

    async exportClean(opts) {
      const s = get()
      if (s.view.screen !== 'editor') return { status: 'cancelled' }
      if (helpers.refuseReadOnly()) return { status: 'blocked', message: 'readonly' }
      if (!opts) {
        s.view.openDialog({ kind: 'saveAs', props: { purpose: 'exportClean' } })
        return { status: 'dialog' }
      }
      // The code editor's last ≤300 ms of typing belongs in the file (st-9).
      flushPendingInput()
      s.editor.settleFloat()
      const name = upcase(opts.name ?? worldDisplayName(get().doc.world))
      const check = checkWorldName(name)
      if (!check.ok) return { status: 'failed', message: check.error }
      const destination = opts.destination ?? (supportsFileSystemAccess() ? 'picker' : 'download')
      return helpers.writeWorld({ action: 'exportClean', name, mode: 'clean', destination, handle: null, force: opts.force === true })
    },

    setSaveMode(mode) {
      if (get().files.saveMode === mode) return
      setFiles({ saveMode: mode })
      void getPersistence()?.autosave.refreshSummary()
    },

    async importBrd(file, mode) {
      const s = get()
      let parsed
      try {
        parsed = parseBrd(await readFileBytes(file))
      } catch (e) {
        s.view.toast({ kind: 'error', message: e instanceof FormatError ? `${file.name} is not a ZZT board: ${e.message}` : `${file.name} could not be read.` })
        return
      }
      const world = get().doc.world
      const index = mode === 'add' ? world.boards.length : get().editor.boardIndex
      const result = importBoard(world, index, parsed.board)
      if (!result.ok) {
        s.view.toast({ kind: 'error', message: result.error })
        return
      }
      const title = bstrToUnicode(parsed.board.title) || file.name
      const label = mode === 'add' ? `Import board ${file.name}` : `Replace board ${index} with ${file.name}`
      // Computed again inside apply: sealing an open float first must not be undone by a stale result.
      const compute = (w: typeof world): typeof world => {
        if (w === world) return result.world
        const r = importBoard(w, mode === 'add' ? w.boards.length : index, parsed.board)
        return r.ok ? r.world : w
      }
      // Refused (read-only tab: doc.apply already said why) or nothing changed: no board switch, no success toast.
      if (!get().doc.apply(label, compute, { boardIndex: index })) return
      get().editor.switchBoard(index, { via: 'api' })
      const far = result.report.passagesOutOfRange.length
      const exits = parsed.issues.some((i) => i.code === ISSUE.BRD_EXITS_RESET) || result.report.exitsCleared.some((e) => e !== 0)
      const parts = [`Imported '${title}' as board ${index}.`]
      if (exits) parts.push('Its exits were reset, as ZZT does.')
      if (far > 0) parts.push(`${plural(far, 'passage')} ${far === 1 ? 'points' : 'point'} to boards that don't exist here.`)
      get().view.toast({
        kind: far > 0 ? 'warning' : 'success',
        message: parts.join(' '),
        ...(far > 0 ? { actions: [{ label: 'Review', run: () => get().view.openDrawer('problems') }] } : {}),
      })
    },

    async pickBrd() {
      // A read-only tab can't import (doc.apply would refuse): say why before asking for a file.
      if (refuseIfEditLocked(get)) return
      let picked
      try {
        picked = await pickFileToOpen('brd')
      } catch {
        picked = null
      }
      if (!picked) return
      helpers.offerBrd(picked.file)
    },

    async exportBrd(boardIndex, opts = {}) {
      const s = get()
      const board = s.doc.world.boards[boardIndex]
      if (!board) return
      const stem = upcase(opts.stem ?? sanitizeStem(bstrToUnicode(board.title), `BOARD${boardIndex}`)).slice(0, 8)
      let bytes: Uint8Array
      try {
        bytes = serializeBrd(board, s.files.saveMode)
      } catch (e) {
        s.view.toast({ kind: 'error', message: e instanceof Error ? e.message : String(e) })
        return
      }
      const fileName = `${stem}.BRD`
      if (supportsFileSystemAccess()) {
        try {
          const h = await pickSaveLocation(fileName, 'board')
          if (!h) return
          await writeToHandle(h, bytes)
          get().view.toast({ kind: 'success', message: `Exported board ${boardIndex} as ${h.name} · ${formatSize(bytes.length)}` })
          return
        } catch (e) {
          if (isAbortError(e)) return
          // Fall through to a download.
        }
      }
      downloadBytes(bytes, fileName)
      get().view.toast({ kind: 'success', message: `Downloaded board ${boardIndex} as ${fileName} · ${formatSize(bytes.length)}` })
    },

    async restoreSnapshot(id, mode) {
      const rt = getPersistence()
      const repo = rt ? await rt.repo() : null
      if (!repo) return
      const world = await repo.getSnapshotWorld(id)
      const snap = get().files.snapshots.find((x) => x.id === id) ?? (await repo.listSnapshots(id.split('|')[0])).find((x) => x.id === id)
      if (!world) {
        get().view.toast({ kind: 'error', message: 'That version is no longer stored.' })
        return
      }
      const when = snap ? fmtTime(snap.at) : 'that time'
      if (mode === 'here') {
        // The autosave takes a "Before restore" snapshot from the history entry. The version's boards are not
        // numbered after the live world's (replacesWorld: a "no longer in the world" row last seen before it names no board, c2-1).
        if (!get().doc.apply(`Restore version from ${when}`, () => world, { replacesWorld: true })) {
          // A read-only tab: doc.apply refused with the read-only HUD. Never report a restore that didn't happen.
          if (!isEditLocked(get())) get().view.toast({ kind: 'info', message: `The version from ${when} is the same as the world now.` })
          return
        }
        get().view.toast({ kind: 'success', message: `Restored the version from ${when}. Undo brings back what you had.` })
        return
      }
      const s = get()
      const prevName = worldDisplayName(s.doc.world)
      helpers.adopt(world, { ...s.doc.meta, origin: { fileName: null, mode: s.files.saveMode } }, { fileName: null, mode: s.files.saveMode }, {
        key: newWorldKey(),
        saveMode: s.files.saveMode,
        saved: false,
        savedAt: null,
        handle: null,
        fileName: null,
        store: true,
      })
      get().view.toast({ kind: 'success', message: `Opened the version from ${when} as a new world. ${prevName || 'The original'} is still in Recent worlds.` })
    },

    async refreshSnapshots() {
      const rt = getPersistence()
      const key = get().files.currentKey
      const repo = rt ? await rt.repo() : null
      if (!repo || !key) {
        setFiles({ snapshots: [] })
        return
      }
      const snapshots = await repo.listSnapshots(key)
      if (get().files.currentKey === key) setFiles({ snapshots })
    },

    async downloadSnapshot(id) {
      const rt = getPersistence()
      const repo = rt ? await rt.repo() : null
      const world = repo ? await repo.getSnapshotWorld(id) : null
      if (!world) return
      const name = worldDisplayName(world) || 'WORLD'
      const prepared = prepareSave(world, { mode: get().files.saveMode, stem: name })
      if (!prepared.ok) {
        get().view.toast({
          kind: 'error',
          message:
            prepared.reason === 'blocked'
              ? `That version can't be written yet: ${plural(prepared.blocking.length, 'problem')} would make ZZT crash or fail to load. Restore it, then fix them.`
              : prepared.message,
        })
        return
      }
      downloadBytes(prepared.bytes, worldFileName(name))
    },

    async snapshotNow(reason) {
      const rt = getPersistence()
      if (rt && get().files.currentKey) await rt.autosave.snapshot(reason)
    },

    async recover() {
      const r = get().files.recovery
      if (!r) return
      setFiles({ recovery: null })
      await get().files.openRecent(r.key)
    },

    async discardRecovery() {
      const r = get().files.recovery
      if (!r) return
      setFiles({ recovery: null })
      const rt = getPersistence()
      const repo = rt ? await rt.repo() : null
      if (!rt || !repo) return
      // A tab that is still alive (e.g. a throttled background tab) owns this world: never overwrite it from here.
      if (await rt.lock.probe(r.key, rt.probeMs)) {
        get().view.toast({ kind: 'info', message: `${r.name || 'The world'} is open in another tab, so nothing was discarded. Its changes are still there.` })
        return
      }
      const last = await repo.lastSavedSnapshot(r.key)
      if (!last) return
      const [doc, lastWorld, summary] = await Promise.all([repo.loadDoc(r.key), repo.getSnapshotWorld(last.id), repo.getSummary(r.key)])
      if (!lastWorld || !summary) return
      if (doc) await repo.addSnapshot(r.key, doc.world, 'Changes discarded after a crash')
      await repo.saveDoc(r.key, {
        world: lastWorld,
        summary: summarize({ ...summary, world: lastWorld, editedAt: Date.now(), unsaved: false }),
      })
      get().view.toast({ kind: 'info', message: `${r.name || 'The world'} is back to the version saved to a file. The discarded changes are in Version history.` })
      await get().files.refreshRecent()
    },

    async openLastSaved() {
      const r = get().files.recovery
      if (!r) return
      await get().files.discardRecovery()
      await get().files.openRecent(r.key)
    },

    async takeLock() {
      const rt = getPersistence()
      const key = get().files.currentKey
      if (!rt || !key) {
        setFiles({ lock: 'owner' })
        return
      }
      await rt.lock.take()
      const repo = await rt.repo()
      // The other tab flushed before yielding: its stored record (world + summary) is the latest state.
      const [doc, summary] = repo ? await Promise.all([repo.loadDoc(key), repo.getSummary(key)]) : [null, null]
      if (get().files.currentKey !== key) return
      if (doc) {
        const f = get().files
        helpers.adopt(doc.world, doc.meta, doc.meta.origin, {
          key,
          saveMode: summary?.saveMode ?? f.saveMode,
          // Saved or not comes from the stored summary, not from this tab's stale revision pair.
          saved: summary ? !summary.unsaved : false,
          savedAt: summary ? summary.savedAt : f.savedAt,
          handle: f.handle,
          fileName: doc.meta.origin.fileName,
          store: false,
        })
      }
      setFiles((x) => ({ lock: 'owner', notices: x.notices.filter((n) => n.kind !== 'readonly') }))
      get().view.toast({ kind: 'info', message: 'You are editing here now. The other tab is read-only.' })
    },

    async allowAccess() {
      const h = get().files.handle
      if (!h) return
      const ok = await ensurePermission(h)
      setFiles((f) => ({ handleState: ok ? 'granted' : 'prompt', notices: ok ? f.notices.filter((n) => n.kind !== 'allowAccess') : f.notices }))
    },

    async refreshRecent() {
      const rt = getPersistence()
      const repo = rt ? await rt.repo() : null
      if (!repo) return
      const recent = await repo.listSummaries()
      setFiles((f) => ({ recent, lastKey: f.lastKey && recent.some((r) => r.id === f.lastKey) ? f.lastKey : null }))
    },

    async downloadRecent(id) {
      const rt = getPersistence()
      const repo = rt ? await rt.repo() : null
      if (!repo) return
      const [doc, summary] = await Promise.all([repo.loadDoc(id), repo.getSummary(id)])
      if (!doc || !summary) return
      const name = worldDisplayName(doc.world)
      const stem = checkWorldName(name).ok ? name : sanitizeStem(summary.name, 'WORLD')
      const prepared = prepareSave(doc.world, { mode: summary.saveMode, stem })
      if (!prepared.ok) {
        setFiles({
          prompt: {
            kind: 'error',
            title: `Can't download ${worldFileName(stem)} yet`,
            message:
              prepared.reason === 'blocked'
                ? `${plural(prepared.blocking.length, 'problem')} would make ZZT crash or fail to load. Open the world to see and fix them; your work is safe in this browser.`
                : prepared.message,
          },
        })
        return
      }
      downloadBytes(prepared.bytes, worldFileName(stem))
    },

    async removeRecent(id) {
      const rt = getPersistence()
      const repo = rt ? await rt.repo() : null
      if (!repo || id === get().files.currentKey) return
      await repo.deleteWorld(id)
      await get().files.refreshRecent()
    },

    requestDelete(id) {
      const e = get().files.recent.find((r) => r.id === id)
      setFiles({ prompt: { kind: 'delete', id, name: e?.name || 'Untitled' } })
    },

    async deleteRecent(id) {
      setFiles({ prompt: null })
      const rt = getPersistence()
      const repo = rt ? await rt.repo() : null
      if (!repo || id === get().files.currentKey) return
      const name = get().files.recent.find((r) => r.id === id)?.name || 'The world'
      await repo.deleteWorld(id)
      setFiles((f) => ({ recovery: f.recovery?.key === id ? null : f.recovery }))
      await get().files.refreshRecent()
      get().view.toast({ kind: 'info', message: `${name} was deleted from this browser.` })
    },

    requestClose() {
      if (get().view.screen !== 'editor') return
      setFiles({ prompt: { kind: 'close', name: worldDisplayName(get().doc.world) } })
    },

    async closeWorld() {
      setFiles({ prompt: null })
      const rt = getPersistence()
      if (rt) await rt.detach()
      else setFiles({ currentKey: null })
      get().view.setScreen('home')
      await get().files.refreshRecent()
    },

    adoptCurrentWorld() {
      const s = get()
      if (s.files.currentKey !== null) return
      const key = newWorldKey()
      setFiles({ currentKey: key })
      getPersistence()?.attach(key)
      helpers.storeNew(key)
    },

    dismissNotice(id) {
      setFiles((f) => ({ notices: f.notices.filter((n) => n.id !== id) }))
    },

    closePrompt() {
      setFiles({ prompt: null })
    },
  }
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

interface AdoptInit {
  readonly key: string
  readonly saveMode: SaveMode
  /** The world equals the file it came from / was last written to. */
  readonly saved: boolean
  readonly savedAt: number | null
  readonly handle: FsFileHandle | null
  readonly fileName: string | null
  /** Write a new stored record (new / opened worlds). */
  readonly store: boolean
}

interface WriteRequest {
  readonly action: 'save' | 'saveAs' | 'exportClean'
  readonly name: string
  readonly mode: SaveMode
  readonly destination: 'handle' | 'picker' | 'download'
  readonly handle: FsFileHandle | null
  readonly force: boolean
}

function makeHelpers(get: StoreGet, setFiles: (p: Partial<FilesState> | ((f: FilesState) => Partial<FilesState>)) => void) {

  /** Stores the attached document as a new world (through the autosave, so writes stay in order). */
  const storeNew = (key: string, opts: { savedToFile?: string } = {}): void => {
    const rt = getPersistence()
    if (!rt) return
    const s = get()
    const f = s.files
    const summary = summarize({
      id: key,
      world: s.doc.world,
      fileName: s.doc.meta.origin.fileName,
      editedAt: Date.now(),
      savedAt: f.savedAt,
      source: f.handle ? 'file' : 'browser',
      unsaved: f.savedRev === null || f.savedRev !== s.doc.rev,
      saveMode: f.saveMode,
    })
    setFiles((x) => ({ recent: [summary, ...x.recent.filter((r) => r.id !== key)] }))
    const handle = f.handle
    void rt.autosave.writeNow()
    if (handle) void rt.repo().then((repo) => repo?.setHandle(key, handle as unknown as FileSystemFileHandle).catch(() => undefined))
    if (opts.savedToFile) {
      void rt.autosave.snapshot(opts.savedToFile, undefined, { savedToFile: true })
    }
  }

  /** Makes `world` the open document under `init.key`. */
  const adopt = (world: World, meta: Partial<EditorMeta> | undefined, origin: WorldOrigin, init: AdoptInit): void => {
    const rt = getPersistence()
    if (rt && get().files.currentKey) void rt.autosave.flush()
    rt?.expectLoad()
    get().doc.loadWorld(world, meta, origin)
    const rev = get().doc.rev
    setFiles((f) => ({
      currentKey: init.key,
      handle: init.handle,
      handleState: init.handle ? 'granted' : 'none',
      saveMode: init.saveMode,
      savedRev: init.saved ? rev : init.savedAt !== null ? -1 : null,
      savedWorld: init.saved ? get().doc.world : null,
      savedAt: init.savedAt,
      lock: 'owner',
      snapshots: [],
      notices: f.notices.filter((n) => n.kind === 'storageFull' || n.kind === 'storageMemory'),
      prompt: null,
    }))
    get().view.setScreen('editor')
    rt?.attach(init.key)
    if (init.store) storeNew(init.key, init.saved && init.fileName ? { savedToFile: `Opened ${init.fileName}` } : {})
  }

  const finishOpen = (world: World, issues: readonly FormatIssue[], name: string, handle: FsFileHandle | null, lastModified: number | null): void => {
    const key = newWorldKey()
    adopt(world, undefined, { fileName: name, mode: 'preserve' }, {
      key,
      saveMode: 'preserve',
      saved: true,
      // Matches the file it came from: its modification time, else now.
      savedAt: lastModified ?? Date.now(),
      handle,
      fileName: name,
      store: true,
    })
    const notices: FileNotice[] = []
    const serious = seriousIssues(issues)
    if (serious.length > 0) {
      notices.push({ id: 'problems', kind: 'problems', tone: 'warning', message: serious[0].message, count: serious.length, action: 'review' })
    }
    if (hasLegacyHeader(issues)) notices.push({ id: 'legacy', kind: 'legacy', tone: 'info', message: '' })
    if (isProtectedWorld(world)) notices.push({ id: 'protected', kind: 'protected', tone: 'info', message: '' })
    if (notices.length) setFiles((f) => ({ notices: [...f.notices, ...notices] }))
    if (serious.length === 0) {
      get().view.toast({ kind: 'success', message: `Opened ${name} · ${plural(world.boards.length, 'board')}` })
    }
    // Older clean copies of the same file are duplicates now.
    const rt = getPersistence()
    if (rt) {
      const dupes = get().files.recent.filter((r) => r.id !== key && !r.unsaved && r.fileName !== null && r.fileName.toUpperCase() === name.toUpperCase())
      if (dupes.length) {
        void rt.repo().then(async (repo) => {
          if (!repo) return
          for (const d of dupes) await repo.deleteWorld(d.id).catch(() => undefined)
          setFiles((f) => ({ recent: f.recent.filter((r) => !dupes.some((d) => d.id === r.id)) }))
        })
      }
    }
  }

  /** A .BRD to import: the Import dialog (WP7) asks Add / Replace. */
  const offerBrd = (file: File): void => {
    const s = get()
    if (s.view.screen !== 'editor') {
      s.view.toast({ kind: 'info', message: `${file.name} is a single board. Open or create a world first, then import it (File ▸ Import board).` })
      return
    }
    s.view.openDialog({ kind: 'brdImport', props: { file, fileName: file.name } })
  }

  const renameWorld = (name: string): void => {
    const s = get()
    if (worldDisplayName(s.doc.world) === name) return
    const r = setWorldName(s.doc.world, name)
    if (r.ok) s.doc.apply('Rename world', () => r.world)
  }

  /** A read-only tab (the world is open for editing in another tab) never writes files or the shared version history. */
  const refuseReadOnly = (): boolean => {
    const s = get()
    if (s.files.lock !== 'readonly') return false
    const name = worldDisplayName(s.doc.world) || 'This world'
    s.view.toast({
      kind: 'warning',
      message: `${name} is open in another tab, so this tab can't save it. Choose Edit here instead to save from this tab.`,
      actions: [{ label: 'Edit here instead', run: () => void get().files.takeLock() }],
    })
    return true
  }

  const openGate = (req: WriteRequest, blocking: readonly Diagnostic[]): void => {
    const s = get()
    s.view.openDialog({
      kind: 'exportGate',
      props: {
        action: req.action,
        fileName: worldFileName(req.name),
        worldName: req.name,
        mode: req.mode,
        blockers: blocking,
        autosavedAt: s.files.autosave.at,
        /** Run the same write again (e.g. after "Fix automatically"). */
        retry: () => void write({ ...req, force: false }),
        /** Expert "Export anyway" (only expert-overridable blockers are waived by core). */
        exportAnyway: () => void write({ ...req, force: true }),
      },
    })
  }

  /**
   * Records a finished file write. `saved.world` is the World the bytes were
   * made from (after this flow's own rename); `saved.current` says whether the
   * document still is that World. Edits made while the write was in flight
   * keep the world marked as changed.
   */
  const markSaved = (
    req: WriteRequest,
    fileName: string,
    bytes: Uint8Array,
    rewritten: number | null,
    via: 'file' | 'download',
    handle: FsFileHandle | null,
    saved: { readonly world: World; readonly current: boolean },
  ): void => {
    const now = Date.now()
    const rt = getPersistence()
    const key = get().files.currentKey
    if (req.action !== 'exportClean') {
      setFiles((f) => ({
        // -1: written to a file, but the document has changed since.
        savedRev: saved.current ? get().doc.rev : -1,
        savedWorld: saved.world,
        savedAt: now,
        saveMode: req.mode,
        ...(handle ? { handle, handleState: 'granted' as const } : {}),
        notices: f.notices.filter((n) => n.kind !== 'storageFull'),
      }))
      if (rt && key) {
        get().doc.setMeta((m) => (m.origin.fileName === fileName && m.origin.mode === req.mode ? m : { ...m, origin: { fileName, mode: req.mode } }))
        if (handle) void rt.repo().then((repo) => repo?.setHandle(key, handle as unknown as FileSystemFileHandle).catch(() => undefined))
        void rt.autosave.flush()
        void rt.autosave.refreshSummary()
        void rt.autosave.snapshot(`Saved ${fileName}`, saved.world, { savedToFile: true })
      }
    }
    const detail =
      req.mode === 'preserve' ? `preserve mode, ${rewritten === null ? '' : `${plural(rewritten, 'board')} rewritten`}`.replace(/, $/, '') : 'clean mode'
    const verb = req.action === 'exportClean' ? (via === 'download' ? 'Downloaded a clean copy:' : 'Exported a clean copy:') : via === 'download' ? 'Downloaded' : 'Saved'
    get().view.toast({ kind: 'success', message: `${verb} ${fileName} · ${formatSize(bytes.length)} (${detail})` })
    if (via === 'download') {
      // §15.4: the rename hint appears with the first download; while it is still showing, it follows the latest file name.
      const showing = get().view.toasts.some((t) => t.id === RENAME_HINT_TOAST_ID)
      if (!get().files.downloadedOnce || showing) {
        setFiles({ downloadedOnce: true })
        get().view.toast({
          id: RENAME_HINT_TOAST_ID,
          kind: 'info',
          durationMs: null,
          message: `If your browser saves it as '${stemOf(fileName)} (1).ZZT', rename it to ${fileName}. ZZT loads worlds by name.`,
        })
      }
    }
  }

  const write = async (req: WriteRequest): Promise<SaveOutcome> => {
    // Every path that writes (Save, the export gate's retry / "Export anyway", the picker) checks the lock here:
    // the gate can stay open while another tab takes the world (r3-9).
    if (refuseReadOnly()) return { status: 'blocked', message: 'readonly' }
    // The world this write is for: a deferred "Download instead" records the save only if it is still open (r3-5).
    const forKey = get().files.currentKey
    const forWorldId = get().doc.worldId
    setFiles({ busy: { kind: 'save', since: Date.now() } })
    try {
      // Save as / export write the requested name into the bytes; the document is renamed only once the write succeeded.
      const renameCopy = req.action !== 'save'
      // The World the bytes are made from: what the file will hold (st-10: never the document as it is when the write finishes).
      let base = get().doc.world
      const prepared = prepareSave(base, { mode: req.mode, stem: req.name, force: req.force, renameCopy })
      if (!prepared.ok) {
        if (prepared.reason === 'blocked') {
          openGate(req, prepared.blocking)
          return { status: 'blocked' }
        }
        get().view.toast({ kind: 'error', message: `Couldn't write ${worldFileName(req.name)}: ${prepared.message}` })
        return { status: 'failed', message: prepared.message }
      }
      let finalName = req.name
      const done = (fileName: string, bytes: Uint8Array, via: 'file' | 'download', handle: FsFileHandle | null): SaveOutcome => {
        // Unchanged since the bytes were made: after this flow's own rename the document is exactly what the file holds.
        const current = get().doc.world === base
        if (req.action === 'saveAs' && worldDisplayName(get().doc.world) !== finalName) renameWorld(finalName)
        // What the file holds: the document after the rename, or (changed meanwhile) the prepared World under the file's name.
        let written = current ? get().doc.world : base
        if (!current && req.action === 'saveAs' && worldDisplayName(base) !== finalName) {
          const r = setWorldName(base, finalName)
          if (r.ok) written = r.world
        }
        markSaved(req, fileName, bytes, prepared.rewritten, via, req.action === 'exportClean' ? null : handle, { world: written, current })
        if (prepared.tidied.length > 0) {
          get().view.toast({
            kind: 'info',
            message: `Normalised ${plural(prepared.tidied.length, 'thing')} for ZZT (e.g. ${prepared.tidied[0].message.replace(/\.$/, '')}).`,
            actions: [{ label: 'Details', run: () => get().view.openDrawer('problems') }],
          })
        }
        return { status: 'saved', fileName }
      }
      const failWithDownload = (fileName: string, bytes: Uint8Array, message: string): void => {
        get().view.toast({
          kind: 'error',
          message,
          actions: [
            {
              label: 'Download instead',
              run: () => {
                // st-1: really download the prepared bytes, then record the save (for the state the bytes came from).
                downloadBytes(bytes, fileName)
                // Error toasts are sticky: by now another world may be open, or another tab may hold this one.
                // Only the very world the bytes were made from (same key and document) records the save (r3-5, r3-9).
                const now = get()
                if (now.files.currentKey === forKey && now.doc.worldId === forWorldId && now.files.lock !== 'readonly') {
                  done(fileName, bytes, 'download', null)
                } else {
                  now.view.toast({ kind: 'success', message: `Downloaded ${fileName} · ${formatSize(bytes.length)}` })
                }
              },
            },
          ],
        })
      }

      let fileName = worldFileName(req.name)
      if (req.destination === 'download') {
        downloadBytes(prepared.bytes, fileName)
        return done(fileName, prepared.bytes, 'download', null)
      }
      let handle = req.handle
      let bytes = prepared.bytes
      if (req.destination === 'picker') {
        try {
          handle = await pickSaveLocation(fileName)
        } catch {
          // No picker after all (or it failed): download instead.
          downloadBytes(bytes, fileName)
          return done(fileName, bytes, 'download', null)
        }
        if (!handle) return { status: 'cancelled' }
        const stem = stemOf(handle.name)
        if (!isValidStem(stem)) return { status: 'invalidName', fileName: handle.name }
        if (stem !== req.name) {
          // Renamed in the OS dialog: a valid 8.3 stem becomes the name (ZZT loads worlds by file name).
          const againBase = get().doc.world
          const again = prepareSave(againBase, { mode: req.mode, stem, force: req.force, renameCopy: true })
          if (!again.ok) {
            if (again.reason === 'blocked') openGate({ ...req, name: stem }, again.blocking)
            else get().view.toast({ kind: 'error', message: again.message })
            return { status: again.reason === 'blocked' ? 'blocked' : 'failed' }
          }
          base = againBase
          bytes = again.bytes
          finalName = stem
          if (req.action === 'saveAs') get().view.toast({ kind: 'info', message: `World name changed to ${stem} to match the file.` })
        }
      }
      if (!handle) return { status: 'failed' }
      fileName = handle.name
      if (!(await ensurePermission(handle))) {
        failWithDownload(fileName, bytes, `Couldn't write ${fileName} (permission).`)
        return { status: 'failed', message: 'permission' }
      }
      try {
        await writeToHandle(handle, bytes)
      } catch (e) {
        failWithDownload(fileName, bytes, `Couldn't write ${fileName}${e instanceof Error && e.message ? `: ${e.message}` : '.'}`)
        return { status: 'failed' }
      }
      return done(fileName, bytes, 'file', handle)
    } finally {
      setFiles({ busy: null })
    }
  }

  const writeWorld = (req: WriteRequest): Promise<SaveOutcome> => write(req)

  return { adopt, finishOpen, offerBrd, renameWorld, writeWorld, storeNew, refuseReadOnly }
}
