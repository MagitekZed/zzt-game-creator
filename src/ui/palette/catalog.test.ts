import { describe, expect, it } from 'vitest'
import { E, ELEMENTS } from '../../core/elements'
import { CATALOGUE, NON_STANDARD_GROUP, countMatches, elementFacts, entryFor, isUnsafeElement, paletteGroups, promptLabel, searchEntries, unsafeConfirmText } from './catalog'

const ids = (groups: ReturnType<typeof paletteGroups>) => groups.flatMap((g) => g.entries.map((e) => e.element))
const base = { expert: false, favourites: [], recent: [] }

describe('palette catalogue (UI-SPEC §9.1)', () => {
  it('lists ZZT menu elements in ascending ID order under ZZT CategoryName headers', () => {
    const items = paletteGroups('items', base).filter((g) => !g.nonStandard)
    expect(items.map((g) => g.label)).toEqual(['Items:', 'Conveyors:'])
    expect(ids(items)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 17])
    const creatures = paletteGroups('creatures', base).filter((g) => !g.nonStandard)
    expect(creatures.map((g) => g.label)).toEqual(['Creatures:', 'Beasts:', 'Centipedes'])
    expect(ids(creatures)).toEqual([34, 35, 36, 37, 38, 39, 40, 41, 42, 44, 45])
    const terrain = paletteGroups('terrain', base).filter((g) => !g.nonStandard)
    expect(terrain.map((g) => g.label)).toEqual(['Terrains:', 'Walls:'])
    expect(ids(terrain)).toEqual([19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 32])
  })

  it('uses the engine shortcut letters and names', () => {
    for (const e of CATALOGUE.filter((x) => x.standard && x.category !== 'text')) {
      expect(e.shortcut).toBe(ELEMENTS[e.element].editorShortcut)
      expect(e.label).toBe(ELEMENTS[e.element].name)
    }
    expect(entryFor(E.PLAYER)?.shortcut).toBe('Z')
    expect(entryFor(E.SLIDER_NS)?.shortcut).toBe('1')
  })

  it('puts non-standard elements in a trailing group with badges; Unsafe only in Expert', () => {
    const items = paletteGroups('items', base)
    const ns = items.filter((g) => g.nonStandard)
    expect(ns).toHaveLength(1)
    expect(ns[0].label).toBe(NON_STANDARD_GROUP)
    expect(ids(ns)).toEqual([E.STAR, E.BULLET])
    expect(ns[0].entries.every((e) => e.badge === 'ns')).toBe(true)

    const basic = ids(paletteGroups('terrain', base).filter((g) => g.nonStandard))
    expect(basic).toEqual([E.EMPTY, E.LINE, E.BOARD_EDGE, E.BLINK_RAY_EW, E.BLINK_RAY_NS, 46])
    const expert = ids(paletteGroups('terrain', { ...base, expert: true }).filter((g) => g.nonStandard))
    expect(expert).toEqual([...basic, E.MESSAGE_TIMER, E.MONITOR])
    expect(entryFor(E.BOARD_EDGE)?.badge).toBe('trick')
    expect(entryFor(E.LINE)?.note).toBe('ZZT offers this as pattern 5.')
    expect(isUnsafeElement(E.MONITOR)).toBe(true)
    expect(isUnsafeElement(E.LION)).toBe(false)
  })

  it('marks stat elements (not the player, which moves stat 0)', () => {
    expect(entryFor(E.LION)?.usesStat).toBe(true)
    expect(entryFor(E.GEM)?.usesStat).toBe(false)
    expect(entryFor(E.PLAYER)?.usesStat).toBe(false)
  })

  it('has the seven text styles in the Text tab', () => {
    const text = paletteGroups('text', base)
    expect(ids(text)).toEqual([47, 48, 49, 50, 51, 52, 53])
    expect(text[0].entries.map((e) => e.label)).toEqual(['White on blue', 'White on green', 'White on cyan', 'White on red', 'White on purple', 'White on brown', 'White on black'])
  })

  it('All shows every standard row first and one non-standard group', () => {
    const all = paletteGroups('all', base)
    expect(all.filter((g) => g.nonStandard)).toHaveLength(1)
    expect(all[all.length - 1].nonStandard).toBe(true)
    expect(ids(all)).toContain(E.LION)
    expect(ids(all)).toContain(47)
  })

  it('★ shows favourites (in order) then recent elements without duplicates', () => {
    const g = paletteGroups('favourites', { expert: false, favourites: [E.LION, E.GEM], recent: [E.GEM, E.SOLID, E.MONITOR] })
    expect(g.map((x) => x.label)).toEqual(['Favourites', 'Recent'])
    expect(ids([g[0]])).toEqual([E.LION, E.GEM])
    expect(ids([g[1]])).toEqual([E.SOLID]) // Gem is a favourite, Monitor is Expert-only
    expect(paletteGroups('favourites', base)).toEqual([])
  })
})

describe('element search', () => {
  const names = (q: string) => searchEntries(CATALOGUE, q).map((e) => e.label)

  it('matches names, ZZT-OOP kind words and synonyms', () => {
    expect(names('lion')[0]).toBe('Lion')
    expect(names('spinninggun')).toEqual(['Spinning gun'])
    expect(names('wall')).toEqual(expect.arrayContaining(['Solid', 'Normal', 'Breakable', 'Fake', 'Invisible', 'Line wall']))
    expect(names('teleport')).toEqual(expect.arrayContaining(['Door', 'Passage', 'Transporter']))
    expect(names('enemy')).toEqual(expect.arrayContaining(['Lion', 'Tiger', 'Bear', 'Ruffian']))
    expect(names('enemy')).not.toContain('Gem')
    expect(names('slider ns')).toContain('Slider (NS)')
  })

  it('ranks exact and prefix label matches first', () => {
    expect(names('gem')[0]).toBe('Gem')
    expect(names('blink')[0]).toBe('Blink wall')
  })

  it('searches every category from any tab, grouped by category, and counts all matches', () => {
    expect(ids(paletteGroups('items', { ...base, query: 'lion' }))).toEqual([E.LION])
    expect(ids(paletteGroups('favourites', { ...base, query: 'lion' }))).toEqual([E.LION])
    const teleport = paletteGroups('items', { ...base, query: 'teleport' })
    expect(teleport.map((g) => g.label)).toEqual(['Items', 'Terrain'])
    expect(ids(teleport)).toEqual([E.DOOR, E.PASSAGE, E.TRANSPORTER])
    expect(ids(paletteGroups('items', { ...base, query: 'enemy' }))).toEqual(expect.arrayContaining([E.LION, E.TIGER, E.BEAR]))
    expect(countMatches('lion', false)).toBe(1)
    expect(countMatches('', false)).toBe(CATALOGUE.filter((e) => !e.expertOnly).length)
  })

  it('ranks best matches first; ties prefer the active tab; non-standard rows form one trailing group', () => {
    expect(paletteGroups('terrain', { ...base, query: 'b' })[0].label).toBe('Terrain')
    expect(paletteGroups('items', { ...base, query: 'b' })[0].label).toBe('Items')
    const ray = paletteGroups('creatures', { ...base, query: 'ray' })
    expect(ray[ray.length - 1]).toMatchObject({ label: NON_STANDARD_GROUP, nonStandard: true })
    expect(ids(ray.filter((g) => g.nonStandard))).toEqual([E.BLINK_RAY_EW, E.BLINK_RAY_NS])
    expect(ids(ray.filter((g) => !g.nonStandard))).toEqual([E.BLINK_WALL])
    // Expert-only rows stay hidden in Basic.
    expect(ids(paletteGroups('items', { ...base, query: 'monitor' }))).toEqual([])
    expect(ids(paletteGroups('items', { ...base, expert: true, query: 'monitor' }))).toEqual([E.MONITOR])
  })
})

describe('element card facts', () => {
  it('describes a gem in plain words', () => {
    const f = elementFacts(E.GEM)
    expect(f.description).toContain('+1 gem')
    expect(f.usesStat).toBe('Uses a stat: no')
    expect(f.oopName).toBe('GEM')
    expect(f.shortcut).toBe('F1 then G')
    expect(f.colourRule).toBe('Colour: you choose (on black)')
  })

  it('states fixed colours and stat use', () => {
    const f = elementFacts(E.LION)
    expect(f.colourRule).toBe('Colour: always red ($0C)')
    expect(f.usesStat).toContain('yes')
    expect(f.prompts).toEqual(['Intelligence'])
    expect(f.shortcut).toBe('F2 then L')
    expect(elementFacts(E.DOOR).colourRule).toBe('Colour: white on the colour you choose')
    expect(elementFacts(E.SPINNING_GUN).oopName).toBe('SPINNINGGUN')
    expect(elementFacts(E.BOARD_EDGE).oopName).toBeNull()
    expect(elementFacts(E.STAR).shortcut).toBeNull()
  })

  it('strips ZZT prompt punctuation', () => {
    expect(promptLabel('Duplication rate?;SF')).toBe('Duplication rate')
    expect(promptLabel('Intelligence?')).toBe('Intelligence')
  })
})

describe('unsafeConfirmText (r5-4: one text for the palette and the board drop)', () => {
  it("is the element's own catalog note plus \"Place anyway?\", with a generic line for an element without a note", () => {
    const unsafe = CATALOGUE.filter((e) => isUnsafeElement(e.element))
    expect(unsafe.length).toBeGreaterThan(0)
    for (const e of unsafe) {
      expect(unsafeConfirmText(e.element)).toBe(`${entryFor(e.element)?.note ?? `${e.label} is not meant to be placed on a board.`} Place anyway?`)
    }
    expect(unsafeConfirmText(E.MESSAGE_TIMER)).toMatch(/ Place anyway\?$/)
    expect(unsafeConfirmText(200)).toMatch(/is not meant to be placed on a board\. Place anyway\?$/)
  })
})
