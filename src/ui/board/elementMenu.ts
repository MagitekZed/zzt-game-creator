/**
 * F1/F2/F3 element menus (UI-SPEC §7.10, §9.2): ZZT's own Items / Creatures /
 * Terrain menus — the standard elements of each EditorCategory in ascending
 * ID order, with ZZT's shortcut letters and CategoryName headers exactly as
 * src/core/elements defines them. Plus the glyph a menu row shows (the
 * element as ZZT would draw it when placed with the current colour).
 */

import type { Board } from '../../core/model'
import { CATEGORY_CREATURE, CATEGORY_ITEM, CATEGORY_TERRAIN, E, ELEMENTS, getElement } from '../../core/elements'
import { createBoard } from '../../core/create'
import { placeElement } from '../../core/ops'
import { tileGlyph } from '../../core/render'
import type { StatTemplate } from '../../state/types'

export type MenuCategory = typeof CATEGORY_ITEM | typeof CATEGORY_CREATURE | typeof CATEGORY_TERRAIN

export const MENU_CATEGORIES: readonly MenuCategory[] = Object.freeze([CATEGORY_ITEM, CATEGORY_CREATURE, CATEGORY_TERRAIN])

export const MENU_INFO: Readonly<Record<MenuCategory, { readonly title: string; readonly key: string }>> = Object.freeze({
  [CATEGORY_ITEM]: { title: 'Items', key: 'F1' },
  [CATEGORY_CREATURE]: { title: 'Creatures', key: 'F2' },
  [CATEGORY_TERRAIN]: { title: 'Terrain', key: 'F3' },
})

export interface ElementMenuEntry {
  readonly element: number
  /** ZZT's shortcut key (upper case letter or digit). */
  readonly key: string
  readonly name: string
  /** ZZT's CategoryName printed before this row ('Conveyors:', 'Beasts:', …), or ''. */
  readonly header: string
}

/** The standard elements of a menu (ZZT's EditorCategory), in ID order. */
export function elementMenuEntries(category: MenuCategory): ElementMenuEntry[] {
  return ELEMENTS.filter((d) => d.defined && d.editorCategory === category && d.editorShortcut !== '').map((d) => ({
    element: d.id,
    key: d.editorShortcut.toUpperCase(),
    name: d.displayName,
    header: d.categoryName,
  }))
}

/** The entry a key chooses (case-insensitive; digits by the character). */
export function entryForKey(entries: readonly ElementMenuEntry[], key: string): ElementMenuEntry | undefined {
  if (key.length !== 1) return undefined
  const k = key.toUpperCase()
  return entries.find((e) => e.key === k)
}

/** Menu category for F1/F2/F3, else undefined. */
export function categoryForFunctionKey(key: string): MenuCategory | undefined {
  if (key === 'F1') return CATEGORY_ITEM
  if (key === 'F2') return CATEGORY_CREATURE
  if (key === 'F3') return CATEGORY_TERRAIN
  return undefined
}

let scratch: Board | null = null
const glyphCache = new Map<string, { char: number; attr: number }>()

/**
 * The glyph and attribute of `element` placed with colour byte `colour`
 * (and its stat template), as ZZT's editor would draw it: the element is
 * placed on a scratch board with core placeElement and drawn with core
 * tileGlyph, so DrawProc elements (objects, conveyors, pushers…) show their
 * real character.
 */
export function previewGlyph(element: number, colour: number, template?: Pick<StatTemplate, 'p1' | 'p2' | 'p3' | 'stepX' | 'stepY' | 'cycle'>): { char: number; attr: number } {
  const key = `${element}:${colour}:${template ? [template.p1, template.p2, template.p3, template.stepX, template.stepY].join(',') : ''}`
  const hit = glyphCache.get(key)
  if (hit) return hit
  let g: { char: number; attr: number }
  try {
    if (element === E.PLAYER) {
      g = { char: getElement(E.PLAYER).char, attr: getElement(E.PLAYER).color }
    } else {
      scratch ??= createBoard()
      const x = 2
      const y = 2
      const placed = placeElement(scratch, x, y, element, colour & 0xff, {
        exactColor: true,
        ...(template ? { template: { p1: template.p1, p2: template.p2, p3: template.p3, stepX: template.stepX, stepY: template.stepY, cycle: template.cycle } } : {}),
      }).board
      g = tileGlyph(placed, x, y, { mode: 'editor' })
    }
  } catch {
    const def = getElement(element & 0xff)
    g = { char: def.char, attr: colour & 0xff }
  }
  if (glyphCache.size > 512) glyphCache.clear()
  glyphCache.set(key, g)
  return g
}
