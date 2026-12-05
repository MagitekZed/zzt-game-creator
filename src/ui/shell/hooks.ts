/**
 * Small React helpers for the shell.
 */

import { useEffect, useState, useSyncExternalStore } from 'react'
import { useCommandRegistry } from '../../state/commands'
import { formatKeySpec } from '../../state/keymaps'
import { useCommandKeys } from '../input/useCommand'

type Size = { readonly width: number; readonly height: number }

const FALLBACK: Size = { width: 1920, height: 960 }
let current: Size = FALLBACK

/** The window size, as a stable object while it does not change (useSyncExternalStore snapshot). */
function readSize(): Size {
  if (typeof window === 'undefined') return FALLBACK
  const w = window.innerWidth
  const h = window.innerHeight
  if (w !== current.width || h !== current.height) current = { width: w, height: h }
  return current
}

function subscribeResize(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener('resize', cb)
  return () => window.removeEventListener('resize', cb)
}

/** Browser content size (re-renders on resize). */
export function useWindowSize(): Size {
  return useSyncExternalStore(subscribeResize, readSize, () => FALLBACK)
}

/**
 * Keeps something mounted for `exitMs` after `open` turns false so it can
 * play an exit animation. `state` is 'open' or 'closed' (data-state).
 */
export function usePresence(open: boolean, exitMs: number): { mounted: boolean; state: 'open' | 'closed' } {
  const [mounted, setMounted] = useState(open)
  useEffect(() => {
    if (open) {
      setMounted(true)
      return
    }
    const t = setTimeout(() => setMounted(false), exitMs)
    return () => clearTimeout(t)
  }, [open, exitMs])
  return { mounted: open || mounted, state: open ? 'open' : 'closed' }
}

/** A value that only becomes true after `delayMs` of `on` (e.g. a spinner shown after 300 ms). */
export function useDelayedFlag(on: boolean, delayMs: number): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!on) {
      setShown(false)
      return
    }
    const t = setTimeout(() => setShown(true), delayMs)
    return () => clearTimeout(t)
  }, [on, delayMs])
  return on && shown
}

/** Re-render every `ms` (relative times). */
export function useTicker(ms: number, active = true): number {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setN((x) => x + 1), ms)
    return () => clearInterval(t)
  }, [ms, active])
  return n
}

/** The first key of a command for the active preset ('Ctrl+K'), '' when unbound: for tooltips and buttons. */
export function useFirstKeyLabel(id: string): string {
  const registry = useCommandRegistry()
  const specs = useCommandKeys(id)
  return specs.length > 0 ? formatKeySpec(specs[0], registry.platform) : ''
}
