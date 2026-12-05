/**
 * Pure helpers for the playtest UI (no React, no DOM): emulator scaling,
 * the overlay's title and status texts, cheat-sheet key captions, Play
 * with… form parsing and the cursor-start check. Unit-tested in node.
 */

import type { World } from '../../core/model'
import { KEY_NAMES, inBoard, tileIndex } from '../../core/model'
import { bstrToUnicode } from '../../core/cp437'
import { getElement } from '../../core/elements'
import { setFlags } from '../../core/ops'
import { worldFlagIndex } from '../../core/oop'
import type { PlaytestOrigin, PlaytestState } from '../../state/slices/playtest'
import type { RootState } from '../../state/store'
import type { PlaytestOverrides } from '../../state/types'

// ---------------------------------------------------------------------------
// Emulator scale (§17.2: 640×350 at the largest device-integer scale that fits)
// ---------------------------------------------------------------------------

export const EMULATOR_WIDTH = 640
export const EMULATOR_HEIGHT = 350

export type EmulatorZoom = '1x' | '2x' | 'fit'

/** Largest integer device scale whose CSS size fits (at least 1). */
export function fitDeviceScale(availW: number, availH: number, dpr: number): number {
  if (!(availW > 0) || !(availH > 0) || !(dpr > 0)) return 1
  return Math.max(1, Math.floor(Math.min((availW * dpr) / EMULATOR_WIDTH, (availH * dpr) / EMULATOR_HEIGHT)))
}

/** Device scale for a zoom choice: 1× and 2× are the integer device scales nearest CSS 1 and 2, capped at Fit. */
export function deviceScaleFor(zoom: EmulatorZoom, availW: number, availH: number, dpr: number): number {
  const fit = fitDeviceScale(availW, availH, dpr)
  if (zoom === 'fit') return fit
  const want = Math.max(1, Math.round((zoom === '1x' ? 1 : 2) * dpr))
  return Math.min(want, fit)
}

/** Whether a fixed zoom fits without being capped. */
export function zoomFits(zoom: EmulatorZoom, availW: number, availH: number, dpr: number): boolean {
  if (zoom === 'fit') return true
  return Math.max(1, Math.round((zoom === '1x' ? 1 : 2) * dpr)) <= fitDeviceScale(availW, availH, dpr)
}

/** CSS size of the emulator at a device scale. */
export function emulatorCssSize(deviceScale: number, dpr: number): { width: number; height: number } {
  const d = dpr > 0 ? dpr : 1
  return { width: (EMULATOR_WIDTH * deviceScale) / d, height: (EMULATOR_HEIGHT * deviceScale) / d }
}

// ---------------------------------------------------------------------------
// Titles
// ---------------------------------------------------------------------------

/** The world's display name: the file stem, else the header Name, else "Untitled". */
export function worldDisplayName(s: Pick<RootState, 'doc'>): string {
  const file = s.doc.meta.origin.fileName
  if (file) return file.replace(/\.[^.]*$/, '').toUpperCase()
  const name = bstrToUnicode(s.doc.world.info.name).trim()
  return name !== '' ? name.toUpperCase() : 'Untitled'
}

export function boardTitle(world: World, boardIndex: number): string {
  const b = world.boards[boardIndex]
  if (b === undefined) return `Board ${boardIndex}`
  const t = bstrToUnicode(b.title).trim()
  return t !== '' ? t : boardIndex === 0 ? 'Title screen' : 'Untitled board'
}

/** "from 3 Dungeon entrance · (12, 7)" / "from the start (1 Forest)". */
export function originText(world: World, origin: PlaytestOrigin): string {
  const board = `${origin.boardIndex} ${boardTitle(world, origin.boardIndex)}`
  if (origin.kind === 'world') return `world start · ${board}`
  if (origin.kind === 'cursor' && origin.x !== undefined && origin.y !== undefined) return `from ${board} · (${origin.x}, ${origin.y})`
  return `from ${board}`
}

const OVERRIDE_LABELS: ReadonlyArray<[keyof PlaytestOverrides, string]> = [
  ['health', 'health'],
  ['ammo', 'ammo'],
  ['gems', 'gems'],
  ['torches', 'torches'],
  ['score', 'score'],
]

/** One-line description of the overrides ("health 200, ammo 50, keys: Blue, flags: DOOR"), '' when none. */
export function describeOverrides(o: PlaytestOverrides): string {
  const parts: string[] = []
  for (const [k, label] of OVERRIDE_LABELS) {
    const v = o[k]
    if (typeof v === 'number') parts.push(`${label} ${v}`)
  }
  if (o.keys !== undefined) {
    const held = KEY_NAMES.filter((_, i) => o.keys?.[i] === true)
    parts.push(held.length === 0 ? 'no keys' : `keys: ${held.join(', ')}`)
  }
  if (o.flags !== undefined) parts.push(o.flags.length === 0 ? 'no flags' : `flags: ${o.flags.join(', ')}`)
  return parts.join(', ')
}

// ---------------------------------------------------------------------------
// Status chip (§17.2 boot steps)
// ---------------------------------------------------------------------------

export type StatusTone = 'busy' | 'ok' | 'attention' | 'error'

export interface StatusChipModel {
  readonly label: string
  readonly tone: StatusTone
  /** Countdown to the auto-P press, ms (progress ring), when counting down. */
  readonly countdownMs?: number
}

function seconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)} s`
}

export function statusChip(pt: Pick<PlaytestState, 'status' | 'step' | 'confirmed' | 'origin' | 'stopping' | 'options'>): StatusChipModel {
  if (pt.stopping) return { label: 'Returning to the editor…', tone: 'busy' }
  if (pt.status === 'error') return { label: "ZZT couldn't start", tone: 'error' }
  switch (pt.step) {
    case 'build':
      return { label: 'Building test copy…', tone: 'busy' }
    case 'start':
      return { label: 'Starting ZZT…', tone: 'busy' }
    case 'pressP':
      return { label: `Pressing P in ${seconds(pt.options.delayMs)}`, tone: 'busy', countdownMs: Math.max(0, pt.options.delayMs) }
    case 'title':
      return { label: 'Title screen · press P to play', tone: 'attention' }
    case 'playing': {
      const from = pt.origin ? ` · from board ${pt.origin.boardIndex}` : ''
      if (pt.confirmed === false) return { label: `P pressed${from} · not confirmed`, tone: 'attention' }
      return { label: `Playing${from}`, tone: 'ok' }
    }
    default:
      return { label: 'Starting ZZT…', tone: 'busy' }
  }
}

// ---------------------------------------------------------------------------
// Cheat sheet key captions (from src/playtest/keys.ts labels)
// ---------------------------------------------------------------------------

export interface KeyCaption {
  /** Alternatives, each a chord of keycaps: 'Q / Esc' → [['Q'], ['Esc']]. */
  readonly chords: readonly (readonly string[])[]
  /** Parenthesised extra, e.g. 'or 8 4 6 2'. */
  readonly extra?: string
}

/** Splits a keys.ts label ('Shift + Arrows', 'Q / Esc', 'Arrows (or 8 4 6 2)') into keycaps. */
export function keyCaption(label: string): KeyCaption {
  const m = /^(.*?)\s*\((.*)\)\s*$/.exec(label)
  const main = m ? m[1] : label
  const chords = main
    .split(' / ')
    .map((alt) => alt.split(' + ').map((k) => k.trim()).filter((k) => k !== ''))
    .filter((c) => c.length > 0)
  return m ? { chords, extra: m[2] } : { chords }
}

// ---------------------------------------------------------------------------
// Play with… form
// ---------------------------------------------------------------------------

export const INT16_MIN = -32768
export const INT16_MAX = 32767

export type ParsedCount = { readonly ok: true; readonly value: number | undefined } | { readonly ok: false; readonly error: string }

/** A counter field: blank = world default; otherwise a whole number in the header's 16-bit range. */
export function parseCount(text: string): ParsedCount {
  const t = text.trim()
  if (t === '') return { ok: true, value: undefined }
  if (!/^[-+]?\d+$/.test(t)) return { ok: false, error: 'Enter a whole number, or leave it blank for the world value.' }
  const v = Number(t)
  if (v < INT16_MIN || v > INT16_MAX) return { ok: false, error: `ZZT stores this as a number from ${INT16_MIN} to ${INT16_MAX}.` }
  return { ok: true, value: v }
}

/** Every flag the world sets, clears, tests or presets, sorted (Play with… flag chips). */
export function worldFlagNames(world: World): string[] {
  const index = worldFlagIndex(world)
  const names = new Set<string>()
  for (const f of index.preset) names.add(bstrToUnicode(f))
  for (const f of index.sites.keys()) if (f !== '') names.add(f)
  return [...names].sort()
}

/** The world's preset flags (header Flags), in slot order. */
export function presetFlags(world: World): string[] {
  return world.info.flags.filter((f) => f !== '').map((f) => bstrToUnicode(f))
}

/** Checks one free-entry flag name with core's rules (ops.setFlags); returns the upper-cased name or an error. */
export function checkFlagName(world: World, name: string): { ok: true; flag: string } | { ok: false; error: string } {
  const flag = name.trim().toUpperCase()
  if (flag === '') return { ok: false, error: 'Type a flag name.' }
  const r = setFlags(world, [flag])
  if (!r.ok) return { ok: false, error: r.errors[0]?.replace(/^Flag 1 "[^"]*" /, 'This flag ') ?? 'Not a valid flag name.' }
  return { ok: true, flag }
}

// ---------------------------------------------------------------------------
// Play from cursor (§17.1)
// ---------------------------------------------------------------------------

export interface CursorStartInfo {
  readonly x: number
  readonly y: number
  /** Disabled: the cursor is on the player. */
  readonly onPlayer: boolean
  /** Tooltip when the start would remove a stat (only for this test), or null. */
  readonly warning: string | null
}

/** What "Play from cursor" would do at the current cursor (for the Play menu and Play with…). */
export function cursorStartInfo(s: Pick<RootState, 'doc' | 'editor'>): CursorStartInfo {
  const { x, y } = s.editor.cursor
  const board = s.doc.world.boards[s.editor.boardIndex]
  const player = board?.stats[0]
  const onPlayer = player !== undefined && player.x === x && player.y === y
  let warning: string | null = null
  if (board !== undefined && !onPlayer && inBoard(x, y)) {
    const statIndex = board.stats.findIndex((st, i) => i > 0 && st.x === x && st.y === y)
    if (statIndex > 0) {
      const name = getElement(board.elements[tileIndex(x, y)] as number).displayName.toLowerCase()
      warning = `The ${name} at (${x}, ${y}) is removed for this test only.`
    }
  }
  return { x, y, onPlayer, warning }
}
