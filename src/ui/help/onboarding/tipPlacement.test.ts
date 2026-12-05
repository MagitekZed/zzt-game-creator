import { describe, expect, it } from 'vitest'
import { computePosition } from '../../primitives/internal/position'
import { TIP_GAP, TIP_HEIGHT, TIP_WIDTH, tipAnchoring } from './tipPlacement'

const VIEW = { width: 1600, height: 900 }
const CARD = { width: TIP_WIDTH, height: TIP_HEIGHT }
const TOP_BAR = 44

/** Where the Popover actually puts the card for an anchoring (same maths as useFloating). */
function place(target: { x: number; y: number; width: number; height: number }) {
  const a = tipAnchoring(target, VIEW, CARD, TOP_BAR)
  const pos = computePosition(a.rect, CARD, VIEW, { placement: a.placement, offset: TIP_GAP })
  return { a, pos }
}

describe('tip card placement (UI-SPEC §18.5, rg-2)', () => {
  it('keeps small targets above (status-bar meters) or below (TopBar chip) as before', () => {
    expect(place({ x: 600, y: 876, width: 80, height: 20 }).a.placement).toBe('top-start')
    expect(place({ x: 200, y: 8, width: 120, height: 28 }).a.placement).toBe('bottom-start')
  })

  it('puts the card beside a full-height right dock, below the TopBar, at its natural height', () => {
    // The inspector / code panel: x 1280..1600, y 44..900 (the reported case).
    const { a, pos } = place({ x: 1280, y: TOP_BAR, width: 320, height: 900 - TOP_BAR })
    expect(a.placement).toBe('left-start')
    expect(pos.y).toBeGreaterThanOrEqual(TOP_BAR)
    expect(pos.x + TIP_WIDTH).toBeLessThanOrEqual(1280)
    expect(pos.availableHeight).toBeGreaterThanOrEqual(TIP_HEIGHT)
  })

  it('puts the card on the roomier side of a tall left-hand target', () => {
    expect(place({ x: 48, y: TOP_BAR, width: 260, height: 900 - TOP_BAR }).a.placement).toBe('right-start')
  })

  it('falls back to inside the target, below the TopBar, when nothing outside fits', () => {
    const { a, pos } = place({ x: 0, y: TOP_BAR, width: 1600, height: 900 - TOP_BAR })
    expect(a.inside).toBe(true)
    expect(pos.y).toBeGreaterThanOrEqual(TOP_BAR)
    expect(pos.y + TIP_HEIGHT).toBeLessThanOrEqual(900)
    expect(pos.x + TIP_WIDTH).toBeLessThanOrEqual(1600)
  })

  it('a card above its target never reaches into the TopBar', () => {
    // 150 px of room above the exit compass is not enough: the card goes below it instead.
    const { a, pos } = place({ x: 1290, y: 200, width: 300, height: 220 })
    expect(a.placement).toBe('bottom-start')
    expect(pos.y).toBeGreaterThanOrEqual(TOP_BAR)
  })
})
