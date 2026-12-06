/**
 * Board and world operations for the Boards tab, the world map, the dialogs
 * and the WP7 commands (UI-SPEC §13.2, §13.4, §10.3 "+ New board").
 *
 * Every operation is ONE undoable change through `doc.apply`: the engine
 * work (renumbering exits, passages and the starting board, clearing,
 * importing, linking) is done by core `ops`; this module only adds the
 * editor-side bookkeeping (board-indexed metadata via `opts.meta`, which
 * board is shown afterwards) and the plain-language feedback (HUD / toasts).
 *
 * The compute functions run inside `doc.apply` so they see the world after
 * open gestures were sealed; a refusal throws `Refusal`, which leaves the
 * document untouched.
 */

import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  EXIT_EAST,
  EXIT_NORTH,
  EXIT_SOUTH,
  EXIT_WEST,
  MAX_BOARDS,
} from '../../core/model'
import type { Board, Stat, World } from '../../core/model'
import { E } from '../../core/elements'
import { createBoard } from '../../core/create'
import {
  addBoard,
  clearBoard,
  deleteBoard,
  drawRect,
  duplicateBoard,
  eraseTile,
  importBoard,
  makeReciprocalExit,
  moveBoard,
  oppositeExit,
  passageStats,
  setExit,
  setStartBoard,
} from '../../core/ops'
import type { BoardOpReport, BoardRef } from '../../core/ops'
import { FormatError, ISSUE, parseBrd, serializeBrd } from '../../core/format'
import type { SaveMode } from '../../core/format'
import type { RootState } from '../../state/store'
import type { ApplyOptions } from '../../state/slices/doc'
import { HUD_EDIT_LOCKED, isEditLocked } from '../../state/slices/docLock'
import type { CellPos } from '../../state/types'
import { withoutIdentity } from '../../state/identity'
import { boardIdentityMap, copiedEntries, identityPresent } from '../../state/validation/identityKeys'
import { deleteMap, insertMap, moveMap, remapMeta, toTitleMap } from './indexMap'
import type { IndexMap } from './indexMap'
import { boardLabel, nextUntitledTitle, titleToBstr } from './names'

export type Get = () => RootState

/** Exit directions in model order (EXIT_NORTH..EXIT_EAST). */
export const DIR_NAMES = ['north', 'south', 'west', 'east'] as const
export const DIR_LABELS = ['North', 'South', 'West', 'East'] as const
/** Grid offsets per exit direction (N = up). */
export const DIR_DELTA: readonly (readonly [number, number])[] = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]
/** The order "+ linked board" picks a free side when none is given. */
export const FREE_SIDE_ORDER: readonly number[] = [EXIT_EAST, EXIT_SOUTH, EXIT_WEST, EXIT_NORTH]

export type OpOutcome<T = number> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string }

/** Thrown inside a doc.apply compute function to refuse the change. */
export class Refusal extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Refusal'
  }
}

/**
 * Runs one undoable change; a Refusal (or a no-op) leaves the document as it was.
 * In a read-only tab (§15.3 Multi-tab) the outcome carries the read-only
 * explanation, so refused() and the dialogs repeat it instead of replacing
 * doc.apply's lock HUD with "Nothing to change.".
 */
function applyOp<T>(get: Get, label: string, compute: (w: World) => { world: World; value: T }, opts: ApplyOptions = {}): OpOutcome<T> {
  if (isEditLocked(get())) return { ok: false, error: HUD_EDIT_LOCKED }
  let value: T | undefined
  let computed = false
  try {
    const changed = get().doc.apply(
      label,
      (w) => {
        const r = compute(w)
        value = r.value
        computed = true
        return r.world
      },
      opts,
    )
    if (!changed && !computed) return { ok: false, error: 'Nothing to change.' }
    return { ok: true, value: value as T }
  } catch (e) {
    if (e instanceof Refusal) return { ok: false, error: e.message }
    throw e
  }
}

/** Shows a refusal where the user is looking (HUD + status bar) and returns the outcome. */
function refused<T>(get: Get, outcome: OpOutcome<T>): OpOutcome<T> {
  if (!outcome.ok) get().view.showHud({ text: outcome.error, kind: 'refusal' })
  return outcome
}

/**
 * After a board operation: keep showing the board the user was on (it may
 * have a new number), or switch to `target`. doc.apply's `boardMap` already
 * renumbered the editor's board references (current, last, inspected), so
 * this only switches when the board shown must change.
 */
function follow(get: Get, map: IndexMap, before: number, target?: number): void {
  const s = get()
  const next = target ?? map(before)
  const last = s.doc.world.boards.length - 1
  const dest = Math.max(0, Math.min(last, next === null ? before - 1 : next))
  if (dest !== s.editor.boardIndex) s.editor.switchBoard(dest, { via: 'list' })
}

function tooManyBoards(): string {
  return `ZZT allows ${MAX_BOARDS} boards including the title screen. Delete a board first.`
}

function quote(world: World, index: number): string {
  return `'${boardLabel(world.boards[index], index)}'`
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

// ---------------------------------------------------------------------------
// New boards
// ---------------------------------------------------------------------------

export type NewBoardKind = 'walls' | 'empty'

/** A new board: ZZT's BoardCreate (yellow border, player at 30,12), or the same without the border. */
export function makeNewBoard(title: string, kind: NewBoardKind = 'walls'): Board {
  const board = createBoard(titleToBstr(title))
  if (kind === 'walls') return board
  return drawRect(board, 1, 1, BOARD_WIDTH, BOARD_HEIGHT, E.EMPTY, 0x00).board
}

export interface AddBoardOptions {
  readonly kind?: NewBoardKind
  /** Insert after this board (default: the current board). */
  readonly after?: number
  readonly title?: string
}

/** Board ▸ Add: inserted after the current board, titled "Untitled N", then shown. Returns the new index. */
export function addNewBoard(get: Get, opts: AddBoardOptions = {}): OpOutcome {
  const s = get()
  const world = s.doc.world
  if (world.boards.length >= MAX_BOARDS) return refused(get, { ok: false, error: tooManyBoards() })
  const before = s.editor.boardIndex
  const after = Math.max(0, Math.min(opts.after ?? before, world.boards.length - 1))
  const at = after + 1
  const title = opts.title ?? nextUntitledTitle(world)
  const board = makeNewBoard(title, opts.kind)
  const out = applyOp(
    get,
    `Add board '${title}'`,
    (w) => {
      const r = addBoard(w, board, at)
      if (!r.ok) throw new Refusal(r.error)
      return { world: r.world, value: r.index }
    },
    { boardIndex: before, meta: (m) => remapMeta(m, insertMap(at)), boardMap: insertMap(at) },
  )
  if (out.ok) follow(get, insertMap(at), before, out.value)
  return refused(get, out)
}

/** The 3 border cells a doorway opens on `dir`'s edge (rows 12–14 for E/W, columns 29–31 for N/S; §10.3). */
export function doorwayCells(dir: number): Array<[number, number]> {
  const mid = dir === EXIT_NORTH || dir === EXIT_SOUTH
  const cells: Array<[number, number]> = []
  for (let k = 0; k < 3; k++) {
    if (mid) cells.push([29 + k, dir === EXIT_NORTH ? 1 : BOARD_HEIGHT])
    else cells.push([dir === EXIT_WEST ? 1 : BOARD_WIDTH, 12 + k])
  }
  return cells
}

/** Erases the doorway cells on `dir`'s edge of a board (ZZT erase; the player's cell is never touched). */
export function openDoorway(board: Board, dir: number, eraseColour?: number): Board {
  if (board.parseError !== undefined) return board
  let b = board
  for (const [x, y] of doorwayCells(dir)) {
    const i = (y - 1) * BOARD_WIDTH + (x - 1)
    if (b.elements[i] === E.EMPTY) continue
    b = eraseTile(b, x, y, eraseColour === undefined ? {} : { color: eraseColour }).board
  }
  return b
}

function replaceBoard(w: World, index: number, board: Board): World {
  if (w.boards[index] === board) return w
  const boards = w.boards.slice()
  boards[index] = board
  return { ...w, boards }
}

/** The first side of a board without an exit (east, south, west, north), or null. */
export function firstFreeSide(board: Board): number | null {
  for (const d of FREE_SIDE_ORDER) if ((board.info.exits[d] ?? 0) === 0) return d
  return null
}

export interface LinkedBoardOptions {
  /** Open a doorway in both border walls (§10.3; default prefs.openDoorway). */
  readonly doorway?: boolean
  readonly title?: string
  /** World-map position for the new board (map "New board here"). */
  readonly position?: CellPos
  /** Replace an exit this edge already has instead of refusing (the board's "+ New board here" on an exit chip, r5-5): one undo step. */
  readonly replaceExisting?: boolean
}

/**
 * "+ New board to the east" (§10.3, §13.4): a ZZT default board inserted
 * after `from`, linked both ways in direction `dir`, optionally with a
 * doorway in both border walls. Returns the new board's index.
 */
export function addLinkedBoard(get: Get, from: number, dir: number, opts: LinkedBoardOptions = {}): OpOutcome {
  const s = get()
  const world = s.doc.world
  const src = world.boards[from]
  const name = DIR_NAMES[dir]
  if (!src || name === undefined) return refused(get, { ok: false, error: 'That board does not exist.' })
  if (world.boards.length >= MAX_BOARDS) return refused(get, { ok: false, error: tooManyBoards() })
  if (from === 0) {
    return refused(get, { ok: false, error: "The title screen can't be linked both ways: no exit can lead back to board 0." })
  }
  if (src.parseError !== undefined) {
    return refused(get, { ok: false, error: `Board ${from} could not be read and is read-only, so its exits can't change.` })
  }
  const existing = src.info.exits[dir] ?? 0
  // setExit below overwrites the exit, so a replacement is the same single change.
  if (existing !== 0 && opts.replaceExisting !== true) {
    return refused(get, { ok: false, error: `Board ${from} already has an exit ${name} (to board ${existing}).` })
  }
  const before = s.editor.boardIndex
  const at = from + 1
  const title = opts.title ?? nextUntitledTitle(world)
  const doorway = opts.doorway ?? s.prefs.openDoorway
  const eraseColour = s.prefs.eraseLeaves === 'zero' ? 0 : undefined
  const pos = opts.position
  const out = applyOp(
    get,
    `Add board '${title}' to the ${name}`,
    (w) => {
      const added = addBoard(w, makeNewBoard(title), at)
      if (!added.ok) throw new Refusal(added.error)
      const linked = setExit(added.world, from, dir, at, { reciprocal: true })
      if (!linked.ok) throw new Refusal(linked.error)
      let next = linked.world
      if (doorway) {
        next = replaceBoard(next, from, openDoorway(next.boards[from], dir, eraseColour))
        next = replaceBoard(next, at, openDoorway(next.boards[at], oppositeExit(dir), eraseColour))
      }
      return { world: next, value: at }
    },
    {
      boardIndex: before,
      boardMap: insertMap(at),
      meta: (m) => {
        const remapped = remapMeta(m, insertMap(at))
        return pos ? { ...remapped, atlasPositions: { ...remapped.atlasPositions, [at]: pos } } : remapped
      },
    },
  )
  if (out.ok) follow(get, insertMap(at), before, out.value)
  return refused(get, out)
}

// ---------------------------------------------------------------------------
// Duplicate, delete, clear, move, rename, start board
// ---------------------------------------------------------------------------

/**
 * Board ▸ Duplicate: the copy goes right after the source with its exits
 * cleared (§13.2). Its stats are new stats running new programs (their
 * identities are stripped, state/identity.ts), so the source's ignores do not
 * spread to the copy; a toast offers to copy them (exact, by stat position at
 * duplication time; not undoable, like Ignore).
 */
export function duplicateBoardAt(get: Get, index: number): OpOutcome {
  const s = get()
  const world = s.doc.world
  const src = world.boards[index]
  if (!src) return refused(get, { ok: false, error: 'That board does not exist.' })
  if (world.boards.length >= MAX_BOARDS) return refused(get, { ok: false, error: tooManyBoards() })
  const before = s.editor.boardIndex
  const at = index + 1
  const hadExits = src.info.exits.some((e) => e !== 0) && src.parseError === undefined
  const out = applyOp(
    get,
    `Duplicate board ${quote(world, index)}`,
    (w) => {
      const r = duplicateBoard(w, index, { atIndex: at })
      if (!r.ok) throw new Refusal(r.error)
      const copy = withoutIdentity(r.world.boards[at] as Board)
      const label = boardLabel(copy, at)
      const titled = copy.parseError === undefined ? { ...copy, title: titleToBstr(`${label} (copy)`) } : copy
      return { world: replaceBoard(r.world, at, titled), value: r.index }
    },
    { boardIndex: before, meta: (m) => remapMeta(m, insertMap(at)), boardMap: insertMap(at) },
  )
  if (!out.ok) return refused(get, out)
  follow(get, insertMap(at), before, out.value)
  offerIgnoreCopies(get, index, out.value)
  if (hadExits) {
    const exits = src.info.exits.slice()
    get().view.toast({
      kind: 'info',
      message: 'Exits on the copy were cleared to avoid one-way links.',
      actions: [{ label: 'Keep them', run: () => restoreExits(get, out.value, exits) }],
    })
  }
  return out
}

/** After Duplicate board: when the source has ignores about its stats or programs, offer to copy them to the copy's. */
function offerIgnoreCopies(get: Get, source: number, copy: number): void {
  const w = get().doc.world
  const a = w.boards[source]
  const b = w.boards[copy]
  if (!a || !b) return
  const map = boardIdentityMap(a, b)
  const n = (m: Pick<RootState['doc']['meta'], 'ignoredDiagnostics' | 'suppressions'>): number => {
    const c = copiedEntries(m, map)
    return c.ignoredDiagnostics.length + c.suppressions.length
  }
  const count = n(get().doc.meta)
  if (count === 0) return
  get().view.toast({
    kind: 'info',
    message: `The copy is new objects: the ${plural(count, 'ignore')} of the original ${count === 1 ? 'does' : 'do'} not apply to it.`,
    actions: [
      {
        label: `Copy ${plural(count, 'ignore')}`,
        run: () => {
          // Only onto copied stats that are still in the world (the duplicate may have been undone or deleted, vp0-6).
          const world = get().doc.world
          const live = new Map([...map].filter(([, to]) => identityPresent(world, to)))
          if (live.size === 0) {
            get().view.showHud({ text: 'The copy of the board is no longer in the world: there is nothing to copy the ignores to.', kind: 'info' })
            return
          }
          get().doc.setMeta((m) => {
            const c = copiedEntries(m, live)
            if (c.ignoredDiagnostics.length + c.suppressions.length === 0) return m
            return { ...m, ignoredDiagnostics: [...m.ignoredDiagnostics, ...c.ignoredDiagnostics], suppressions: [...m.suppressions, ...c.suppressions] }
          })
        },
      },
    ],
  })
}

/** Toast action "Keep them": put the source's exits back on a duplicated board (a separate undo step). */
function restoreExits(get: Get, index: number, exits: readonly number[]): void {
  applyOp(get, 'Keep exits on the copy', (w) => {
    const b = w.boards[index]
    if (!b || b.parseError !== undefined) throw new Refusal('The copy is gone.')
    return { world: replaceBoard(w, index, { ...b, info: { ...b.info, exits: exits.slice() } }), value: index }
  })
}

/** Plain summary of the references a board operation cut or renumbered. */
export function describeReport(report: BoardOpReport): { exits: number; passages: number; start: boolean } {
  const count = (refs: readonly BoardRef[], kind: BoardRef['kind']) => refs.filter((r) => r.kind === kind).length
  return {
    exits: count(report.changed, 'exit'),
    passages: count(report.changed, 'passage'),
    start: report.changed.some((r) => r.kind === 'startBoard'),
  }
}

/**
 * Board ▸ Delete (after the DeleteBoardDialog): exits to it become "no exit",
 * passages go to `redirectPassagesTo` (default the title screen), later boards
 * move up one and every link is renumbered (core deleteBoard).
 */
export function deleteBoardAt(get: Get, index: number, redirectPassagesTo = 0): OpOutcome<BoardOpReport> {
  const s = get()
  const world = s.doc.world
  if (index === 0) return refused(get, { ok: false, error: 'Board 0 is the title screen; a world always has one.' })
  if (!world.boards[index]) return refused(get, { ok: false, error: 'That board does not exist.' })
  const before = s.editor.boardIndex
  const name = quote(world, index)
  // The board's positional entries go with it (remapMeta, st-13). Entries about its stats and programs park, like
  // Clear board, .BRD replace, erase and Cut (computed: their identities are not in the world), so any path that
  // brings those stats back (undo, a version restore) attaches them again; Problems › Ignored can forget them (vb0-3).
  const out = applyOp(
    get,
    `Delete board ${index} ${name}`,
    (w) => {
      const r = deleteBoard(w, index, { redirectPassagesTo })
      if (!r.ok) throw new Refusal(r.error)
      return { world: r.world, value: r.report }
    },
    { boardIndex: before, meta: (m) => remapMeta(m, deleteMap(index)), boardMap: deleteMap(index) },
  )
  if (!out.ok) return refused(get, out)
  follow(get, deleteMap(index), before)
  const cleared = out.value.cleared
  const exits = cleared.filter((r) => r.kind === 'exit').length
  const passages = cleared.filter((r) => r.kind === 'passage').length
  const parts: string[] = []
  if (exits) parts.push(`cleared ${plural(exits, 'exit')}`)
  if (passages) parts.push(`sent ${plural(passages, 'passage')} to ${redirectPassagesTo === 0 ? 'the title screen' : `board ${redirectPassagesTo}`}`)
  if (cleared.some((r) => r.kind === 'startBoard')) parts.push('the world now starts on the title screen')
  get().view.toast({
    kind: 'info',
    message: `Deleted board ${index} ${name}${parts.length ? ` · ${parts.join(', ')}` : ''}.`,
    actions: [{ label: 'Undo', commandId: 'edit.undo' }],
  })
  return out
}

/** Board ▸ Clear (after the ClearBoardDialog): ZZT's BoardCreate content; title and settings kept unless `resetSettings`. */
export function clearBoardAt(get: Get, index: number, resetSettings = false): OpOutcome {
  const world = get().doc.world
  const name = quote(world, index)
  const out = applyOp(get, `Clear board ${index} ${name}`, (w) => {
    const b = w.boards[index]
    if (!b) throw new Refusal('That board does not exist.')
    if (b.parseError !== undefined) throw new Refusal(`Board ${index} could not be read and is read-only.`)
    return { world: replaceBoard(w, index, clearBoard(b, { resetSettings }).board), value: index }
  }, { boardIndex: index })
  if (out.ok) get().view.showHud({ text: `Cleared board ${index} ${name}`, kind: 'info' })
  return refused(get, out)
}

/** Drag-to-reorder / Alt+↑↓ (§13.2): every passage, exit and the starting board follow their boards (core moveBoard). */
export function moveBoardTo(get: Get, from: number, to: number): OpOutcome<BoardOpReport> {
  const s = get()
  const world = s.doc.world
  if (from === to) return { ok: false, error: 'Nothing to change.' }
  if (from === 0 || to === 0) return refused(get, { ok: false, error: 'The title screen always stays board 0.' })
  const before = s.editor.boardIndex
  const name = quote(world, from)
  const out = applyOp(
    get,
    `Move board ${name} to ${to}`,
    (w) => {
      const r = moveBoard(w, from, to)
      if (!r.ok) throw new Refusal(r.error)
      return { world: r.world, value: r.report }
    },
    { boardIndex: before, meta: (m) => remapMeta(m, moveMap(from, to)), boardMap: moveMap(from, to) },
  )
  if (!out.ok) return refused(get, out)
  follow(get, moveMap(from, to), before)
  const d = describeReport(out.value)
  const parts = [d.passages ? plural(d.passages, 'passage') : '', d.exits ? plural(d.exits, 'exit') : '', d.start ? 'the starting board' : ''].filter(Boolean)
  get().view.toast({
    kind: 'info',
    message: `Moved ${name} to ${to}${parts.length ? ` · updated ${parts.join(', ')}` : ''}`,
    actions: [{ label: 'Undo', commandId: 'edit.undo' }],
  })
  return out
}

/** What making board `index` the title screen does to the links (TitleScreenDialog shows it before asking). */
export interface TitleSwapPlan {
  /** Exits that lead to the chosen board: board 0 can't be an exit destination (0 = no exit), so they become 'no exit'. */
  readonly exitsCleared: readonly BoardRef[]
  /** The world would start on the new title screen (ZZT shows the title screen, then starts there: W-HDR-2). */
  readonly startsOnTitle: boolean
  /** Links on read-only boards that would need renumbering (the operation is refused). */
  readonly readOnly: readonly BoardRef[]
}

/**
 * Pure part of "Use another board as title screen…" (§13.1): board `index`
 * moves to position 0, boards 0..index-1 move down by one, and every
 * reference follows its board: passages (P3 0 = the title screen is a real
 * destination, GAME.PAS BoardPassageTeleport), exits (0 = no exit, so exits
 * to the chosen board are cleared; ELEMENTS.PAS ElementBoardEdgeTouch) and
 * the starting board (World.Info.CurrentBoard).
 */
export function moveBoardToTitle(world: World, index: number): { world: World; report: BoardOpReport; plan: TitleSwapPlan } {
  if (!Number.isInteger(index) || index < 1 || index >= world.boards.length) throw new RangeError(`board index ${index} out of range`)
  const map = toTitleMap(index)
  const changed: BoardRef[] = []
  const cleared: BoardRef[] = []
  const unfixable: BoardRef[] = []
  const order = [world.boards[index], ...world.boards.slice(0, index), ...world.boards.slice(index + 1)]
  const boards = order.map((board, bi) => {
    const opaque = board.parseError !== undefined
    let exits: number[] | undefined
    let stats: Stat[] | undefined
    board.info.exits.forEach((v, dir) => {
      if (v === 0 || v >= world.boards.length) return // no exit / out of range stays as it is
      const to = map(v) ?? 0
      if (to === v) return
      const ref: BoardRef = { kind: 'exit', board: bi, dir, from: v, to }
      if (opaque) {
        unfixable.push({ ...ref, to: v })
        return
      }
      changed.push(ref)
      if (to === 0) cleared.push(ref)
      exits ??= board.info.exits.slice()
      exits[dir] = to
    })
    for (const si of passageStats(board)) {
      const st = board.stats[si] as Stat
      if (st.p3 >= world.boards.length) continue
      const to = map(st.p3) ?? st.p3
      if (to === st.p3) continue
      const ref: BoardRef = { kind: 'passage', board: bi, stat: si, x: st.x, y: st.y, from: st.p3, to }
      if (opaque) {
        unfixable.push({ ...ref, to: st.p3 })
        continue
      }
      changed.push(ref)
      stats ??= board.stats.slice()
      stats[si] = { ...st, p3: to }
    }
    if (exits === undefined && stats === undefined) return board
    return { ...board, info: exits === undefined ? board.info : { ...board.info, exits }, stats: stats ?? board.stats }
  })
  let info = world.info
  const cur = world.info.currentBoard
  if (cur < world.boards.length) {
    const to = map(cur) ?? cur
    if (to !== cur) {
      changed.push({ kind: 'startBoard', board: -1, from: cur, to })
      info = { ...info, currentBoard: to }
    }
  }
  return {
    world: { ...world, info, boards },
    report: { changed, cleared, unfixable },
    plan: { exitsCleared: cleared, startsOnTitle: info.currentBoard === 0, readOnly: unfixable },
  }
}

/**
 * Board 0's menu › "Use another board as title screen…" (after the
 * TitleScreenDialog): board `index` becomes board 0 and the old title screen
 * becomes board 1; passages, exits and the starting board follow their
 * boards (exits that led to the chosen board become 'no exit'). One undoable
 * change. Refused when a read-only board holds a link that would need
 * renumbering.
 */
export function useAsTitleScreen(get: Get, index: number): OpOutcome<BoardOpReport> {
  const s = get()
  const world = s.doc.world
  if (index === 0) return { ok: false, error: 'Nothing to change.' }
  if (!world.boards[index]) return refused(get, { ok: false, error: 'That board does not exist.' })
  const before = s.editor.boardIndex
  const name = quote(world, index)
  const out = applyOp(
    get,
    `Use board ${name} as the title screen`,
    (w) => {
      const r = moveBoardToTitle(w, index)
      if (r.report.unfixable.length > 0) {
        const b = r.report.unfixable[0].board
        throw new Refusal(`Board ${b} could not be read and is read-only, so its links can't follow the boards. Nothing was changed.`)
      }
      return { world: r.world, value: r.report }
    },
    { boardIndex: before, meta: (m) => remapMeta(m, toTitleMap(index)), boardMap: toTitleMap(index) },
  )
  if (!out.ok) return refused(get, out)
  follow(get, toTitleMap(index), before, 0)
  const exits = out.value.cleared.length
  const parts: string[] = []
  if (exits) parts.push(`${plural(exits, 'exit')} that led to it now ${exits === 1 ? 'leads' : 'lead'} nowhere`)
  if (get().doc.world.info.currentBoard === 0) parts.push('the world now starts on the title screen')
  get().view.toast({
    kind: exits || parts.length ? 'warning' : 'info',
    message: `${name} is now the title screen (board 0); the old title screen is board 1${parts.length ? ` · ${parts.join(', ')}` : ''}.`,
    actions: [{ label: 'Undo', commandId: 'edit.undo' }],
  })
  return out
}

/** Inline rename (F2 / double-click): titles hold up to 50 CP437 characters. */
export function renameBoard(get: Get, index: number, text: string): OpOutcome {
  return refused(
    get,
    applyOp(get, `Rename board ${index}`, (w) => {
      const b = w.boards[index]
      if (!b) throw new Refusal('That board does not exist.')
      if (b.parseError !== undefined) throw new Refusal(`Board ${index} could not be read and is read-only.`)
      const title = titleToBstr(text)
      return { world: title === b.title ? w : replaceBoard(w, index, { ...b, title }), value: index }
    }, { boardIndex: index }),
  )
}

/** "Set as starting board" (core setStartBoard; board 0 warns W-HDR-2). */
export function setStartingBoard(get: Get, index: number): OpOutcome {
  let warnings: readonly string[] = []
  const out = applyOp(get, `Start the world on board ${index}`, (w) => {
    const r = setStartBoard(w, index)
    if (!r.ok) throw new Refusal(r.errors.join(' '))
    warnings = r.warnings
    return { world: r.world, value: index }
  })
  if (out.ok) get().view.showHud({ text: warnings[0] ?? `The world now starts on board ${index}`, kind: warnings.length ? 'warning' : 'info' })
  return refused(get, out)
}

// ---------------------------------------------------------------------------
// Exits
// ---------------------------------------------------------------------------

export interface ExitConflict {
  readonly dir: number
  readonly target: number
  /** The target's opposite exit (another board), or -1 when the target is read-only. */
  readonly leadsTo: number
}

export interface TwoWayResult {
  readonly made: number
  readonly conflicts: readonly ExitConflict[]
}

/**
 * Board ▸ Make all exits two-way (§10.3 footer, P-EXIT-2): for every exit of
 * `index` whose destination has no exit back, set the destination's opposite
 * exit (core makeReciprocalExit). An opposite exit that already leads to a
 * third board is left alone and reported.
 */
export function makeExitsTwoWay(get: Get, index: number): OpOutcome<TwoWayResult> {
  const world = get().doc.world
  if (index === 0) {
    return refused(get, { ok: false, error: "Exits from the title screen can't be two-way: no exit can lead back to board 0." })
  }
  let conflicts: ExitConflict[] = []
  let made = 0
  const out = applyOp(get, `Make exits of board ${index} two-way`, (w) => {
    let next = w
    made = 0
    conflicts = []
    const b = w.boards[index]
    if (!b) throw new Refusal('That board does not exist.')
    b.info.exits.forEach((t, dir) => {
      if (t === 0 || t === index || t >= w.boards.length) return
      const target = next.boards[t]
      const back = target.info.exits[oppositeExit(dir)] ?? 0
      if (back === index) return
      if (target.parseError !== undefined) {
        conflicts.push({ dir, target: t, leadsTo: -1 })
        return
      }
      if (back !== 0) {
        conflicts.push({ dir, target: t, leadsTo: back })
        return
      }
      const r = makeReciprocalExit(next, index, dir)
      if (!r.ok) throw new Refusal(r.error)
      next = r.world
      made++
    })
    return { world: next, value: { made, conflicts } }
  }, { boardIndex: index })
  if (!out.ok) return refused(get, out)
  const result: TwoWayResult = { made, conflicts }
  const first = conflicts[0]
  const conflictText = first
    ? first.leadsTo < 0
      ? ` Board ${first.target} is read-only.`
      : ` Board ${first.target}'s ${DIR_NAMES[oppositeExit(first.dir)]} exit already leads to ${quote(world, first.leadsTo)}; change it in its Board tab.`
    : ''
  const text = made > 0 ? `Made ${plural(made, 'exit')} two-way.${conflictText}` : conflicts.length ? `No exit changed.${conflictText}` : `Every exit of board ${index} already leads back.`
  get().view.showHud({ text, kind: conflicts.length ? 'warning' : 'info' })
  return { ok: true, value: result }
}

/**
 * Sets board `from`'s exit `dir` to `to` (world map EdgeHandle). Two-way also
 * sets the destination's opposite exit back (core setExit reciprocal).
 */
export function linkBoards(get: Get, from: number, dir: number, to: number, twoWay: boolean): OpOutcome {
  const world = get().doc.world
  if (to === 0) return refused(get, { ok: false, error: 'No exit can lead to the title screen: exit value 0 means "no exit".' })
  if (from === to) return refused(get, { ok: false, error: 'Link a board to a different board.' })
  const two = twoWay && from !== 0
  return refused(
    get,
    applyOp(get, `Link board ${from} ${DIR_NAMES[dir]} to ${quote(world, to)}`, (w) => {
      const r = setExit(w, from, dir, to, { reciprocal: two })
      if (!r.ok) throw new Refusal(r.error)
      return { world: r.world, value: to }
    }, { boardIndex: from }),
  )
}

/** Removes board `from`'s exit `dir`; with `both`, also the destination's exit back if it leads here. */
export function unlinkExit(get: Get, from: number, dir: number, both: boolean): OpOutcome {
  return refused(
    get,
    applyOp(get, `Remove exit ${DIR_NAMES[dir]} of board ${from}`, (w) => {
      const b = w.boards[from]
      if (!b) throw new Refusal('That board does not exist.')
      const t = b.info.exits[dir] ?? 0
      if (t === 0) throw new Refusal(`Board ${from} has no exit ${DIR_NAMES[dir]}.`)
      const r = setExit(w, from, dir, 0)
      if (!r.ok) throw new Refusal(r.error)
      let next = r.world
      const back = oppositeExit(dir)
      if (both && t < w.boards.length && (w.boards[t].info.exits[back] ?? 0) === from) {
        const r2 = setExit(next, t, back, 0)
        if (!r2.ok) throw new Refusal(r2.error)
        next = r2.world
      }
      return { world: next, value: t }
    }, { boardIndex: from }),
  )
}

// ---------------------------------------------------------------------------
// .BRD import / export
// ---------------------------------------------------------------------------

export type ImportMode = 'add' | 'replace'

export interface ImportSummary {
  readonly index: number
  readonly title: string
  readonly passagesOutOfRange: number
  readonly exitsCleared: boolean
}

/**
 * Imports a .BRD (core parseBrd + importBoard, ZZT's EditorTransferBoard):
 * 'add' appends it as a new board, 'replace' replaces board `index`
 * (default: the current board). ZZT clears the imported board's exits;
 * passage destinations are kept (out-of-range ones are reported).
 */
export function importBrdBytes(get: Get, bytes: Uint8Array, mode: ImportMode, index?: number): OpOutcome<ImportSummary> {
  let parsed: ReturnType<typeof parseBrd>
  try {
    parsed = parseBrd(bytes)
  } catch (e) {
    const msg = e instanceof FormatError ? e.message : 'This file could not be read as a ZZT board.'
    return { ok: false, error: msg }
  }
  const s = get()
  const len = s.doc.world.boards.length
  if (mode === 'add' && len >= MAX_BOARDS) return { ok: false, error: tooManyBoards() }
  const target = mode === 'add' ? len : (index ?? s.editor.boardIndex)
  const title = boardLabel(parsed.board, target)
  const exitsCleared = parsed.issues.some((i) => i.code === ISSUE.BRD_EXITS_RESET)
  const out = applyOp(
    get,
    mode === 'add' ? `Import board '${title}'` : `Replace board ${target} with '${title}'`,
    (w) => {
      const r = importBoard(w, mode === 'add' ? w.boards.length : target, parsed.board)
      if (!r.ok) throw new Refusal(r.error)
      return {
        world: r.world,
        value: { index: r.index, title, passagesOutOfRange: r.report.passagesOutOfRange.length, exitsCleared: exitsCleared || r.report.exitsCleared.some((e) => e !== 0) },
      }
    },
    { boardIndex: s.editor.boardIndex },
  )
  if (!out.ok) return out
  if (out.value.index !== get().editor.boardIndex) get().editor.switchBoard(out.value.index, { via: 'list' })
  const n = out.value.passagesOutOfRange
  const parts = [`Imported '${title}'${mode === 'replace' ? ` into board ${out.value.index}` : ` as board ${out.value.index}`}.`]
  if (out.value.exitsCleared) parts.push('Its exits were cleared, as ZZT does.')
  if (n > 0) parts.push(`${plural(n, 'passage')} ${n === 1 ? 'points' : 'point'} to boards that don't exist here.`)
  get().view.toast({
    kind: n > 0 ? 'warning' : 'success',
    message: parts.join(' '),
    actions: n > 0 ? [{ label: 'Review', run: () => get().view.openDrawer('problems') }] : [{ label: 'Undo', commandId: 'edit.undo' }],
  })
  return out
}

/** The .BRD bytes of board `index` (core serializeBrd; preserve mode keeps an opened board's bytes). */
export function exportBrdBytes(world: World, index: number, mode: SaveMode): Uint8Array {
  return serializeBrd(world.boards[index], mode)
}

// One download / picker / read helper for the whole app (state/persistence/fileAccess).
export { downloadBytes, pickWithInput as pickFile, readFileBytes } from '../../state/persistence/fileAccess'
