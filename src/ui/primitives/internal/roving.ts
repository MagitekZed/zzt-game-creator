/** Roving-focus helpers for radio groups, tab lists, toolbars and menus. */

/**
 * Index of the next enabled item from `from` in direction `dir` (+1 / -1),
 * wrapping around. Returns `from` if no other item is enabled, -1 if none is.
 */
export function nextEnabledIndex(enabled: readonly boolean[], from: number, dir: 1 | -1, wrap = true): number {
  const n = enabled.length
  if (n === 0) return -1
  let i = from
  for (let k = 0; k < n; k++) {
    i += dir
    if (i < 0 || i >= n) {
      if (!wrap) return from
      i = (i + n) % n
    }
    if (enabled[i]) return i
  }
  return enabled[from] ? from : -1
}

export function firstEnabledIndex(enabled: readonly boolean[]): number {
  return enabled.findIndex(Boolean)
}

export function lastEnabledIndex(enabled: readonly boolean[]): number {
  for (let i = enabled.length - 1; i >= 0; i--) if (enabled[i]) return i
  return -1
}

/**
 * Maps a navigation key to a target index for a 1-D list (horizontal or
 * vertical; both arrow pairs work unless `orientation` restricts them).
 * Returns null for keys that are not navigation keys.
 */
export function rovingTarget(
  key: string,
  enabled: readonly boolean[],
  current: number,
  orientation: 'horizontal' | 'vertical' | 'both' = 'both',
  wrap = true,
): number | null {
  const horiz = orientation !== 'vertical'
  const vert = orientation !== 'horizontal'
  switch (key) {
    case 'ArrowRight':
      return horiz ? nextEnabledIndex(enabled, current, 1, wrap) : null
    case 'ArrowLeft':
      return horiz ? nextEnabledIndex(enabled, current, -1, wrap) : null
    case 'ArrowDown':
      return vert ? nextEnabledIndex(enabled, current, 1, wrap) : null
    case 'ArrowUp':
      return vert ? nextEnabledIndex(enabled, current, -1, wrap) : null
    case 'Home':
      return firstEnabledIndex(enabled)
    case 'End':
      return lastEnabledIndex(enabled)
    default:
      return null
  }
}
