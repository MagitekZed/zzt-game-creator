/**
 * The element palette catalogue (UI-SPEC §9.1): which elements appear in
 * which category tab, under which ZZT menu header, with which shortcut
 * letter and badges, plus search (names, ZZT names, ZZT-OOP kind words,
 * synonyms) and the plain-language facts shown on the element card.
 *
 * Everything engine-related comes from src/core/elements (names, shortcut
 * letters, CategoryName headers, colours, cycles, prompt names) and
 * src/core/oop (kind words); this module only arranges it.
 */

import {
  CATEGORY_CREATURE,
  CATEGORY_ITEM,
  CATEGORY_TERRAIN,
  COLOR_CHOICE_ON_BLACK,
  COLOR_CHOICE_ON_CHOICE,
  COLOR_WHITE_ON_CHOICE,
  E,
  ELEMENTS,
  E_TEXT_MAX,
  E_TEXT_MIN,
  E_UNDEFINED_46,
  elementUsesStat,
  getElement,
  isTextElement,
} from '../../core/elements'
import { oopStringToWord } from '../../core/oop'
import { TEXT_STYLE_LABELS, colourName, hexByte } from './colour'

export { TEXT_STYLE_LABELS }

export type ElementCategory = 'items' | 'creatures' | 'terrain' | 'text'
/** Category tabs: ★ (favourites + recent), the three ZZT menus, Text, All. */
export type PaletteCategory = 'favourites' | ElementCategory | 'all'
export type ElementBadge = 'ns' | 'trick' | 'unsafe'

export const PALETTE_CATEGORIES: readonly PaletteCategory[] = Object.freeze(['favourites', 'items', 'creatures', 'terrain', 'text', 'all'])

export const CATEGORY_LABELS: Readonly<Record<PaletteCategory, string>> = Object.freeze({
  favourites: '★',
  items: 'Items',
  creatures: 'Creatures',
  terrain: 'Terrain',
  text: 'Text',
  all: 'All',
})

/** The F-key that opens each ZZT menu (F4 = text mode). */
export const CATEGORY_FKEYS: Readonly<Record<ElementCategory, string>> = Object.freeze({
  items: 'F1',
  creatures: 'F2',
  terrain: 'F3',
  text: 'F4',
})

export const CATEGORY_TOOLTIPS: Readonly<Record<PaletteCategory, string>> = Object.freeze({
  favourites: 'Favourites and recently placed elements',
  items: 'Items (F1 menu)',
  creatures: 'Creatures (F2 menu)',
  terrain: 'Terrain (F3 menu)',
  text: 'Text colours (F4 types text)',
  all: 'Every element',
})

/** Header of the disclosure group with elements ZZT's own editor cannot place. */
export const NON_STANDARD_GROUP = "Not in ZZT's editor"

export interface PaletteEntry {
  readonly element: number
  /** Row label. */
  readonly label: string
  readonly category: ElementCategory
  /** Group header: ZZT's CategoryName ('Items:', 'Conveyors:', 'Centipedes' …), or NON_STANDARD_GROUP. */
  readonly group: string
  /** ZZT's EditorShortcut ('' = none). */
  readonly shortcut: string
  /** In ZZT's own F1/F2/F3 menus (or a text colour). */
  readonly standard: boolean
  readonly badge?: ElementBadge
  /** Placing it creates a stat (core elementUsesStat; the Player moves stat 0 instead). */
  readonly usesStat: boolean
  /** Shown only in Expert mode (Unsafe elements). */
  readonly expertOnly: boolean
  /** Extra explanation (badge tooltip). */
  readonly note?: string
  /** Lower-case search words. */
  readonly keywords: readonly string[]
}

const CATEGORY_OF: Readonly<Record<number, ElementCategory>> = {
  [CATEGORY_ITEM]: 'items',
  [CATEGORY_CREATURE]: 'creatures',
  [CATEGORY_TERRAIN]: 'terrain',
}


interface NonStandard {
  readonly element: number
  readonly category: ElementCategory
  readonly label: string
  readonly badge: ElementBadge
  readonly note?: string
  readonly expertOnly?: boolean
}

/** UI-SPEC §9.1 "Not in ZZT's editor" rows. */
const NON_STANDARD: readonly NonStandard[] = [
  { element: E.STAR, category: 'items', label: 'Star', badge: 'ns', note: 'Thrown by objects (#throwstar); hurts the player.' },
  { element: E.BULLET, category: 'items', label: 'Bullet', badge: 'ns', note: 'Normally fired by the player, tigers and spinning guns.' },
  { element: E.EMPTY, category: 'terrain', label: 'Empty', badge: 'ns', note: 'An empty tile that keeps a hidden colour.' },
  { element: E.LINE, category: 'terrain', label: 'Line wall', badge: 'ns', note: 'ZZT offers this as pattern 5.' },
  { element: E.BOARD_EDGE, category: 'terrain', label: 'Board edge', badge: 'trick', note: 'Acts as an exit inside the board.' },
  { element: E.BLINK_RAY_EW, category: 'terrain', label: 'Blink ray ═', badge: 'ns', note: 'Normally made by a blink wall firing east or west.' },
  { element: E.BLINK_RAY_NS, category: 'terrain', label: 'Blink ray ║', badge: 'ns', note: 'Normally made by a blink wall firing north or south.' },
  { element: E_UNDEFINED_46, category: 'terrain', label: 'Unnamed (46)', badge: 'trick', note: 'An element with no definition of its own.' },
  {
    element: E.MESSAGE_TIMER,
    category: 'terrain',
    label: 'Message timer',
    badge: 'unsafe',
    // ElementMessageTimerTick acts only at X = 0 and the element's Cycle is -1 (ELEMENTS.PAS L62-78, InitElementDefs).
    note: "An engine helper. In the playfield it is an inert invisible wall; only ZZT's own timer at (0,0) does anything.",
    expertOnly: true,
  },
  {
    element: E.MONITOR,
    category: 'terrain',
    label: 'Monitor',
    badge: 'unsafe',
    // ElementMonitorTick sets GamePlayExitRequested on Esc, A, E, H, N, P, Q, R, S, W, | (ELEMENTS.PAS L1497-1501).
    note: "The title screen's stand-in for the player. On a game board its stat can end the game when keys such as P, S or Esc are pressed.",
    expertOnly: true,
  },
]

/** Elements whose placement needs Expert mode and a confirmation (UI-SPEC §9.1). */
export const UNSAFE_ELEMENTS: ReadonlySet<number> = new Set(NON_STANDARD.filter((n) => n.badge === 'unsafe').map((n) => n.element))

export function isUnsafeElement(element: number): boolean {
  return UNSAFE_ELEMENTS.has(element)
}

/** Search synonyms (UI-SPEC §9.1: "wall" → walls, "enemy" → creatures, "door/exit/teleport" → Door/Passage/Transporter, …). */
const SYNONYMS: Readonly<Record<string, readonly number[]>> = {
  wall: [E.SOLID, E.NORMAL, E.BREAKABLE, E.FAKE, E.INVISIBLE, E.LINE, E.BLINK_WALL],
  enemy: [E.BEAR, E.RUFFIAN, E.SLIME, E.SHARK, E.SPINNING_GUN, E.LION, E.TIGER, E.CENTIPEDE_HEAD, E.CENTIPEDE_SEGMENT],
  monster: [E.BEAR, E.RUFFIAN, E.SLIME, E.SHARK, E.LION, E.TIGER, E.CENTIPEDE_HEAD, E.CENTIPEDE_SEGMENT],
  creature: [E.BEAR, E.RUFFIAN, E.OBJECT, E.SLIME, E.SHARK, E.SPINNING_GUN, E.PUSHER, E.LION, E.TIGER, E.CENTIPEDE_HEAD, E.CENTIPEDE_SEGMENT],
  door: [E.DOOR, E.PASSAGE, E.TRANSPORTER],
  exit: [E.DOOR, E.PASSAGE, E.TRANSPORTER, E.BOARD_EDGE],
  teleport: [E.DOOR, E.PASSAGE, E.TRANSPORTER],
  warp: [E.PASSAGE, E.TRANSPORTER],
  portal: [E.PASSAGE, E.TRANSPORTER],
  hero: [E.PLAYER],
  start: [E.PLAYER],
  you: [E.PLAYER],
  health: [E.GEM],
  money: [E.GEM],
  diamond: [E.GEM],
  light: [E.TORCH],
  dark: [E.TORCH],
  power: [E.ENERGIZER],
  invincible: [E.ENERGIZER],
  shoot: [E.AMMO, E.BULLET, E.SPINNING_GUN, E.TIGER],
  gun: [E.SPINNING_GUN],
  push: [E.BOULDER, E.SLIDER_NS, E.SLIDER_EW, E.PUSHER],
  rock: [E.BOULDER],
  belt: [E.CONVEYOR_CW, E.CONVEYOR_CCW],
  conveyor: [E.CONVEYOR_CW, E.CONVEYOR_CCW],
  rotate: [E.CONVEYOR_CW, E.CONVEYOR_CCW],
  text: [E_TEXT_MIN, E_TEXT_MIN + 1, E_TEXT_MIN + 2, E_TEXT_MIN + 3, E_TEXT_MIN + 4, E_TEXT_MIN + 5, E_TEXT_MAX],
  letter: [E_TEXT_MIN, E_TEXT_MIN + 1, E_TEXT_MIN + 2, E_TEXT_MIN + 3, E_TEXT_MIN + 4, E_TEXT_MIN + 5, E_TEXT_MAX],
  npc: [E.OBJECT],
  script: [E.OBJECT],
  program: [E.OBJECT, E.SCROLL],
  code: [E.OBJECT, E.SCROLL],
  sign: [E.SCROLL],
  message: [E.SCROLL],
  note: [E.SCROLL],
  tree: [E.FOREST],
  river: [E.WATER],
  lake: [E.WATER],
  sea: [E.WATER],
  secret: [E.FAKE, E.INVISIBLE],
  hidden: [E.FAKE, E.INVISIBLE],
  bounce: [E.RICOCHET],
  clone: [E.DUPLICATOR],
  copy: [E.DUPLICATOR],
  explode: [E.BOMB],
  explosive: [E.BOMB],
  laser: [E.BLINK_WALL, E.BLINK_RAY_EW, E.BLINK_RAY_NS],
  ray: [E.BLINK_WALL, E.BLINK_RAY_EW, E.BLINK_RAY_NS],
  centipede: [E.CENTIPEDE_HEAD, E.CENTIPEDE_SEGMENT],
  snake: [E.CENTIPEDE_HEAD, E.CENTIPEDE_SEGMENT],
  floor: [E.EMPTY],
  blank: [E.EMPTY],
  erase: [E.EMPTY],
  edge: [E.BOARD_EDGE],
  border: [E.BOARD_EDGE, E.NORMAL],
}

const SYNONYMS_BY_ELEMENT: ReadonlyMap<number, readonly string[]> = (() => {
  const m = new Map<number, string[]>()
  for (const [word, ids] of Object.entries(SYNONYMS)) {
    for (const id of ids) {
      const list = m.get(id) ?? []
      list.push(word)
      m.set(id, list)
    }
  }
  return m
})()

function words(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w !== '')
}

function keywordsFor(element: number, label: string, groupHeader: string): string[] {
  const def = getElement(element)
  const set = new Set<string>()
  const add = (w: string): void => {
    if (w !== '') set.add(w.toLowerCase())
  }
  for (const w of words(label)) add(w)
  for (const w of words(def.displayName)) add(w)
  for (const w of words(def.name)) add(w)
  if (def.name !== '') add(oopStringToWord(def.name))
  for (const w of words(groupHeader)) add(w)
  for (const w of SYNONYMS_BY_ELEMENT.get(element) ?? []) add(w)
  return [...set]
}

function buildCatalogue(): readonly PaletteEntry[] {
  const out: PaletteEntry[] = []
  // Standard rows: ZZT's F1/F2/F3 menus, ascending ID, headers from CategoryName (02 §6.1).
  for (const cat of [CATEGORY_ITEM, CATEGORY_CREATURE, CATEGORY_TERRAIN]) {
    let header = ''
    for (const def of ELEMENTS) {
      if (def.editorCategory !== cat) continue
      if (def.categoryName !== '') header = def.categoryName
      out.push({
        element: def.id,
        label: def.name,
        category: CATEGORY_OF[cat],
        group: header,
        shortcut: def.editorShortcut,
        standard: true,
        usesStat: elementUsesStat(def.id) && def.id !== E.PLAYER,
        expertOnly: false,
        keywords: keywordsFor(def.id, def.name, header),
      })
    }
    for (const n of NON_STANDARD) {
      if (n.category !== CATEGORY_OF[cat]) continue
      out.push({
        element: n.element,
        label: n.label,
        category: n.category,
        group: NON_STANDARD_GROUP,
        shortcut: '',
        standard: false,
        badge: n.badge,
        usesStat: elementUsesStat(n.element),
        expertOnly: n.expertOnly === true,
        ...(n.note !== undefined ? { note: n.note } : {}),
        keywords: keywordsFor(n.element, n.label, ''),
      })
    }
  }
  // Text colours 47..53.
  for (let id = E_TEXT_MIN; id <= E_TEXT_MAX; id++) {
    const label = TEXT_STYLE_LABELS[id - E_TEXT_MIN]
    out.push({
      element: id,
      label,
      category: 'text',
      group: 'Text colours',
      shortcut: '',
      standard: true,
      usesStat: false,
      expertOnly: false,
      keywords: keywordsFor(id, label, 'text'),
    })
  }
  return Object.freeze(out.map((e) => Object.freeze(e)))
}

/** Every palette row, in display order (standard rows of each category, its non-standard rows, then text). */
export const CATALOGUE: readonly PaletteEntry[] = buildCatalogue()

const BY_ELEMENT: ReadonlyMap<number, PaletteEntry> = new Map(CATALOGUE.map((e) => [e.element, e]))

/** The palette row of an element, or undefined for elements that never appear (e.g. bytes > 53). */
export function entryFor(element: number): PaletteEntry | undefined {
  return BY_ELEMENT.get(element)
}

/** The label the palette uses for an element. */
export function elementLabel(element: number): string {
  return entryFor(element)?.label ?? getElement(element).displayName
}

/**
 * The Unsafe-element confirmation (Expert, §9.1): the element's own catalog
 * note, or a generic line, plus "Place anyway?". The palette's confirmation
 * and the board's drop confirmation (DropConfirmPopover) both show it.
 */
export function unsafeConfirmText(element: number): string {
  return `${entryFor(element)?.note ?? `${elementLabel(element)} is not meant to be placed on a board.`} Place anyway?`
}

export interface PaletteGroup {
  /** Stable id (DOM ids, React keys). */
  readonly id: string
  readonly label: string
  readonly entries: readonly PaletteEntry[]
  /** The "Not in ZZT's editor" group: collapsed by default. */
  readonly nonStandard: boolean
}

export interface ListOptions {
  readonly expert: boolean
  readonly favourites: readonly number[]
  readonly recent: readonly number[]
  readonly query?: string
}

function visible(e: PaletteEntry, expert: boolean): boolean {
  return expert || !e.expertOnly
}

function groupsOf(entries: readonly PaletteEntry[], prefix: string): PaletteGroup[] {
  const groups: PaletteGroup[] = []
  for (const e of entries) {
    const last = groups[groups.length - 1]
    if (last && last.label === e.group && last.nonStandard === !e.standard) {
      ;(last.entries as PaletteEntry[]).push(e)
    } else {
      groups.push({ id: `${prefix}-${groups.length}`, label: e.group, entries: [e], nonStandard: !e.standard })
    }
  }
  return groups
}

/**
 * Rows of a category, grouped by header (UI-SPEC §9.1). Non-standard rows form one trailing group per category.
 * A non-empty query searches every category (synonyms span them: "teleport" → Door, Passage, Transporter),
 * see `searchGroups`.
 */
export function paletteGroups(category: PaletteCategory, opts: ListOptions): PaletteGroup[] {
  const q = (opts.query ?? '').trim()
  if (q) return searchGroups(category, q, opts.expert)
  if (category === 'favourites') {
    const favs = opts.favourites.map(entryFor).filter((e): e is PaletteEntry => e !== undefined && visible(e, opts.expert))
    const favSet = new Set(favs.map((e) => e.element))
    const recent = opts.recent
      .filter((id) => !favSet.has(id))
      .map(entryFor)
      .filter((e): e is PaletteEntry => e !== undefined && visible(e, opts.expert))
    const out: PaletteGroup[] = []
    if (favs.length) out.push({ id: 'fav-favourites', label: 'Favourites', entries: favs, nonStandard: false })
    if (recent.length) out.push({ id: 'fav-recent', label: 'Recent', entries: recent, nonStandard: false })
    return out
  }
  const pool = CATALOGUE.filter((e) => (category === 'all' || e.category === category) && visible(e, opts.expert))
  if (category === 'all') return groupsOf(sortStandardFirst(pool), 'all')
  return groupsOf(pool, category)
}

/** Group id prefix of search results (`search-items`, …, `search-ns`). */
export const SEARCH_GROUP_PREFIX = 'search'

/**
 * Search results over every category (UI-SPEC §9.1): best matches first (ties
 * prefer the active tab, then catalogue order), standard rows grouped under
 * their category name in the order their best match appears, then one
 * trailing non-standard group.
 */
export function searchGroups(active: PaletteCategory, query: string, expert: boolean): PaletteGroup[] {
  const pool = CATALOGUE.filter((e) => visible(e, expert))
  const ranked = scoreEntries(pool, query)
    .sort((a, b) => a.score - b.score || Number(a.e.category !== active) - Number(b.e.category !== active) || a.i - b.i)
    .map((r) => r.e)
  const byCategory = new Map<ElementCategory, PaletteEntry[]>()
  const ns: PaletteEntry[] = []
  for (const e of ranked) {
    if (!e.standard) {
      ns.push(e)
      continue
    }
    const list = byCategory.get(e.category)
    if (list) list.push(e)
    else byCategory.set(e.category, [e])
  }
  const out: PaletteGroup[] = [...byCategory].map(([cat, entries]) => ({ id: `${SEARCH_GROUP_PREFIX}-${cat}`, label: CATEGORY_LABELS[cat], entries, nonStandard: false }))
  if (ns.length) out.push({ id: `${SEARCH_GROUP_PREFIX}-ns`, label: NON_STANDARD_GROUP, entries: ns, nonStandard: true })
  return out
}

/** Suggestions offered when a search finds nothing (UI-SPEC §19: "Try: wall · creature · door"). */
export const SEARCH_SUGGESTIONS: readonly string[] = Object.freeze(['wall', 'creature', 'door'])

/** All standard rows first (in catalogue order), then the non-standard ones (one disclosure group). */
function sortStandardFirst(entries: readonly PaletteEntry[]): PaletteEntry[] {
  return [...entries.filter((e) => e.standard), ...entries.filter((e) => !e.standard)]
}

/** Number of rows (all categories) matching a query. */
export function countMatches(query: string, expert: boolean): number {
  return searchEntries(
    CATALOGUE.filter((e) => visible(e, expert)),
    query,
  ).length
}

/**
 * Search (UI-SPEC §9.1): every query word must prefix-match one of the row's
 * keywords (label words, ZZT name, ZZT-OOP kind word such as `spinninggun`,
 * synonyms) or be a substring of the label. Ranked: exact label, label
 * prefix, label word prefix, keyword match; ties keep catalogue order.
 */
export function searchEntries(entries: readonly PaletteEntry[], query: string): PaletteEntry[] {
  if (query.trim() === '') return [...entries]
  return scoreEntries(entries, query)
    .sort((a, b) => a.score - b.score || a.i - b.i)
    .map((s) => s.e)
}

interface Scored {
  readonly e: PaletteEntry
  /** 0 exact label · 1 label prefix · 2 label word prefix · 3 whole keyword · 4 other keyword match. */
  readonly score: number
  /** Position in `entries`. */
  readonly i: number
}

/** The matching rows of `entries` with their rank (unsorted; see searchEntries). */
function scoreEntries(entries: readonly PaletteEntry[], query: string): Scored[] {
  const q = query.trim().toLowerCase()
  if (q === '') return []
  const tokens = q.split(/\s+/).filter((t) => t !== '')
  const compact = q.replace(/[^a-z0-9]/g, '')
  const scored: Scored[] = []
  entries.forEach((e, i) => {
    const label = e.label.toLowerCase()
    const ok = tokens.every((t) => {
      const tc = t.replace(/[^a-z0-9]/g, '')
      return label.includes(t) || e.keywords.some((k) => k.startsWith(t) || (tc !== '' && k.startsWith(tc)))
    })
    const compactHit = compact !== '' && e.keywords.some((k) => k === compact)
    if (!ok && !compactHit) return
    let score = 4
    if (label === q) score = 0
    else if (label.startsWith(q)) score = 1
    else if (words(label).some((w) => w.startsWith(tokens[0]))) score = 2
    else if (compactHit) score = 3
    scored.push({ e, score, i })
  })
  return scored
}

// ---------------------------------------------------------------------------
// Element card facts (UI-SPEC §9.1 "Element card")
// ---------------------------------------------------------------------------

/** Plain-language descriptions (ZZT 3.2 behaviour; docs/research/02, 04). */
const DESCRIPTIONS: Readonly<Record<number, string>> = {
  [E.EMPTY]: 'Nothing. Its hidden colour still matters to #put and #change colour matching.',
  [E.BOARD_EDGE]: 'The invisible border around every board. Placed inside a board it acts like an exit to the neighbouring board.',
  [E.MESSAGE_TIMER]: "The engine stat that times the flashing message line. In the playfield it acts as an invisible wall; only ZZT's own timer at (0,0) does anything.",
  [E.MONITOR]: "The title screen's stand-in for the player. On a game board its stat can end the game when keys such as P, S or Esc are pressed.",
  [E.PLAYER]: 'You. Each board has exactly one player; choosing it here moves the player instead of adding one.',
  [E.AMMO]: 'Collectible. +5 ammo.',
  [E.TORCH]: 'Collectible. +1 torch; the player lights one with T on dark boards.',
  [E.GEM]: 'Collectible. +1 gem, +1 health, +10 score. Bullets destroy it.',
  [E.KEY]: 'Collectible. Opens the door of the same colour. The player can hold one key of each colour.',
  [E.DOOR]: 'Opens (and disappears) when the player has the key of its background colour.',
  [E.SCROLL]: 'Shows its text in a window when touched, then vanishes. Runs ZZT-OOP like an object.',
  [E.PASSAGE]: 'Takes the player to another board, arriving at the passage of the same colour there.',
  [E.DUPLICATOR]: 'Copies the tile on one side to the other side, again and again.',
  [E.BOMB]: 'Pushable. Touch it to light it; a few ticks later it explodes and destroys what is around it.',
  [E.ENERGIZER]: 'Makes the player invincible for a while: touching creatures destroys them.',
  [E.STAR]: 'A spinning star thrown by objects. It homes in on the player and hurts on touch.',
  [E.CONVEYOR_CW]: 'Rotates the movable tiles around it clockwise.',
  [E.CONVEYOR_CCW]: 'Rotates the movable tiles around it counter-clockwise.',
  [E.BULLET]: 'A moving bullet. Hurts what it hits; shooting creatures scores points.',
  [E.WATER]: 'Blocks the player but not bullets ("Your way is blocked by water").',
  [E.FOREST]: 'Blocks until the player walks into it; then it is cleared.',
  [E.SOLID]: 'A plain wall. Nothing passes it.',
  [E.NORMAL]: 'A plain wall (dithered look). Nothing passes it.',
  [E.BREAKABLE]: 'A wall that bullets, bombs and bears can destroy.',
  [E.BOULDER]: 'Pushed in any direction by the player and other pushers.',
  [E.SLIDER_NS]: 'Pushable only north and south.',
  [E.SLIDER_EW]: 'Pushable only east and west.',
  [E.FAKE]: 'Looks like a wall but can be walked through ("A fake wall - secret passage!").',
  [E.INVISIBLE]: 'An invisible wall: it appears when the player bumps into it.',
  [E.BLINK_WALL]: 'Fires a ray wall on and off at a set rhythm; the ray hurts the player.',
  [E.TRANSPORTER]: 'Teleports whatever enters it to the next transporter facing the other way.',
  [E.LINE]: 'A wall drawn with joined line characters. ZZT offers it as pattern 5.',
  [E.RICOCHET]: 'Bounces bullets back the way they came.',
  [E.BLINK_RAY_EW]: 'The ray a blink wall fires east or west. Hurts the player.',
  [E.BEAR]: 'Moves toward the player when close. Destroys breakable walls.',
  [E.RUFFIAN]: 'Moves randomly and quickly toward the player, resting in between.',
  [E.OBJECT]: 'Runs a ZZT-OOP program: talks, moves, gives items, changes the board.',
  [E.SLIME]: 'Spreads slowly, leaving breakable walls behind. Touch it to destroy it.',
  [E.SHARK]: 'Swims through water and attacks a player standing next to it.',
  [E.SPINNING_GUN]: 'Stays put and shoots bullets or stars at the player.',
  [E.PUSHER]: 'Moves in one direction, pushing everything in front of it.',
  [E.LION]: 'Chases the player; more intelligent lions chase more directly.',
  [E.TIGER]: 'Chases the player and shoots bullets or stars.',
  [E.BLINK_RAY_NS]: 'The ray a blink wall fires north or south. Hurts the player.',
  [E.CENTIPEDE_HEAD]: 'Leads a chain of segments toward the player.',
  [E.CENTIPEDE_SEGMENT]: 'Follows a centipede head. Becomes a head when no head leads it.',
  [E_UNDEFINED_46]: 'Element 46 has no definition of its own: it draws as a blank in its colour, blocks movement, and ZZT-OOP cannot refer to it.',
}

export interface ElementFacts {
  readonly description: string
  readonly usesStat: string
  /** "Colour: you choose" / "Always red ($0C)" / … */
  readonly colourRule: string
  /** ZZT-OOP kind word, or null when it cannot be named in code. */
  readonly oopName: string | null
  /** "F1 then G", or null. */
  readonly shortcut: string | null
  /** Expert extras. */
  readonly id: number
  readonly cycle: number
  readonly prompts: readonly string[]
}

/** Prompt names without ZZT's trailing '?' and slider suffix (';SF'). */
export function promptLabel(raw: string): string {
  return raw.replace(/;[A-Z]{2}$/, '').replace(/\?$/, '')
}

function colourRuleText(element: number): string {
  if (isTextElement(element)) return 'Colour: set by the text style; the character is stored as the colour byte'
  if (element === E.PLAYER) return 'Colour: always white on blue ($1F)'
  if (element === E.EMPTY) return 'Colour: hidden (you choose)'
  const c = getElement(element).color
  if (c === COLOR_CHOICE_ON_BLACK) return 'Colour: you choose (on black)'
  if (c === COLOR_WHITE_ON_CHOICE) return 'Colour: white on the colour you choose'
  if (c === COLOR_CHOICE_ON_CHOICE) return 'Colour: you choose'
  return `Colour: always ${colourName(c & 15).toLowerCase()}${(c >> 4) & 7 ? ` on ${colourName((c >> 4) & 7).toLowerCase()}` : ''} (${hexByte(c)})`
}

export function elementFacts(element: number): ElementFacts {
  const def = getElement(element)
  const entry = entryFor(element)
  const stat = elementUsesStat(element)
  const fkey = entry && entry.standard && entry.category !== 'text' ? CATEGORY_FKEYS[entry.category] : null
  const prompts = [def.param1Name, def.param2Name, def.paramBulletTypeName, def.paramDirName, def.paramBoardName, def.paramTextName]
    .filter((p) => p !== '')
    .map(promptLabel)
  return {
    description: isTextElement(element)
      ? 'Text: each tile shows one character in white on this background. Type with the Text tool (T or F4).'
      : (DESCRIPTIONS[element] ?? 'An element with no special behaviour.'),
    usesStat:
      element === E.PLAYER
        ? 'Uses a stat: yes (the player is always stat 0)'
        : stat
          ? "Uses a stat: yes (1 of the board's 150)"
          : 'Uses a stat: no',
    colourRule: colourRuleText(element),
    oopName: def.name !== '' ? oopStringToWord(def.name) : null,
    shortcut: fkey && def.editorShortcut ? `${fkey} then ${def.editorShortcut}` : null,
    id: element,
    cycle: def.cycle,
    prompts,
  }
}
