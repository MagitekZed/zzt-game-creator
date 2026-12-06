/**
 * Editing sessions: how editor changes become document transactions
 * (UI-SPEC §11.11).
 *
 * Typing in a program flows into the store (after 300 ms idle, done by the
 * editor) inside ONE open transaction labelled "Edit program: @guard". The
 * transaction is sealed (committed, one history entry) on blur after 2 s
 * idle, on buffer switch and on panel close; any other document change seals
 * it too (doc.apply / doc.begin commit what is open). A global undo of the
 * entry reverts the whole session; the editor then reloads the program.
 *
 * A push never seals another gesture's transaction while that gesture is in
 * progress (a Pencil/Eraser stroke under the pointer): sealing it would split
 * the stroke into two history entries and fold the code into the stroke's.
 * The code is queued instead and written as its own "Edit program" entry as
 * soon as the stroke's transaction closes (commit or cancel).
 *
 * Bound stats share one code (S-CODE-6): `setStatCode` writes the group
 * owner's code, so every member sees the edit.
 *
 * Queued code names its program by identity (the buffer's pid / sid, as the
 * code slice follows it): when the stroke closes, it is written to that
 * program wherever it is now (code.followBufferRef), or dropped when the
 * program left the world meanwhile; never into another stat.
 */

import type { Board, ByteString, World } from '../../core/model'
import { MAX_CODE_LENGTH, codeOwnerOf, setStatCode } from '../../core/ops'
import { getElement, E } from '../../core/elements'
import { programName } from '../../core/oop/lexer'
import { bstrToUnicode } from '../../core/cp437'
import { resolveCode } from '../../core/model'
import type { RootState } from '../../state/store'
import type { Transaction } from '../../state/slices/doc'
import type { CodeBufferRef } from '../../state/slices/code'
import { followBufferRef } from '../../state/slices/code'
import { identifyRef, programIdAt } from '../../state/identity'
import { pointerStore } from '../../state/slices/pointer'
import { isEditLocked } from '../../state/slices/docLock'

/** Programs longer than this cannot be stored (DataLen is an int16). */
export const MAX_PROGRAM_BYTES = MAX_CODE_LENGTH

/** The code stat `statIndex` runs (its bind owner's code), or '' when it does not exist. */
export function programCode(world: World, ref: CodeBufferRef): ByteString {
  const board = world.boards[ref.boardIndex]
  return board ? resolveCode(board, ref.statIndex) : ''
}

/** The world with the program of `ref` replaced (the same world when nothing changes). */
export function withProgramCode(world: World, ref: CodeBufferRef, code: ByteString): World {
  const board = world.boards[ref.boardIndex]
  if (!board || !board.stats[ref.statIndex] || board.parseError !== undefined) return world
  const next = setStatCode(board, ref.statIndex, code)
  if (next === board) return world
  const boards = world.boards.slice()
  boards[ref.boardIndex] = next
  return { ...world, boards }
}

/** "@guard", "Scroll at (12, 7)" or "Object at (12, 7)": how a program is named in the UI. */
export function programDisplayName(board: Board | undefined, statIndex: number): string {
  const s = board?.stats[statIndex]
  if (!board || !s) return `Stat ${statIndex}`
  const code = resolveCode(board, statIndex)
  if (code.startsWith('@')) {
    const end = code.indexOf('\r')
    const name = bstrToUnicode(code.slice(1, end < 0 ? undefined : end)).trim()
    if (name !== '') return `@${name}`
  }
  const i = (s.y - 1) * 60 + (s.x - 1)
  const el = s.x >= 1 && s.x <= 60 && s.y >= 1 && s.y <= 25 ? (board.elements[i] ?? 0) : 0
  const what = el === E.SCROLL ? 'Scroll' : el === E.OBJECT ? 'Object' : getElement(el).displayName
  return `${what} at (${s.x}, ${s.y})`
}

/** The `@` lookup name of a program (upper case), or null. */
export function programLookupName(code: ByteString): string | null {
  return programName(code)
}

/** History label of an editing session. */
export function sessionLabel(world: World, ref: CodeBufferRef): string {
  return `Edit program: ${programDisplayName(world.boards[ref.boardIndex], ref.statIndex)}`
}

/** Coalesce key of a program's sessions (a session sealed and resumed within 800 ms merges): its program identity, else its owner's place. */
export function sessionKey(world: World, ref: CodeBufferRef): string {
  const board = world.boards[ref.boardIndex]
  const pid = programIdAt(board, ref.statIndex)
  if (pid !== undefined) return `code:p${pid}`
  const owner = board && board.stats[ref.statIndex] ? codeOwnerOf(board, ref.statIndex) : ref.statIndex
  return `code:${ref.boardIndex}:${owner < 0 ? ref.statIndex : owner}`
}

/** `locked`: the document refused the transaction (a read-only tab; doc.begin already said why). */
export type PushResult = 'ok' | 'unchanged' | 'readonly' | 'locked' | 'missing' | 'too-long'

export interface CodeSessionOptions {
  /** Store subscription: code queued behind another gesture is written as soon as that gesture's transaction closes. */
  readonly subscribe?: (listener: (s: RootState, prev: RootState) => void) => () => void
  /** True while a pointer gesture (stroke, drag) is in progress. Default: the app pointer store's `dragging`. */
  readonly gestureActive?: () => boolean
}

/** Code waiting for another gesture's transaction to close. */
interface QueuedCode {
  readonly ref: CodeBufferRef
  readonly code: ByteString
  /** The world when it was queued (the ref is re-mapped from it). */
  readonly world: World
}

/**
 * Tracks the session transaction for the editor. Store-agnostic (takes a
 * getter) so it can be tested with a private store.
 */
export class CodeSession {
  private txn: Transaction | null = null
  /** Queued code per program (sessionKey), oldest first. */
  private readonly queued = new Map<string, QueuedCode>()
  private unsubscribe: (() => void) | null = null
  private readonly gestureActive: () => boolean

  constructor(
    private readonly get: () => RootState,
    private readonly opts: CodeSessionOptions = {},
  ) {
    this.gestureActive = opts.gestureActive ?? (() => pointerStore.getState().dragging)
  }

  /** True while the open document transaction is this session's. */
  get open(): boolean {
    return this.txn !== null && this.get().doc.txn === this.txn
  }

  /** True while code waits for another gesture's transaction to close. */
  get pending(): boolean {
    return this.queued.size > 0
  }

  /** Writes `code` into the program of `ref` inside the session transaction ('missing' for a parked buffer). */
  push(ref: CodeBufferRef, code: ByteString): PushResult {
    this.drain()
    const s = this.get()
    if (ref.parked) return 'missing'
    const board = s.doc.world.boards[ref.boardIndex]
    if (!board || !board.stats[ref.statIndex]) return 'missing'
    if (board.parseError !== undefined) return 'readonly'
    // A read-only tab (another tab holds the world's lock, §15.3): nothing would reach the document.
    if (isEditLocked(s)) return 'locked'
    if (code.length > MAX_PROGRAM_BYTES) return 'too-long'
    const key = sessionKey(s.doc.world, ref)
    if (resolveCode(board, ref.statIndex) === code) {
      // Typing undone back to the stored program: nothing to write later either.
      this.queued.delete(key)
      this.stopWaiting()
      return 'unchanged'
    }
    const fn = (w: World): World => withProgramCode(w, ref, code)
    // A placement prompt (ZZT "Always" flow) owns the open transaction: fold the code into it.
    if (s.editor.placementPrompt && s.doc.txn) {
      s.doc.update(fn)
      return 'ok'
    }
    // Another gesture (a stroke under the pointer) owns the open transaction: don't seal it; write the code after it.
    if (s.doc.txn && !this.open && this.gestureActive()) {
      this.queued.delete(key)
      // Named by its program's identity, so it is written to that program wherever the stroke leaves it.
      this.queued.set(key, { ref: identifyRef(s.doc.world, ref), code, world: s.doc.world })
      this.waitForClose()
      return 'ok'
    }
    this.queued.delete(key)
    this.stopWaiting()
    if (!this.open) {
      // A read-only tab refuses the transaction (doc.begin says why); never adopt another gesture's transaction.
      if (!s.doc.begin(sessionLabel(s.doc.world, ref), key, { boardIndex: ref.boardIndex })) {
        this.txn = null
        return 'locked'
      }
      this.txn = this.get().doc.txn
      if (!this.txn) return 'locked'
    }
    this.get().doc.update(fn)
    return 'ok'
  }

  /** Commits the session transaction (one history entry). */
  seal(): void {
    if (this.open) this.get().doc.commit()
    this.txn = null
    this.drain()
  }

  /**
   * Writes queued code once no transaction is open: one "Edit program" entry
   * per program (it coalesces with the session that follows, like a resumed
   * session). A program that vanished meanwhile drops its queued code.
   */
  private drain(): void {
    if (this.queued.size === 0) return
    const s0 = this.get()
    if (s0.doc.txn) return
    const items = [...this.queued.values()]
    this.queued.clear()
    this.stopWaiting()
    for (const q of items) {
      const s = this.get()
      const followed = followBufferRef(q.ref, q.world, s.doc.world)
      const ref = followed && !followed.parked ? followed : null
      const board = ref ? s.doc.world.boards[ref.boardIndex] : undefined
      if (!ref || !board || !board.stats[ref.statIndex] || board.parseError !== undefined) continue
      if (resolveCode(board, ref.statIndex) === q.code) continue
      s.doc.apply(sessionLabel(s.doc.world, ref), (w) => withProgramCode(w, ref, q.code), {
        boardIndex: ref.boardIndex,
        coalesceKey: sessionKey(s.doc.world, ref),
      })
    }
  }

  private waitForClose(): void {
    if (this.unsubscribe || !this.opts.subscribe) return
    this.unsubscribe = this.opts.subscribe((s, prev) => {
      if (s.doc.txn === null && prev.doc.txn !== null) this.drain()
    })
  }

  private stopWaiting(): void {
    if (this.queued.size > 0 || !this.unsubscribe) return
    const u = this.unsubscribe
    this.unsubscribe = null
    u()
  }
}
