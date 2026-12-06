/**
 * PlaytestHost (src/ui/playtest/host.ts) against a fake session: run
 * following, event mapping, hotkeys, saved-game collection on stop, driver
 * install/uninstall, StrictMode-style re-attach.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getPlaytestDriver } from '../../state/slices/playtest'
import type { AppStore } from '../../state/store'
import { storeWith, worldWithBoards } from '../../state/testUtils'
import { PlaytestHost, collectSavedGames } from './host'
import { FakeSession } from './testing'

const container = { querySelector: () => null } as unknown as HTMLElement

interface Rig {
  store: AppStore
  host: PlaytestHost
  sessions: FakeSession[]
  session(): FakeSession
  downloads: { name: string; bytes: Uint8Array }[]
}

function rig(): Rig {
  const store = storeWith(worldWithBoards(3))
  const sessions: FakeSession[] = []
  const downloads: Rig['downloads'] = []
  const host = new PlaytestHost({
    store,
    baseUrl: '/zzt-game-creator/',
    createSession: () => {
      const s = new FakeSession()
      sessions.push(s)
      return s
    },
    download: (name, bytes) => downloads.push({ name, bytes }),
  })
  return { store, host, sessions, session: () => sessions[sessions.length - 1], downloads }
}

let detachers: (() => void)[] = []

beforeEach(() => {
  vi.useFakeTimers({ now: 5_000_000 })
})

afterEach(() => {
  for (const d of detachers.splice(0)) d()
  vi.useRealTimers()
})

function attach(r: Rig): void {
  detachers.push(r.host.attach(container))
}

describe('PlaytestHost', () => {
  it('mounts a session with the base URL, installs itself as the driver and starts new runs', () => {
    const r = rig()
    attach(r)
    expect(r.session().mounted?.baseUrl).toBe('/zzt-game-creator/')
    expect(getPlaytestDriver()).toBe(r.host)
    r.store.getState().playtest.start('board')
    expect(r.session().starts).toHaveLength(1)
    expect(r.session().starts[0].stem).toBe('ZGCTEST')
  })

  it('starts a run that was requested before it attached', () => {
    const r = rig()
    r.store.getState().playtest.start('world')
    attach(r)
    expect(r.session().starts).toHaveLength(1)
  })

  it('maps session events to the slice for its own run only', () => {
    const r = rig()
    attach(r)
    r.store.getState().playtest.start('board')
    const s = r.session()
    s.emit('ready', { canInjectKeys: true, canReadScreen: true, runId: 99 })
    expect(r.store.getState().playtest.step).toBe('start')
    s.emit('ready', { canInjectKeys: true, canReadScreen: true })
    expect(r.store.getState().playtest.step).toBe('pressP')
    s.emit('started', { confirmed: true })
    expect(r.store.getState().playtest.status).toBe('running')
    s.emit('focusLost', {})
    expect(r.store.getState().playtest.focusLost).toBe(true)
    s.emit('focusGained', {})
    expect(r.store.getState().playtest.focusLost).toBe(false)
    // After ready, an error is a warning (the engine still runs).
    s.emit('error', { message: 'Key injection failed: x' })
    expect(r.store.getState().playtest.status).toBe('running')
    expect(r.store.getState().playtest.warning).toContain('Key injection failed')
  })

  it('an error before ZZT runs is fatal', () => {
    const r = rig()
    attach(r)
    r.store.getState().playtest.start('board')
    r.session().emit('error', { message: 'The playtest page did not load within 30 s.' })
    expect(r.store.getState().playtest.status).toBe('error')
    expect(r.store.getState().playtest.error).toContain('30 s')
  })

  it('hotkeys from the game: return stops, restart starts a fresh run', async () => {
    const r = rig()
    attach(r)
    r.store.getState().playtest.start('board')
    r.session().emit('hotkey', { action: 'restart' })
    expect(r.session().starts).toHaveLength(2)
    r.session().emit('hotkey', { action: 'return' })
    await vi.runAllTimersAsync()
    expect(r.store.getState().playtest.status).toBe('idle')
    expect(r.session().stops).toBeGreaterThan(0)
  })

  it('stop collects saved games, offers them as downloads, and returns to idle', async () => {
    const r = rig()
    attach(r)
    r.store.getState().playtest.start('board')
    const s = r.session()
    s.emit('ready', { canInjectKeys: true, canReadScreen: true })
    s.files = { 'ZZT.EXE': new Uint8Array(4), 'SAVED.SAV': new Uint8Array([1, 2, 3]) }
    r.store.getState().playtest.stop()
    expect(r.store.getState().playtest.stopping).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(r.store.getState().playtest.status).toBe('idle')
    expect(s.stops).toBe(1)
    const toast = r.store.getState().view.toasts.at(-1)
    expect(toast?.message).toContain('SAVED.SAV')
    expect(toast?.actions?.[0].label).toBe('Download SAVED.SAV')
    toast?.actions?.[0].run?.()
    expect(r.downloads).toEqual([{ name: 'SAVED.SAV', bytes: new Uint8Array([1, 2, 3]) }])
  })

  it('several saved games: the toast names them all, and each click downloads one, then offers the next (bb-3, r3-11)', async () => {
    const r = rig()
    attach(r)
    r.store.getState().playtest.start('board')
    const s = r.session()
    s.emit('ready', { canInjectKeys: true, canReadScreen: true })
    s.files = { 'A.SAV': new Uint8Array([1]), 'B.SAV': new Uint8Array([2]), 'C.SAV': new Uint8Array([3]) }
    r.store.getState().playtest.stop()
    await vi.advanceTimersByTimeAsync(0)
    const toast = r.store.getState().view.toasts.at(-1)
    expect(toast?.message).toBe('Your test saved 3 games (A.SAV, B.SAV, C.SAV). They are not kept after this playtest.')
    expect(toast?.actions).toHaveLength(1)
    expect(toast?.actions?.[0].label).toBe('Download A.SAV (1 of 3)')
    // One click, one download: browsers block (or ask before) a second download from the same click.
    toast?.actions?.[0].run?.()
    expect(r.downloads.map((d) => d.name)).toEqual(['A.SAV'])
    const second = r.store.getState().view.toasts.at(-1)
    expect(second?.id).not.toBe(toast?.id)
    expect(second?.message).toBe('Downloaded A.SAV. 2 more saved games: B.SAV, C.SAV.')
    expect(second?.durationMs).toBeNull()
    expect(second?.actions?.[0].label).toBe('Download B.SAV (2 of 3)')
    second?.actions?.[0].run?.()
    const third = r.store.getState().view.toasts.at(-1)
    expect(third?.message).toBe('Downloaded B.SAV. One more saved game: C.SAV.')
    expect(third?.actions?.[0].label).toBe('Download C.SAV (3 of 3)')
    const count = r.store.getState().view.toasts.length
    third?.actions?.[0].run?.()
    expect(r.downloads.map((d) => d.name)).toEqual(['A.SAV', 'B.SAV', 'C.SAV'])
    expect(r.store.getState().view.toasts).toHaveLength(count)
  })

  it('Restart then Stop while the saves are being read offers them once and starts no new run (r3-10)', async () => {
    const r = rig()
    attach(r)
    r.store.getState().playtest.start('board')
    const s = r.session()
    s.emit('ready', { canInjectKeys: true, canReadScreen: true })
    s.emit('started', { confirmed: true })
    s.files = { 'SAVED.SAV': new Uint8Array([1, 2]) }
    r.store.getState().playtest.restart()
    r.store.getState().playtest.stop()
    await vi.advanceTimersByTimeAsync(300)
    expect(r.store.getState().playtest.status).toBe('idle')
    expect(r.store.getState().view.toasts.filter((t) => t.message.includes('SAVED.SAV'))).toHaveLength(1)
    expect(s.starts).toHaveLength(1)
  })

  it('two restarts while the saves are being read offer them once and start one new run (r3-10)', async () => {
    const r = rig()
    attach(r)
    r.store.getState().playtest.start('board')
    const s = r.session()
    s.emit('ready', { canInjectKeys: true, canReadScreen: true })
    s.emit('started', { confirmed: true })
    s.files = { 'SAVED.SAV': new Uint8Array([1, 2]) }
    r.store.getState().playtest.restart()
    r.store.getState().playtest.restart()
    await vi.advanceTimersByTimeAsync(300)
    expect(r.store.getState().view.toasts.filter((t) => t.message.includes('SAVED.SAV'))).toHaveLength(1)
    expect(s.starts).toHaveLength(2)
    // The next run's saves are offered again (a new engine run).
    s.emit('ready', { canInjectKeys: true, canReadScreen: true })
    s.files = { 'NEXT.SAV': new Uint8Array([3]) }
    r.store.getState().playtest.stop()
    await vi.advanceTimersByTimeAsync(300)
    expect(r.store.getState().view.toasts.filter((t) => t.message.includes('NEXT.SAV'))).toHaveLength(1)
  })

  it('restart collects the games saved in the old run before the iframe is replaced (bb-2)', async () => {
    const r = rig()
    attach(r)
    r.store.getState().playtest.start('board')
    const s = r.session()
    s.emit('ready', { canInjectKeys: true, canReadScreen: true })
    s.emit('started', { confirmed: true })
    s.files = { 'ZZT.EXE': new Uint8Array(4), 'SAVED.SAV': new Uint8Array([7, 8]) }
    r.store.getState().playtest.restart()
    // The old run's events no longer reach the new run while the saves are read.
    s.emit('started', { confirmed: true })
    expect(r.store.getState().playtest.step).toBe('start')
    expect(s.starts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(0)
    expect(s.starts).toHaveLength(2)
    const toast = r.store.getState().view.toasts.at(-1)
    expect(toast?.message).toContain('SAVED.SAV')
    toast?.actions?.[0].run?.()
    expect(r.downloads).toEqual([{ name: 'SAVED.SAV', bytes: new Uint8Array([7, 8]) }])
    // The new run's events count again.
    s.emit('ready', { canInjectKeys: true, canReadScreen: true })
    expect(r.store.getState().playtest.step).toBe('pressP')
  })

  it('a restart whose saves cannot be read still starts the new run after the timeout', async () => {
    const r = rig()
    attach(r)
    r.store.getState().playtest.start('board')
    const s = r.session()
    s.emit('ready', { canInjectKeys: true, canReadScreen: true })
    s.hangFiles = true
    r.store.getState().playtest.restart()
    expect(s.starts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(250)
    expect(s.starts).toHaveLength(2)
    expect(r.store.getState().view.toasts).toHaveLength(0)
  })

  it('a page that does not answer cannot delay the return beyond the timeout', async () => {
    const r = rig()
    attach(r)
    r.store.getState().playtest.start('board')
    const s = r.session()
    s.emit('ready', { canInjectKeys: true, canReadScreen: true })
    s.hangFiles = true
    r.store.getState().playtest.stop()
    await vi.advanceTimersByTimeAsync(250)
    expect(r.store.getState().playtest.status).toBe('idle')
    expect(r.store.getState().view.toasts).toHaveLength(0)
  })

  it('stop before ZZT runs is immediate', () => {
    const r = rig()
    attach(r)
    r.store.getState().playtest.start('board')
    r.store.getState().playtest.stop()
    expect(r.store.getState().playtest.status).toBe('idle')
  })

  it('detach destroys the session and uninstalls the driver; a re-attach restarts the current run (StrictMode)', () => {
    const r = rig()
    const detach = r.host.attach(container)
    r.store.getState().playtest.start('board')
    const first = r.session()
    detach()
    expect(first.destroyed).toBe(true)
    expect(getPlaytestDriver()).toBeNull()
    attach(r)
    const second = r.session()
    expect(second).not.toBe(first)
    expect(second.starts).toHaveLength(1)
    // Events of the destroyed session's run are not mixed in.
    second.emit('ready', { canInjectKeys: true, canReadScreen: true })
    expect(r.store.getState().playtest.step).toBe('pressP')
  })

  it('applies volume changes to a running engine and types cheats through the session', async () => {
    const r = rig()
    attach(r)
    r.store.getState().playtest.start('board')
    const s = r.session()
    s.emit('ready', { canInjectKeys: true, canReadScreen: true })
    s.emit('started', { confirmed: true })
    r.store.getState().playtest.setOptions({ volume: 0.4 })
    expect(s.volumes.at(-1)).toBe(0.4)
    r.store.getState().playtest.injectCheat('AMMO')
    expect(s.typed).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(0)
    expect(r.store.getState().playtest.cheat).toBeNull()
    expect(s.focusCalls).toBeGreaterThan(0)
  })

  it('a payload the session rejects becomes a fatal error, not a stuck run', () => {
    const r = rig()
    attach(r)
    const s = r.session()
    s.start = () => {
      throw new Error('Invalid playtest payload: stem')
    }
    r.store.getState().playtest.start('board')
    expect(r.store.getState().playtest.status).toBe('error')
    r.store.getState().playtest.stop()
    expect(r.store.getState().playtest.status).toBe('idle')
  })
})

describe('collectSavedGames', () => {
  it('reads only non-empty .SAV files', async () => {
    const s = new FakeSession()
    s.files = { 'A.SAV': new Uint8Array([9]), 'EMPTY.SAV': new Uint8Array(0), 'ZGCTEST.HI': new Uint8Array([1]) }
    expect(await collectSavedGames(s)).toEqual([{ name: 'A.SAV', bytes: new Uint8Array([9]) }])
  })
})
