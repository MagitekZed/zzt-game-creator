/**
 * The overlay canvas painter (UI-SPEC §3.3, §5.3, §4.4, §22): everything
 * editor-only drawn over the authentic board — cursor, hover, crosshair,
 * grid, markers, labels, invalid hatch, selection ants, float outline, tool
 * previews (WP3's toolPreviewStore), refused X, undo/locate flashes.
 *
 * Works in DEVICE pixels on a canvas whose (0,0) is `margin` device px above
 * and left of the board's top-left, so 1 px strokes are 1 device px. Every
 * stroke on the board is double-outlined (black outside) to stay visible on
 * all 16 EGA colours. Colours come from the WP0b JS token mirror
 * (OVERLAY_TOKENS / CHROME_COLORS); EGA colours from PALETTE_RGB.
 *
 * `paintOverlay` returns how soon it wants to be called again (animations,
 * blinking cursor), or null when the picture is static.
 */

import type { Board, World } from '../../core/model'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import { PALETTE_RGB } from '../../core/elements'
import type { ToolPreview } from '../tools/types'
import type { CellPos, EditorMode, FlashRequest, Modality, OverlayFlags, Rect, Selection, ShapeAnchor, TextCaret, UiDiagnostic } from '../../state/types'
import { CHROME_COLORS, FONT_FAMILIES, MOTION_MS, OVERLAY_TOKENS } from '../styles/tokens'
import { CELL_H, CELL_W } from './geometry'
import { blockedEntries } from './exits'
import type { CellLabel } from './overlayModel'
import {
  blinkCellIndices,
  blinkRayCells,
  HANDLE_CSS,
  colouredEmpties,
  invalidCells,
  isRectangularSelection,
  maskOutline,
  objectNameLabels,
  passageLabels,
  problemMarkers,
  selectionHandles,
  statMarkers,
  underMarkers,
  visibleLabels,
} from './overlayModel'

/** The CanvasRenderingContext2D members the painter uses (tests pass a recorder). */
export type Paint2D = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'clearRect'
  | 'fillRect'
  | 'strokeRect'
  | 'beginPath'
  | 'closePath'
  | 'moveTo'
  | 'lineTo'
  | 'rect'
  | 'arc'
  | 'ellipse'
  | 'fill'
  | 'stroke'
  | 'clip'
  | 'setLineDash'
  | 'fillText'
  | 'measureText'
  | 'drawImage'
  | 'translate'
> & {
  fillStyle: string | CanvasGradient | CanvasPattern
  strokeStyle: string | CanvasGradient | CanvasPattern
  lineWidth: number
  lineDashOffset: number
  globalAlpha: number
  font: string
  textAlign: CanvasTextAlign
  textBaseline: CanvasTextBaseline
  imageSmoothingEnabled: boolean
}

/** Supplies a scale-1 glyph image (8×14) for alpha drawing; null when unavailable (tests). */
export type SpriteSource = (ch: number, attr: number) => CanvasImageSource | null

export interface FloatOutline {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  /** Clip mask (w×h); undefined = the whole rectangle. */
  readonly mask?: Uint8Array
  /** The stamp would be refused (stat budget): outline turns --block. */
  readonly refused: boolean
}

export interface OverlayInput {
  readonly world: World
  readonly boardIndex: number
  readonly board: Board
  /** Rendered cells of the board canvas (blink-still underline). */
  readonly cells: Uint16Array | null
  readonly overlays: OverlayFlags
  readonly expert: boolean
  /** Integer device scale. */
  readonly step: number
  readonly dpr: number
  /** Device px between the canvas origin and the board's top-left. */
  readonly margin: number
  readonly cursor: CellPos
  readonly mode: EditorMode
  readonly modality: Modality
  readonly zztCursor: boolean
  readonly textCaret: TextCaret | null
  readonly shapeAnchor: ShapeAnchor | null
  readonly hover: CellPos | null
  readonly selection: Selection | null
  readonly float: FloatOutline | null
  readonly preview: ToolPreview | null
  readonly diagnostics: readonly UiDiagnostic[]
  readonly ignored: readonly string[]
  readonly readOnly: boolean
  readonly reducedMotion: boolean
  /** Draw the 8 resize handles of a rectangular selection (Select tool, §7.6). */
  readonly showHandles?: boolean
  /** The inspected cell on this board (editor.inspected), or null: a Blink wall previews its ray (§10.2). */
  readonly inspected?: CellPos | null
}

export interface TimedEffect {
  readonly start: number
}
export interface FlashEffect extends TimedEffect {
  readonly rect: Rect
  readonly kind: FlashRequest['kind']
}
export interface CellEffect extends TimedEffect {
  readonly x: number
  readonly y: number
}

export interface OverlayEffects {
  readonly flashes: readonly FlashEffect[]
  /** Refused cells fading out (400 ms). */
  readonly refused: readonly CellEffect[]
  /** New stat markers popping in (160 ms spring). */
  readonly pops: readonly CellEffect[]
  /** Refusal shake of the cursor ring / text caret (start time) or null. */
  readonly shake: TimedEffect | null
  /** Text caret bump at column 60 (§7.8), or null. */
  readonly bump?: TimedEffect | null
}

export const NO_EFFECTS: OverlayEffects = Object.freeze({ flashes: [], refused: [], pops: [], shake: null, bump: null })

/** Length of the caret bump (§7.8: 2 px). */
export const CARET_BUMP_MS = 160

/** Total length of a locate flash (§22). */
export function locateDuration(reduced: boolean): number {
  return reduced ? MOTION_MS.locateStatic + MOTION_MS.locateStaticFade : MOTION_MS.locateShrink + MOTION_MS.locateHold + 2 * MOTION_MS.locatePulse
}

/** Effects still running at `now`. */
export function liveEffects(e: OverlayEffects, now: number, reduced: boolean): OverlayEffects {
  const flashes = e.flashes.filter((f) => now - f.start < (f.kind === 'locate' ? locateDuration(reduced) : MOTION_MS.undoFlash))
  const refused = e.refused.filter((r) => now - r.start < MOTION_MS.refusedCell)
  const pops = e.pops.filter((p) => now - p.start < MOTION_MS.statPop)
  const shakeLen = reduced ? MOTION_MS.refusalFlash : MOTION_MS.refusalShake
  const shake = e.shake && now - e.shake.start < shakeLen ? e.shake : null
  const bump = e.bump && now - e.bump.start < CARET_BUMP_MS ? e.bump : null
  if (flashes.length === e.flashes.length && refused.length === e.refused.length && pops.length === e.pops.length && shake === e.shake && bump === (e.bump ?? null)) return e
  return { flashes, refused, pops, shake, bump }
}

// ---------------------------------------------------------------------------
// Easing
// ---------------------------------------------------------------------------

function cubicBezier(p1x: number, p1y: number, p2x: number, p2y: number): (t: number) => number {
  const bez = (t: number, a: number, b: number): number => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t
  return (x: number) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let lo = 0
    let hi = 1
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2
      if (bez(mid, p1x, p2x) < x) lo = mid
      else hi = mid
    }
    return bez((lo + hi) / 2, p1y, p2y)
  }
}
const easeOut = cubicBezier(0.2, 0, 0, 1)
const easeIn = cubicBezier(0.4, 0, 1, 1)
const easeSpring = cubicBezier(0.34, 1.56, 0.64, 1)

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

interface Grid {
  readonly cw: number
  readonly ch: number
  readonly m: number
  readonly w: number
  readonly h: number
}

function gridOf(input: OverlayInput): Grid {
  const cw = CELL_W * input.step
  const ch = CELL_H * input.step
  return { cw, ch, m: input.margin, w: cw * BOARD_WIDTH, h: ch * BOARD_HEIGHT }
}

function cellX(g: Grid, x: number): number {
  return g.m + (x - 1) * g.cw
}
function cellY(g: Grid, y: number): number {
  return g.m + (y - 1) * g.ch
}

/** The cursor/hover ring: inner colour 1 px outside the cell, outer colour 2 px outside (§3.3). */
function doubleRing(ctx: Paint2D, x: number, y: number, w: number, h: number, inner: string, outer: string): void {
  ctx.lineWidth = 1
  ctx.strokeStyle = outer
  ctx.strokeRect(x - 1.5, y - 1.5, w + 3, h + 3)
  ctx.strokeStyle = inner
  ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1)
}

function labelFont(dpr: number, px: number = OVERLAY_TOKENS.labelSize): string {
  return `${Math.max(8, Math.round(px * dpr))}px "${FONT_FAMILIES.mono}", ui-monospace, monospace`
}

function roundRectPath(ctx: Paint2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.lineTo(x + w - rr, y)
  ctx.arc(x + w - rr, y + rr, rr, -Math.PI / 2, 0)
  ctx.lineTo(x + w, y + h - rr)
  ctx.arc(x + w - rr, y + h - rr, rr, 0, Math.PI / 2)
  ctx.lineTo(x + rr, y + h)
  ctx.arc(x + rr, y + h - rr, rr, Math.PI / 2, Math.PI)
  ctx.lineTo(x, y + rr)
  ctx.arc(x + rr, y + rr, rr, Math.PI, Math.PI * 1.5)
  ctx.closePath()
}

/** Size of a label pill in device px. */
export function pillSize(ctx: Paint2D, text: string, dpr: number): { w: number; h: number } {
  ctx.font = labelFont(dpr)
  const tw = ctx.measureText(text).width
  return { w: Math.ceil(tw + 8 * dpr), h: Math.round((OVERLAY_TOKENS.labelSize + 4) * dpr) }
}

/** Border of a label pill: none, dashed --warn (passage without a match) or solid --block (refused preview, §7.0.6). */
export type PillTone = 'plain' | 'warn' | 'block'

/** Draws an --ov-label pill with its top-left at (x, y); `tone` (or `true` = 'warn') adds a border. */
export function drawPill(ctx: Paint2D, text: string, x: number, y: number, dpr: number, tone: PillTone | boolean = false): void {
  const t: PillTone = tone === true ? 'warn' : tone === false ? 'plain' : tone
  const { w, h } = pillSize(ctx, text, dpr)
  ctx.save()
  roundRectPath(ctx, x, y, w, h, OVERLAY_TOKENS.labelRadius * dpr)
  ctx.fillStyle = OVERLAY_TOKENS.labelBg
  ctx.fill()
  if (t !== 'plain') {
    ctx.setLineDash(t === 'warn' ? [3 * dpr, 2 * dpr] : [])
    ctx.lineWidth = Math.max(1, Math.round(dpr))
    ctx.strokeStyle = t === 'warn' ? CHROME_COLORS.warn : CHROME_COLORS.block
    ctx.stroke()
  }
  ctx.fillStyle = OVERLAY_TOKENS.labelFg
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + w / 2, y + h / 2 + 0.5)
  ctx.restore()
}

// ---------------------------------------------------------------------------
// Layers
// ---------------------------------------------------------------------------

function drawHatch(ctx: Paint2D, x: number, y: number, w: number, h: number, colour: string, spacing: number): void {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.strokeStyle = colour
  ctx.lineWidth = 2
  ctx.beginPath()
  for (let d = -h; d < w + h; d += spacing) {
    ctx.moveTo(x + d, y + h)
    ctx.lineTo(x + d + h, y)
  }
  ctx.stroke()
  ctx.restore()
}

function drawGrid(ctx: Paint2D, g: Grid): void {
  for (let x = 1; x < BOARD_WIDTH; x++) {
    ctx.fillStyle = x % 5 === 0 ? OVERLAY_TOKENS.gridMajor : OVERLAY_TOKENS.gridMinor
    ctx.fillRect(g.m + x * g.cw, g.m, 1, g.h)
  }
  for (let y = 1; y < BOARD_HEIGHT; y++) {
    ctx.fillStyle = y % 5 === 0 ? OVERLAY_TOKENS.gridMajor : OVERLAY_TOKENS.gridMinor
    ctx.fillRect(g.m, g.m + y * g.ch, g.w, 1)
  }
}

function triangle(ctx: Paint2D, ax: number, ay: number, bx: number, by: number, cx: number, cy: number, fill: string): void {
  ctx.beginPath()
  ctx.moveTo(ax, ay)
  ctx.lineTo(bx, by)
  ctx.lineTo(cx, cy)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
}

function drawStatMarkers(ctx: Paint2D, input: OverlayInput, g: Grid, effects: OverlayEffects, now: number): void {
  const L = Math.max(3, 2 * input.step)
  const showIndex = input.expert && input.step / input.dpr >= 3 - 1e-9
  for (const m of statMarkers(input.board)) {
    const x0 = cellX(g, m.x)
    const y0 = cellY(g, m.y)
    const pop = effects.pops.find((p) => p.x === m.x && p.y === m.y)
    const k = pop && !input.reducedMotion ? Math.max(0, easeSpring((now - pop.start) / MOTION_MS.statPop)) : 1
    const l = Math.max(1, Math.round(L * k))
    triangle(ctx, x0, y0, x0 + l + 1, y0, x0, y0 + l + 1, OVERLAY_TOKENS.outline)
    triangle(ctx, x0, y0, x0 + l, y0, x0, y0 + l, OVERLAY_TOKENS.statMarker)
    if (showIndex) {
      ctx.save()
      ctx.font = labelFont(input.dpr, 9)
      ctx.textAlign = 'right'
      ctx.textBaseline = 'top'
      const text = String(m.index)
      const tw = ctx.measureText(text).width
      ctx.fillStyle = OVERLAY_TOKENS.labelBg
      ctx.fillRect(x0 + g.cw - tw - 2, y0, tw + 2, Math.round(10 * input.dpr))
      ctx.fillStyle = OVERLAY_TOKENS.labelFg
      ctx.fillText(text, x0 + g.cw - 1, y0)
      ctx.restore()
    }
  }
}

function drawUnderMarkers(ctx: Paint2D, input: OverlayInput, g: Grid): void {
  const L = Math.max(3, 2 * input.step)
  for (const m of underMarkers(input.board)) {
    const x1 = cellX(g, m.x) + g.cw
    const y1 = cellY(g, m.y) + g.ch
    const colour = m.fg === 0 ? OVERLAY_TOKENS.under : PALETTE_RGB[m.fg]
    triangle(ctx, x1, y1, x1 - L - 1, y1, x1, y1 - L - 1, OVERLAY_TOKENS.outline)
    triangle(ctx, x1, y1, x1 - L, y1, x1, y1 - L, colour)
  }
}

function drawProblemMarkers(ctx: Paint2D, input: OverlayInput, g: Grid): void {
  const q = Math.round(4 * Math.max(1, input.step / 2))
  for (const m of problemMarkers(input.diagnostics, input.board, input.ignored)) {
    const x1 = cellX(g, m.x) + g.cw
    const y0 = cellY(g, m.y)
    if (m.level === 'blocker') {
      ctx.fillStyle = OVERLAY_TOKENS.outline
      ctx.fillRect(x1 - q - 1, y0, q + 1, q + 1)
      ctx.fillStyle = CHROME_COLORS.block
      ctx.fillRect(x1 - q, y0, q, q)
    } else {
      const colour = m.level === 'error' ? CHROME_COLORS.error : CHROME_COLORS.warn
      triangle(ctx, x1 - q - 1, y0 + q + 1, x1 + 0.5, y0 + q + 1, x1 - q / 2, y0 - 1, OVERLAY_TOKENS.outline)
      triangle(ctx, x1 - q, y0 + q, x1, y0 + q, x1 - q / 2, y0, colour)
    }
  }
}

function drawPlayerStart(ctx: Paint2D, input: OverlayInput, g: Grid): void {
  const p = input.board.stats[0]
  if (!p || p.x < 1 || p.x > BOARD_WIDTH || p.y < 1 || p.y > BOARD_HEIGHT) return
  const cx = cellX(g, p.x) + g.cw / 2
  const cy = cellY(g, p.y) + g.ch / 2
  const pad = 3 * Math.max(1, Math.round(input.dpr))
  ctx.save()
  ctx.beginPath()
  ctx.ellipse(cx, cy, g.cw / 2 + pad + 1, g.ch / 2 + pad + 1, 0, 0, Math.PI * 2)
  ctx.lineWidth = 1
  ctx.strokeStyle = OVERLAY_TOKENS.outline
  ctx.stroke()
  ctx.beginPath()
  ctx.ellipse(cx, cy, g.cw / 2 + pad, g.ch / 2 + pad, 0, 0, Math.PI * 2)
  ctx.setLineDash([3, 2])
  ctx.strokeStyle = CHROME_COLORS.accent
  ctx.stroke()
  ctx.restore()
}

function drawBlockedEdges(ctx: Paint2D, input: OverlayInput, g: Grid): void {
  const { cells } = blockedEntries(input.world, input.boardIndex)
  if (cells.length === 0) return
  ctx.fillStyle = CHROME_COLORS.warn
  for (const c of cells) {
    const x0 = cellX(g, c.x)
    const y0 = cellY(g, c.y)
    if (c.edge === 0) ctx.fillRect(x0 + 1, g.m - 4, g.cw - 2, 2)
    else if (c.edge === 1) ctx.fillRect(x0 + 1, g.m + g.h + 2, g.cw - 2, 2)
    else if (c.edge === 2) ctx.fillRect(g.m - 4, y0 + 1, 2, g.ch - 2)
    else ctx.fillRect(g.m + g.w + 2, y0 + 1, 2, g.ch - 2)
  }
}

function drawLabels(ctx: Paint2D, input: OverlayInput, g: Grid): void {
  const big = input.step / input.dpr >= 2 - 1e-9
  const hover = input.modality === 'mouse' ? input.hover : null
  const isHover = (l: CellLabel): boolean => hover !== null && hover.x === l.x && hover.y === l.y
  const place = (l: CellLabel, text: string, above: boolean) => {
    const { w, h } = pillSize(ctx, text, input.dpr)
    const x = Math.round(cellX(g, l.x) + g.cw / 2 - w / 2)
    const y = above ? cellY(g, l.y) - h - 2 : cellY(g, l.y) + g.ch + 2
    return { x, y, w, h }
  }
  const draw = (labels: CellLabel[], above: boolean, alwaysWhenBig: boolean): void => {
    const shown = alwaysWhenBig && big ? visibleLabels(labels, (l) => place(l, l.text, above)) : []
    for (const l of labels) {
      const hovered = isHover(l)
      if (!hovered && !shown.includes(l)) continue
      const text = hovered && l.hoverText ? l.hoverText : l.text
      const r = place(l, text, above)
      drawPill(ctx, text, r.x, r.y, input.dpr, l.warn === true)
    }
  }
  if (input.overlays.passageDestinations) draw(passageLabels(input.world, input.boardIndex), false, true)
  if (input.overlays.objectNames) draw(objectNameLabels(input.board), true, true)
}

function drawSegments(ctx: Paint2D, segs: ReturnType<typeof maskOutline>, g: Grid, on: string, off: string, dashOffset: number, dash: number): void {
  const path = () => {
    ctx.beginPath()
    for (const s of segs) {
      const x1 = g.m + s.x1 * g.cw
      const y1 = g.m + s.y1 * g.ch
      const x2 = g.m + s.x2 * g.cw
      const y2 = g.m + s.y2 * g.ch
      // Crisp 1 px lines on the first pixel row/column inside the marked area.
      const o = s.side < 0 ? -0.5 : 0.5
      if (s.y1 === s.y2) {
        ctx.moveTo(x1, y1 + o)
        ctx.lineTo(x2, y2 + o)
      } else {
        ctx.moveTo(x1 + o, y1)
        ctx.lineTo(x2 + o, y2)
      }
    }
  }
  ctx.save()
  ctx.lineWidth = 1
  ctx.setLineDash([])
  ctx.strokeStyle = off
  path()
  ctx.stroke()
  ctx.setLineDash([dash, dash])
  ctx.lineDashOffset = -dashOffset
  ctx.strokeStyle = on
  path()
  ctx.stroke()
  ctx.restore()
}

function drawRefusedX(ctx: Paint2D, g: Grid, x: number, y: number, alpha: number): void {
  const x0 = cellX(g, x)
  const y0 = cellY(g, y)
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.lineWidth = 3
  ctx.strokeStyle = OVERLAY_TOKENS.outline
  ctx.beginPath()
  ctx.moveTo(x0 + 1, y0 + 1)
  ctx.lineTo(x0 + g.cw - 1, y0 + g.ch - 1)
  ctx.moveTo(x0 + g.cw - 1, y0 + 1)
  ctx.lineTo(x0 + 1, y0 + g.ch - 1)
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.strokeStyle = OVERLAY_TOKENS.refused
  ctx.stroke()
  ctx.restore()
}

/** Opacity of the --block tint over a refused-as-a-whole preview (§7.0.6). */
export const BLOCKED_TINT_ALPHA = 0.3

function onBoard(c: CellPos): boolean {
  return c.x >= 1 && c.x <= BOARD_WIDTH && c.y >= 1 && c.y <= BOARD_HEIGHT
}

/**
 * Tool previews (WP3's toolPreviewStore). `blocked` (the operation would be
 * refused as a whole, §7.0.6) draws the tint, the edges and the outline in
 * --block instead of the accent / white ants.
 */
function drawPreview(ctx: Paint2D, input: OverlayInput, g: Grid, sprite: SpriteSource): void {
  const p = input.preview
  if (!p) return
  const blocked = p.blocked === true
  if (p.ghost && p.ghost.length) {
    const outlineOnly = p.ghost.filter((c) => (c.char === undefined || c.attr === undefined) && onBoard(c))
    if (outlineOnly.length) {
      const mask = new Uint8Array(BOARD_WIDTH * BOARD_HEIGHT)
      ctx.save()
      if (blocked) ctx.globalAlpha = BLOCKED_TINT_ALPHA
      ctx.fillStyle = blocked ? CHROME_COLORS.block : OVERLAY_TOKENS.fillPreview
      for (const c of outlineOnly) {
        mask[(c.y - 1) * BOARD_WIDTH + (c.x - 1)] = 1
        ctx.fillRect(cellX(g, c.x), cellY(g, c.y), g.cw, g.ch)
      }
      ctx.restore()
      const edge = blocked ? CHROME_COLORS.block : OVERLAY_TOKENS.fillPreviewEdge
      drawSegments(ctx, maskOutline(mask, BOARD_WIDTH, BOARD_HEIGHT), g, edge, edge, 0, 1e6)
    }
    const glyphs = p.ghost.filter((c) => c.char !== undefined && c.attr !== undefined && onBoard(c))
    ctx.save()
    ctx.globalAlpha = OVERLAY_TOKENS.ghostOpacity
    ctx.imageSmoothingEnabled = false
    for (const c of glyphs) {
      const img = sprite(c.char as number, c.attr as number)
      if (img) ctx.drawImage(img, cellX(g, c.x), cellY(g, c.y), g.cw, g.ch)
    }
    ctx.restore()
    if (blocked && glyphs.length) {
      const mask = new Uint8Array(BOARD_WIDTH * BOARD_HEIGHT)
      ctx.save()
      ctx.globalAlpha = BLOCKED_TINT_ALPHA
      ctx.fillStyle = CHROME_COLORS.block
      for (const c of glyphs) {
        mask[(c.y - 1) * BOARD_WIDTH + (c.x - 1)] = 1
        ctx.fillRect(cellX(g, c.x), cellY(g, c.y), g.cw, g.ch)
      }
      ctx.restore()
      drawSegments(ctx, maskOutline(mask, BOARD_WIDTH, BOARD_HEIGHT), g, CHROME_COLORS.block, CHROME_COLORS.block, 0, 1e6)
    }
  }
  if (p.outline) {
    const r = p.outline
    const mask = new Uint8Array(BOARD_WIDTH * BOARD_HEIGHT)
    for (let y = Math.max(1, r.y); y < Math.min(BOARD_HEIGHT + 1, r.y + r.h); y++)
      for (let x = Math.max(1, r.x); x < Math.min(BOARD_WIDTH + 1, r.x + r.w); x++) mask[(y - 1) * BOARD_WIDTH + (x - 1)] = 1
    drawSegments(ctx, maskOutline(mask, BOARD_WIDTH, BOARD_HEIGHT), g, blocked ? CHROME_COLORS.block : OVERLAY_TOKENS.antsOn, OVERLAY_TOKENS.antsOff, 0, OVERLAY_TOKENS.antsDash)
  }
  for (const c of p.refused ?? []) drawRefusedX(ctx, g, c.x, c.y, 1)
}

/** Blink wall ray preview while the wall is inspected (§10.2): dashed --accent cells, black outside. */
function drawBlinkRay(ctx: Paint2D, input: OverlayInput, g: Grid): void {
  const at = input.inspected
  if (!at) return
  const cells = blinkRayCells(input.board, at.x, at.y)
  if (cells.length === 0) return
  const d = Math.max(1, Math.round(input.dpr))
  ctx.save()
  ctx.lineWidth = 1
  for (const c of cells) {
    const x0 = cellX(g, c.x)
    const y0 = cellY(g, c.y)
    ctx.setLineDash([])
    ctx.strokeStyle = OVERLAY_TOKENS.outline
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, g.cw - 1, g.ch - 1)
    ctx.setLineDash([3 * d, 2 * d])
    ctx.strokeStyle = CHROME_COLORS.accent
    ctx.strokeRect(x0 + 1.5, y0 + 1.5, g.cw - 3, g.ch - 3)
  }
  ctx.restore()
}

function cursorShake(effects: OverlayEffects, now: number, reduced: boolean, dpr: number): number {
  if (!effects.shake || reduced) return 0
  const t = (now - effects.shake.start) / MOTION_MS.refusalShake
  const keys = [0, -3, 3, -2, 0]
  if (t >= 1 || t < 0) return 0
  const pos = t * (keys.length - 1)
  const i = Math.floor(pos)
  const f = pos - i
  return Math.round((keys[i] + (keys[i + 1] - keys[i]) * f) * dpr)
}

function drawCursor(ctx: Paint2D, input: OverlayInput, g: Grid, effects: OverlayEffects, now: number, sprite: SpriteSource): number | null {
  let next: number | null = null
  const c = input.cursor
  const bumping = effects.bump && !input.reducedMotion && now - effects.bump.start < CARET_BUMP_MS
  const dx = cursorShake(effects, now, input.reducedMotion, input.dpr) + (bumping ? Math.round(2 * input.dpr) : 0)
  if (dx !== 0 || bumping) next = 0
  const x0 = cellX(g, c.x) + dx
  const y0 = cellY(g, c.y)
  ctx.save()
  if (input.modality === 'mouse') ctx.globalAlpha = 0.4
  if (input.mode === 'text' && input.textCaret) {
    const t = input.textCaret
    const on = input.reducedMotion || Math.floor(now / MOTION_MS.caretHalf) % 2 === 0
    if (!input.reducedMotion) next = MOTION_MS.caretHalf - (now % MOTION_MS.caretHalf)
    if (on) {
      const cx = cellX(g, t.x) + dx
      const cy = cellY(g, t.y)
      ctx.fillStyle = OVERLAY_TOKENS.outline
      ctx.fillRect(cx - 1, cy + g.ch - 3, g.cw + 2, 4)
      ctx.fillStyle = OVERLAY_TOKENS.cursorInner
      ctx.fillRect(cx, cy + g.ch - 2, g.cw, 2)
    }
  } else if (input.zztCursor) {
    const on = input.reducedMotion || Math.floor(now / MOTION_MS.blinkHalf) % 2 === 0
    if (!input.reducedMotion) next = MOTION_MS.blinkHalf - (now % MOTION_MS.blinkHalf)
    if (on) {
      // ┼ (#197) in $0F, the EGA glyph itself (ZZT's own cursor).
      const img = sprite(197, 0x0f)
      if (img) {
        ctx.imageSmoothingEnabled = false
        ctx.drawImage(img, x0, y0, g.cw, g.ch)
      } else {
        const s = input.step
        ctx.fillStyle = OVERLAY_TOKENS.cursorInner
        ctx.fillRect(x0, y0 + 6 * s, g.cw, s)
        ctx.fillRect(x0 + 3 * s, y0, s, g.ch)
      }
    }
  } else if (input.mode === 'draw') {
    ctx.lineWidth = 1
    ctx.strokeStyle = OVERLAY_TOKENS.cursorOuter
    ctx.strokeRect(x0 - 2.5, y0 - 2.5, g.cw + 5, g.ch + 5)
    ctx.lineWidth = 2
    ctx.strokeStyle = OVERLAY_TOKENS.cursorDraw
    ctx.strokeRect(x0 - 2, y0 - 2, g.cw + 4, g.ch + 4)
  } else {
    doubleRing(ctx, x0, y0, g.cw, g.ch, OVERLAY_TOKENS.cursorInner, OVERLAY_TOKENS.cursorOuter)
  }
  if (effects.shake && input.reducedMotion) {
    ctx.globalAlpha = 1
    ctx.lineWidth = 2
    ctx.strokeStyle = CHROME_COLORS.block
    ctx.strokeRect(x0 - 3, y0 - 3, g.cw + 6, g.ch + 6)
    next = 0
  }
  ctx.restore()
  const a = input.shapeAnchor
  if (a) {
    const ax = cellX(g, a.x) + g.cw / 2
    const ay = cellY(g, a.y) + g.ch / 2
    ctx.fillStyle = OVERLAY_TOKENS.outline
    ctx.fillRect(Math.round(ax) - 2, Math.round(ay) - 2, 5, 5)
    ctx.fillStyle = CHROME_COLORS.accent
    ctx.fillRect(Math.round(ax) - 1, Math.round(ay) - 1, 3, 3)
  }
  return next
}

function drawFlashes(ctx: Paint2D, input: OverlayInput, g: Grid, effects: OverlayEffects, now: number): boolean {
  let animating = false
  for (const f of effects.flashes) {
    const t = now - f.start
    const x0 = cellX(g, f.rect.x)
    const y0 = cellY(g, f.rect.y)
    const w = f.rect.w * g.cw
    const h = f.rect.h * g.ch
    ctx.save()
    if (f.kind === 'locate') {
      let alpha = 1
      let grow = 0
      if (input.reducedMotion) {
        alpha = t < MOTION_MS.locateStatic ? 1 : Math.max(0, 1 - (t - MOTION_MS.locateStatic) / MOTION_MS.locateStaticFade)
      } else if (t < MOTION_MS.locateShrink) {
        grow = Math.round(24 * (1 - easeOut(t / MOTION_MS.locateShrink)))
      } else if (t > MOTION_MS.locateShrink + MOTION_MS.locateHold) {
        const p = ((t - MOTION_MS.locateShrink - MOTION_MS.locateHold) % MOTION_MS.locatePulse) / MOTION_MS.locatePulse
        alpha = 1 - 0.7 * Math.sin(Math.PI * p)
      }
      ctx.globalAlpha = alpha
      ctx.lineWidth = 1
      ctx.strokeStyle = OVERLAY_TOKENS.outline
      ctx.strokeRect(x0 - grow - 2.5, y0 - grow - 2.5, w + 2 * grow + 5, h + 2 * grow + 5)
      ctx.lineWidth = 2
      ctx.strokeStyle = CHROME_COLORS.accent
      ctx.strokeRect(x0 - grow - 1, y0 - grow - 1, w + 2 * grow + 2, h + 2 * grow + 2)
    } else {
      ctx.globalAlpha = 0.9 * (1 - easeIn(Math.min(1, t / MOTION_MS.undoFlash)))
      ctx.lineWidth = 1
      ctx.strokeStyle = CHROME_COLORS.accent
      ctx.strokeRect(x0 - 0.5, y0 - 0.5, w + 1, h + 1)
    }
    ctx.restore()
    animating = true
  }
  return animating
}

/**
 * Paints the whole overlay. Returns the delay in ms before the next paint
 * is needed (0 = next animation frame) or null when nothing animates.
 */
export function paintOverlay(ctx: Paint2D, input: OverlayInput, effects: OverlayEffects, now: number, sprite: SpriteSource, size: { width: number; height: number }): number | null {
  const g = gridOf(input)
  let next: number | null = null
  const want = (ms: number | null): void => {
    if (ms === null) return
    next = next === null ? ms : Math.min(next, ms)
  }
  ctx.clearRect(0, 0, size.width, size.height)
  const o = input.overlays
  const hover = input.modality === 'mouse' ? input.hover : null

  if (input.readOnly) drawHatch(ctx, g.m, g.m, g.w, g.h, OVERLAY_TOKENS.invalid, 10 * input.step)

  if (o.crosshair && hover) {
    ctx.fillStyle = OVERLAY_TOKENS.crosshair
    ctx.fillRect(g.m, cellY(g, hover.y), g.w, g.ch)
    ctx.fillRect(cellX(g, hover.x), g.m, g.cw, g.h)
  }
  if (o.grid && input.step / input.dpr >= 2 - 1e-9) drawGrid(ctx, g)

  if (o.colouredEmpties) {
    ctx.save()
    ctx.globalAlpha = 0.55
    ctx.imageSmoothingEnabled = false
    for (const e of colouredEmpties(input.board)) {
      const img = sprite(250, e.colour)
      if (img) ctx.drawImage(img, cellX(g, e.x), cellY(g, e.y), g.cw, g.ch)
    }
    ctx.restore()
  }

  const invalid = invalidCells(input.board)
  if (invalid.length) {
    for (const c of invalid) drawHatch(ctx, cellX(g, c.x), cellY(g, c.y), g.cw, g.ch, OVERLAY_TOKENS.invalid, Math.max(4, 3 * input.step))
    ctx.save()
    ctx.font = `bold ${Math.max(8, Math.round(g.ch * 0.7))}px "${FONT_FAMILIES.mono}", monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const c of invalid) {
      ctx.fillStyle = OVERLAY_TOKENS.outline
      ctx.fillText('?', cellX(g, c.x) + g.cw / 2 + 1, cellY(g, c.y) + g.ch / 2 + 1)
      ctx.fillStyle = OVERLAY_TOKENS.labelFg
      ctx.fillText('?', cellX(g, c.x) + g.cw / 2, cellY(g, c.y) + g.ch / 2)
    }
    ctx.restore()
  }

  if (o.blink === 'still' && input.cells) {
    ctx.save()
    ctx.fillStyle = CHROME_COLORS.warn
    for (const i of blinkCellIndices(input.cells)) {
      const x0 = g.m + (i % BOARD_WIDTH) * g.cw
      const y = g.m + (Math.floor(i / BOARD_WIDTH) + 1) * g.ch - 1
      for (let x = 0; x < g.cw; x += 2) ctx.fillRect(x0 + x, y, 1, 1)
    }
    ctx.restore()
  }

  if (o.statMarkers) drawStatMarkers(ctx, input, g, effects, now)
  if (effects.pops.length && !input.reducedMotion) want(0)
  if (o.statsUnder) drawUnderMarkers(ctx, input, g)
  if (o.problemMarkers) drawProblemMarkers(ctx, input, g)
  if (o.playerStart) drawPlayerStart(ctx, input, g)
  if (o.blockedEdges) drawBlockedEdges(ctx, input, g)
  drawLabels(ctx, input, g)

  const antsOffset = input.reducedMotion ? 0 : ((now / MOTION_MS.antsCycle) * 2 * OVERLAY_TOKENS.antsDash) % (2 * OVERLAY_TOKENS.antsDash)
  if (input.selection && input.selection.count > 0) {
    drawSegments(ctx, maskOutline(input.selection.mask, BOARD_WIDTH, BOARD_HEIGHT), g, OVERLAY_TOKENS.antsOn, OVERLAY_TOKENS.antsOff, antsOffset, OVERLAY_TOKENS.antsDash)
    if (!input.reducedMotion) want(0)
  }
  if (input.showHandles && isRectangularSelection(input.selection) && !input.float) {
    const r = input.selection.bounds
    const hs = Math.round(HANDLE_CSS * input.dpr)
    for (const h of selectionHandles(r)) {
      const x = Math.round(g.m + h.cx * g.cw - hs / 2)
      const y = Math.round(g.m + h.cy * g.ch - hs / 2)
      ctx.fillStyle = OVERLAY_TOKENS.outline
      ctx.fillRect(x - 1, y - 1, hs + 2, hs + 2)
      ctx.fillStyle = CHROME_COLORS.accent
      ctx.fillRect(x, y, hs, hs)
    }
  }
  const f = input.float
  if (f) {
    const mask = f.mask ?? new Uint8Array(f.w * f.h).fill(1)
    drawSegments(ctx, maskOutline(mask, f.w, f.h, f.x, f.y), g, f.refused ? CHROME_COLORS.block : OVERLAY_TOKENS.antsOn, OVERLAY_TOKENS.antsOff, antsOffset, OVERLAY_TOKENS.antsDash)
    if (!input.reducedMotion) want(0)
  }

  drawBlinkRay(ctx, input, g)
  drawPreview(ctx, input, g, sprite)
  for (const r of effects.refused) {
    const p = Math.min(1, (now - r.start) / MOTION_MS.refusedCell)
    drawRefusedX(ctx, g, r.x, r.y, 1 - p)
  }
  if (effects.refused.length) want(0)

  if (hover && input.hover) {
    const dx = cursorShake(effects, now, input.reducedMotion, input.dpr)
    doubleRing(ctx, cellX(g, hover.x) + dx, cellY(g, hover.y), g.cw, g.ch, OVERLAY_TOKENS.hover, OVERLAY_TOKENS.hoverOuter)
  }
  want(drawCursor(ctx, input, g, effects, now, sprite))
  if (drawFlashes(ctx, input, g, effects, now)) want(0)

  const label = input.preview?.label
  if (label && input.preview) {
    const at = previewLabelAnchor(input.preview, hover, input.cursor)
    const x = cellX(g, at.x) + g.cw + Math.round(12 * input.dpr)
    const y = cellY(g, at.y) + g.ch + Math.round(4 * input.dpr)
    const { w, h } = pillSize(ctx, label, input.dpr)
    const maxX = size.width - w - 1
    const maxY = size.height - h - 1
    drawPill(ctx, label, Math.max(0, Math.min(maxX, x)), Math.max(0, Math.min(maxY, y)), input.dpr, input.preview.blocked === true ? 'block' : 'plain')
  }
  return next
}

/** Where a tool preview's label pill goes: the tool's `labelAt`, else the hovered cell, else the keyboard cursor. */
export function previewLabelAnchor(preview: ToolPreview, hover: CellPos | null, cursor: CellPos): CellPos {
  return preview.labelAt ?? hover ?? cursor
}
