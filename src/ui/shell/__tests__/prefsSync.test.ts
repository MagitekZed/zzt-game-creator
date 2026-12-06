/**
 * Cross-tab prefs (st-14) follow-ups: the running tutorial stays in its tab
 * (r4-7), dock sizes merge field by field and a tab switch writes nothing
 * (r4-8); the Blink setting's Auto / explicit choices (ba-5).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppStore } from '../../../state/store'
import type { AppStore } from '../../../state/store'
import { DEFAULT_PREFS, PREFS_STORAGE_KEY, TOUR_SESSION_KEY, installPrefsPersistence, loadPrefs } from '../../../state/slices/prefs'
import type { OnboardingState, PrefsStorage } from '../../../state/slices/prefs'
import { createWorld } from '../../../core/create'
import { installShellPersistence, overlaysFromPrefs } from '../persistence'

function memoryStorage(initial: Record<string, string> = {}): PrefsStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v)
    },
  }
}

function stored(st: { data: Map<string, string> }): Record<string, unknown> {
  return (JSON.parse(st.data.get(PREFS_STORAGE_KEY) ?? '{}') as { prefs: Record<string, unknown> }).prefs
}

/** Deliver the current stored value to a tab as a `storage` event (another tab wrote it). */
function deliver(st: { data: Map<string, string> }, events: EventTarget): void {
  events.dispatchEvent(Object.assign(new Event('storage'), { key: PREFS_STORAGE_KEY, newValue: st.data.get(PREFS_STORAGE_KEY) }))
}

const onboarding = (store: AppStore): OnboardingState => store.getState().prefs.onboarding
const setOnboarding = (store: AppStore, patch: Partial<OnboardingState>): void => store.getState().prefs.set('onboarding', { ...onboarding(store), ...patch })

afterEach(() => vi.useRealTimers())

describe('cross-tab prefs: the tutorial stays in its own tab (r4-7)', () => {
  it('starting, advancing or ending a tour in one tab never starts, moves or ends it in another', () => {
    vi.useFakeTimers()
    const st = memoryStorage()
    const evA = new EventTarget()
    const evB = new EventTarget()
    const tabA = createAppStore()
    const tabB = createAppStore()
    const stopA = installPrefsPersistence(tabA, { storage: st, debounceMs: 10, events: evA })
    const stopB = installPrefsPersistence(tabB, { storage: st, debounceMs: 10, events: evB })

    // Tab A starts the tutorial.
    setOnboarding(tabA, { tourStep: 0, welcomeDone: true })
    vi.advanceTimersByTime(20)
    deliver(st, evB)
    expect(onboarding(tabB).tourStep).toBeNull()
    // Other onboarding fields still sync.
    expect(onboarding(tabB).welcomeDone).toBe(true)

    // A advances; B dismisses a tip. The shared prefs never carry a running tour (rg-1: it is A's, in its sessionStorage).
    setOnboarding(tabA, { tourStep: 2 })
    vi.advanceTimersByTime(20)
    expect((stored(st).onboarding as OnboardingState).tourStep).toBeNull()
    deliver(st, evB)
    expect(onboarding(tabB).tourStep).toBeNull()
    setOnboarding(tabB, { tipsSeen: ['firstStat'] })
    vi.advanceTimersByTime(20)
    expect(stored(st).onboarding).toMatchObject({ tourStep: null, tipsSeen: ['firstStat'] })
    deliver(st, evA)
    expect(onboarding(tabA)).toMatchObject({ tourStep: 2, tipsSeen: ['firstStat'] })

    // Tips seen in both tabs before they synced: both are kept.
    setOnboarding(tabA, { tipsSeen: [...onboarding(tabA).tipsSeen, 'firstPassage'] })
    setOnboarding(tabB, { tipsSeen: [...onboarding(tabB).tipsSeen, 'oneWayExit'] })
    vi.advanceTimersByTime(20)
    expect([...((stored(st).onboarding as OnboardingState).tipsSeen)].sort()).toEqual(['firstPassage', 'firstStat', 'oneWayExit'])

    // A ends its tour: stored as ended; B never had one.
    setOnboarding(tabA, { tourStep: null })
    vi.advanceTimersByTime(20)
    expect((stored(st).onboarding as OnboardingState).tourStep).toBeNull()
    deliver(st, evB)
    expect(onboarding(tabB).tourStep).toBeNull()
    stopA()
    stopB()
  })
})

describe('the tutorial runs only in its tab and on its world (rg-1)', () => {
  /** A tab's sessionStorage (kept across a reload of that tab only). */
  const sessionStore = () => {
    const data = new Map<string, string>()
    return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) }
  }
  /** Open a stored world in this tab (what Recent worlds / Continue do): a new document under `key`. */
  const openWorld = (store: AppStore, key: string): void => {
    store.getState().doc.loadWorld(createWorld(), undefined, { fileName: null, mode: 'clean' })
    store.setState((s) => ({ files: { ...s.files, currentKey: key } }))
  }
  const goHome = (store: AppStore): void => store.setState((s) => ({ files: { ...s.files, currentKey: null } }))

  it('a new tab, or a reload of another tab, never starts the tour another tab is running', () => {
    vi.useFakeTimers()
    const st = memoryStorage()
    const tabA = createAppStore()
    const stopA = installPrefsPersistence(tabA, { storage: st, debounceMs: 10, events: null, session: sessionStore() })
    openWorld(tabA, 'MYFIRST-key')
    setOnboarding(tabA, { tourStep: 0, welcomeDone: true })
    vi.advanceTimersByTime(20)
    expect((stored(st).onboarding as OnboardingState).tourStep).toBeNull()

    // A new tab (its own, empty sessionStorage): Home, then another world, then even the tour's world.
    const tabC = createAppStore()
    const stopC = installPrefsPersistence(tabC, { storage: st, debounceMs: 10, events: null, session: sessionStore() })
    expect(onboarding(tabC)).toMatchObject({ welcomeDone: true, tourStep: null })
    openWorld(tabC, 'RGTEST-key')
    expect(onboarding(tabC).tourStep).toBeNull()
    openWorld(tabC, 'MYFIRST-key')
    expect(onboarding(tabC).tourStep).toBeNull()

    // Shared prefs an older version wrote with a running step: still no tour.
    const old = memoryStorage({ [PREFS_STORAGE_KEY]: JSON.stringify({ version: 2, prefs: { onboarding: { ...DEFAULT_PREFS.onboarding, tourStep: 3 } } }) })
    const tabD = createAppStore()
    const stopD = installPrefsPersistence(tabD, { storage: old, debounceMs: 10, events: null, session: sessionStore() })
    expect(onboarding(tabD).tourStep).toBeNull()
    openWorld(tabD, 'DEMO-key')
    expect(onboarding(tabD).tourStep).toBeNull()
    stopA()
    stopC()
    stopD()
  })

  it('the tab running the tour resumes it after a reload, but only when it opens the tour’s world', () => {
    vi.useFakeTimers()
    const st = memoryStorage()
    const session = sessionStore()
    const tab = createAppStore()
    const stop = installPrefsPersistence(tab, { storage: st, debounceMs: 10, events: null, session })
    openWorld(tab, 'MYFIRST-key')
    setOnboarding(tab, { tourStep: 0 })
    setOnboarding(tab, { tourStep: 2 })
    vi.advanceTimersByTime(20)
    expect(JSON.parse(session.data.get(TOUR_SESSION_KEY) ?? 'null')).toEqual({ step: 2, world: 'MYFIRST-key' })
    stop()

    // Reload: a fresh store with the same sessionStorage.
    const reloaded = createAppStore()
    const stop2 = installPrefsPersistence(reloaded, { storage: st, debounceMs: 10, events: null, session })
    expect(onboarding(reloaded).tourStep).toBeNull()
    openWorld(reloaded, 'RGTEST-key')
    expect(onboarding(reloaded).tourStep).toBeNull()
    openWorld(reloaded, 'MYFIRST-key')
    expect(onboarding(reloaded).tourStep).toBe(2)
    stop2()
  })

  it('in the running tab, another world parks the tour and its own world brings it back; ending it forgets it', () => {
    const session = sessionStore()
    const tab = createAppStore()
    const stop = installPrefsPersistence(tab, { storage: memoryStorage(), debounceMs: 10, events: null, session })
    openWorld(tab, 'MYFIRST-key')
    setOnboarding(tab, { tourStep: 1 })
    goHome(tab)
    expect(onboarding(tab).tourStep).toBeNull()
    openWorld(tab, 'DEMO-key')
    expect(onboarding(tab).tourStep).toBeNull()
    // Parking is not ending: the record stays.
    expect(JSON.parse(session.data.get(TOUR_SESSION_KEY) ?? 'null')).toEqual({ step: 1, world: 'MYFIRST-key' })
    openWorld(tab, 'MYFIRST-key')
    expect(onboarding(tab).tourStep).toBe(1)

    // A restart on another world moves the tour there.
    openWorld(tab, 'OTHER-key')
    setOnboarding(tab, { tourStep: 0 })
    expect(JSON.parse(session.data.get(TOUR_SESSION_KEY) ?? 'null')).toEqual({ step: 0, world: 'OTHER-key' })
    openWorld(tab, 'MYFIRST-key')
    expect(onboarding(tab).tourStep).toBeNull()
    openWorld(tab, 'OTHER-key')
    expect(onboarding(tab).tourStep).toBe(0)

    // Skip tutorial: gone for good.
    setOnboarding(tab, { tourStep: null })
    expect(session.data.has(TOUR_SESSION_KEY)).toBe(false)
    goHome(tab)
    openWorld(tab, 'OTHER-key')
    expect(onboarding(tab).tourStep).toBeNull()
    stop()
  })

  it('a tour started on a world that is not stored yet follows it when it gets its key', () => {
    const session = sessionStore()
    const tab = createAppStore()
    const stop = installPrefsPersistence(tab, { storage: memoryStorage(), debounceMs: 10, events: null, session })
    tab.getState().doc.loadWorld(createWorld(), undefined, { fileName: null, mode: 'clean' })
    setOnboarding(tab, { tourStep: 0 })
    expect(session.data.has(TOUR_SESSION_KEY)).toBe(false)
    // The first edit stores it (files.adoptCurrentWorld): same document, new key.
    tab.setState((s) => ({ files: { ...s.files, currentKey: 'NEW-key' } }))
    expect(onboarding(tab).tourStep).toBe(0)
    expect(JSON.parse(session.data.get(TOUR_SESSION_KEY) ?? 'null')).toEqual({ step: 0, world: 'NEW-key' })
    stop()
  })
})

describe('cross-tab prefs: dock sizes (r4-8)', () => {
  it('switching an inspector tab writes nothing; a resize writes only its own size', () => {
    vi.useFakeTimers()
    const st = memoryStorage()
    const evA = new EventTarget()
    const evB = new EventTarget()
    const tabA = createAppStore()
    const tabB = createAppStore()
    const stopA = installShellPersistence(tabA, { storage: st, debounceMs: 10, events: evA })
    const stopB = installShellPersistence(tabB, { storage: st, debounceMs: 10, events: evB })

    // Tab A collapses and widens the left dock.
    tabA.getState().view.setLayout({ leftCollapsed: true, leftWidth: 320 })
    vi.advanceTimersByTime(20)
    expect(stored(st).layout).toMatchObject({ leftCollapsed: true, leftWidth: 320 })
    deliver(st, evB)
    expect(tabB.getState().prefs.layout).toMatchObject({ leftCollapsed: true, leftWidth: 320 })

    // Tab B (its own view still has the old sizes) switches an inspector tab, enters Focus mode, opens Help.
    tabB.getState().view.setLayout({ rightTab: 'board' })
    tabB.getState().view.setLayout({ focusMode: true })
    tabB.getState().view.openHelp('start')
    tabB.getState().prefs.set('showTips', false)
    vi.advanceTimersByTime(20)
    expect(stored(st).showTips).toBe(false)
    expect(stored(st).layout).toMatchObject({ leftCollapsed: true, leftWidth: 320 })

    // B resizes the right dock: only that size is B's.
    tabB.getState().view.setLayout({ rightWidth: 400 })
    vi.advanceTimersByTime(20)
    expect(stored(st).layout).toMatchObject({ leftCollapsed: true, leftWidth: 320, rightWidth: 400 })
    stopA()
    stopB()
  })

  it('a size changed here and another changed there both survive the merge', () => {
    vi.useFakeTimers()
    const st = memoryStorage()
    const tabA = createAppStore()
    const tabB = createAppStore()
    const stopA = installPrefsPersistence(tabA, { storage: st, debounceMs: 10, events: null })
    const stopB = installPrefsPersistence(tabB, { storage: st, debounceMs: 10, events: null })
    tabA.getState().prefs.setLayoutPrefs({ leftCollapsed: true })
    vi.advanceTimersByTime(20)
    // B never saw A's event (missed): its own write merges the stored value field by field.
    tabB.getState().prefs.setLayoutPrefs({ rightWidth: 420 })
    vi.advanceTimersByTime(20)
    expect(stored(st).layout).toMatchObject({ leftCollapsed: true, rightWidth: 420 })
    expect(tabB.getState().prefs.layout).toMatchObject({ leftCollapsed: true, rightWidth: 420 })
    stopA()
    stopB()
  })
})

describe('Blink setting: Auto, Animate, Still (ba-5)', () => {
  it('an explicit Animate is honoured under reduced motion; Auto starts Still', () => {
    expect(DEFAULT_PREFS.blink).toBe('auto')
    expect(overlaysFromPrefs({ ...DEFAULT_PREFS, reducedMotion: 'always' }).blink).toBe('still')
    expect(overlaysFromPrefs({ ...DEFAULT_PREFS, reducedMotion: 'never' }).blink).toBe('animate')
    expect(overlaysFromPrefs({ ...DEFAULT_PREFS, blink: 'animate', reducedMotion: 'always' }).blink).toBe('animate')
    expect(overlaysFromPrefs({ ...DEFAULT_PREFS, blink: 'still', reducedMotion: 'never' }).blink).toBe('still')
  })

  it('choosing Still then Animate in Settings under reduced motion animates the board', () => {
    const store = createAppStore()
    const stop = installShellPersistence(store, { storage: null, events: null })
    store.getState().prefs.set('reducedMotion', 'always')
    expect(store.getState().view.overlays.blink).toBe('still')
    store.getState().prefs.set('blink', 'still')
    store.getState().prefs.set('blink', 'animate')
    expect(store.getState().view.overlays.blink).toBe('animate')
    store.getState().prefs.set('blink', 'auto')
    expect(store.getState().view.overlays.blink).toBe('still')
    stop()
  })

  it('upgrades version-1 prefs: their "animate" was the default, so it becomes Auto; Still stays', () => {
    const v1 = (blink: string, version?: number) => memoryStorage({ [PREFS_STORAGE_KEY]: JSON.stringify({ ...(version !== undefined ? { version } : {}), prefs: { blink } }) })
    expect(loadPrefs(v1('animate', 1)).blink).toBe('auto')
    expect(loadPrefs(v1('animate')).blink).toBe('auto')
    expect(loadPrefs(v1('still', 1)).blink).toBe('still')
    expect(loadPrefs(v1('animate', 2)).blink).toBe('animate')
    expect(loadPrefs(v1('auto', 2)).blink).toBe('auto')
  })
})
