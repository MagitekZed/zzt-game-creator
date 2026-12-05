import { useLayoutEffect, useRef, type RefObject } from 'react'
import { activeElement, focusInitial, restoreFocus } from './focus'

export interface FocusManagementOptions {
  /** Move focus into the container when it opens. Default true. */
  autoFocus?: boolean
  /** Element to focus first (default: first tabbable, else the container). */
  initialFocus?: RefObject<HTMLElement | null>
  /** Return focus when it closes (only if focus is inside it or on <body>). Default true. */
  returnFocus?: boolean
  /** Where to return focus when nothing had focus at open time (e.g. the anchor). */
  fallbackReturn?: () => HTMLElement | null
}

/**
 * Focus in on open, focus back on close.
 *
 * The return happens in a layout effect *setup* (not a cleanup): React
 * restores the pre-commit focus after its mutation phase, which would undo
 * a focus change made in a cleanup while the container is still mounted.
 */
export function useFocusManagement(
  open: boolean,
  container: RefObject<HTMLElement | null>,
  options: FocusManagementOptions = {},
): void {
  const latest = useRef(options)
  const returnTo = useRef<HTMLElement | null>(null)
  const wasOpen = useRef(false)

  useLayoutEffect(() => {
    latest.current = options
  })

  const giveBack = () => {
    const o = latest.current
    if (o.returnFocus === false) return
    const now = document.activeElement
    const inside = !now || now === document.body || (container.current?.contains(now) ?? false)
    if (inside) restoreFocus(returnTo.current ?? o.fallbackReturn?.() ?? null)
  }

  useLayoutEffect(() => {
    if (open) {
      wasOpen.current = true
      returnTo.current = activeElement()
      const el = container.current
      if (el && latest.current.autoFocus !== false) focusInitial(el, latest.current.initialFocus?.current)
    } else if (wasOpen.current) {
      wasOpen.current = false
      giveBack()
    }
    // giveBack reads refs only.
  }, [open, container])

  // Unmounted while open: the container is gone, so focus fell to <body>.
  useLayoutEffect(
    () => () => {
      if (wasOpen.current) giveBack()
    },
    [],
  )
}
