import { describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { brushForElement } from '../../state/slices/editor'
import { colourHint, colourRule, colourWarning, derivedColourFor, describeAttr, hexByte, isCustomColour, simpleSwatchLabel, swatchLabel, swatchTooltip } from './colour'
import { brushGlyph, elementGlyphChar, swatchGlyph } from './glyphs'

describe('colour names (UI-SPEC §3.2, §6.3)', () => {
  it('names attributes and swatches', () => {
    expect(describeAttr(0x4e)).toBe('Yellow on dark red')
    expect(describeAttr(0x8c)).toBe('Red on black, blinking')
    expect(hexByte(12)).toBe('$0C')
    expect(swatchLabel('fg', 12)).toBe('Foreground 12, Red (OOP: RED)')
    expect(swatchLabel('fg', 4)).toBe('Foreground 4, Dark red')
    expect(swatchLabel('bg', 1)).toBe('Background 1, Dark blue')
    expect(swatchTooltip(9)).toBe('9 · Blue (OOP: BLUE)')
  })
})

describe('ZZT colour rules per element (§6.1)', () => {
  it('classifies elements with ZZT colours on', () => {
    expect(colourRule(E.SOLID, true)).toMatchObject({ kind: 'choiceOnBlack', fg: 'used', bg: 'ignored', blink: 'ignored', locked: false })
    expect(colourRule(E.DOOR, true)).toMatchObject({ kind: 'whiteOnChoice', fg: 'partial', bg: 'ignored' })
    expect(colourRule(E.LION, true)).toMatchObject({ kind: 'fixed', locked: true, fixedColour: 0x0c })
    expect(colourRule(E.WATER, true)).toMatchObject({ kind: 'fixed', fixedColour: 0xf9 })
    expect(colourRule(E.PLAYER, false)).toMatchObject({ kind: 'player', locked: true, fixedColour: 0x1f })
    expect(colourRule(48, true)).toMatchObject({ kind: 'text', fg: 'used', bg: 'ignored' })
    expect(colourRule(E.EMPTY, true)).toMatchObject({ kind: 'exact', bg: 'used' })
  })

  it('uses the exact colour with ZZT colours off', () => {
    expect(colourRule(E.LION, false)).toMatchObject({ kind: 'exact', locked: false })
    expect(isCustomColour({ element: E.LION, colour: 0x0e }, false)).toBe(true)
    expect(isCustomColour({ element: E.LION, colour: 0x0c }, false)).toBe(false)
    expect(isCustomColour({ element: E.LION, colour: 0x0e }, true)).toBe(false)
    expect(isCustomColour({ element: E.SOLID, colour: 0x4e }, false)).toBe(false)
  })

  it('writes the hint line', () => {
    const door = brushForElement(E.DOOR, { fg: 14, bg: 0, blink: false }, true, 'palette')
    expect(door.colour).toBe(0x6f)
    expect(colourHint(door, true, 'Door', 'D')).toBe('Door → $6F white on brown (ZZT rule) · D for exact')
    expect(colourHint({ element: E.LION, colour: 0x0c }, true, 'Lion', 'D')).toBe('Lion always uses $0C in ZZT · D to override')
    expect(colourHint({ element: E.LION, colour: 0x0e }, false, 'Lion', 'D')).toBe('Custom colour: ZZT would use $0C · D for ZZT colours')
    expect(colourHint({ element: E.EMPTY, colour: 0x1e }, true, 'Empty', 'D')).toContain('$1E')
    expect(colourHint({ element: E.LION, colour: 0x0c }, true, 'Lion', '')).toBe('Lion always uses $0C in ZZT')
  })

  it('warns about black keys and doors', () => {
    expect(colourWarning({ element: E.KEY, colour: 0x08 })).toContain('Black key')
    expect(colourWarning({ element: E.KEY, colour: 0x0c })).toBeNull()
    expect(colourWarning({ element: E.DOOR, colour: 0x0f })).toContain('Black door')
    expect(colourWarning({ element: E.DOOR, colour: 0x1f })).toBeNull()
  })

  it('labels simple swatches for doors and text', () => {
    expect(simpleSwatchLabel(E.DOOR, 9, true, 'Door')).toBe('Blue door')
    expect(simpleSwatchLabel(50, 12, true, 'White on red')).toBe('Text: white on red')
    expect(simpleSwatchLabel(E.SOLID, 12, true, 'Solid')).toBe('12 · Red (OOP: RED)')
  })

  it('derives the previewed colour like the editor slice', () => {
    expect(derivedColourFor({ element: E.DOOR }, { fg: 9, bg: 3, blink: true }, true)).toEqual({ element: E.DOOR, colour: 0x1f })
    expect(derivedColourFor({ element: 47, char: 65 }, { fg: 12, bg: 0, blink: false }, true)).toEqual({ element: 50, colour: 65 })
  })
})

describe('glyphs drawn through the core renderer', () => {
  it('draws brushes as the board would', () => {
    expect(brushGlyph({ element: E.SOLID, colour: 0x0c })).toEqual({ char: 219, attr: 0x0c })
    expect(brushGlyph({ element: E.LINE, colour: 0x0e })).toEqual({ char: 206, attr: 0x0e })
    expect(brushGlyph({ element: 47, colour: 65 })).toEqual({ char: 65, attr: 0x1f })
    expect(brushGlyph({ element: E.PLAYER, colour: 0x1f })).toEqual({ char: 2, attr: 0x1f })
    expect(brushGlyph({ element: E.INVISIBLE, colour: 0x0e }).char).toBe(176)
    const obj = brushForElement(E.OBJECT, { fg: 15, bg: 0, blink: false }, true, 'palette')
    expect(brushGlyph(obj).char).toBe(obj.stat?.p1)
  })

  it('shows Empty as ▒ in swatches and uses the editor table for defaults', () => {
    expect(swatchGlyph({ element: E.EMPTY }, E.EMPTY, 0x1e)).toEqual({ char: 177, attr: 0x1e })
    expect(elementGlyphChar(E.INVISIBLE)).toBe(176)
    expect(elementGlyphChar(E.GEM)).toBe(4)
  })
})
