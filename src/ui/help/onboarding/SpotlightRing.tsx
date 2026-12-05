/**
 * Tutorial spotlight (UI-SPEC §18.4): non-blocking — the target gets a 2 px
 * --accent ring and a glow pulsing .35↔.7 over 1200 ms; nothing is masked.
 * While a step runs its first target is ringed; Show me rings every target
 * in turn, 600 ms apart. Positioned imperatively every frame (no React
 * renders while the ring follows its target).
 */

import { useEffect, useRef, type ReactElement } from 'react'
import { useStore } from '../../../state/store'
import { cx } from '../../primitives'
import { useReducedMotion, useTutorialUi } from './hooks'
import { stepAt } from './steps'
import { resolveTarget } from './targets'
import type { TargetId } from './targets'
import { tutorialStore } from './tutorialStore'
import styles from './Onboarding.module.css'

export const SHOW_ME_INTERVAL_MS = 600
const PAD = 3

export function SpotlightRing(): ReactElement | null {
  const step = useStore((s) => s.prefs.onboarding.tourStep)
  const screen = useStore((s) => s.view.screen)
  const playing = useStore((s) => s.playtest.status !== 'idle')
  const minimised = useTutorialUi((s) => s.minimised)
  const showMe = useTutorialUi((s) => s.showMe)
  const doneStep = useTutorialUi((s) => s.doneStep)
  const reduced = useReducedMotion()
  const ringRef = useRef<HTMLDivElement | null>(null)

  const def = step === null ? null : stepAt(step)
  let target: TargetId | null = null
  if (screen === 'editor' && !playing && def) {
    if (showMe) target = showMe.targets[showMe.index] ?? null
    else if (!minimised && doneStep === null) target = def.targets[0] ?? null
  }

  // Show me: next target every 600 ms.
  useEffect(() => {
    if (!showMe) return
    const t = window.setTimeout(() => tutorialStore.getState().advanceShowMe(), SHOW_ME_INTERVAL_MS)
    return () => window.clearTimeout(t)
  }, [showMe])

  // Follow the target imperatively.
  useEffect(() => {
    const ring = ringRef.current
    if (!ring || target === null) return
    let el: HTMLElement | null = null
    let frame = 0
    let lastKey = ''
    const tick = (): void => {
      if (!el || !el.isConnected) el = resolveTarget(target)
      const r = el?.getBoundingClientRect()
      if (!r || r.width === 0 || r.height === 0) {
        if (lastKey !== 'hidden') ring.style.display = 'none'
        lastKey = 'hidden'
      } else {
        const key = `${r.left}|${r.top}|${r.width}|${r.height}`
        if (key !== lastKey) {
          ring.style.display = 'block'
          ring.style.left = `${Math.round(r.left - PAD)}px`
          ring.style.top = `${Math.round(r.top - PAD)}px`
          ring.style.width = `${Math.round(r.width + 2 * PAD)}px`
          ring.style.height = `${Math.round(r.height + 2 * PAD)}px`
          lastKey = key
        }
      }
      frame = window.requestAnimationFrame(tick)
    }
    tick()
    return () => window.cancelAnimationFrame(frame)
  }, [target])

  if (target === null) return null
  return <div ref={ringRef} className={cx(styles.ring, !reduced && styles.ringPulse)} data-target={target} aria-hidden="true" style={{ display: 'none' }} />
}
