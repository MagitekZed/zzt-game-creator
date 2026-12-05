/**
 * Board zoom maths (UI-SPEC §2.3). Zoom is an integer DEVICE scale s; the
 * board's backing store is 480·s × 350·s device px and its CSS size is
 * 480·s/DPR × 350·s/DPR, so every board pixel is a whole number of device
 * pixels. Pure functions shared by the ZoomControl (labels, steps) and the
 * board viewport (Fit).
 */

/** Board size in CSS px at device scale 1 and DPR 1 (60×8 by 25×14). */
export const BOARD_PX_W = 480
export const BOARD_PX_H = 350

/** Offered steps keep the board's CSS width within these bounds (§2.3). */
export const MIN_BOARD_CSS_W = 240
export const MAX_BOARD_CSS_W = 1920

/** Fit margins: 16 px ruler + 28 px exit-chip zone on each side; +24 for the frame label (§2.3). */
export const FIT_MARGIN = 88
export const FRAME_LABEL_H = 24
/** Focus mode hides rulers and exit chips: 8 px margins (§2.3). */
export const FOCUS_FIT_MARGIN = 16

function validDpr(dpr: number): number {
  return Number.isFinite(dpr) && dpr > 0 ? dpr : 1
}

/** Every device scale whose CSS width lies within 240..1920 (at least one step is always offered). */
export function zoomSteps(dpr: number): number[] {
  const d = validDpr(dpr)
  const out: number[] = []
  for (let s = 1; (BOARD_PX_W * s) / d <= MAX_BOARD_CSS_W + 1e-9; s++) {
    if ((BOARD_PX_W * s) / d >= MIN_BOARD_CSS_W - 1e-9) out.push(s)
  }
  return out.length > 0 ? out : [1]
}

/** CSS scale of a device step: s / DPR. */
export function cssScale(step: number, dpr: number): number {
  return step / validDpr(dpr)
}

/** '2×', '0.67×', '1.6×': the CSS scale rounded to 0.01 without trailing zeros. */
export function zoomLabel(step: number, dpr: number): string {
  const v = Math.round(cssScale(step, dpr) * 100) / 100
  return `${String(v)}×`
}

/** CSS size of the board at a step. */
export function boardCssSize(step: number, dpr: number): { width: number; height: number } {
  const d = validDpr(dpr)
  return { width: (BOARD_PX_W * step) / d, height: (BOARD_PX_H * step) / d }
}

export interface FitOptions {
  /** Focus mode: no rulers / exit chips (8 px margins). */
  readonly focusMode?: boolean
}

/**
 * Fit (§2.3): the largest offered step with boardW + 88 ≤ wellW and
 * boardH + 88 + 24 ≤ wellH (focus mode: 16 instead of 88). When nothing
 * fits, the smallest offered step.
 */
export function fitStep(wellW: number, wellH: number, dpr: number, opts: FitOptions = {}): number {
  const steps = zoomSteps(dpr)
  const margin = opts.focusMode ? FOCUS_FIT_MARGIN : FIT_MARGIN
  let best = steps[0]
  for (const s of steps) {
    const { width, height } = boardCssSize(s, dpr)
    if (width + margin <= wellW && height + margin + FRAME_LABEL_H <= wellH) best = s
  }
  return best
}

/** The next offered step after `step` in `dir` (clamped to the offered range). */
export function stepZoom(step: number, dir: 1 | -1, dpr: number): number {
  const steps = zoomSteps(dpr)
  if (dir > 0) return steps.find((s) => s > step) ?? steps[steps.length - 1]
  for (let i = steps.length - 1; i >= 0; i--) if (steps[i] < step) return steps[i]
  return steps[0]
}
