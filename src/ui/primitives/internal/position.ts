/**
 * Pure placement maths for floating layers (tooltips, popovers, menus,
 * context menus). Coordinates are viewport CSS px (position: fixed).
 */

export type Side = 'top' | 'right' | 'bottom' | 'left'
export type Align = 'start' | 'center' | 'end'
export type Placement = Side | `${Side}-start` | `${Side}-end`

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Size {
  width: number
  height: number
}

export interface PositionOptions {
  /** Preferred placement. Default 'bottom-start'. */
  placement?: Placement
  /** Gap between anchor and floating element along the main axis. Default 4. */
  offset?: number
  /** Shift along the cross axis (e.g. -4 aligns a submenu's first row with its parent row). Default 0. */
  crossOffset?: number
  /** Minimum distance kept from the viewport edges. Default 8. */
  padding?: number
  /** Lowest y the box may use, when above `padding` (e.g. the TopBar's bottom: a tip card never covers Play). */
  minY?: number
  /** Flip to the opposite side when the preferred side lacks room. Default true. */
  flip?: boolean
  /** Slide along the cross axis to stay in the viewport. Default true. */
  shift?: boolean
}

export interface PositionResult {
  x: number
  y: number
  /** Placement actually used (after flipping). */
  placement: Placement
  side: Side
  align: Align
  /** Room available on the chosen side along the main axis (height for top/bottom, width for left/right). */
  available: number
  /**
   * Vertical room for the box (use as max-height to scroll long menus):
   * `available` for top/bottom placements, the viewport height minus
   * padding for left/right ones (submenus).
   */
  availableHeight: number
}

const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }

export function parsePlacement(p: Placement): { side: Side; align: Align } {
  const [side, align] = p.split('-') as [Side, Align | undefined]
  return { side, align: align ?? 'center' }
}

function toPlacement(side: Side, align: Align): Placement {
  return align === 'center' ? side : `${side}-${align}`
}

/** Space between the anchor and the viewport edge on `side`, minus padding and offset (`top`: the lowest usable y). */
function room(side: Side, anchor: Rect, viewport: Size, padding: number, offset: number, top = padding): number {
  switch (side) {
    case 'top':
      return anchor.y - offset - top
    case 'bottom':
      return viewport.height - (anchor.y + anchor.height) - offset - padding
    case 'left':
      return anchor.x - offset - padding
    case 'right':
      return viewport.width - (anchor.x + anchor.width) - offset - padding
  }
}

function clamp(v: number, lo: number, hi: number): number {
  if (hi < lo) return lo
  return Math.min(Math.max(v, lo), hi)
}

/**
 * Where to put a `floating` box next to `anchor` inside `viewport`.
 * Flips to the opposite side when the preferred one is too small and the
 * opposite has more room; then shifts along the cross axis (and clamps the
 * main axis) so the box stays `padding` px inside the viewport.
 */
export function computePosition(anchor: Rect, floating: Size, viewport: Size, options: PositionOptions = {}): PositionResult {
  const offset = options.offset ?? 4
  const crossOffset = options.crossOffset ?? 0
  const padding = options.padding ?? 8
  const top = Math.max(padding, options.minY ?? 0)
  const { side: preferred, align } = parsePlacement(options.placement ?? 'bottom-start')
  const vertical = preferred === 'top' || preferred === 'bottom'
  const need = vertical ? floating.height : floating.width

  let side = preferred
  if (options.flip !== false) {
    const here = room(preferred, anchor, viewport, padding, offset, top)
    if (here < need) {
      const there = room(OPPOSITE[preferred], anchor, viewport, padding, offset, top)
      if (there > here) side = OPPOSITE[preferred]
    }
  }

  let x: number
  let y: number
  if (vertical) {
    y = side === 'bottom' ? anchor.y + anchor.height + offset : anchor.y - offset - floating.height
    x =
      align === 'start'
        ? anchor.x
        : align === 'end'
          ? anchor.x + anchor.width - floating.width
          : anchor.x + (anchor.width - floating.width) / 2
    x += crossOffset
  } else {
    x = side === 'right' ? anchor.x + anchor.width + offset : anchor.x - offset - floating.width
    y =
      align === 'start'
        ? anchor.y
        : align === 'end'
          ? anchor.y + anchor.height - floating.height
          : anchor.y + (anchor.height - floating.height) / 2
    y += crossOffset
  }

  if (options.shift !== false) {
    if (vertical) x = clamp(x, padding, viewport.width - padding - floating.width)
    else y = clamp(y, top, viewport.height - padding - floating.height)
  }
  // Keep the main axis on screen too (the box may overlap the anchor when neither side fits).
  if (vertical) y = clamp(y, top, viewport.height - padding - floating.height)
  else x = clamp(x, padding, viewport.width - padding - floating.width)

  return {
    x: Math.round(x),
    y: Math.round(y),
    placement: toPlacement(side, align),
    side,
    align,
    available: Math.max(0, room(side, anchor, viewport, padding, offset, top)),
    availableHeight: Math.max(0, vertical ? room(side, anchor, viewport, padding, offset, top) : viewport.height - top - padding),
  }
}

/** A zero-size rect at a point (context menus open at the pointer). */
export function pointRect(x: number, y: number): Rect {
  return { x, y, width: 0, height: 0 }
}

/** CSS transform-origin for the entrance scale, pointing back at the anchor. */
export function transformOrigin(side: Side, align: Align): string {
  const cross = align === 'start' ? 'left' : align === 'end' ? 'right' : 'center'
  const crossV = align === 'start' ? 'top' : align === 'end' ? 'bottom' : 'center'
  switch (side) {
    case 'bottom':
      return `${cross} top`
    case 'top':
      return `${cross} bottom`
    case 'right':
      return `left ${crossV}`
    case 'left':
      return `right ${crossV}`
  }
}
