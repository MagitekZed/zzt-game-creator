import { describe, expect, it } from 'vitest'
import type { Board, World } from '../../core/model'
import { E, CATEGORY_CREATURE, CATEGORY_ITEM, CATEGORY_TERRAIN } from '../../core/elements'
import { bindStats, placeElement, setStatCode } from '../../core/ops'
import { worldWithBoards } from '../../state/testUtils'
import { colourCounts, elementCounts, findOnBoard, hasFilter, maskOf } from './findOnBoard'
import { categoryForFunctionKey, elementMenuEntries, entryForKey, previewGlyph } from './elementMenu'

function withBoard(world: World, i: number, fn: (b: Board) => Board): World {
  const boards = world.boards.slice()
  boards[i] = fn(boards[i])
  return { ...world, boards }
}

function sample(): Board {
  let w = worldWithBoards(2)
  w = withBoard(w, 1, (b) => {
    let nb = placeElement(b, 10, 5, E.OBJECT, 0x0f, { exactColor: true }).board
    nb = setStatCode(nb, 1, '@guard\r:touch\rHalt!\r')
    nb = placeElement(nb, 20, 5, E.OBJECT, 0x0e, { exactColor: true }).board
    nb = bindStats(nb, 2, 1)
    nb = placeElement(nb, 30, 8, E.OBJECT, 0x0f, { exactColor: true }).board
    nb = setStatCode(nb, 3, '@door\r#end\r')
    nb = placeElement(nb, 5, 20, E.GEM, 0x0b, { exactColor: true }).board
    return placeElement(nb, 6, 20, E.GEM, 0x0c, { exactColor: true }).board
  })
  return w.boards[1]
}

describe('findOnBoard (§8.2)', () => {
  it('needs at least one filter', () => {
    expect(hasFilter({})).toBe(false)
    expect(findOnBoard(sample(), {})).toEqual([])
  })

  it('filters by element and exact colour, in reading order', () => {
    const b = sample()
    expect(findOnBoard(b, { element: E.GEM })).toEqual([
      { x: 5, y: 20 },
      { x: 6, y: 20 },
    ])
    expect(findOnBoard(b, { element: E.GEM, colour: 0x0c })).toEqual([{ x: 6, y: 20 }])
  })

  it('matches @names and program text through binds', () => {
    const b = sample()
    // Stat 2 is bound to stat 1, so it is also @guard.
    expect(findOnBoard(b, { name: '@GUARD' })).toEqual([
      { x: 10, y: 5 },
      { x: 20, y: 5 },
    ])
    expect(findOnBoard(b, { code: 'halt' })).toHaveLength(2)
    expect(findOnBoard(b, { code: '#end', element: E.OBJECT })).toEqual([{ x: 30, y: 8 }])
  })

  it('builds masks and filter menus', () => {
    const b = sample()
    const m = maskOf([{ x: 1, y: 1 }, { x: 60, y: 25 }])
    expect(m[0]).toBe(1)
    expect(m[1499]).toBe(1)
    expect(elementCounts(b).find((c) => c.element === E.OBJECT)?.count).toBe(3)
    expect(colourCounts(b, E.GEM)).toEqual([
      { colour: 0x0b, count: 1 },
      { colour: 0x0c, count: 1 },
    ])
  })
})

describe('F1/F2/F3 menus (§9.2)', () => {
  it('lists ZZT’s standard elements in ID order with shortcut letters and headers', () => {
    const items = elementMenuEntries(CATEGORY_ITEM)
    expect(items[0]).toEqual({ element: E.PLAYER, key: 'Z', name: 'Player', header: 'Items:' })
    expect(items.map((e) => e.key).join('')).toBe('ZATGKDSPUBE12')
    expect(items.find((e) => e.element === E.CONVEYOR_CW)?.header).toBe('Conveyors:')
    // Star and Bullet are not in ZZT's editor menus.
    expect(items.some((e) => e.element === E.STAR || e.element === E.BULLET)).toBe(false)
    expect(elementMenuEntries(CATEGORY_CREATURE).map((e) => e.key).join('')).toBe('BROVYGPLTHS')
    expect(elementMenuEntries(CATEGORY_TERRAIN).map((e) => e.key).join('')).toBe('WFSNBO12AILTR')
  })

  it('chooses by key case-insensitively and maps F-keys to menus', () => {
    const items = elementMenuEntries(CATEGORY_CREATURE)
    expect(entryForKey(items, 'l')?.element).toBe(E.LION)
    expect(entryForKey(items, 'L')?.element).toBe(E.LION)
    expect(entryForKey(items, 'q')).toBeUndefined()
    expect(entryForKey(items, 'Enter')).toBeUndefined()
    expect(categoryForFunctionKey('F2')).toBe(CATEGORY_CREATURE)
    expect(categoryForFunctionKey('F4')).toBeUndefined()
  })

  it('draws menu glyphs as ZZT would (DrawProcs included)', () => {
    expect(previewGlyph(E.OBJECT, 0x0f, { cycle: 3, p1: 1, p2: 0, p3: 0, stepX: 0, stepY: 0 })).toEqual({ char: 1, attr: 0x0f })
    expect(previewGlyph(E.LION, 0x0c)).toEqual({ char: 234, attr: 0x0c })
    expect(previewGlyph(E.PLAYER, 0x1f)).toEqual({ char: 2, attr: 0x1f })
    expect(previewGlyph(E.INVISIBLE, 0x0e).char).toBe(176)
  })
})
