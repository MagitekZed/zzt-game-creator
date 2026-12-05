/**
 * Pointer gestures (WP3): the gesture currently in progress (so Esc can
 * cancel it, UI-SPEC §4.3 step 2) and the incremental Stroke used by the
 * Pencil, the Eraser and right-button erase.
 *
 * A stroke is ONE document transaction (doc.begin on down, doc.update per
 * cell, doc.commit on up; §25.4): pointer samples are joined with Bresenham
 * lines (core linePoints) and every cell is acted on at most once per stroke.
 * Incremental gestures paint until the stat table is full and refuse the
 * cells after that (§7.0.6).
 */

import type { Board, World } from '../../core/model'
import { inBoard, tileIndex } from '../../core/model'
import { linePoints } from '../../core/ops'
import type { EditResult, Refusal } from '../../core/ops'
import type { CellPos } from '../../state/types'
import type { Transaction } from '../../state/slices/doc'
import type { GetState } from './shared'
import { announceRefusals, changedCellCount, replaceBoard } from './shared'

// ---------------------------------------------------------------------------
// Active gesture (Esc cascade step 2)
// ---------------------------------------------------------------------------

export interface ActiveGesture {
  /** Abandon the gesture (restore the document if it changed it). */
  cancel(): void
}

let active: ActiveGesture | null = null

export function beginGesture(g: ActiveGesture): void {
  if (active && active !== g) active.cancel()
  active = g
}

export function endGesture(g: ActiveGesture): void {
  if (active === g) active = null
}

/** Cancel the gesture in progress; true if there was one. */
export function cancelActiveGesture(): boolean {
  const g = active
  if (!g) return false
  active = null
  g.cancel()
  return true
}

export function hasActiveGesture(): boolean {
  return active !== null
}

// ---------------------------------------------------------------------------
// Stroke
// ---------------------------------------------------------------------------

/** A per-cell operation of a stroke (placeBrush / eraseAt bound to the brush). */
export type CellOp = (board: Board, x: number, y: number) => EditResult

export interface StrokeOptions {
  /** History label builder from the number of changed cells. */
  readonly label: (changedCells: number) => string
  /**
   * Compute every step from the transaction's base world instead of the
   * live one (Player brush: dragging moves the player continuously, only the
   * release counts, and cells crossed are not bulldozed; §7.0.1).
   */
  readonly fromBase?: boolean
}

export class Stroke implements ActiveGesture {
  private readonly visited = new Set<number>()
  private readonly refusals: Refusal[] = []
  private base: World | null = null
  last: CellPos | null = null
  /** Cells acted on (visited inside the board), in order. */
  readonly cells: CellPos[] = []
  private open = false
  /** The transaction this stroke began: it never writes into, relabels or closes another one (st-8). */
  private txn: Transaction | null = null

  constructor(
    private readonly get: GetState,
    private readonly op: CellOp,
    private readonly opts: StrokeOptions,
    readonly boardIndex: number = get().editor.boardIndex,
  ) {}

  get isOpen(): boolean {
    return this.open
  }

  begin(): void {
    const s = this.get()
    // A read-only tab refuses the transaction (with a HUD): the stroke then never opens.
    if (!s.doc.begin(this.opts.label(0), undefined, { boardIndex: this.boardIndex })) return
    this.txn = this.get().doc.txn
    this.base = this.get().doc.world
    this.open = true
    beginGesture(this)
  }

  /** True while the stroke's own transaction is still the open one. */
  private ownsTxn(): boolean {
    const t = this.get().doc.txn
    return t !== null && t === this.txn
  }

  /** Act on one cell (once per stroke). Returns the refusals of that cell. */
  applyCell(x: number, y: number): readonly Refusal[] {
    if (!this.open || !inBoard(x, y)) return []
    const s = this.get()
    if (!this.ownsTxn()) {
      // Something sealed the transaction under us (or opened another one): stop quietly.
      this.open = false
      endGesture(this)
      return []
    }
    this.last = { x, y }
    if (this.opts.fromBase) {
      // Every step restarts from the base world: only the final position counts.
      const base = this.base as World
      const res = this.op(base.boards[this.boardIndex], x, y)
      this.cells.push({ x, y })
      s.doc.update(() => replaceBoard(base, this.boardIndex, res.board))
      return res.report.refused
    }
    const i = tileIndex(x, y)
    if (this.visited.has(i)) return []
    this.visited.add(i)
    this.cells.push({ x, y })
    let refused: readonly Refusal[] = []
    s.doc.update((w) => {
      const res = this.op(w.boards[this.boardIndex], x, y)
      refused = res.report.refused
      return replaceBoard(w, this.boardIndex, res.board)
    })
    if (refused.length > 0) {
      this.refusals.push(...refused)
      announceRefusals(this.get, refused)
    }
    return refused
  }

  /** Join from the last cell to (x, y) with a Bresenham line, acting on every new cell. */
  lineTo(x: number, y: number, connectivity: 4 | 8): void {
    if (!this.open) return
    if (!this.last) {
      this.applyCell(x, y)
      return
    }
    if (this.opts.fromBase) {
      this.applyCell(x, y)
      return
    }
    const pts = linePoints(this.last.x, this.last.y, x, y, connectivity)
    for (const [px, py] of pts) this.applyCell(px, py)
    this.last = { x, y }
  }

  /** Number of cells whose tile differs from the start of the stroke. */
  changedCount(): number {
    const base = this.base
    if (!base) return 0
    const now = this.get().doc.world.boards[this.boardIndex]
    return changedCellCount(base.boards[this.boardIndex], now)
  }

  /** The board as it was when the stroke began. */
  baseBoard(): Board | undefined {
    return this.base?.boards[this.boardIndex]
  }

  get allRefusals(): readonly Refusal[] {
    return this.refusals
  }

  /** Close the transaction with its final label. Returns true when it produced a history entry. */
  commit(): boolean {
    if (!this.open) return false
    this.open = false
    endGesture(this)
    const s = this.get()
    if (!this.ownsTxn()) return false
    s.doc.relabel(this.opts.label(this.changedCount()))
    return s.doc.commit()
  }

  /** Leave the transaction open (a placement prompt takes it over) and stop tracking. */
  handOver(): void {
    if (!this.open) return
    this.open = false
    endGesture(this)
    const s = this.get()
    if (this.ownsTxn()) s.doc.relabel(this.opts.label(this.changedCount()))
  }

  cancel(): void {
    if (!this.open) return
    this.open = false
    endGesture(this)
    if (this.ownsTxn()) this.get().doc.cancel()
  }
}
