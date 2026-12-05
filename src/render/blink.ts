/**
 * The text-mode blink clock (02-elements.md §14.2; 05-ecosystem-and-playtest.md
 * B.4.1, C.3): attribute bit 7 blinks with Zeta's default 0.534 s full cycle
 * (glyph shown for the first half, hidden for the second), so the editor
 * preview matches the playtest emulator. The real hardware rate is UNVERIFIED.
 *
 * Timers run only while someone is subscribed and the clock is not paused.
 * Phases are computed from elapsed time, so late timers never drift.
 */

/** Zeta's default `render.blink_cycle_duration`: 0.534 s for a full on+off cycle. */
export const BLINK_CYCLE_SECONDS = 0.534
export const BLINK_CYCLE_MS = BLINK_CYCLE_SECONDS * 1000

export type BlinkListener = (blinkOn: boolean) => void

export interface BlinkClockOptions {
  /** Full cycle length in ms (default BLINK_CYCLE_MS). */
  readonly cycleMs?: number
  /** Monotonic time source in ms (default performance.now, else Date.now). */
  readonly now?: () => number
  /** Timer functions (default globalThis.setTimeout / clearTimeout). Injected by tests. */
  readonly setTimer?: (fn: () => void, ms: number) => unknown
  readonly clearTimer?: (handle: unknown) => void
}

function defaultNow(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

export class BlinkClock {
  readonly cycleMs: number
  private readonly now: () => number
  private readonly setTimer: (fn: () => void, ms: number) => unknown
  private readonly clearTimer: (handle: unknown) => void
  private readonly listeners = new Set<BlinkListener>()
  private origin: number
  private timer: unknown = undefined
  private pausedPhase: boolean | undefined = undefined
  private lastPhase: boolean

  constructor(options: BlinkClockOptions = {}) {
    const cycle = options.cycleMs ?? BLINK_CYCLE_MS
    if (!(cycle > 0) || !Number.isFinite(cycle)) throw new RangeError(`cycleMs must be a positive number, got ${cycle}`)
    this.cycleMs = cycle
    this.now = options.now ?? defaultNow
    this.setTimer = options.setTimer ?? ((fn, ms) => globalThis.setTimeout(fn, ms))
    this.clearTimer = options.clearTimer ?? ((h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>))
    this.origin = this.now()
    this.lastPhase = true
  }

  /** The current phase: true = glyphs of blinking cells are visible. */
  get blinkOn(): boolean {
    if (this.pausedPhase !== undefined) return this.pausedPhase
    const half = this.cycleMs / 2
    const elapsed = Math.max(0, this.now() - this.origin)
    return Math.floor(elapsed / half) % 2 === 0
  }

  get paused(): boolean {
    return this.pausedPhase !== undefined
  }

  /**
   * Calls `listener` on every phase change (read `blinkOn` for the current
   * phase first). @returns a function that unsubscribes it.
   */
  subscribe(listener: BlinkListener): () => void {
    // An idle clock has not been tracking phase changes: resync.
    if (this.listeners.size === 0) this.lastPhase = this.blinkOn
    this.listeners.add(listener)
    this.schedule()
    return () => this.unsubscribe(listener)
  }

  unsubscribe(listener: BlinkListener): void {
    this.listeners.delete(listener)
    if (this.listeners.size === 0) this.cancel()
  }

  /**
   * Stops blinking and holds a phase (default: glyphs visible). Listeners are
   * told if the held phase differs from the last one they saw.
   */
  pause(holdPhase = true): void {
    this.cancel()
    this.pausedPhase = holdPhase
    this.emitIfChanged()
  }

  /** Restarts blinking with a fresh cycle (glyphs visible first). */
  resume(): void {
    if (this.pausedPhase === undefined) return
    this.pausedPhase = undefined
    this.origin = this.now()
    this.emitIfChanged()
    this.schedule()
  }

  /** Drops all listeners and stops the timer. */
  dispose(): void {
    this.listeners.clear()
    this.cancel()
  }

  private cancel(): void {
    if (this.timer !== undefined) {
      this.clearTimer(this.timer)
      this.timer = undefined
    }
  }

  private schedule(): void {
    if (this.timer !== undefined || this.listeners.size === 0 || this.pausedPhase !== undefined) return
    const half = this.cycleMs / 2
    const elapsed = Math.max(0, this.now() - this.origin)
    const wait = half - (elapsed % half)
    this.timer = this.setTimer(() => this.tick(), Math.max(1, Math.ceil(wait)))
  }

  private tick(): void {
    this.timer = undefined
    this.schedule() // before notifying, so a throwing listener cannot stop the clock
    this.emitIfChanged()
  }

  private emitIfChanged(): void {
    const phase = this.blinkOn
    if (phase === this.lastPhase) return
    this.lastPhase = phase
    for (const l of [...this.listeners]) l(phase)
  }
}

let shared: BlinkClock | undefined

/** One clock for the whole app, so every canvas blinks in step. */
export function sharedBlinkClock(): BlinkClock {
  shared ??= new BlinkClock()
  return shared
}
