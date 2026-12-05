/**
 * Playtest pre-flight requests (UI-SPEC §17.1). A tiny vanilla store, like
 * the pointer store: `guardPlaytest` (gate.ts) opens a request, the mounted
 * `PreflightSheet` (src/ui/validation) shows it under the Play button and
 * resolves it with "Fix first" (close) or "Play anyway" (`onPlay`).
 */

import { createStore } from 'zustand/vanilla'
import type { UiDiagnostic } from '../types'

export type PreflightKind = 'board' | 'world' | 'cursor' | 'with'

export interface PreflightRequest {
  readonly id: number
  readonly kind: PreflightKind
  readonly blockers: readonly UiDiagnostic[]
  readonly onPlay: () => void
  /** False when ZZT can't start this test even with the blockers (W-BC-1, W-HDR-2 for the world): only "Fix first" is offered. Default true. */
  readonly canPlayAnyway?: boolean
}

export interface PreflightState {
  readonly request: PreflightRequest | null
  /** Number of mounted PreflightSheets (0 → guardPlaytest falls back to a toast). */
  readonly mounted: number
  open(r: Omit<PreflightRequest, 'id'>): void
  close(): void
  /** "Play anyway": closes and starts the test. */
  playAnyway(): void
  mount(): () => void
}

let seq = 0

export const preflightStore = createStore<PreflightState>()((set, get) => ({
  request: null,
  mounted: 0,
  open(r) {
    seq++
    set({ request: { ...r, id: seq } })
  },
  close() {
    if (get().request) set({ request: null })
  },
  playAnyway() {
    const r = get().request
    set({ request: null })
    r?.onPlay()
  },
  mount() {
    set((s) => ({ mounted: s.mounted + 1 }))
    let done = false
    return () => {
      if (done) return
      done = true
      set((s) => ({ mounted: Math.max(0, s.mounted - 1) }))
    }
  },
}))
