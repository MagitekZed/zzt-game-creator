import { useEffect, useState } from 'react'

export type PresenceState = 'open' | 'closed'

/**
 * Keeps a closing element mounted for `exitMs` so its exit animation can
 * play. Style the exit with `[data-state='closed']`.
 */
export function usePresence(open: boolean, exitMs: number): { mounted: boolean; state: PresenceState } {
  const [lingering, setLingering] = useState(open)

  useEffect(() => {
    if (open) {
      setLingering(true)
      return
    }
    if (exitMs <= 0) {
      setLingering(false)
      return
    }
    const t = setTimeout(() => setLingering(false), exitMs)
    return () => clearTimeout(t)
  }, [open, exitMs])

  return { mounted: open || lingering, state: open ? 'open' : 'closed' }
}
