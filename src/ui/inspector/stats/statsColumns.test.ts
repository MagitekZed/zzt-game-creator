/**
 * Stats list columns at the UI scale (rg-4, UI-SPEC §21 / §10.5): the value
 * columns grow with the scaled text, so at 112.5 / 125 % "30,12", 32767 and
 * the SPEED / CODE headers are never cut, and a dock too narrow for every
 * column scrolls the list sideways instead of hiding values. (Layout itself
 * is checked in the browser; jsdom has none, so this reads the CSS.)
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const css = readFileSync(join(here, 'stats.module.css'), 'utf8').replace(/\r\n/g, '\n')

/** The declarations of the first `.name {…}` rule. */
function rule(name: string): Map<string, string> {
  const m = new RegExp(`(?:^|\\n)\\.${name} \\{([^}]*)\\}`).exec(css)
  expect(m, `.${name} rule`).not.toBeNull()
  const out = new Map<string, string>()
  for (const decl of (m?.[1] ?? '').split(';')) {
    const colon = decl.indexOf(':')
    if (colon > 0) out.set(decl.slice(0, colon).trim(), decl.slice(colon + 1).trim())
  }
  return out
}

/** Mono value text at 100 %: JetBrains Mono at 12 px (--t-mono) is 7.2 px a character. */
const mono = (chars: number): number => chars * 7.2

/** Widest content of each value column at 100 % (measured in the browser for the headers: Inter 600 10 px caps). */
const NEEDS: Record<string, number> = {
  colIndex: mono(3), // stat 149
  colPos: mono(5), // "60,25"
  colNum: Math.max(mono(5), 35.3), // speed 32767; SPEED header
  colParam: mono(3), // 255
  colCode: Math.max(mono(4), 30.7), // "9.9k"; CODE header
}

describe('Stats list columns follow the UI scale (rg-4)', () => {
  for (const [col, need] of Object.entries(NEEDS)) {
    it(`${col} is wide enough for its values at every UI scale`, () => {
      const r = rule(col)
      expect(r.get('flex')).toBe('none')
      const m = /^calc\((\d+(?:\.\d+)?)px \* var\(--ui-scale(?:, 1)?\)\)$/.exec(r.get('width') ?? '')
      expect(m, `${col} width ${r.get('width')} scales with --ui-scale`).not.toBeNull()
      const base = Number(m?.[1])
      for (const scale of [1, 1.125, 1.25]) expect(base * scale).toBeGreaterThanOrEqual(need * scale)
    })
  }

  it('a dock too narrow for every column scrolls the list sideways; names never widen it', () => {
    const grid = rule('grid')
    expect(grid.get('overflow-x')).toBe('auto')
    expect(grid.get('display')).toBe('grid')
    expect(grid.get('grid-template-columns')).toBe('minmax(min-content, 1fr)')
    expect(rule('colName').get('width')).toBe('0')
  })

  it('the Name column keeps a readable minimum width at every UI scale, so Expert scrolls with names showing (fc1-5)', () => {
    const name = rule('colName')
    expect(name.get('flex')).toBe('1')
    // Without a minimum, Expert's value columns in the default 340 px dock left Name 0 px wide.
    const m = /^calc\((\d+(?:\.\d+)?)px \* var\(--ui-scale(?:, 1)?\)\)$/.exec(name.get('min-width') ?? '')
    expect(m, `colName min-width ${name.get('min-width')} scales with --ui-scale`).not.toBeNull()
    // "Player" (Inter 12 px) is 45 px wide at 100 % (measured in the app).
    for (const scale of [1, 1.125, 1.25]) expect(Number(m?.[1]) * scale).toBeGreaterThanOrEqual(45 * scale)
    // `.cell`'s min-width: 0 comes earlier in the file, so the Name column's minimum wins.
    expect(css.indexOf('\n.cell {')).toBeGreaterThan(-1)
    expect(css.indexOf('\n.cell {')).toBeLessThan(css.indexOf('\n.colName {'))
  })
})
