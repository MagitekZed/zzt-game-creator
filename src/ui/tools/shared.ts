/**
 * Shared helpers of the tool modules and services (WP3): placing the brush
 * and erasing with ZZT semantics (UI-SPEC §7.0) through src/core/ops, budget
 * pre-checks, ghost previews, refusal feedback and labels.
 *
 * Engine rules live in core: placeElement / eraseTile / drawLine / … do the
 * work; this module only chooses the arguments (exact brush colour, stat
 * template) and turns reports into feedback.
 */

import type { Board, World } from '../../core/model'
import { BOARD_HEIGHT, BOARD_TILES, BOARD_WIDTH, MAX_STAT, inBoard, tileIndex } from '../../core/model'
import {
  COLOR_CHOICE_ON_BLACK,
  COLOR_CHOICE_ON_CHOICE,
  COLOR_WHITE_ON_CHOICE,
  E,
  elementUsesStat,
  getElement,
  isTextElement,
} from '../../core/elements'
import {
  EMPTY_REPORT,
  bindStats,
  eraseTile,
  freeStatSlots,
  placeElement,
  refusalMessage,
  setTileRaw,
  statAt,
  statTemplate,
} from '../../core/ops'
import type { EditResult, Refusal, RefusalReason, StatTemplate as CoreStatTemplate } from '../../core/ops'
import { tileGlyph } from '../../core/render'
import type { RootState } from '../../state/store'
import { HUD_EDIT_LOCKED, isEditLocked } from '../../state/slices/docLock'
import type { Brush, CellPos, CellRef, ToolOptions } from '../../state/types'
import type { PreviewCell, ToolPreview } from './types'
import { toolPreviewStore } from './types'

export type GetState = () => RootState

// ---------------------------------------------------------------------------
// Copy (plain language, UI-SPEC §7.0 / §14.4)
// ---------------------------------------------------------------------------

export const HUD_PLAYER = 'The player stays — use Move player (F1 Z) to move it.'
export const HUD_STAT_LIMIT = 'Stat limit: 150 + player'
export const HUD_READ_ONLY = "This board couldn't be read, so it is read-only."
export const HUD_PLAYER_BRUSH = 'Each board has exactly one player — click with the Pencil to move it.'

/** "Needs 23 stats · 9 free" (§7.0.6); large counts are grouped ("Needs 1,335 stats"). */
export function statNeedMessage(need: number, free: number): string {
  return `Needs ${need.toLocaleString('en-US')} stat${need === 1 ? '' : 's'} · ${free.toLocaleString('en-US')} free`
}

// ---------------------------------------------------------------------------
// Board access
// ---------------------------------------------------------------------------

export function currentBoard(s: RootState): Board {
  return s.doc.world.boards[s.editor.boardIndex]
}

export function replaceBoard(world: World, i: number, board: Board): World {
  if (world.boards[i] === board) return world
  const boards = world.boards.slice()
  boards[i] = board
  return { ...world, boards }
}

/**
 * `world` with board `i` replaced by `next`, which the caller computed from
 * `from` before calling doc.apply. doc.apply seals an open gesture first (a
 * float is stamped, a transaction committed); when that changed the board,
 * `recompute` runs again on the board as it is now, so a result computed
 * from the old board never overwrites what was just sealed.
 */
export function replaceComputedBoard(world: World, i: number, from: Board, next: Board, recompute: (board: Board) => Board): World {
  const now = world.boards[i]
  if (!now) return world
  return replaceBoard(world, i, now === from ? next : recompute(now))
}

/**
 * True (and a HUD explanation) when the current board can't be edited: the
 * whole tab is read-only because another tab holds the world's lock (§15.3
 * Multi-tab), or the board is opaque (§19). Tools check this before setting
 * previews, carets or anchors, so nothing starts that doc.begin would refuse.
 */
export function refuseIfReadOnly(get: GetState): boolean {
  if (isEditLocked(get())) {
    get().view.showHud({ text: HUD_EDIT_LOCKED, kind: 'refusal' })
    return true
  }
  const board = currentBoard(get())
  if (board && board.parseError === undefined) return false
  get().view.showHud({ text: HUD_READ_ONLY, kind: 'refusal' })
  return true
}

/** The colour "Erase leaves" writes: undefined = keep the colour byte (ZZT), 0 = `$00` (§7.0.5). */
export function eraseColour(s: RootState): number | undefined {
  return s.prefs.eraseLeaves === 'zero' ? 0 : undefined
}

export function isPlayerCell(board: Board, x: number, y: number): boolean {
  const p = board.stats[0]
  return p !== undefined && p.x === x && p.y === y
}

export function cellRef(s: RootState, x: number, y: number): CellRef {
  return { boardIndex: s.editor.boardIndex, x, y }
}

/** Display name for labels ("Fill 312 tiles (Water)"). */
export function elementName(id: number): string {
  return getElement(id).displayName
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

export function brushUsesStat(brush: Brush): boolean {
  return brush.element !== E.PLAYER && elementUsesStat(brush.element)
}

/** Straight-line connectivity (§7.3): Auto = 4 for Line walls, 8 otherwise. */
export function connectivityFor(s: RootState, brush: Brush = s.editor.brush): 4 | 8 {
  const o = s.editor.toolOptions.lineConnectivity
  if (o === '4') return 4
  if (o === '8') return 8
  return brush.element === E.LINE ? 4 : 8
}

// ---------------------------------------------------------------------------
// Placement with the brush (§7.0)
// ---------------------------------------------------------------------------

/** The core stat template for a brush (undefined: no stat, or the Player brush, which moves stat 0). */
export function coreTemplate(brush: Brush): CoreStatTemplate | undefined {
  if (!brushUsesStat(brush) || !brush.stat) return undefined
  const t = brush.stat
  return { stepX: t.stepX, stepY: t.stepY, p1: t.p1, p2: t.p2, p3: t.p3, cycle: t.cycle, code: t.code ?? '' }
}

/** Options for core placeElement / drawLine / floodFill: the brush colour is the exact byte. */
export function placeOptions(brush: Brush): { exactColor: true; template?: CoreStatTemplate } {
  const template = coreTemplate(brush)
  return template ? { exactColor: true, template } : { exactColor: true }
}

/** Painting an identical tile + template is a no-op (§7.0.7). */
export function isSameAsBrush(board: Board, x: number, y: number, brush: Brush): boolean {
  const i = tileIndex(x, y)
  if (i < 0) return false
  if (brush.element === E.PLAYER) return board.elements[i] === E.PLAYER && isPlayerCell(board, x, y)
  if (board.elements[i] !== brush.element || board.colors[i] !== brush.colour) return false
  if (!brushUsesStat(brush)) return true
  const si = statAt(board, x, y)
  if (si <= 0 || !brush.stat) return false
  const t = statTemplate(board, si)
  const b = brush.stat
  return (
    t.cycle === b.cycle &&
    t.p1 === b.p1 &&
    t.p2 === b.p2 &&
    t.p3 === b.p3 &&
    t.stepX === b.stepX &&
    t.stepY === b.stepY &&
    (t.code ?? '') === (b.code ?? '')
  )
}

function refusalAt(x: number, y: number, reason: RefusalReason): Refusal {
  return { x, y, reason, message: refusalMessage(reason, x, y) }
}

function unchanged(board: Board, refused: readonly Refusal[] = []): EditResult {
  return { board, report: { ...EMPTY_REPORT, refused } }
}

/** "Colour only" (§7.1): rewrite the colour byte, keep element and stats. Text tiles change text colour (element) instead. */
function recolourAt(board: Board, x: number, y: number, brush: Brush): EditResult {
  const i = tileIndex(x, y)
  if (i < 0) return unchanged(board, [refusalAt(x, y, 'out-of-board')])
  if (isPlayerCell(board, x, y)) return unchanged(board, [refusalAt(x, y, 'player')])
  const el = board.elements[i]
  if (isTextElement(el)) {
    if (!isTextElement(brush.element) || el === brush.element) return unchanged(board)
    return unchanged(setTileRaw(board, x, y, brush.element, board.colors[i]))
  }
  if (isTextElement(brush.element)) return unchanged(board)
  return unchanged(setTileRaw(board, x, y, el, brush.colour))
}

/** "Element only" (§7.1): keep the cell's colour byte unless the element has a fixed colour. */
function elementOnlyColour(board: Board, x: number, y: number, brush: Brush): number {
  const keep = board.colors[tileIndex(x, y)]
  if (isTextElement(brush.element) || brush.element === E.EMPTY) return keep
  const def = getElement(brush.element).color
  const chooses = def === COLOR_CHOICE_ON_BLACK || def === COLOR_WHITE_ON_CHOICE || def === COLOR_CHOICE_ON_CHOICE
  return chooses ? keep : def
}

/**
 * Places the brush at (x, y) with ZZT's editor semantics (core placeElement):
 * the player's cell is refused, a replaced stat is removed first, a stat
 * element gets a stat from the brush template (on Water/Fake it sits on top),
 * the 151-stat ceiling refuses. A Player brush moves stat 0. Painting an
 * identical tile is a no-op. With "Share code between copies" the new stat
 * binds to an existing stat with identical code (core bindStats).
 */
export function placeBrush(board: Board, x: number, y: number, brush: Brush, affect: ToolOptions['pencilAffect'] = 'tile'): EditResult {
  if (!inBoard(x, y)) return unchanged(board, [refusalAt(x, y, 'out-of-board')])
  if (affect === 'colour' && brush.element !== E.PLAYER) return recolourAt(board, x, y, brush)
  if (affect === 'tile' && isSameAsBrush(board, x, y, brush)) return unchanged(board)
  const colour = affect === 'element' ? elementOnlyColour(board, x, y, brush) : brush.colour
  const result = placeElement(board, x, y, brush.element, colour, placeOptions(brush))
  const code = brush.stat?.code ?? ''
  if (brush.stat?.shareCode && code !== '' && result.report.addedStats.length === 1) {
    const added = result.report.addedStats[0]
    const owner = result.board.stats.findIndex((s, k) => k > 0 && k !== added && s.bindIndex === 0 && s.code === code)
    if (owner > 0) return { board: bindStats(result.board, added, owner), report: result.report }
  }
  return result
}

/** "on Water" (§7.0.4): the name of the PlaceableOnTop tile a stat brush would sit on at (x, y), or null. */
export function onTopOf(board: Board, x: number, y: number, brush: Brush): string | null {
  const i = tileIndex(x, y)
  if (i < 0 || !brushUsesStat(brush)) return null
  const el = board.elements[i]
  if (statAt(board, x, y) >= 0) return null
  return getElement(el).placeableOnTop ? getElement(el).displayName : null
}

/** Erase (§7.0.5, core eraseTile): stat removed (Under restored), Empty keeping the colour unless "Erase leaves $00". */
export function eraseAt(board: Board, x: number, y: number, colour?: number): EditResult {
  if (!inBoard(x, y)) return unchanged(board, [refusalAt(x, y, 'out-of-board')])
  return eraseTile(board, x, y, colour === undefined ? {} : { color: colour })
}

// ---------------------------------------------------------------------------
// Budget (§7.0.6) and counts
// ---------------------------------------------------------------------------

export interface Budget {
  /** Cells whose tile changed. */
  readonly tiles: number
  /** New stats the operation wants (created + refused for the limit). */
  readonly need: number
  /** Stat slots available to it (free now + stats it removes). */
  readonly free: number
  /** Stat-limit refusals: the whole operation must be refused. */
  readonly short: number
  /** Non-player stats after the operation (when it is not refused). */
  readonly statsAfter: number
  readonly refusedPlayer: boolean
}

export function budgetOf(before: Board, result: EditResult): Budget {
  const r = result.report
  const short = r.refused.filter((x) => x.reason === 'stat-limit').length
  return {
    tiles: changedCellCount(before, result.board),
    need: r.addedStats.length + short,
    free: freeStatSlots(before) + r.removedStats.length,
    short,
    statsAfter: Math.max(0, result.board.stats.length - 1),
    refusedPlayer: r.refused.some((x) => x.reason === 'player'),
  }
}

/** Preview label for a previewable gesture: "18 tiles · +18 stats · 37/150" or the refusal. */
export function budgetLabel(b: Budget, prefix = ''): string {
  if (b.short > 0) return `${prefix}${statNeedMessage(b.need, b.free)}`
  const stats = b.need > 0 ? ` · +${b.need} stats · ${b.statsAfter}/${MAX_STAT}` : ''
  return `${prefix}${plural(b.tiles, 'tile')}${stats}`
}

export function changedCellCount(a: Board, b: Board): number {
  if (a === b) return 0
  let n = 0
  for (let i = 0; i < BOARD_TILES; i++) if (a.elements[i] !== b.elements[i] || a.colors[i] !== b.colors[i]) n++
  return n
}

export function changedCells(a: Board, b: Board): CellPos[] {
  const out: CellPos[] = []
  if (a === b) return out
  for (let i = 0; i < BOARD_TILES; i++) {
    if (a.elements[i] !== b.elements[i] || a.colors[i] !== b.colors[i]) out.push({ x: (i % BOARD_WIDTH) + 1, y: Math.floor(i / BOARD_WIDTH) + 1 })
  }
  return out
}

/** Cells set in a 60×25 mask. */
export function maskCells(mask: Uint8Array): CellPos[] {
  const out: CellPos[] = []
  for (let i = 0; i < BOARD_TILES; i++) if (mask[i]) out.push({ x: (i % BOARD_WIDTH) + 1, y: Math.floor(i / BOARD_WIDTH) + 1 })
  return out
}

export function clampCell(c: CellPos): CellPos {
  return { x: Math.max(1, Math.min(BOARD_WIDTH, c.x)), y: Math.max(1, Math.min(BOARD_HEIGHT, c.y)) }
}

// ---------------------------------------------------------------------------
// Preview and feedback
// ---------------------------------------------------------------------------

/** Ghost cells drawn exactly as `board` renders them (core tileGlyph, editor view). */
export function ghostFrom(board: Board, cells: readonly CellPos[]): PreviewCell[] {
  return cells.map((c) => {
    const g = tileGlyph(board, c.x, c.y)
    return { x: c.x, y: c.y, char: g.char, attr: g.attr }
  })
}

export function setPreview(p: ToolPreview | null): void {
  toolPreviewStore.getState().setPreview(p)
}

export function clearPreview(): void {
  if (toolPreviewStore.getState().preview !== null) toolPreviewStore.getState().setPreview(null)
}

/** How long refused cells keep their red X (§22 "Refused cell": 400 ms fade). */
export const REFUSED_FLASH_MS = 400

let refusedTimer: ReturnType<typeof setTimeout> | null = null

/** Flash refused cells (`--ov-refused`) without disturbing the rest of the preview. */
export function flashRefused(cells: readonly CellPos[]): void {
  if (cells.length === 0) return
  const prev = toolPreviewStore.getState().preview
  setPreview({ ...(prev ?? {}), refused: [...(prev?.refused ?? []), ...cells] })
  if (refusedTimer !== null) clearTimeout(refusedTimer)
  refusedTimer = setTimeout(() => {
    refusedTimer = null
    const p = toolPreviewStore.getState().preview
    if (p?.refused) {
      const { refused: _refused, ...rest } = p
      setPreview(Object.keys(rest).length > 0 ? rest : null)
    }
  }, REFUSED_FLASH_MS)
}

/** HUD + refused-cell feedback for refusals reported by core ops (§7.0, §14.4). */
export function announceRefusals(get: GetState, refused: readonly Refusal[]): void {
  if (refused.length === 0) return
  const limit = refused.filter((r) => r.reason === 'stat-limit')
  if (limit.length > 0) {
    get().view.showHud({ text: HUD_STAT_LIMIT, kind: 'refusal', why: 'S-CNT-3' })
    flashRefused(limit.map((r) => ({ x: r.x, y: r.y })))
    return
  }
  if (refused.some((r) => r.reason === 'player')) get().view.showHud({ text: HUD_PLAYER, kind: 'refusal', why: 'S-PLR-1' })
}

/** Refuse a whole previewable operation over the stat budget (§7.0.6). */
export function announceBudgetRefusal(get: GetState, b: Budget): void {
  get().view.showHud({ text: statNeedMessage(b.need, b.free), kind: 'refusal', why: 'S-CNT-3' })
}

/** "Cursor follows clicks" (§4.2): the keyboard cursor moves to the last cell a pointer tool acted on. */
export function followCursor(get: GetState, c: CellPos): void {
  if (!get().prefs.cursorFollowsClicks) return
  const cur = get().editor.cursor
  if (cur.x !== c.x || cur.y !== c.y) get().editor.setCursor(c.x, c.y)
}

/** Remember the element in "Recent" (last 12 placed; non-undoable metadata, §9.1). */
export function rememberRecentElement(get: GetState, element: number): void {
  const recent = get().doc.meta.recentElements
  if (recent[0] === element) return
  get().doc.setMeta((m) => ({ ...m, recentElements: [element, ...m.recentElements.filter((e) => e !== element)].slice(0, 12) }))
}

let toolSwitchedHook: ((get: GetState) => void) | null = null

/** Set by the tool registry: refreshes the StatusBar hint after a tool switch. */
export function setToolSwitchedHook(h: ((get: GetState) => void) | null): void {
  toolSwitchedHook = h
}

/** Switch tools from inside a tool (e.g. the eyedropper returning to the Pencil) and refresh the hint. */
export function switchToolFromTool(get: GetState, tool: Parameters<RootState['editor']['setTool']>[0]): void {
  get().editor.setTool(tool)
  toolSwitchedHook?.(get)
}

/** Run a handler, never letting an exception escape into the canvas / dispatcher (tools must never throw). */
export function guard<T>(get: GetState | null, fallback: T, fn: () => T): T {
  try {
    return fn()
  } catch (err) {
    console.error('Tool action failed', err)
    try {
      if (get?.().doc.txn && !get().editor.float && !get().editor.placementPrompt) get().doc.cancel()
      get?.().view.showHud({ text: "That didn't work: the board was left unchanged.", kind: 'warning' })
    } catch {
      // Ignore secondary failures.
    }
    return fallback
  }
}
