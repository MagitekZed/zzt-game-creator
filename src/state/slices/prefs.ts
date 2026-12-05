/**
 * Preferences slice (UI-SPEC §21 settings + layout defaults + onboarding).
 *
 * INITIAL STUB by WP0a — owned and completed by WP1 (persistence to
 * IndexedDB, Settings dialog). The state shape and actions are the contract;
 * the simple actions here already work.
 */

import type { SliceCreator } from '../store'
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
}

export type PrefsSlice = PrefsState & PrefsActions

export const DEFAULT_PREFS: PrefsState = Object.freeze({
  experience: 'basic',
  uiScale: 1,
  showTips: true,
  hoverCard: 'auto',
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

export const createPrefsSlice: SliceCreator<PrefsSlice> = (set) => {
  const setPrefs = (fn: (p: PrefsState) => Partial<PrefsState>): void => set((s) => ({ prefs: { ...s.prefs, ...fn(s.prefs) } }))

  return {
    ...DEFAULT_PREFS,

    set(k, v) {
      setPrefs(() => {
        const patch: Partial<PrefsState> = { [k]: v }
        // Choosing the ZZT 3.2 preset sets placement prompts to Always (changeable), §1.1.
        if (k === 'keymap' && v === 'zzt') return { ...patch, placementPrompts: 'always' }
        return patch
      })
    },

    resetKeymap(preset) {
      setPrefs((p) => {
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
  }
}
