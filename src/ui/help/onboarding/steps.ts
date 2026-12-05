/**
 * The action-detected tutorial (UI-SPEC §18.4): step definitions and the
 * pure detectors that decide when the user has done each thing. Detectors
 * read the committed world (src/core data) and tutorial events; they never
 * change anything.
 */

import { E, doorColorIndex, keyColorIndex } from '../../../core/elements'
import { EXIT_EAST, EXIT_NORTH, EXIT_SOUTH, EXIT_WEST, resolveCode, tileIndex } from '../../../core/model'
import type { World } from '../../../core/model'
import { analyzeCode } from '../../../core/oop'
import type { TargetId } from './targets'

export type TourStepId = 'board' | 'walls' | 'treasure' | 'talk' | 'play' | 'save' | 'bonus'

/** One piece of the instruction line: text, a keycap chord, or a command's keys for the active preset. */
export type InstructionPart = string | { readonly key: string } | { readonly command: string; readonly fallback: string }

export interface TourStep {
  readonly id: TourStepId
  readonly title: string
  readonly body: string
  readonly instruction: readonly InstructionPart[]
  /** Spotlight targets; the first is ringed while the step is active, Show me rings them all in turn. */
  readonly targets: readonly TargetId[]
  /** Completed with the Next button instead of a detector (step 1). */
  readonly manual?: boolean
}

export const TOUR_STEPS: readonly TourStep[] = Object.freeze([
  {
    id: 'board',
    title: 'Meet your board.',
    body: '60 × 25 tiles, drawn exactly like ZZT. ☻ is you.',
    instruction: ['Everything you place here is what ZZT will play.'],
    targets: ['board'],
    manual: true,
  },
  {
    id: 'walls',
    title: 'Draw walls.',
    body: 'Pick Solid wall (or press F3 then S) and drag on the board. Keyboard fans: Tab, then arrows.',
    instruction: [{ key: 'F3' }, 'then', { key: 'S' }, '· drag on the board · or', { command: 'draw.toggleMode', fallback: 'Tab' }, 'and arrows'],
    targets: ['element:21', 'coach-keys', 'board'],
  },
  {
    id: 'treasure',
    title: 'Treasure behind a door.',
    body: 'Place a gem, then a key and a door of the same colour.',
    instruction: [{ key: 'F1' }, 'then', { key: 'G' }, 'gem ·', { key: 'K' }, 'key ·', { key: 'D' }, 'door'],
    targets: ['element:7', 'element:8', 'element:9', 'board'],
  },
  {
    id: 'talk',
    title: 'Someone who talks.',
    body: 'Press F2 then O to place an Object, then Enter to give it words: #end, then :touch, then what it says.',
    instruction: [{ key: 'F2' }, 'then', { key: 'O' }, '·', { key: 'Enter' }, 'to write #end · :touch · Hello!'],
    targets: ['element:36', 'coach-keys', 'code'],
  },
  {
    id: 'play',
    title: 'Play it!',
    body: 'Arrow keys move; walk into your character. Press the same keys again to come back.',
    instruction: [{ command: 'playtest.board', fallback: 'Ctrl+Enter' }, 'to play and to come back'],
    targets: ['play', 'coach-keys'],
  },
  {
    id: 'save',
    title: 'Save it.',
    body: 'The file name is the world’s name in ZZT: 8 letters max.',
    instruction: [{ command: 'file.save', fallback: 'Ctrl+S' }, 'to save the .ZZT file'],
    targets: ['save', 'coach-keys'],
  },
])

export const BONUS_STEP: TourStep = {
  id: 'bonus',
  title: 'A second room.',
  body: 'Board tab → Exits → East → New board. We’ll open a doorway.',
  instruction: ['Inspector', '›', 'Board', '›', 'Exits'],
  targets: ['exits', 'boards'],
}

/** Number of numbered steps ("Step 2 of 6"). */
export const TOUR_LENGTH = TOUR_STEPS.length
/** tourStep value of the finish card. */
export const FINISH_STEP = TOUR_LENGTH
/** tourStep value of the bonus step. */
export const BONUS_STEP_INDEX = TOUR_LENGTH + 1

export function stepAt(index: number): TourStep | null {
  if (index >= 0 && index < TOUR_LENGTH) return TOUR_STEPS[index]
  if (index === BONUS_STEP_INDEX) return BONUS_STEP
  return null
}

// ---------------------------------------------------------------------------
// Detectors
// ---------------------------------------------------------------------------

/** Wall-like terrain counted by step 2. */
export const WALL_ELEMENTS: ReadonlySet<number> = new Set([E.SOLID, E.NORMAL, E.BREAKABLE, E.FAKE, E.INVISIBLE, E.LINE])
/** Walls the user must add in step 2. */
export const WALLS_NEEDED = 8
/** Playtest length that counts for step 5. */
export const PLAY_MS_NEEDED = 5000

export function countElements(world: World, ids: ReadonlySet<number>): number {
  let n = 0
  for (const b of world.boards) {
    const el = b.elements
    for (let i = 0; i < el.length; i++) if (ids.has(el[i])) n++
  }
  return n
}

const GEMS: ReadonlySet<number> = new Set([E.GEM])

/** A key and a door on the same board that open each other (key colour & 7 = door background & 7, not black). */
export function hasMatchingKeyAndDoor(world: World): boolean {
  for (const b of world.boards) {
    const keys = new Set<number>()
    const doors = new Set<number>()
    for (let i = 0; i < b.elements.length; i++) {
      if (b.elements[i] === E.KEY) keys.add(keyColorIndex(b.colors[i]))
      else if (b.elements[i] === E.DOOR) doors.add(doorColorIndex(b.colors[i]))
    }
    for (const k of keys) if (k !== 0 && doors.has(k)) return true
  }
  return false
}

/**
 * Objects whose program has a reachable `:touch` label followed by a text
 * line (03 §2.6). A label on line 1 is never reached by ZZT (03 §10.3, Q18),
 * so it does not count.
 */
export function countTalkingObjects(world: World): number {
  let n = 0
  for (const b of world.boards) {
    for (let s = 1; s < b.stats.length; s++) {
      const st = b.stats[s]
      const idx = tileIndex(st.x, st.y)
      if (idx < 0 || b.elements[idx] !== E.OBJECT) continue
      const code = resolveCode(b, s)
      if (code === '') continue
      const program = analyzeCode(code)
      const talks = program.labels.some((label) => label.line > 0 && label.name === 'TOUCH' && program.lines[label.line + 1]?.kind === 'text')
      if (talks) n++
    }
  }
  return n
}

export function hasTalkingObject(world: World): boolean {
  return countTalkingObjects(world) > 0
}

const OPPOSITE: Readonly<Record<number, number>> = { [EXIT_NORTH]: EXIT_SOUTH, [EXIT_SOUTH]: EXIT_NORTH, [EXIT_WEST]: EXIT_EAST, [EXIT_EAST]: EXIT_WEST }

/** Board-edge links: how many are two-way and how many one-way (exits to missing boards are ignored). */
export function exitLinks(world: World): { twoWay: number; oneWay: number } {
  let twoWay = 0
  let oneWay = 0
  world.boards.forEach((b, i) => {
    for (const dir of [EXIT_NORTH, EXIT_SOUTH, EXIT_WEST, EXIT_EAST]) {
      const j = b.info.exits[dir] ?? 0
      if (j <= 0 || j >= world.boards.length) continue
      if (world.boards[j].info.exits[OPPOSITE[dir]] === i) twoWay++
      else oneWay++
    }
  })
  return { twoWay, oneWay }
}

export function hasTwoWayExit(world: World): boolean {
  return exitLinks(world).twoWay > 0
}

/** What the detectors compare against: counts when the step started. */
export interface TourBaseline {
  readonly walls: number
  readonly gems: number
  readonly talkers: number
  readonly twoWay: number
}

export function tourBaseline(world: World): TourBaseline {
  return {
    walls: countElements(world, WALL_ELEMENTS),
    gems: countElements(world, GEMS),
    talkers: countTalkingObjects(world),
    twoWay: exitLinks(world).twoWay,
  }
}

/** Things that happened since the step started (tracked by TutorialEngine). */
export interface TourEvents {
  /** Longest playtest (ms) that ended since the step started. */
  readonly playedMs: number
  /** A save to a .ZZT file succeeded since the step started. */
  readonly saved: boolean
}

export const NO_EVENTS: TourEvents = Object.freeze({ playedMs: 0, saved: false })

export interface TourCheck {
  readonly world: World
  readonly baseline: TourBaseline
  readonly events: TourEvents
}

/** Is the step done? (UI-SPEC §18.4 "Done when".) */
export function isStepDone(id: TourStepId, c: TourCheck): boolean {
  switch (id) {
    case 'board':
      return false
    case 'walls':
      return countElements(c.world, WALL_ELEMENTS) - c.baseline.walls >= WALLS_NEEDED
    case 'treasure':
      return countElements(c.world, GEMS) > c.baseline.gems && hasMatchingKeyAndDoor(c.world)
    case 'talk':
      return countTalkingObjects(c.world) > c.baseline.talkers
    case 'play':
      return c.events.playedMs >= PLAY_MS_NEEDED
    case 'save':
      return c.events.saved
    case 'bonus':
      return exitLinks(c.world).twoWay > c.baseline.twoWay
  }
}
