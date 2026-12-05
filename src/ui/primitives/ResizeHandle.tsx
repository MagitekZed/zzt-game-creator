import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { cx } from './internal/cx'
import styles from './ResizeHandle.module.css'

/** Edge of the panel the handle sits on. Dragging away from the panel grows it. */
export type ResizeEdge = 'left' | 'right' | 'top' | 'bottom'

/**
 * New panel size after the pointer moved `delta` px along the handle's axis
 * (x for left/right edges, y for top/bottom), clamped to [min, max].
 * A handle on a panel's right/bottom edge grows the panel with positive
 * deltas; on its left/top edge, with negative ones.
 */
export function resizeFromDelta(start: number, delta: number, edge: ResizeEdge, min: number, max: number): number {
  const sign = edge === 'right' || edge === 'bottom' ? 1 : -1
  return Math.round(Math.min(max, Math.max(min, start + sign * delta)))
}

export interface ResizeHandleProps {
  edge: ResizeEdge
  /** Current size of the panel in px. */
  size: number
  min: number
  max: number
  /** Live updates while dragging or on arrow keys. */
  onResize: (size: number) => void
  /** Drag finished (persist prefs here). */
  onResizeEnd?: (size: number) => void
  /** Double-click resets (§2.1). */
  onReset?: () => void
  /** Arrow-key step. Default 8 (Shift: largeStep, default 32). */
  step?: number
  largeStep?: number
  /** Accessible name, e.g. "Resize left dock". */
  'aria-label': string
  /** Id of the resized panel. */
  'aria-controls'?: string
  /** Draw the 1 px --border-subtle divider line. Default true. */
  divider?: boolean
  className?: string
}

/**
 * Panel resize handle (UI-SPEC §2.1): role="separator" with value, focusable;
 * pointer drag with capture, arrow keys (Shift = large step), Home/End to
 * min/max, double-click resets. data-scope="global" keeps the board's
 * arrow keys out while the handle has focus (WP0a InputDispatcher).
 */
export function ResizeHandle({
  edge,
  size,
  min,
  max,
  onResize,
  onResizeEnd,
  onReset,
  step = 8,
  largeStep = 32,
  divider = true,
  className,
  'aria-label': ariaLabel,
  'aria-controls': ariaControls,
}: ResizeHandleProps) {
  const vertical = edge === 'left' || edge === 'right'
  const drag = useRef<{ start: number; origin: number; last: number; pointerId: number } | null>(null)
  const [dragging, setDragging] = useState(false)

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = { start: size, origin: vertical ? e.clientX : e.clientY, last: size, pointerId: e.pointerId }
    setDragging(true)
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    const next = resizeFromDelta(d.start, (vertical ? e.clientX : e.clientY) - d.origin, edge, min, max)
    if (next !== d.last) {
      d.last = next
      onResize(next)
    }
  }
  const finish = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    drag.current = null
    setDragging(false)
    e.currentTarget.releasePointerCapture?.(e.pointerId)
    onResizeEnd?.(d.last)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const s = e.shiftKey ? largeStep : step
    let next: number | null = null
    if (vertical && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      next = resizeFromDelta(size, e.key === 'ArrowRight' ? s : -s, edge, min, max)
    } else if (!vertical && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      next = resizeFromDelta(size, e.key === 'ArrowDown' ? s : -s, edge, min, max)
    } else if (e.key === 'Home') {
      next = min
    } else if (e.key === 'End') {
      next = max
    }
    if (next === null) return
    e.preventDefault()
    if (next !== size) {
      onResize(next)
      onResizeEnd?.(next)
    }
  }

  return (
    <div
      role="separator"
      data-scope="global"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuenow={size}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-label={ariaLabel}
      aria-controls={ariaControls}
      tabIndex={0}
      data-dragging={dragging || undefined}
      className={cx(
        styles.handle,
        vertical ? styles.vertical : styles.horizontal,
        styles[edge],
        !divider && styles.noDivider,
        className,
      )}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onDoubleClick={() => onReset?.()}
      onKeyDown={onKeyDown}
    />
  )
}
