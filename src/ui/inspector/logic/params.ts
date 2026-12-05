/**
 * Element parameter descriptors for the per-element editors (UI-SPEC §10.2).
 *
 * The ZZT prompt names (Param1Name, Param2Name, ParamDirName, …) come from
 * src/core/elements; this module adds the plain-language labels, slider end
 * labels (the ';SF' / ';FS' prompt suffixes) and one-line explanations of
 * what the engine does with each value.
 */

import { E, getElement } from '../../../core/elements'
import type { DirectionName } from './format'

/** Slider range of ZZT's editor: stored 0..8, shown as 1..9 (EDITOR.PAS SidebarPromptSlider). */
export const SLIDER_MAX = 8

/** ZZT prompt text without the ';SF'/';FS' suffix and trailing '?': 'Duplication rate'. */
export function promptLabel(prompt: string): string {
  return prompt.replace(/;(SF|FS)$/, '').replace(/\?$/, '').trim()
}

/** Slider end labels from the prompt suffix (§10.2): ';SF' Slow…Fast, ';FS' Fast…Slow, else 1…9. */
export function sliderEnds(prompt: string): readonly [string, string] {
  if (prompt.endsWith(';SF')) return ['Slow', 'Fast']
  if (prompt.endsWith(';FS')) return ['Fast', 'Slow']
  return ['1', '9']
}

export type SliderField = 'p1' | 'p2'

export interface SliderSpec {
  readonly kind: 'slider'
  readonly field: SliderField
  /** Plain label (§10.2 table). */
  readonly label: string
  /** ZZT's prompt (exact, from core elements). */
  readonly prompt: string
  readonly ends: readonly [string, string]
  /** One-line explanation for the current stored value. */
  readonly help: (stored: number) => string
  /** Firing rate lives in P2 bits 0–6; bit 7 is the bullet type. */
  readonly mask?: 0x7f
}

export interface DirectionSpec {
  readonly kind: 'direction'
  readonly label: string
  readonly prompt: string
  readonly allowIdle: boolean
  /** "Pushes north" etc. */
  readonly meaning: (dir: DirectionName | null) => string
}

export interface BulletTypeSpec {
  readonly kind: 'bulletType'
  readonly label: string
  readonly prompt: string
}

export type ParamSpec = SliderSpec | DirectionSpec | BulletTypeSpec

function shown(stored: number): number {
  return stored + 1
}

function slider(element: number, field: SliderField, label: string, help: (stored: number) => string, mask?: 0x7f): SliderSpec {
  const def = getElement(element)
  const prompt = field === 'p1' ? def.param1Name : def.param2Name
  return { kind: 'slider', field, label, prompt, ends: sliderEnds(prompt), help, ...(mask ? { mask } : {}) }
}

const intelligence = (what: string) => (v: number) =>
  v > SLIDER_MAX ? `Custom value ${v}: outside the 1–9 range of ZZT's editor.` : `${shown(v)} of 9. Higher = ${what}.`

/**
 * Duplicator rate (P2) in game ticks (ELEMENTS.PAS ElementDuplicatorTick): each
 * turn either animates (P1 0→5, five turns) or copies (the sixth, P1 back to 0),
 * and every turn ends with `Cycle := (9 - P2) * 3`. So one copy takes six turns
 * of (9 − rate) × 3 ticks. Rate 9 makes Cycle 0 after the first turn, and
 * GamePlayLoop skips Cycle 0 stats (`if (Cycle <> 0) and …`), so it never acts
 * again. Rates ≥ 10 give a negative Cycle; Pascal's `mod` takes the dividend's
 * sign, so `CurrentTick mod Cycle` still makes it act every |Cycle| ticks.
 */
export function duplicatorRateHelp(v: number): string {
  const cycle = (9 - v) * 3
  if (v <= SLIDER_MAX) return `Copies about once every ${6 * cycle} ticks: it animates for five turns of ${cycle} ticks, then copies on the sixth.`
  if (v === 9) return 'Rate 9: after its first turn ZZT sets its speed to (9 − 9) × 3 = 0, so it freezes and never copies (unless its P1 counter is already 5 or more, which makes that first turn a copy).'
  return `Rate ${v}: ZZT sets its speed to (9 − ${v}) × 3 = ${cycle}. A negative speed still acts every ${-cycle} ticks, so it copies about once every ${-6 * cycle} ticks.`
}

function dirWord(dir: DirectionName | null): string {
  return dir === null ? 'in a custom direction' : dir === 'idle' ? 'nowhere' : dir
}

/** The parameter widgets an element's Behaviour section shows, in ZZT's prompt order (P1 → P2 → bullet type → direction). */
export function paramSpecs(element: number): readonly ParamSpec[] {
  const def = getElement(element)
  switch (element) {
    case E.BEAR:
      return [
        slider(element, 'p1', 'Sensitivity', (v) =>
          v > SLIDER_MAX
            ? `Custom value ${v}: a bear with sensitivity 9 or more never moves.`
            : `Moves toward you when you're within ${SLIDER_MAX - v} rows or columns.`,
        ),
      ]
    case E.RUFFIAN:
      return [
        slider(element, 'p1', 'Intelligence', intelligence('moves toward you more often')),
        slider(element, 'p2', 'Resting time', (v) =>
          v > SLIDER_MAX ? `Custom value ${v}: it never starts moving on its own.` : `${shown(v)} of 9. Higher = rests longer between dashes.`,
        ),
      ]
    case E.LION:
    case E.SHARK:
      return [slider(element, 'p1', 'Intelligence', intelligence('chases you more'))]
    case E.SLIME:
      return [
        slider(element, 'p2', 'Spread speed', (v) =>
          v > SLIDER_MAX ? `Custom value ${v}: spreads very slowly.` : `${shown(v)} of 9. Higher = waits longer before spreading.`,
        ),
      ]
    case E.SPINNING_GUN:
    case E.TIGER:
      // Spinning gun: P1 decides whether a shot aims at you (`Random(9) <= P1`). Tiger: the
      // shot needs you within 2 rows/columns; P1 is the Lion's seek-vs-random move (ElementTigerTick → ElementLionTick).
      return [
        slider(element, 'p1', 'Intelligence', intelligence(element === E.TIGER ? 'chases you more' : 'aims at you more often')),
        slider(element, 'p2', 'Firing rate', (v) => (v > SLIDER_MAX ? `Custom value ${v}: fires very often.` : `${shown(v)} of 9. Higher = shoots more often.`), 0x7f),
        { kind: 'bulletType', label: 'Fires', prompt: def.paramBulletTypeName },
      ]
    case E.CENTIPEDE_HEAD:
      return [
        slider(element, 'p1', 'Intelligence', intelligence('heads toward you more')),
        slider(element, 'p2', 'Deviance', (v) => (v > SLIDER_MAX ? `Custom value ${v}.` : `${shown(v)} of 9. Higher = more random turns.`)),
      ]
    case E.DUPLICATOR:
      return [
        slider(element, 'p2', 'Speed', duplicatorRateHelp),
        {
          kind: 'direction',
          label: 'Copies from',
          prompt: def.paramDirName,
          allowIdle: false,
          meaning: (d) =>
            d === null || d === 'idle'
              ? 'With no direction a duplicator copies onto itself and always fails.'
              : `Copies the tile to the ${d} and places the copy to the ${OPPOSITE_WORD[d]}.`,
        },
      ]
    case E.BLINK_WALL:
      return [
        slider(element, 'p1', 'Start delay', (v) => `${shown(v)} of 9. Waits longer before its first ray.`),
        slider(element, 'p2', 'Period', (v) => `${shown(v)} of 9. Higher = the ray stays on and off longer.`),
        { kind: 'direction', label: 'Fires', prompt: def.paramDirName, allowIdle: false, meaning: (d) => `Fires ${dirWord(d)}.` },
      ]
    case E.TRANSPORTER:
      return [
        {
          kind: 'direction',
          label: 'Direction',
          prompt: def.paramDirName,
          allowIdle: false,
          meaning: (d) => (d === null || d === 'idle' ? 'With no direction it never transports.' : `Sends things that move ${d} into it onward.`),
        },
      ]
    case E.PUSHER:
      return [
        {
          kind: 'direction',
          label: 'Pushes',
          prompt: def.paramDirName,
          allowIdle: false,
          meaning: (d) => (d === null || d === 'idle' ? 'A pusher with no direction does nothing.' : `Pushes ${d}.`),
        },
      ]
    case E.STAR:
    case E.BULLET:
      return [{ kind: 'direction', label: 'Direction', prompt: '', allowIdle: false, meaning: (d) => `Flies ${dirWord(d)}.` }]
    default:
      return []
  }
}

const OPPOSITE_WORD: Readonly<Record<Exclude<DirectionName, 'idle'>, string>> = { north: 'south', south: 'north', west: 'east', east: 'west' }

/** Object walk direction (Advanced; idle allowed). */
export const WALK_DIRECTION: DirectionSpec = Object.freeze({
  kind: 'direction',
  label: 'Walk direction',
  prompt: '',
  allowIdle: true,
  meaning: (d: DirectionName | null) => (d === 'idle' ? 'Stands still until #walk.' : `Walks ${dirWord(d)} from the start.`),
})

/** Read a slider's shown value from the stored byte (firing rate uses bits 0–6). */
export function sliderStored(spec: SliderSpec, raw: number): number {
  return spec.mask ? raw & spec.mask : raw
}

/** Write a slider value back into its byte (keeping bit 7 for the firing rate). */
export function sliderWrite(spec: SliderSpec, raw: number, value: number): number {
  return spec.mask ? (raw & ~spec.mask & 0xff) | (value & spec.mask) : value & 0xff
}

/** Short one-liners shown under the element name for elements without parameters. */
export function elementNote(element: number, boardIndex: number): string | null {
  switch (element) {
    case E.PLAYER:
      return boardIndex === 0
        ? 'On the title screen stat 0 is the Monitor: it reads the menu keys (P to play, W to pick a world…). Keep its speed at 1.'
        : "This is the player. ZZT gives it its white-on-blue colour when play starts. Its speed must stay 1."
    case E.SCROLL:
      return 'Scrolls change colour in play and vanish after reading.'
    case E.BOMB:
      return 'The player lights a bomb by touching it; it explodes a few ticks later.'
    case E.CONVEYOR_CW:
    case E.CONVEYOR_CCW:
      return 'Turns the tiles around it each time it acts; only its speed can be set.'
    case E.CENTIPEDE_SEGMENT:
      return 'Becomes a head if no head reaches it.'
    case E.STAR:
      return 'Thrown stars chase the player and die when their lifetime runs out.'
    case E.BULLET:
      return 'Normally created by shooting; a placed bullet flies until it hits something.'
    case E.SLIME:
      return 'Slime spreads into empty tiles and turns into breakable walls when touched.'
    case E.OBJECT:
      return null
    default:
      return null
  }
}
