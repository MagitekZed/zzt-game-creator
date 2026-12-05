import { describe, expect, it } from 'vitest'
import {
  anchoredScroll,
  boardCssSize,
  cellAtPoint,
  computeLayout,
  fitStep,
  isRectVisible,
  nextZoomStep,
  rulerLabels,
  scrollToReveal,
  snapToDevice,
  stepForCssScale,
  zoomLabel,
  zoomSteps,
} from './geometry'

describe('zoom steps and labels (UI-SPEC §2.3)', () => {
  it('offers every device scale with a CSS width between 240 and 1920', () => {
    expect(zoomSteps(1)).toEqual([1, 2, 3, 4])
    expect(zoomSteps(1.25)).toEqual([1, 2, 3, 4, 5])
    expect(zoomSteps(2)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('labels the CSS scale rounded to 0.01 without trailing zeros', () => {
    expect(zoomSteps(1).map((s) => zoomLabel(s, 1))).toEqual(['1×', '2×', '3×', '4×'])
    expect(zoomSteps(1.25).map((s) => zoomLabel(s, 1.25))).toEqual(['0.8×', '1.6×', '2.4×', '3.2×', '4×'])
    expect(zoomSteps(1.5).slice(0, 4).map((s) => zoomLabel(s, 1.5))).toEqual(['0.67×', '1.33×', '2×', '2.67×'])
    expect(zoomSteps(2).slice(0, 4).map((s) => zoomLabel(s, 2))).toEqual(['0.5×', '1×', '1.5×', '2×'])
  })

  it('steps in and out within the offered range', () => {
    expect(nextZoomStep(2, 1, 1)).toBe(3)
    expect(nextZoomStep(4, 1, 1)).toBe(4)
    expect(nextZoomStep(1, -1, 1)).toBe(1)
    expect(nextZoomStep(3, -1, 2)).toBe(2)
  })

  it('maps View › Zoom presets to the nearest pixel-exact step', () => {
    expect(stepForCssScale(2, 1)).toBe(2)
    expect(stepForCssScale(1, 2)).toBe(2)
    expect(stepForCssScale(1, 1.25)).toBe(1) // 0.8× is closer to 1× than 1.6×
    expect(stepForCssScale(4, 1.25)).toBe(5)
  })
})

describe('Fit (§2.3 worked examples)', () => {
  it('1920×960 with both docks: 2×', () => {
    // well = 1920 − rail 48 − left 264 − right 340, 960 − top 44 − header 40 − status 28
    expect(fitStep(1268, 848, 1)).toBe(2)
    expect(boardCssSize(2, 1)).toEqual({ width: 960, height: 700 })
  })

  it('1440×900: 1× (Focus mode: 2×)', () => {
    expect(fitStep(1440 - 48 - 248 - 320, 900 - 112, 1)).toBe(1)
    expect(fitStep(1440, 900 - 112, 1, true)).toBe(2)
  })

  it('MacBook DPR 2 at 1440×820: 1.5×', () => {
    const s = fitStep(1440 - 48 - 248 - 320, 820 - 112, 2)
    expect(zoomLabel(s, 2)).toBe('1.5×')
  })

  it('falls back to the smallest step in a tiny well', () => {
    expect(fitStep(100, 100, 1)).toBe(1)
  })
})

describe('viewport layout and panning', () => {
  it('centres content smaller than the well', () => {
    const l = computeLayout({ wellW: 1268, wellH: 848, step: 2, dpr: 1, focusMode: false, scroll: { x: 50, y: 50 } })
    expect(l.maxScrollX).toBe(0)
    expect(l.maxScrollY).toBe(0)
    expect(l.scrollX).toBe(0)
    expect(l.boardLeft).toBe((1268 - 1048) / 2 + 44)
    expect(l.boardTop).toBe((848 - 812) / 2 + 24 + 44)
    expect(l.cellW).toBe(16)
    expect(l.cellH).toBe(28)
  })

  it('clamps panning of content larger than the well', () => {
    const l = computeLayout({ wellW: 800, wellH: 600, step: 2, dpr: 1, focusMode: false, scroll: { x: 9999, y: -20 } })
    expect(l.maxScrollX).toBe(1048 - 800)
    expect(l.scrollX).toBe(1048 - 800)
    expect(l.scrollY).toBe(0)
    expect(l.boardLeft).toBe(44 - (1048 - 800))
  })

  it('an open bottom drawer adds scroll room without moving a centred board', () => {
    const base = computeLayout({ wellW: 1268, wellH: 848, step: 2, dpr: 1, focusMode: false, scroll: { x: 0, y: 0 } })
    const drawer = computeLayout({ wellW: 1268, wellH: 848, step: 2, dpr: 1, focusMode: false, scroll: { x: 0, y: 0 }, bottomInset: 240 })
    expect(drawer.boardTop).toBe(base.boardTop)
    expect(drawer.maxScrollY).toBeGreaterThan(0)
  })

  it('maps points to 1-based clamped cells', () => {
    expect(cellAtPoint(0, 0, 16, 28)).toEqual({ cell: { x: 1, y: 1 }, inside: true })
    expect(cellAtPoint(16 * 60 - 1, 28 * 25 - 1, 16, 28)).toEqual({ cell: { x: 60, y: 25 }, inside: true })
    expect(cellAtPoint(-5, 10, 16, 28)).toEqual({ cell: { x: 1, y: 1 }, inside: false })
    expect(cellAtPoint(5000, 5000, 16, 28)).toEqual({ cell: { x: 60, y: 25 }, inside: false })
  })

  it('scrolls minimally to reveal a cell and reports visibility', () => {
    const l = computeLayout({ wellW: 400, wellH: 300, step: 2, dpr: 1, focusMode: false, scroll: { x: 0, y: 0 } })
    const r = { x: 60, y: 25, w: 1, h: 1 }
    expect(isRectVisible(l, 400, 300, r)).toBe(false)
    const sc = scrollToReveal(l, 400, 300, r, 0)
    const after = computeLayout({ wellW: 400, wellH: 300, step: 2, dpr: 1, focusMode: false, scroll: sc })
    expect(isRectVisible(after, 400, 300, r)).toBe(true)
  })

  it('anchored zoom keeps the anchored board point under the pointer', () => {
    const next = computeLayout({ wellW: 600, wellH: 400, step: 3, dpr: 1, focusMode: false, scroll: { x: 0, y: 0 } })
    const sc = anchoredScroll(next, 600, 400, 0.5, 0.5, 300, 200)
    const l = computeLayout({ wellW: 600, wellH: 400, step: 3, dpr: 1, focusMode: false, scroll: sc })
    expect(l.boardLeft + 0.5 * l.boardW).toBeCloseTo(300, 5)
    expect(l.boardTop + 0.5 * l.boardH).toBeCloseTo(200, 5)
  })

  it('snaps positions to whole device pixels, compensating the container offset', () => {
    const p = snapToDevice(10.3, 100.2, 1.25)
    expect(((100.2 + p) * 1.25) % 1).toBeCloseTo(0, 6)
    expect(snapToDevice(7, 0, 1)).toBe(7)
  })
})

describe('rulers (§5.2)', () => {
  it('labels 1, 5, 10 … at 2× and multiples of 10 below', () => {
    expect(rulerLabels(25, 2)).toEqual([1, 5, 10, 15, 20, 25])
    expect(rulerLabels(60, 1)).toEqual([10, 20, 30, 40, 50, 60])
  })
})
