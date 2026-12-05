/**
 * Small shared hooks for the palette components: store slices they read,
 * the blink mode for previews, the active preset's key label of a command,
 * and roving-focus keyboard handling for swatch/chip radio groups.
 */

import { useCallback, useRef, type KeyboardEvent } from 'react'
import { useStore } from '../../state/store'
import type { GlyphBlinkMode } from '../primitives'
import { useCommandKeyLabel } from '../input'

/** Blink mode for brush/glyph previews: follows the board's `O B` overlay (§5.1, §25.3). */
export function useBlinkMode(): GlyphBlinkMode {
  return useStore((s) => s.view.overlays.blink)
}

export function useIsExpert(): boolean {
  return useStore((s) => s.prefs.experience === 'expert')
}

/** First key of a command for the active preset ('' when unbound), e.g. 'Shift+K'. */
export function useFirstKey(id: string): string {
  const label = useCommandKeyLabel(id)
  return label.split(', ')[0] ?? ''
}

export interface RadioNav {
  /** Ref setter for item i. */
  ref: (i: number) => (el: HTMLElement | null) => void
  onKeyDown: (e: KeyboardEvent<HTMLElement>, i: number) => void
}

/**
 * Arrow-key navigation for a grid of radio items (`cols` per row): arrows
 * move focus and select, Home/End jump; `enabled(i)` skips items.
 */
export function useRadioNav(count: number, cols: number, onSelect: (i: number) => void, enabled: (i: number) => boolean = () => true): RadioNav {
  const els = useRef<(HTMLElement | null)[]>([])
  const ref = useCallback(
    (i: number) => (el: HTMLElement | null) => {
      els.current[i] = el
    },
    [],
  )
  const onKeyDown = (e: KeyboardEvent<HTMLElement>, i: number): void => {
    let step = 0
    if (e.key === 'ArrowRight') step = 1
    else if (e.key === 'ArrowLeft') step = -1
    else if (e.key === 'ArrowDown') step = cols
    else if (e.key === 'ArrowUp') step = -cols
    let target = -1
    if (step !== 0) {
      for (let j = i + step; j >= 0 && j < count; j += step) {
        if (enabled(j)) {
          target = j
          break
        }
      }
      if (target < 0 && Math.abs(step) === 1) {
        // wrap within the group
        for (let j = step > 0 ? 0 : count - 1; j !== i; j = step > 0 ? j + 1 : j - 1) {
          if (enabled(j)) {
            target = j
            break
          }
        }
      }
    } else if (e.key === 'Home' || e.key === 'End') {
      const order = Array.from({ length: count }, (_, k) => (e.key === 'Home' ? k : count - 1 - k))
      target = order.find(enabled) ?? -1
    } else {
      return
    }
    e.preventDefault()
    if (target < 0 || target === i) return
    els.current[target]?.focus()
    onSelect(target)
  }
  return { ref, onKeyDown }
}
