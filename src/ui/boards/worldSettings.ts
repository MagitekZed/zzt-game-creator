/**
 * World settings draft (UI-SPEC §12): the dialog edits a draft and saves it
 * as ONE undoable change ("Edit world settings"). The rules come from core:
 * setWorldName (1–8 of A–Z 0–9 '-', W-NAME-3 official names), setStartBoard
 * (W-HDR-2), setFlags (O-FLAG-2/3, SECRET); inventory values are int16.
 */

import { KEY_NAMES, MAX_FLAG } from '../../core/model'
import type { World } from '../../core/model'
import { bstrToUnicode } from '../../core/cp437'
import { setFlags, setStartBoard, setWorldName } from '../../core/ops'
import { findReferences } from '../../core/oop'

export const INT16_MIN = -32768
export const INT16_MAX = 32767

export type InventoryField = 'health' | 'ammo' | 'gems' | 'torches' | 'score'
export const INVENTORY_FIELDS: readonly InventoryField[] = ['health', 'ammo', 'gems', 'torches', 'score']

export interface WorldDraft {
  /** Upper-case world name as typed ('' = none yet). */
  readonly name: string
  readonly startBoard: number
  readonly health: number
  readonly ammo: number
  readonly gems: number
  readonly torches: number
  readonly score: number
  /** Keys[1..7] held at start, KEY_NAMES order. */
  readonly keys: readonly boolean[]
  /** 10 flag slots ('' = empty). */
  readonly flags: readonly string[]
  readonly torchTicks: number
  readonly energizerTicks: number
}

export function draftFromWorld(world: World): WorldDraft {
  const i = world.info
  return {
    name: bstrToUnicode(i.name),
    startBoard: i.currentBoard,
    health: i.health,
    ammo: i.ammo,
    gems: i.gems,
    torches: i.torches,
    score: i.score,
    keys: KEY_NAMES.map((_, k) => (i.keys[k] ?? 0) !== 0),
    flags: Array.from({ length: MAX_FLAG }, (_, k) => bstrToUnicode(i.flags[k] ?? '')),
    torchTicks: i.torchTicks,
    energizerTicks: i.energizerTicks,
  }
}

export function draftsEqual(a: WorldDraft, b: WorldDraft): boolean {
  return (
    a.name === b.name &&
    a.startBoard === b.startBoard &&
    INVENTORY_FIELDS.every((f) => a[f] === b[f]) &&
    a.keys.every((k, i) => k === b.keys[i]) &&
    a.flags.every((f, i) => f === b.flags[i]) &&
    a.torchTicks === b.torchTicks &&
    a.energizerTicks === b.energizerTicks
  )
}

export interface DraftCheck {
  readonly ok: boolean
  readonly nameError?: string
  readonly nameWarning?: string
  readonly startError?: string
  readonly startWarning?: string
  /** Per flag slot. */
  readonly flagErrors: readonly (string | undefined)[]
  readonly flagWarnings: readonly (string | undefined)[]
  readonly otherErrors: readonly string[]
  /** Per inventory field. */
  readonly inventoryWarnings: Readonly<Partial<Record<InventoryField, string>>>
  readonly torchWarning?: string
  readonly energizerWarning?: string
}

/** Splits core flag messages ('Flag 3 "X" …') onto their slots. */
function bySlot(messages: readonly string[]): { slots: (string | undefined)[]; rest: string[] } {
  const slots: (string | undefined)[] = Array.from({ length: MAX_FLAG }, () => undefined)
  const rest: string[] = []
  for (const m of messages) {
    const hit = /^Flag (\d+) "[^"]*"(?::)?\s*(.*)$/.exec(m)
    const slot = hit ? Number(hit[1]) - 1 : -1
    if (slot >= 0 && slot < MAX_FLAG) {
      const text = (hit?.[2] ?? m).replace(/^is /, 'This flag is ')
      slots[slot] ??= capitalise(text)
    } else rest.push(m)
  }
  return { slots, rest }
}

function capitalise(s: string): string {
  return s.length ? s[0].toUpperCase() + s.slice(1) : s
}

/** Validates a draft against the world it will be applied to (core rules). */
export function checkDraft(world: World, d: WorldDraft): DraftCheck {
  const originalName = bstrToUnicode(world.info.name)
  let nameError: string | undefined
  let nameWarning: string | undefined
  if (d.name === '' && originalName === '') {
    nameWarning = 'ZZT reloads a world by its name. Give it one before you save it to a file.'
  } else if (d.name === '') {
    nameError = "The world name can't be empty: ZZT finds the world's file by this name."
  } else {
    const r = setWorldName(world, d.name)
    if (!r.ok) nameError = r.errors[0]
    else nameWarning = r.warnings[0]
  }

  let startError: string | undefined
  let startWarning: string | undefined
  const st = setStartBoard(world, d.startBoard)
  if (!st.ok) startError = st.errors[0]
  else if (d.startBoard === 0) startWarning = 'The world starts on the title screen, so players begin on board 0 (W-HDR-2).'

  const fr = setFlags(world, d.flags)
  const errs = bySlot(fr.ok ? [] : fr.errors)
  const warns = bySlot(fr.ok ? fr.warnings : [])

  const inventoryWarnings: Partial<Record<InventoryField, string>> = {}
  if (d.health <= 0) inventoryWarnings.health = 'With no health the game is over as soon as play starts.'
  for (const f of INVENTORY_FIELDS) {
    if (f !== 'health' && d[f] < 0) inventoryWarnings[f] = 'ZZT accepts negative amounts, but the sidebar shows them as odd numbers and #take can never succeed.'
  }
  const torchWarning = d.torchTicks !== 0 ? 'A torch is already burning when play starts (usually only in saved games).' : undefined
  const energizerWarning = d.energizerTicks !== 0 ? 'The player starts energized (usually only in saved games).' : undefined

  const ok = nameError === undefined && startError === undefined && fr.ok
  return {
    ok,
    nameError,
    nameWarning,
    startError,
    startWarning,
    flagErrors: errs.slots,
    flagWarnings: warns.slots,
    otherErrors: errs.rest,
    inventoryWarnings,
    torchWarning,
    energizerWarning,
  }
}

function clampInt16(n: number): number {
  return Math.max(INT16_MIN, Math.min(INT16_MAX, Math.trunc(n)))
}

/**
 * Applies a draft (core setWorldName / setStartBoard / setFlags, then the
 * inventory fields). Returns the same world when nothing changed; throws
 * an Error with the first problem when the draft is invalid.
 */
export function applyDraft(world: World, d: WorldDraft): World {
  let next = world
  const originalName = bstrToUnicode(world.info.name)
  if (d.name !== originalName) {
    const r = setWorldName(next, d.name)
    if (!r.ok) throw new Error(r.errors[0])
    next = r.world
  }
  const st = setStartBoard(next, d.startBoard)
  if (!st.ok) throw new Error(st.errors[0])
  next = st.world
  const fl = setFlags(next, d.flags)
  if (!fl.ok) throw new Error(fl.errors[0])
  next = fl.world
  const info = next.info
  const keys = KEY_NAMES.map((_, k) => {
    const raw = info.keys[k] ?? 0
    return d.keys[k] ? (raw !== 0 ? raw : 1) : 0
  })
  const patch = {
    health: clampInt16(d.health),
    ammo: clampInt16(d.ammo),
    gems: clampInt16(d.gems),
    torches: clampInt16(d.torches),
    score: clampInt16(d.score),
    torchTicks: clampInt16(d.torchTicks),
    energizerTicks: clampInt16(d.energizerTicks),
  }
  const same =
    (Object.keys(patch) as (keyof typeof patch)[]).every((k) => info[k] === patch[k]) && keys.every((v, k) => v === (info.keys[k] ?? 0))
  if (same) return next
  return { ...next, info: { ...info, ...patch, keys } }
}

export interface FlagUse {
  readonly name: string
  readonly uses: number
  readonly preset: boolean
  readonly set: boolean
  readonly cleared: boolean
  readonly tested: boolean
  readonly sites: ReadonlyArray<{ readonly boardIndex: number; readonly statIndex: number; readonly line: number; readonly use: 'set' | 'clear' | 'test' }>
}

/** Every flag the world's code uses or presets (core findReferences), most used first. */
export function flagUsage(world: World): FlagUse[] {
  let refs: ReturnType<typeof findReferences>
  try {
    refs = findReferences(world, 0)
  } catch {
    return []
  }
  const out: FlagUse[] = []
  for (const f of refs.flags.values()) {
    out.push({
      name: f.name,
      uses: f.sites.length,
      preset: f.preset,
      set: f.set,
      cleared: f.cleared,
      tested: f.tested,
      sites: f.sites.map((s) => ({ boardIndex: s.boardIndex, statIndex: s.statIndex, line: s.line, use: s.use })),
    })
  }
  return out.sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name))
}

/** Distinct flags (code + draft presets): more than 10 at once silently replace the 10th (O-FLAG-1). */
export function distinctFlagCount(usage: readonly FlagUse[], draftFlags: readonly string[]): number {
  const names = new Set(usage.filter((u) => u.set || u.preset).map((u) => u.name))
  for (const f of draftFlags) if (f !== '') names.add(f)
  return names.size
}

/** Prefs memory profile id → core MEMORY_PROFILES id. */
export const PROFILE_IDS: Readonly<Record<'dos622' | 'himem' | 'dosbox' | 'zeta', string>> = {
  dos622: 'msdos',
  himem: 'msdos-emm',
  dosbox: 'dosbox',
  zeta: 'zeta',
}
