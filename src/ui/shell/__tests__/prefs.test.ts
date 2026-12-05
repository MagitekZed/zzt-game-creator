import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppStore } from '../../../state/store'
import { DEFAULT_PREFS, PREFS_STORAGE_KEY, installPrefsPersistence, loadPrefs, sanitizePrefs, savePrefs } from '../../../state/slices/prefs'
import type { PrefsStorage } from '../../../state/slices/prefs'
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

afterEach(() => vi.useRealTimers())

describe('prefs slice actions', () => {
  it('set / bind / resetBinding / resetKeymap / setLayoutPrefs', () => {
    const store = createAppStore()
    const p = () => store.getState().prefs
    p().set('keymap', 'zzt')
    expect(p().keymap).toBe('zzt')
    expect(p().placementPrompts).toBe('always')
    p().bind('tool.pencil', [{ key: 'q' }])
    p().bind('tool.fill', [{ key: 'w' }], 'modern')
    expect(p().keyOverrides.zzt?.['tool.pencil']).toEqual([{ key: 'q' }])
    p().resetBinding('tool.pencil')
    expect(p().keyOverrides.zzt).toBeUndefined()
    expect(p().keyOverrides.modern?.['tool.fill']).toEqual([{ key: 'w' }])
    p().resetKeymap('modern')
    expect(p().keyOverrides).toEqual({})
    p().setLayoutPrefs({ leftWidth: 300 })
    expect(p().layout.leftWidth).toBe(300)
  })

  it('a no-op set does not notify subscribers', () => {
    const store = createAppStore()
    const listener = vi.fn()
    store.subscribe((s) => s.prefs, listener)
    store.getState().prefs.set('experience', 'basic')
    store.getState().prefs.setLayoutPrefs({ leftWidth: 264 })
    store.getState().prefs.resetBinding('nothing')
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('sanitizePrefs', () => {
  it('keeps valid fields, drops unknown keys and bad values, clamps numbers', () => {
    const out = sanitizePrefs({
      experience: 'expert',
      keymap: 'emacs',
      showTips: 'yes',
      playVolume: 7,
      uiScale: 1.5,
      bogus: 1,
      layout: { leftWidth: 9999, rightWidth: 300, drawerHeight: 'x' },
      meterThresholds: { bytes: 18000, stats: 500 },
      keyOverrides: { modern: { 'tool.pencil': [{ key: 'q' }], broken: [{ nope: 1 }] }, zzt: 'x' },
      defaultOverlays: { grid: true, blink: 'still', rulers: 'no' },
      onboarding: { welcomeDone: true, tourStep: 3, completed: ['a', 2], sessions: 4 },
    })
    expect(out.experience).toBe('expert')
    expect(out.keymap).toBeUndefined()
    expect(out.showTips).toBeUndefined()
    expect(out.playVolume).toBe(1)
    expect(out.uiScale).toBe(1)
    expect('bogus' in out).toBe(false)
    expect(out.layout).toMatchObject({ leftWidth: 360, rightWidth: 300, drawerHeight: 240 })
    expect(out.meterThresholds).toEqual({ bytes: 18000, stats: 150, boards: 96, flags: 9 })
    expect(out.keyOverrides).toEqual({ modern: { 'tool.pencil': [{ key: 'q' }] } })
    expect(out.defaultOverlays).toEqual({ grid: true, blink: 'still' })
    expect(out.onboarding).toEqual({ welcomeDone: true, tourStep: 3, completed: [], tipsSeen: [], sessions: 4 })
  })

  it('loadPrefs survives garbage and missing storage', () => {
    expect(loadPrefs(null)).toEqual({})
    expect(loadPrefs(memoryStorage({ [PREFS_STORAGE_KEY]: '{not json' }))).toEqual({})
    const st = memoryStorage()
    savePrefs(st, { ...DEFAULT_PREFS, experience: 'expert' })
    expect(loadPrefs(st).experience).toBe('expert')
  })
})

describe('installPrefsPersistence', () => {
  it('hydrates from storage and writes changes back (debounced)', () => {
    vi.useFakeTimers()
    const st = memoryStorage({ [PREFS_STORAGE_KEY]: JSON.stringify({ version: 1, prefs: { keymap: 'kevedit', experience: 'expert' } }) })
    const store = createAppStore()
    const stop = installPrefsPersistence(store, { storage: st, debounceMs: 100 })
    expect(store.getState().prefs.keymap).toBe('kevedit')
    store.getState().prefs.set('showTips', false)
    expect(JSON.parse(st.data.get(PREFS_STORAGE_KEY) ?? '{}').prefs.showTips).toBeUndefined()
    vi.advanceTimersByTime(150)
    expect(JSON.parse(st.data.get(PREFS_STORAGE_KEY) ?? '{}').prefs.showTips).toBe(false)
    store.getState().prefs.set('experience', 'basic')
    stop() // flushes the pending write
    expect(JSON.parse(st.data.get(PREFS_STORAGE_KEY) ?? '{}').prefs.experience).toBe('basic')
  })
})

describe('installShellPersistence (prefs → view at start-up, view.layout → prefs)', () => {
  it('applies layout and overlay prefs, then persists dock sizes', () => {
    vi.useFakeTimers()
    const saved = { ...DEFAULT_PREFS, layout: { ...DEFAULT_PREFS.layout, leftWidth: 300, drawerHeight: 320, rightCollapsed: true }, rulers: false, defaultOverlays: { grid: true } }
    const st = memoryStorage({ [PREFS_STORAGE_KEY]: JSON.stringify({ version: 1, prefs: saved }) })
    const store = createAppStore()
    const stop = installShellPersistence(store, { storage: st, debounceMs: 10 })
    const v = store.getState().view
    expect(v.layout.leftWidth).toBe(300)
    expect(v.layout.drawer.height).toBe(320)
    expect(v.layout.rightCollapsed).toBe(true)
    expect(v.overlays.rulers).toBe(false)
    expect(v.overlays.grid).toBe(true)

    store.getState().view.setLayout({ rightWidth: 400 })
    expect(store.getState().prefs.layout.rightWidth).toBe(400)
    // Turning rulers on in Settings shows them now.
    store.getState().prefs.set('rulers', true)
    expect(store.getState().view.overlays.rulers).toBe(true)
    stop()
    expect(JSON.parse(st.data.get(PREFS_STORAGE_KEY) ?? '{}').prefs.layout.rightWidth).toBe(400)
  })

  it('blink starts Still when motion is reduced', () => {
    expect(overlaysFromPrefs({ ...DEFAULT_PREFS, reducedMotion: 'always' }).blink).toBe('still')
    expect(overlaysFromPrefs({ ...DEFAULT_PREFS, reducedMotion: 'never' }).blink).toBe('animate')
    expect(overlaysFromPrefs({ ...DEFAULT_PREFS, blink: 'still', reducedMotion: 'never' }).blink).toBe('still')
  })
})
