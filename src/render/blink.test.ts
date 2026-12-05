/**
 * BlinkClock: Zeta's 0.534 s full blink cycle (02-elements.md §14.2,
 * 05-ecosystem-and-playtest.md B.4.1 / C.3), driven by an injected clock.
 */

import { describe, expect, it } from 'vitest'
import { BLINK_CYCLE_MS, BLINK_CYCLE_SECONDS, BlinkClock, sharedBlinkClock } from './blink'

/** Manual time + timers. */
function fakeTime() {
  let now = 0
  let nextId = 1
  const timers = new Map<number, { at: number; fn: () => void }>()
  return {
    now: () => now,
    setTimer: (fn: () => void, ms: number): unknown => {
      const id = nextId++
      timers.set(id, { at: now + ms, fn })
      return id
    },
    clearTimer: (h: unknown) => {
      timers.delete(h as number)
    },
    pending: () => timers.size,
    advance(ms: number) {
      const end = now + ms
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (due === undefined) break
        timers.delete(due[0])
        now = due[1].at
        due[1].fn()
      }
      now = end
    },
  }
}

describe('BlinkClock', () => {
  it('uses a 0.534 s full cycle by default', () => {
    expect(BLINK_CYCLE_SECONDS).toBe(0.534)
    expect(BLINK_CYCLE_MS).toBe(534)
    expect(new BlinkClock().cycleMs).toBe(534)
  })

  it('is on for the first half-cycle and off for the second', () => {
    const t = fakeTime()
    const clock = new BlinkClock(t)
    expect(clock.blinkOn).toBe(true)
    t.advance(266)
    expect(clock.blinkOn).toBe(true)
    t.advance(1) // 267 = 534 / 2
    expect(clock.blinkOn).toBe(false)
    t.advance(267) // 534
    expect(clock.blinkOn).toBe(true)
  })

  it('notifies subscribers on every phase change and stops after unsubscribe', () => {
    const t = fakeTime()
    const clock = new BlinkClock(t)
    expect(t.pending()).toBe(0) // idle without subscribers
    const seen: boolean[] = []
    const unsubscribe = clock.subscribe((on) => seen.push(on))
    expect(t.pending()).toBe(1)
    t.advance(534 * 2)
    expect(seen).toEqual([false, true, false, true])
    unsubscribe()
    expect(t.pending()).toBe(0)
    t.advance(534)
    expect(seen).toHaveLength(4)
  })

  it('supports several subscribers and unsubscribe(listener)', () => {
    const t = fakeTime()
    const clock = new BlinkClock(t)
    const a: boolean[] = []
    const b: boolean[] = []
    const la = (on: boolean) => a.push(on)
    clock.subscribe(la)
    clock.subscribe((on) => b.push(on))
    t.advance(267)
    clock.unsubscribe(la)
    t.advance(267)
    expect(a).toEqual([false])
    expect(b).toEqual([false, true])
  })

  it('pause holds a phase (default visible) and resume restarts the cycle', () => {
    const t = fakeTime()
    const clock = new BlinkClock(t)
    const seen: boolean[] = []
    clock.subscribe((on) => seen.push(on))
    t.advance(300) // off
    expect(seen).toEqual([false])
    clock.pause()
    expect(clock.paused).toBe(true)
    expect(clock.blinkOn).toBe(true)
    expect(seen).toEqual([false, true])
    expect(t.pending()).toBe(0)
    t.advance(5000)
    expect(seen).toEqual([false, true])
    clock.resume()
    expect(clock.paused).toBe(false)
    expect(clock.blinkOn).toBe(true)
    t.advance(267)
    expect(seen).toEqual([false, true, false])
    clock.pause(false)
    expect(clock.blinkOn).toBe(false)
    expect(seen).toEqual([false, true, false]) // already off: no event
  })

  it('a late subscriber is resynced, so it hears the next change', () => {
    const t = fakeTime()
    const clock = new BlinkClock(t)
    t.advance(300) // off while idle
    const seen: boolean[] = []
    clock.subscribe((on) => seen.push(on))
    expect(clock.blinkOn).toBe(false)
    t.advance(234) // 534: on
    expect(seen).toEqual([true])
  })

  it('a throwing listener does not stop the clock', () => {
    const t = fakeTime()
    const clock = new BlinkClock(t)
    clock.subscribe(() => {
      throw new Error('boom')
    })
    expect(() => t.advance(267)).toThrow('boom')
    expect(t.pending()).toBe(1)
    clock.dispose()
    expect(t.pending()).toBe(0)
  })

  it('custom cycle and validation', () => {
    expect(new BlinkClock({ cycleMs: 1000 }).cycleMs).toBe(1000)
    expect(() => new BlinkClock({ cycleMs: 0 })).toThrow(RangeError)
  })

  it('sharedBlinkClock is a singleton', () => {
    expect(sharedBlinkClock()).toBe(sharedBlinkClock())
  })
})
