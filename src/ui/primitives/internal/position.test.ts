import { describe, expect, it } from 'vitest'
import { computePosition, parsePlacement, transformOrigin } from './position'

const viewport = { width: 1000, height: 800 }
const anchor = { x: 100, y: 100, width: 80, height: 28 }
const box = { width: 240, height: 200 }

describe('computePosition', () => {
  it('places below, start-aligned, with the offset', () => {
    const r = computePosition(anchor, box, viewport, { placement: 'bottom-start', offset: 4 })
    expect(r).toMatchObject({ x: 100, y: 132, side: 'bottom', align: 'start', placement: 'bottom-start' })
  })

  it('flips to the opposite side when there is no room', () => {
    const low = { x: 100, y: 700, width: 80, height: 28 }
    const r = computePosition(low, box, viewport, { placement: 'bottom-start', offset: 4 })
    expect(r.side).toBe('top')
    expect(r.y).toBe(700 - 4 - 200)
  })

  it('shifts along the cross axis to stay inside the padding', () => {
    const right = { x: 950, y: 100, width: 40, height: 28 }
    const r = computePosition(right, box, viewport, { placement: 'bottom-start', padding: 8 })
    expect(r.x).toBe(1000 - 8 - 240)
  })

  it('opens submenus to the right and flips left at the edge', () => {
    const item = { x: 700, y: 300, width: 240, height: 28 }
    const r = computePosition(item, box, viewport, { placement: 'right-start', offset: 2, crossOffset: -5 })
    expect(r.side).toBe('left')
    expect(r.x).toBe(700 - 2 - 240)
    expect(r.y).toBe(295)
  })

  it('reports vertical room for max-height: below the anchor for menus, the viewport for submenus', () => {
    const menu = computePosition(anchor, box, viewport, { placement: 'bottom-start', offset: 4, padding: 8 })
    expect(menu.availableHeight).toBe(800 - 128 - 4 - 8)
    // A submenu flipped left near the right edge has little horizontal room but the whole height.
    const sub = computePosition({ x: 700, y: 300, width: 240, height: 28 }, box, viewport, { placement: 'right-start', padding: 8 })
    expect(sub.available).toBeLessThan(800)
    expect(sub.availableHeight).toBe(800 - 16)
  })

  it('minY keeps the box below a top bar in every placement (tip cards never cover Play, r4-6)', () => {
    const card = { width: 300, height: 142 }
    // A zero rect at the window's corner (an unmounted anchor) with a top placement: flipped, then clamped.
    const corner = computePosition({ x: 0, y: 0, width: 0, height: 0 }, card, viewport, { placement: 'top-start', offset: 8, minY: 44 })
    expect(corner.y).toBeGreaterThanOrEqual(44)
    // No room above the bar's bottom: flips below, never above it.
    const high = computePosition({ x: 400, y: 120, width: 40, height: 20 }, card, viewport, { placement: 'top-start', offset: 8, minY: 44 })
    expect(high.side).toBe('bottom')
    // A side placement is clamped below the bar too.
    const side = computePosition({ x: 400, y: 10, width: 40, height: 20 }, card, viewport, { placement: 'right-start', offset: 8, minY: 44 })
    expect(side.y).toBe(44)
    expect(side.availableHeight).toBe(800 - 44 - 8)
    // Without minY the padding is the limit, as before.
    expect(computePosition({ x: 400, y: 10, width: 40, height: 20 }, card, viewport, { placement: 'right-start', offset: 8 }).y).toBe(10)
  })

  it('centres tooltips and reports the transform origin', () => {
    const r = computePosition(anchor, { width: 40, height: 20 }, viewport, { placement: 'top', offset: 8 })
    expect(r).toMatchObject({ x: 120, y: 72, side: 'top', align: 'center' })
    expect(transformOrigin(r.side, r.align)).toBe('center bottom')
    expect(parsePlacement('left-end')).toEqual({ side: 'left', align: 'end' })
  })
})
