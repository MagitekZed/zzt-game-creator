/**
 * Preferences slice (UI-SPEC §21 settings + layout defaults + onboarding).
 * Owned by WP1.
 *
 * Persistence: `installPrefsPersistence(store)` hydrates the slice from
 * localStorage (`zgc.prefs`) and writes it back (debounced) on every change,
 * merging with other tabs (their changes arrive by the `storage` event and
 * are never written back over).
 * The app installs it once for `appStore` (src/ui/shell/persistence.ts);
 * stores made by tests stay in memory. Stored values are sanitised field by
 * field against DEFAULT_PREFS, so a corrupt or older entry never breaks
 * start-up (unknown keys are dropped, bad values fall back to defaults).
 */

import type { AppStore, SliceCreator } from '../store'
import type { KeyOverrides, KeySpec } from '../commands'
import type { ExperienceLevel, KeymapPreset, LayoutState, OverlayFlags } from '../types'

export interface MeterThresholds {
  readonly bytes: number
  readonly stats: number
  readonly boards: number
  readonly flags: number
}

export interface PlaytestPrefs {
  readonly autoP: boolean
  readonly delayMs: number
  /** 0..1 */
  readonly volume: number
  readonly hideEditor: boolean
  readonly rememberOverrides: boolean
}

export interface OnboardingState {
  readonly welcomeDone: boolean
  /** Current tutorial step, null when no tour is running. */
  readonly tourStep: number | null
  readonly completed: readonly string[]
  readonly tipsSeen: readonly string[]
  readonly sessions: number
}

/** Layout values that persist between sessions (§2.1 "Sizes persist in prefs.layout"). */
export type LayoutPrefs = Pick<LayoutState, 'leftWidth' | 'rightWidth' | 'codeWidth' | 'leftCollapsed' | 'rightCollapsed' | 'brushCollapsed'> & {
  readonly drawerHeight: number
}

export interface PrefsState {
  // General
  readonly experience: ExperienceLevel
  /** Root UI scale: 1, 1.125 or 1.25. */
  readonly uiScale: number
  readonly showTips: boolean
  /** Hover card: auto = on in Basic, off in Expert. */
  readonly hoverCard: 'auto' | 'on' | 'off'
  /** Screen readers: announce the keyboard-cursor tile (§23). */
  readonly announceCursor: boolean
  // Keyboard
  readonly keymap: KeymapPreset
  /** User rebindings per preset: command id → keys (Settings › Keyboard). */
  readonly keyOverrides: KeyOverrides
  readonly zztCursor: boolean
  readonly cursorFollowsClicks: boolean
  readonly inspectorFollowsCursor: boolean
  // Editing
  readonly rightButton: 'menu' | 'erase' | 'pick'
  readonly eraseLeaves: 'keep' | 'zero'
  readonly placementPrompts: 'never' | 'essentials' | 'always'
  readonly openCodeAfterPlacing: boolean
  readonly stayOnEyedropper: boolean
  readonly fillHoverPreview: boolean
  /** "Add matching passage": auto = on in Basic, off in Expert. */
  readonly addMatchingPassage: 'auto' | 'on' | 'off'
  readonly openDoorway: boolean
  // View
  readonly defaultOverlays: Partial<OverlayFlags>
  readonly blink: 'animate' | 'still'
  readonly rulers: boolean
  readonly boardSwitchCrossfade: boolean
  readonly reducedMotion: 'system' | 'always' | 'never'
  // Code
  readonly codeFont: 'vga' | 'modern'
  /** `#play` volume 0..1. */
  readonly playVolume: number
  readonly showStyleLint: boolean
  // Validation
  readonly meterThresholds: MeterThresholds
  readonly allowRiskyExports: boolean
  readonly memoryProfile: 'dos622' | 'himem' | 'dosbox' | 'zeta'
  // Playtest
  readonly playtest: PlaytestPrefs
  // Storage
  readonly snapshotsKept: number
  readonly promptOnClose: boolean
  // Layout + onboarding
  readonly layout: LayoutPrefs
  readonly onboarding: OnboardingState
}

/** Keys of PrefsState that `set` accepts. */
export type PrefKey = keyof PrefsState

export interface PrefsActions {
  set<K extends PrefKey>(k: K, v: PrefsState[K]): void
  /** Drop the user's rebindings for a preset. */
  resetKeymap(preset: KeymapPreset): void
  /** Rebind a command for a preset (default: the active preset). An empty array unbinds it. */
  bind(commandId: string, keys: readonly KeySpec[], preset?: KeymapPreset): void
  /** Drop the user's rebinding of one command (back to the preset's keys). */
  resetBinding(commandId: string, preset?: KeymapPreset): void
  /** Merge a patch into prefs.layout (persisted dock sizes). */
  setLayoutPrefs(patch: Partial<LayoutPrefs>): void
}

export type PrefsSlice = PrefsState & PrefsActions

export const DEFAULT_PREFS: PrefsState = Object.freeze({
  experience: 'basic',
  uiScale: 1,
  showTips: true,
  hoverCard: 'auto',
  announceCursor: true,
  keymap: 'modern',
  keyOverrides: {},
  zztCursor: false,
  cursorFollowsClicks: true,
  inspectorFollowsCursor: true,
  rightButton: 'menu',
  eraseLeaves: 'keep',
  placementPrompts: 'essentials',
  openCodeAfterPlacing: false,
  stayOnEyedropper: false,
  fillHoverPreview: true,
  addMatchingPassage: 'auto',
  openDoorway: true,
  defaultOverlays: {},
  blink: 'animate',
  rulers: true,
  boardSwitchCrossfade: false,
  reducedMotion: 'system',
  codeFont: 'vga',
  playVolume: 0.2,
  showStyleLint: false,
  meterThresholds: Object.freeze({ bytes: 19000, stats: 140, boards: 96, flags: 9 }),
  allowRiskyExports: false,
  memoryProfile: 'dos622',
  playtest: Object.freeze({ autoP: true, delayMs: 1000, volume: 0.2, hideEditor: true, rememberOverrides: true }),
  snapshotsKept: 20,
  promptOnClose: false,
  layout: Object.freeze({
    leftWidth: 264,
    rightWidth: 340,
    codeWidth: 560,
    leftCollapsed: false,
    rightCollapsed: false,
    brushCollapsed: false,
    drawerHeight: 240,
  }),
  onboarding: Object.freeze({ welcomeDone: false, tourStep: null, completed: [], tipsSeen: [], sessions: 0 }),
})

/** Every persisted key, in a stable order. */
export const PREF_KEYS: readonly PrefKey[] = Object.freeze(Object.keys(DEFAULT_PREFS) as PrefKey[])

export const createPrefsSlice: SliceCreator<PrefsSlice> = (set) => {
  // An empty patch leaves the state object untouched (no subscriber fires, nothing is written).
  const setPrefs = (fn: (p: PrefsState) => Partial<PrefsState>): void =>
    set((s) => {
      const patch = fn(s.prefs)
      return Object.keys(patch).length === 0 ? s : { prefs: { ...s.prefs, ...patch } }
    })

  return {
    ...DEFAULT_PREFS,

    set(k, v) {
      setPrefs((p) => {
        if (p[k] === v) return {}
        const patch: Partial<PrefsState> = { [k]: v }
        // Choosing the ZZT 3.2 preset sets placement prompts to Always (§1.1) and turns on
        // "Open code after placing an object or scroll" (§10.4, §21), like ZZT's F2 O; both changeable.
        if (k === 'keymap' && v === 'zzt') return { ...patch, placementPrompts: 'always', openCodeAfterPlacing: true }
        return patch
      })
    },

    resetKeymap(preset) {
      setPrefs((p) => {
        if (!p.keyOverrides[preset]) return {}
        const keyOverrides: KeyOverrides = { ...p.keyOverrides }
        delete keyOverrides[preset]
        return { keyOverrides }
      })
    },

    bind(commandId, keys, preset) {
      setPrefs((p) => {
        const target = preset ?? p.keymap
        return { keyOverrides: { ...p.keyOverrides, [target]: { ...p.keyOverrides[target], [commandId]: keys } } }
      })
    },

    resetBinding(commandId, preset) {
      setPrefs((p) => {
        const target = preset ?? p.keymap
        const forPreset = p.keyOverrides[target]
        if (!forPreset || !(commandId in forPreset)) return {}
        const rest: Record<string, readonly KeySpec[]> = { ...forPreset }
        delete rest[commandId]
        const keyOverrides: KeyOverrides = { ...p.keyOverrides }
        if (Object.keys(rest).length === 0) delete keyOverrides[target]
        else keyOverrides[target] = rest
        return { keyOverrides }
      })
    },

    setLayoutPrefs(patch) {
      setPrefs((p) => {
        const keys = Object.keys(patch) as (keyof LayoutPrefs)[]
        if (keys.every((k) => p.layout[k] === patch[k])) return {}
        return { layout: { ...p.layout, ...patch } }
      })
    },
  }
}

// ---------------------------------------------------------------------------
// Sanitising (pure)
// ---------------------------------------------------------------------------

/** Allowed values of the enumerated prefs. */
const ENUMS: Partial<Record<PrefKey, readonly string[]>> = {
  experience: ['basic', 'expert'],
  hoverCard: ['auto', 'on', 'off'],
  keymap: ['modern', 'zzt', 'kevedit'],
  rightButton: ['menu', 'erase', 'pick'],
  eraseLeaves: ['keep', 'zero'],
  placementPrompts: ['never', 'essentials', 'always'],
  addMatchingPassage: ['auto', 'on', 'off'],
  blink: ['animate', 'still'],
  reducedMotion: ['system', 'always', 'never'],
  codeFont: ['vga', 'modern'],
  memoryProfile: ['dos622', 'himem', 'dosbox', 'zeta'],
}

/** Numeric ranges [min, max] (values are clamped). */
const RANGES: Partial<Record<PrefKey, readonly [number, number]>> = {
  uiScale: [1, 1.25],
  playVolume: [0, 1],
  snapshotsKept: [1, 100],
}

const UI_SCALES = [1, 1.125, 1.25]

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function num(v: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback
}

function strings(v: unknown): string[] | null {
  return Array.isArray(v) && v.every((x) => typeof x === 'string') ? [...v] : null
}

const KEY_SPEC_FIELDS = new Set(['key', 'code', 'ctrl', 'shift', 'alt', 'meta', 'leader'])

function sanitizeKeySpec(v: unknown): KeySpec | null {
  if (!isRecord(v)) return null
  const out: { key?: string; code?: string; ctrl?: boolean; shift?: boolean; alt?: boolean; meta?: boolean; leader?: 'O' } = {}
  for (const [k, x] of Object.entries(v)) {
    if (!KEY_SPEC_FIELDS.has(k)) return null
    if (k === 'key' || k === 'code') {
      if (typeof x !== 'string' || x === '') return null
      out[k] = x
    } else if (k === 'leader') {
      if (x !== 'O') return null
      out.leader = 'O'
    } else {
      if (typeof x !== 'boolean') return null
      out[k as 'ctrl' | 'shift' | 'alt' | 'meta'] = x
    }
  }
  return out.key !== undefined || out.code !== undefined ? out : null
}

function sanitizeKeyOverrides(v: unknown): KeyOverrides {
  if (!isRecord(v)) return {}
  const out: Partial<Record<KeymapPreset, Record<string, readonly KeySpec[]>>> = {}
  for (const preset of ['modern', 'zzt', 'kevedit'] as const) {
    const per = v[preset]
    if (!isRecord(per)) continue
    const cmds: Record<string, readonly KeySpec[]> = {}
    for (const [id, specs] of Object.entries(per)) {
      if (!Array.isArray(specs)) continue
      const clean = specs.map(sanitizeKeySpec)
      if (clean.every((s): s is KeySpec => s !== null)) cmds[id] = clean
    }
    if (Object.keys(cmds).length > 0) out[preset] = cmds
  }
  return out
}

const OVERLAY_BOOLEAN_KEYS = [
  'invisibleAsBlock',
  'statMarkers',
  'statsUnder',
  'colouredEmpties',
  'objectNames',
  'passageDestinations',
  'problemMarkers',
  'darkPreview',
  'torchLit',
  'animateTicks',
  'grid',
  'rulers',
  'blockedEdges',
  'crosshair',
  'playerStart',
] as const

function sanitizeOverlays(v: unknown): Partial<OverlayFlags> {
  if (!isRecord(v)) return {}
  const out: { -readonly [K in keyof OverlayFlags]?: OverlayFlags[K] } = {}
  for (const k of OVERLAY_BOOLEAN_KEYS) if (typeof v[k] === 'boolean') out[k] = v[k] as boolean
  if (v.blink === 'animate' || v.blink === 'still' || v.blink === 'bright') out.blink = v.blink
  return out
}

/**
 * Turns a stored (untrusted) object into valid prefs: every known field is
 * type-checked and range-checked against DEFAULT_PREFS; invalid fields are
 * left out (so the defaults stay), unknown keys are dropped.
 */
export function sanitizePrefs(raw: unknown): Partial<PrefsState> {
  if (!isRecord(raw)) return {}
  const d = DEFAULT_PREFS
  const out: Record<string, unknown> = {}
  for (const key of PREF_KEYS) {
    if (!(key in raw)) continue
    const v = raw[key]
    const enumValues = ENUMS[key]
    if (enumValues) {
      if (typeof v === 'string' && enumValues.includes(v)) out[key] = v
      continue
    }
    switch (key) {
      case 'uiScale': {
        const n = num(v, d.uiScale)
        out[key] = UI_SCALES.includes(n) ? n : d.uiScale
        break
      }
      case 'keyOverrides':
        out[key] = sanitizeKeyOverrides(v)
        break
      case 'defaultOverlays':
        out[key] = sanitizeOverlays(v)
        break
      case 'meterThresholds': {
        if (!isRecord(v)) break
        const t = d.meterThresholds
        out[key] = {
          bytes: Math.round(num(v.bytes, t.bytes, 1000, 20000)),
          stats: Math.round(num(v.stats, t.stats, 1, 150)),
          boards: Math.round(num(v.boards, t.boards, 1, 101)),
          flags: Math.round(num(v.flags, t.flags, 1, 10)),
        }
        break
      }
      case 'playtest': {
        if (!isRecord(v)) break
        const p = d.playtest
        out[key] = {
          autoP: bool(v.autoP, p.autoP),
          delayMs: Math.round(num(v.delayMs, p.delayMs, 600, 3000)),
          volume: num(v.volume, p.volume, 0, 1),
          hideEditor: bool(v.hideEditor, p.hideEditor),
          rememberOverrides: bool(v.rememberOverrides, p.rememberOverrides),
        }
        break
      }
      case 'layout': {
        if (!isRecord(v)) break
        const l = d.layout
        out[key] = {
          leftWidth: Math.round(num(v.leftWidth, l.leftWidth, 220, 360)),
          rightWidth: Math.round(num(v.rightWidth, l.rightWidth, 280, 480)),
          codeWidth: Math.round(num(v.codeWidth, l.codeWidth, 480, 900)),
          leftCollapsed: bool(v.leftCollapsed, l.leftCollapsed),
          rightCollapsed: bool(v.rightCollapsed, l.rightCollapsed),
          brushCollapsed: bool(v.brushCollapsed, l.brushCollapsed),
          drawerHeight: Math.round(num(v.drawerHeight, l.drawerHeight, 160, 4000)),
        }
        break
      }
      case 'onboarding': {
        if (!isRecord(v)) break
        const o = d.onboarding
        const step = v.tourStep
        out[key] = {
          welcomeDone: bool(v.welcomeDone, o.welcomeDone),
          tourStep: typeof step === 'number' && Number.isInteger(step) && step >= 0 ? step : null,
          completed: strings(v.completed) ?? [],
          tipsSeen: strings(v.tipsSeen) ?? [],
          sessions: Math.max(0, Math.round(num(v.sessions, 0))),
        }
        break
      }
      default: {
        const def = d[key]
        const range = RANGES[key]
        if (typeof def === 'boolean' && typeof v === 'boolean') out[key] = v
        else if (typeof def === 'number' && typeof v === 'number' && Number.isFinite(v)) out[key] = range ? num(v, def, range[0], range[1]) : v
        break
      }
    }
  }
  return out as Partial<PrefsState>
}

/** The persistable part of the slice (no actions). */
export function prefsSnapshot(p: PrefsState): PrefsState {
  const out: Record<string, unknown> = {}
  for (const k of PREF_KEYS) out[k] = p[k]
  return out as unknown as PrefsState
}

// ---------------------------------------------------------------------------
// Persistence (localStorage)
// ---------------------------------------------------------------------------

export const PREFS_STORAGE_KEY = 'zgc.prefs'
export const PREFS_VERSION = 1

/** The subset of Storage the persistence needs (tests pass a Map-backed fake). */
export interface PrefsStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** window.localStorage when usable (absent or blocked → null). */
export function defaultPrefsStorage(): PrefsStorage | null {
  try {
    const ls = (globalThis as { localStorage?: Storage }).localStorage
    if (!ls || typeof ls.getItem !== 'function') return null
    return ls
  } catch {
    return null
  }
}

/** Read and sanitise stored prefs; {} when nothing (valid) is stored. */
export function loadPrefs(storage: PrefsStorage | null): Partial<PrefsState> {
  if (!storage) return {}
  try {
    const text = storage.getItem(PREFS_STORAGE_KEY)
    if (!text) return {}
    const parsed: unknown = JSON.parse(text)
    if (!isRecord(parsed)) return {}
    return sanitizePrefs(isRecord(parsed.prefs) ? parsed.prefs : parsed)
  } catch {
    return {}
  }
}

export function savePrefs(storage: PrefsStorage | null, p: PrefsState): boolean {
  if (!storage) return false
  try {
    storage.setItem(PREFS_STORAGE_KEY, JSON.stringify({ version: PREFS_VERSION, prefs: prefsSnapshot(p) }))
    return true
  } catch {
    // Quota or privacy mode: settings still work for this session.
    return false
  }
}

/** Where `storage` events come from (window; tests pass an EventTarget). */
export type PrefsEventSource = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

export interface PrefsPersistenceOptions {
  readonly storage?: PrefsStorage | null
  /** Write delay after the last change (resizing writes many times). Default 250 ms. */
  readonly debounceMs?: number
  /** Source of cross-tab `storage` events (default: window). */
  readonly events?: PrefsEventSource | null
}

function sameValue(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

/**
 * Hydrate `store.prefs` from storage, then write every change back
 * (debounced; flushed on `pagehide`). Returns an uninstall function that
 * flushes a pending write.
 *
 * Several tabs share the stored prefs, so a tab never writes back values it
 * did not change: settings changed in another tab arrive through the
 * `storage` event (applied without a write-back), and each write first
 * merges what is stored now, keeping only this tab's own changes on top.
 * So a long-lived tab resizing a dock cannot revert Expert mode chosen in
 * another tab.
 */
export function installPrefsPersistence(store: AppStore, opts: PrefsPersistenceOptions = {}): () => void {
  const storage = opts.storage === undefined ? defaultPrefsStorage() : opts.storage
  const delay = opts.debounceMs ?? 250
  const loaded = loadPrefs(storage)
  if (Object.keys(loaded).length > 0) store.setState((s) => ({ prefs: { ...s.prefs, ...loaded } }))

  // The prefs as last synced with storage: a key whose value differs from it was changed in this tab.
  let base: PrefsState = prefsSnapshot(store.getState().prefs)
  const changedHere = (p: PrefsState, k: PrefKey): boolean => !sameValue(p[k], base[k])
  let applyingRemote = false

  /** Take stored values for every key this tab has not changed (no write-back), and remember them as synced. */
  const adopt = (stored: Partial<PrefsState>): void => {
    const p = store.getState().prefs
    const patch: Record<string, unknown> = {}
    const nextBase: Record<string, unknown> = { ...base }
    for (const k of Object.keys(stored) as PrefKey[]) {
      const v = stored[k]
      if (!changedHere(p, k) && !sameValue(v, p[k])) patch[k] = v
      nextBase[k] = v
    }
    base = nextBase as unknown as PrefsState
    if (Object.keys(patch).length === 0) return
    applyingRemote = true
    try {
      store.setState((s) => ({ prefs: { ...s.prefs, ...(patch as Partial<PrefsState>) } }))
    } finally {
      applyingRemote = false
    }
  }

  let timer: ReturnType<typeof setTimeout> | null = null
  const flush = (): void => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    // Merge another tab's writes first (also covers a missed storage event), then write.
    adopt(loadPrefs(storage))
    const p = store.getState().prefs
    if (savePrefs(storage, p)) base = prefsSnapshot(p)
  }
  const stop = store.subscribe(
    (s) => s.prefs,
    () => {
      if (applyingRemote) return
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(flush, delay)
    },
  )
  const onHide = (): void => {
    if (timer !== null) flush()
  }
  const onStorage = (e: Event): void => {
    const { key, newValue } = e as StorageEvent
    if (key !== PREFS_STORAGE_KEY || !newValue) return
    try {
      const parsed: unknown = JSON.parse(newValue)
      if (!isRecord(parsed)) return
      adopt(sanitizePrefs(isRecord(parsed.prefs) ? parsed.prefs : parsed))
    } catch {
      // A garbled write from another tab: keep ours.
    }
  }
  const win = typeof window !== 'undefined' ? window : null
  const events = opts.events === undefined ? win : opts.events
  win?.addEventListener('pagehide', onHide)
  events?.addEventListener('storage', onStorage)
  return () => {
    stop()
    win?.removeEventListener('pagehide', onHide)
    events?.removeEventListener('storage', onStorage)
    if (timer !== null) flush()
  }
}
