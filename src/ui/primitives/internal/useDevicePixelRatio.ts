import { useEffect, useState } from 'react'

function current(): number {
  return typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1
}

/**
 * window.devicePixelRatio, re-read when it changes (window dragged to
 * another monitor, browser zoom) via a `(resolution: Xdppx)` media query
 * (UI-SPEC §2.3).
 */
export function useDevicePixelRatio(): number {
  const [dpr, setDpr] = useState(current)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(`(resolution: ${dpr}dppx)`)
    const onChange = () => setDpr(current())
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [dpr])
  return dpr
}
