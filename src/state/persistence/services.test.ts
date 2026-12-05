import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBoard } from '../../core/create'
import type { World } from '../../core/model'
import { bstrToUnicode } from '../../core/cp437'
import { createAppStore } from '../store'
import { createDefaultMeta } from '../slices/doc'
import { MemoryKv } from './kv'
import { WorldRepository, summarize } from './repository'
import { buildNewWorld } from './templates'
import { SESSION_PREFIX, SessionTracker, collectCrashedSessions, readLastWorld } from './session'
import { TabLock, createChannelHub } from './tabLock'
import type { LockState } from './tabLock'
import { AutosaveService } from './autosave'
import { memoryStorage, settle } from './testUtils'

function summaryOf(id: string, world: World, editedAt: number, unsaved = true) {
  return summarize({ id, world, fileName: null, editedAt, savedAt: null, source: 'browser', unsaved, saveMode: 'clean' })
}

describe('WorldRepository', () => {
  it('stores worlds, lists them newest first and deletes everything of a world', async () => {
    const repo = new WorldRepository(new MemoryKv())
    const a = buildNewWorld({ name: 'ALPHA' })
    const b = buildNewWorld({ name: 'BETA' })
    await repo.saveDoc('a', { world: a, meta: createDefaultMeta(), summary: summaryOf('a', a, 100) })
    await repo.saveDoc('b', { world: b, meta: createDefaultMeta(), summary: summaryOf('b', b, 200) })
    const list = await repo.listSummaries()
    expect(list.map((s) => s.name)).toEqual(['BETA', 'ALPHA'])
    expect(list[0].thumb?.width).toBe(60)
    expect(list[0].boardCount).toBe(2)
    expect(list[0].sizeBytes).toBeGreaterThan(512)
    const doc = await repo.loadDoc('a')
    expect(doc && bstrToUnicode(doc.world.info.name)).toBe('ALPHA')
    await repo.addSnapshot('a', a, 'Autosave', { at: 1 })
    await repo.deleteWorld('a')
    expect(await repo.loadDoc('a')).toBeNull()
    expect(await repo.listSnapshots('a')).toEqual([])
    expect((await repo.listSummaries()).map((s) => s.id)).toEqual(['b'])
  })

  it('keeps a ring of snapshots, always keeping the newest saved-to-file one', async () => {
    const repo = new WorldRepository(new MemoryKv(), { snapshotsKept: () => 3 })
    const w = buildNewWorld({ name: 'RING' })
    await repo.addSnapshot('k', w, 'Saved RING.ZZT', { at: 10, savedToFile: true })
    for (let t = 20; t <= 60; t += 10) await repo.addSnapshot('k', w, `Auto ${t}`, { at: t })
    const list = await repo.listSnapshots('k')
    expect(list).toHaveLength(3)
    expect(list.map((s) => s.reason)).toEqual(['Auto 60', 'Auto 50', 'Saved RING.ZZT'])
    expect((await repo.lastSavedSnapshot('k'))?.at).toBe(10)
    expect(await repo.getSnapshotWorld(list[0].id)).not.toBeNull()
    // Same timestamp twice: distinct ids.
    await repo.addSnapshot('k', w, 'Twin', { at: 60 })
    expect(new Set((await repo.listSnapshots('k')).map((s) => s.id)).size).toBe(3)
  })
})

describe('crash detection (§15.5)', () => {
  it('finds tabs that stopped without a clean exit, once', () => {
    const storage = memoryStorage()
    const crashed = new SessionTracker(storage, 'tab-a', () => 1000)
    crashed.setWorld('world-1')
    const clean = new SessionTracker(storage, 'tab-b', () => 1000)
    clean.setWorld('world-2')
    clean.markClean()
    const alive = new SessionTracker(storage, 'tab-c', () => 99_000)
    alive.setWorld('world-3')
    expect(collectCrashedSessions(storage, 100_000)).toEqual([{ key: 'world-1', beat: 1000 }])
    // Reported records are removed; the live tab stays.
    expect([...storage.data.keys()].filter((k) => k.startsWith(SESSION_PREFIX))).toEqual([`${SESSION_PREFIX}tab-c`])
    expect(collectCrashedSessions(storage, 100_000)).toEqual([])
    expect(readLastWorld(storage)).toBe('world-3')
  })
})

describe('TabLock (§15.3 multi-tab)', () => {
  it('makes a second tab read-only and lets it take the lock after the first flushed', async () => {
    const hub = createChannelHub()
    const states: Record<string, LockState> = {}
    let flushed = 0
    let t = 0
    const now = () => ++t
    const a = new TabLock({ tabId: 'a', channel: hub, now, onChange: (_, s) => (states.a = s), beforeYield: async () => void flushed++ })
    const b = new TabLock({ tabId: 'b', channel: hub, now, onChange: (_, s) => (states.b = s) })
    a.claim('w')
    await settle()
    b.claim('w')
    await settle()
    expect(states).toEqual({ a: 'owner', b: 'readonly' })
    await b.take()
    expect(flushed).toBe(1)
    expect(states).toEqual({ a: 'readonly', b: 'owner' })
    a.close()
    b.close()
  })

  it('resolves simultaneous claims in favour of the older one', async () => {
    const hub = createChannelHub()
    const states: Record<string, LockState> = {}
    const a = new TabLock({ tabId: 'a', channel: hub, now: () => 5, onChange: (_, s) => (states.a = s) })
    const b = new TabLock({ tabId: 'b', channel: hub, now: () => 5, onChange: (_, s) => (states.b = s) })
    a.claim('w')
    b.claim('w')
    await settle()
    expect(states).toEqual({ a: 'owner', b: 'readonly' })
  })

  it('different worlds never conflict', async () => {
    const hub = createChannelHub()
    const states: Record<string, LockState> = {}
    const a = new TabLock({ tabId: 'a', channel: hub, onChange: (_, s) => (states.a = s) })
    const b = new TabLock({ tabId: 'b', channel: hub, onChange: (_, s) => (states.b = s) })
    a.claim('w1')
    b.claim('w2')
    await settle()
    expect(states).toEqual({ a: 'owner', b: 'owner' })
  })
})

describe('AutosaveService (§15.5)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  function setup(kv = new MemoryKv()) {
    const store = createAppStore()
    const repo = new WorldRepository(kv)
    const world = buildNewWorld({ name: 'AUTO' })
    store.getState().doc.loadWorld(world, undefined, { fileName: null, mode: 'clean' })
    store.setState((s) => ({ files: { ...s.files, currentKey: 'k' } }))
    const svc = new AutosaveService(store, async () => repo)
    svc.start()
    svc.attach('k', null)
    return { store, repo, svc, kv }
  }

  const addBoard = (w: World): World => ({ ...w, boards: [...w.boards, createBoard('More')] })

  it('writes 800 ms after a change, reporting pending → idle', async () => {
    const { store, repo, svc } = setup()
    store.getState().doc.apply('Add board', addBoard)
    expect(store.getState().files.autosave.state).toBe('pending')
    await vi.advanceTimersByTimeAsync(799)
    expect(await repo.loadDoc('k')).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    await svc.flush()
    const doc = await repo.loadDoc('k')
    expect(doc?.world.boards).toHaveLength(3)
    expect(store.getState().files.autosave.state).toBe('idle')
    expect(store.getState().files.autosave.at).not.toBeNull()
    svc.stop()
  })

  it('writes at least every 5 s during continuous editing', async () => {
    const { store, repo, svc } = setup()
    for (let i = 0; i < 12; i++) {
      store.getState().doc.apply(`Edit ${i}`, addBoard)
      await vi.advanceTimersByTimeAsync(500)
    }
    // 6 s of edits 500 ms apart: the debounce alone would never fire.
    const doc = await repo.loadDoc('k')
    expect(doc).not.toBeNull()
    svc.stop()
  })

  it('stores the transaction base while a float is lifted', async () => {
    const { store, repo, svc } = setup()
    store.getState().doc.apply('Edit', addBoard)
    const base = store.getState().doc.world
    store.getState().doc.begin('Move')
    store.getState().doc.update(addBoard)
    store.setState((s) => ({ editor: { ...s.editor, float: { clip: { w: 1, h: 1 }, x: 1, y: 1, origin: 'move', boardIndex: 1, skipEmpty: false, underMode: 'keep', clipped: 0 } } }))
    await svc.flush()
    const doc = await repo.loadDoc('k')
    expect(doc?.world).toBe(base)
    svc.stop()
  })

  it('snapshots the world before destructive operations', async () => {
    const { store, repo, svc } = setup()
    const before = store.getState().doc.world
    store.getState().doc.apply('Delete board 1', (w) => ({ ...w, boards: [w.boards[0]] }))
    await vi.advanceTimersByTimeAsync(0)
    await svc.flush()
    const snaps = await repo.listSnapshots('k')
    expect(snaps.map((s) => s.reason)).toEqual(['Before Delete board 1'])
    expect((await repo.getSnapshotWorld(snaps[0].id))?.boards).toHaveLength(before.boards.length)
    svc.stop()
  })

  it('takes a snapshot after 5 minutes of editing', async () => {
    const { store, repo, svc } = setup()
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000)
    store.getState().doc.apply('Edit', addBoard)
    await svc.flush()
    await svc.flush()
    expect((await repo.listSnapshots('k')).map((s) => s.reason)).toEqual(['Autosave (every 5 minutes of editing)'])
    svc.stop()
  })

  it('reports a full disk and retries with the next change', async () => {
    const kv = new MemoryKv()
    const { store, repo, svc } = setup(kv)
    const errors: boolean[] = []
    svc.subscribe((e) => {
      if (e.type === 'error') errors.push(e.quota)
    })
    kv.failWritesWith = new DOMException('full', 'QuotaExceededError')
    store.getState().doc.apply('Edit', addBoard)
    await svc.flush()
    expect(errors).toEqual([true])
    expect(store.getState().files.autosave.state).toBe('error')
    kv.failWritesWith = null
    await svc.flush()
    store.getState().doc.apply('Edit 2', addBoard)
    await svc.flush()
    expect((await repo.loadDoc('k'))?.world.boards).toHaveLength(4)
    svc.stop()
  })

  it('never writes from a read-only tab', async () => {
    const { store, repo, svc } = setup()
    store.setState((s) => ({ files: { ...s.files, lock: 'readonly' } }))
    store.getState().doc.apply('Edit', addBoard)
    await vi.advanceTimersByTimeAsync(6000)
    await svc.flush()
    expect(await repo.loadDoc('k')).toBeNull()
    svc.stop()
  })
})
