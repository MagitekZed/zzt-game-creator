/**
 * World header edits: name, starting board, preset flags
 * (01 §3.3-§3.5; 04 W-NAME, W-HDR-2, W-HDR-8, O-FLAG).
 */

import { FLAG_CAPACITY, MAX_FLAG } from '../model'
import type { ByteString, World } from '../model'
import { assertInteger } from './args'

export type WorldEditResult =
  | { readonly ok: true; readonly world: World; readonly warnings: readonly string[] }
  | { readonly ok: false; readonly errors: readonly string[] }

/** Upper-cases ASCII a-z only (ZZT's prompts and OopReadWord upper-case with UpCase, which is ASCII-only). */
function upcaseAscii(s: string): string {
  return s.replace(/[a-z]/g, (c) => c.toUpperCase())
}

/** Base names ZZT's own world list describes specially and whose .HI files they share (04 W-NAME-3). */
const OFFICIAL_WORLDS = new Set(['TOWN', 'DEMO', 'CAVES', 'DUNGEONS', 'CITY', 'BEST', 'TOUR'])

/** The maximum world name length: a DOS 8.3 stem, what ZZT's save prompt accepts (GAME.PAS SidebarPromptString, width 8). */
export const WORLD_NAME_MAX = 8

/**
 * Sets the world name. ZZT reloads the world by this name when Play starts
 * from a title-only load, so it must equal the file's stem (01 §3.3,
 * 04 W-NAME-1): 1..8 characters from A-Z 0-9 '-' (what ZZT's file prompt
 * accepts). Lower-case letters are upper-cased; anything else is an error.
 */
export function setWorldName(world: World, name: string): WorldEditResult {
  const value = upcaseAscii(name)
  if (value.length === 0) return { ok: false, errors: ['The world name cannot be empty: ZZT reloads the world by this name.'] }
  if (value.length > WORLD_NAME_MAX) {
    return { ok: false, errors: [`The world name must be at most ${WORLD_NAME_MAX} characters (a DOS file name); "${value}" has ${value.length}.`] }
  }
  if (!/^[A-Z0-9-]+$/.test(value)) {
    return { ok: false, errors: [`The world name may only use A-Z, 0-9 and '-', the characters ZZT's file prompt accepts; got "${name}".`] }
  }
  const warnings = OFFICIAL_WORLDS.has(value)
    ? [`${value} is the name of an official ZZT world: ZZT's world list shows the official description and shares its high-score file.`]
    : []
  return { ok: true, world: value === world.info.name ? world : { ...world, info: { ...world.info, name: value } }, warnings }
}

/**
 * Sets the starting board (World.Info.CurrentBoard: play begins there,
 * 04 W-HDR-2). Must be an existing board; 0 is allowed with a warning
 * (play would start on the title screen).
 */
export function setStartBoard(world: World, index: number): WorldEditResult {
  assertInteger(index, 'board index')
  if (index < 0 || index >= world.boards.length) {
    return { ok: false, errors: [`Board ${index} does not exist (the world has boards 0..${world.boards.length - 1}).`] }
  }
  const warnings = index === 0 ? ['Play will start on the title screen (board 0).'] : []
  return {
    ok: true,
    world: index === world.info.currentBoard ? world : { ...world, info: { ...world.info, currentBoard: index } },
    warnings,
  }
}

/** Words `#if` reads as conditions, so a flag with that name can never be tested (OOP.PAS OopCheckCondition; 04 O-FLAG-3). */
const CONDITION_WORDS = new Set(['NOT', 'ALLIGNED', 'CONTACT', 'BLOCKED', 'ENERGIZED', 'ANY'])

/**
 * Sets the preset flags (World.Info.Flags[1..10]) in slot order; '' is an
 * empty slot, and missing slots are filled with ''. A flag must be something
 * ZZT-OOP can name, because WorldGetFlagPosition compares exactly and
 * OopReadWord upper-cases (01 §3.5, 04 O-FLAG-2): it is upper-cased here,
 * then must be 1..20 characters of A-Z 0-9 ':' '_' not starting with a digit,
 * and appear once. At most 10 slots.
 * Warnings: condition words that `#if` cannot test as flags, and SECRET
 * (it locks ZZT's built-in editor, 04 W-HDR-8).
 */
export function setFlags(world: World, flags: readonly ByteString[]): WorldEditResult {
  const errors: string[] = []
  const warnings: string[] = []
  if (flags.length > MAX_FLAG) errors.push(`A world has ${MAX_FLAG} flag slots; got ${flags.length} flags.`)
  const values = flags.map(upcaseAscii)
  const seen = new Set<string>()
  values.forEach((flag, i) => {
    if (flag === '') return
    const slot = `Flag ${i + 1} "${flags[i]}"`
    if (flag.length > FLAG_CAPACITY) errors.push(`${slot} is ${flag.length} characters; flags hold at most ${FLAG_CAPACITY}.`)
    if (!/^[A-Z0-9:_]+$/.test(flag)) errors.push(`${slot} may only use A-Z, 0-9, ':' and '_' (ZZT-OOP could never name it).`)
    else if (/^[0-9]/.test(flag)) errors.push(`${slot} starts with a digit, so ZZT-OOP reads it as an empty word and can never name it.`)
    if (seen.has(flag)) errors.push(`${slot} is already set in an earlier slot.`)
    seen.add(flag)
    if (CONDITION_WORDS.has(flag)) warnings.push(`${slot}: #if reads ${flag} as a condition, so this flag can never be tested.`)
    if (flag === 'SECRET') warnings.push(`${slot}: the SECRET flag makes ZZT's built-in editor refuse to open this world.`)
  })
  if (errors.length > 0) return { ok: false, errors }
  const next = Array.from({ length: MAX_FLAG }, (_, i) => values[i] ?? '')
  const same = next.every((f, i) => f === world.info.flags[i])
  return { ok: true, world: same ? world : { ...world, info: { ...world.info, flags: next } }, warnings }
}
