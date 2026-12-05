// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cycleRegion, focusRegion, regionEntry } from './focus'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('F6 region entry (UI-SPEC §4.1, review ba-13)', () => {
  it('skips a leading resize handle and unselected roving tabs: the drawer lands on its selected tab', () => {
    document.body.innerHTML = `
      <div data-region="board"><canvas tabindex="0"></canvas></div>
      <section data-region="drawer">
        <div role="separator" tabindex="0" aria-label="Resize the bottom drawer"></div>
        <div role="tablist">
          <button role="tab" tabindex="-1" aria-selected="false">Problems</button>
          <button role="tab" tabindex="0" aria-selected="true">History</button>
        </div>
        <ul><li><button>Paint 1 tile</button></li></ul>
      </section>`
    expect(focusRegion('drawer')).toBe(true)
    expect(document.activeElement?.textContent).toBe('History')
  })

  it('prefers a [data-region-entry] element when a region marks one', () => {
    document.body.innerHTML = `
      <aside data-region="rightDock">
        <button>Collapse</button>
        <div data-region-entry><input aria-label="Search" /></div>
      </aside>`
    const root = document.querySelector('[data-region="rightDock"]') as Element
    expect(regionEntry(root)?.getAttribute('aria-label')).toBe('Search')
  })

  it('falls back to a separator only when it is the only control, and F6 cycles through the regions', () => {
    document.body.innerHTML = `
      <div data-region="board"><canvas tabindex="0"></canvas></div>
      <section data-region="drawer"><div role="separator" tabindex="0"></div></section>`
    expect(focusRegion('drawer')).toBe(true)
    expect(document.activeElement?.getAttribute('role')).toBe('separator')
    expect(cycleRegion(1)).toBe('board')
  })
})
