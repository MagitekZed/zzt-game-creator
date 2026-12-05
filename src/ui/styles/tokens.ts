/**
 * JavaScript mirror of the design tokens in tokens.css (docs/UI-SPEC.md §3),
 * for code that cannot use CSS: overlay/board canvases, timers, inline
 * computations. tokens.test.ts checks every value here against tokens.css,
 * so the two cannot drift.
 *
 * EGA colours are NOT mirrored here: use PALETTE_RGB from src/core/elements
 * (the single source for the 16 board colours; --ega-0..15 equal it).
 */

/** §3.1 chrome colours most often needed on canvases (markers, rings, labels). */
export const CHROME_COLORS = {
  bgApp: '#0e0f13',
  bgPanel: '#16181e',
  bgRaised: '#1d2028',
  bgWell: '#1a1c22',
  borderSubtle: '#262a34',
  borderStrong: '#363b48',
  text1: '#e8eaf0',
  text2: '#a4aab8',
  text3: '#7e8597',
  accent: '#9b8cff',
  focus: '#b4a9ff',
  block: '#ff5c6c',
  error: '#ff8a4c',
  warn: '#f5b83d',
  info: '#6cb4ff',
  style: '#8fa3c7',
  ok: '#3dd6b5',
} as const

/** §3.3 overlay tokens (overlay canvas, device pixels). */
export const OVERLAY_TOKENS = {
  cursorInner: '#ffffff',
  cursorOuter: '#000000',
  cursorDraw: '#9b8cff',
  hover: 'rgba(255, 255, 255, 0.7)',
  hoverOuter: 'rgba(0, 0, 0, 0.7)',
  ghostOpacity: 0.65,
  antsOn: '#ffffff',
  antsOff: '#000000',
  /** Device px on, then the same off. */
  antsDash: 4,
  fillPreview: 'rgba(155, 140, 255, 0.3)',
  fillPreviewEdge: '#9b8cff',
  gridMinor: 'rgba(255, 255, 255, 0.07)',
  gridMajor: 'rgba(255, 255, 255, 0.14)',
  labelBg: 'rgba(0, 0, 0, 0.78)',
  labelFg: '#ffffff',
  /** px, JetBrains Mono. */
  labelSize: 10,
  labelRadius: 3,
  under: '#ffd24a',
  invalid: 'rgba(255, 85, 255, 0.45)',
  refused: '#ff5c6c',
  outline: '#000000',
  crosshair: 'rgba(255, 255, 255, 0.06)',
  statMarker: '#9b8cff',
  hudBg: 'rgba(0, 0, 0, 0.82)',
} as const

/** CSS custom property name for each OVERLAY_TOKENS key (for the drift test and docs). */
export const OVERLAY_TOKEN_VARS: Readonly<Record<keyof typeof OVERLAY_TOKENS, string>> = {
  cursorInner: '--ov-cursor-inner',
  cursorOuter: '--ov-cursor-outer',
  cursorDraw: '--ov-cursor-draw',
  hover: '--ov-hover',
  hoverOuter: '--ov-hover-outer',
  ghostOpacity: '--ov-ghost-opacity',
  antsOn: '--ov-ants-on',
  antsOff: '--ov-ants-off',
  antsDash: '--ov-ants-dash',
  fillPreview: '--ov-fill-preview',
  fillPreviewEdge: '--ov-fill-preview-edge',
  gridMinor: '--ov-grid-minor',
  gridMajor: '--ov-grid-major',
  labelBg: '--ov-label-bg',
  labelFg: '--ov-label-fg',
  labelSize: '--ov-label-size',
  labelRadius: '--ov-label-radius',
  under: '--ov-under',
  invalid: '--ov-invalid',
  refused: '--ov-refused',
  outline: '--ov-outline',
  crosshair: '--ov-crosshair',
  statMarker: '--ov-stat-marker',
  hudBg: '--hud-bg',
}

/** CSS custom property name for each CHROME_COLORS key. */
export const CHROME_COLOR_VARS: Readonly<Record<keyof typeof CHROME_COLORS, string>> = {
  bgApp: '--bg-app',
  bgPanel: '--bg-panel',
  bgRaised: '--bg-raised',
  bgWell: '--bg-well',
  borderSubtle: '--border-subtle',
  borderStrong: '--border-strong',
  text1: '--text-1',
  text2: '--text-2',
  text3: '--text-3',
  accent: '--accent',
  focus: '--focus',
  block: '--block',
  error: '--error',
  warn: '--warn',
  info: '--info',
  style: '--style',
  ok: '--ok',
}

/** §3.6 motion durations and the timings of §3.7 / §22 behaviours, in milliseconds. */
export const MOTION_MS = {
  dur1: 80,
  dur2: 120,
  dur3: 180,
  dur4: 240,
  dur5: 400,
  exit1: 80,
  exit2: 120,
  exit3: 140,
  exit4: 170,
  dialog: 200,
  dialogDelay: 40,
  /** EGA blink phase; full cycle 534 ms (Zeta). */
  blinkHalf: 267,
  caretHalf: 530,
  /** Tooltip open delay; instant if another tooltip closed less than tooltipGrace ago. */
  tooltipDelay: 400,
  tooltipGrace: 800,
  /** Toast lifetimes: info, with an action; errors persist. */
  toastInfo: 4000,
  toastAction: 6000,
  /** HUD pill lifetime for refusals. */
  hudRefusal: 1600,
  /** Resize handle hover highlight delay. */
  resizeHover: 80,
  // §22 motion catalogue timings (canvas / JS-driven animations).
  /** Tool options crossfade: out, then in. */
  toolOptionsOut: 60,
  toolOptionsIn: 120,
  /** Which-key popup appears after the leader key is held this long. */
  whichKeyDelay: 250,
  /** Marching ants: lineDashOffset 0→8 device px per cycle. */
  antsCycle: 640,
  /** Locate ring: shrink, hold, then two pulses of this length each. */
  locateShrink: 280,
  locateHold: 300,
  locatePulse: 450,
  /** Reduced-motion Locate: static ring, then fade. */
  locateStatic: 1200,
  locateStaticFade: 200,
  /** Undo/redo flash of the affected bounds. */
  undoFlash: 400,
  /** Refusal shake on the cursor ring / HUD / popover (reduced motion: 300 ms outline flash). */
  refusalShake: 150,
  refusalFlash: 300,
  /** Refused cell X fade. */
  refusedCell: 400,
  /** Stat-created marker pop (--ease-spring). */
  statPop: 160,
  /** Save success: dot pulse, check morph, "Saved" label lifetime. */
  saveDot: 400,
  saveCheck: 120,
  savedLabel: 1600,
} as const

/** CSS custom property name for the MOTION_MS keys that exist in tokens.css. */
export const MOTION_VARS: Readonly<Partial<Record<keyof typeof MOTION_MS, string>>> = {
  dur1: '--dur-1',
  dur2: '--dur-2',
  dur3: '--dur-3',
  dur4: '--dur-4',
  dur5: '--dur-5',
  exit1: '--dur-exit-1',
  exit2: '--dur-exit-2',
  exit3: '--dur-exit-3',
  exit4: '--dur-exit-4',
  dialog: '--dur-dialog',
  dialogDelay: '--delay-dialog',
  blinkHalf: '--blink-half',
  caretHalf: '--caret-half',
}

/** §3.6 easing curves. */
export const EASING = {
  out: 'cubic-bezier(0.2, 0, 0, 1)',
  in: 'cubic-bezier(0.4, 0, 1, 1)',
  inout: 'cubic-bezier(0.4, 0, 0.2, 1)',
  spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
} as const

/** §3.5 z-layers. */
export const Z_LAYERS = {
  board: 0,
  overlay: 1,
  hud: 10,
  dock: 20,
  bottomDrawer: 30,
  helpDrawer: 35,
  popover: 40,
  whichKey: 45,
  tooltip: 50,
  scrim: 59,
  dialog: 60,
  playtest: 70,
  toast: 80,
  drop: 90,
} as const

/** §3.5 fixed layout sizes in CSS px. */
export const SIZES = {
  control: 28,
  controlLg: 32,
  rowDense: 24,
  row: 28,
  rowComfortable: 32,
  icon: 16,
  iconRail: 18,
  targetMin: 24,
  topbar: 44,
  statusbar: 28,
  centerHeader: 40,
  tab: 32,
  rail: 48,
  railButton: 36,
  leftDock: 264,
  rightDock: 340,
  codePanel: 560,
  helpDrawer: 520,
  bottomDrawer: 240,
} as const

/** Font family names registered by global.css (§3.4). */
export const FONT_FAMILIES = {
  ui: 'Inter Variable',
  mono: 'JetBrains Mono',
  /** The generated CP437 VGA 8x16 web font (scripts/gen-web437.mjs). */
  dos: 'ZGC CP437',
} as const

/** The only size the DOS font is used at: one font pixel = one CSS pixel. */
export const DOS_FONT_SIZE_PX = 16
export const DOS_LINE_HEIGHT_PX = 20
/** One CP437 cell of the DOS font at 16 px, in CSS px. */
export const DOS_CELL = { width: 8, height: 16 } as const

/**
 * Reads a token's current computed value (e.g. readCssToken('--accent')).
 * Returns '' outside the browser or when the token is unknown.
 */
export function readCssToken(name: string, el?: Element): string {
  if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') return ''
  const target = el ?? document.documentElement
  return getComputedStyle(target).getPropertyValue(name).trim()
}

/**
 * True when motion should be reduced: the Settings override on <html>
 * (data-motion="reduced" | "full") wins over prefers-reduced-motion.
 */
export function prefersReducedMotion(): boolean {
  if (typeof document !== 'undefined') {
    const forced = document.documentElement.dataset.motion
    if (forced === 'reduced') return true
    if (forced === 'full') return false
  }
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
