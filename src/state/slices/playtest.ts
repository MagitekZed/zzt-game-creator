/**
 * Playtest slice (UI-SPEC §17, §24.2).
 *
 * INITIAL STUB by WP0a — owned and completed by WP10 (PlaytestController:
 * buildPlaytest, iframe lifecycle, postMessage protocol). The state machine
 * transitions below are placeholders: `start` only records the request.
 * While `status !== 'idle'` the input dispatcher is in 'playtest' scope.
 */

import type { SliceCreator } from '../store'
import type { PlaytestOptions } from '../types'

export type PlaytestStatus = 'idle' | 'building' | 'booting' | 'running' | 'error'
export type PlaytestKind = 'world' | 'board' | 'cursor'

export interface PlaytestOrigin {
  readonly kind: PlaytestKind
  readonly boardIndex: number
  readonly x?: number
  readonly y?: number
}

/** Boot steps shown in the status chip (§17.2). */
export type PlaytestStep = 'build' | 'start' | 'pressP' | 'playing' | null

export interface PlaytestState {
  readonly status: PlaytestStatus
  readonly origin: PlaytestOrigin | null
  readonly options: PlaytestOptions
  readonly step: PlaytestStep
  readonly error?: string
}

export interface PlaytestActions {
  start(kind: PlaytestKind): void
  restart(): void
  stop(): void
  setOptions(p: Partial<PlaytestOptions>): void
  injectCheat(text: string): void
}

export type PlaytestSlice = PlaytestState & PlaytestActions

export const DEFAULT_PLAYTEST_OPTIONS: PlaytestOptions = Object.freeze({
  autoP: true,
  delayMs: 1000,
  hideEditor: true,
  blink: true,
  volume: 0.2,
  remember: true,
  overrides: Object.freeze({}),
})

export const createPlaytestSlice: SliceCreator<PlaytestSlice> = (set, get) => {
  const setPlaytest = (p: Partial<PlaytestState>): void => set((s) => ({ playtest: { ...s.playtest, ...p } }))

  return {
    status: 'idle',
    origin: null,
    options: DEFAULT_PLAYTEST_OPTIONS,
    step: null,

    start(kind) {
      const e = get().editor
      const origin: PlaytestOrigin =
        kind === 'cursor' ? { kind, boardIndex: e.boardIndex, x: e.cursor.x, y: e.cursor.y } : { kind, boardIndex: kind === 'world' ? get().doc.world.info.currentBoard : e.boardIndex }
      setPlaytest({ status: 'building', origin, step: 'build', error: undefined })
    },

    restart() {
      if (get().playtest.status !== 'idle') setPlaytest({ status: 'building', step: 'build', error: undefined })
    },

    stop() {
      setPlaytest({ status: 'idle', step: null, error: undefined })
    },

    setOptions(p) {
      setPlaytest({ options: { ...get().playtest.options, ...p } })
    },

    injectCheat(text) {
      console.warn(`playtest.injectCheat(${JSON.stringify(text)}): not implemented yet (WP10)`)
    },
  }
}
