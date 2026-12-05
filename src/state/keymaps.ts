/**
 * Keymap presets (UI-SPEC §20) and key-spec helpers.
 *
 * The per-command bindings live with the commands (each WP's commands.ts);
 * this module holds preset metadata (labels, the Welcome sheet differences,
 * preset side effects) and the helpers every WP uses to declare and display
 * keys:
 *
 *   keys('Ctrl+K', 'Ctrl+Shift+P')      → KeySpec[]
 *   keys('Shift+1')                     → [{ code: 'Digit1', shift: true }]
 *   keys('O I')                         → [{ leader: 'O', key: 'i' }]
 *   formatKeySpec({ key: 'k', ctrl: true }, 'mac') → '⌘K'
 */

import { isCmdNativeSpec } from './commands'
import type { KeySpec, Platform } from './commands'
import type { KeymapPreset } from './types'

export interface KeymapPresetInfo {
  readonly id: KeymapPreset
  readonly label: string
  readonly description: string
  /** Four-line differences for the Welcome sheet cards (§18.3). */
  readonly differences: readonly string[]
  /** Placement-prompt setting chosen together with the preset (§1.1). */
  readonly placementPrompts: 'essentials' | 'always'
}

export const KEYMAP_PRESETS: readonly KeymapPresetInfo[] = Object.freeze([
  {
    id: 'modern',
    label: 'Modern',
    description: 'Single-letter tools (V B E L R G I T H), Shift+arrows select. The default.',
    differences: ['Shift+arrows: selects', 'F: fill · X: swap colours', 'C: all 16 colours', '1–0: patterns and slots'],
    placementPrompts: 'essentials',
  },
  {
    id: 'zzt',
    label: 'ZZT 3.2',
    description: "ZZT's own editor keys: Shift+arrows draw, X flood-fills, C cycles colours 9–15.",
    differences: ['Shift+arrows: draws', 'X: flood fill', 'C: colours 9–15', 'P: patterns + copied tile'],
    placementPrompts: 'always',
  },
  {
    id: 'kevedit',
    label: 'KevEdit',
    description: 'KevEdit habits: lower/upper-case letters, x/X select, f fill, r swap.',
    differences: ['Shift+arrows: selects', 'x / X: flood-select / select similar', 'c / C: next fg / bg', '0–9: slots, a acquires'],
    placementPrompts: 'essentials',
  },
])

export const KEYMAP_PRESET_IDS: readonly KeymapPreset[] = Object.freeze(KEYMAP_PRESETS.map((p) => p.id))

export function keymapPresetInfo(id: KeymapPreset): KeymapPresetInfo {
  return KEYMAP_PRESETS.find((p) => p.id === id) ?? KEYMAP_PRESETS[0]
}

const MODIFIERS: Readonly<Record<string, 'ctrl' | 'shift' | 'alt' | 'meta'>> = {
  ctrl: 'ctrl',
  control: 'ctrl',
  shift: 'shift',
  alt: 'alt',
  option: 'alt',
  opt: 'alt',
  meta: 'meta',
  cmd: 'meta',
  command: 'meta',
  win: 'meta',
}

const NAMED_KEYS: Readonly<Record<string, string>> = {
  space: ' ',
  esc: 'Escape',
  escape: 'Escape',
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  backspace: 'Backspace',
  del: 'Delete',
  delete: 'Delete',
  ins: 'Insert',
  insert: 'Insert',
  home: 'Home',
  end: 'End',
  pgup: 'PageUp',
  pageup: 'PageUp',
  pgdn: 'PageDown',
  pagedown: 'PageDown',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
  plus: '+',
  minus: '-',
}

/**
 * Parse 'Ctrl+Shift+Z', 'Shift+1', 'Alt+Enter', 'F5', 'Numpad8', '?', 'O I'.
 * Letters become lower-case keys; digits become `DigitN` codes; `KeyX`,
 * `DigitN`, `NumpadX` tokens become codes; 'Space' is ' '. A trailing '+'
 * (as in 'Ctrl++') is the plus key.
 * @throws Error for an empty or malformed spec.
 */
export function parseKeySpec(text: string): KeySpec {
  const s = text.trim()
  if (s === '') throw new Error('empty key spec')
  const leaderMatch = /^O\s+(\S+)$/.exec(s)
  if (leaderMatch) return { ...parseKeySpec(leaderMatch[1]), leader: 'O' }
  const tokens = s.endsWith('++') ? [...s.slice(0, -2).split('+'), '+'] : s === '+' ? ['+'] : s.split('+')
  const last = tokens.pop()
  if (last === undefined || last === '') throw new Error(`malformed key spec '${text}'`)
  const spec: { key?: string; code?: string; ctrl?: boolean; shift?: boolean; alt?: boolean; meta?: boolean } = {}
  for (const t of tokens) {
    const m = MODIFIERS[t.trim().toLowerCase()]
    if (!m) throw new Error(`unknown modifier '${t}' in '${text}'`)
    spec[m] = true
  }
  if (/^(Key[A-Z]|Digit[0-9]|Numpad\w+)$/.test(last)) spec.code = last
  else if (/^[0-9]$/.test(last)) spec.code = `Digit${last}`
  else if (last.length === 1) spec.key = /^[A-Z]$/.test(last) ? last.toLowerCase() : last
  else spec.key = NAMED_KEYS[last.toLowerCase()] ?? last
  return spec
}

/** Parse several specs: `keys('Ctrl+Z')`. */
export function keys(...specs: string[]): KeySpec[] {
  return specs.map(parseKeySpec)
}

const DISPLAY_NAMES: Readonly<Record<string, string>> = {
  ' ': 'Space',
  space: 'Space',
  escape: 'Esc',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  pageup: 'PgUp',
  pagedown: 'PgDn',
  delete: 'Del',
  insert: 'Ins',
  backspace: 'Backspace',
  enter: 'Enter',
}

function displayKey(spec: KeySpec): string {
  if (spec.code !== undefined) {
    const m = /^(?:Key|Digit)(.)$/.exec(spec.code)
    if (m) return m[1].toUpperCase()
    const n = /^Numpad(.+)$/.exec(spec.code)
    if (n) return `Num ${n[1]}`
    return spec.code
  }
  const k = spec.key ?? ''
  if (k.length === 1 && k !== ' ') return k.toUpperCase()
  return DISPLAY_NAMES[k.toLowerCase()] ?? DISPLAY_NAMES[k] ?? k
}

/** Human label of a key spec: 'Ctrl+Shift+Z', 'Shift+1', 'O I'; macOS uses ⌘ ⌥ ⇧ ⌃ for Cmd-native chords. */
export function formatKeySpec(spec: KeySpec, platform: Platform = 'other'): string {
  const key = displayKey(spec)
  if (platform === 'mac') {
    const parts = [spec.ctrl ? (isCmdNativeSpec(spec) ? '⌘' : '⌃') : '', spec.alt ? '⌥' : '', spec.shift ? '⇧' : '', spec.meta ? '⌘' : ''].join('')
    const chord = `${parts}${key}`
    return spec.leader ? `${spec.leader} ${chord}` : chord
  }
  const mods = [spec.ctrl ? 'Ctrl' : '', spec.alt ? 'Alt' : '', spec.shift ? 'Shift' : '', spec.meta ? 'Meta' : ''].filter(Boolean)
  const chord = [...mods, key].join('+')
  return spec.leader ? `${spec.leader} ${chord}` : chord
}

/** 'Ctrl+K, Ctrl+Shift+P' (or '' when unbound). */
export function formatKeys(specs: readonly KeySpec[], platform: Platform = 'other', separator = ', '): string {
  return specs.map((s) => formatKeySpec(s, platform)).join(separator)
}
