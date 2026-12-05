/**
 * Element reference data for Help (UI-SPEC §18.1 "Engine facts" cards).
 *
 * Everything that is a field of the engine's element table (glyph, colour,
 * flags, default cycle, menu key, prompt names) is read from src/core/elements
 * at runtime; this module only adds plain-language explanations of those
 * fields, of each element's behaviour and of its quirks, taken from
 * docs/research/02-elements.md, 03-zzt-oop.md and 04-limits-and-quirks.md.
 */

import {
  COLOR_CHOICE_ON_BLACK,
  COLOR_CHOICE_ON_CHOICE,
  COLOR_SPECIAL_MIN,
  COLOR_WHITE_ON_CHOICE,
  E,
  EDITOR_DEFAULT_COLOR,
  ELEMENTS,
  ELEMENTS_EDITOR,
  editorPlacementColor,
  getElement,
  isDefinedElement,
  isTextElement,
  textElementAttr,
} from '../../../core/elements'
import type { ElementDef } from '../../../core/elements'
import { oopStringToWord } from '../../../core/oop'
import type { HlpFileName } from '../hlp'

/** EGA colour display names (UI-SPEC §3.2). */
export const EGA_COLOUR_NAMES: readonly string[] = Object.freeze([
  'Black',
  'Dark blue',
  'Dark green',
  'Dark cyan',
  'Dark red',
  'Dark purple',
  'Brown',
  'Light grey',
  'Dark grey',
  'Blue',
  'Green',
  'Cyan',
  'Red',
  'Purple',
  'Yellow',
  'White',
])

export type StatField = 'p1' | 'p2' | 'p3' | 'step' | 'cycle' | 'code'

export interface StatFieldNote {
  readonly field: StatField
  /** Plain-language meaning. */
  readonly meaning: string
}

export interface ElementNote {
  /** One or two plain sentences: what it does in the game. */
  readonly summary: string
  readonly fields?: readonly StatFieldNote[]
  readonly quirks?: readonly string[]
  /** Related rule IDs (04 §12, 03 §16). */
  readonly rules?: readonly string[]
  /** Where ZZT's own help describes it. */
  readonly hlp?: { readonly file: HlpFileName; readonly label?: string; readonly heading?: string }
}

const NOTES: Readonly<Record<number, ElementNote>> = {
  [E.EMPTY]: {
    summary: 'Nothing: the player and creatures move freely over it. ZZT always draws it as black, but the colour byte is stored and kept.',
    quirks: ['ZZT’s editor keeps the old colour when it erases, and that colour can show up again under things that move away (“coloured empties”).'],
    rules: ['E-COL-1'],
  },
  [E.BOARD_EDGE]: {
    summary: 'The invisible ring around every board. Walking into it takes the player to the board linked in that direction.',
    quirks: [
      'ZZT’s editor cannot place it. Inside the playfield it blocks creatures and shots; when the player walks into it, ZZT takes the board’s exit in that direction (it is a wall if that exit is not set).',
      '#put, #change or #become with a colour but no element name silently create a board edge.',
    ],
    rules: ['E-SPEC', 'L34'],
  },
  [E.MESSAGE_TIMER]: {
    summary: 'A helper ZZT creates while it shows a flashing message on the bottom line. It lives at position (0,0) and is not meant to be placed.',
    rules: ['E-SPEC', 'S-POS-2'],
  },
  [E.MONITOR]: {
    summary: 'Stands in for the player on the title screen, where it reads the title-screen keys.',
    quirks: ['Placed on a play board (for example by #put monitor) it makes ordinary keys such as P, Q or S end the game.'],
    rules: ['E-SPEC', 'S-ORPHAN-2'],
  },
  [E.PLAYER]: {
    summary: 'You. The board’s first active tile (stat 0) is always the player; placing a player in the editor moves it.',
    quirks: [
      'Extra Player tiles become clones that all move together and each use up torch time.',
      'The player’s colour is reset to white on blue on its first tick of play.',
    ],
    rules: ['S-PLR-2', 'S-PLR-3', 'S-PLR-4', 'S-PLR-DUP'],
    hlp: { file: 'GAME' },
  },
  [E.AMMO]: { summary: 'Touching it gives the player 5 shots.', hlp: { file: 'ITEM', label: 'ammo' } },
  [E.TORCH]: {
    summary: 'Picked up by touching it. The player lights it with T on a dark board; it lights a circle around the player for 200 player ticks (about 20 seconds at normal speed).',
    quirks: ['Torch time is shared by the whole world, so a lit torch keeps burning on the next board.'],
    rules: ['R-DARK-2'],
    hlp: { file: 'ITEM', label: 'torches' },
  },
  [E.GEM]: {
    summary: 'Touching it gives 1 gem, 1 health and 10 points. Bullets destroy gems.',
    hlp: { file: 'ITEM', label: 'gems' },
  },
  [E.KEY]: {
    summary: 'Opens the door of the same colour. The player can hold one key of each of the seven colours.',
    quirks: ['A key’s colour is its foreground colour (dark and bright versions count as the same key). A black key reads garbage instead of a key slot.'],
    rules: ['E-KEY-1'],
    hlp: { file: 'ITEM', label: 'keys' },
  },
  [E.DOOR]: {
    summary: 'Opens (and disappears) when the player has the key of the same colour; the key is used up.',
    quirks: ['A door’s colour is its background colour: ZZT’s editor draws it white on the chosen colour.', 'A black door reads garbage instead of a key slot.'],
    rules: ['E-KEY-1'],
    hlp: { file: 'ITEM', label: 'doors' },
  },
  [E.SCROLL]: {
    summary: 'Shows its text when the player touches it, then disappears. The text is ZZT-OOP, so it can also run commands once.',
    fields: [{ field: 'code', meaning: 'The text (and commands) shown when touched.' }],
    quirks: ['A scroll that moves or replaces itself with #die or #become makes ZZT remove a stat that is not there (crash).'],
    rules: ['L95', 'L96'],
    hlp: { file: 'ITEM', label: 'scrolls' },
  },
  [E.PASSAGE]: {
    summary: 'Teleports the player to another board. The player arrives at the passage of the same colour there, or, if there is none, where the player stands on that board in the editor.',
    fields: [{ field: 'p3', meaning: 'Destination board.' }],
    quirks: ['Destination 0 is the title screen. Passage arrival pauses the game until a key is pressed.'],
    rules: ['P-PASS-1', 'P-PASS-2', 'P-PASS-3', 'P-PASS-4', 'P-PASS-5'],
    hlp: { file: 'ITEM', label: 'pass' },
  },
  [E.DUPLICATOR]: {
    summary: 'Copies the tile on its source side to the opposite side, again and again, at the rate you set.',
    fields: [
      { field: 'p2', meaning: 'Duplication rate 0–8 (0 slowest). Its speed becomes (9 − rate) × 3 ticks.' },
      { field: 'step', meaning: 'Source direction: it copies from that side to the opposite side.' },
      { field: 'p1', meaning: 'Animation phase (leave at 0).' },
    ],
    quirks: ['A rate of 9 stops it forever; 10 or more gives a negative speed.', 'If the player stands on the output tile, the player “touches” the source tile instead (a duplicated gem is collected).'],
    rules: ['S-PARAM', 'B-SIZE-2'],
    hlp: { file: 'ITEM', label: 'dupes' },
  },
  [E.BOMB]: {
    summary: 'Touch it to light it. It counts down from 9 and explodes, destroying breakable walls and hurting creatures nearby. A lit bomb can be pushed.',
    fields: [{ field: 'p1', meaning: 'Fuse: 0 = not lit. Any other value means already lit.' }],
    quirks: ['A bomb saved with a fuse of 1 vanishes without exploding.'],
    rules: ['S-PARAM'],
    hlp: { file: 'ITEM', label: 'bombs' },
  },
  [E.ENERGIZER]: {
    summary: 'Makes the player invincible for 75 player ticks (about 8 seconds at normal speed): touching creatures destroys them. Every object receives the ENERGIZE message.',
    quirks: ['While the player is energized, “seek” points away from the player.'],
    hlp: { file: 'ITEM', label: 'energ' },
  },
  [E.STAR]: {
    summary: 'A throwing star: it chases the player and hurts on contact, then disappears after its lifetime. Thrown by #throwstar, tigers and spinning guns.',
    fields: [{ field: 'p2', meaning: 'Remaining lifetime in ticks.' }],
    quirks: ['ZZT’s editor cannot place stars. A star with lifetime 0 wraps around and lives 255 more ticks.'],
    rules: ['E-SPEC', 'S-PARAM'],
  },
  [E.CONVEYOR_CW]: {
    summary: 'Turns the eight tiles around it clockwise, carrying pushable things with it.',
    hlp: { file: 'ITEM', label: 'conv' },
  },
  [E.CONVEYOR_CCW]: {
    summary: 'Turns the eight tiles around it counter-clockwise, carrying pushable things with it.',
    hlp: { file: 'ITEM', label: 'conv' },
  },
  [E.BULLET]: {
    summary: 'A shot in flight. ZZT creates it when the player, a creature or an object shoots.',
    fields: [{ field: 'p1', meaning: '0 = fired by the player (hurts creatures, counts towards the board’s shot limit); anything else = enemy bullet.' }],
    rules: ['E-SPEC'],
  },
  [E.WATER]: {
    summary: 'Blocks the player and creatures (except sharks); bullets fly over it.',
    quirks: ['An active tile placed on water keeps the water underneath and takes its background colour.'],
    hlp: { file: 'TERRAIN', heading: 'Water' },
  },
  [E.FOREST]: { summary: 'The player clears it by walking into it; creatures cannot enter.', hlp: { file: 'TERRAIN', heading: 'Forest' } },
  [E.SOLID]: { summary: 'A solid wall. Nothing passes through it.', hlp: { file: 'TERRAIN', heading: 'Solid and Normal Walls' } },
  [E.NORMAL]: { summary: 'A wall with a textured look. It behaves exactly like a solid wall.', hlp: { file: 'TERRAIN', heading: 'Solid and Normal Walls' } },
  [E.BREAKABLE]: {
    summary: 'A wall that a bullet or an exploding bomb destroys. Bears break through it, losing themselves too.',
    hlp: { file: 'TERRAIN', heading: 'Breakable Walls' },
  },
  [E.BOULDER]: { summary: 'Pushed by the player, by pushers and by anything that moves into it.', hlp: { file: 'TERRAIN', heading: 'Boulders' } },
  [E.SLIDER_NS]: { summary: 'A boulder that can only be pushed north or south.', hlp: { file: 'TERRAIN', heading: 'Sliders' } },
  [E.SLIDER_EW]: { summary: 'A boulder that can only be pushed east or west.', hlp: { file: 'TERRAIN', heading: 'Sliders' } },
  [E.FAKE]: {
    summary: 'Looks like a normal wall, but the player walks through it. Good for secret passages.',
    quirks: ['An object that dies or becomes something else while standing on a fake wall destroys the fake wall too.'],
    hlp: { file: 'TERRAIN', heading: 'Fake walls' },
  },
  [E.INVISIBLE]: {
    summary: 'Looks like empty space in the game, but blocks movement. When the player bumps into it, it turns into a normal wall.',
    quirks: ['The editor shows it as ░ so you can see it; ZZT’s own editor does the same.'],
    hlp: { file: 'TERRAIN', heading: 'Invisible walls' },
  },
  [E.BLINK_WALL]: {
    summary: 'Shoots a ray in one direction that switches on and off. The ray pushes the player aside or hurts them.',
    fields: [
      { field: 'p1', meaning: 'Starting time: delay before the first switch.' },
      { field: 'p2', meaning: 'Period: how long the ray stays on and off.' },
      { field: 'step', meaning: 'Direction of the ray.' },
      { field: 'p3', meaning: 'Internal counter (leave at 0).' },
    ],
    quirks: ['A row of blink walls with the same period and different starting times makes a moving wave.', 'A ray that crushes the player against something keeps hurting until the player dies, even on a re-enter board.'],
    rules: ['S-PARAM', 'S-STEP-2/3'],
    hlp: { file: 'TERRAIN', heading: 'Blinking walls' },
  },
  [E.TRANSPORTER]: {
    summary: 'Moves whatever enters it from behind along its direction to the nearest transporter facing the other way.',
    fields: [
      { field: 'step', meaning: 'Direction it sends things.' },
      { field: 'cycle', meaning: 'Must not be 0.' },
    ],
    quirks: ['The search runs until it meets a board edge; with no matching transporter, nothing happens.'],
    rules: ['S-CYC-3', 'S-STEP-2/3'],
    hlp: { file: 'TERRAIN', heading: 'Transporter' },
  },
  [E.LINE]: {
    summary: 'A wall drawn with line characters that join up with neighbouring lines.',
    quirks: ['Not in ZZT’s F-menus: it is pattern 5 of ZZT’s editor.'],
  },
  [E.RICOCHET]: { summary: 'Bounces bullets back the way they came.' },
  [E.BLINK_RAY_EW]: {
    summary: 'The horizontal ray of a blink wall. Blink walls draw and erase it during play; on its own it is just an obstacle.',
    rules: ['E-SPEC'],
  },
  [E.BLINK_RAY_NS]: {
    summary: 'The vertical ray of a blink wall. Blink walls draw and erase it during play; on its own it is just an obstacle.',
    rules: ['E-SPEC'],
  },
  [E.BEAR]: {
    summary: 'Moves toward the player when the player is close and hurts on contact. A bear that walks into a breakable wall destroys both.',
    fields: [{ field: 'p1', meaning: 'Sensitivity 0–8: how close the player must be before it moves.' }],
    quirks: ['Sensitivity 9 or more: the bear never moves.'],
    rules: ['S-PARAM'],
    hlp: { file: 'CREATURE', label: 'bears' },
  },
  [E.RUFFIAN]: {
    summary: 'Moves in bursts, then rests, and tries to catch the player.',
    fields: [
      { field: 'p1', meaning: 'Intelligence 0–8: how often it heads for the player.' },
      { field: 'p2', meaning: 'Resting time 0–8.' },
    ],
    quirks: ['Resting time 9 or more: it never starts moving.'],
    rules: ['S-PARAM'],
    hlp: { file: 'CREATURE', label: 'ruffians' },
  },
  [E.OBJECT]: {
    summary: 'A programmable creature: its ZZT-OOP program makes it talk, move, shoot, change the board and react to messages.',
    fields: [
      { field: 'p1', meaning: 'The character it is drawn with.' },
      { field: 'p2', meaning: 'Locked flag: anything but 0 means it starts locked and ignores touches, shots and messages from others.' },
      { field: 'step', meaning: 'Walking direction (#walk); normally 0.' },
      { field: 'cycle', meaning: 'Speed: it runs every this many ticks. 0 means it never runs.' },
      { field: 'code', meaning: 'Its ZZT-OOP program.' },
    ],
    quirks: ['An object runs at most 33 commands per turn; long loops continue on its next turn.', 'Character 0 draws nothing.'],
    rules: ['L110', 'L111', 'S-CODE-3'],
    hlp: { file: 'CREATURE', label: 'objects' },
  },
  [E.SLIME]: {
    summary: 'Spreads into empty space next to it, leaving breakable walls behind. When the player touches it, it turns into a breakable wall.',
    fields: [{ field: 'p2', meaning: 'Movement speed 0–8 (0 fastest).' }],
    hlp: { file: 'CREATURE', label: 'slime' },
  },
  [E.SHARK]: {
    summary: 'Moves only through water and hurts the player it reaches. Bullets do not harm it.',
    fields: [{ field: 'p1', meaning: 'Intelligence 0–8; 9 or more always heads for the player.' }],
    hlp: { file: 'CREATURE', label: 'sharks' },
  },
  [E.SPINNING_GUN]: {
    summary: 'Spins in place and shoots. The smarter it is, the more often it aims at the player when the player is within two rows or columns of it.',
    fields: [
      { field: 'p1', meaning: 'Intelligence 0–8: how well it aims.' },
      { field: 'p2', meaning: 'Firing rate 0–8; the firing type (bullets or stars) is stored in the same field.' },
    ],
    hlp: { file: 'CREATURE', label: 'guns' },
  },
  [E.PUSHER]: {
    summary: 'Moves slowly in one direction, pushing boulders, sliders and the player ahead of it.',
    fields: [{ field: 'step', meaning: 'Push direction.' }],
    hlp: { file: 'CREATURE', label: 'pushers' },
  },
  [E.LION]: {
    summary: 'Moves quickly, toward the player depending on its intelligence, and hurts on contact. Lions cannot shoot.',
    fields: [{ field: 'p1', meaning: 'Intelligence 0–8: higher means it heads for the player more often.' }],
    quirks: ['Intelligence 9 or more: the lion always heads for the player.'],
    hlp: { file: 'CREATURE', label: 'lions' },
  },
  [E.TIGER]: {
    summary: 'Moves like a lion and also shoots.',
    fields: [
      { field: 'p1', meaning: 'Intelligence 0–8.' },
      { field: 'p2', meaning: 'Firing rate 0–8; the firing type (bullets or stars) is stored in the same field.' },
    ],
    hlp: { file: 'CREATURE', label: 'tigers' },
  },
  [E.CENTIPEDE_HEAD]: {
    summary: 'Leads a centipede. Place the head, then segments in a touching line; the body follows the head.',
    fields: [
      { field: 'p1', meaning: 'Intelligence 0–8.' },
      { field: 'p2', meaning: 'Deviance 0–8: how often it changes direction at random.' },
    ],
    quirks: ['A shot centipede splits into two that move on their own.'],
    rules: ['S-CENT-1/2/3'],
    hlp: { file: 'CREATURE', label: 'centis' },
  },
  [E.CENTIPEDE_SEGMENT]: {
    summary: 'A body part of a centipede. It follows the head it is connected to; left on its own it soon becomes a new head.',
    rules: ['S-CENT-1/2/3'],
    hlp: { file: 'CREATURE', label: 'centis' },
  },
}

const TEXT_NOTE: ElementNote = {
  summary: 'Text written on the board. The colour byte stores the character; ZZT draws it in white on this element’s colour (white text is white on black). During play text acts like a wall.',
}

const UNDEFINED_NOTE: ElementNote = {
  summary: 'Not a ZZT 3.2 element. ZZT has no definition for it, so a file that contains it behaves unpredictably.',
  rules: ['E-ID-1', 'E-ID-2'],
}

export function elementNote(id: number): ElementNote {
  if (isTextElement(id)) return TEXT_NOTE
  return NOTES[id] ?? UNDEFINED_NOTE
}

/** Every element id Help documents (0..53, including 46 as "undefined"). */
export const HELP_ELEMENT_IDS: readonly number[] = Object.freeze(ELEMENTS.map((d) => d.id))

/** Editor menu groups (F1 items, F2 creatures, F3 terrain). */
export type ElementGroup = 'items' | 'creatures' | 'terrain' | 'other'

export function elementGroup(def: ElementDef): ElementGroup {
  switch (def.editorCategory) {
    case 1:
      return 'items'
    case 2:
      return 'creatures'
    case 3:
      return 'terrain'
    default:
      return 'other'
  }
}

export const GROUP_LABELS: Readonly<Record<ElementGroup, string>> = {
  items: 'Items (F1)',
  creatures: 'Creatures (F2)',
  terrain: 'Terrain (F3)',
  other: 'Not in ZZT’s menus',
}

/** "F2 then L" for elements in ZZT's F-menus, else null. */
export function menuKeys(def: ElementDef): string | null {
  if (def.editorCategory === 0 || def.editorShortcut === '') return null
  return `F${def.editorCategory} then ${def.editorShortcut}`
}

/** The ZZT-OOP kind word (`#put n lion`), or null for elements without a name. */
export function kindWord(def: ElementDef): string | null {
  if (def.name === '') return null
  return oopStringToWord(def.name).toLowerCase()
}

function hex2(n: number): string {
  return `$${n.toString(16).toUpperCase().padStart(2, '0')}`
}

/** "Yellow on black" style name of an attribute byte. */
export function attrName(attr: number): string {
  const fg = EGA_COLOUR_NAMES[attr & 0x0f]
  const bg = EGA_COLOUR_NAMES[(attr >> 4) & 0x07]
  return `${fg} on ${bg.toLowerCase()}${attr & 0x80 ? ', blinking' : ''}`
}

/** How the element gets its colour when placed (02 §2, §13). */
export function colourRule(def: ElementDef): string {
  if (isTextElement(def.id)) {
    const attr = textElementAttr(def.id)
    return `Fixed: ${attrName(attr)}. The colour byte holds the character instead.`
  }
  if (def.id === E.EMPTY) return 'Drawn black; the stored colour byte is kept.'
  if (def.color === COLOR_CHOICE_ON_BLACK) return 'The colour you pick, on black.'
  if (def.color === COLOR_WHITE_ON_CHOICE) return 'White on the dark version of the colour you pick: the colour is the background.'
  if (def.color === COLOR_CHOICE_ON_CHOICE) return 'The colour you pick on its dark version.'
  if (def.color >= COLOR_SPECIAL_MIN) return `Always ${hex2(def.color)} (${attrName(def.color)}).`
  return `Always ${hex2(def.color)} (${attrName(def.color)}). Colour words in ZZT-OOP never match it.`
}

/** A representative glyph for cards and lists: the editor-view character in its default colour (yellow for "your colour"). */
export function sampleGlyph(id: number): { char: number; attr: number } {
  const def = ELEMENTS_EDITOR[id] ?? getElement(id, 'editor')
  if (isTextElement(id)) return { char: 0x41, attr: textElementAttr(id) }
  if (id === E.EMPTY) return { char: 0x20, attr: 0x0f }
  if (!isDefinedElement(id)) return { char: 0x3f, attr: 0x0d }
  const attr = editorPlacementColor(id, EDITOR_DEFAULT_COLOR)
  return { char: def.char, attr: attr === 0 ? 0x07 : attr }
}

/** Plain-language names of the behaviour flags (02 §4). */
export interface FlagInfo {
  readonly key: 'destructible' | 'pushable' | 'visibleInDark' | 'placeableOnTop' | 'walkable' | 'stat'
  readonly label: string
  readonly meaning: string
  readonly on: boolean
}

export function behaviourFlags(def: ElementDef): FlagInfo[] {
  return [
    { key: 'walkable', label: 'Walkable', meaning: 'The player and creatures can move onto it.', on: def.walkable },
    { key: 'pushable', label: 'Pushable', meaning: 'Moving things push it out of the way.', on: def.pushable || def.id === E.SLIDER_NS || def.id === E.SLIDER_EW },
    { key: 'destructible', label: 'Can be shot', meaning: 'Bullets and attacks damage or destroy it.', on: def.destructible },
    { key: 'visibleInDark', label: 'Seen in the dark', meaning: 'Visible on a dark board without a torch.', on: def.visibleInDark },
    { key: 'placeableOnTop', label: 'Stays underneath', meaning: 'An active tile placed here keeps this tile underneath it.', on: def.placeableOnTop },
    { key: 'stat', label: 'Active tile', meaning: 'Placing it creates a stat (it moves, thinks or remembers settings).', on: def.cycle >= 0 },
  ]
}

/** The element whose name, kind word or id matches (case-insensitive), or undefined. */
export function findElement(query: string): ElementDef | undefined {
  const q = query.trim().toLowerCase()
  if (q === '') return undefined
  if (/^\d+$/.test(q)) {
    const id = Number(q)
    return id >= 0 && id <= 53 ? ELEMENTS[id] : undefined
  }
  const compact = q.replace(/[^a-z0-9]/g, '')
  return ELEMENTS.find((d) => d.displayName.toLowerCase() === q || (d.name !== '' && oopStringToWord(d.name).toLowerCase() === compact))
}
