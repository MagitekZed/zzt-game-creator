import { describe, expect, it } from 'vitest'
import { fitStep, stepZoom, zoomLabel, zoomSteps } from '../zoom'
import { breakpointFor, clampDrawerHeight, computeShellLayout, dockDefaults, effectiveDockWidths, isShortViewport, menuCollapsed, meterMode } from '../layout'
import { DEFAULT_LAYOUT } from '../../../state/slices/view'
import type { LayoutState } from '../../../state/types'

describe('zoom maths (§2.3)', () => {
  it('offers every device step whose CSS width is 240..1920 with the spec labels', () => {
    expect(zoomSteps(1).map((s) => zoomLabel(s, 1))).toEqual(['1×', '2×', '3×', '4×'])
    expect(zoomSteps(1.25).map((s) => zoomLabel(s, 1.25))).toEqual(['0.8×', '1.6×', '2.4×', '3.2×', '4×'])
    expect(zoomSteps(1.5).map((s) => zoomLabel(s, 1.5)).slice(0, 4)).toEqual(['0.67×', '1.33×', '2×', '2.67×'])
    expect(zoomSteps(2).map((s) => zoomLabel(s, 2)).slice(0, 4)).toEqual(['0.5×', '1×', '1.5×', '2×'])
    expect(zoomSteps(2)).toHaveLength(8)
  })

  it('Fit picks the largest step that fits (worked examples)', () => {
    // 1920×960 with both docks: well 1268 × 848 → 2×.
    expect(fitStep(1920 - 48 - 264 - 340, 960 - 44 - 40 - 28, 1)).toBe(2)
    // 1440×900 (L docks 248 + 320): 1×.
    expect(fitStep(1440 - 48 - 248 - 320, 900 - 112, 1)).toBe(1)
    // …Focus mode: 2× when the height allows.
    expect(fitStep(1440, 900 - 112, 1, { focusMode: true })).toBe(2)
    // MacBook DPR 2 at 1440×820: 1.5× (device step 3).
    const s = fitStep(1440 - 48 - 248 - 320, 820 - 112, 2)
    expect(zoomLabel(s, 2)).toBe('1.5×')
  })

  it('falls back to the smallest step and steps within the offered range', () => {
    expect(fitStep(100, 100, 1)).toBe(1)
    expect(stepZoom(2, 1, 1)).toBe(3)
    expect(stepZoom(4, 1, 1)).toBe(4)
    expect(stepZoom(1, -1, 1)).toBe(1)
    expect(stepZoom(3, -1, 2)).toBe(2)
  })
})

describe('layout maths (§2.1, §2.2)', () => {
  const layout = (patch: Partial<LayoutState> = {}): LayoutState => ({ ...DEFAULT_LAYOUT, ...patch })

  it('classifies breakpoints and the short viewport', () => {
    expect([1920, 1680, 1679, 1440, 1439, 1280, 1279].map(breakpointFor)).toEqual(['xl', 'xl', 'l', 'l', 'm', 'm', 's'])
    expect(isShortViewport(759)).toBe(true)
    expect(isShortViewport(760)).toBe(false)
    expect(menuCollapsed(1365)).toBe(true)
    expect(menuCollapsed(1366)).toBe(false)
    expect([1920, 1400, 1300].map(meterMode)).toEqual(['full', 'compact', 'chip'])
  })

  it('uses the breakpoint dock widths unless the user resized them', () => {
    expect(dockDefaults('l')).toEqual({ left: 248, right: 320 })
    expect(dockDefaults('m')).toEqual({ left: 232, right: 296 })
    expect(effectiveDockWidths(layout(), 'l')).toEqual({ left: 248, right: 320 })
    expect(effectiveDockWidths(layout({ leftWidth: 300 }), 'l')).toEqual({ left: 300, right: 320 })
  })

  it('computes columns for docks, the code panel, focus mode and flyouts', () => {
    const base = { windowWidth: 1920, windowHeight: 960, codeOpen: false, codeMaximized: false, screen: 'editor' as const }
    expect(computeShellLayout({ ...base, layout: layout() }).columns).toBe('48px 264px minmax(0, 1fr) 340px')
    const code = computeShellLayout({ ...base, layout: layout(), codeOpen: true })
    expect(code.right).toBe('code')
    expect(code.columns).toBe('48px 264px minmax(0, 1fr) 560px')
    const focus = computeShellLayout({ ...base, layout: layout({ focusMode: true }) })
    expect(focus.columns).toBe('minmax(0, 1fr)')
    expect(focus.showRail).toBe(false)
    const collapsed = computeShellLayout({ ...base, layout: layout({ rightCollapsed: true }) })
    expect(collapsed.right).toBe('collapsed')
    expect(collapsed.columns.endsWith('28px')).toBe(true)
    const narrow = computeShellLayout({ ...base, windowWidth: 1200, layout: layout() })
    expect(narrow.flyouts).toBe(true)
    expect(narrow.right).toBe('flyoutTab')
    expect(narrow.showLeft).toBe(false)
  })

  it('squeezes the LeftDock when the Code panel would leave the canvas < 536 px (§2.1)', () => {
    const base = { windowHeight: 960, codeOpen: true, codeMaximized: false, screen: 'editor' as const }
    // 1300: 1300 − 48 − 232 − 560 = 460 < 536 → squeezed.
    const s = computeShellLayout({ ...base, windowWidth: 1300, layout: layout() })
    expect(s.squeezed).toBe(true)
    expect(s.showLeft).toBe(false)
    // 1920 keeps it.
    expect(computeShellLayout({ ...base, windowWidth: 1920, layout: layout() }).squeezed).toBe(false)
    // Maximised code fills the canvas column instead.
    const max = computeShellLayout({ ...base, windowWidth: 1300, codeMaximized: true, layout: layout() })
    expect(max.right).toBe('none')
    expect(max.showLeft).toBe(true)
  })

  it('clamps the drawer to 160..60% of the viewport', () => {
    expect(clampDrawerHeight(100, 1000)).toBe(160)
    expect(clampDrawerHeight(900, 1000)).toBe(600)
    expect(clampDrawerHeight(240, 1000)).toBe(240)
  })
})
