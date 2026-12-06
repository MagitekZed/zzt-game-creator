import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bstrToUnicode } from '../../core/cp437'
import { E } from '../../core/elements'
import { parseWorld, serializeBrd } from '../../core/format'
import { createBoard } from '../../core/create'
import type { World } from '../../core/model'
import { createAppStore } from '../store'
import type { AppStore } from '../store'
import { stopPersistence } from '../persistence/runtime'
import { MemoryKv } from '../persistence/kv'
import { SessionTracker } from '../persistence/session'
import { createChannelHub } from '../persistence/tabLock'
import { demoBytes, memoryStorage, settle, startTestPersistence } from '../persistence/testUtils'
import { downloadBytes } from '../persistence/fileAccess'
import type { FsFileHandle } from '../persistence/fileAccess'
import { RENAME_HINT_TOAST_ID, savToWorld } from './files'

vi.mock('../persistence/fileAccess', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../persistence/fileAccess')>()),
  downloadBytes: vi.fn(),
}))

beforeEach(() => vi.mocked(downloadBytes).mockClear())
afterEach(() => stopPersistence())

/** A File System Access handle whose writes fail, or wait for `gate` before finishing. */
function fakeHandle(name: string, opts: { fail?: string; gate?: Promise<void>; written?: Uint8Array[] } = {}): FsFileHandle {
  return {
    kind: 'file',
    name,
    getFile: async () => new File([], name),
    queryPermission: async () => 'granted',
    createWritable: async () => {
      if (opts.fail) throw new Error(opts.fail)
      return {
        write: async (data: BufferSource | Blob) => {
          await opts.gate
          opts.written?.push(new Uint8Array(data as ArrayBuffer))
        },
        close: async () => {},
      }
    },
  }
}

function addBoard(store: AppStore, label = 'Add'): void {
  store.getState().doc.apply(label, (w) => ({ ...w, boards: [...w.boards, createBoard('More')] }))
}

function name(store: AppStore): string {
  return bstrToUnicode(store.getState().doc.world.info.name)
}

async function opened(store: AppStore) {
  const t = startTestPersistence(store)
  await t.runtime.ready
  return t
}

describe('files slice: new and open (§15.2, §15.3)', () => {
  it('newWorld loads the template, sets up Pencil + yellow Solid, stores it and lists it in Recent worlds', async () => {
    const store = createAppStore()
    const { runtime } = await opened(store)
    store.getState().files.newWorld({ name: 'castle' })
    const s = store.getState()
    expect(name(store)).toBe('CASTLE')
    expect(s.view.screen).toBe('editor')
    expect(s.editor.boardIndex).toBe(1)
    expect(s.editor.tool).toBe('pencil')
    expect(s.editor.brush.element).toBe(E.SOLID)
    expect(s.editor.brush.colour & 0x0f).toBe(14)
    expect(s.files.saveMode).toBe('clean')
    expect(s.files.savedRev).toBeNull()
    expect(s.files.currentKey).not.toBeNull()
    await settle()
    const repo = await runtime.repo()
    const list = await repo!.listSummaries()
    expect(list.map((r) => r.name)).toEqual(['CASTLE'])
    expect(list[0].unsaved).toBe(true)
    expect(store.getState().files.recent.map((r) => r.name)).toEqual(['CASTLE'])
  })

  it('opening a .ZZT uses preserve mode, counts as saved, toasts, and snapshots the file version', async () => {
    const store = createAppStore()
    const { runtime } = await opened(store)
    await store.getState().files.open({ name: 'DEMO.ZZT', data: demoBytes() })
    const s = store.getState()
    expect(s.files.saveMode).toBe('preserve')
    expect(s.files.savedRev).toBe(s.doc.rev)
    expect(s.doc.meta.origin).toEqual({ fileName: 'DEMO.ZZT', mode: 'preserve' })
    expect(s.view.toasts.at(-1)?.message).toMatch(/^Opened DEMO\.ZZT · \d+ boards$/)
    await settle()
    const snaps = await (await runtime.repo())!.listSnapshots(s.files.currentKey!)
    expect(snaps.map((x) => [x.reason, x.savedToFile])).toEqual([['Opened DEMO.ZZT', true]])
  })

  it('re-opening the same unchanged file replaces the older clean copy in Recent worlds', async () => {
    const store = createAppStore()
    await opened(store)
    await store.getState().files.open({ name: 'DEMO.ZZT', data: demoBytes() })
    await settle()
    await store.getState().files.open({ name: 'DEMO.ZZT', data: demoBytes() })
    await settle()
    expect(store.getState().files.recent.filter((r) => r.fileName === 'DEMO.ZZT')).toHaveLength(1)
  })

  it('explains unreadable files in a prompt and offers another file', async () => {
    const store = createAppStore()
    await opened(store)
    await store.getState().files.open({ name: 'BAD.ZZT', data: new Uint8Array([0xfe, 0xff, 1, 2]) })
    const p = store.getState().files.prompt
    expect(p).toMatchObject({ kind: 'error', title: "This doesn't look like a ZZT world", retry: 'open' })
    store.getState().files.closePrompt()
    expect(store.getState().files.prompt).toBeNull()
  })

  it('asks before opening a world with boards cut short', async () => {
    const store = createAppStore()
    await opened(store)
    const full = demoBytes()
    await store.getState().files.open({ name: 'CUT.ZZT', data: full.slice(0, full.length - 200) })
    expect(store.getState().files.prompt?.kind).toBe('truncated')
    store.getState().files.confirmTruncatedOpen()
    expect(store.getState().files.prompt).toBeNull()
    expect(store.getState().files.notices.some((n) => n.kind === 'problems')).toBe(true)
    expect(store.getState().doc.meta.origin.fileName).toBe('CUT.ZZT')
  })

  it('a .SAV opens the SavDialog; the copy clears IsSave and tidies the saved-game leftovers', async () => {
    const store = createAppStore()
    await opened(store)
    await store.getState().files.open({ name: 'GAME.SAV', data: demoBytes() })
    const d = store.getState().view.dialogs.at(-1)
    expect(d?.kind).toBe('sav')
    const world = d?.props?.world as World
    const saved: World = { ...world, info: { ...world.info, isSave: 1 } }
    store.getState().files.openSavAsWorld(saved, 'mysave')
    expect(store.getState().doc.world.info.isSave).toBe(0)
    expect(name(store)).toBe('MYSAVE')
    expect(store.getState().doc.meta.origin.fileName).toBeNull()
  })

  it('savToWorld removes a leftover message timer stat (S-POS-2) and resets object positions (S-CODE-4)', () => {
    const w = parseWorld(demoBytes()).world
    const b = w.boards[1]
    const timer = { ...b.stats[0], x: 0, y: 0, code: '', bindIndex: 0 }
    const withTimer: World = { ...w, boards: [w.boards[0], { ...b, stats: [...b.stats, timer] }, ...w.boards.slice(2)] }
    const out = savToWorld(withTimer, 'X', true)
    expect(out.boards[1].stats.some((s) => s.x === 0 && s.y === 0)).toBe(false)
    expect(savToWorld(withTimer, 'X', false).boards[1].stats.some((s) => s.x === 0 && s.y === 0)).toBe(true)
  })

  it('a .BRD opens the board import dialog when a world is open', async () => {
    const store = createAppStore()
    await opened(store)
    store.getState().files.newWorld({ name: 'HOST' })
    await store.getState().files.open({ name: 'CAVE.BRD', data: serializeBrd(createBoard('Cave'), 'clean') })
    const d = store.getState().view.dialogs.at(-1)
    expect(d?.kind).toBe('brdImport')
    expect((d?.props?.file as File).name).toBe('CAVE.BRD')
  })
})

describe('files slice: save (§14.5, §15.4)', () => {
  it('without File System Access, Save downloads STEM.ZZT, marks the world saved and records a saved snapshot', async () => {
    const store = createAppStore()
    const { runtime } = await opened(store)
    store.getState().files.newWorld({ name: 'castle' })
    const r = await store.getState().files.save()
    expect(r).toEqual({ status: 'saved', fileName: 'CASTLE.ZZT' })
    const s = store.getState()
    expect(s.files.savedRev).toBe(s.doc.rev)
    expect(s.files.savedAt).not.toBeNull()
    const msgs = s.view.toasts.map((t) => t.message)
    expect(msgs.some((m) => /^Downloaded CASTLE\.ZZT · .* \(clean mode\)$/.test(m))).toBe(true)
    expect(msgs.some((m) => m.includes("rename it to CASTLE.ZZT"))).toBe(true)
    await settle(10)
    const snaps = await (await runtime.repo())!.listSnapshots(s.files.currentKey!)
    expect(snaps.some((x) => x.savedToFile && x.reason === 'Saved CASTLE.ZZT')).toBe(true)
    expect(store.getState().files.recent[0].unsaved).toBe(false)
  })

  it('a world with blockers opens the export gate instead of writing', async () => {
    const store = createAppStore()
    await opened(store)
    store.getState().files.newWorld({ name: 'BROKEN' })
    store.getState().doc.apply('Break', (w) => ({ ...w, boards: [w.boards[0], { ...w.boards[1], stats: [] }] }))
    const before = store.getState().files.savedRev
    const r = await store.getState().files.save()
    expect(r.status).toBe('blocked')
    const gate = store.getState().view.dialogs.at(-1)
    expect(gate?.kind).toBe('exportGate')
    expect(gate?.props).toMatchObject({ action: 'save', fileName: 'BROKEN.ZZT', worldName: 'BROKEN' })
    expect((gate?.props?.blockers as unknown[]).length).toBeGreaterThan(0)
    expect(typeof gate?.props?.retry).toBe('function')
    expect(typeof gate?.props?.exportAnyway).toBe('function')
    expect(store.getState().files.savedRev).toBe(before)
  })

  it('a world without a valid name asks for one in Save as', async () => {
    const store = createAppStore()
    await opened(store)
    store.getState().files.newWorld({ name: 'X' })
    store.getState().doc.apply('Unname', (w) => ({ ...w, info: { ...w.info, name: '' } }))
    const r = await store.getState().files.save()
    expect(r.status).toBe('dialog')
    expect(store.getState().view.dialogs.at(-1)).toMatchObject({ kind: 'saveAs' })
  })

  it('Save as with a new name renames the world only once the file is written', async () => {
    const store = createAppStore()
    await opened(store)
    store.getState().files.newWorld({ name: 'OLD' })
    const r = await store.getState().files.saveAs({ name: 'newer', destination: 'download', mode: 'clean' })
    expect(r).toEqual({ status: 'saved', fileName: 'NEWER.ZZT' })
    expect(name(store)).toBe('NEWER')
    expect(store.getState().files.savedRev).toBe(store.getState().doc.rev)
    expect(store.getState().history.past.at(-1)?.label).toBe('Rename world')
  })

  it('Export clean copy writes a copy without touching the document or its saved state', async () => {
    const store = createAppStore()
    await opened(store)
    store.getState().files.newWorld({ name: 'MAIN' })
    const rev = store.getState().doc.rev
    const r = await store.getState().files.exportClean({ name: 'COPY', destination: 'download' })
    expect(r).toEqual({ status: 'saved', fileName: 'COPY.ZZT' })
    expect(name(store)).toBe('MAIN')
    expect(store.getState().doc.rev).toBe(rev)
    expect(store.getState().files.savedRev).toBeNull()
  })

  it('Save mode commands switch preserve / clean', async () => {
    const store = createAppStore()
    await opened(store)
    store.getState().files.newWorld({ name: 'MODE' })
    store.getState().files.setSaveMode('preserve')
    expect(store.getState().files.saveMode).toBe('preserve')
  })
})

describe('files slice: boards, versions, recovery, tabs', () => {
  it('imports a .BRD as a new board or over the current one (undoable)', async () => {
    const store = createAppStore()
    await opened(store)
    store.getState().files.newWorld({ name: 'HOST' })
    const brd = serializeBrd({ ...createBoard('Cave'), info: { ...createBoard('Cave').info, exits: [1, 0, 0, 0] } }, 'clean')
    await store.getState().files.importBrd(new File([brd.slice()], 'CAVE.BRD'), 'add')
    let s = store.getState()
    expect(s.doc.world.boards).toHaveLength(3)
    expect(s.editor.boardIndex).toBe(2)
    expect(s.doc.world.boards[2].info.exits).toEqual([0, 0, 0, 0])
    expect(s.view.toasts.at(-1)?.message).toMatch(/Imported 'Cave' as board 2\. Its exits were reset/)
    await store.getState().files.importBrd(new File([brd.slice()], 'CAVE.BRD'), 'replace')
    s = store.getState()
    expect(s.doc.world.boards).toHaveLength(3)
    s.history.undo()
    expect(store.getState().doc.world.boards).toHaveLength(3)
    store.getState().history.undo()
    expect(store.getState().doc.world.boards).toHaveLength(2)
  })

  it('restores a snapshot here (undoable) or as a new world', async () => {
    const store = createAppStore()
    const { runtime } = await opened(store)
    store.getState().files.newWorld({ name: 'HIST' })
    await settle()
    await store.getState().files.snapshotNow('Manual')
    await store.getState().files.refreshSnapshots()
    const snap = store.getState().files.snapshots[0]
    expect(snap.reason).toBe('Manual')
    store.getState().doc.apply('Add', (w) => ({ ...w, boards: [...w.boards, createBoard('Extra')] }))
    await store.getState().files.restoreSnapshot(snap.id, 'here')
    expect(store.getState().doc.world.boards).toHaveLength(2)
    store.getState().history.undo()
    expect(store.getState().doc.world.boards).toHaveLength(3)
    const key = store.getState().files.currentKey
    await store.getState().files.restoreSnapshot(snap.id, 'new')
    expect(store.getState().files.currentKey).not.toBe(key)
    expect(store.getState().doc.world.boards).toHaveLength(2)
    await settle(10)
    expect((await (await runtime.repo())!.listSummaries()).length).toBe(2)
  })

  it('offers recovery after a crash with unsaved changes; Discard goes back to the saved version', async () => {
    const kv = new MemoryKv()
    const storage = memoryStorage()
    // Session 1: open, save, edit, crash.
    const s1 = createAppStore()
    const t1 = startTestPersistence(s1, { kv, storage, tabId: 'old', now: () => 1000 })
    await t1.runtime.ready
    s1.getState().files.newWorld({ name: 'CRASH' })
    await s1.getState().files.save()
    s1.getState().doc.apply('Add', (w) => ({ ...w, boards: [...w.boards, createBoard('Late')] }))
    await t1.runtime.autosave.flush()
    await settle(10)
    const key = s1.getState().files.currentKey!
    new SessionTracker(storage, 'old', () => 1000).setWorld(key) // last beat at t=1000, never clean
    stopPersistence()
    // Session 2, much later.
    const s2 = createAppStore()
    const t2 = startTestPersistence(s2, { kv, storage, tabId: 'new', now: () => 1_000_000 })
    await t2.runtime.ready
    const rec = s2.getState().files.recovery
    expect(rec).toMatchObject({ key, name: 'CRASH', hasLastSaved: true })
    await s2.getState().files.discardRecovery()
    expect(s2.getState().files.recovery).toBeNull()
    const doc = await (await t2.runtime.repo())!.loadDoc(key)
    expect(doc?.world.boards).toHaveLength(2)
    const reasons = (await (await t2.runtime.repo())!.listSnapshots(key)).map((x) => x.reason)
    expect(reasons).toContain('Changes discarded after a crash')
  })

  it('Restore opens the autosaved world', async () => {
    const kv = new MemoryKv()
    const storage = memoryStorage()
    const s1 = createAppStore()
    const t1 = startTestPersistence(s1, { kv, storage, tabId: 'old', now: () => 1000 })
    await t1.runtime.ready
    s1.getState().files.newWorld({ name: 'BACK' })
    s1.getState().doc.apply('Add', (w) => ({ ...w, boards: [...w.boards, createBoard('Late')] }))
    await t1.runtime.autosave.flush()
    await settle(10)
    stopPersistence()
    const s2 = createAppStore()
    const t2 = startTestPersistence(s2, { kv, storage, tabId: 'new', now: () => 1_000_000 })
    await t2.runtime.ready
    expect(s2.getState().files.recovery?.name).toBe('BACK')
    expect(s2.getState().files.recovery?.hasLastSaved).toBe(false)
    await s2.getState().files.recover()
    expect(s2.getState().doc.world.boards).toHaveLength(3)
    expect(s2.getState().view.screen).toBe('editor')
  })

  it('a second tab on the same world is read-only until it takes over, then shows the latest autosave', async () => {
    const kv = new MemoryKv()
    const hub = createChannelHub()
    let t = 0
    const now = () => ++t
    const a = createAppStore()
    const ta = startTestPersistence(a, { kv, hub, tabId: 'a', now })
    await ta.runtime.ready
    a.getState().files.newWorld({ name: 'SHARED' })
    await settle(10)
    const key = a.getState().files.currentKey!
    // Tab B (its own runtime) opens the same stored world.
    stopPersistence()
    const b = createAppStore()
    const tb = startTestPersistence(b, { kv, hub, tabId: 'b', now })
    await tb.runtime.ready
    // Re-create A's lock participant: A keeps the lock in its own runtime instance (simulated by a TabLock on the hub).
    const { TabLock } = await import('../persistence/tabLock')
    const lockA = new TabLock({ tabId: 'a', channel: hub, now, onChange: () => {}, beforeYield: async () => {} })
    lockA.claim(key)
    await settle()
    await b.getState().files.openRecent(key)
    await settle()
    expect(b.getState().files.lock).toBe('readonly')
    expect(b.getState().files.notices.some((n) => n.kind === 'readonly')).toBe(true)
    await b.getState().files.takeLock()
    expect(b.getState().files.lock).toBe('owner')
    expect(lockA.currentState).toBe('readonly')
    expect(b.getState().files.notices.some((n) => n.kind === 'readonly')).toBe(false)
    lockA.close()
  })

  it('Close world flushes, detaches and returns Home; Continue comes back', async () => {
    const store = createAppStore()
    await opened(store)
    store.getState().files.newWorld({ name: 'LEAVE' })
    store.getState().doc.apply('Add', (w) => ({ ...w, boards: [...w.boards, createBoard('Late')] }))
    const key = store.getState().files.currentKey!
    store.getState().files.requestClose()
    expect(store.getState().files.prompt).toEqual({ kind: 'close', name: 'LEAVE' })
    await store.getState().files.closeWorld()
    expect(store.getState().view.screen).toBe('home')
    expect(store.getState().files.currentKey).toBeNull()
    await store.getState().files.openRecent(key)
    expect(store.getState().doc.world.boards).toHaveLength(3)
    expect(store.getState().files.currentKey).toBe(key)
  })

  it('an edited world that was never stored is adopted on its first change', async () => {
    const store = createAppStore()
    await opened(store)
    expect(store.getState().files.currentKey).toBeNull()
    store.getState().doc.apply('Add', (w) => ({ ...w, boards: [...w.boards, createBoard('First')] }))
    expect(store.getState().files.currentKey).not.toBeNull()
    await settle(10)
    expect(store.getState().files.recent).toHaveLength(1)
  })

  it('deleting from this browser asks first, then removes the world and its versions', async () => {
    const store = createAppStore()
    const { runtime } = await opened(store)
    store.getState().files.newWorld({ name: 'GONE' })
    await settle(10)
    const key = store.getState().files.currentKey!
    await store.getState().files.closeWorld()
    store.getState().files.requestDelete(key)
    expect(store.getState().files.prompt).toEqual({ kind: 'delete', id: key, name: 'GONE' })
    await store.getState().files.deleteRecent(key)
    expect(store.getState().files.recent).toEqual([])
    expect(await (await runtime.repo())!.loadDoc(key)).toBeNull()
  })
})

describe('files slice: saved state (st-1, st-2, st-4, st-10, st-11, bb-9)', () => {
  it("'Download instead' after a failed in-place write really downloads, then marks the world saved", async () => {
    const store = createAppStore()
    await opened(store)
    store.getState().files.newWorld({ name: 'castle' })
    store.setState((s) => ({ files: { ...s.files, handle: fakeHandle('CASTLE.ZZT', { fail: 'disk is full' }) } }))
    const r = await store.getState().files.save()
    expect(r.status).toBe('failed')
    expect(store.getState().files.savedRev).toBeNull()
    const toast = store.getState().view.toasts.at(-1)
    expect(toast?.message).toBe("Couldn't write CASTLE.ZZT: disk is full")
    expect(toast?.actions?.[0].label).toBe('Download instead')
    expect(downloadBytes).not.toHaveBeenCalled()
    toast?.actions?.[0].run?.()
    expect(downloadBytes).toHaveBeenCalledTimes(1)
    expect(vi.mocked(downloadBytes).mock.calls[0][1]).toBe('CASTLE.ZZT')
    expect(vi.mocked(downloadBytes).mock.calls[0][0].length).toBeGreaterThan(512)
    const s = store.getState()
    expect(s.files.savedRev).toBe(s.doc.rev)
    expect(s.view.toasts.some((t) => /^Downloaded CASTLE\.ZZT/.test(t.message))).toBe(true)
  })

  it("edits made before 'Download instead' stay unsaved; undoing them is the saved state again", async () => {
    const store = createAppStore()
    await opened(store)
    store.getState().files.newWorld({ name: 'castle' })
    const base = store.getState().doc.world
    store.setState((s) => ({ files: { ...s.files, handle: fakeHandle('CASTLE.ZZT', { fail: 'disk is full' }) } }))
    await store.getState().files.save()
    const action = store.getState().view.toasts.at(-1)?.actions?.[0]
    addBoard(store)
    action?.run?.()
    expect(downloadBytes).toHaveBeenCalledTimes(1)
    expect(store.getState().files.savedWorld).toBe(base)
    expect(store.getState().files.savedRev).not.toBe(store.getState().doc.rev)
    store.getState().history.undo()
    expect(store.getState().doc.world).toBe(base)
    expect(store.getState().files.savedRev).toBe(store.getState().doc.rev)
  })

  it('a change made while the file is being written is not reported as saved (st-10)', async () => {
    const store = createAppStore()
    await opened(store)
    store.getState().files.newWorld({ name: 'castle' })
    let open!: () => void
    const gate = new Promise<void>((r) => (open = r))
    const written: Uint8Array[] = []
    store.setState((s) => ({ files: { ...s.files, handle: fakeHandle('CASTLE.ZZT', { gate, written }) } }))
    const base = store.getState().doc.world
    const saving = store.getState().files.save()
    await settle()
    addBoard(store, 'Edit during the write')
    open()
    expect(await saving).toEqual({ status: 'saved', fileName: 'CASTLE.ZZT' })
    expect(written).toHaveLength(1)
    const s = store.getState()
    expect(s.files.savedAt).not.toBeNull()
    expect(s.files.savedRev).not.toBe(s.doc.rev)
    expect(s.files.savedWorld).toBe(base)
    s.history.undo()
    expect(store.getState().files.savedRev).toBe(store.getState().doc.rev)
  })

  it('undo / redo back to the version in the file shows it as saved again (st-2)', async () => {
    const store = createAppStore()
    const { runtime } = await opened(store)
    await store.getState().files.open({ name: 'DEMO.ZZT', data: demoBytes() })
    const opened0 = store.getState().doc.world
    addBoard(store)
    expect(store.getState().files.savedRev).not.toBe(store.getState().doc.rev)
    store.getState().history.undo()
    expect(store.getState().doc.world).toBe(opened0)
    expect(store.getState().files.savedRev).toBe(store.getState().doc.rev)
    await runtime.autosave.flush()
    await settle(10)
    expect(store.getState().files.recent.find((r) => r.id === store.getState().files.currentKey)?.unsaved).toBe(false)
    store.getState().history.redo()
    expect(store.getState().files.savedRev).not.toBe(store.getState().doc.rev)
  })

  it('a read-only tab refuses Save, Save as and Export, and adds nothing to the version history (st-4)', async () => {
    const store = createAppStore()
    const { runtime } = await opened(store)
    store.getState().files.newWorld({ name: 'SHARED' })
    await settle(10)
    const key = store.getState().files.currentKey!
    const repo = (await runtime.repo())!
    const snapsBefore = (await repo.listSnapshots(key)).length
    store.setState((s) => ({ files: { ...s.files, lock: 'readonly' } }))
    expect((await store.getState().files.save()).status).toBe('blocked')
    expect(store.getState().view.toasts.at(-1)?.message).toMatch(/SHARED is open in another tab/)
    expect(store.getState().view.toasts.at(-1)?.actions?.[0].label).toBe('Edit here instead')
    expect((await store.getState().files.saveAs({ name: 'OTHER', destination: 'download' })).status).toBe('blocked')
    expect((await store.getState().files.exportClean({ name: 'COPY', destination: 'download' })).status).toBe('blocked')
    expect(downloadBytes).not.toHaveBeenCalled()
    expect(store.getState().files.savedRev).toBeNull()
    await store.getState().files.snapshotNow('From the read-only tab')
    await settle(10)
    expect(await repo.listSnapshots(key)).toHaveLength(snapsBefore)
  })

  it("'Edit here instead' takes the saved state from the stored summary, not from this tab (st-11)", async () => {
    const kv = new MemoryKv()
    const hub = createChannelHub()
    let t = 0
    const now = () => ++t
    const b = createAppStore()
    const tb = startTestPersistence(b, { kv, hub, tabId: 'b', now })
    await tb.runtime.ready
    // B opens a world that is saved to a file.
    await b.getState().files.open({ name: 'DEMO.ZZT', data: demoBytes() })
    await settle(10)
    const key = b.getState().files.currentKey!
    expect(b.getState().files.savedRev).toBe(b.getState().doc.rev)
    // Tab A owns it and stores unsaved edits.
    const { TabLock } = await import('../persistence/tabLock')
    const lockA = new TabLock({ tabId: 'a', channel: hub, now: () => 0, onChange: () => {}, beforeYield: async () => {} })
    lockA.claim(key)
    await settle()
    expect(b.getState().files.lock).toBe('readonly')
    const repo = (await tb.runtime.repo())!
    const doc = (await repo.loadDoc(key))!
    const summary = (await repo.getSummary(key))!
    const edited = { ...doc.world, boards: [...doc.world.boards, createBoard('From A')] }
    await repo.saveDoc(key, { world: edited, summary: { ...summary, unsaved: true } })
    await b.getState().files.takeLock()
    const s = b.getState()
    expect(s.files.lock).toBe('owner')
    expect(s.doc.world.boards).toHaveLength(edited.boards.length)
    expect(s.files.savedRev).not.toBe(s.doc.rev)
    lockA.close()
  })

  it('the rename hint follows the latest downloaded file name while it is showing (bb-9)', async () => {
    const store = createAppStore()
    await opened(store)
    store.getState().files.newWorld({ name: 'DEMO' })
    await store.getState().files.saveAs({ name: 'DEMO', destination: 'download', mode: 'clean' })
    const hint = () => store.getState().view.toasts.filter((t) => t.id === RENAME_HINT_TOAST_ID)
    expect(hint()).toHaveLength(1)
    expect(hint()[0].message).toMatch(/'DEMO \(1\)\.ZZT', rename it to DEMO\.ZZT/)
    await store.getState().files.saveAs({ name: 'QADEMO2', destination: 'download', mode: 'clean' })
    expect(hint()).toHaveLength(1)
    expect(hint()[0].message).toMatch(/'QADEMO2 \(1\)\.ZZT', rename it to QADEMO2\.ZZT/)
    // Dismissed: later downloads do not bring it back.
    store.getState().view.dismissToast(RENAME_HINT_TOAST_ID)
    await store.getState().files.saveAs({ name: 'THIRD', destination: 'download', mode: 'clean' })
    expect(hint()).toHaveLength(0)
  })
})

describe('files slice: crash recovery and live tabs (st-12, bb-1)', () => {
  async function crashedWorld(kv: MemoryKv, storage: ReturnType<typeof memoryStorage>) {
    const s1 = createAppStore()
    const t1 = startTestPersistence(s1, { kv, storage, tabId: 'old', now: () => 1000 })
    await t1.runtime.ready
    s1.getState().files.newWorld({ name: 'LIVE' })
    await s1.getState().files.save()
    addBoard(s1, 'Late')
    await t1.runtime.autosave.flush()
    await settle(10)
    const key = s1.getState().files.currentKey!
    new SessionTracker(storage, 'old', () => 1000).setWorld(key)
    stopPersistence()
    return key
  }

  it('a world still open in a live (throttled) tab is not offered for recovery', async () => {
    const kv = new MemoryKv()
    const storage = memoryStorage()
    const key = await crashedWorld(kv, storage)
    const hub = createChannelHub()
    const { TabLock } = await import('../persistence/tabLock')
    const alive = new TabLock({ tabId: 'old', channel: hub, onChange: () => {} })
    alive.claim(key)
    const s2 = createAppStore()
    const t2 = startTestPersistence(s2, { kv, storage, hub, tabId: 'new', now: () => 1_000_000, probeMs: 50 })
    await t2.runtime.ready
    expect(s2.getState().files.recovery).toBeNull()
    alive.close()
  })

  it('a crash followed by a reload within seconds is reported at once, and never again later (r3-6)', async () => {
    const kv = new MemoryKv()
    const storage = memoryStorage()
    // Session 1 crashes at t=1000 with unsaved changes ("Aw, Snap").
    const key = await crashedWorld(kv, storage)
    // Reload 5 s later (a new tab id): the old tab doesn't answer, so the card shows now.
    const hub = createChannelHub()
    const s2 = createAppStore()
    const t2 = startTestPersistence(s2, { kv, storage, hub, tabId: 'reloaded', now: () => 6000, probeMs: 20 })
    await t2.runtime.ready
    expect(s2.getState().files.recovery?.key).toBe(key)
    expect(storage.getItem('zgc.session.old')).toBeNull()
    // The user continues and works on; a later startup with nobody on the world sees no old record.
    await s2.getState().files.recover()
    await t2.runtime.detach()
    t2.runtime.session?.markClean()
    stopPersistence()
    const s3 = createAppStore()
    const t3 = startTestPersistence(s3, { kv, storage, hub, tabId: 'next-day', now: () => 100_000_000, probeMs: 20 })
    await t3.runtime.ready
    expect(s3.getState().files.recovery).toBeNull()
  })

  it('a recent record whose tab is still alive is neither reported nor forgotten (r3-6)', async () => {
    const kv = new MemoryKv()
    const storage = memoryStorage()
    const key = await crashedWorld(kv, storage)
    const hub = createChannelHub()
    const { TabLock } = await import('../persistence/tabLock')
    // The 'old' tab is alive after all (busy, then answering), on Home.
    const alive = new TabLock({ tabId: 'old', channel: hub, onChange: () => {} })
    const s2 = createAppStore()
    const t2 = startTestPersistence(s2, { kv, storage, hub, tabId: 'second', now: () => 6000, probeMs: 50 })
    await t2.runtime.ready
    expect(s2.getState().files.recovery).toBeNull()
    expect(storage.getItem('zgc.session.old')).not.toBeNull()
    expect(key).toBeTruthy()
    alive.close()
  })

  it('Discard never overwrites a world another live tab has open', async () => {
    const kv = new MemoryKv()
    const storage = memoryStorage()
    const key = await crashedWorld(kv, storage)
    const hub = createChannelHub()
    const s2 = createAppStore()
    const t2 = startTestPersistence(s2, { kv, storage, hub, tabId: 'new', now: () => 1_000_000, probeMs: 50 })
    await t2.runtime.ready
    expect(s2.getState().files.recovery?.key).toBe(key)
    const { TabLock } = await import('../persistence/tabLock')
    const alive = new TabLock({ tabId: 'other', channel: hub, onChange: () => {} })
    alive.claim(key)
    await s2.getState().files.discardRecovery()
    expect(s2.getState().view.toasts.at(-1)?.message).toMatch(/open in another tab, so nothing was discarded/)
    expect((await (await t2.runtime.repo())!.loadDoc(key))?.world.boards).toHaveLength(3)
    alive.close()
  })
})

describe('files slice: read-only tabs and deferred downloads (r3-5, r3-8, r3-9)', () => {
  const LOCKED = 'Read-only: this world is open in another tab · choose "Edit here instead" to edit it here'

  it("a sticky 'Download instead' clicked after opening another world only downloads: the open world is not marked saved, renamed or snapshotted", async () => {
    const store = createAppStore()
    const { runtime } = await opened(store)
    store.getState().files.newWorld({ name: 'AAA' })
    store.setState((s) => ({ files: { ...s.files, handle: fakeHandle('AAA.ZZT', { fail: 'disk is full' }) } }))
    expect((await store.getState().files.save()).status).toBe('failed')
    const action = store.getState().view.toasts.at(-1)?.actions?.[0]
    expect(action?.label).toBe('Download instead')
    store.getState().files.newWorld({ name: 'BBB' })
    await settle(10)
    const keyB = store.getState().files.currentKey!
    const repo = (await runtime.repo())!
    const snapsBefore = (await repo.listSnapshots(keyB)).length
    action?.run?.()
    expect(downloadBytes).toHaveBeenCalledTimes(1)
    expect(vi.mocked(downloadBytes).mock.calls[0][1]).toBe('AAA.ZZT')
    await settle(10)
    const s = store.getState()
    expect(name(store)).toBe('BBB')
    expect(s.doc.meta.origin.fileName).toBeNull()
    expect(s.files.savedRev).toBeNull()
    expect(s.files.savedAt).toBeNull()
    expect(s.files.savedWorld).toBeNull()
    expect(await repo.listSnapshots(keyB)).toHaveLength(snapsBefore)
    expect(await repo.lastSavedSnapshot(keyB)).toBeNull()
    expect(s.view.toasts.at(-1)?.message).toMatch(/^Downloaded AAA\.ZZT · /)
  })

  it("a failed Save as whose 'Download instead' is clicked in another world never renames that world", async () => {
    const store = createAppStore()
    await opened(store)
    store.getState().files.newWorld({ name: 'AAA' })
    const handle = fakeHandle('NEWNAME.ZZT', { fail: 'disk is full' })
    vi.stubGlobal('window', { showSaveFilePicker: async () => handle })
    try {
      expect((await store.getState().files.saveAs({ name: 'NEWNAME', destination: 'picker', mode: 'clean' })).status).toBe('failed')
    } finally {
      vi.unstubAllGlobals()
    }
    const action = store.getState().view.toasts.at(-1)?.actions?.[0]
    expect(action?.label).toBe('Download instead')
    store.getState().files.newWorld({ name: 'BBB' })
    action?.run?.()
    expect(vi.mocked(downloadBytes).mock.calls.at(-1)?.[1]).toBe('NEWNAME.ZZT')
    expect(name(store)).toBe('BBB')
    expect(store.getState().history.past.some((e) => e.label === 'Rename world')).toBe(false)
  })

  it("'Download instead' after the tab became read-only downloads but records no save", async () => {
    const store = createAppStore()
    await opened(store)
    store.getState().files.newWorld({ name: 'castle' })
    store.setState((s) => ({ files: { ...s.files, handle: fakeHandle('CASTLE.ZZT', { fail: 'disk is full' }) } }))
    await store.getState().files.save()
    const action = store.getState().view.toasts.at(-1)?.actions?.[0]
    store.setState((s) => ({ files: { ...s.files, lock: 'readonly' } }))
    action?.run?.()
    expect(downloadBytes).toHaveBeenCalledTimes(1)
    expect(store.getState().files.savedRev).toBeNull()
    expect(store.getState().doc.meta.origin.fileName).toBeNull()
  })

  it("the export gate's retry and 'Export anyway' write nothing once another tab holds the world (r3-9)", async () => {
    const store = createAppStore()
    const { runtime } = await opened(store)
    store.getState().files.newWorld({ name: 'BROKEN' })
    store.getState().doc.apply('Break', (w) => ({ ...w, boards: [w.boards[0], { ...w.boards[1], stats: [] }] }))
    await settle(10)
    const key = store.getState().files.currentKey!
    const repo = (await runtime.repo())!
    const snapsBefore = (await repo.listSnapshots(key)).length
    expect((await store.getState().files.save()).status).toBe('blocked')
    const gate = store.getState().view.dialogs.at(-1)
    expect(gate?.kind).toBe('exportGate')
    // Another tab chose "Edit here instead" while the gate was open.
    store.setState((s) => ({ files: { ...s.files, lock: 'readonly' } }))
    const retry = gate?.props?.retry as () => void
    const exportAnyway = gate?.props?.exportAnyway as () => void
    retry()
    exportAnyway()
    await settle(10)
    expect(downloadBytes).not.toHaveBeenCalled()
    const s = store.getState()
    expect(s.files.savedRev).toBeNull()
    expect(s.files.savedAt).toBeNull()
    expect(s.view.toasts.at(-1)?.message).toMatch(/BROKEN is open in another tab, so this tab can't save it/)
    expect(await repo.listSnapshots(key)).toHaveLength(snapsBefore)
  })

  it('Import board and Version history › Restore here are refused in a read-only tab, never reported as done (r3-8)', async () => {
    const store = createAppStore()
    await opened(store)
    store.getState().files.newWorld({ name: 'HIST' })
    await settle()
    await store.getState().files.snapshotNow('Manual')
    await store.getState().files.refreshSnapshots()
    const snap = store.getState().files.snapshots[0]
    addBoard(store, 'Extra')
    store.setState((s) => ({ files: { ...s.files, lock: 'readonly' } }))
    const world = store.getState().doc.world
    const board = store.getState().editor.boardIndex
    const toastsBefore = store.getState().view.toasts.length

    const brd = serializeBrd(createBoard('Cave'), 'clean')
    await store.getState().files.importBrd(new File([brd.slice()], 'CAVE.BRD'), 'add')
    await store.getState().files.restoreSnapshot(snap.id, 'here')
    const s = store.getState()
    expect(s.doc.world).toBe(world)
    expect(s.editor.boardIndex).toBe(board)
    expect(s.view.toasts.slice(toastsBefore).some((t) => /Imported|Restored/.test(t.message))).toBe(false)
    expect(s.view.hud?.text).toBe(LOCKED)
  })
})

describe('files slice: storage full and Home (ba-1)', () => {
  it('leaving for Home while autosave fails keeps the document: Continue resumes it with its changes and undo history', async () => {
    const store = createAppStore()
    const { runtime, kv } = await opened(store)
    store.getState().files.newWorld({ name: 'BAQUOTA' })
    await runtime.autosave.flush()
    await settle(10)
    const key = store.getState().files.currentKey!
    kv.failWritesWith = new DOMException('full', 'QuotaExceededError')
    addBoard(store, 'Unstored edit')
    await runtime.autosave.flush()
    await settle(10)
    expect(store.getState().files.autosave.state).toBe('error')
    expect(store.getState().files.notices.some((n) => n.kind === 'storageFull')).toBe(true)
    const edited = store.getState().doc.world

    // app.home / the app mark: the runtime detaches (its flush fails again).
    store.getState().view.setScreen('home')
    await settle(10)
    let f = store.getState().files
    expect(f.currentKey).toBeNull()
    expect(f.lastKey).toBe(key)
    expect(f.unstoredKey).toBe(key)
    expect(f.notices.some((n) => n.kind === 'storageFull')).toBe(true)

    // Continue: the document in memory comes back, not the older stored copy.
    await store.getState().files.openRecent(key)
    await settle(10)
    const s = store.getState()
    expect(s.view.screen).toBe('editor')
    expect(s.files.currentKey).toBe(key)
    expect(s.files.unstoredKey).toBeNull()
    expect(s.doc.world).toBe(edited)
    expect(s.history.past.at(-1)?.label).toBe('Unstored edit')
    expect(s.view.toasts.at(-1)?.message).toMatch(/BAQUOTA is back with every change, but browser storage is still full/)

    // Space freed: the next write stores the resumed changes.
    kv.failWritesWith = null
    await runtime.autosave.writeNow()
    await settle(10)
    const repo = (await runtime.repo())!
    expect((await repo.loadDoc(key))?.world.boards).toHaveLength(edited.boards.length)
    expect(store.getState().files.notices.some((n) => n.kind === 'storageFull')).toBe(false)
  })

  it('a world left with everything stored still reopens from storage, and loading another world forgets the unstored one', async () => {
    const store = createAppStore()
    const { runtime, kv } = await opened(store)
    store.getState().files.newWorld({ name: 'STORED' })
    addBoard(store)
    await runtime.autosave.flush()
    await settle(10)
    store.getState().view.setScreen('home')
    await settle(10)
    expect(store.getState().files.unstoredKey).toBeNull()

    store.getState().files.newWorld({ name: 'LOST' })
    await settle(10)
    kv.failWritesWith = new DOMException('full', 'QuotaExceededError')
    addBoard(store)
    store.getState().view.setScreen('home')
    await settle(10)
    expect(store.getState().files.unstoredKey).not.toBeNull()
    store.getState().files.newWorld({ name: 'OTHER' })
    expect(store.getState().files.unstoredKey).toBeNull()
  })
})
