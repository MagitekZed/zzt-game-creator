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
  /** The container element focus was moved into at open time. */
  const openedIn = useRef<HTMLElement | null>(null)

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
      const el = container.current
      openedIn.current = el
      const now = activeElement()
      // Re-run while focus is already inside (StrictMode's simulated remount):
      // keep the element focus came from, not one of our own.
      if (!(now && el?.contains(now))) returnTo.current = now
      if (el && latest.current.autoFocus !== false) focusInitial(el, latest.current.initialFocus?.current)
    } else if (wasOpen.current) {
      wasOpen.current = false
      giveBack()
    }
    // giveBack reads refs only.
  }, [open, container])

  // Unmounted while open: the container is gone, so focus fell to <body>.
  // Deferred to after the commit and skipped while the container is still in
  // the document: StrictMode (dev) runs this cleanup and then re-mounts the
  // same container at once, and returning focus in between would blur a
  // popover that closes on focus-out (it would close 2 ms after opening).
  useLayoutEffect(() => {
    return () => {
      if (!wasOpen.current) return
      const el = container.current ?? openedIn.current
      queueMicrotask(() => {
        if (el?.isConnected) return
        giveBack()
      })
    }
  }, [])
}
