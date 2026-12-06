/**
 * Stat identity across storage (BUILD-PLAN §7.3): ids live on the World the
 * autosave stores (a structured clone, like IndexedDB), so ignores keep
 * attaching after a reload, a lock takeover and a version restore; keys
 * stored before identities existed are converted exactly on the first load;
 * the first write after that load stores world and meta together, so a
 * later meta-only write never pairs identity keys with an id-less world.
 */

import { afterEach, describe, expect, it } from 'vitest'
import type { World } from '../../core/model'
import { tileIndex } from '../../core/model'
import { E } from '../../core/elements'
import { parseWorld } from '../../core/format'
import { eraseTile, setStatCode, statAt } from '../../core/ops'
import { withStat, withTile } from '../testUtils'
import type { UiDiagnostic } from '../types'
import { createAppStore } from '../store'
import type { AppStore } from '../store'
import { createDefaultMeta } from '../slices/doc'
import { stopPersistence } from './runtime'
import { MemoryKv } from './kv'
import type { KvOp } from './kv'
import { summarize } from './repository'
import { demoBytes, settle, startTestPersistence } from './testUtils'
import { createChannelHub } from './tabLock'
import { DEFAULT_PROBLEMS_FILTER, buildProblemsModel, hashString, lineHash, lineSuppressedDiagnostics, parkedIgnoreDiagnostics, programOwner, suppressionKey } from '../validation'
import { lastSeen, worldWithoutIdentity } from '../identity'
import { addNewBoard, deleteBoardAt } from '../../ui/boards/boardOps'

afterEach(() => stopPersistence())

/** Like IndexedDB: values are structured clones (MemoryKv alone stores references). */
class CloneKv extends MemoryKv {
  override batch(ops: readonly KvOp[]): Promise<void> {
    return super.batch(ops.map((op) => (op.type === 'put' ? { ...op, value: structuredClone(op.value) } : op)))
  }
}

const SEND = '#send nowhere'
const CODE = `@idler\r#end\r${SEND}\r${SEND}\r@second\r`

function demoWithIdler(): World {
  const w = parseWorld(demoBytes()).world
  const boards = w.boards.slice()
  boards[11] = setStatCode(boards[11]!, 5, CODE)
  return { ...w, boards }
}

const ALL = { blocker: true, error: true, warning: true, tidy: true, info: true, style: true } as const

async function lintState(store: AppStore): Promise<{ shown: number; ignored: number; parked: number }> {
  await store.getState().validation.validateNow()
  const s = store.getState()
  const parked = parkedIgnoreDiagnostics(s.doc.world, s.doc.meta.ignoredDiagnostics, s.doc.meta.suppressions)
  const hidden = [...lineSuppressedDiagnostics(s.doc.world, s.doc.meta.suppressions), ...parked]
  const m = buildProblemsModel(s.validation, { ...DEFAULT_PROBLEMS_FILTER, scope: 'all', levels: ALL }, { boardIndex: 0, expert: true, ignored: s.doc.meta.ignoredDiagnostics, world: s.doc.world, hidden })
  const mine = (rule: string): boolean => rule === 'L65' || rule === 'L10'
  return {
    shown: m.flat.filter((d) => mine(d.rule) && d.location.board === 11).length,
    ignored: m.ignored.filter((d) => mine(d.rule) && !d.parked).length,
    parked: parked.length,
  }
}

let flushers: Array<() => Promise<void>> = []

async function boot(kv: MemoryKv, hub = createChannelHub(), tabId = 'a'): Promise<AppStore> {
  const store = createAppStore()
  const t = startTestPersistence(store, { kv, hub, tabId })
  await t.runtime.ready
  flushers = [() => t.runtime.autosave.flush()]
  return store
}

async function flush(): Promise<void> {
  for (const f of flushers) await f()
  await settle(10)
}

describe('stat identity in browser storage', () => {
  it('ignores keep attaching after a reload (ids persist with the stored world)', async () => {
    const kv = new CloneKv()
    const hub = createChannelHub()
    const a = await boot(kv, hub)
    await a.getState().files.open({ name: 'DEMO.ZZT', data: demoBytes() })
    a.getState().doc.apply('Code', (w) => ({ ...w, boards: w.boards.map((b, i) => (i === 11 ? setStatCode(b, 5, CODE) : b)) }))
    await a.getState().validation.validateNow()
    const l65 = a.getState().validation.oop['11:5']?.find((d) => d.rule === 'L65')?.id ?? ''
    a.getState().validation.ignore(l65)
    const owner = programOwner(a.getState().doc.world, 11, 5)
    a.getState().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey(owner.key, 'L10', '@second')] }))
    expect(await lintState(a)).toEqual({ shown: 0, ignored: 3, parked: 0 })
    const key = a.getState().files.currentKey!
    await flush()
    stopPersistence()

    const b = await boot(kv, hub, 'b')
    await b.getState().files.openRecent(key)
    expect(b.getState().doc.meta.ignoredDiagnostics).toEqual(a.getState().doc.meta.ignoredDiagnostics)
    expect(b.getState().doc.world.boards[11]?.stats[5]?.pid).toBe(a.getState().doc.world.boards[11]?.stats[5]?.pid)
    expect(await lintState(b)).toEqual({ shown: 0, ignored: 3, parked: 0 })
  })

  it('legacy keys of a stored world are converted exactly on its first load; a meta-only write then stores world and meta together, so the next reload still matches', async () => {
    const kv = new CloneKv()
    const hub = createChannelHub()
    await boot(kv, hub)
    const legacyWorld = demoWithIdler()
    const h = hashString(SEND)
    const legacyMeta = {
      ...createDefaultMeta({ fileName: 'DEMO.ZZT', mode: 'preserve' }),
      ignoredDiagnostics: [
        `o|L65|11|5|50,21|${h}`,
        `o|L65|11|5|50,21|${h}#2`,
        // Parked by Stage 5 (its program was cut and never pasted): becomes an orphan, listed as no longer in the world.
        `o|L65|11|@19,13~abc123~6|19,13|${h}`,
        // A board finding: positional, kept as it is.
        'v|P-EXIT-2|warn|11|-|-,-|zzz',
      ],
      suppressions: [`oop:11:5:L10:${lineHash('@second')}`],
    }
    const repo = await (startTestPersistence(createAppStore(), { kv, hub, tabId: 'writer' }).runtime.repo())
    const key = 'legacy-world'
    await repo!.saveDoc(key, {
      world: legacyWorld,
      meta: legacyMeta,
      summary: summarize({ id: key, world: legacyWorld, fileName: 'DEMO.ZZT', editedAt: 1, savedAt: null, source: 'browser', unsaved: true, saveMode: 'preserve' }),
    })
    stopPersistence()

    const b = await boot(kv, hub, 'b')
    await b.getState().files.openRecent(key)
    const s = b.getState()
    const pid = s.doc.world.boards[11]?.stats[5]?.pid
    expect(pid).toBeDefined()
    expect(s.doc.meta.ignoredDiagnostics.slice(0, 2)).toEqual([`o|L65|p${pid}|${h}`, `o|L65|p${pid}|${h}#2`])
    expect(s.doc.meta.ignoredDiagnostics[2]).toMatch(new RegExp(`^o\\|L65\\|p[0-9a-z.]+\\|${h}$`))
    expect(s.doc.meta.ignoredDiagnostics[2]).not.toContain(String(pid))
    expect(s.doc.meta.ignoredDiagnostics[3]).toBe('v|P-EXIT-2|warn|11|-|-,-|zzz')
    expect(s.doc.meta.suppressions).toEqual([`oop:p${pid}:L10:${lineHash('@second')}`])
    expect(await lintState(b)).toEqual({ shown: 0, ignored: 3, parked: 1 })
    // A meta-only change: the first write after the load stores the minted world with it.
    b.getState().doc.setMeta((m) => ({ ...m, favourites: [1] }))
    await flush()
    const stored = await repo!.loadDoc(key)
    expect(stored?.world.boards[11]?.stats[5]?.pid).toBe(pid)
    expect(stored?.meta.ignoredDiagnostics).toEqual(s.doc.meta.ignoredDiagnostics)
    stopPersistence()

    const c = await boot(kv, hub, 'c')
    await c.getState().files.openRecent(key)
    expect(c.getState().doc.meta.ignoredDiagnostics).toEqual(s.doc.meta.ignoredDiagnostics)
    expect(await lintState(c)).toEqual({ shown: 0, ignored: 3, parked: 1 })
    // Migration is idempotent.
    expect(c.getState().doc.world.boards[11]?.stats[5]?.pid).toBe(pid)
  })

  it('version restore puts back the programs of that version with their identities: their ignores attach; undo of the restore too', async () => {
    const kv = new CloneKv()
    const a = await boot(kv)
    await a.getState().files.open({ name: 'DEMO.ZZT', data: demoBytes() })
    a.getState().doc.apply('Code', (w) => ({ ...w, boards: w.boards.map((b, i) => (i === 11 ? setStatCode(b, 5, CODE) : b)) }))
    await a.getState().validation.validateNow()
    a.getState().validation.ignore(a.getState().validation.oop['11:5']?.find((d) => d.rule === 'L65')?.id ?? '')
    await a.getState().files.snapshotNow('Manual')
    await settle(10)
    const snap = a.getState().files.snapshots[0]!
    // Erase @idler: its ignore waits.
    a.getState().doc.apply('Erase', (w) => ({ ...w, boards: w.boards.map((b, i) => (i === 11 ? { ...b, stats: b.stats.filter((_, k) => k !== 5) } : b)) }))
    expect((await lintState(a)).parked).toBe(1)
    await a.getState().files.restoreSnapshot(snap.id, 'here')
    expect(await lintState(a)).toMatchObject({ ignored: 2, parked: 0 })
    a.getState().history.undo()
    expect((await lintState(a)).parked).toBe(1)
    a.getState().history.redo()
    // As a new world: the same programs, the same ignores.
    await a.getState().files.restoreSnapshot(snap.id, 'new')
    expect(await lintState(a)).toMatchObject({ ignored: 2, parked: 0 })
  })

  it('Delete board parks the ignores of its programs: restoring a version from before the delete brings them back attached (vb0-3)', async () => {
    const kv = new CloneKv()
    const a = await boot(kv)
    await a.getState().files.open({ name: 'DEMO.ZZT', data: demoBytes() })
    a.getState().doc.apply('Code', (w) => ({ ...w, boards: w.boards.map((b, i) => (i === 11 ? setStatCode(b, 5, CODE) : b)) }))
    await a.getState().validation.validateNow()
    a.getState().validation.ignore(a.getState().validation.oop['11:5']?.find((d) => d.rule === 'L65')?.id ?? '')
    const entries = a.getState().doc.meta.ignoredDiagnostics
    const before = await lintState(a)
    expect(before).toEqual({ shown: 1, ignored: 2, parked: 0 }) // L10 is not ignored
    await a.getState().files.snapshotNow('Manual')
    await settle(10)
    const snap = a.getState().files.snapshots[0]!
    expect(deleteBoardAt(a.getState, 11).ok).toBe(true)
    // Parked, not dropped.
    expect(a.getState().doc.meta.ignoredDiagnostics).toEqual(entries)
    expect((await lintState(a)).parked).toBe(1)
    await a.getState().files.restoreSnapshot(snap.id, 'here')
    expect(a.getState().doc.meta.ignoredDiagnostics).toEqual(entries)
    expect(await lintState(a)).toEqual(before)
  })

  it('Restore here replaces the world: a "no longer in the world" row last seen before it names no board (c2-1); Undo of the restore names it again, and Redo not', async () => {
    const kv = new CloneKv()
    const a = await boot(kv)
    await a.getState().files.open({ name: 'DEMO.ZZT', data: demoBytes() })
    await a.getState().files.snapshotNow('Manual')
    await settle(10)
    const snap = a.getState().files.snapshots[0]!
    // A board inserted after the title screen: DEMO's board 11 is board 12 now. A new object on it (not in the version).
    expect(addNewBoard(a.getState, { after: 0 }).ok).toBe(true)
    const b12 = a.getState().doc.world.boards[12]!
    const free = Array.from({ length: 60 }, (_, i) => i + 1).find((x) => statAt(b12, x, 10) < 0 && b12.elements[tileIndex(x, 10)] === E.EMPTY)!
    a.getState().doc.apply('Place', (w) => withStat(withTile(w, 12, free, 10, E.OBJECT, 0x0f), 12, { x: free, y: 10, code: `@new\r${SEND}\r` }))
    await a.getState().validation.validateNow()
    const at = statAt(a.getState().doc.world.boards[12]!, free, 10)
    a.getState().validation.ignore(a.getState().validation.oop[`12:${at}`]?.find((d) => d.rule === 'L65')?.id ?? '')
    a.getState().doc.apply('Erase', (w) => ({ ...w, boards: w.boards.map((b, i) => (i === 12 ? eraseTile(b, free, 10).board : b)) }))
    const rows = (): Array<[UiDiagnostic['location'], string | undefined]> => {
      const s = a.getState()
      return parkedIgnoreDiagnostics(s.doc.world, s.doc.meta.ignoredDiagnostics, s.doc.meta.suppressions, { lastSeen: (f) => lastSeen(s.history, f, s.doc.world) }).map((d) => [d.location, d.parkedDeletedBoard])
    }
    expect(rows()).toEqual([[{ board: 12, x: free, y: 10 }, undefined]])
    await a.getState().files.restoreSnapshot(snap.id, 'here')
    // The version's board 12 (if it has one) is another board: no location, and not "deleted".
    expect(rows()).toEqual([[{}, undefined]])
    a.getState().history.undo()
    expect(rows()).toEqual([[{ board: 12, x: free, y: 10 }, undefined]])
    a.getState().history.redo()
    expect(rows()).toEqual([[{}, undefined]])
  })

  it('stored worlds and snapshots hold the identities; the bytes written are those of the id-less world', async () => {
    const kv = new CloneKv()
    const a = await boot(kv)
    await a.getState().files.open({ name: 'DEMO.ZZT', data: demoBytes() })
    await settle(10)
    const world = a.getState().doc.world
    expect(world.boards[11]?.stats.slice(1).every((s) => typeof s.id === 'string')).toBe(true)
    expect(worldWithoutIdentity(world)).not.toBe(world)
  })
})
