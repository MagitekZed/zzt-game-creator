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
 * Bound stats share one code (S-CODE-6): `setStatCode` writes the group
 * owner's code, so every member sees the edit.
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

/** Coalesce key of a program's sessions (a session sealed and resumed within 800 ms merges). */
export function sessionKey(world: World, ref: CodeBufferRef): string {
  const board = world.boards[ref.boardIndex]
  const owner = board && board.stats[ref.statIndex] ? codeOwnerOf(board, ref.statIndex) : ref.statIndex
  return `code:${ref.boardIndex}:${owner < 0 ? ref.statIndex : owner}`
}

export type PushResult = 'ok' | 'unchanged' | 'readonly' | 'missing' | 'too-long'

/**
 * Tracks the session transaction for the editor. Store-agnostic (takes a
 * getter) so it can be tested with a private store.
 */
export class CodeSession {
  private txn: Transaction | null = null

  constructor(private readonly get: () => RootState) {}

  /** True while the open document transaction is this session's. */
  get open(): boolean {
    return this.txn !== null && this.get().doc.txn === this.txn
  }

  /** Writes `code` into the program of `ref` inside the session transaction. */
  push(ref: CodeBufferRef, code: ByteString): PushResult {
    const s = this.get()
    const board = s.doc.world.boards[ref.boardIndex]
    if (!board || !board.stats[ref.statIndex]) return 'missing'
    if (board.parseError !== undefined) return 'readonly'
    if (code.length > MAX_PROGRAM_BYTES) return 'too-long'
    if (resolveCode(board, ref.statIndex) === code) return 'unchanged'
    const fn = (w: World): World => withProgramCode(w, ref, code)
    // A placement prompt (ZZT "Always" flow) owns the open transaction: fold the code into it.
    if (s.editor.placementPrompt && s.doc.txn) {
      s.doc.update(fn)
      return 'ok'
    }
    if (!this.open) {
      s.doc.begin(sessionLabel(s.doc.world, ref), sessionKey(s.doc.world, ref), { boardIndex: ref.boardIndex })
      this.txn = this.get().doc.txn
    }
    this.get().doc.update(fn)
    return 'ok'
  }

  /** Commits the session transaction (one history entry). */
  seal(): void {
    if (this.open) this.get().doc.commit()
    this.txn = null
  }
}
