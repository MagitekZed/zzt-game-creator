/**
 * Tool contract between the board canvas (WP2) and the tool modules (WP3).
 *
 * Written by the orchestrator before WP2/WP3 started so both can build in
 * parallel. WP3 owns this file afterwards; changes must stay compatible with
 * WP2's CanvasInputController and OverlayCanvas (UI-SPEC §7, §24.3 WP2/WP3).
 *
 * Flow: CanvasInputController turns DOM pointer/key events into Tool*Event
 * values (1-based board cells, pointer capture, coalesced events already
 * expanded) and calls the active tool module. Tools change the document only
 * through store actions (doc.begin/update/commit, doc.apply, editor.*), and
 * publish what the overlay should draw through `toolPreviewStore`. The
 * OverlayCanvas subscribes to that store imperatively (no React renders).
 */

import { createStore } from 'zustand/vanilla'
import type { RootState } from '../../state/store'
import type { CellPos, Rect, ToolId } from '../../state/types'

/** A pointer event in board terms. */
export interface ToolPointerEvent {
  /** Board cell under the pointer, 1-based, clamped to 1..60 × 1..25. */
  readonly cell: CellPos
  /** False when the pointer is outside the 60×25 playfield (cell is then clamped). */
  readonly inside: boolean
  /** Button that changed (down/up); for moves, the primary pressed button or -1. */
  readonly button: number
  /** DOM `buttons` bitmask. */
  readonly buttons: number
  readonly shift: boolean
  readonly ctrl: boolean
  readonly alt: boolean
  readonly meta: boolean
  readonly pointerType: 'mouse' | 'pen' | 'touch'
  readonly timeStamp: number
  // --- Optional extensions (WP3; WP2 may fill them, tools work without them) ---
  /** Pointer position in CSS px (viewport). Lets the Hand tool pan pixel-exactly; without it it pans in whole cells. */
  readonly clientX?: number
  readonly clientY?: number
  /** DOM `detail` click count on pointerdown (2 = double-click). Tools also detect double-clicks from timeStamp. */
  readonly clickCount?: number
  /** Select tool: the selection handle under the pointer, when WP2 hit-tests its 8 resize handles (§7.6). */
  readonly handle?: SelectionHandle
}

/** The 8 resize handles of a rectangular selection (UI-SPEC §7.6). */
export type SelectionHandle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'

/** A key event delivered to the active tool while the board has focus (before commands). */
export interface ToolKeyEvent {
  readonly key: string
  readonly code: string
  readonly shift: boolean
  readonly ctrl: boolean
  readonly alt: boolean
  readonly meta: boolean
  readonly repeat: boolean
}

/** Everything a tool may use. */
export interface ToolContext {
  /** Current store state (actions included). Always read fresh; never cache across events. */
  readonly getState: () => RootState
}

/** A cell the overlay draws as a translucent ghost of what would be placed. */
export interface PreviewCell {
  readonly x: number
  readonly y: number
  /** CP437 glyph and attribute to draw; omitted = outline-only marker. */
  readonly char?: number
  readonly attr?: number
}

export type ToolCursor =
  | 'default'
  | 'crosshair'
  | 'cell'
  | 'copy'
  | 'grab'
  | 'grabbing'
  | 'move'
  | 'text'
  | 'not-allowed'

/** What the overlay canvas should draw for the active tool right now. */
export interface ToolPreview {
  /** Ghost cells (brush preview under the pointer, line/rect/fill previews). */
  readonly ghost?: readonly PreviewCell[]
  /** Dashed outline of a shape or selection being dragged (board cells, inclusive). */
  readonly outline?: Rect
  /** Cells where the action would be refused (drawn with a red X). */
  readonly refused?: readonly CellPos[]
  /** Small label near the pointer, e.g. "12×6" or "Fill: 340 cells". */
  readonly label?: string
  /**
   * The previewed operation would be refused as a whole (stat budget, §7.0.6):
   * draw the ghost / outline in `--block` and the label as a refusal.
   */
  readonly blocked?: boolean
  /** Where the label belongs (default: next to the pointer / keyboard cursor). */
  readonly labelAt?: CellPos
}

/** A tool implementation. All handlers are synchronous and must never throw. */
export interface ToolModule {
  readonly id: ToolId
  onPointerDown(ev: ToolPointerEvent, ctx: ToolContext): void
  onPointerMove(ev: ToolPointerEvent, ctx: ToolContext): void
  onPointerUp(ev: ToolPointerEvent, ctx: ToolContext): void
  /** Pointer left the canvas, focus was lost, or Esc cancelled the gesture: abandon it (doc.cancel if open). */
  onCancel(ctx: ToolContext): void
  /** Tool-local keys (e.g. Shift to constrain, Enter to confirm text). Return true when handled. */
  onKey?(ev: ToolKeyEvent, ctx: ToolContext): boolean
  /** StatusBar hint for the current state, e.g. "Click to paint · Alt pick · Shift+click line". */
  hint(ctx: ToolContext): string
  /** CSS cursor for the canvas. */
  cursor(ctx: ToolContext): ToolCursor
}

/** Vanilla store the active tool writes its preview into; OverlayCanvas subscribes to it. */
export interface ToolPreviewState {
  readonly preview: ToolPreview | null
  readonly cursor: ToolCursor
  readonly hint: string
  setPreview(preview: ToolPreview | null): void
  setCursor(cursor: ToolCursor): void
  setHint(hint: string): void
}

export const toolPreviewStore = createStore<ToolPreviewState>()((set) => ({
  preview: null,
  cursor: 'default',
  hint: '',
  setPreview: (preview) => set({ preview }),
  setCursor: (cursor) => set({ cursor }),
  setHint: (hint) => set({ hint }),
}))
