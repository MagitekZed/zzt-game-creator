/**
 * Where a tip card goes (UI-SPEC §18.5): next to its target, fully visible at
 * its natural height, and never over the TopBar (the Play button). Targets
 * can be whole docks (the inspector, the code panel), which leave no room
 * above or below, so the card then sits beside the target, top-aligned, or
 * inside it as a last resort.
 */

import type { Placement, Rect, Size } from '../../primitives/internal/position'

/** The tip card's width (§18.5). */
export const TIP_WIDTH = 300
/** A generous height estimate: title, up to four body lines and the buttons. */
export const TIP_HEIGHT = 200
/** Gap between the card and its target (the Popover offset). */
export const TIP_GAP = 8
/** Distance kept from the viewport edges (the Popover padding). */
const PAD = 8

export interface TipAnchoring {
  /** The rect to anchor to (the target's own, or a strip inside it). */
  readonly rect: Rect
  readonly placement: Placement
  /** True when the card sits inside its target (nothing else fitted). */
  readonly inside: boolean
}

/**
 * Pick an anchor rect and placement for a card of `card` size next to
 * `target`. `top` is the lowest y the card may use (the TopBar's bottom), so
 * the card never covers the Play button.
 */
export function tipAnchoring(target: Rect, viewport: Size, card: Size = { width: TIP_WIDTH, height: TIP_HEIGHT }, top = 0): TipAnchoring {
  const minY = Math.max(PAD, top)
  const above = target.y - TIP_GAP - minY
  const below = viewport.height - (target.y + target.height) - TIP_GAP - PAD
  const left = target.x - TIP_GAP - PAD
  const right = viewport.width - (target.x + target.width) - TIP_GAP - PAD
  if (above >= card.height) return { rect: target, placement: 'top-start', inside: false }
  if (below >= card.height) return { rect: target, placement: 'bottom-start', inside: false }
  // A tall target (a dock or panel): beside it, aligned with its top (below the TopBar).
  const tallEnough = viewport.height - minY - PAD >= card.height
  if (tallEnough && (left >= card.width || right >= card.width)) {
    const y = Math.max(target.y, minY)
    const rect = { x: target.x, y, width: target.width, height: Math.max(0, target.y + target.height - y) }
    return { rect, placement: right > left ? 'right-start' : 'left-start', inside: false }
  }
  // Nothing outside fits: inside the target's top-right corner, below the TopBar.
  const y = Math.max(target.y, minY - TIP_GAP)
  return { rect: { x: target.x + PAD, y, width: Math.max(0, target.width - 2 * PAD), height: 0 }, placement: 'bottom-end', inside: true }
}

export function sameAnchoring(a: TipAnchoring | null, b: TipAnchoring): boolean {
  return (
    a !== null &&
    a.placement === b.placement &&
    a.inside === b.inside &&
    a.rect.x === b.rect.x &&
    a.rect.y === b.rect.y &&
    a.rect.width === b.rect.width &&
    a.rect.height === b.rect.height
  )
}
