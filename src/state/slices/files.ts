/**
 * Files and persistence slice (UI-SPEC §15, §24.2).
 *
 * INITIAL STUB by WP0a — owned and completed by WP8 (FileService,
 * AutosaveService, TabLock, snapshots, recovery). `newWorld` and `open`
 * already work minimally (create / parse and load); the rest log a warning.
 */

import type { World } from '../../core/model'
import { createBoard, createWorld } from '../../core/create'
import { parseWorld } from '../../core/format'
import type { SaveMode } from '../../core/format'
import { unicodeToBstr } from '../../core/cp437'
import type { SliceCreator } from '../store'

export type HandleState = 'none' | 'granted' | 'prompt'
export type AutosaveState = 'idle' | 'pending' | 'writing' | 'error'

export interface RecentEntry {
  readonly id: string
  readonly name: string
  readonly fileName: string | null
  readonly editedAt: number
  readonly savedAt: number | null
  readonly boardCount: number
  /** Linked to a file handle, or only stored in this browser. */
  readonly source: 'file' | 'browser'
}

export interface SnapshotEntry {
  readonly id: string
  readonly at: number
  readonly boardCount: number
  /** e.g. 'auto', 'before delete board', 'before import'. */
  readonly reason: string
}

export interface NewWorldOptions {
  /** World name = file stem (1–8 of A–Z 0–9 -). */
  readonly name: string
  /** §15.2 starting point (default 'titleAndBoard'). */
  readonly start?: 'titleAndBoard' | 'starter' | 'blank'
  readonly writeNameOnTitle?: boolean
}

export interface SaveAsOptions {
  readonly name?: string
  readonly mode?: SaveMode
  readonly destination?: 'picker' | 'download'
}

/** A file, a File System Access handle, or raw bytes with a file name. */
export type OpenSource = File | FileSystemFileHandle | { readonly name: string; readonly data: Uint8Array }

export interface FilesState {
  readonly handle: FileSystemFileHandle | null
  readonly handleState: HandleState
  readonly saveMode: SaveMode
  /** doc.rev at the last file write; null = never written. */
  readonly savedRev: number | null
  readonly savedAt: number | null
  readonly autosave: { readonly state: AutosaveState; readonly at: number | null }
  readonly recent: readonly RecentEntry[]
  readonly snapshots: readonly SnapshotEntry[]
  readonly lock: 'owner' | 'readonly'
}

export interface FilesActions {
  newWorld(opts: NewWorldOptions): void
  open(source: OpenSource): Promise<void>
  save(): Promise<void>
  saveAs(opts?: SaveAsOptions): Promise<void>
  exportClean(): Promise<void>
  importBrd(file: File, mode: 'add' | 'replace'): Promise<void>
  exportBrd(boardIndex: number): Promise<void>
  restoreSnapshot(id: string, mode: 'here' | 'new'): Promise<void>
  recover(): Promise<void>
  discardRecovery(): Promise<void>
  takeLock(): void
}

export type FilesSlice = FilesState & FilesActions

function notImplemented(name: string): Promise<void> {
  console.warn(`files.${name}: not implemented yet (WP8)`)
  return Promise.resolve()
}

/** A new world per §15.2 (minimal): title screen (+ board 1 as the start board), named. */
export function buildNewWorld(opts: NewWorldOptions): World {
  const base = createWorld()
  const name = unicodeToBstr(opts.name.toUpperCase().slice(0, 8)).value
  const start = opts.start ?? 'titleAndBoard'
  if (start === 'blank') return { ...base, info: { ...base.info, name } }
  return {
    ...base,
    info: { ...base.info, name, currentBoard: 1 },
    boards: [...base.boards, createBoard(unicodeToBstr('Untitled 1').value)],
  }
}

async function readSource(source: OpenSource): Promise<{ name: string; bytes: Uint8Array }> {
  if ('getFile' in source) {
    const file = await source.getFile()
    return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }
  }
  if (source instanceof Blob) return { name: source.name, bytes: new Uint8Array(await source.arrayBuffer()) }
  return { name: source.name, bytes: source.data }
}

export const createFilesSlice: SliceCreator<FilesSlice> = (set, get) => {
  const setFiles = (p: Partial<FilesState>): void => set((s) => ({ files: { ...s.files, ...p } }))

  return {
    handle: null,
    handleState: 'none',
    saveMode: 'clean',
    savedRev: null,
    savedAt: null,
    autosave: { state: 'idle', at: null },
    recent: [],
    snapshots: [],
    lock: 'owner',

    newWorld(opts) {
      get().doc.loadWorld(buildNewWorld(opts), undefined, { fileName: null, mode: 'clean' })
      setFiles({ handle: null, handleState: 'none', saveMode: 'clean', savedRev: null, savedAt: null })
      get().view.setScreen('editor')
    },

    async open(source) {
      const { name, bytes } = await readSource(source)
      const { world, issues } = parseWorld(bytes)
      get().doc.loadWorld(world, undefined, { fileName: name, mode: 'preserve' })
      const handle = 'getFile' in source ? source : null
      setFiles({ handle, handleState: handle ? 'granted' : 'none', saveMode: 'preserve', savedRev: get().doc.rev, savedAt: null })
      get().view.setScreen('editor')
      const n = world.boards.length
      get().view.toast({
        kind: issues.length ? 'warning' : 'success',
        message: issues.length ? `Opened ${name} with ${issues.length} problem${issues.length === 1 ? '' : 's'} ZZT may trip on.` : `Opened ${name} · ${n} board${n === 1 ? '' : 's'}`,
      })
    },

    save: () => notImplemented('save'),
    saveAs: () => notImplemented('saveAs'),
    exportClean: () => notImplemented('exportClean'),
    importBrd: () => notImplemented('importBrd'),
    exportBrd: () => notImplemented('exportBrd'),
    restoreSnapshot: () => notImplemented('restoreSnapshot'),
    recover: () => notImplemented('recover'),
    discardRecovery: () => notImplemented('discardRecovery'),
    takeLock() {
      setFiles({ lock: 'owner' })
    },
  }
}
