/**
 * Small React helpers for the onboarding surfaces.
 */

import { useEffect, useState, useSyncExternalStore } from 'react'
import { prefersReducedMotion } from '../../styles/tokens'
import { useStore } from '../../../state/store'
import { tutorialStore } from './tutorialStore'
import type { TutorialUi } from './tutorialStore'

/** Select from the tutorial UI store (return primitives or stable references). */
export function useTutorialUi<T>(selector: (s: TutorialUi) => T): T {
  return useSyncExternalStore(
    tutorialStore.subscribe,
    () => selector(tutorialStore.getState()),
    () => selector(tutorialStore.getState()),
  )
}

/** Reduced motion: Settings (prefs.reducedMotion) wins over the system setting. */
export function useReducedMotion(): boolean {
  const pref = useStore((s) => s.prefs.reducedMotion)
  if (pref === 'always') return true
  if (pref === 'never') return false
  return prefersReducedMotion()
}

export interface WellAnchor {
  /** Left edge of the canvas well (CSS px, viewport). */
  readonly left: number
  /** Distance from the well's bottom edge to the viewport bottom. */
  readonly bottom: number
}

function measureWell(): WellAnchor {
  if (typeof document === 'undefined') return { left: 0, bottom: 0 }
  const el = document.querySelector('[data-region="board"]')
  const vh = typeof window === 'undefined' ? 0 : window.innerHeight
  if (el) {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) return { left: Math.round(r.left), bottom: Math.round(vh - r.bottom) }
  }
  const status = document.querySelector('[data-region="statusBar"]')
  const statusH = status ? Math.round(status.getBoundingClientRect().height) : 28
  return { left: 0, bottom: statusH }
}

/** Where the board well is, re-measured on resize and every 400 ms while mounted (docks can change). */
export function useWellAnchor(active: boolean): WellAnchor {
  const [anchor, setAnchor] = useState<WellAnchor>(() => measureWell())
  useEffect(() => {
    if (!active) return
    const update = (): void => {
      const next = measureWell()
      setAnchor((a) => (a.left === next.left && a.bottom === next.bottom ? a : next))
    }
    update()
    window.addEventListener('resize', update)
    const t = window.setInterval(update, 400)
    return () => {
      window.removeEventListener('resize', update)
      window.clearInterval(t)
    }
  }, [active])
  return anchor
}
