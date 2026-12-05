/**
 * Onboarding state.
 *
 * - Persistent progress lives in `prefs.onboarding` (WP1 persists prefs):
 *   `welcomeDone`, `tourStep` (null = no tour; 0..5 steps; 6 finish card;
 *   7 bonus), `completed` ('tour:<step>', 'tour', 'tour:bonus'),
 *   `tipsSeen` (tip ids), `sessions` (app starts).
 * - Transient UI state (minimised card, stall pulse, Show me sequence,
 *   step-done animation, celebration, pending tips) lives in the vanilla
 *   store below, so the engine, CoachCard, SpotlightRing and Celebration
 *   (mounted separately by the shell) share it without React context.
 */

import { createStore } from 'zustand/vanilla'
import type { OnboardingState } from '../../../state/slices/prefs'
import type { AppStore } from '../../../state/store'
import type { TargetId } from './targets'
import type { TipId } from './tips'
import { BONUS_STEP_INDEX, FINISH_STEP, TOUR_LENGTH, TOUR_STEPS } from './steps'

export interface TutorialUiState {
  readonly minimised: boolean
  /** The user stalled 20 s on the current step: pulse once, make Show me primary. */
  readonly stalled: boolean
  /** Step index playing its "done" animation, or null. */
  readonly doneStep: number | null
  /** Show me: targets ringed in turn, and the current index. */
  readonly showMe: { readonly targets: readonly TargetId[]; readonly index: number } | null
  /** Increments to fire the finish celebration. */
  readonly celebrate: number
  /** Tips waiting to be shown (first first). */
  readonly pendingTips: readonly TipId[]
}

export interface TutorialUiActions {
  setMinimised(b: boolean): void
  setStalled(b: boolean): void
  setDoneStep(i: number | null): void
  startShowMe(targets: readonly TargetId[]): void
  advanceShowMe(): void
  stopShowMe(): void
  fireCelebration(): void
  queueTip(id: TipId): void
  dropTip(id: TipId): void
  reset(): void
}

export type TutorialUi = TutorialUiState & TutorialUiActions

const INITIAL: TutorialUiState = { minimised: false, stalled: false, doneStep: null, showMe: null, celebrate: 0, pendingTips: [] }

export function createTutorialStore() {
  return createStore<TutorialUi>()((set, get) => ({
    ...INITIAL,
    setMinimised: (minimised) => set({ minimised }),
    setStalled: (stalled) => set(get().stalled === stalled ? {} : { stalled }),
    setDoneStep: (doneStep) => set({ doneStep }),
    startShowMe: (targets) => set(targets.length === 0 ? { showMe: null } : { showMe: { targets, index: 0 }, stalled: false }),
    advanceShowMe: () => {
      const s = get().showMe
      if (!s) return
      set({ showMe: s.index + 1 < s.targets.length ? { ...s, index: s.index + 1 } : null })
    },
    stopShowMe: () => set({ showMe: null }),
    fireCelebration: () => set({ celebrate: get().celebrate + 1 }),
    queueTip: (id) => {
      if (!get().pendingTips.includes(id)) set({ pendingTips: [...get().pendingTips, id] })
    },
    dropTip: (id) => set({ pendingTips: get().pendingTips.filter((t) => t !== id) }),
    reset: () => set({ minimised: false, stalled: false, doneStep: null, showMe: null }),
  }))
}

export type TutorialStore = ReturnType<typeof createTutorialStore>

/** The app's tutorial UI store. */
export const tutorialStore: TutorialStore = createTutorialStore()

// ---------------------------------------------------------------------------
// prefs.onboarding transitions (pure)
// ---------------------------------------------------------------------------

function addDone(list: readonly string[], ...ids: string[]): string[] {
  const out = [...list]
  for (const id of ids) if (!out.includes(id)) out.push(id)
  return out
}

export function startTourState(o: OnboardingState): OnboardingState {
  return { ...o, tourStep: 0, completed: o.completed.filter((c) => !c.startsWith('tour')) }
}

/** After step `index` was completed (or skipped): the next tourStep and completion marks. */
export function advanceTourState(o: OnboardingState, index: number, skipped = false): OnboardingState {
  if (index === BONUS_STEP_INDEX) return { ...o, tourStep: null, completed: skipped ? o.completed : addDone(o.completed, 'tour:bonus') }
  if (index < 0 || index >= TOUR_LENGTH) return o
  const completed = skipped ? o.completed : addDone(o.completed, `tour:${TOUR_STEPS[index].id}`)
  if (index + 1 < TOUR_LENGTH) return { ...o, tourStep: index + 1, completed }
  return { ...o, tourStep: FINISH_STEP, completed: addDone(completed, 'tour') }
}

export function endTourState(o: OnboardingState): OnboardingState {
  return { ...o, tourStep: null }
}

export function bonusState(o: OnboardingState): OnboardingState {
  return { ...o, tourStep: BONUS_STEP_INDEX }
}

export function markTipSeenState(o: OnboardingState, id: string): OnboardingState {
  return o.tipsSeen.includes(id) ? o : { ...o, tipsSeen: [...o.tipsSeen, id] }
}

// ---------------------------------------------------------------------------
// Store-bound helpers
// ---------------------------------------------------------------------------

/** World created for the tutorial (UI-SPEC §18.3). */
export const TUTORIAL_WORLD_NAME = 'MYFIRST'

export function updateOnboarding(store: AppStore, fn: (o: OnboardingState) => OnboardingState): void {
  const prefs = store.getState().prefs
  const next = fn(prefs.onboarding)
  if (next !== prefs.onboarding) prefs.set('onboarding', next)
}
