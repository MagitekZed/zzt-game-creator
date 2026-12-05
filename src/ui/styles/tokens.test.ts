import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PALETTE_RGB } from '../../core/elements'
import { CHROME_COLORS, CHROME_COLOR_VARS, MOTION_MS, MOTION_VARS, OVERLAY_TOKENS, OVERLAY_TOKEN_VARS, Z_LAYERS } from './tokens'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..', '..')
const tokensCss = readFileSync(join(here, 'tokens.css'), 'utf8')
const globalCss = readFileSync(join(here, 'global.css'), 'utf8')

/** Custom properties declared in the first :root block (the defaults). */
function rootTokens(css: string): Map<string, string> {
  const start = css.indexOf(':root {')
  const end = css.indexOf('\n}', start)
  const block = css.slice(start, end).replace(/\/\*[\s\S]*?\*\//g, '')
  const map = new Map<string, string>()
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) map.set(m[1], m[2].trim())
  return map
}

const norm = (v: string) => v.replace(/\s+/g, '').toLowerCase()
const tokens = rootTokens(tokensCss)

describe('tokens.css (UI-SPEC §3)', () => {
  it('declares every chrome colour of §3.1 with its value', () => {
    const expected: Record<string, string> = {
      '--bg-app': '#0E0F13',
      '--bg-panel': '#16181E',
      '--bg-raised': '#1D2028',
      '--bg-input': '#111318',
      '--bg-hover': '#242833',
      '--bg-active': '#2C3140',
      '--bg-well': '#1A1C22',
      '--bg-code': '#101217',
      '--border-subtle': '#262A34',
      '--border-strong': '#363B48',
      '--text-1': '#E8EAF0',
      '--text-2': '#A4AAB8',
      '--text-3': '#7E8597',
      '--text-disabled': '#4F5563',
      '--text-inverse': '#0E0F13',
      '--accent': '#9B8CFF',
      '--accent-fill': '#6D5DF5',
      '--accent-fill-hover': '#7C6DFF',
      '--accent-fill-press': '#5B4BE0',
      '--accent-subtle': 'rgba(155,140,255,.16)',
      '--focus': '#B4A9FF',
      '--block': '#FF5C6C',
      '--block-bg': 'rgba(255,92,108,.14)',
      '--error': '#FF8A4C',
      '--warn': '#F5B83D',
      '--info': '#6CB4FF',
      '--style': '#8FA3C7',
      '--ok': '#3DD6B5',
      '--danger-fill': '#D64555',
      '--danger-fill-hover': '#E45363',
    }
    for (const [name, value] of Object.entries(expected)) {
      expect(tokens.has(name), name).toBe(true)
      expect(norm(tokens.get(name) ?? '').replace(/0\./g, '.'), name).toBe(norm(value).replace(/0\./g, '.'))
    }
    for (const bg of ['--error-bg', '--warn-bg', '--info-bg', '--ok-bg']) expect(tokens.get(bg)).toMatch(/0\.14\)$/)
  })

  it('declares --ega-0..15 equal to PALETTE_RGB (§3.2)', () => {
    PALETTE_RGB.forEach((hex, i) => expect(norm(tokens.get(`--ega-${i}`) ?? ''), `--ega-${i}`).toBe(norm(hex)))
  })

  it('declares spacing, radii, sizes, elevation, layers and motion (§3.5, §3.6)', () => {
    const sp = [2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48]
    sp.forEach((px, i) => expect(tokens.get(`--sp-${i + 1}`)).toBe(`${px}px`))
    for (const [name, v] of Object.entries({ '--radius-xs': '2px', '--radius-sm': '4px', '--radius-md': '6px', '--radius-lg': '8px', '--radius-pill': '999px' })) {
      expect(tokens.get(name), name).toBe(v)
    }
    for (const e of ['--e1', '--e2', '--e3', '--e-drawer', '--e-board-frame']) expect(tokens.has(e), e).toBe(true)
    for (const t of ['--t-display', '--t-title', '--t-heading', '--t-body-lg', '--t-body', '--t-strong', '--t-label', '--t-caption', '--t-overline', '--t-micro', '--t-mono', '--t-code']) {
      expect(tokens.has(t), t).toBe(true)
    }
    // UI text follows the UI scale (§21: root font scaling); the DOS code font never scales.
    expect(tokens.get('--ui-scale')).toBe('1')
    expect(tokens.get('--t-body')).toContain('calc(13px * var(--ui-scale))/calc(18px * var(--ui-scale))')
    expect(tokens.get('--t-code')).toContain('16px/20px')
    expect(tokens.get('--t-code')).not.toContain('--ui-scale')
    expect(tokens.get('--ease-out')).toBe('cubic-bezier(0.2, 0, 0, 1)')
    expect(tokens.get('--blink-half')).toBe('267ms')
  })

  it('keeps the JS mirror (tokens.ts) identical to the CSS', () => {
    for (const [key, name] of Object.entries(OVERLAY_TOKEN_VARS)) {
      const js = OVERLAY_TOKENS[key as keyof typeof OVERLAY_TOKENS]
      const css = tokens.get(name)
      expect(css, name).toBeDefined()
      const jsText = typeof js === 'number' && /px$/.test(css ?? '') ? `${js}px` : String(js)
      expect(norm(css ?? ''), name).toBe(norm(jsText))
    }
    for (const [key, name] of Object.entries(CHROME_COLOR_VARS)) {
      expect(norm(tokens.get(name) ?? ''), name).toBe(norm(CHROME_COLORS[key as keyof typeof CHROME_COLORS]))
    }
    for (const [key, name] of Object.entries(MOTION_VARS)) {
      expect(tokens.get(name ?? ''), name).toBe(`${MOTION_MS[key as keyof typeof MOTION_MS]}ms`)
    }
    for (const [key, z] of Object.entries(Z_LAYERS)) {
      const name = `--z-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`
      expect(tokens.get(name), name).toBe(String(z))
    }
  })

  it('honours prefers-contrast and prefers-reduced-motion (§3.1, §22)', () => {
    expect(tokensCss).toMatch(/@media \(prefers-contrast: more\)/)
    expect(tokensCss).toMatch(/@media \(prefers-reduced-motion: reduce\)/)
    expect(tokensCss).toMatch(/:root\[data-motion='reduced'\][^{]*\{[^}]*--motion: 0/)
  })
})

describe('global.css', () => {
  it('imports the tokens and fonts and registers "ZGC CP437" with font-display: block', () => {
    expect(globalCss).toContain("@import './tokens.css'")
    expect(globalCss).toContain('@fontsource-variable/inter')
    expect(globalCss).toContain('@fontsource/jetbrains-mono')
    const face = /@font-face\s*\{[^}]*\}/.exec(globalCss)?.[0] ?? ''
    expect(face).toContain("font-family: 'ZGC CP437'")
    expect(face).toContain('font-display: block')
    const url = /url\('([^']+)'\)/.exec(face)?.[1] ?? ''
    expect(existsSync(join(here, url)), url).toBe(true)
    expect(tokens.get('--font-dos')).toMatch(/^'ZGC CP437'/)
  })

  it('has a keyboard-only focus ring (§3.7)', () => {
    expect(globalCss).toMatch(/:focus-visible\s*\{\s*outline: 2px solid var\(--focus\);\s*outline-offset: 2px;/)
  })
})

describe('generated CP437 web font', () => {
  it('is up to date with pcface and src/core/cp437.ts (gen-web437 --check)', () => {
    const out = execFileSync(process.execPath, [join(root, 'scripts', 'gen-web437.mjs'), '--check'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    expect(out).toContain('is up to date')
  }, 30000)
})
