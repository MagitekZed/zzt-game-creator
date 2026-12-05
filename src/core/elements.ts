/**
 * The ZZT 3.2 element table (IDs 0..53), the built-in editor's placement
 * defaults, and the engine's colour rules.
 *
 * Source of truth: the Reconstruction of ZZT (commit ef32f44), transcribed
 * directly from
 *   - ELEMENTS.PAS  InitElementDefs, InitElementsEditor, InitEditorStatSettings
 *   - GAMEVARS.PAS  E_* / COLOR_* / CATEGORY_* constants
 *   - GAME.PAS      ColorNames, BoardDrawTile (text attributes)
 *   - EDITOR.PAS    EditorLoop (F1/F2/F3 placement colour and stat seeding, F4 text)
 *   - OOP.PAS       OopParseTile, GetColorForTileMatch, OopPlaceTile
 * Research: docs/research/02-elements.md §1–§8, §13, §16–§18.
 * `scripts/check-elements.mjs` re-parses the Pascal source and compares it with
 * this module (run it locally: `node scripts/check-elements.mjs`).
 *
 * This module has NO runtime imports on purpose: the check script imports it
 * directly with Node's TypeScript type stripping.
 */

// ---------------------------------------------------------------------------
// Element IDs (GAMEVARS.PAS E_* constants)
// ---------------------------------------------------------------------------

/** Element IDs, named after the GAMEVARS.PAS constants without the `E_` prefix. There is no constant for 46. */
export const E = {
  EMPTY: 0,
  BOARD_EDGE: 1,
  MESSAGE_TIMER: 2,
  MONITOR: 3,
  PLAYER: 4,
  AMMO: 5,
  TORCH: 6,
  GEM: 7,
  KEY: 8,
  DOOR: 9,
  SCROLL: 10,
  PASSAGE: 11,
  DUPLICATOR: 12,
  BOMB: 13,
  ENERGIZER: 14,
  STAR: 15,
  CONVEYOR_CW: 16,
  CONVEYOR_CCW: 17,
  BULLET: 18,
  WATER: 19,
  FOREST: 20,
  SOLID: 21,
  NORMAL: 22,
  BREAKABLE: 23,
  BOULDER: 24,
  SLIDER_NS: 25,
  SLIDER_EW: 26,
  FAKE: 27,
  INVISIBLE: 28,
  BLINK_WALL: 29,
  TRANSPORTER: 30,
  LINE: 31,
  RICOCHET: 32,
  BLINK_RAY_EW: 33,
  BEAR: 34,
  RUFFIAN: 35,
  OBJECT: 36,
  SLIME: 37,
  SHARK: 38,
  SPINNING_GUN: 39,
  PUSHER: 40,
  LION: 41,
  TIGER: 42,
  BLINK_RAY_NS: 43,
  CENTIPEDE_HEAD: 44,
  CENTIPEDE_SEGMENT: 45,
  TEXT_BLUE: 47,
  TEXT_GREEN: 48,
  TEXT_CYAN: 49,
  TEXT_RED: 50,
  TEXT_PURPLE: 51,
  TEXT_YELLOW: 52,
  TEXT_WHITE: 53,
} as const

export type ElementKey = keyof typeof E
export type ElementId = (typeof E)[ElementKey]

/** GAMEVARS.PAS `E_TEXT_MIN = E_TEXT_BLUE`. Text elements are 47..53. */
export const E_TEXT_MIN = E.TEXT_BLUE
/** The last text element (= MAX_ELEMENT). Not a Pascal constant; 47..53 per GAMEVARS.PAS. */
export const E_TEXT_MAX = E.TEXT_WHITE
/** The element 46 gap: no `E_` constant and no `ElementDefs[46]` assignment (02 §1, 04 E-ID-2). */
export const E_UNDEFINED_46 = 46

// ---------------------------------------------------------------------------
// Colour and category constants (GAMEVARS.PAS)
// ---------------------------------------------------------------------------

/** A def colour >= $F0 is "not a fixed colour" in ZZT-OOP (GetColorForTileMatch, OopPlaceTile, #CHANGE). */
export const COLOR_SPECIAL_MIN = 0xf0
/** Foreground = chosen colour, background black. */
export const COLOR_CHOICE_ON_BLACK = 0xff
/** Foreground white, background = chosen colour's dark counterpart (Door, Passage). */
export const COLOR_WHITE_ON_CHOICE = 0xfe
/** Background = chosen − 8, foreground = chosen. No element uses it in ZZT 3.2 (02 §2). */
export const COLOR_CHOICE_ON_CHOICE = 0xfd

/** Not in any F1/F2/F3 menu (InitElementDefs default `EditorCategory := 0`). */
export const CATEGORY_NONE = 0
/** F1 menu. */
export const CATEGORY_ITEM = 1
/** F2 menu. */
export const CATEGORY_CREATURE = 2
/** F3 menu. */
export const CATEGORY_TERRAIN = 3

/** ElementDefs[].EditorCategory: 0 none, 1 item (F1), 2 creature (F2), 3 terrain (F3). */
export type EditorCategory = typeof CATEGORY_NONE | typeof CATEGORY_ITEM | typeof CATEGORY_CREATURE | typeof CATEGORY_TERRAIN

// ---------------------------------------------------------------------------
// The element definition record
// ---------------------------------------------------------------------------

/**
 * One `TElementDef` (GAMEVARS.PAS), minus the procedure pointers.
 * Every field is exactly what `InitElementDefs` leaves in `ElementDefs[id]`
 * after its default loop and per-element overrides.
 */
export interface ElementDef {
  readonly id: number
  /** GAMEVARS.PAS constant name, e.g. 'E_PLAYER'. '' for 46 and for 54..255 (no constant). */
  readonly constName: string
  /**
   * The engine's `Name`, exactly ('' for 1, 2, 33, 43, 46, 47..53). ZZT-OOP
   * kind words are derived from this (OopParseTile + OopStringToWord), so it
   * must never be "prettified".
   */
  readonly name: string
  /**
   * Extension (not an engine field): a human label for the UI. Equals `name`
   * when the engine has one; otherwise a descriptive label ('Board edge',
   * 'Blue text', …, 'Undefined (46)').
   */
  readonly displayName: string
  /** `Character` as a CP437 code (game-mode table; see ELEMENTS_EDITOR for Invisible). */
  readonly char: number
  /** Default colour: a fixed attribute byte, or COLOR_CHOICE_ON_BLACK / COLOR_WHITE_ON_CHOICE / COLOR_CHOICE_ON_CHOICE. */
  readonly color: number
  readonly destructible: boolean
  readonly pushable: boolean
  readonly visibleInDark: boolean
  readonly placeableOnTop: boolean
  readonly walkable: boolean
  /** `HasDrawProc`: BoardDrawTile asks the element's DrawProc for the glyph instead of using `char`. */
  readonly hasDrawProc: boolean
  /** Default Cycle. −1 = no stat; >= 0 = the editor and ZZT-OOP create a stat (02 §8). */
  readonly cycle: number
  readonly scoreValue: number
  readonly editorCategory: EditorCategory
  /** `EditorShortcut` as a one-character string; '' stands for #0 (none). */
  readonly editorShortcut: string
  /** Menu header printed before this element ('' = none). Exact text, e.g. 'Centipedes' has no colon. */
  readonly categoryName: string
  /** Prompt strings; '' = the built-in editor does not edit/seed that field. Exact text incl. '?' and ';SF'/';FS'. */
  readonly param1Name: string
  readonly param2Name: string
  readonly paramBulletTypeName: string
  readonly paramBoardName: string
  readonly paramDirName: string
  readonly paramTextName: string
  /** false for 46 (no definition of its own) and for 54..255 (outside ElementDefs). */
  readonly defined: boolean
}

type MutableDef = { -readonly [K in keyof ElementDef]: ElementDef[K] }
type DefOverride = Partial<Omit<MutableDef, 'id' | 'constName' | 'displayName' | 'defined'>>

/** The opening loop of InitElementDefs (ELEMENTS.PAS L1522–1547): defaults for every element 0..MAX_ELEMENT. */
const DEFAULT_DEF: Omit<MutableDef, 'id' | 'constName' | 'displayName' | 'defined'> = {
  char: 32, // Character := ' '
  color: COLOR_CHOICE_ON_BLACK, // Color := COLOR_CHOICE_ON_BLACK
  destructible: false,
  pushable: false,
  visibleInDark: false,
  placeableOnTop: false,
  walkable: false,
  hasDrawProc: false,
  cycle: -1,
  editorCategory: CATEGORY_NONE,
  editorShortcut: '', // #0
  name: '',
  categoryName: '',
  param1Name: '',
  param2Name: '',
  paramBulletTypeName: '',
  paramBoardName: '',
  paramDirName: '',
  paramTextName: '',
  scoreValue: 0,
}

/**
 * The per-element assignments of InitElementDefs, in source order, with the
 * ELEMENTS.PAS line of each block (commit ef32f44). Assignments that restate a
 * default (e.g. `Walkable := false`) are kept for fidelity. TickProc/TouchProc
 * assignments are omitted (no data effect); DrawProc assignments appear as
 * `hasDrawProc: true`, which the source always sets together with them.
 */
const INIT_ELEMENT_DEFS: ReadonlyArray<readonly [id: number, override: DefOverride]> = [
  // L1549
  [0, { char: 32 /* ' ' */, color: 0x70, pushable: true, walkable: true, name: 'Empty' }],
  // L1555 (TickProc ElementMonitorTick)
  [3, { char: 32 /* ' ' */, color: 0x07, cycle: 1, name: 'Monitor' }],
  // L1561 (TouchProc ElementWaterTouch)
  [19, { char: 176, color: 0xf9, placeableOnTop: true, editorCategory: CATEGORY_TERRAIN, editorShortcut: 'W', name: 'Water', categoryName: 'Terrains:' }],
  // L1570 (TouchProc ElementForestTouch)
  [20, { char: 176, color: 0x20, walkable: false, editorCategory: CATEGORY_TERRAIN, editorShortcut: 'F', name: 'Forest' }],
  // L1578 (TickProc ElementPlayerTick)
  [4, { char: 2, color: 0x1f, destructible: true, pushable: true, visibleInDark: true, cycle: 1, editorCategory: CATEGORY_ITEM, editorShortcut: 'Z', name: 'Player', categoryName: 'Items:' }],
  // L1590
  [41, { char: 234, color: 0x0c, destructible: true, pushable: true, cycle: 2, editorCategory: CATEGORY_CREATURE, editorShortcut: 'L', name: 'Lion', categoryName: 'Beasts:', param1Name: 'Intelligence?', scoreValue: 1 }],
  // L1604
  [42, { char: 227, color: 0x0b, destructible: true, pushable: true, cycle: 2, editorCategory: CATEGORY_CREATURE, editorShortcut: 'T', name: 'Tiger', param1Name: 'Intelligence?', param2Name: 'Firing rate?', paramBulletTypeName: 'Firing type?', scoreValue: 2 }],
  // L1619
  [44, { char: 233, destructible: true, cycle: 2, editorCategory: CATEGORY_CREATURE, editorShortcut: 'H', name: 'Head', categoryName: 'Centipedes', param1Name: 'Intelligence?', param2Name: 'Deviance?', scoreValue: 1 }],
  // L1632
  [45, { char: 79 /* 'O' */, destructible: true, cycle: 2, editorCategory: CATEGORY_CREATURE, editorShortcut: 'S', name: 'Segment', scoreValue: 3 }],
  // L1642
  [18, { char: 248, color: 0x0f, destructible: true, cycle: 1, name: 'Bullet' }],
  // L1650 (DrawProc ElementStarDraw)
  [15, { char: 83 /* 'S' */, color: 0x0f, destructible: false, cycle: 1, hasDrawProc: true, name: 'Star' }],
  // L1660
  [8, { char: 12, pushable: true, editorCategory: CATEGORY_ITEM, editorShortcut: 'K', name: 'Key' }],
  // L1667
  [5, { char: 132, color: 0x03, pushable: true, editorCategory: CATEGORY_ITEM, editorShortcut: 'A', name: 'Ammo' }],
  // L1675
  [7, { char: 4, pushable: true, destructible: true, editorCategory: CATEGORY_ITEM, editorShortcut: 'G', name: 'Gem' }],
  // L1683
  [11, { char: 240, color: COLOR_WHITE_ON_CHOICE, cycle: 0, visibleInDark: true, editorCategory: CATEGORY_ITEM, editorShortcut: 'P', name: 'Passage', paramBoardName: 'Room thru passage?' }],
  // L1693
  [9, { char: 10, color: COLOR_WHITE_ON_CHOICE, editorCategory: CATEGORY_ITEM, editorShortcut: 'D', name: 'Door' }],
  // L1700
  [10, { char: 232, color: 0x0f, pushable: true, cycle: 1, editorCategory: CATEGORY_ITEM, editorShortcut: 'S', name: 'Scroll', paramTextName: 'Edit text of scroll' }],
  // L1711 (DrawProc ElementDuplicatorDraw)
  [12, { char: 250, color: 0x0f, cycle: 2, hasDrawProc: true, editorCategory: CATEGORY_ITEM, editorShortcut: 'U', name: 'Duplicator', paramDirName: 'Source direction?', param2Name: 'Duplication rate?;SF' }],
  // L1723
  [6, { char: 157, color: 0x06, visibleInDark: true, editorCategory: CATEGORY_ITEM, editorShortcut: 'T', name: 'Torch' }],
  // L1731 (DrawProc ElementSpinningGunDraw)
  [39, { char: 24, cycle: 2, hasDrawProc: true, editorCategory: CATEGORY_CREATURE, editorShortcut: 'G', name: 'Spinning gun', param1Name: 'Intelligence?', param2Name: 'Firing rate?', paramBulletTypeName: 'Firing type?' }],
  // L1743
  [35, { char: 5, color: 0x0d, destructible: true, pushable: true, cycle: 1, editorCategory: CATEGORY_CREATURE, editorShortcut: 'R', name: 'Ruffian', param1Name: 'Intelligence?', param2Name: 'Resting time?', scoreValue: 2 }],
  // L1757
  [34, { char: 153, color: 0x06, destructible: true, pushable: true, cycle: 3, editorCategory: CATEGORY_CREATURE, editorShortcut: 'B', name: 'Bear', categoryName: 'Creatures:', param1Name: 'Sensitivity?', scoreValue: 1 }],
  // L1771
  [37, { char: 42 /* '*' */, color: COLOR_CHOICE_ON_BLACK, destructible: false, cycle: 3, editorCategory: CATEGORY_CREATURE, editorShortcut: 'V', name: 'Slime', param2Name: 'Movement speed?;FS' }],
  // L1782
  [38, { char: 94 /* '^' */, color: 0x07, destructible: false, cycle: 3, editorCategory: CATEGORY_CREATURE, editorShortcut: 'Y', name: 'Shark', param1Name: 'Intelligence?' }],
  // L1792 (DrawProc ElementConveyorCWDraw)
  [16, { char: 47 /* '/' */, cycle: 3, hasDrawProc: true, editorCategory: CATEGORY_ITEM, editorShortcut: '1', name: 'Clockwise', categoryName: 'Conveyors:' }],
  // L1802 (DrawProc ElementConveyorCCWDraw)
  [17, { char: 92 /* '\' */, cycle: 2, hasDrawProc: true, editorCategory: CATEGORY_ITEM, editorShortcut: '2', name: 'Counter' }],
  // L1811
  [21, { char: 219, editorCategory: CATEGORY_TERRAIN, categoryName: 'Walls:', editorShortcut: 'S', name: 'Solid' }],
  // L1817
  [22, { char: 178, editorCategory: CATEGORY_TERRAIN, editorShortcut: 'N', name: 'Normal' }],
  // L1822 (DrawProc ElementLineDraw)
  [31, { char: 206, hasDrawProc: true, name: 'Line' }],
  // L1827
  [43, { char: 186 }],
  // L1829
  [33, { char: 205 }],
  // L1831
  [32, { char: 42 /* '*' */, color: 0x0a, editorCategory: CATEGORY_TERRAIN, editorShortcut: 'R', name: 'Ricochet' }],
  // L1837
  [23, { char: 177, destructible: false, editorCategory: CATEGORY_TERRAIN, editorShortcut: 'B', name: 'Breakable' }],
  // L1843
  [24, { char: 254, pushable: true, editorCategory: CATEGORY_TERRAIN, editorShortcut: 'O', name: 'Boulder' }],
  // L1850
  [25, { char: 18, editorCategory: CATEGORY_TERRAIN, editorShortcut: '1', name: 'Slider (NS)' }],
  // L1856
  [26, { char: 29, editorCategory: CATEGORY_TERRAIN, editorShortcut: '2', name: 'Slider (EW)' }],
  // L1862 (DrawProc ElementTransporterDraw)
  [30, { char: 197, hasDrawProc: true, cycle: 2, editorCategory: CATEGORY_TERRAIN, editorShortcut: 'T', name: 'Transporter', paramDirName: 'Direction?' }],
  // L1873 (DrawProc ElementPusherDraw)
  [40, { char: 16, color: COLOR_CHOICE_ON_BLACK, hasDrawProc: true, cycle: 4, editorCategory: CATEGORY_CREATURE, editorShortcut: 'P', name: 'Pusher', paramDirName: 'Push direction?' }],
  // L1884 (DrawProc ElementBombDraw)
  [13, { char: 11, hasDrawProc: true, pushable: true, cycle: 6, editorCategory: CATEGORY_ITEM, editorShortcut: 'B', name: 'Bomb' }],
  // L1895
  [14, { char: 127, color: 0x05, editorCategory: CATEGORY_ITEM, editorShortcut: 'E', name: 'Energizer' }],
  // L1902 (DrawProc ElementBlinkWallDraw)
  [29, { char: 206, cycle: 1, hasDrawProc: true, editorCategory: CATEGORY_TERRAIN, editorShortcut: 'L', name: 'Blink wall', param1Name: 'Starting time', param2Name: 'Period', paramDirName: 'Wall direction' }],
  // L1914
  [27, { char: 178, editorCategory: CATEGORY_TERRAIN, placeableOnTop: true, walkable: true, editorShortcut: 'A', name: 'Fake' }],
  // L1922
  [28, { char: 32 /* ' ' */, editorCategory: CATEGORY_TERRAIN, editorShortcut: 'I', name: 'Invisible' }],
  // L1928 (DrawProc ElementObjectDraw)
  [36, { char: 2, editorCategory: CATEGORY_CREATURE, cycle: 3, hasDrawProc: true, editorShortcut: 'O', name: 'Object', param1Name: 'Character?', paramTextName: 'Edit Program' }],
  // L1940: ElementDefs[2].TickProc := ElementMessageTimerTick (no data fields)
  // L1942: ElementDefs[1].TouchProc := ElementBoardEdgeTouch (no data fields)
]

/** ELEMENTS.PAS InitElementsEditor (L1952–1958): the editor-only overrides applied after InitElementDefs. */
const INIT_ELEMENTS_EDITOR: ReadonlyArray<readonly [id: number, override: DefOverride]> = [
  [28, { char: 176, color: COLOR_CHOICE_ON_BLACK }],
]

/** GAMEVARS.PAS constant names (index = ID). '' where there is no constant (46). */
const CONST_NAMES: readonly string[] = (() => {
  const names: string[] = new Array<string>(54).fill('')
  for (const [key, id] of Object.entries(E)) names[id] = `E_${key}`
  return names
})()

/** UI labels for the elements whose engine Name is empty (02 §20: descriptive only). */
const UNNAMED_LABELS: Readonly<Record<number, string>> = {
  1: 'Board edge',
  2: 'Message timer',
  33: 'Blink ray (EW)',
  43: 'Blink ray (NS)',
  47: 'Blue text',
  48: 'Green text',
  49: 'Cyan text',
  50: 'Red text',
  51: 'Purple text',
  52: 'Yellow text',
  53: 'White text',
}

function undefinedLabel(id: number): string {
  return `Undefined (${id})`
}

function buildTable(extra: ReadonlyArray<readonly [number, DefOverride]>): readonly ElementDef[] {
  const defs: MutableDef[] = []
  for (let id = 0; id <= 53; id++) {
    defs.push({ ...DEFAULT_DEF, id, constName: CONST_NAMES[id] ?? '', displayName: '', defined: id !== E_UNDEFINED_46 })
  }
  for (const [id, override] of [...INIT_ELEMENT_DEFS, ...extra]) {
    const def = defs[id]
    if (def === undefined) throw new Error(`element table: bad id ${id}`)
    Object.assign(def, override)
  }
  for (const def of defs) {
    def.displayName = def.name !== '' ? def.name : (UNNAMED_LABELS[def.id] ?? undefinedLabel(def.id))
  }
  return Object.freeze(defs.map((d) => Object.freeze(d)))
}

/** `ElementDefs` after `InitElementsGame` (= `InitElementDefs`): index = ID 0..53. Entry 46 has `defined: false`. */
export const ELEMENTS: readonly ElementDef[] = buildTable([])

/**
 * `ElementDefs` after `InitElementsEditor`: identical except Invisible (28) is
 * drawn as ░ (176) (02 §7). Use it for the editor view; use ELEMENTS for the
 * game view.
 */
export const ELEMENTS_EDITOR: readonly ElementDef[] = buildTable(INIT_ELEMENTS_EDITOR)

/** Element IDs that are valid in ZZT 3.2 data (0..53). */
export const MAX_ELEMENT_ID = 53

const OUT_OF_TABLE_CACHE = new Map<number, ElementDef>()

function outOfTableDef(id: number): ElementDef {
  let def = OUT_OF_TABLE_CACHE.get(id)
  if (def === undefined) {
    def = Object.freeze({ ...DEFAULT_DEF, id, constName: '', displayName: undefinedLabel(id), defined: false })
    OUT_OF_TABLE_CACHE.set(id, def)
  }
  return def
}

/**
 * The definition for any element byte 0..255. IDs 0..53 come from the table
 * (46 is the all-defaults entry with `defined: false`). IDs 54..255 index past
 * `ElementDefs` in the engine (undefined behaviour, 04 E-ID-1); they get an
 * all-defaults def with `defined: false` so callers can render a placeholder.
 *
 * @param mode 'game' (default) = InitElementsGame; 'editor' = InitElementsEditor (Invisible as ░).
 * @throws RangeError when `id` is not an integer 0..255.
 */
export function getElement(id: number, mode: 'game' | 'editor' = 'game'): ElementDef {
  if (!Number.isInteger(id) || id < 0 || id > 255) throw new RangeError(`element id must be a byte 0..255, got ${id}`)
  const table = mode === 'editor' ? ELEMENTS_EDITOR : ELEMENTS
  return table[id] ?? outOfTableDef(id)
}

/** True for 0..53 except 46. */
export function isDefinedElement(id: number): boolean {
  return Number.isInteger(id) && id >= 0 && id <= MAX_ELEMENT_ID && id !== E_UNDEFINED_46
}

/**
 * Whether placing this element creates a stat: `ElementDefs[id].Cycle >= 0`.
 * Same rule in the editor (EDITOR.PAS EditorLoop: `if ElementDefs[iElem].Cycle = -1
 * then <plain tile> else AddStat`) and ZZT-OOP (OOP.PAS OopPlaceTile:
 * `if ElementDefs[tile.Element].Cycle >= 0 then AddStat`). 02 §8.
 * Note: Player (4) and Monitor (3) are true too; the editor never adds a second
 * player stat (it moves stat 0 instead).
 */
export function elementUsesStat(id: number): boolean {
  return getElement(id).cycle >= 0
}

/** Text elements 47..53 (E_TEXT_MIN..E_TEXT_WHITE): the colour byte stores the CP437 character (02 §16). */
export function isTextElement(id: number): boolean {
  return Number.isInteger(id) && id >= E_TEXT_MIN && id <= E_TEXT_MAX
}

/**
 * The fixed attribute a text element is drawn with (GAME.PAS BoardDrawTile, 02 §16):
 * E_TEXT_WHITE → $0F; 47..52 → `((e − E_TEXT_MIN) + 1) * 16 + $0F` ($1F..$6F,
 * white on blue..brown). With `monochrome`, 47..52 use `((e − E_TEXT_MIN) + 1) * 16`
 * (before the BW80 attribute mapping); 53 stays $0F.
 * @throws RangeError for non-text elements.
 */
export function textElementAttr(id: number, monochrome = false): number {
  if (!isTextElement(id)) throw new RangeError(`element ${id} is not a text element (47..53)`)
  if (id === E.TEXT_WHITE) return 0x0f
  const bg = (id - E_TEXT_MIN + 1) * 16
  return monochrome ? bg : bg + 0x0f
}

/**
 * The text element ZZT's F4 text mode writes for an editor colour
 * (EDITOR.PAS EditorLoop: `Element := (cursorColor - 9) + E_TEXT_MIN`):
 * $09 Blue → 47 … $0F White → 53. Only defined for the editor colours $09..$0F.
 * @throws RangeError for other colours.
 */
export function editorTextElement(cursorColor: number): number {
  if (!Number.isInteger(cursorColor) || cursorColor < 0x09 || cursorColor > 0x0f) {
    throw new RangeError(`text colour must be one of the editor colours $09..$0F, got ${cursorColor}`)
  }
  return cursorColor - 9 + E_TEXT_MIN
}

// ---------------------------------------------------------------------------
// Built-in editor: placement colour and stat seeding (EDITOR.PAS EditorLoop)
// ---------------------------------------------------------------------------

/** The editor's initial cursor colour (EditorLoop: `cursorColor := $0E`, yellow). */
export const EDITOR_DEFAULT_COLOR = 0x0e

/** The colours ZZT's editor can select with **C** (`$09..$0F`; 02 §2.1). */
export const EDITOR_COLORS: readonly number[] = Object.freeze([0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f])

/**
 * The editor's pattern slots 1..5 (InitElementDefs: `EditorPatterns[1..5] :=
 * E_SOLID, E_NORMAL, E_BREAKABLE, E_EMPTY, E_LINE`). Pattern placement
 * (EditorPlaceTile) writes `Color := cursorColor` directly, NOT
 * editorPlacementColor.
 */
export const EDITOR_PATTERNS: readonly number[] = Object.freeze([E.SOLID, E.NORMAL, E.BREAKABLE, E.EMPTY, E.LINE])

/**
 * The colour byte ZZT's built-in editor writes when an element is placed from
 * the F1/F2/F3 menu (EDITOR.PAS EditorLoop, KEY_F1..F3 branch; 02 §2.1, §13.1):
 *
 * ```pascal
 * if ElementDefs[iElem].Color = COLOR_CHOICE_ON_BLACK then elemMenuColor := cursorColor
 * else if ElementDefs[iElem].Color = COLOR_WHITE_ON_CHOICE then elemMenuColor := (cursorColor * $10) - $71
 * else if ElementDefs[iElem].Color = COLOR_CHOICE_ON_CHOICE then elemMenuColor := ((cursorColor - 8) * $11) + 8
 * else elemMenuColor := ElementDefs[iElem].Color;
 * ```
 *
 * Any other def colour is written literally, including Water's $F9 (>= $F0 but
 * not $FD..$FF). The result goes into a byte (`EditorSetAndCopyTile(..., color: byte)`
 * / `Tiles[].Color := color` in AddStat), so it is reduced mod 256 here. In
 * ZZT `chosen` (cursorColor) is always $09..$0F, giving $FE → $1F..$7F (white
 * on the chosen colour's dark counterpart) and $FD → $19..$7F. Stats placed on
 * PlaceableOnTop tiles (Water, Fake) get a further background merge in
 * AddStat; that is the ops module's job, not this function's.
 *
 * Beyond ZZT (for the modern editor, not implemented here): the engine draws
 * any stored attribute byte as-is (except Empty, drawn $0F, and text elements,
 * whose byte is the glyph), so a modern editor may let authors pick any of
 * the 256 colour bytes for any element, with this function as the
 * "ZZT default" and warnings where a colour changes behaviour: key and door
 * identity comes from the colour (key = `Color mod 8`, door =
 * `(Color div 16) mod 8`; index 0 is the black key/door quirk, 04 E-KEY-1);
 * ZZT-OOP colour words only name foregrounds $09..$0F (and door/passage
 * backgrounds 1..7), see oopTileMatchColor; fixed-colour elements are recoloured
 * by the engine in places (the player is forced to $1F on its first tick;
 * `#put`/`#change` use the def colour); bit 7 blinks; and a stat on Water or
 * Fake takes that tile's background.
 *
 * @throws RangeError for a non-byte `id` (getElement) or a non-integer `chosen`.
 */
export function editorPlacementColor(id: number, chosen: number): number {
  return editorPlacementColorFor(getElement(id).color, chosen)
}

/**
 * The formula of editorPlacementColor for a given def colour (so the
 * COLOR_CHOICE_ON_CHOICE branch, which no ZZT 3.2 element uses, is reachable).
 * @throws RangeError when `def` or `chosen` is not an integer (the Pascal
 * values are integers; a fraction would otherwise leak out as a non-byte).
 */
export function editorPlacementColorFor(def: number, chosen: number): number {
  if (!Number.isInteger(def) || !Number.isInteger(chosen)) {
    throw new RangeError(`placement colour inputs must be integers, got def ${def}, chosen ${chosen}`)
  }
  let color: number
  if (def === COLOR_CHOICE_ON_BLACK) color = chosen
  else if (def === COLOR_WHITE_ON_CHOICE) color = chosen * 0x10 - 0x71
  else if (def === COLOR_CHOICE_ON_CHOICE) color = (chosen - 8) * 0x11 + 8
  else color = def
  return ((color % 256) + 256) % 256
}

/** One `TEditorStatSetting` (GAMEVARS.PAS): the remembered prompt values per element. */
export interface EditorStatSetting {
  readonly p1: number
  readonly p2: number
  readonly p3: number
  readonly stepX: number
  readonly stepY: number
}

/**
 * `World.EditorStatSettings` after InitEditorStatSettings (ELEMENTS.PAS
 * L1966–1984): every element P1 4, P2 4, P3 0, StepX 0, StepY −1; then
 * Object P1 1 and Bear P1 8. Index = element ID 0..53. In ZZT these live in
 * memory only and are updated whenever a prompt is confirmed (02 §13.1).
 */
export const EDITOR_STAT_DEFAULTS: readonly EditorStatSetting[] = Object.freeze(
  Array.from({ length: 54 }, (_, id) =>
    Object.freeze({
      p1: id === E.OBJECT ? 1 : id === E.BEAR ? 8 : 4,
      p2: 4,
      p3: 0,
      stepX: 0,
      stepY: -1,
    }),
  ),
)

/** Stat fields the built-in editor writes for a menu placement, before the prompts run. */
export interface EditorPlacementStatParams {
  readonly cycle: number
  readonly p1: number
  readonly p2: number
  readonly p3: number
  readonly stepX: number
  readonly stepY: number
}

/**
 * The stat fields of a stat placed from the F1/F2/F3 menu (EDITOR.PAS EditorLoop,
 * 02 §13.1–13.2): `AddStat(x, y, id, colour, ElementDefs[id].Cycle, StatTemplateDefault)`
 * (so Cycle = def Cycle and P1–P3/Step = 0), then a field is seeded from the
 * editor setting only when its prompt name is non-empty:
 * Param1Name → P1, Param2Name → P2, ParamDirName → StepX/StepY, ParamBoardName → P3.
 * (ParamBulletTypeName has no seed of its own: it is bit 7 of P2.)
 * Follower/Leader −1 and DataPos 0 come from StatTemplateDefault/AddStat.
 *
 * Returns undefined when the editor creates no stat: def Cycle −1, or the
 * Player (placing it moves stat 0).
 */
export function editorPlacementStatParams(
  id: number,
  settings: EditorStatSetting | undefined = EDITOR_STAT_DEFAULTS[id],
): EditorPlacementStatParams | undefined {
  const def = getElement(id)
  if (def.cycle < 0 || id === E.PLAYER) return undefined
  const s = settings ?? { p1: 0, p2: 0, p3: 0, stepX: 0, stepY: 0 }
  const seedDir = def.paramDirName !== ''
  return {
    cycle: def.cycle,
    p1: def.param1Name !== '' ? s.p1 : 0,
    p2: def.param2Name !== '' ? s.p2 : 0,
    p3: def.paramBoardName !== '' ? s.p3 : 0,
    stepX: seedDir ? s.stepX : 0,
    stepY: seedDir ? s.stepY : 0,
  }
}

// ---------------------------------------------------------------------------
// Colour names (GAME.PAS ColorNames) and ZZT-OOP colour semantics (02 §17)
// ---------------------------------------------------------------------------

/** One entry of `ColorNames: array[1..7] of string[8]` (GAME.PAS). */
export interface ColorName {
  /** 1..7: the ColorNames index; also the key index (`Color mod 8`) and door index (`(Color div 16) mod 8`). */
  readonly index: number
  /** Exactly as in GAME.PAS, e.g. 'Purple' (used in key/door messages and the editor sidebar). */
  readonly name: string
  /** The ZZT-OOP colour word (OopStringToWord(name)), e.g. 'PURPLE'. */
  readonly word: string
  /** The tile colour a colour word produces in ZZT-OOP: `index + $08` (OopParseTile), 9..15. */
  readonly color: number
}

/**
 * ZZT's seven colour names (GAME.PAS ColorNames[1..7]) and the ZZT-OOP colour
 * words. How each colour value behaves (02 §17):
 * - 9..15: the only colours ZZT-OOP can name (BLUE = 9 … WHITE = 15).
 * - 1..8: no ZZT-OOP word (dark colours and dark grey cannot be named). Keys
 *   and doors use `index = colour mod 8` for 1..7, so a dark-blue key (1) is
 *   the same Blue key as 9; foreground 8 gives index 0.
 * - 0: in ZZT-OOP a parsed colour of 0 means "no colour given" (match any
 *   colour; #put/#change use the target's colour, or $0F). As a key/door
 *   index, 0 reads ColorNames[0] out of range: the black key/door quirk
 *   (Keys[0] = high byte of Gems, garbled name; 04 E-KEY-1).
 */
export const COLOR_NAMES: readonly ColorName[] = Object.freeze(
  ['Blue', 'Green', 'Cyan', 'Red', 'Purple', 'Yellow', 'White'].map((name, i) =>
    Object.freeze({ index: i + 1, name, word: name.toUpperCase(), color: i + 1 + 0x08 }),
  ),
)

/** ZZT-OOP's "no colour given" value (OopParseTile starts with `tile.Color := 0`). */
export const OOP_NO_COLOR = 0

/**
 * The colour value of a ZZT-OOP colour word (OopParseTile: `OopWord =
 * OopStringToWord(ColorNames[i])` → `i + $08`), or undefined if `word` is not
 * a colour. `word` is compared upper-cased, as OopReadWord produces it.
 */
export function oopColorFromWord(word: string): number | undefined {
  const w = word.toUpperCase()
  return COLOR_NAMES.find((c) => c.word === w)?.color
}

/** ColorNames[index] for 1..7; undefined for 0 (the out-of-range black key/door name) and anything else. */
export function colorNameForIndex(index: number): string | undefined {
  return COLOR_NAMES.find((c) => c.index === index)?.name
}

/** Key index of a key tile's colour byte (ELEMENTS.PAS ElementKeyTouch: `Color mod 8`). 0 = black-key quirk. */
export function keyColorIndex(color: number): number {
  return (color & 0xff) % 8
}

/** Key index of a door tile's colour byte (ELEMENTS.PAS ElementDoorTouch: `(Color div 16) mod 8`). 0 = black-door quirk. */
export function doorColorIndex(color: number): number {
  return Math.floor((color & 0xff) / 16) % 8
}

/**
 * The colour a tile is matched against by a colour-qualified ZZT-OOP kind
 * (OOP.PAS GetColorForTileMatch, used by FindTileOnBoard for #change / #if any):
 * def colour < $F0 → `def and $07` (0..7, so never equal to a colour word);
 * $FE (Door, Passage) → `((Color shr 4) and $0F) + 8` (blink bit included,
 * so blinking doors give 16..23); otherwise `Color and $0F`.
 */
export function oopTileMatchColor(element: number, tileColor: number): number {
  const def = getElement(element).color
  if (def < COLOR_SPECIAL_MIN) return def & 0x07
  if (def === COLOR_WHITE_ON_CHOICE) return ((tileColor >> 4) & 0x0f) + 8
  return tileColor & 0x0f
}

/**
 * The colour OopPlaceTile computes for #put / #change / #become (OOP.PAS):
 * a fixed def colour (< $F0) always wins; otherwise the requested colour, or
 * the target tile's colour if none (0) was given, or $0F if that is 0 too; for
 * $FE elements the result becomes `((c − 8) * $10) + $0F` (byte arithmetic).
 * AddStat's PlaceableOnTop merge may still change the final byte for stat
 * elements. (#change also pre-fills a missing colour with the def colour when
 * it is < $F0, which this rule already yields.)
 */
export function oopPlaceColor(element: number, requestedColor: number, targetTileColor: number): number {
  const def = getElement(element).color
  if (def < COLOR_SPECIAL_MIN) return def
  let color = requestedColor & 0xff
  if (color === 0) color = targetTileColor & 0xff
  if (color === 0) color = 0x0f
  if (def === COLOR_WHITE_ON_CHOICE) color = (((color - 8) * 0x10 + 0x0f) % 256 + 256) % 256
  return color
}

// ---------------------------------------------------------------------------
// Palette (02 §18)
// ---------------------------------------------------------------------------

/**
 * The 16 text-mode colours as CSS hex, index = colour 0..15 (default EGA/VGA
 * palette, 02 §18; colour 6 is brown #AA5500). ZZT contains no RGB values.
 */
export const PALETTE_RGB: readonly string[] = Object.freeze([
  '#000000', // 0 black
  '#0000AA', // 1 blue
  '#00AA00', // 2 green
  '#00AAAA', // 3 cyan
  '#AA0000', // 4 red
  '#AA00AA', // 5 magenta ("Purple")
  '#AA5500', // 6 brown ("Yellow")
  '#AAAAAA', // 7 light grey ("White")
  '#555555', // 8 dark grey
  '#5555FF', // 9 light blue   (OOP BLUE)
  '#55FF55', // 10 light green (OOP GREEN)
  '#55FFFF', // 11 light cyan  (OOP CYAN)
  '#FF5555', // 12 light red   (OOP RED)
  '#FF55FF', // 13 light magenta (OOP PURPLE)
  '#FFFF55', // 14 yellow      (OOP YELLOW)
  '#FFFFFF', // 15 white       (OOP WHITE)
])
