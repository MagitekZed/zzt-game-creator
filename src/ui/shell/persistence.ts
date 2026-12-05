/**
 * App-level preference wiring (WP1): persist prefs in localStorage, apply
 * them at start-up (prefs.layout → view.layout, default overlays, blink,
 * rulers, Stats under tiles in Expert) and keep the DOM in sync
 * (reduced-motion override and the UI scale on <html>).
 * Dock sizes the user changes (view.layout) flow back into prefs.layout.
 *
 * `ensureAppPersistence()` runs once for the app store when the shell module
 * loads (before bootstrap and the first render), so every package sees the
 * user's prefs from the start.
 */

import { appStore } from '../../state/store'
import type { AppStore } from '../../state/store'
import { installPrefsPersistence } from '../../state/slices/prefs'
import type { PrefsPersistenceOptions, PrefsState } from '../../state/slices/prefs'
import type { OverlayFlags } from '../../state/types'
import { prefersReducedMotion } from '../styles/tokens'

/** Whether motion is reduced for this user (setting first, then the OS). */
export function motionReduced(p: Pick<PrefsState, 'reducedMotion'>): boolean {
  if (p.reducedMotion === 'always') return true
  if (p.reducedMotion === 'never') return false
  return prefersReducedMotion()
}

/**
 * Overlay flags implied by prefs: the defaults, rulers, blink (Still under
 * reduced motion), and Stats under tiles, which is on in Expert mode unless
 * the user chose a default for it (§5.3 "Off (On in Expert)").
 */
export function overlaysFromPrefs(p: PrefsState): Partial<OverlayFlags> {
  const blink: OverlayFlags['blink'] = p.defaultOverlays.blink ?? (p.blink === 'still' || motionReduced(p) ? 'still' : 'animate')
  return { ...p.defaultOverlays, rulers: p.defaultOverlays.rulers ?? p.rulers, blink, statsUnder: p.defaultOverlays.statsUnder ?? p.experience === 'expert' }
}

/** §21 UI scale: the font tokens multiply by --ui-scale on <html> (board zoom is independent). */
export function applyUiScale(p: Pick<PrefsState, 'uiScale'>): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (p.uiScale === 1) root.style.removeProperty('--ui-scale')
  else root.style.setProperty('--ui-scale', String(p.uiScale))
}

/** prefs.layout → view.layout (start-up). */
export function applyLayoutPrefs(store: AppStore): void {
  const s = store.getState()
  const l = s.prefs.layout
  s.view.setLayout({
    leftWidth: l.leftWidth,
    rightWidth: l.rightWidth,
    codeWidth: l.codeWidth,
    leftCollapsed: l.leftCollapsed,
    rightCollapsed: l.rightCollapsed,
    brushCollapsed: l.brushCollapsed,
    drawer: { height: l.drawerHeight },
  })
}

export function applyMotionAttribute(p: Pick<PrefsState, 'reducedMotion'>): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (p.reducedMotion === 'always') root.setAttribute('data-motion', 'reduced')
  else if (p.reducedMotion === 'never') root.setAttribute('data-motion', 'full')
  else root.removeAttribute('data-motion')
}

/** Hydrate + persist prefs and wire them into the view. Returns an uninstall function. */
export function installShellPersistence(store: AppStore, opts: PrefsPersistenceOptions = {}): () => void {
  const stopPrefs = installPrefsPersistence(store, opts)
  applyMotionAttribute(store.getState().prefs)
  applyUiScale(store.getState().prefs)
  applyLayoutPrefs(store)
  store.getState().view.setOverlays(overlaysFromPrefs(store.getState().prefs))

  // view.layout sizes → prefs.layout (persisted).
  const stopLayout = store.subscribe(
    (s) => s.view.layout,
    (l) => {
      store.getState().prefs.setLayoutPrefs({
        leftWidth: l.leftWidth,
        rightWidth: l.rightWidth,
        codeWidth: l.codeWidth,
        leftCollapsed: l.leftCollapsed,
        rightCollapsed: l.rightCollapsed,
        brushCollapsed: l.brushCollapsed,
        drawerHeight: l.drawer.height,
      })
    },
  )
  // Settings that change overlays now (not only at the next start).
  const stopOverlays = store.subscribe(
    (s) => [s.prefs.rulers, s.prefs.blink, s.prefs.reducedMotion, s.prefs.defaultOverlays, s.prefs.experience] as const,
    ([rulers, blink, reducedMotion, defaults, experience], [pRulers, pBlink, pReduced, pDefaults, pExperience]) => {
      applyMotionAttribute({ reducedMotion })
      const v = store.getState().view
      const patch: { -readonly [K in keyof OverlayFlags]?: OverlayFlags[K] } = {}
      if (rulers !== pRulers) patch.rulers = rulers
      if (blink !== pBlink || reducedMotion !== pReduced) patch.blink = overlaysFromPrefs(store.getState().prefs).blink
      if (defaults !== pDefaults) {
        for (const k of Object.keys(defaults) as (keyof OverlayFlags)[]) {
          if (defaults[k] !== pDefaults[k]) (patch as Record<string, unknown>)[k] = defaults[k]
        }
      }
      // Switching Expert on or off follows with Stats under tiles, unless the user set a default for it.
      if (experience !== pExperience && defaults.statsUnder === undefined) patch.statsUnder = experience === 'expert'
      if (Object.keys(patch).length > 0) v.setOverlays(patch)
    },
    { equalityFn: (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3] && a[4] === b[4] },
  )
  const stopScale = store.subscribe(
    (s) => s.prefs.uiScale,
    (uiScale) => applyUiScale({ uiScale }),
  )
  return () => {
    stopScale()
    stopOverlays()
    stopLayout()
    stopPrefs()
  }
}

let appInstalled = false

/** Install for the app store once (idempotent). */
export function ensureAppPersistence(): void {
  if (appInstalled) return
  appInstalled = true
  installShellPersistence(appStore)
}
