/**
 * Design-system styles entry (WP0b).
 *
 * `import './ui/styles'` (or `import './ui/styles/global.css'`) once in
 * src/main.tsx installs the tokens, fonts and base styles. This module also
 * exports the JS token mirror and font helpers.
 */

import './global.css'
import dosFontUrl from '../fonts/ZgcCp437-8x16.ttf?url'
import { DOS_FONT_SIZE_PX, FONT_FAMILIES } from './tokens'

export {
  CHROME_COLORS,
  CHROME_COLOR_VARS,
  DOS_CELL,
  DOS_FONT_SIZE_PX,
  DOS_LINE_HEIGHT_PX,
  EASING,
  FONT_FAMILIES,
  MOTION_MS,
  MOTION_VARS,
  OVERLAY_TOKENS,
  OVERLAY_TOKEN_VARS,
  SIZES,
  Z_LAYERS,
  prefersReducedMotion,
  readCssToken,
} from './tokens'

/** Hashed URL of the generated CP437 web font (for a <link rel="preload">). */
export { dosFontUrl }

let preloading: Promise<boolean> | null = null

/**
 * Starts loading the "ZGC CP437" font now instead of when code first renders
 * (UI-SPEC §3.4: preloaded, font-display: block). Adds a
 * `<link rel="preload" as="font">` and asks the FontFaceSet to load it.
 * Resolves true once the face is ready (false if fonts are unavailable).
 * Safe to call more than once; call it from main.tsx.
 */
export function preloadDosFont(): Promise<boolean> {
  if (preloading) return preloading
  if (typeof document === 'undefined') return Promise.resolve(false)
  if (!document.head.querySelector('link[data-zgc-font="dos"]')) {
    const link = document.createElement('link')
    link.rel = 'preload'
    link.as = 'font'
    link.type = 'font/ttf'
    link.href = dosFontUrl
    link.crossOrigin = 'anonymous'
    link.dataset.zgcFont = 'dos'
    document.head.appendChild(link)
  }
  const fonts = document.fonts as FontFaceSet | undefined
  if (!fonts || typeof fonts.load !== 'function') {
    preloading = Promise.resolve(false)
    return preloading
  }
  preloading = fonts
    .load(`${DOS_FONT_SIZE_PX}px "${FONT_FAMILIES.dos}"`)
    .then((faces) => faces.length > 0)
    .catch(() => false)
  return preloading
}
