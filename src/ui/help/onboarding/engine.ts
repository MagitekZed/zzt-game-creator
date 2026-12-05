/**
 * The tutorial and tip engine (UI-SPEC §18.3–18.5), as plain store
 * subscriptions so it can be tested without React. TutorialEngine mounts it
 * once for the app store.
 *
 * - First run: after the prefs had time to load, opens the Welcome sheet
 *   (dialog kind 'welcome') unless prefs.onboarding.welcomeDone, and counts
 *   the session (prefs.onboarding.sessions).
 * - Tour: on each committed document change / playtest return / save,
 *   checks the current step's detector; when it passes, plays the "done"
 *   state and advances prefs.onboarding.tourStep. Stalling 20 s on a step
 *   sets `stalled` (the card pulses, Show me becomes primary).
 * - Tips: compares snapshots of the document, meters and lint results and
 *   queues tips that have not been seen (only while Show tips is on).
 */

import type { AppStore, RootState } from '../../../state/store'
import { BONUS_STEP_INDEX, NO_EVENTS, TOUR_LENGTH, isStepDone, stepAt, tourBaseline } from './steps'
import type { TourBaseline, TourEvents } from './steps'
import { detectTips, tipSnapshot } from './tips'
import type { TipSnapshot } from './tips'
import { advanceTourState, updateOnboarding } from './tutorialStore'
import type { TutorialStore } from './tutorialStore'

export const WELCOME_DIALOG_ID = 'welcome'

export interface EngineOptions {
  readonly now?: () => number
  /** Stall delay (UI-SPEC §18.4: 20 s). */
  readonly stallMs?: number
  /** How long the "done" state shows before the next step (checkbox 260 ms + 300 ms pause). */
  readonly doneMs?: number
  /** Wait before the first-run check so persisted prefs can load. null = no welcome/session handling. */
  readonly welcomeDelayMs?: number | null
}

export const STALL_MS = 20_000
export const DONE_MS = 600
export const WELCOME_DELAY_MS = 900

/** Starts the engine; returns the stop function. */
export function startTutorialEngine(store: AppStore, ui: TutorialStore, opts: EngineOptions = {}): () => void {
  const now = opts.now ?? (() => Date.now())
  const stallMs = opts.stallMs ?? STALL_MS
  const doneMs = opts.doneMs ?? DONE_MS
  const welcomeDelay = opts.welcomeDelayMs === undefined ? WELCOME_DELAY_MS : opts.welcomeDelayMs

  let step: number | null = null
  let baseline: TourBaseline = tourBaseline(store.getState().doc.world)
  let events: TourEvents = NO_EVENTS
  let playStartedAt: number | null = null
  let playRunningAt: number | null = null
  let stallTimer: ReturnType<typeof setTimeout> | null = null
  let doneTimer: ReturnType<typeof setTimeout> | null = null
  let welcomeTimer: ReturnType<typeof setTimeout> | null = null
  let tipPrev: TipSnapshot | null = null

  const clearTimers = (): void => {
    if (stallTimer !== null) clearTimeout(stallTimer)
    if (doneTimer !== null) clearTimeout(doneTimer)
    stallTimer = null
    doneTimer = null
  }

  const complete = (index: number): void => {
    if (stallTimer !== null) clearTimeout(stallTimer)
    stallTimer = null
    ui.getState().stopShowMe()
    ui.getState().setDoneStep(index)
    doneTimer = setTimeout(() => {
      doneTimer = null
      ui.getState().setDoneStep(null)
      updateOnboarding(store, (o) => (o.tourStep === index ? advanceTourState(o, index) : o))
      if (index === TOUR_LENGTH - 1) ui.getState().fireCelebration()
    }, doneMs)
  }

  const evaluate = (): void => {
    if (step === null) return
    const def = stepAt(step)
    if (!def || def.manual) return
    if (ui.getState().doneStep !== null) return
    const s = store.getState()
    // Committed changes only, except while writing code: code sessions keep a
    // transaction open as long as the editor is in use (WP6).
    if (s.doc.txn !== null && def.id !== 'talk') return
    if (isStepDone(def.id, { world: s.doc.world, baseline, events })) complete(step)
  }

  const onStep = (next: number | null): void => {
    clearTimers()
    ui.getState().reset()
    step = next
    baseline = tourBaseline(store.getState().doc.world)
    events = NO_EVENTS
    const def = next === null ? null : stepAt(next)
    if (def && !def.manual) stallTimer = setTimeout(() => ui.getState().setStalled(true), stallMs)
    if (next !== null && next >= TOUR_LENGTH && next !== BONUS_STEP_INDEX) return
    evaluate()
  }

  const checkTips = (s: RootState): void => {
    if (s.doc.txn !== null) return
    const snap = tipSnapshot(s)
    const fired = detectTips(tipPrev, snap)
    tipPrev = snap
    if (!s.prefs.showTips) return
    const seen = s.prefs.onboarding.tipsSeen
    for (const id of fired) if (!seen.includes(id)) ui.getState().queueTip(id)
  }

  const unsubs: (() => void)[] = []

  unsubs.push(store.subscribe((s) => s.prefs.onboarding.tourStep, onStep, { fireImmediately: true }))

  unsubs.push(
    store.subscribe((s, prev) => {
      // World replaced (open / new / restore): fresh baseline for the current step.
      if (s.doc.worldId !== prev.doc.worldId) {
        baseline = tourBaseline(s.doc.world)
      }
      const docChanged = s.doc.world !== prev.doc.world || s.doc.txn !== prev.doc.txn
      if (docChanged) evaluate()

      // Playtest: count how long it ran (from 'running', else from the first non-idle state).
      const st = s.playtest.status
      const was = prev.playtest.status
      if (st !== was) {
        if (was === 'idle' && st !== 'idle') {
          playStartedAt = now()
          playRunningAt = null
        }
        if (st === 'running' && playRunningAt === null) playRunningAt = now()
        if (st === 'idle' && was !== 'idle') {
          const from = playRunningAt ?? playStartedAt
          if (from !== null && was !== 'error') events = { ...events, playedMs: Math.max(events.playedMs, now() - from) }
          playStartedAt = null
          playRunningAt = null
          evaluate()
        }
      }

      // Save succeeded (WP8 stamps files.savedAt on every successful file write).
      if (s.files.savedAt !== prev.files.savedAt && s.files.savedAt !== null) {
        events = { ...events, saved: true }
        evaluate()
      }

      if (docChanged || s.validation.meters !== prev.validation.meters || s.validation.oop !== prev.validation.oop || s.doc.worldId !== prev.doc.worldId) {
        checkTips(s)
      }
    }),
  )
  tipPrev = tipSnapshot(store.getState())

  // Drop queued tips when Show tips is turned off.
  unsubs.push(
    store.subscribe(
      (s) => s.prefs.showTips,
      (on) => {
        if (!on) for (const id of ui.getState().pendingTips) ui.getState().dropTip(id)
      },
    ),
  )

  if (welcomeDelay !== null) {
    welcomeTimer = setTimeout(() => {
      welcomeTimer = null
      const s = store.getState()
      updateOnboarding(store, (o) => ({ ...o, sessions: o.sessions + 1 }))
      if (!s.prefs.onboarding.welcomeDone && s.view.dialogs.length === 0 && s.playtest.status === 'idle') {
        s.view.openDialog({ kind: 'welcome', id: WELCOME_DIALOG_ID })
      }
    }, welcomeDelay)
    // Prefs that load late may say the welcome was already done: close it again.
    unsubs.push(
      store.subscribe(
        (s) => s.prefs.onboarding.welcomeDone,
        (done) => {
          if (done) {
            const s = store.getState()
            if (s.view.dialogs.some((d) => d.id === WELCOME_DIALOG_ID)) s.view.closeDialog(WELCOME_DIALOG_ID)
          }
        },
      ),
    )
  }

  return () => {
    clearTimers()
    if (welcomeTimer !== null) clearTimeout(welcomeTimer)
    for (const u of unsubs) u()
  }
}

/** Mark step `index` done by hand (the Next button of step 1, Skip step). */
export function finishStepNow(store: AppStore, ui: TutorialStore, index: number, skipped: boolean): void {
  ui.getState().reset()
  updateOnboarding(store, (o) => (o.tourStep === index ? advanceTourState(o, index, skipped) : o))
  if (index === TOUR_LENGTH - 1) ui.getState().fireCelebration()
}
