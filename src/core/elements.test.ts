import { describe, expect, it } from 'vitest'
import {
  CATEGORY_CREATURE,
  CATEGORY_ITEM,
  CATEGORY_NONE,
  CATEGORY_TERRAIN,
  COLOR_CHOICE_ON_BLACK,
  COLOR_CHOICE_ON_CHOICE,
  COLOR_NAMES,
  COLOR_SPECIAL_MIN,
  COLOR_WHITE_ON_CHOICE,
  E,
  EDITOR_COLORS,
  EDITOR_DEFAULT_COLOR,
  EDITOR_PATTERNS,
  EDITOR_STAT_DEFAULTS,
  ELEMENTS,
  ELEMENTS_EDITOR,
  E_TEXT_MAX,
  E_TEXT_MIN,
  OOP_NO_COLOR,
  PALETTE_RGB,
  colorNameForIndex,
  doorColorIndex,
  editorPlacementColor,
  editorPlacementColorFor,
  editorPlacementStatParams,
  editorTextElement,
  elementUsesStat,
  getElement,
  isDefinedElement,
  isTextElement,
  keyColorIndex,
  oopColorFromWord,
  oopPlaceColor,
  oopTileMatchColor,
  textElementAttr,
  type ElementDef,
} from './elements'

const ids = (pred: (d: ElementDef) => boolean): number[] => ELEMENTS.filter(pred).map((d) => d.id)

/** OOP.PAS OopStringToWord: keep A–Z and 0–9, upper-case a–z, drop everything else. */
const oopStringToWord = (s: string): string =>
  [...s]
    .filter((c) => /[A-Za-z0-9]/.test(c))
    .join('')
    .toUpperCase()

describe('ELEMENTS table shape (GAMEVARS.PAS ElementDefs: array[0..MAX_ELEMENT])', () => {
  it('has 54 entries indexed by id, all frozen', () => {
    expect(ELEMENTS).toHaveLength(54)
    expect(ELEMENTS_EDITOR).toHaveLength(54)
    ELEMENTS.forEach((d, i) => expect(d.id).toBe(i))
    expect(Object.isFrozen(ELEMENTS)).toBe(true)
    expect(Object.isFrozen(ELEMENTS[0])).toBe(true)
  })

  it('E matches the GAMEVARS.PAS constants and constName; there is no constant for 46', () => {
    expect(E.EMPTY).toBe(0)
    expect(E.CENTIPEDE_SEGMENT).toBe(45)
    expect(E.TEXT_BLUE).toBe(47)
    expect(E.TEXT_WHITE).toBe(53)
    expect(E_TEXT_MIN).toBe(47) // E_TEXT_MIN = E_TEXT_BLUE
    expect(E_TEXT_MAX).toBe(53)
    expect(Object.values(E)).not.toContain(46)
    expect(Object.keys(E)).toHaveLength(53)
    for (const [key, id] of Object.entries(E)) expect(ELEMENTS[id]?.constName).toBe(`E_${key}`)
    expect(ELEMENTS[46]?.constName).toBe('')
  })

  it('colour and category constants (GAMEVARS.PAS)', () => {
    expect(COLOR_SPECIAL_MIN).toBe(0xf0)
    expect(COLOR_CHOICE_ON_BLACK).toBe(0xff)
    expect(COLOR_WHITE_ON_CHOICE).toBe(0xfe)
    expect(COLOR_CHOICE_ON_CHOICE).toBe(0xfd)
    expect([CATEGORY_NONE, CATEGORY_ITEM, CATEGORY_CREATURE, CATEGORY_TERRAIN]).toEqual([0, 1, 2, 3])
  })
})

describe('ELEMENTS spot checks against ELEMENTS.PAS InitElementDefs (line numbers at commit ef32f44)', () => {
  // Each row: id, expected subset of the def, and the source it was read from.
  const cases: ReadonlyArray<readonly [number, Partial<ElementDef>, string]> = [
    // L1549–1553: ElementDefs[0] Character ' ', Color $70, Pushable, Walkable, Name 'Empty'
    [0, { char: 32, color: 0x70, pushable: true, walkable: true, name: 'Empty', cycle: -1 }, 'L1549'],
    // L1555–1559: Monitor Character ' ', Color $07, Cycle 1, not in a menu
    [3, { char: 32, color: 0x07, cycle: 1, name: 'Monitor', editorCategory: 0 }, 'L1555'],
    // L1561–1568: Water #176, $F9, PlaceableOnTop, F3 'W', header 'Terrains:', NOT walkable
    [19, { char: 176, color: 0xf9, placeableOnTop: true, walkable: false, editorCategory: 3, editorShortcut: 'W', categoryName: 'Terrains:' }, 'L1561'],
    // L1570–1576: Forest #176, $20, Walkable := false (explicit)
    [20, { char: 176, color: 0x20, walkable: false, editorShortcut: 'F', name: 'Forest' }, 'L1570'],
    // L1578–1588: Player #2, $1F, Destructible, Pushable, VisibleInDark, Cycle 1, F1 'Z', 'Items:'
    [4, { char: 2, color: 0x1f, destructible: true, pushable: true, visibleInDark: true, walkable: false, cycle: 1, editorCategory: 1, editorShortcut: 'Z', name: 'Player', categoryName: 'Items:' }, 'L1578'],
    // L1590–1602: Lion #234, $0C, Cycle 2, 'Beasts:', 'Intelligence?', ScoreValue 1
    [41, { char: 234, color: 0x0c, cycle: 2, categoryName: 'Beasts:', param1Name: 'Intelligence?', scoreValue: 1 }, 'L1590'],
    // L1604–1617: Tiger #227, $0B, 'Firing rate?', 'Firing type?', ScoreValue 2
    [42, { char: 227, color: 0x0b, param2Name: 'Firing rate?', paramBulletTypeName: 'Firing type?', scoreValue: 2 }, 'L1604'],
    // L1619–1630: Head #233, colour left at $FF, not pushable, header 'Centipedes' (no colon), 'Deviance?'
    [44, { char: 233, color: 0xff, pushable: false, destructible: true, categoryName: 'Centipedes', param2Name: 'Deviance?', scoreValue: 1 }, 'L1619'],
    // L1632–1640: Segment 'O', ScoreValue 3
    [45, { char: 79, cycle: 2, editorShortcut: 'S', name: 'Segment', scoreValue: 3 }, 'L1632'],
    // L1642–1648: Bullet #248, $0F, Destructible, Cycle 1, not in a menu
    [18, { char: 248, color: 0x0f, destructible: true, cycle: 1, editorCategory: 0 }, 'L1642'],
    // L1650–1658: Star 'S', $0F, Destructible := false, HasDrawProc
    [15, { char: 83, color: 0x0f, destructible: false, hasDrawProc: true, cycle: 1 }, 'L1650'],
    // L1660–1665: Key #12, colour $FF, Pushable
    [8, { char: 12, color: 0xff, pushable: true, editorShortcut: 'K' }, 'L1660'],
    // L1667–1673: Ammo #132, $03
    [5, { char: 132, color: 0x03, pushable: true }, 'L1667'],
    // L1675–1681: Gem #4, Pushable, Destructible
    [7, { char: 4, color: 0xff, pushable: true, destructible: true }, 'L1675'],
    // L1683–1691: Passage #240, COLOR_WHITE_ON_CHOICE, Cycle 0, VisibleInDark, 'Room thru passage?'
    [11, { char: 240, color: 0xfe, cycle: 0, visibleInDark: true, paramBoardName: 'Room thru passage?' }, 'L1683'],
    // L1693–1698: Door #10, COLOR_WHITE_ON_CHOICE, no stat
    [9, { char: 10, color: 0xfe, cycle: -1, editorShortcut: 'D' }, 'L1693'],
    // L1700–1709: Scroll #232, $0F, Pushable, Cycle 1, 'Edit text of scroll'
    [10, { char: 232, color: 0x0f, pushable: true, cycle: 1, paramTextName: 'Edit text of scroll' }, 'L1700'],
    // L1711–1721: Duplicator #250, $0F, Cycle 2, HasDrawProc, 'U', 'Source direction?', 'Duplication rate?;SF'
    [12, { char: 250, color: 0x0f, cycle: 2, hasDrawProc: true, editorShortcut: 'U', paramDirName: 'Source direction?', param2Name: 'Duplication rate?;SF' }, 'L1711'],
    // L1723–1729: Torch #157, $06, VisibleInDark
    [6, { char: 157, color: 0x06, visibleInDark: true }, 'L1723'],
    // L1731–1741: Spinning gun #24, Cycle 2, HasDrawProc, colour $FF
    [39, { char: 24, color: 0xff, cycle: 2, hasDrawProc: true, name: 'Spinning gun' }, 'L1731'],
    // L1743–1755: Ruffian #5, $0D, Cycle 1, 'Resting time?', ScoreValue 2
    [35, { char: 5, color: 0x0d, cycle: 1, param2Name: 'Resting time?', scoreValue: 2 }, 'L1743'],
    // L1757–1769: Bear #153, $06, Cycle 3, 'Creatures:', 'Sensitivity?'
    [34, { char: 153, color: 0x06, cycle: 3, categoryName: 'Creatures:', param1Name: 'Sensitivity?', scoreValue: 1 }, 'L1757'],
    // L1771–1780: Slime '*', COLOR_CHOICE_ON_BLACK, Destructible := false, 'V', 'Movement speed?;FS'
    [37, { char: 42, color: 0xff, destructible: false, cycle: 3, editorShortcut: 'V', param1Name: '', param2Name: 'Movement speed?;FS' }, 'L1771'],
    // L1782–1790: Shark '^', $07, Cycle 3, 'Y'
    [38, { char: 94, color: 0x07, cycle: 3, editorShortcut: 'Y' }, 'L1782'],
    // L1792–1800: Clockwise '/', Cycle 3, HasDrawProc, F1 '1', 'Conveyors:'
    [16, { char: 47, cycle: 3, hasDrawProc: true, editorCategory: 1, editorShortcut: '1', categoryName: 'Conveyors:' }, 'L1792'],
    // L1802–1809: Counter '\', Cycle 2
    [17, { char: 92, cycle: 2, hasDrawProc: true, editorShortcut: '2', name: 'Counter' }, 'L1802'],
    // L1811–1815: Solid #219, 'Walls:'
    [21, { char: 219, color: 0xff, categoryName: 'Walls:', editorShortcut: 'S' }, 'L1811'],
    // L1817–1820: Normal #178
    [22, { char: 178, color: 0xff, editorShortcut: 'N' }, 'L1817'],
    // L1822–1825: Line #206, HasDrawProc, NO editor category (pattern 5 only)
    [31, { char: 206, hasDrawProc: true, name: 'Line', editorCategory: 0, editorShortcut: '' }, 'L1822'],
    // L1827 / L1829: blink rays get only a Character; Name stays ''
    [43, { char: 186, name: '', cycle: -1, editorCategory: 0 }, 'L1827'],
    [33, { char: 205, name: '', cycle: -1, editorCategory: 0 }, 'L1829'],
    // L1831–1835: Ricochet '*', $0A
    [32, { char: 42, color: 0x0a, editorShortcut: 'R' }, 'L1831'],
    // L1837–1841: Breakable #177, Destructible := false (explicit)
    [23, { char: 177, destructible: false, editorShortcut: 'B' }, 'L1837'],
    // L1843–1848: Boulder #254, Pushable
    [24, { char: 254, pushable: true }, 'L1843'],
    // L1850–1860: sliders are NOT Pushable (pushed by a special case in ElementPushablePush)
    [25, { char: 18, pushable: false, name: 'Slider (NS)', editorShortcut: '1' }, 'L1850'],
    [26, { char: 29, pushable: false, name: 'Slider (EW)', editorShortcut: '2' }, 'L1856'],
    // L1862–1871: Transporter #197, HasDrawProc, Cycle 2, 'Direction?'
    [30, { char: 197, hasDrawProc: true, cycle: 2, paramDirName: 'Direction?' }, 'L1862'],
    // L1873–1882: Pusher #16, Cycle 4, F2 'P', 'Push direction?'
    [40, { char: 16, color: 0xff, cycle: 4, editorCategory: 2, editorShortcut: 'P', paramDirName: 'Push direction?' }, 'L1873'],
    // L1884–1893: Bomb #11, HasDrawProc, Pushable, Cycle 6
    [13, { char: 11, hasDrawProc: true, pushable: true, cycle: 6 }, 'L1884'],
    // L1895–1900: Energizer #127, $05
    [14, { char: 127, color: 0x05, editorShortcut: 'E' }, 'L1895'],
    // L1902–1912: Blink wall #206, Cycle 1, 'Starting time', 'Period', 'Wall direction' (no '?')
    [29, { char: 206, cycle: 1, hasDrawProc: true, param1Name: 'Starting time', param2Name: 'Period', paramDirName: 'Wall direction' }, 'L1902'],
    // L1914–1920: Fake #178, PlaceableOnTop, Walkable
    [27, { char: 178, placeableOnTop: true, walkable: true, editorShortcut: 'A' }, 'L1914'],
    // L1922–1926: Invisible ' ' in the game table
    [28, { char: 32, color: 0xff, editorShortcut: 'I' }, 'L1922'],
    // L1928–1938: Object #2, colour $FF, Cycle 3, HasDrawProc, F2 'O', 'Character?', 'Edit Program'
    [36, { char: 2, color: 0xff, cycle: 3, hasDrawProc: true, editorCategory: 2, editorShortcut: 'O', param1Name: 'Character?', paramTextName: 'Edit Program' }, 'L1928'],
    // L1940 / L1942: elements 2 and 1 only get procedures; all data stays at the defaults
    [2, { char: 32, color: 0xff, name: '', cycle: -1, editorCategory: 0 }, 'L1940'],
    [1, { char: 32, color: 0xff, name: '', cycle: -1, walkable: false }, 'L1942'],
  ]

  it.each(cases)('element %i matches InitElementDefs', (id, expected) => {
    expect(ELEMENTS[id]).toMatchObject(expected)
  })

  it('has at least 40 source spot checks', () => {
    expect(cases.length).toBeGreaterThanOrEqual(40)
  })

  it('46 keeps every InitElementDefs default (L1522–1547; no ElementDefs[46] assignment) and is not defined', () => {
    expect(ELEMENTS[46]).toMatchObject({
      id: 46,
      constName: '',
      name: '',
      char: 32,
      color: 0xff,
      destructible: false,
      pushable: false,
      visibleInDark: false,
      placeableOnTop: false,
      walkable: false,
      hasDrawProc: false,
      cycle: -1,
      scoreValue: 0,
      editorCategory: 0,
      editorShortcut: '',
      categoryName: '',
      param1Name: '',
      param2Name: '',
      paramBulletTypeName: '',
      paramBoardName: '',
      paramDirName: '',
      paramTextName: '',
      defined: false,
    })
    expect(ELEMENTS.filter((d) => !d.defined).map((d) => d.id)).toEqual([46])
  })

  it('text elements 47..53 are never assigned in InitElementDefs: defaults, empty Name', () => {
    for (let id = 47; id <= 53; id++) {
      expect(ELEMENTS[id]).toMatchObject({ char: 32, color: 0xff, cycle: -1, name: '', walkable: false, editorCategory: 0, defined: true })
    }
  })

  it('InitElementsEditor (L1952–1958): Invisible is #176 in the editor table, nothing else differs', () => {
    expect(ELEMENTS_EDITOR[28]).toMatchObject({ char: 176, color: COLOR_CHOICE_ON_BLACK })
    for (let id = 0; id <= 53; id++) {
      if (id !== 28) expect(ELEMENTS_EDITOR[id]).toEqual(ELEMENTS[id])
    }
    expect(getElement(28, 'editor').char).toBe(176)
    expect(getElement(28).char).toBe(32)
  })
})

describe('derived element sets (02 §4, §8, §15)', () => {
  it('flag sets', () => {
    expect(ids((d) => d.visibleInDark)).toEqual([4, 6, 11]) // 02 §15: Player, Torch, Passage
    expect(ids((d) => d.walkable)).toEqual([0, 27]) // Empty, Fake
    expect(ids((d) => d.placeableOnTop)).toEqual([19, 27]) // Water, Fake
    expect(ids((d) => d.hasDrawProc)).toEqual([12, 13, 15, 16, 17, 29, 30, 31, 36, 39, 40])
    expect(ids((d) => d.destructible)).toEqual([4, 7, 18, 34, 35, 41, 42, 44, 45])
    expect(ids((d) => d.pushable)).toEqual([0, 4, 5, 7, 8, 10, 13, 24, 34, 35, 41, 42])
  })

  it('stat elements are exactly those with Cycle >= 0 (02 §8)', () => {
    expect(ids((d) => d.cycle >= 0)).toEqual([3, 4, 10, 11, 12, 13, 15, 16, 17, 18, 29, 30, 34, 35, 36, 37, 38, 39, 40, 41, 42, 44, 45])
  })

  it('score values (02 §4)', () => {
    const scored = Object.fromEntries(ELEMENTS.filter((d) => d.scoreValue !== 0).map((d) => [d.id, d.scoreValue]))
    expect(scored).toEqual({ 34: 1, 35: 2, 41: 1, 42: 2, 44: 1, 45: 3 })
  })

  it('F1/F2/F3 menus list elements in ascending id order with unique shortcuts (EDITOR.PAS EditorLoop, 02 §6.1)', () => {
    const menu = (cat: number) => ELEMENTS.filter((d) => d.editorCategory === cat).map((d) => d.editorShortcut).join('')
    expect(menu(CATEGORY_ITEM)).toBe('ZATGKDSPUBE12')
    expect(menu(CATEGORY_CREATURE)).toBe('BROVYGPLTHS')
    expect(menu(CATEGORY_TERRAIN)).toBe('WFSNBO12AILTR')
    for (const cat of [1, 2, 3]) expect(new Set(menu(cat)).size).toBe(menu(cat).length)
    // Elements outside a menu have no shortcut (#0) and no header.
    for (const d of ELEMENTS.filter((e) => e.editorCategory === 0)) {
      expect(d.editorShortcut).toBe('')
      expect(d.categoryName).toBe('')
    }
  })
})

describe('names', () => {
  it('every element 0..53 except 46 has a display name; 46 is labelled undefined', () => {
    for (const d of ELEMENTS) {
      expect(d.displayName.length).toBeGreaterThan(0)
      if (d.id !== 46) expect(d.displayName).not.toMatch(/^Undefined/)
    }
    expect(ELEMENTS[46]?.displayName).toBe('Undefined (46)')
    expect(ELEMENTS[1]?.displayName).toBe('Board edge')
    expect(ELEMENTS[53]?.displayName).toBe('White text')
  })

  it('engine Name is empty exactly for 1, 2, 33, 43, 46, 47..53 (02 §17.2) and displayName = name otherwise', () => {
    expect(ids((d) => d.name === '')).toEqual([1, 2, 33, 43, 46, 47, 48, 49, 50, 51, 52, 53])
    for (const d of ELEMENTS) if (d.name !== '') expect(d.displayName).toBe(d.name)
  })

  it('ZZT-OOP kind words (OopStringToWord(Name)) match 02 §17.2 and are unique', () => {
    const words = ELEMENTS.filter((d) => d.name !== '').map((d) => oopStringToWord(d.name))
    expect(new Set(words).size).toBe(words.length)
    expect(oopStringToWord(ELEMENTS[39]!.name)).toBe('SPINNINGGUN')
    expect(oopStringToWord(ELEMENTS[25]!.name)).toBe('SLIDERNS')
    expect(oopStringToWord(ELEMENTS[29]!.name)).toBe('BLINKWALL')
    expect(oopStringToWord(ELEMENTS[44]!.name)).toBe('HEAD')
  })

  it('all strings fit string[20] (GAMEVARS.PAS TElementDef)', () => {
    for (const d of ELEMENTS) {
      for (const s of [d.name, d.categoryName, d.param1Name, d.param2Name, d.paramBulletTypeName, d.paramBoardName, d.paramDirName, d.paramTextName]) {
        expect(s.length).toBeLessThanOrEqual(20)
      }
    }
  })
})

describe('getElement / isDefinedElement', () => {
  it('returns table entries for 0..53', () => {
    expect(getElement(E.OBJECT)).toBe(ELEMENTS[36])
    expect(getElement(46).defined).toBe(false)
  })

  it('returns an undefined all-defaults def for 54..255 (04 E-ID-1)', () => {
    for (const id of [54, 128, 255]) {
      const d = getElement(id)
      expect(d).toMatchObject({ id, defined: false, name: '', constName: '', char: 32, color: 0xff, cycle: -1, walkable: false, hasDrawProc: false })
      expect(d.displayName).toBe(`Undefined (${id})`)
      expect(getElement(id)).toBe(d) // cached
      expect(getElement(id, 'editor').defined).toBe(false)
    }
  })

  it('rejects non-bytes', () => {
    expect(() => getElement(256)).toThrow(RangeError)
    expect(() => getElement(-1)).toThrow(RangeError)
    expect(() => getElement(1.5)).toThrow(RangeError)
  })

  it('isDefinedElement', () => {
    expect(isDefinedElement(0)).toBe(true)
    expect(isDefinedElement(53)).toBe(true)
    expect(isDefinedElement(46)).toBe(false)
    expect(isDefinedElement(54)).toBe(false)
  })
})

describe('elementUsesStat (EDITOR.PAS EditorLoop / OOP.PAS OopPlaceTile: Cycle >= 0)', () => {
  it('follows the def Cycle', () => {
    expect(elementUsesStat(E.OBJECT)).toBe(true)
    expect(elementUsesStat(E.PASSAGE)).toBe(true) // Cycle 0 still gets a stat
    expect(elementUsesStat(E.SCROLL)).toBe(true)
    expect(elementUsesStat(E.GEM)).toBe(false)
    expect(elementUsesStat(E.DOOR)).toBe(false)
    expect(elementUsesStat(E.MESSAGE_TIMER)).toBe(false) // created by DisplayMessage, not by placement
    expect(elementUsesStat(46)).toBe(false)
    expect(elementUsesStat(200)).toBe(false)
  })
})

describe('text elements (GAME.PAS BoardDrawTile, EDITOR.PAS F4; 02 §16)', () => {
  it('isTextElement', () => {
    expect(isTextElement(46)).toBe(false)
    expect(isTextElement(47)).toBe(true)
    expect(isTextElement(53)).toBe(true)
    expect(isTextElement(54)).toBe(false)
  })

  it('textElementAttr: ((e - 47) + 1) * 16 + $0F for 47..52, $0F for 53', () => {
    expect([47, 48, 49, 50, 51, 52, 53].map((id) => textElementAttr(id))).toEqual([0x1f, 0x2f, 0x3f, 0x4f, 0x5f, 0x6f, 0x0f])
    expect([47, 48, 49, 50, 51, 52, 53].map((id) => textElementAttr(id, true))).toEqual([0x10, 0x20, 0x30, 0x40, 0x50, 0x60, 0x0f])
    expect(() => textElementAttr(46)).toThrow(RangeError)
  })

  it('editorTextElement: (cursorColor - 9) + E_TEXT_MIN', () => {
    expect(EDITOR_COLORS.map(editorTextElement)).toEqual([47, 48, 49, 50, 51, 52, 53])
    expect(() => editorTextElement(8)).toThrow(RangeError)
    expect(() => editorTextElement(16)).toThrow(RangeError)
  })
})

describe('editorPlacementColor (EDITOR.PAS EditorLoop F1/F2/F3 branch; 02 §2.1)', () => {
  it('starts at $0E and can choose $09..$0F', () => {
    expect(EDITOR_DEFAULT_COLOR).toBe(0x0e)
    expect(EDITOR_COLORS).toEqual([9, 10, 11, 12, 13, 14, 15])
  })

  it('COLOR_CHOICE_ON_BLACK ($FF): elemMenuColor := cursorColor', () => {
    for (const c of EDITOR_COLORS) {
      expect(editorPlacementColor(E.GEM, c)).toBe(c)
      expect(editorPlacementColor(E.OBJECT, c)).toBe(c)
      expect(editorPlacementColor(E.NORMAL, c)).toBe(c)
    }
  })

  it('COLOR_WHITE_ON_CHOICE ($FE): (cursorColor * $10) - $71 → white on the dark colour', () => {
    expect(EDITOR_COLORS.map((c) => editorPlacementColor(E.DOOR, c))).toEqual([0x1f, 0x2f, 0x3f, 0x4f, 0x5f, 0x6f, 0x7f])
    expect(editorPlacementColor(E.PASSAGE, 0x0e)).toBe(0x6f)
  })

  it('COLOR_CHOICE_ON_CHOICE ($FD): ((cursorColor - 8) * $11) + 8 (no 3.2 element uses it)', () => {
    expect(ELEMENTS.some((d) => d.color === COLOR_CHOICE_ON_CHOICE)).toBe(false)
    expect(EDITOR_COLORS.map((c) => editorPlacementColorFor(COLOR_CHOICE_ON_CHOICE, c))).toEqual([0x19, 0x2a, 0x3b, 0x4c, 0x5d, 0x6e, 0x7f])
  })

  it('fixed colours are written literally, including Water $F9 (>= $F0 but not $FD..$FF)', () => {
    expect(editorPlacementColor(E.AMMO, 0x0c)).toBe(0x03)
    expect(editorPlacementColor(E.TORCH, 0x0c)).toBe(0x06)
    expect(editorPlacementColor(E.WATER, 0x0c)).toBe(0xf9)
    expect(editorPlacementColor(E.FOREST, 0x0c)).toBe(0x20)
    expect(editorPlacementColor(E.LION, 0x09)).toBe(0x0c)
    expect(editorPlacementColor(E.SCROLL, 0x09)).toBe(0x0f)
  })

  it('reduces to a byte like the Pascal byte parameter (outside ZZT\'s $09..$0F)', () => {
    expect(editorPlacementColor(E.DOOR, 0x01)).toBe(0x9f) // $10 - $71 = -$61 → $9F
    expect(editorPlacementColor(E.GEM, 0x1ff)).toBe(0xff)
  })
})

describe('EDITOR_STAT_DEFAULTS (ELEMENTS.PAS InitEditorStatSettings L1966–1984)', () => {
  it('P1 4, P2 4, P3 0, Step (0,-1) for all 54 elements, except Object P1 1 and Bear P1 8', () => {
    expect(EDITOR_STAT_DEFAULTS).toHaveLength(54)
    expect(EDITOR_STAT_DEFAULTS[E.LION]).toEqual({ p1: 4, p2: 4, p3: 0, stepX: 0, stepY: -1 })
    expect(EDITOR_STAT_DEFAULTS[E.OBJECT]).toEqual({ p1: 1, p2: 4, p3: 0, stepX: 0, stepY: -1 })
    expect(EDITOR_STAT_DEFAULTS[E.BEAR]).toEqual({ p1: 8, p2: 4, p3: 0, stepX: 0, stepY: -1 })
    expect(EDITOR_STAT_DEFAULTS[E.PASSAGE]?.p3).toBe(0)
    expect(EDITOR_STAT_DEFAULTS[0]).toEqual({ p1: 4, p2: 4, p3: 0, stepX: 0, stepY: -1 })
    expect(EDITOR_STAT_DEFAULTS[53]).toEqual({ p1: 4, p2: 4, p3: 0, stepX: 0, stepY: -1 })
    const special = EDITOR_STAT_DEFAULTS.map((s, id) => [id, s.p1] as const).filter(([, p1]) => p1 !== 4)
    expect(special).toEqual([
      [34, 8],
      [36, 1],
    ])
    expect(Object.isFrozen(EDITOR_STAT_DEFAULTS[0])).toBe(true)
  })
})

describe('editorPlacementStatParams (EDITOR.PAS EditorLoop: seed a field only if its Param name is non-empty; 02 §13.2)', () => {
  const row = (cycle: number, p1: number, p2: number, p3: number, stepX: number, stepY: number) => ({ cycle, p1, p2, p3, stepX, stepY })
  it.each([
    [E.SCROLL, row(1, 0, 0, 0, 0, 0)],
    [E.PASSAGE, row(0, 0, 0, 0, 0, 0)],
    [E.DUPLICATOR, row(2, 0, 4, 0, 0, -1)],
    [E.BOMB, row(6, 0, 0, 0, 0, 0)],
    [E.CONVEYOR_CW, row(3, 0, 0, 0, 0, 0)],
    [E.CONVEYOR_CCW, row(2, 0, 0, 0, 0, 0)],
    [E.BEAR, row(3, 8, 0, 0, 0, 0)],
    [E.RUFFIAN, row(1, 4, 4, 0, 0, 0)],
    [E.OBJECT, row(3, 1, 0, 0, 0, 0)],
    [E.SLIME, row(3, 0, 4, 0, 0, 0)],
    [E.SHARK, row(3, 4, 0, 0, 0, 0)],
    [E.SPINNING_GUN, row(2, 4, 4, 0, 0, 0)],
    [E.PUSHER, row(4, 0, 0, 0, 0, -1)],
    [E.LION, row(2, 4, 0, 0, 0, 0)],
    [E.TIGER, row(2, 4, 4, 0, 0, 0)],
    [E.CENTIPEDE_HEAD, row(2, 4, 4, 0, 0, 0)],
    [E.CENTIPEDE_SEGMENT, row(2, 0, 0, 0, 0, 0)],
    [E.BLINK_WALL, row(1, 4, 4, 0, 0, -1)],
    [E.TRANSPORTER, row(2, 0, 0, 0, 0, -1)],
  ])('element %i', (id, expected) => {
    expect(editorPlacementStatParams(id)).toEqual(expected)
  })

  it('no stat for Cycle -1 elements and the player (placing it moves stat 0)', () => {
    expect(editorPlacementStatParams(E.GEM)).toBeUndefined()
    expect(editorPlacementStatParams(E.PLAYER)).toBeUndefined()
    expect(editorPlacementStatParams(46)).toBeUndefined()
  })

  it('uses remembered settings (passage P3 from ParamBoardName)', () => {
    expect(editorPlacementStatParams(E.PASSAGE, { p1: 9, p2: 9, p3: 7, stepX: 1, stepY: 0 })).toEqual(row(0, 0, 0, 7, 0, 0))
    expect(editorPlacementStatParams(E.TRANSPORTER, { p1: 9, p2: 9, p3: 7, stepX: 1, stepY: 0 })).toEqual(row(2, 0, 0, 0, 1, 0))
  })
})

describe('EDITOR_PATTERNS (InitElementDefs L1944–1949)', () => {
  it('Solid, Normal, Breakable, Empty, Line', () => {
    expect(EDITOR_PATTERNS).toEqual([E.SOLID, E.NORMAL, E.BREAKABLE, E.EMPTY, E.LINE])
  })
})

describe('colour names and ZZT-OOP colour rules (GAME.PAS ColorNames, OOP.PAS; 02 §17)', () => {
  it('COLOR_NAMES: ColorNames[1..7], OOP words map to i + $08', () => {
    expect(COLOR_NAMES.map((c) => c.name)).toEqual(['Blue', 'Green', 'Cyan', 'Red', 'Purple', 'Yellow', 'White'])
    expect(COLOR_NAMES.map((c) => c.word)).toEqual(['BLUE', 'GREEN', 'CYAN', 'RED', 'PURPLE', 'YELLOW', 'WHITE'])
    expect(COLOR_NAMES.map((c) => c.color)).toEqual([9, 10, 11, 12, 13, 14, 15])
    expect(COLOR_NAMES.map((c) => c.index)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('oopColorFromWord: only the seven words exist; there are no words for 0..8', () => {
    expect(oopColorFromWord('BLUE')).toBe(9)
    expect(oopColorFromWord('purple')).toBe(13)
    expect(oopColorFromWord('WHITE')).toBe(15)
    expect(oopColorFromWord('BLACK')).toBeUndefined()
    expect(oopColorFromWord('GREY')).toBeUndefined()
    expect(OOP_NO_COLOR).toBe(0)
  })

  it('key/door indices (ElementKeyTouch: Color mod 8; ElementDoorTouch: (Color div 16) mod 8)', () => {
    expect(keyColorIndex(0x09)).toBe(1)
    expect(keyColorIndex(0x01)).toBe(1) // dark blue key is the same Blue key
    expect(keyColorIndex(0x08)).toBe(0) // black-key quirk
    expect(keyColorIndex(0x0f)).toBe(7)
    expect(doorColorIndex(0x1f)).toBe(1)
    expect(doorColorIndex(0x7f)).toBe(7)
    expect(doorColorIndex(0x0f)).toBe(0) // black-door quirk
    expect(doorColorIndex(0x9f)).toBe(1) // blink bit ignored by mod 8
    expect(colorNameForIndex(1)).toBe('Blue')
    expect(colorNameForIndex(7)).toBe('White')
    expect(colorNameForIndex(0)).toBeUndefined()
  })

  it('oopTileMatchColor = GetColorForTileMatch', () => {
    expect(oopTileMatchColor(E.GEM, 0x0c)).toBe(12)
    expect(oopTileMatchColor(E.GEM, 0x4c)).toBe(12) // foreground only
    expect(oopTileMatchColor(E.DOOR, 0x1f)).toBe(9) // background + 8
    expect(oopTileMatchColor(E.DOOR, 0x9f)).toBe(17) // blink bit kept: never matches a colour word
    expect(oopTileMatchColor(E.LION, 0x0c)).toBe(4) // fixed def $0C and $07
    expect(oopTileMatchColor(E.PLAYER, 0x1f)).toBe(7) // fixed def $1F and $07
    expect(oopTileMatchColor(E.WATER, 0xf9)).toBe(9)
  })

  it('oopPlaceColor = the colour OopPlaceTile computes', () => {
    expect(oopPlaceColor(E.EMPTY, 0, 0x1f)).toBe(0x70) // fixed def colour wins (#put n empty writes $70)
    expect(oopPlaceColor(E.LION, 9, 0)).toBe(0x0c)
    expect(oopPlaceColor(E.GEM, 0, 0)).toBe(0x0f)
    expect(oopPlaceColor(E.GEM, 0, 0x2a)).toBe(0x2a)
    expect(oopPlaceColor(E.GEM, 12, 0x2a)).toBe(12)
    expect(oopPlaceColor(E.DOOR, 9, 0)).toBe(0x1f)
    expect(oopPlaceColor(E.DOOR, 0, 0x1f)).toBe(0x7f) // 02 §17.3: ((($1F - 8) * $10) + $0F) mod 256
    expect(oopPlaceColor(E.WATER, 0, 0)).toBe(0x0f) // water placed by OOP is never $F9
  })
})

describe('PALETTE_RGB (02 §18)', () => {
  it('is the default EGA/VGA 16-colour palette', () => {
    expect(PALETTE_RGB.map((c) => c.slice(1)).join(' ')).toBe(
      '000000 0000AA 00AA00 00AAAA AA0000 AA00AA AA5500 AAAAAA 555555 5555FF 55FF55 55FFFF FF5555 FF55FF FFFF55 FFFFFF',
    )
    expect(PALETTE_RGB[6]).toBe('#AA5500') // brown, not dark yellow
  })
})

// ---------------------------------------------------------------------------
// Adversarial verification (independent re-derivation from the Pascal source)
// ---------------------------------------------------------------------------

/**
 * Golden copy of every data field of ElementDefs[0..53] after InitElementDefs
 * (ELEMENTS.PAS), generated by an independent parser (not scripts/check-elements.mjs)
 * that replays the default loop and all 349 `ElementDefs[n].Field := value`
 * assignments. Runs in CI, where reference/ is absent.
 * Columns: id, Character, Color, flags (Destructible Pushable VisibleInDark
 * PlaceableOnTop Walkable HasDrawProc), Cycle, ScoreValue, EditorCategory,
 * EditorShortcut ('' = #0), Name, CategoryName, Param1Name, Param2Name,
 * ParamBulletTypeName, ParamBoardName, ParamDirName, ParamTextName.
 */
type GoldenRow = readonly [number, number, number, string, number, number, number, string, string, string, string, string, string, string, string, string]
const GOLDEN: readonly GoldenRow[] = [
  [0, 32, 0x70, '010010', -1, 0, 0, '', 'Empty', '', '', '', '', '', '', ''],
  [1, 32, 0xff, '000000', -1, 0, 0, '', '', '', '', '', '', '', '', ''],
  [2, 32, 0xff, '000000', -1, 0, 0, '', '', '', '', '', '', '', '', ''],
  [3, 32, 0x07, '000000', 1, 0, 0, '', 'Monitor', '', '', '', '', '', '', ''],
  [4, 2, 0x1f, '111000', 1, 0, 1, 'Z', 'Player', 'Items:', '', '', '', '', '', ''],
  [5, 132, 0x03, '010000', -1, 0, 1, 'A', 'Ammo', '', '', '', '', '', '', ''],
  [6, 157, 0x06, '001000', -1, 0, 1, 'T', 'Torch', '', '', '', '', '', '', ''],
  [7, 4, 0xff, '110000', -1, 0, 1, 'G', 'Gem', '', '', '', '', '', '', ''],
  [8, 12, 0xff, '010000', -1, 0, 1, 'K', 'Key', '', '', '', '', '', '', ''],
  [9, 10, 0xfe, '000000', -1, 0, 1, 'D', 'Door', '', '', '', '', '', '', ''],
  [10, 232, 0x0f, '010000', 1, 0, 1, 'S', 'Scroll', '', '', '', '', '', '', 'Edit text of scroll'],
  [11, 240, 0xfe, '001000', 0, 0, 1, 'P', 'Passage', '', '', '', '', 'Room thru passage?', '', ''],
  [12, 250, 0x0f, '000001', 2, 0, 1, 'U', 'Duplicator', '', '', 'Duplication rate?;SF', '', '', 'Source direction?', ''],
  [13, 11, 0xff, '010001', 6, 0, 1, 'B', 'Bomb', '', '', '', '', '', '', ''],
  [14, 127, 0x05, '000000', -1, 0, 1, 'E', 'Energizer', '', '', '', '', '', '', ''],
  [15, 83, 0x0f, '000001', 1, 0, 0, '', 'Star', '', '', '', '', '', '', ''],
  [16, 47, 0xff, '000001', 3, 0, 1, '1', 'Clockwise', 'Conveyors:', '', '', '', '', '', ''],
  [17, 92, 0xff, '000001', 2, 0, 1, '2', 'Counter', '', '', '', '', '', '', ''],
  [18, 248, 0x0f, '100000', 1, 0, 0, '', 'Bullet', '', '', '', '', '', '', ''],
  [19, 176, 0xf9, '000100', -1, 0, 3, 'W', 'Water', 'Terrains:', '', '', '', '', '', ''],
  [20, 176, 0x20, '000000', -1, 0, 3, 'F', 'Forest', '', '', '', '', '', '', ''],
  [21, 219, 0xff, '000000', -1, 0, 3, 'S', 'Solid', 'Walls:', '', '', '', '', '', ''],
  [22, 178, 0xff, '000000', -1, 0, 3, 'N', 'Normal', '', '', '', '', '', '', ''],
  [23, 177, 0xff, '000000', -1, 0, 3, 'B', 'Breakable', '', '', '', '', '', '', ''],
  [24, 254, 0xff, '010000', -1, 0, 3, 'O', 'Boulder', '', '', '', '', '', '', ''],
  [25, 18, 0xff, '000000', -1, 0, 3, '1', 'Slider (NS)', '', '', '', '', '', '', ''],
  [26, 29, 0xff, '000000', -1, 0, 3, '2', 'Slider (EW)', '', '', '', '', '', '', ''],
  [27, 178, 0xff, '000110', -1, 0, 3, 'A', 'Fake', '', '', '', '', '', '', ''],
  [28, 32, 0xff, '000000', -1, 0, 3, 'I', 'Invisible', '', '', '', '', '', '', ''],
  [29, 206, 0xff, '000001', 1, 0, 3, 'L', 'Blink wall', '', 'Starting time', 'Period', '', '', 'Wall direction', ''],
  [30, 197, 0xff, '000001', 2, 0, 3, 'T', 'Transporter', '', '', '', '', '', 'Direction?', ''],
  [31, 206, 0xff, '000001', -1, 0, 0, '', 'Line', '', '', '', '', '', '', ''],
  [32, 42, 0x0a, '000000', -1, 0, 3, 'R', 'Ricochet', '', '', '', '', '', '', ''],
  [33, 205, 0xff, '000000', -1, 0, 0, '', '', '', '', '', '', '', '', ''],
  [34, 153, 0x06, '110000', 3, 1, 2, 'B', 'Bear', 'Creatures:', 'Sensitivity?', '', '', '', '', ''],
  [35, 5, 0x0d, '110000', 1, 2, 2, 'R', 'Ruffian', '', 'Intelligence?', 'Resting time?', '', '', '', ''],
  [36, 2, 0xff, '000001', 3, 0, 2, 'O', 'Object', '', 'Character?', '', '', '', '', 'Edit Program'],
  [37, 42, 0xff, '000000', 3, 0, 2, 'V', 'Slime', '', '', 'Movement speed?;FS', '', '', '', ''],
  [38, 94, 0x07, '000000', 3, 0, 2, 'Y', 'Shark', '', 'Intelligence?', '', '', '', '', ''],
  [39, 24, 0xff, '000001', 2, 0, 2, 'G', 'Spinning gun', '', 'Intelligence?', 'Firing rate?', 'Firing type?', '', '', ''],
  [40, 16, 0xff, '000001', 4, 0, 2, 'P', 'Pusher', '', '', '', '', '', 'Push direction?', ''],
  [41, 234, 0x0c, '110000', 2, 1, 2, 'L', 'Lion', 'Beasts:', 'Intelligence?', '', '', '', '', ''],
  [42, 227, 0x0b, '110000', 2, 2, 2, 'T', 'Tiger', '', 'Intelligence?', 'Firing rate?', 'Firing type?', '', '', ''],
  [43, 186, 0xff, '000000', -1, 0, 0, '', '', '', '', '', '', '', '', ''],
  [44, 233, 0xff, '100000', 2, 1, 2, 'H', 'Head', 'Centipedes', 'Intelligence?', 'Deviance?', '', '', '', ''],
  [45, 79, 0xff, '100000', 2, 3, 2, 'S', 'Segment', '', '', '', '', '', '', ''],
  [46, 32, 0xff, '000000', -1, 0, 0, '', '', '', '', '', '', '', '', ''],
  [47, 32, 0xff, '000000', -1, 0, 0, '', '', '', '', '', '', '', '', ''],
  [48, 32, 0xff, '000000', -1, 0, 0, '', '', '', '', '', '', '', '', ''],
  [49, 32, 0xff, '000000', -1, 0, 0, '', '', '', '', '', '', '', '', ''],
  [50, 32, 0xff, '000000', -1, 0, 0, '', '', '', '', '', '', '', '', ''],
  [51, 32, 0xff, '000000', -1, 0, 0, '', '', '', '', '', '', '', '', ''],
  [52, 32, 0xff, '000000', -1, 0, 0, '', '', '', '', '', '', '', '', ''],
  [53, 32, 0xff, '000000', -1, 0, 0, '', '', '', '', '', '', '', '', ''],
]

describe('adversarial: full ElementDefs golden table (ELEMENTS.PAS InitElementDefs)', () => {
  it('has one golden row per id 0..53', () => {
    expect(GOLDEN.map((r) => r[0])).toEqual(Array.from({ length: 54 }, (_, i) => i))
  })

  it.each(GOLDEN.map((r) => [r[0], r] as const))('ElementDefs[%i] matches field by field', (id, r) => {
    const d = ELEMENTS[id]!
    const flags = [d.destructible, d.pushable, d.visibleInDark, d.placeableOnTop, d.walkable, d.hasDrawProc].map((b) => (b ? '1' : '0')).join('')
    expect([d.id, d.char, d.color, flags, d.cycle, d.scoreValue, d.editorCategory, d.editorShortcut, d.name, d.categoryName, d.param1Name, d.param2Name, d.paramBulletTypeName, d.paramBoardName, d.paramDirName, d.paramTextName]).toEqual([...r])
    // InitElementsEditor only changes Invisible's Character (#176) and re-sets its Color to the default.
    const ed = ELEMENTS_EDITOR[id]!
    expect({ ...ed, char: 0 }).toEqual({ ...d, char: 0 })
    expect(ed.char).toBe(id === E.INVISIBLE ? 176 : d.char)
  })

  it('def colours >= $F0: only Door/Passage ($FE), Water ($F9) and the $FF default', () => {
    const special = ELEMENTS.filter((d) => d.color >= COLOR_SPECIAL_MIN && d.color !== COLOR_CHOICE_ON_BLACK).map((d) => [d.id, d.color])
    expect(special).toEqual([
      [9, 0xfe],
      [11, 0xfe],
      [19, 0xf9],
    ])
  })
})

describe('adversarial: placement colour consistency across engine rules', () => {
  it('a key and a door placed with the same cursor colour use the same key index (ElementKeyTouch / ElementDoorTouch)', () => {
    for (const c of EDITOR_COLORS) {
      expect(keyColorIndex(editorPlacementColor(E.KEY, c))).toBe(c - 8)
      expect(doorColorIndex(editorPlacementColor(E.DOOR, c))).toBe(c - 8)
      expect(colorNameForIndex(c - 8)).toBe(COLOR_NAMES[c - 9]!.name)
    }
  })

  it('ZZT-OOP colour words find what the editor placed (OOP.PAS GetColorForTileMatch)', () => {
    for (const c of EDITOR_COLORS) {
      expect(oopTileMatchColor(E.KEY, editorPlacementColor(E.KEY, c))).toBe(c)
      expect(oopTileMatchColor(E.DOOR, editorPlacementColor(E.DOOR, c))).toBe(c)
      expect(oopTileMatchColor(E.PASSAGE, editorPlacementColor(E.PASSAGE, c))).toBe(c)
      expect(oopTileMatchColor(E.OBJECT, editorPlacementColor(E.OBJECT, c))).toBe(c)
    }
  })

  it('OopPlaceTile with a colour word gives the same byte as the editor for every choice element', () => {
    const choice = ELEMENTS.filter((e) => e.defined && (e.color === COLOR_CHOICE_ON_BLACK || e.color === COLOR_WHITE_ON_CHOICE))
    for (const d of choice) {
      for (const c of EDITOR_COLORS) expect(oopPlaceColor(d.id, c, 0x00)).toBe(editorPlacementColor(d.id, c))
    }
  })

  it('fixed-colour elements ignore the cursor colour (EditorLoop: else elemMenuColor := ElementDefs[iElem].Color)', () => {
    for (const d of ELEMENTS.filter((e) => e.color < COLOR_SPECIAL_MIN || e.color === 0xf9)) {
      for (const c of [0x00, 0x09, 0x0f, 0x80, 0xff]) expect(editorPlacementColor(d.id, c)).toBe(d.color)
    }
  })

  it('results are always bytes, also for out-of-ZZT cursor colours (byte parameter truncation)', () => {
    for (let id = 0; id <= 255; id++) {
      for (const c of [-300, -1, 0, 7, 8, 0x7f, 0x80, 0xff, 0x100, 0x1234]) {
        const v = editorPlacementColor(id, c)
        expect(Number.isInteger(v) && v >= 0 && v <= 255).toBe(true)
      }
    }
    // $FE: (c * $10) - $71 computed as integer, stored into a byte.
    expect(editorPlacementColor(E.DOOR, 0x00)).toBe(0x8f) // -$71 -> $8F
    expect(editorPlacementColor(E.DOOR, 0x08)).toBe(0x0f) // $80 - $71 -> black background
    expect(editorPlacementColor(E.DOOR, 0x8e)).toBe(0x6f) // $8E0 - $71 = $86F -> $6F
    // $FD: ((c - 8) * $11) + 8 with c < 8 goes negative before the byte store.
    expect(editorPlacementColorFor(COLOR_CHOICE_ON_CHOICE, 0x00)).toBe(0x80) // -$80 -> $80
    expect(editorPlacementColorFor(COLOR_CHOICE_ON_CHOICE, 0x08)).toBe(0x08)
    // $FF passes bytes > 127 through unchanged (blink bit kept).
    expect(editorPlacementColor(E.OBJECT, 0x8e)).toBe(0x8e)
  })

  it('rejects non-integer colours instead of producing a fractional "byte"', () => {
    expect(() => editorPlacementColor(E.GEM, 9.5)).toThrow(RangeError)
    expect(() => editorPlacementColor(E.GEM, Number.NaN)).toThrow(RangeError)
    expect(() => editorPlacementColorFor(0.5, 9)).toThrow(RangeError)
  })

  it('oopPlaceColor byte wrap for door colours below 8 (OopPlaceTile: color is a byte)', () => {
    expect(oopPlaceColor(E.DOOR, 0, 0x01)).toBe(0x9f) // (1 - 8) * $10 + $0F = -97 -> $9F
    expect(oopPlaceColor(E.PASSAGE, 0, 0x08)).toBe(0x0f)
    expect(oopPlaceColor(E.DOOR, 0, 0x00)).toBe(0x7f) // 0 -> $0F -> white door
    expect(oopPlaceColor(E.OBJECT, 0x1ff, 0)).toBe(0xff) // tile.Color is a byte
  })

  it('oopTileMatchColor for undefined ids follows the default $FF def colour (foreground)', () => {
    expect(oopTileMatchColor(46, 0x4c)).toBe(0x0c)
    expect(oopTileMatchColor(200, 0x4c)).toBe(0x0c)
  })
})

describe('adversarial: lookups and ranges', () => {
  it('getElement covers every byte and is consistent with isDefinedElement / elementUsesStat', () => {
    for (let id = 0; id <= 255; id++) {
      const d = getElement(id)
      expect(d.id).toBe(id)
      expect(d.defined).toBe(isDefinedElement(id))
      expect(elementUsesStat(id)).toBe(d.cycle >= 0)
      expect(getElement(id, 'editor').id).toBe(id)
    }
    expect(getElement(-0)).toBe(ELEMENTS[0])
    expect(() => getElement(Number.NaN)).toThrow(RangeError)
    expect(() => getElement(Number.POSITIVE_INFINITY)).toThrow(RangeError)
  })

  it('46 in the editor table is still the all-defaults def', () => {
    expect(getElement(46, 'editor')).toMatchObject({ defined: false, char: 32, color: 0xff, cycle: -1, name: '', editorCategory: 0 })
  })

  it('isTextElement / textElementAttr boundaries (BoardDrawTile: Element < E_TEXT_MIN draws Character)', () => {
    expect([45, 46, 47, 53, 54, 255, 47.5, -47].map(isTextElement)).toEqual([false, false, true, true, false, false, false, false])
    expect(() => textElementAttr(54)).toThrow(RangeError)
    expect(textElementAttr(E.TEXT_WHITE, true)).toBe(0x0f)
    expect(textElementAttr(E.TEXT_YELLOW)).toBe(0x6f)
  })

  it('editorTextElement covers exactly the editor colours (F4: (cursorColor - 9) + E_TEXT_MIN)', () => {
    expect(editorTextElement(0x09)).toBe(E_TEXT_MIN)
    expect(editorTextElement(0x0f)).toBe(E_TEXT_MAX)
    expect(() => editorTextElement(0x19)).toThrow(RangeError)
    expect(() => editorTextElement(9.5)).toThrow(RangeError)
  })

  it('keyColorIndex / doorColorIndex mask to a byte first', () => {
    expect(keyColorIndex(0x109)).toBe(1)
    expect(keyColorIndex(-1)).toBe(7) // byte $FF
    expect(doorColorIndex(0xf0)).toBe(7) // blink + light grey background
    expect(doorColorIndex(0x80)).toBe(0) // blink + black background: black-door quirk
  })

  it('every menu element with a stat gets seeded params; none without (EditorLoop F1-F3)', () => {
    for (const d of ELEMENTS.filter((e) => e.editorCategory !== CATEGORY_NONE)) {
      const p = editorPlacementStatParams(d.id)
      if (d.cycle < 0 || d.id === E.PLAYER) expect(p).toBeUndefined()
      else {
        expect(p?.cycle).toBe(d.cycle)
        // Bullet type is bit 7 of P2: the default seed (P2 = 4) means "Bullets".
        if (d.paramBulletTypeName !== '') expect((p?.p2 ?? 0) & 0x80).toBe(0)
      }
    }
  })
})
