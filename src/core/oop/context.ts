/**
 * Board and world context for ZZT-OOP analysis: which program each stat runs,
 * object names, how a send is delivered (OopSend / OopFindLabel /
 * OopIterateStat, OOP.PAS:217-301, 487-515; docs/research/03-zzt-oop.md §10.2),
 * and the flags used across the world (03 §11).
 *
 * Model objects are immutable, so per-board and per-world results are cached
 * in WeakMaps keyed by the Board / World objects.
 */

import type { Board, ByteString, Stat, World } from '../model'
import { resolveCode, tileIndex } from '../model'
import { E } from '../elements'
import { analyzeCode } from './analyze'
import type { OopFlagUse, Program } from './analyze'
import { charAt, findString, programName, ACTIVE_LABEL_PREFIX, ZAPPED_LABEL_PREFIX } from './lexer'

/** Where a program lives. Every field is optional: rules that need missing context are skipped. */
export interface OopContext {
  readonly world?: World
  readonly boardIndex?: number
  /** The stat whose program is being analysed (1..150). */
  readonly statIndex?: number
  /** Overrides the kind; by default a stat on a Scroll tile (element 10) is a scroll, anything else an object. */
  readonly programKind?: 'object' | 'scroll'
}

export function contextBoard(ctx: OopContext | undefined): Board | undefined {
  if (!ctx?.world || ctx.boardIndex === undefined) return undefined
  return ctx.world.boards[ctx.boardIndex]
}

export function contextStat(ctx: OopContext | undefined): Stat | undefined {
  const board = contextBoard(ctx)
  if (!board || ctx?.statIndex === undefined) return undefined
  return board.stats[ctx.statIndex]
}

/** The element under a stat (0 when off-board). */
export function statElement(board: Board, stat: Stat): number {
  const i = tileIndex(stat.x, stat.y)
  return i < 0 ? 0 : (board.elements[i] ?? 0)
}

export function programKindOf(ctx: OopContext | undefined): 'object' | 'scroll' | undefined {
  if (ctx?.programKind) return ctx.programKind
  const board = contextBoard(ctx)
  const stat = contextStat(ctx)
  if (!board || !stat) return undefined
  return statElement(board, stat) === E.SCROLL ? 'scroll' : 'object'
}

/** The stat that owns the code `statIndex` runs (follows #bind chains like model.resolveCode). */
export function codeOwner(board: Board, statIndex: number): number {
  let i = statIndex
  for (let guard = 0; guard <= board.stats.length; guard++) {
    const s = board.stats[i]
    if (!s || s.bindIndex <= 0 || s.bindIndex >= i) return i
    i = s.bindIndex
  }
  return i
}

/** One stat's program on a board. */
export interface BoardProgram {
  readonly statIndex: number
  /** The code it runs (its own or the bound code). */
  readonly code: ByteString
  /** The stat that owns the code. */
  readonly owner: number
  /** The `@` lookup name (§12): null without '@' at byte 0, '' for an empty name. */
  readonly name: string | null
  /** The element under the stat. */
  readonly element: number
  readonly stat: Stat
  /** The analysed program (computed on first use). */
  readonly program: Program
}

class LazyBoardProgram implements BoardProgram {
  private analysed: Program | undefined
  readonly name: string | null
  constructor(
    readonly statIndex: number,
    readonly code: ByteString,
    readonly owner: number,
    readonly element: number,
    readonly stat: Stat,
  ) {
    this.name = programName(code)
  }
  get program(): Program {
    this.analysed ??= analyzeCode(this.code)
    return this.analysed
  }
}

const BOARD_CACHE = new WeakMap<Board, readonly BoardProgram[]>()

/** Code replacement for the stat being edited (and every stat sharing its code). */
export interface CodeOverride {
  readonly statIndex: number
  readonly code: ByteString
}

/**
 * The programs of stats 1..StatCount (index 0 of the result is the player,
 * which never runs code). With `override`, the stat being edited, and every
 * stat bound to the same code, use the override code.
 */
export function boardPrograms(board: Board, override?: CodeOverride): readonly BoardProgram[] {
  if (!override) {
    const cached = BOARD_CACHE.get(board)
    if (cached) return cached
  }
  const overrideOwner = override ? codeOwner(board, override.statIndex) : -1
  const out: BoardProgram[] = []
  board.stats.forEach((stat, i) => {
    const owner = codeOwner(board, i)
    const code = override && owner === overrideOwner ? override.code : resolveCode(board, i)
    out.push(new LazyBoardProgram(i, code, owner, statElement(board, stat), stat))
  })
  if (!override) BOARD_CACHE.set(board, out)
  return out
}

/** Programs for the context's board with the context's live code applied. */
export function contextPrograms(ctx: OopContext | undefined, code: ByteString): readonly BoardProgram[] | undefined {
  const board = contextBoard(ctx)
  if (!board) return undefined
  if (ctx?.statIndex === undefined || !board.stats[ctx.statIndex]) return boardPrograms(board)
  return boardPrograms(board, { statIndex: ctx.statIndex, code })
}

/** A stat that receives a send, and where (offset of the CR before the label, or 0 for RESTART). */
export interface SendRecipient {
  readonly statIndex: number
  readonly position: number
}

export interface SendResolution {
  /** Stats whose code was searched (in order). */
  readonly visited: readonly number[]
  readonly recipients: readonly SendRecipient[]
}

/**
 * Who receives `word` sent by `executor` (OopSend's `while OopFindLabel(...)`
 * loop, OOP.PAS:487-515, 262-301; 03 §10.1-10.2). `word` is used as given:
 * code words are already uppercase; hyperlink words keep their case, so their
 * targets and RESTART are compared case-sensitively exactly like the engine.
 * Locks are not considered (they are run-time state). With `zapped`, labels
 * are searched with the "'" prefix (#restore).
 */
export function resolveSend(
  programs: readonly BoardProgram[],
  executor: number,
  word: ByteString,
  zapped = false,
): SendResolution {
  const visited: number[] = []
  const recipients: SendRecipient[] = []
  const prefix = zapped ? ZAPPED_LABEL_PREFIX : ACTIVE_LABEL_PREFIX
  const colon = word.indexOf(':')
  const findIn = (statIndex: number, label: ByteString): number => {
    if (label === 'RESTART') return 0
    const p = programs[statIndex]
    return p ? findString(p.code, prefix + label) : -1
  }
  if (colon < 0) {
    visited.push(executor)
    const pos = findIn(executor, word)
    if (pos >= 0) recipients.push({ statIndex: executor, position: pos })
    return { visited, recipients }
  }
  const target = word.slice(0, colon).slice(0, 20)
  const label = word.slice(colon + 1).slice(0, 20)
  const statCount = programs.length - 1
  for (let i = 1; i <= statCount; i++) {
    if (!iterates(programs, executor, target, i)) continue
    visited.push(i)
    const pos = findIn(i, label)
    if (pos >= 0) recipients.push({ statIndex: i, position: pos })
  }
  return { visited, recipients }
}

/**
 * `#zap name:label` / `#restore name:label` (OOP.PAS:702-724; 03 §10.7, Q16):
 * the loop re-calls OopFindLabel with the global OopWord, which OopIterateStat
 * has overwritten with the found object's name. So only the first object
 * named `name` that has the label is affected; then, if that object's index
 * is lower than the executor's, the search continues untargeted in the
 * executor for a label named `name` (one more hit at most).
 */
export function namedZapRecipients(
  programs: readonly BoardProgram[],
  executor: number,
  target: ByteString,
  label: ByteString,
  zapped: boolean,
): SendRecipient[] {
  const first = resolveSend(programs, executor, `${target}:${label}`, zapped).recipients[0]
  if (!first) return []
  const out: SendRecipient[] = [first]
  if (first.statIndex < executor) {
    const then = resolveSend(programs, executor, target, zapped).recipients[0]
    if (then) out.push(then)
  }
  return out
}

/** Whether `OopIterateStat(executor, …, lookup)` visits stat `i` (OOP.PAS:217-260). */
function iterates(programs: readonly BoardProgram[], executor: number, lookup: ByteString, i: number): boolean {
  if (lookup === 'ALL') return true
  if (lookup === 'OTHERS') return i !== executor
  if (lookup === 'SELF') return executor > 0 && i === executor
  const p = programs[i]
  if (!p || p.code.length === 0 || charAt(p.code, 0) !== 0x40) return false
  return p.name === lookup
}

/** Stats with code whose `@` name is `name` (exact, case-sensitive), in index order. */
export function statsNamed(programs: readonly BoardProgram[], name: ByteString): number[] {
  const out: number[] = []
  for (let i = 1; i < programs.length; i++) {
    const p = programs[i]
    if (p && p.code.length > 0 && p.name === name) out.push(i)
  }
  return out
}

/** `#bind name` target (OopIterateStat from 0 with the bind word): the first stat it finds, or -1. */
export function bindTarget(programs: readonly BoardProgram[], executor: number, word: ByteString): number {
  for (let i = 1; i < programs.length; i++) if (iterates(programs, executor, word, i)) return i
  return -1
}

// ---------------------------------------------------------------------------
// World flags (03 §11)
// ---------------------------------------------------------------------------

export interface FlagSite {
  readonly boardIndex: number
  /** The stat that owns the code. */
  readonly statIndex: number
  readonly line: number
  readonly from: number
  readonly to: number
  readonly use: OopFlagUse
}

export interface WorldFlagIndex {
  /** Flag name (uppercase word) -> every #set / #clear / #if site in the world. */
  readonly sites: ReadonlyMap<string, readonly FlagSite[]>
  /** Non-empty flags stored in the world header (World.Info.Flags). */
  readonly preset: readonly ByteString[]
}

const WORLD_FLAG_CACHE = new WeakMap<World, WorldFlagIndex>()

function addProgramFlags(map: Map<string, FlagSite[]>, program: Program, boardIndex: number, statIndex: number): void {
  for (const f of program.flags) {
    let list = map.get(f.flag)
    if (!list) map.set(f.flag, (list = []))
    list.push({ boardIndex, statIndex, line: f.line, from: f.from, to: f.to, use: f.use })
  }
}

/** Every flag use in the world's programs (each shared code counted once, at its owner). */
export function worldFlagIndex(world: World): WorldFlagIndex {
  const cached = WORLD_FLAG_CACHE.get(world)
  if (cached) return cached
  const map = new Map<string, FlagSite[]>()
  world.boards.forEach((board, b) => {
    if (board.parseError) return
    board.stats.forEach((stat, s) => {
      if (stat.bindIndex > 0 || stat.code.length === 0) return
      addProgramFlags(map, analyzeCode(stat.code), b, s)
    })
  })
  const index: WorldFlagIndex = { sites: map, preset: world.info.flags.filter((f) => f !== '') }
  WORLD_FLAG_CACHE.set(world, index)
  return index
}

/** The world flag index with the context's live code in place of the edited stat's stored code. */
export function contextFlagIndex(ctx: OopContext | undefined, program: Program): WorldFlagIndex | undefined {
  if (!ctx?.world) return undefined
  const base = worldFlagIndex(ctx.world)
  const board = contextBoard(ctx)
  const boardIndex = ctx.boardIndex ?? -1
  const owner = board && ctx.statIndex !== undefined && board.stats[ctx.statIndex] ? codeOwner(board, ctx.statIndex) : -1
  const map = new Map<string, FlagSite[]>()
  for (const [flag, sites] of base.sites) {
    const kept = sites.filter((s) => !(s.boardIndex === boardIndex && s.statIndex === owner))
    if (kept.length > 0) map.set(flag, kept)
  }
  addProgramFlags(map, program, boardIndex, owner)
  return { sites: map, preset: base.preset }
}

/** Whether `flag` can be set somewhere: a #set in the world or a preset header flag. */
export function flagIsSetSomewhere(index: WorldFlagIndex, flag: string): boolean {
  if (index.preset.includes(flag)) return true
  return (index.sites.get(flag) ?? []).some((s) => s.use === 'set')
}

/** All flag names that are #set in the world or preset, sorted. */
export function settableFlags(index: WorldFlagIndex): string[] {
  const names = new Set<string>(index.preset)
  for (const [flag, sites] of index.sites) if (flag !== '' && sites.some((s) => s.use === 'set')) names.add(flag)
  return [...names].sort()
}
