import { useCallback, useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react'
import { computePosition, transformOrigin, type PositionOptions, type PositionResult, type Rect } from './position'

/** Anything with a bounding rect: an element, or a virtual anchor such as a pointer position. */
export interface VirtualAnchor {
  getBoundingClientRect(): Rect
}

/** An anchor: element, virtual anchor, or a ref to an element. */
export type AnchorProp = Element | VirtualAnchor | RefObject<Element | null> | null | undefined

function isRefObject(a: object): a is RefObject<Element | null> {
  return 'current' in a && !('getBoundingClientRect' in a)
}

export function resolveAnchor(anchor: AnchorProp): VirtualAnchor | null {
  if (!anchor) return null
  if (isRefObject(anchor)) return anchor.current
  return anchor
}

/** The anchor as an Element (for "inside" checks), if it is one. */
export function anchorElement(anchor: AnchorProp): Element | null {
  const a = resolveAnchor(anchor)
  return typeof Element !== 'undefined' && a instanceof Element ? a : null
}

function same(a: PositionResult | null, b: PositionResult): boolean {
  return a !== null && a.x === b.x && a.y === b.y && a.placement === b.placement && a.available === b.available && a.availableHeight === b.availableHeight
}

/**
 * Positions `floatingRef` (position: fixed) next to `anchor` while `open`,
 * re-computing on window resize, scroll (any scroller) and size changes.
 * Until the first measurement the element is transparent, so it never
 * flashes at the wrong place (the measurement happens before paint).
 */
export function useFloating(
  open: boolean,
  anchor: AnchorProp,
  floatingRef: RefObject<HTMLElement | null>,
  options: PositionOptions,
): { style: CSSProperties; result: PositionResult | null; update: () => void } {
  const [result, setResult] = useState<PositionResult | null>(null)
  const { placement, offset, crossOffset, padding, minY, flip, shift } = options

  const update = useCallback(() => {
    const a = resolveAnchor(anchor)
    const f = floatingRef.current
    if (!a || !f || typeof window === 'undefined') return
    const r = a.getBoundingClientRect()
    const next = computePosition(
      { x: r.x, y: r.y, width: r.width, height: r.height },
      { width: f.offsetWidth, height: f.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
      { placement, offset, crossOffset, padding, minY, flip, shift },
    )
    setResult((prev) => (same(prev, next) ? prev : next))
  }, [anchor, floatingRef, placement, offset, crossOffset, padding, minY, flip, shift])

  useLayoutEffect(() => {
    if (!open) {
      setResult(null)
      return
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    let ro: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined' && floatingRef.current) {
      ro = new ResizeObserver(() => update())
      ro.observe(floatingRef.current)
    }
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
      ro?.disconnect()
    }
  }, [open, update, floatingRef])

  const style: CSSProperties = result
    ? ({
        position: 'fixed',
        left: result.x,
        top: result.y,
        '--zgc-origin': transformOrigin(result.side, result.align),
        '--zgc-available': `${result.availableHeight}px`,
      } as CSSProperties)
    : // Not measured yet: invisible but still focusable (visibility: hidden would block focus()).
      { position: 'fixed', left: 0, top: 0, opacity: 0, pointerEvents: 'none' }

  return { style, result, update }
}
