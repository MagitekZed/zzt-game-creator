/**
 * Editor slice (UI-SPEC §24.2): board navigation, keyboard cursor, modality,
 * modes, tool + options, brush/choice colour/slots (§6), selection (§8.1),
 * float (§8.3), shape anchor, text caret, inspected cell, placement prompt
 * (§10.4) and the overlay leader key.
 *
 * Engine rules are not re-implemented here: colour derivation uses
 * core/elements (editorPlacementColor, EDITOR_PATTERNS, …); stat lookup and
 * templates use core/ops (statAt, statTemplate) and editorPlacementStatParams.
 * Tool-level operations go through `EditorServices`, which WP3 installs with
 * `installEditorServices` at startup (from its registerCommands):
 * - floatOps: defaults to CORE_FLOAT_OPS (core copyRegion / deleteRegion /
 *   pasteClip); WP3 may replace it (e.g. a Move that keeps stat indices);
 * - plotAtCursor (Draw mode, ZZT Shift+arrows) and cancelGesture (Esc):
 *   no default; without them those actions do nothing.
 */

import type { Board, World } from '../../core/model'
import { BOARD_HEIGHT, BOARD_TILES, BOARD_WIDTH, inBoard, tileIndex } from '../../core/model'
import {
  COLOR_CHOICE_ON_BLACK,
  COLOR_CHOICE_ON_CHOICE,
  COLOR_WHITE_ON_CHOICE,
  E,
  EDITOR_DEFAULT_COLOR,
  EDITOR_PATTERNS,
  E_TEXT_MAX,
  E_TEXT_MIN,
  editorPlacementColor,
  editorPlacementStatParams,
  editorTextElement,
  getElement,
  isTextElement,
} from '../../core/elements'
import { PLAYER_START_X, PLAYER_START_Y } from '../../core/create'
import { bstrToUnicode } from '../../core/cp437'
import { copyRegion, deleteRegion, freeStatSlots, pasteClip, statAt, statTemplate } from '../../core/ops'
import { clipWithoutIdentity, noteCutPasted, prepareClipForPaste, settleStampedIdentity, stampPutBackIdentity } from '../identity'
import type { MarkedClip } from '../identity'
import type { Clip, FloodMode } from '../../core/ops'
import type { RootState, SliceCreator, StoreGet } from '../store'
import type {
  BoardSwitchVia,
  Brush,
  BrushSource,
  CellPos,
  CellRef,
  ChoiceColour,
  ClipRef,
  EditorMeta,
  EditorMode,
  Float,
  FloatOptionKey,
  Modality,
  PromptField,
  PromptState,
  Rect,
  Selection,
  ShapeAnchor,
  StatTemplate,
  TextCaret,
  ToolId,
  ToolOptions,
} from '../types'
import { PATTERN_COUNT, SLOT_COUNT } from '../types'
import { pointerStore } from './pointer'
import { isEditLocked } from './docLock'

// ---------------------------------------------------------------------------
// State and actions
// ---------------------------------------------------------------------------

export interface EditorState {
  readonly boardIndex: number
  readonly lastBoardIndex: number | null
  /** Keyboard cursor on the current board (mirrors doc.meta.cursorByBoard). */
  readonly cursor: CellPos
  readonly modality: Modality
  readonly mode: EditorMode
  readonly tool: ToolId
  /** Tool active before the last setTool (eyedropper "returns to the tool"). */
  readonly previousTool: ToolId | null
  readonly toolOptions: ToolOptions
  readonly brush: Brush
  readonly choice: ChoiceColour
  readonly zztColours: boolean
  /** 10 recent full brushes, most recent first (§6.4). */
  readonly slots: readonly (Brush | null)[]
  /** Unified chip index: 0..4 patterns 1–5, 5..14 slots[0..9], -1 none. */
  readonly slotIndex: number
  readonly slotsLocked: boolean
  readonly selection: Selection | null
  readonly float: Float | null
  readonly shapeAnchor: ShapeAnchor | null
  readonly textCaret: TextCaret | null
  readonly inspected: CellRef | null
  readonly inspectorPinned: boolean
  readonly placementPrompt: PromptState | null
  readonly leader: 'O' | null
  /** Last board switch (board toast / crossfade decide from `via`). */
  readonly lastSwitch: { readonly via: BoardSwitchVia; readonly at: number } | null
}

export interface EditorActions {
  switchBoard(i: number, opts?: { via?: BoardSwitchVia }): boolean
  goLastBoard(): boolean
  /** Keyboard movement: clamps, keeps the text caret's start column, makes the inspector follow (setting). */
  moveCursor(dx: number, dy: number): void
  setCursor(x: number, y: number): void
  setModality(m: Modality): void
  setMode(m: EditorMode): void
  /** Switching tools commits a float and clears a shape anchor (§8.3). */
  setTool(t: ToolId): void
  setToolOption<K extends keyof ToolOptions>(k: K, v: ToolOptions[K]): void
  /** Set the brush exactly; auto-pushes to slots for palette/menu/eyedropper/pickup sources (§6.4). */
  setBrush(b: Omit<Brush, 'source'> | Brush, source: BrushSource): void
  /** Choose an element: the brush colour is re-derived from the choice colour (§6.1). */
  setElement(id: number, source?: BrushSource): void
  /** Eyedropper / pick-up at (x, y) on the current board (§7.7, §6.1 eyedropper reversal). */
  pickTile(x: number, y: number, opts?: { colourOnly?: boolean; source?: BrushSource }): void
  setChoice(c: ChoiceColour): void
  cycleFg(dir: 1 | -1): void
  cycleBg(dir: 1 | -1): void
  swapColours(): void
  toggleBlink(): void
  toggleZztColours(): void
  /** Unified index: 0..4 patterns, 5..14 slots. */
  selectSlot(i: number): void
  cycleSlot(dir: 1 | -1): void
  /** Push the tile under the cursor into the slots, even when locked. */
  acquire(): void
  toggleSlotLock(): void
  setSelection(sel: Selection | null): void
  /** Flood-select from (x, y): ZZT match (same element + colour; Empty matches any Empty) or same element. */
  selectFlood(x: number, y: number, mode?: FloodMode): void
  /** Select every cell with the same element and colour as (x, y). */
  selectSimilar(x: number, y: number): void
  clearSelection(): void
  /**
   * Lift the selection into a float (Move) or a copy offset +1,+1 (Duplicate). Needs floatOps.
   * False when nothing was lifted (no selection, opaque board, or the document refused the transaction).
   * A Move's clip keeps the stats' identities (state/identity.ts), so the stamp puts the same stats
   * back and everything that follows them (ignores, code tabs) stays with them; a Duplicate's has none.
   */
  liftFloat(opts?: { copy?: boolean }): boolean
  /**
   * Paste a clip as a float at the cursor (keyboard) / hover cell (mouse), or `at`. False when refused.
   * The clip keeps stat identities only for the first paste of a Cut that is still in effect
   * (identity.prepareClipForPaste): every other paste makes new stats running new programs.
   */
  pasteFloat(clip: ClipRef, opts?: { inPlace?: boolean; at?: CellPos }): boolean
  moveFloat(dx: number, dy: number): void
  setFloatOption<K extends FloatOptionKey>(k: K, v: Float[K]): void
  /** Stamp the float and commit its transaction; false (float kept, HUD shows why) when the stamp is refused. */
  commitFloat(): boolean
  /**
   * Drop the float and restore the board byte-exactly (cancels its transaction).
   * The selection held before the float was made comes back (§4.3: clearing it is the next Esc).
   */
  cancelFloat(): boolean
  /**
   * Implicit commit (tool switch, board switch, a new document change):
   * commit the float, or cancel it when the commit is refused, so no float
   * ever outlives its transaction. No-op without a float.
   */
  settleFloat(): void
  /** Low-level float setter for tool services (WP3). Prefer liftFloat/pasteFloat. */
  setFloat(f: Float | null): void
  setShapeAnchor(a: ShapeAnchor | null): void
  setTextCaret(c: TextCaret | null): void
  /** Inspect a cell; `auto` changes (cursor-follow, placement) are ignored while pinned. */
  inspect(ref: CellRef | null, opts?: { auto?: boolean }): void
  pinInspector(b: boolean): void
  /**
   * Start the placement prompt for the stat element at `ref` (§10.4). The
   * caller has placed it inside an OPEN doc transaction (`doc.begin` +
   * `doc.update`), which advancePrompt commits and cancelPrompt cancels.
   * With no fields to visit the transaction is committed at once.
   */
  startPrompt(ref: CellRef): void
  advancePrompt(): void
  /** Accept the open prompt as it is (commits the placement transaction). */
  acceptPrompt(): void
  /** Esc: remove the placed stat; no history (§10.4). */
  cancelPrompt(): void
  setLeader(l: 'O' | null): void
}

export type EditorSlice = EditorState & EditorActions

// ---------------------------------------------------------------------------
// Services (WP3)
// ---------------------------------------------------------------------------

/** Result of stamping a float (core pasteClip). */
export type FloatStampResult =
  | { readonly board: Board; readonly label?: string; readonly messages?: readonly string[] }
  | { readonly refused: string }

/** Pure float operations backed by src/core/ops (copyRegion, pasteClip, …). */
export interface FloatOps {
  /** Clip of the selected cells (core copyRegion; the player is recorded as its Under tile). */
  copy(board: Board, selection: Selection, source: { readonly worldId: string; readonly boardIndex: number }): ClipRef
  /** The board after lifting the selection (Move, §8.2: vacated stat cells reveal Under, statless cells get the erase rule). */
  lift(board: Board, selection: Selection): Board
  /** The board with the float stamped at float.x/float.y (§8.4), or a refusal (stat budget). */
  stamp(board: Board, float: Float, world: World): FloatStampResult
}

export interface EditorServices {
  readonly floatOps?: FloatOps
  /** Esc cascade step 2: cancel a pointer gesture in progress (shape drag, stroke). Returns true if one was cancelled. */
  readonly cancelGesture?: () => boolean
  /** Plot the brush at the keyboard cursor (Draw mode moves, ZZT Shift+arrows). */
  readonly plotAtCursor?: (get: StoreGet) => void
}

/** A clip produced by core copyRegion (floats created by the store always hold one). */
export function isCoreClip(c: ClipRef): c is Clip {
  const x = c as Partial<Clip>
  return x.mask instanceof Uint8Array && x.elements instanceof Uint8Array && x.colors instanceof Uint8Array && Array.isArray(x.stats)
}

/**
 * Default float operations backed by src/core/ops. Known gap (UI-SPEC §8.2):
 * a Move lifts with deleteRegion and stamps with pasteClip, so moved stats
 * are appended (stat indices / tick order are not preserved). WP3 can install
 * a better `lift`/`stamp` pair.
 */
export const CORE_FLOAT_OPS: FloatOps = Object.freeze({
  copy(board: Board, selection: Selection): ClipRef {
    const rect = selection.bounds ?? { x: 1, y: 1, w: BOARD_WIDTH, h: BOARD_HEIGHT }
    return copyRegion(board, rect, { mask: selection.mask })
  },
  lift(board: Board, selection: Selection): Board {
    if (!selection.bounds) return board
    return deleteRegion(board, selection.bounds, { mask: selection.mask }).board
  },
  stamp(board: Board, float: Float): FloatStampResult {
    const clip = float.clip
    if (!isCoreClip(clip)) return { refused: "This clip can't be pasted" }
    const { board: next, report } = pasteClip(board, clip, float.x, float.y, { skipEmpty: float.skipEmpty, under: float.underMode })
    if (report.statsShort > 0) return { refused: `Needs ${clip.stats.length} stats · ${freeStatSlots(board)} free` }
    const verb = float.origin === 'move' ? 'Move' : float.origin === 'duplicate' ? 'Duplicate' : 'Paste'
    const n = clip.stats.length
    const messages: string[] = []
    if (report.refused.some((r) => r.reason === 'player')) messages.push("The player's cell was skipped; the player stays where it is.")
    if (report.offBoard > 0) messages.push(`${report.offBoard} cell${report.offBoard === 1 ? ' was' : 's were'} outside the board and left out.`)
    return { board: next, label: `${verb} ${clip.w}×${clip.h}${n ? ` (${n} stat${n === 1 ? '' : 's'})` : ''}`, messages }
  },
})

let services: EditorServices = { floatOps: CORE_FLOAT_OPS }

/** Install (merge) editor services; returns a function restoring the previous set. */
export function installEditorServices(s: EditorServices): () => void {
  const prev = services
  services = { ...services, ...s }
  return () => {
    services = prev
  }
}

export function getEditorServices(): EditorServices {
  return services
}

// ---------------------------------------------------------------------------
// Pure helpers (exported for tests and other WPs)
// ---------------------------------------------------------------------------

export const DEFAULT_CURSOR: CellPos = Object.freeze({ x: PLAYER_START_X, y: PLAYER_START_Y })

export const DEFAULT_TOOL_OPTIONS: ToolOptions = Object.freeze({
  pencilAffect: 'tile',
  lineConnectivity: 'auto',
  rectFilled: false,
  fillMode: 'zzt',
  selectMode: 'replace',
  eyedropperMode: 'tile',
  textEnter: 'newline',
})

/** Yellow on black ($0E), ZZT's starting cursorColor. */
export const DEFAULT_CHOICE: ChoiceColour = Object.freeze(choiceFromByte(EDITOR_DEFAULT_COLOR))

export function clampX(x: number): number {
  return Math.max(1, Math.min(BOARD_WIDTH, Math.trunc(x)))
}

export function clampY(y: number): number {
  return Math.max(1, Math.min(BOARD_HEIGHT, Math.trunc(y)))
}

/** The exact attribute byte of a choice colour. */
export function choiceToByte(c: ChoiceColour): number {
  return (c.blink ? 0x80 : 0) | ((c.bg & 7) << 4) | (c.fg & 15)
}

export function choiceFromByte(b: number): ChoiceColour {
  return { fg: b & 15, bg: (b >> 4) & 7, blink: (b & 0x80) !== 0 }
}

/** §6.5: fg 9–15 → 47–53; 1–7 → as fg+8; 0 and 8 → white on black (53). */
export function textElementForFg(fg: number): number {
  const f = fg & 15
  if (f >= 9) return editorTextElement(f)
  if (f >= 1 && f <= 7) return editorTextElement(f + 8)
  return E_TEXT_MAX
}

/** The choice fg a text element corresponds to (47 → 9 … 53 → 15). */
export function textFgForElement(id: number): number {
  return Math.max(E_TEXT_MIN, Math.min(E_TEXT_MAX, id)) - E_TEXT_MIN + 9
}

/** Default text-brush character: a space, i.e. a solid block of the text style's background. */
export const DEFAULT_TEXT_CHAR = 0x20

/**
 * The colour a newly chosen element gets (UI-SPEC §6.1 table):
 * - text 47..53: the colour byte is the character;
 * - Player: always $1F (ZZT resets it at play start);
 * - Empty: the exact choice colour (its hidden colour);
 * - ZZT colours off: the exact choice colour;
 * - ZZT colours on: EditorLoop's rule via core editorPlacementColor —
 *   $FF choice fg on black, $FE white on (fg & 7), fixed colours literal.
 */
export function deriveBrushColour(element: number, choice: ChoiceColour, zztColours: boolean, char?: number): number {
  if (isTextElement(element)) return (char ?? DEFAULT_TEXT_CHAR) & 0xff
  if (element === E.PLAYER) return getElement(E.PLAYER).color
  const exact = choiceToByte(choice)
  if (element === E.EMPTY || !zztColours) return exact
  const def = getElement(element).color
  const fg = choice.fg & 15
  if (def === COLOR_CHOICE_ON_BLACK) return editorPlacementColor(element, fg)
  // ZZT only offers $09..$0F; (fg & 7) | 8 gives "white on (fg & 7)" for every fg 0..15.
  if (def === COLOR_WHITE_ON_CHOICE) return editorPlacementColor(element, (fg & 7) | 8)
  if (def === COLOR_CHOICE_ON_CHOICE) return editorPlacementColor(element, fg | 8)
  return editorPlacementColor(element, fg)
}

/** The stat template a newly chosen element starts with: the world's remembered template, else ZZT's EditorStatSettings seed. */
export function defaultStatTemplate(element: number, meta?: Pick<EditorMeta, 'elementTemplates'>): StatTemplate | undefined {
  const remembered = meta?.elementTemplates[element]
  const params = editorPlacementStatParams(element)
  if (!params) return undefined
  return remembered ?? { ...params }
}

export function brushForElement(
  element: number,
  choice: ChoiceColour,
  zztColours: boolean,
  source: BrushSource,
  opts: { meta?: Pick<EditorMeta, 'elementTemplates'>; char?: number } = {},
): Brush {
  const text = isTextElement(element)
  const char = text ? (opts.char ?? DEFAULT_TEXT_CHAR) & 0xff : undefined
  const stat = defaultStatTemplate(element, opts.meta)
  return {
    element,
    colour: deriveBrushColour(element, choice, zztColours, char),
    ...(stat ? { stat } : {}),
    ...(char !== undefined ? { char } : {}),
    source,
  }
}

/** Content key for slot de-duplication (source ignored). */
export function brushKey(b: Brush): string {
  const s = b.stat
  const stat = s ? [s.cycle, s.p1, s.p2, s.p3, s.stepX, s.stepY, s.code ?? '', s.shareCode ? 1 : 0].join(',') : ''
  return `${b.element}:${b.colour}:${b.char ?? ''}:${stat}`
}

/** Push a brush to the front of the slots (dedupe moves it to the front; 10 max). */
export function pushSlot(slots: readonly (Brush | null)[], b: Brush): (Brush | null)[] {
  const key = brushKey(b)
  const rest = slots.filter((x): x is Brush => x !== null && brushKey(x) !== key)
  const slotBrush: Brush = { ...b, source: 'slot' }
  const next: (Brush | null)[] = [slotBrush, ...rest].slice(0, SLOT_COUNT)
  while (next.length < SLOT_COUNT) next.push(null)
  return next
}

/** GetStatIdAt (core statAt): the lowest stat index at (x, y), or -1. */
export function statIndexAt(board: Board, x: number, y: number): number {
  return Number.isInteger(x) && Number.isInteger(y) ? statAt(board, x, y) : -1
}

/** The @name on a program's first line (effective name for display), or ''. */
export function programName(code: string): string {
  if (!code.startsWith('@')) return ''
  const end = code.indexOf('\r')
  return bstrToUnicode(code.slice(1, end < 0 ? undefined : end)).trim()
}

/**
 * What the eyedropper picks at (x, y) (§7.7, §6.1): the tile as a brush (with
 * its stat template, code by value) and the choice colour it implies
 * ($FE elements set fg = bg | 8; text elements their text colour; others
 * fg/bg/blink as stored).
 */
export function pickFromTile(board: Board, x: number, y: number, current: ChoiceColour): { brush: Omit<Brush, 'source'>; choice: ChoiceColour } | null {
  const i = tileIndex(x, y)
  if (i < 0) return null
  const element = board.elements[i]
  const colour = board.colors[i]
  if (isTextElement(element)) {
    return { brush: { element, colour, char: colour }, choice: { fg: textFgForElement(element), bg: 0, blink: false } }
  }
  const def = getElement(element).color
  const choice = def === COLOR_WHITE_ON_CHOICE ? { ...current, fg: ((colour >> 4) & 7) | 8 } : choiceFromByte(colour)
  if (element === E.PLAYER) return { brush: { element, colour }, choice }
  let stat: StatTemplate | undefined
  const si = statIndexAt(board, x, y)
  if (si > 0) {
    // Core statTemplate: Leader/Follower dropped, code by value (bind-aware).
    const t = statTemplate(board, si)
    const code = t.code ?? ''
    const name = programName(code)
    stat = {
      cycle: t.cycle ?? board.stats[si].cycle,
      p1: t.p1,
      p2: t.p2,
      p3: t.p3,
      stepX: t.stepX,
      stepY: t.stepY,
      ...(code !== '' ? { code, codeSource: `#${si}${name ? ` @${name}` : ''}` } : {}),
    }
  } else {
    stat = defaultStatTemplate(element)
  }
  return { brush: { element, colour, ...(stat ? { stat } : {}) }, choice }
}

/** Bounds and count of a mask. */
export function maskBounds(mask: Uint8Array): { bounds: Rect | null; count: number } {
  let x1 = BOARD_WIDTH + 1
  let y1 = BOARD_HEIGHT + 1
  let x2 = 0
  let y2 = 0
  let count = 0
  for (let i = 0; i < BOARD_TILES; i++) {
    if (!mask[i]) continue
    count++
    const x = (i % BOARD_WIDTH) + 1
    const y = Math.floor(i / BOARD_WIDTH) + 1
    if (x < x1) x1 = x
    if (x > x2) x2 = x
    if (y < y1) y1 = y
    if (y > y2) y2 = y
  }
  return { bounds: count ? { x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1 } : null, count }
}

/** A selection from a mask (the mask is adopted; do not write to it afterwards). */
export function selectionFromMask(mask: Uint8Array, anchor?: CellPos): Selection {
  const { bounds, count } = maskBounds(mask)
  return anchor ? { mask, bounds, count, anchor } : { mask, bounds, count }
}

/** A rectangular selection between two corners (inclusive, clamped to the board). */
export function rectSelection(a: CellPos, b: CellPos, anchor?: CellPos): Selection {
  const x1 = clampX(Math.min(a.x, b.x))
  const x2 = clampX(Math.max(a.x, b.x))
  const y1 = clampY(Math.min(a.y, b.y))
  const y2 = clampY(Math.max(a.y, b.y))
  const mask = new Uint8Array(BOARD_TILES)
  for (let y = y1; y <= y2; y++) mask.fill(1, (y - 1) * BOARD_WIDTH + (x1 - 1), (y - 1) * BOARD_WIDTH + x2)
  const sel: Selection = { mask, bounds: { x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1 }, count: (x2 - x1 + 1) * (y2 - y1 + 1) }
  return anchor ? { ...sel, anchor } : sel
}

/** Does the tile at index j match the flood start? Same rule as core floodFill (EditorFloodFill, §7.5). */
function floodMatcher(board: Board, start: number, mode: FloodMode): (j: number) => boolean {
  const el = board.elements[start]
  const col = board.colors[start]
  if (mode === 'sameElement' || el === E.EMPTY) return (j) => board.elements[j] === el
  return (j) => board.elements[j] === el && board.colors[j] === col
}

/** 4-way flood region from (x, y) as a mask. */
export function floodMask(board: Board, x: number, y: number, mode: FloodMode = 'zzt'): Uint8Array {
  const mask = new Uint8Array(BOARD_TILES)
  const start = tileIndex(x, y)
  if (start < 0) return mask
  const match = floodMatcher(board, start, mode)
  const stack = [start]
  mask[start] = 1
  while (stack.length) {
    const i = stack.pop() as number
    const cx = i % BOARD_WIDTH
    const cy = Math.floor(i / BOARD_WIDTH)
    const visit = (j: number): void => {
      if (!mask[j] && match(j)) {
        mask[j] = 1
        stack.push(j)
      }
    }
    if (cx > 0) visit(i - 1)
    if (cx < BOARD_WIDTH - 1) visit(i + 1)
    if (cy > 0) visit(i - BOARD_WIDTH)
    if (cy < BOARD_HEIGHT - 1) visit(i + BOARD_WIDTH)
  }
  return mask
}

/** Every cell with the same element and colour byte as (x, y). */
export function similarMask(board: Board, x: number, y: number): Uint8Array {
  const mask = new Uint8Array(BOARD_TILES)
  const start = tileIndex(x, y)
  if (start < 0) return mask
  const el = board.elements[start]
  const col = board.colors[start]
  for (let j = 0; j < BOARD_TILES; j++) if (board.elements[j] === el && board.colors[j] === col) mask[j] = 1
  return mask
}

/** Placement prompt fields in ZZT's order (P1 → code → P2 → bullet type → direction → board), from the element's prompt names. */
export function promptFieldsFor(element: number): PromptField[] {
  const d = getElement(element)
  const fields: PromptField[] = []
  if (d.param1Name) fields.push('p1')
  if (d.paramTextName) fields.push('code')
  if (d.param2Name) fields.push('p2')
  if (d.paramBulletTypeName) fields.push('bulletType')
  if (d.paramDirName) fields.push('direction')
  if (d.paramBoardName) fields.push('board')
  return fields
}

/** Cells of a w×h float at (x, y) that fall outside the board. */
export function floatClippedCells(x: number, y: number, w: number, h: number): number {
  const ox = Math.max(0, Math.min(x + w - 1, BOARD_WIDTH) - Math.max(x, 1) + 1)
  const oy = Math.max(0, Math.min(y + h - 1, BOARD_HEIGHT) - Math.max(y, 1) + 1)
  return w * h - ox * oy
}

/** Clamp a float position so at least one cell stays on the board (§8.2). */
export function clampFloatPos(x: number, y: number, w: number, h: number): CellPos {
  return { x: Math.max(2 - w, Math.min(BOARD_WIDTH, Math.trunc(x))), y: Math.max(2 - h, Math.min(BOARD_HEIGHT, Math.trunc(y))) }
}

/** Editor fields reset when a world is loaded (navigation, gestures, inspection). */
export function editorStateForWorld(world: World, meta: EditorMeta): Partial<EditorState> {
  const boardIndex = Math.max(0, Math.min(world.boards.length - 1, world.info.currentBoard))
  return {
    boardIndex,
    lastBoardIndex: null,
    cursor: meta.cursorByBoard[boardIndex] ?? DEFAULT_CURSOR,
    mode: 'normal',
    selection: null,
    float: null,
    shapeAnchor: null,
    textCaret: null,
    inspected: null,
    inspectorPinned: false,
    placementPrompt: null,
    leader: null,
    lastSwitch: { via: 'load', at: Date.now() },
  }
}

function replaceBoard(world: World, i: number, board: Board): World {
  if (world.boards[i] === board) return world
  const boards = world.boards.slice()
  boards[i] = board
  return { ...world, boards }
}

/** Sources whose brush changes auto-push into the slots (§6.4). */
const AUTO_PUSH_SOURCES: ReadonlySet<BrushSource> = new Set<BrushSource>(['palette', 'menu', 'eyedropper', 'pickup', 'drop'])

// ---------------------------------------------------------------------------
// Slice
// ---------------------------------------------------------------------------

export const createEditorSlice: SliceCreator<EditorSlice> = (set, get) => {
  const setEditor = (p: Partial<EditorState> | ((e: EditorState, s: RootState) => Partial<EditorState>)): void =>
    set((s) => ({ editor: { ...s.editor, ...(typeof p === 'function' ? p(s.editor, s) : p) } }))

  const currentBoard = (): Board | undefined => {
    const s = get()
    return s.doc.world.boards[s.editor.boardIndex]
  }

  /** Re-derive the brush colour (and text element) after the choice colour or ZZT-colours toggle changed. */
  const rederive = (e: EditorState, choice: ChoiceColour, zztColours: boolean): Partial<EditorState> => {
    const b = e.brush
    if (isTextElement(b.element)) {
      const element = textElementForFg(choice.fg)
      return { choice, zztColours, brush: { ...b, element } }
    }
    return { choice, zztColours, brush: { ...b, colour: deriveBrushColour(b.element, choice, zztColours, b.char) } }
  }

  const writeCursor = (x: number, y: number, keepCaretStart: boolean): void => {
    const cx = clampX(x)
    const cy = clampY(y)
    set((s) => {
      const e = s.editor
      const cursor = { x: cx, y: cy }
      const textCaret = e.mode === 'text' ? { x: cx, y: cy, startX: keepCaretStart && e.textCaret ? e.textCaret.startX : cx } : e.textCaret
      return {
        editor: { ...e, cursor, textCaret },
        doc: { ...s.doc, meta: { ...s.doc.meta, cursorByBoard: { ...s.doc.meta.cursorByBoard, [e.boardIndex]: cursor } } },
      }
    })
  }

  return {
    boardIndex: 0,
    lastBoardIndex: null,
    cursor: DEFAULT_CURSOR,
    modality: 'keyboard',
    mode: 'normal',
    tool: 'pencil',
    previousTool: null,
    toolOptions: DEFAULT_TOOL_OPTIONS,
    brush: brushForElement(E.SOLID, DEFAULT_CHOICE, true, 'default'),
    choice: DEFAULT_CHOICE,
    zztColours: true,
    slots: Array.from({ length: SLOT_COUNT }, () => null),
    slotIndex: 0,
    slotsLocked: false,
    selection: null,
    float: null,
    shapeAnchor: null,
    textCaret: null,
    inspected: null,
    inspectorPinned: false,
    placementPrompt: null,
    leader: null,
    lastSwitch: null,

    switchBoard(i, opts = {}) {
      const s = get()
      if (!Number.isInteger(i) || i < 0 || i >= s.doc.world.boards.length) return false
      if (i === s.editor.boardIndex) return false
      s.editor.settleFloat()
      if (get().editor.placementPrompt) get().editor.acceptPrompt()
      setEditor((e, st) => ({
        lastBoardIndex: e.boardIndex,
        boardIndex: i,
        cursor: st.doc.meta.cursorByBoard[i] ?? DEFAULT_CURSOR,
        selection: null,
        shapeAnchor: null,
        textCaret: null,
        mode: e.mode === 'text' ? 'normal' : e.mode,
        lastSwitch: { via: opts.via ?? 'api', at: Date.now() },
      }))
      return true
    },

    goLastBoard() {
      const last = get().editor.lastBoardIndex
      if (last === null) return false
      return get().editor.switchBoard(last, { via: 'last' })
    },

    moveCursor(dx, dy) {
      const e = get().editor
      writeCursor(e.cursor.x + dx, e.cursor.y + dy, true)
      const s = get()
      if (s.prefs.inspectorFollowsCursor && !s.editor.inspectorPinned) {
        setEditor((ed) => ({ inspected: { boardIndex: ed.boardIndex, x: ed.cursor.x, y: ed.cursor.y } }))
      }
    },

    setCursor(x, y) {
      writeCursor(x, y, false)
    },

    setModality(m) {
      if (get().editor.modality !== m) setEditor({ modality: m })
    },

    setMode(m) {
      setEditor((e) => ({
        mode: m,
        textCaret: m === 'text' ? { x: e.cursor.x, y: e.cursor.y, startX: e.cursor.x } : null,
      }))
    },

    setTool(t) {
      const e = get().editor
      if (e.tool === t) return
      e.settleFloat()
      setEditor((ed) => ({
        tool: t,
        previousTool: ed.tool,
        shapeAnchor: null,
        ...(ed.mode === 'text' && t !== 'text' ? { mode: 'normal' as const, textCaret: null } : {}),
      }))
    },

    setToolOption(k, v) {
      setEditor((e) => ({ toolOptions: { ...e.toolOptions, [k]: v } }))
    },

    setBrush(b, source) {
      const brush: Brush = { ...b, source }
      setEditor((e) => ({
        brush,
        slotIndex: source === 'slot' || source === 'pattern' ? e.slotIndex : -1,
        slots: AUTO_PUSH_SOURCES.has(source) && !e.slotsLocked ? pushSlot(e.slots, brush) : e.slots,
      }))
    },

    setElement(id, source = 'palette') {
      const s = get()
      const e = s.editor
      let choice = e.choice
      if (isTextElement(id)) choice = { ...choice, fg: textFgForElement(id) }
      const brush = brushForElement(id, choice, e.zztColours, source, { meta: s.doc.meta, char: e.brush.char })
      if (choice !== e.choice) setEditor({ choice })
      get().editor.setBrush(brush, source)
    },

    pickTile(x, y, opts = {}) {
      const board = currentBoard()
      if (!board || !inBoard(x, y)) return
      const e = get().editor
      const picked = pickFromTile(board, x, y, e.choice)
      if (!picked) return
      if (opts.colourOnly) {
        setEditor((ed) => rederive(ed, picked.choice, ed.zztColours))
        return
      }
      setEditor({ choice: picked.choice })
      get().editor.setBrush(picked.brush, opts.source ?? 'eyedropper')
    },

    setChoice(c) {
      const choice = { fg: c.fg & 15, bg: c.bg & 7, blink: c.blink }
      setEditor((e) => rederive(e, choice, e.zztColours))
    },

    cycleFg(dir) {
      const s = get()
      const fg = s.editor.choice.fg
      let next: number
      if (s.prefs.keymap === 'zzt') {
        // ZZT's C: cycles the editor colours 9..15 only.
        next = fg < 9 || fg > 15 ? (dir > 0 ? 9 : 15) : ((fg - 9 + dir + 7) % 7) + 9
      } else {
        next = (fg + dir + 16) % 16
      }
      get().editor.setChoice({ ...s.editor.choice, fg: next })
    },

    cycleBg(dir) {
      const c = get().editor.choice
      get().editor.setChoice({ ...c, bg: (c.bg + dir + 8) % 8 })
    },

    swapColours() {
      const c = get().editor.choice
      get().editor.setChoice({ fg: c.bg, bg: c.fg & 7, blink: c.blink })
      if (c.fg >= 8) get().view.toast({ kind: 'info', message: 'Backgrounds can only use the 8 dark colours.' })
    },

    toggleBlink() {
      const c = get().editor.choice
      get().editor.setChoice({ ...c, blink: !c.blink })
    },

    toggleZztColours() {
      setEditor((e) => rederive(e, e.choice, !e.zztColours))
    },

    selectSlot(i) {
      const s = get()
      const e = s.editor
      if (i >= 0 && i < PATTERN_COUNT) {
        const brush = brushForElement(EDITOR_PATTERNS[i], e.choice, e.zztColours, 'pattern', { meta: s.doc.meta })
        setEditor({ slotIndex: i })
        get().editor.setBrush(brush, 'pattern')
        return
      }
      const slot = e.slots[i - PATTERN_COUNT]
      if (!slot) return
      setEditor({ slotIndex: i })
      get().editor.setBrush(slot, 'slot')
    },

    cycleSlot(dir) {
      const s = get()
      const e = s.editor
      const candidates: number[] = [0, 1, 2, 3, 4]
      if (s.prefs.keymap === 'zzt') {
        if (e.slots[0]) candidates.push(PATTERN_COUNT)
      } else {
        e.slots.forEach((b, k) => {
          if (b) candidates.push(PATTERN_COUNT + k)
        })
      }
      const pos = candidates.indexOf(e.slotIndex)
      const next = pos < 0 ? (dir > 0 ? 0 : candidates.length - 1) : (pos + dir + candidates.length) % candidates.length
      get().editor.selectSlot(candidates[next])
    },

    acquire() {
      const board = currentBoard()
      const e = get().editor
      if (!board) return
      const picked = pickFromTile(board, e.cursor.x, e.cursor.y, e.choice)
      if (!picked) return
      setEditor((ed) => ({ slots: pushSlot(ed.slots, { ...picked.brush, source: 'acquire' }) }))
    },

    toggleSlotLock() {
      setEditor((e) => ({ slotsLocked: !e.slotsLocked }))
    },

    setSelection(sel) {
      setEditor({ selection: sel && sel.count > 0 ? sel : null })
    },

    selectFlood(x, y, mode = 'zzt') {
      const board = currentBoard()
      if (!board || !inBoard(x, y)) return
      get().editor.setSelection(selectionFromMask(floodMask(board, x, y, mode)))
    },

    selectSimilar(x, y) {
      const board = currentBoard()
      if (!board || !inBoard(x, y)) return
      get().editor.setSelection(selectionFromMask(similarMask(board, x, y)))
    },

    clearSelection() {
      if (get().editor.selection) setEditor({ selection: null })
    },

    liftFloat(opts = {}) {
      const ops = services.floatOps
      const s = get()
      const sel = s.editor.selection
      const board = currentBoard()
      if (!ops || !sel || !sel.bounds || !board || board.parseError) return false
      if (s.editor.float) {
        s.editor.settleFloat()
        // The settled float changed the board: lift from the current one.
        return get().editor.liftFloat(opts)
      }
      const st = get()
      const bi = st.editor.boardIndex
      const copy = opts.copy === true
      const copied = ops.copy(board, sel, { worldId: st.doc.worldId, boardIndex: bi })
      // A Move carries the stats themselves (their identities come back with the stamp); a duplicate is new stats.
      const clip = copy && isCoreClip(copied) ? clipWithoutIdentity(copied) : copied
      // Refused in a read-only tab (§15.3 Multi-tab): no float, the selection stays.
      if (!st.doc.begin(`${copy ? 'Duplicate' : 'Move'} ${clip.w}×${clip.h}`, undefined, { boardIndex: bi })) return false
      if (!copy) {
        const lifted = ops.lift(board, sel)
        get().doc.update((w) => replaceBoard(w, bi, lifted))
      }
      const off = copy ? 1 : 0
      const pos = clampFloatPos(sel.bounds.x + off, sel.bounds.y + off, clip.w, clip.h)
      setEditor({
        selection: null,
        float: {
          clip,
          x: pos.x,
          y: pos.y,
          origin: copy ? 'duplicate' : 'move',
          boardIndex: bi,
          skipEmpty: false,
          underMode: 'keep',
          clipped: floatClippedCells(pos.x, pos.y, clip.w, clip.h),
          prevSelection: sel,
        },
      })
      return true
    },

    pasteFloat(clip, opts = {}) {
      if (!services.floatOps) return false
      const s = get()
      const board = currentBoard()
      if (!board || board.parseError) return false
      s.editor.settleFloat()
      const st = get()
      const hover = pointerStore.getState().hover
      const at = opts.at ?? (st.editor.modality === 'mouse' && hover ? hover : st.editor.cursor)
      const pos = clampFloatPos(at.x, at.y, clip.w, clip.h)
      const prevSelection = st.editor.selection
      if (!st.doc.begin(`Paste ${clip.w}×${clip.h}`, undefined, { boardIndex: st.editor.boardIndex })) return false
      // Only the first paste of a Cut that is still in effect puts the same stats back; anything else is a copy
      // (identity.ts). Judged after `begin`, which sealed any open transaction (e.g. the Code panel's, whose base
      // may be the world the Cut produced) into history, so the Cut's lineage is complete (c1-1).
      const ready = get()
      const prepared = isCoreClip(clip) ? prepareClipForPaste(clip as MarkedClip, { world: ready.doc.world, past: ready.history.past, base: ready.doc.txn?.base }) : clip
      setEditor((e) => ({
        selection: null,
        float: {
          clip: prepared,
          x: pos.x,
          y: pos.y,
          origin: 'paste',
          boardIndex: e.boardIndex,
          skipEmpty: false,
          underMode: 'keep',
          clipped: floatClippedCells(pos.x, pos.y, clip.w, clip.h),
          prevSelection,
        },
      }))
      return true
    },

    moveFloat(dx, dy) {
      const f = get().editor.float
      if (!f) return
      const pos = clampFloatPos(f.x + dx, f.y + dy, f.clip.w, f.clip.h)
      if (pos.x === f.x && pos.y === f.y) return
      setEditor({ float: { ...f, x: pos.x, y: pos.y, clipped: floatClippedCells(pos.x, pos.y, f.clip.w, f.clip.h) } })
    },

    setFloatOption(k, v) {
      const f = get().editor.float
      if (!f) return
      setEditor({ float: { ...f, [k]: v } })
    },

    commitFloat() {
      const s = get()
      const f = s.editor.float
      if (!f) return false
      const ops = services.floatOps
      const board = s.doc.world.boards[f.boardIndex]
      if (!ops || !board) {
        get().editor.cancelFloat()
        return false
      }
      const result = ops.stamp(board, f, s.doc.world)
      if ('refused' in result) {
        get().view.showHud({ text: result.refused, kind: 'refusal' })
        return false
      }
      // The clip's identities (a Move, the paste of a Cut) that the world still holds elsewhere after the stamp
      // (e.g. a moved bind owner's program kept by its heir) are not stamped twice (identity.settleStampedIdentity).
      const stamped = isCoreClip(f.clip) ? settleStampedIdentity(s.doc.world, f.boardIndex, result.board, f.clip, f.x, f.y) : result.board
      setEditor({ float: null })
      if (!get().doc.txn) get().doc.begin(`Paste ${f.clip.w}×${f.clip.h}`, undefined, { boardIndex: f.boardIndex })
      get().doc.update((w) => replaceBoard(w, f.boardIndex, stamped))
      if (result.label) get().doc.relabel(result.label)
      get().doc.commit()
      // The Cut's stats are back: later pastes of its clip are copies while this paste stands. A paste that put
      // none of them back (all on the player's cell, tiles only) leaves the Cut pastable (c1-2).
      const cut = (f.clip as MarkedClip).cut
      if (f.origin === 'paste' && cut && isCoreClip(f.clip) && stampPutBackIdentity(stamped, f.clip, f.x, f.y)) noteCutPasted(cut.token, get().doc.world)
      for (const message of result.messages ?? []) get().view.toast({ kind: 'info', message })
      return true
    },

    cancelFloat() {
      const f = get().editor.float
      if (!f) return false
      setEditor({ float: null })
      if (get().doc.txn) get().doc.cancel()
      // Esc cancels the float first; the selection it came from is cleared by the next Esc (§4.3).
      // A selection made while floating (Select tool) wins.
      const e = get().editor
      if (f.prevSelection && !e.selection && e.boardIndex === f.boardIndex) setEditor({ selection: f.prevSelection })
      return true
    },

    settleFloat() {
      if (!get().editor.float) return
      if (!get().editor.commitFloat()) get().editor.cancelFloat()
    },

    setFloat(f) {
      setEditor({ float: f })
    },

    setShapeAnchor(a) {
      setEditor({ shapeAnchor: a })
    },

    setTextCaret(c) {
      setEditor({ textCaret: c })
    },

    inspect(ref, opts = {}) {
      const e = get().editor
      if (opts.auto && e.inspectorPinned) return
      setEditor({ inspected: ref })
    },

    pinInspector(b) {
      setEditor({ inspectorPinned: b })
    },

    startPrompt(ref) {
      const s = get()
      const board = s.doc.world.boards[ref.boardIndex]
      const i = tileIndex(ref.x, ref.y)
      if (!board || i < 0) return
      // A refused placement in a read-only tab (§15.3) opened no transaction: nothing to prompt for.
      if (!s.doc.txn && isEditLocked(s)) return
      const element = board.elements[i]
      const fields = promptFieldsFor(element)
      if (fields.length === 0) {
        if (s.doc.txn) s.doc.commit()
        return
      }
      setEditor({ placementPrompt: { ref, element, fields, step: 0 }, inspected: ref })
    },

    advancePrompt() {
      const p = get().editor.placementPrompt
      if (!p) return
      if (p.step + 1 < p.fields.length) {
        setEditor({ placementPrompt: { ...p, step: p.step + 1 } })
        return
      }
      setEditor({ placementPrompt: null })
      if (get().doc.txn) get().doc.commit()
    },

    cancelPrompt() {
      if (!get().editor.placementPrompt) return
      setEditor({ placementPrompt: null })
      if (get().doc.txn) get().doc.cancel()
    },

    setLeader(l) {
      if (get().editor.leader !== l) setEditor({ leader: l })
    },

    acceptPrompt() {
      if (!get().editor.placementPrompt) return
      setEditor({ placementPrompt: null })
      if (get().doc.txn) get().doc.commit()
    },
  }
}
