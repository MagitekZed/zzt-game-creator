/**
 * Identity keys of editor metadata (BUILD-PLAN §7.3 "Stat tracking"): ignored
 * finding IDs (doc.meta.ignoredDiagnostics) and "Ignore on this line" keys
 * (doc.meta.suppressions) that are about a stat or a program name it by its
 * identity (state/identity.ts), never by its index or cell:
 *
 * | Entry                                   | Form                         |
 * |-----------------------------------------|------------------------------|
 * | lint finding (Problems ID)              | `o|RULE|p<pid>|<lineHash>[#n]` |
 * | "Ignore on this line"                   | `oop:p<pid>:RULE:<lineHash>`  |
 * | validator finding, program rule (O-*)   | `v|RULE|sev|p<pid>[#n]`       |
 * | validator finding, stat rule (S-*, P-PASS-*, and E-SPEC / E-ID-2 / B-SIZE-2 at a stat) | `v|RULE|sev|s<sid>[#n]` |
 * | validator finding, board rule (B-SIZE-1) | `v|RULE|sev|board|-|-,-[#n]` |
 * | any other validator finding (cell, player, world) | positional: `v|RULE|sev|board|stat|x,y[|shape][#n]`, the stat only for the player (0) |
 *
 * Why per family: program rules are about program bytes, which move between
 * stats with the code (bind groups); stat rules describe one stat's own record
 * (step, cycle, links, bind, Under, passage destination; a placed star or
 * bullet, a stat on element 46, a duplicator copying code), which the
 * author's judgement belongs to wherever the stat goes; B-SIZE-1 is about the
 * board (its stat and cell only point at the largest program); tile, world
 * and player findings have no identity beyond their position (the player is
 * never renumbered and its cell is part of what S-PLR checks). A positional
 * ID never holds a stat index >= 1: nothing renumbers it when stats are
 * reordered or removed (vp0-2). Positional IDs keep following board
 * renumbering (indexMap.remapMeta, historyMeta.mergeMeta); identity keys
 * pass through those untouched (their board field is not a number).
 *
 * World changes never rewrite these keys. An entry whose identity is not in
 * the world is "parked" (computed, parked.ts) until undo, redo or a paste
 * brings that same stat or program back; it never attaches to another one,
 * even one with identical bytes.
 *
 * A stat without identity (pure calls on id-less worlds in tests, derived
 * worlds) gets the positional form, so every pure function still works.
 *
 * `migrateLegacyKeys` converts keys stored before identities existed, exactly,
 * by position against the world they were stored with. Pure.
 */

import type { Board, World } from '../../core/model'
import { IDENTITY_TOKEN, locateProgram, locateStat, mintId, programIdAt, statIdAt } from '../identity'
import type { EditorMeta } from '../types'

// ---------------------------------------------------------------------------
// Rule scopes
// ---------------------------------------------------------------------------

export type RuleScope = 'program' | 'stat' | 'board' | 'position'

/**
 * Validator rule families (by ID prefix, first match) and what their
 * findings are about. A finding only gets an identity ID when it names a
 * stat >= 1 (S-PLR-* on the player, S-CNT-* and O-FLAG-* without a stat, and
 * E-SPEC / B-SIZE-2 findings about a tile or the whole board stay
 * positional by that test).
 */
export const RULE_SCOPES: readonly (readonly [prefix: string, scope: RuleScope])[] = Object.freeze([
  ['O-', 'program'],
  ['S-', 'stat'],
  ['P-PASS-', 'stat'],
  ['P-EXIT-', 'position'],
  // At a stat: a placed star / bullet (E-SPEC), a stat standing on element 46 (E-ID-2), a duplicator copying code (B-SIZE-2).
  ['E-SPEC', 'stat'],
  ['E-ID-2', 'stat'],
  ['B-SIZE-2', 'stat'],
  // The board is too big; its stat and cell only point at the largest program.
  ['B-SIZE-1', 'board'],
  ['B-', 'position'],
  ['E-', 'position'],
  ['R-', 'position'],
  ['W-', 'position'],
] as const)

/** The scope of a validator rule ('position' for anything unknown). */
export function ruleScope(rule: string): RuleScope {
  for (const [prefix, scope] of RULE_SCOPES) if (rule.startsWith(prefix)) return scope
  return 'position'
}

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

/** `s<sid>` / `p<pid>`: the field that names a stat or a program in a key. */
export function statField(sid: string): string {
  return `s${sid}`
}

export function programField(pid: string): string {
  return `p${pid}`
}

/** A key field naming an identity, or null. */
export function parseIdentityField(field: string | undefined): { readonly kind: 's' | 'p'; readonly id: string } | null {
  if (field === undefined || field.length < 2) return null
  const kind = field[0]
  if (kind !== 's' && kind !== 'p') return null
  const id = field.slice(1)
  return IDENTITY_TOKEN.test(id) ? { kind, id } : null
}

/** A `#n` batch suffix split off a field. */
function splitSuffix(field: string): { readonly base: string; readonly suffix: string } {
  const m = /#\d+$/.exec(field)
  return m ? { base: field.slice(0, m.index), suffix: m[0] } : { base: field, suffix: '' }
}

/**
 * The identity field an entry names (`s<id>` or `p<pid>`), or null for
 * positional entries: `o|RULE|p…|hash`, `v|RULE|sev|s…|p…`, `oop:p…:RULE:hash`.
 */
export function entryIdentity(key: string): string | null {
  if (key.startsWith('o|')) {
    const parts = key.split('|')
    return parts.length === 4 && parseIdentityField(parts[2]) ? (parts[2] as string) : null
  }
  if (key.startsWith('v|')) {
    const parts = key.split('|')
    if (parts.length !== 4) return null
    const f = splitSuffix(parts[3] as string).base
    return parseIdentityField(f) ? f : null
  }
  if (key.startsWith('oop:')) {
    const parts = key.split(':')
    return parts.length === 4 && parseIdentityField(parts[1]) ? (parts[1] as string) : null
  }
  return null
}

/** True when the identity field (`s…` / `p…`) is in `world`. */
export function identityPresent(world: World, field: string): boolean {
  const p = parseIdentityField(field)
  if (!p) return false
  return p.kind === 's' ? locateStat(world, p.id) !== null : locateProgram(world, p.id) !== null
}

/** True for an identity entry whose stat or program is not in `world` (parked; parked.ts lists them). */
export function isParkedEntry(key: string, world: World): boolean {
  const f = entryIdentity(key)
  return f !== null && !identityPresent(world, f)
}

/** `key` with its identity field replaced through `map` (Duplicate board › "Copy ignores"); null when it names none of `map`'s. */
export function withEntryIdentity(key: string, map: ReadonlyMap<string, string>): string | null {
  const f = entryIdentity(key)
  const to = f === null ? undefined : map.get(f)
  if (f === null || to === undefined) return null
  if (key.startsWith('oop:')) {
    const parts = key.split(':')
    parts[1] = to
    return parts.join(':')
  }
  const parts = key.split('|')
  const at = key.startsWith('o|') ? 2 : 3
  parts[at] = to + splitSuffix(parts[at] as string).suffix
  return parts.join('|')
}

/**
 * The identity fields of a board's stats and programs, mapped to those of a
 * copy of it (`copy`: the same stats in the same order, with their own
 * identities): Duplicate board › "Copy ignores".
 */
export function boardIdentityMap(source: Board, copy: Board): Map<string, string> {
  const out = new Map<string, string>()
  const n = Math.min(source.stats.length, copy.stats.length)
  for (let j = 1; j < n; j++) {
    const a = source.stats[j]
    const b = copy.stats[j]
    if (!a || !b) continue
    if (a.id !== undefined && b.id !== undefined) out.set(statField(a.id), statField(b.id))
    if (a.pid !== undefined && b.pid !== undefined) out.set(programField(a.pid), programField(b.pid))
  }
  return out
}

/** The entries of `meta` about `map`'s identities, renamed through it (new entries only). */
export function copiedEntries(meta: Pick<EditorMeta, 'ignoredDiagnostics' | 'suppressions'>, map: ReadonlyMap<string, string>): { ignoredDiagnostics: string[]; suppressions: string[] } {
  const pick = (list: readonly string[]): string[] => {
    const out: string[] = []
    for (const k of list) {
      const n = withEntryIdentity(k, map)
      if (n !== null && !list.includes(n) && !out.includes(n)) out.push(n)
    }
    return out
  }
  return { ignoredDiagnostics: pick(meta.ignoredDiagnostics), suppressions: pick(meta.suppressions) }
}

// ---------------------------------------------------------------------------
// Migration of keys stored before identities (Stage 5 and earlier)
// ---------------------------------------------------------------------------

const DIGITS = /^\d+$/

function cellOf(world: World, b: number, s: number): string | null {
  const st = world.boards[b]?.stats[s]
  return st ? `${st.x},${st.y}` : null
}

/**
 * Converts legacy keys to identity keys, exactly, by position against
 * `world` (the world they were stored with; its identities already minted):
 *
 * - `o|R|b|s|x,y|h[#n]` naming a code owner at (x, y) → `o|R|p<pid>|h[#n]`;
 * - `oop:b:s:R:h` naming a code owner → `oop:p<pid>:R:h`;
 * - `v|R|sev|b|s|x,y…[#n]` of a stat or program rule naming stat s >= 1 at
 *   (x, y) (`-,-`: by index) → `v|R|sev|s<sid>[#n]` / `p<pid>[#n]`;
 * - a board rule (B-SIZE-1) → `v|R|sev|b|-|-,-[#n]`; a positional one naming
 *   stat s >= 1 → `v|R|sev|b|-|x,y…[#n]` (its cell);
 * - the player and world findings stay as they are;
 * - stale keys (the stat is not there) and parked keys (`@x,y~hash[~stat]`)
 *   become orphans: one fresh program / stat identity per legacy owner,
 *   never given to a stat, so they are listed as "no longer in the world"
 *   and can be forgotten (they no longer come back by byte matching).
 *
 * Idempotent; returns `meta` itself when nothing is legacy.
 */
export function migrateLegacyKeys(meta: EditorMeta, world: World): EditorMeta {
  const orphans = new Map<string, string>()
  const orphan = (legacyOwner: string): string => {
    let t = orphans.get(legacyOwner)
    if (t === undefined) orphans.set(legacyOwner, (t = mintId()))
    return t
  }
  const ownerPid = (b: number, s: number, cell: string | null): string | null => {
    const board = world.boards[b]
    const st = board?.stats[s]
    if (!board || !st || s < 1 || st.bindIndex > 0) return null
    if (cell !== null && cellOf(world, b, s) !== cell) return null
    return st.pid ?? null
  }

  const lint = (id: string): string => {
    const parts = id.split('|')
    if (parts.length !== 6 || !DIGITS.test(parts[2] as string)) return id
    const [, rule, b, owner, cell, hash] = parts as [string, string, string, string, string, string]
    if (!owner.startsWith('@') && DIGITS.test(owner)) {
      const pid = ownerPid(Number(b), Number(owner), cell)
      if (pid !== null) return `o|${rule}|${programField(pid)}|${hash}`
    }
    return `o|${rule}|${programField(orphan(`${b}|${owner}`))}|${hash}`
  }

  const validator = (id: string): string => {
    const parts = id.split('|')
    if (parts.length < 6 || !DIGITS.test(parts[3] as string)) return id
    const rule = parts[1] as string
    const scope = ruleScope(rule)
    const statPart = parts[4] as string
    if (scope === 'board') return `v|${rule}|${parts[2]}|${parts[3]}|-|-,-${splitSuffix(parts[parts.length - 1] as string).suffix}`
    if (!DIGITS.test(statPart) || Number(statPart) < 1) return id
    if (scope === 'position') {
      // A positional ID no longer names a stat index (nothing renumbers it): the cell.
      parts[4] = '-'
      return parts.join('|')
    }
    const last = parts.length - 1
    const { base: lastBase, suffix } = splitSuffix(parts[last] as string)
    const cell = last === 5 ? lastBase : (parts[5] as string)
    const b = Number(parts[3])
    const s = Number(statPart)
    const board = world.boards[b]
    const here = cell === '-,-' ? board?.stats[s] !== undefined : cellOf(world, b, s) === cell
    const token = here ? (scope === 'stat' ? statIdAt(board, s) : programIdAt(board, s)) : undefined
    const kind = scope === 'stat' ? 's' : 'p'
    const field = token !== undefined ? `${kind}${token}` : `${kind}${orphan(`${b}|${s}|${kind}`)}`
    return `v|${rule}|${parts[2]}|${field}${suffix}`
  }

  const suppression = (key: string): string => {
    const parts = key.split(':')
    if (parts.length !== 5 || !DIGITS.test(parts[1] as string)) return key
    const [, b, owner, rule, hash] = parts as [string, string, string, string, string]
    if (!owner.startsWith('@') && DIGITS.test(owner)) {
      const pid = ownerPid(Number(b), Number(owner), null)
      if (pid !== null) return `oop:${programField(pid)}:${rule}:${hash}`
    }
    return `oop:${programField(orphan(`${b}|${owner}`))}:${rule}:${hash}`
  }

  const migrate = (list: readonly string[], one: (k: string) => string): readonly string[] => {
    let changed = false
    const out: string[] = []
    for (const k of list) {
      const n = one(k)
      if (n !== k) changed = true
      if (out.includes(n)) changed = true
      else out.push(n)
    }
    return changed ? out : list
  }

  const ignoredDiagnostics = migrate(meta.ignoredDiagnostics, (id) => (id.startsWith('o|') ? lint(id) : id.startsWith('v|') ? validator(id) : id))
  const suppressions = migrate(meta.suppressions, (k) => (k.startsWith('oop:') ? suppression(k) : k))
  if (ignoredDiagnostics === meta.ignoredDiagnostics && suppressions === meta.suppressions) return meta
  return { ...meta, ignoredDiagnostics, suppressions }
}
