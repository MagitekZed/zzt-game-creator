/**
 * validateWorld / validateBoard / canSave (DESIGN §3.9).
 *
 * Board results are memoized per Board object (boards are immutable) together
 * with everything else they read: the board index, the number of boards, the
 * other boards a passage or exit refers to, the options, the world torch
 * facts for R-DARK-2 and, for board 0, whether play can enter it
 * (P-PASS-4/5). Re-validating a world after one edit therefore re-checks
 * only the edited board and boards that refer to it.
 */

import type { Board, World } from '../model'
import { checkBoard } from './board'
import { checkWorld } from './world'
import { boardEntersTitle, boardHasTorchSource } from './util'
import { resolveOptions } from './types'
import type { BoardCheckContext, Diagnostic, ResolvedOptions, ValidateOptions } from './types'

interface TorchFacts {
  readonly startTorches: number
  readonly anySource: boolean
}

interface CacheEntry {
  readonly index: number
  readonly boardCount: number
  readonly optsKey: string
  readonly deps: ReadonlyArray<readonly [number, Board]>
  readonly torch: TorchFacts | undefined
  /** ctx.titleEnterable() as read by the check, or undefined when it was not read. */
  readonly title: boolean | undefined
  readonly diags: readonly Diagnostic[]
}

/** The world facts a board check may read lazily (each computed at most once per validation run). */
interface WorldFacts {
  readonly torch: () => TorchFacts
  readonly title: () => boolean
}

const MAX_ENTRIES_PER_BOARD = 4
const boardCache = new WeakMap<Board, CacheEntry[]>()

function optsKey(o: ResolvedOptions): string {
  return `${o.expert ? 1 : 0}|${o.boardSizeWarnBytes}|${o.statCountWarn}`
}

function freeze(d: Diagnostic): Diagnostic {
  Object.freeze(d.location)
  return Object.freeze(d)
}

function boardDiagnostics(world: World, index: number, opts: ResolvedOptions, facts: WorldFacts): readonly Diagnostic[] {
  const board = world.boards[index]
  if (board === undefined) {
    throw new RangeError(`board ${index} does not exist (the world has boards 0..${world.boards.length - 1})`)
  }
  const key = optsKey(opts)
  const entries = boardCache.get(board)
  if (entries !== undefined) {
    for (const e of entries) {
      if (
        e.index === index &&
        e.boardCount === world.boards.length &&
        e.optsKey === key &&
        e.deps.every(([i, b]) => world.boards[i] === b) &&
        (e.torch === undefined || sameTorch(e.torch, facts.torch())) &&
        (e.title === undefined || e.title === facts.title())
      ) {
        return e.diags
      }
    }
  }
  const deps = new Map<number, Board>()
  let torch: TorchFacts | undefined
  let title: boolean | undefined
  const ctx: BoardCheckContext = {
    world,
    index,
    opts,
    boardAt(i: number): Board | undefined {
      const b = world.boards[i]
      if (b !== undefined) deps.set(i, b)
      return b
    },
    torchContext(): TorchFacts {
      torch = facts.torch()
      return torch
    },
    titleEnterable(): boolean {
      title = facts.title()
      return title
    },
  }
  const diags = Object.freeze(checkBoard(ctx).map(freeze))
  const entry: CacheEntry = { index, boardCount: world.boards.length, optsKey: key, deps: [...deps.entries()], torch, title, diags }
  const list = entries ?? []
  list.unshift(entry)
  if (list.length > MAX_ENTRIES_PER_BOARD) list.length = MAX_ENTRIES_PER_BOARD
  if (entries === undefined) boardCache.set(board, list)
  return diags
}

function sameTorch(a: TorchFacts, b: TorchFacts): boolean {
  return a.startTorches === b.startTorches && a.anySource === b.anySource
}

function worldFacts(world: World): WorldFacts {
  let torch: TorchFacts | undefined
  let title: boolean | undefined
  return {
    torch: () => {
      torch ??= { startTorches: world.info.torches, anySource: world.boards.some(boardHasTorchSource) }
      return torch
    },
    // Board 0 is entered in play when play starts there or another board leads to it (types.ts titleEnterable).
    title: () => {
      title ??= world.info.currentBoard === 0 || world.boards.some((b, i) => i > 0 && boardEntersTitle(b))
      return title
    },
  }
}

/**
 * Every diagnostic of one board (04 §12 board, stat, element, passage, exit
 * and code-byte rules). Diagnostics are frozen; locations carry `board`.
 * Fast enough to run on every edit (memoized per board object).
 * @throws RangeError when `boardIndex` does not exist.
 */
export function validateBoard(world: World, boardIndex: number, opts: ValidateOptions = {}): Diagnostic[] {
  return [...boardDiagnostics(world, boardIndex, resolveOptions(opts), worldFacts(world))]
}

/** Every diagnostic of the world: world-level rules first, then each board in index order. */
export function validateWorld(world: World, opts: ValidateOptions = {}): Diagnostic[] {
  const o = resolveOptions(opts)
  const out: Diagnostic[] = checkWorld(world, o).map(freeze)
  const facts = worldFacts(world)
  for (let i = 0; i < world.boards.length; i++) out.push(...boardDiagnostics(world, i, o, facts))
  return out
}

export interface CanSaveResult {
  ok: boolean
  /** The BLOCK diagnostics that prevent saving or exporting. */
  blocking: Diagnostic[]
}

/**
 * Whether the world may be saved: no BLOCK diagnostic (04 §0.1: BLOCK rules
 * apply in every mode). For a clean export, check the auto-fixed world
 * (`canSave(autoFixAll(world, opts), opts)`), which is what gets written.
 */
export function canSave(world: World, opts: ValidateOptions = {}): CanSaveResult {
  const blocking = validateWorld(world, opts).filter((d) => d.severity === 'block')
  return { ok: blocking.length === 0, blocking }
}
