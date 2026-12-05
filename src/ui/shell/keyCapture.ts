/**
 * Settings › Keyboard rebinding helpers (UI-SPEC §20, §21), pure: turn a
 * pressed key into a KeySpec that the registry's matcher accepts, refuse
 * browser/OS-reserved chords (§20.5), and find conflicts.
 */

import type { CommandRegistry, KeyEventLike, KeySpec } from '../../state/commands'
import { isModifierKey, keySignature } from '../../state/commands'
import type { KeymapPreset, Scope } from '../../state/types'

/**
 * The KeySpec for a key event, following the §20.0 matching rules:
 * letters by `key` (lower-case; Shift stated explicitly), digits and numpad
 * by `code`, Alt chords on printable keys by `code`, other symbols by `key`
 * (their Shift is implied by the character), named keys by `key`.
 * Returns null for lone modifiers and IME composition.
 */
export function specFromEvent(ev: KeyEventLike): KeySpec | null {
  if (ev.isComposing || isModifierKey(ev)) return null
  const mods: { ctrl?: boolean; alt?: boolean; meta?: boolean } = {}
  if (ev.ctrlKey) mods.ctrl = true
  if (ev.altKey) mods.alt = true
  if (ev.metaKey) mods.meta = true
  const shift = ev.shiftKey ? { shift: true } : {}

  if (/^Numpad/.test(ev.code)) return { code: ev.code, ...mods, ...shift }
  if (/^Digit\d$/.test(ev.code)) return { code: ev.code, ...mods, ...shift }
  if (/^Key[A-Z]$/.test(ev.code) && (ev.altKey || ev.key.length !== 1 || !/^[a-z]$/i.test(ev.key))) {
    // Alt chords (macOS Option changes `key`) and non-Latin layouts: the physical letter.
    return { key: ev.code.slice(3).toLowerCase(), ...mods, ...shift }
  }
  if (ev.key.length === 1 && /^[a-z]$/i.test(ev.key)) return { key: ev.key.toLowerCase(), ...mods, ...shift }
  if (ev.key === ' ') return { key: ' ', ...mods, ...shift }
  if (ev.key.length === 1) {
    // A symbol: its Shift is part of the character ('?' = Shift+/), so it is not stated.
    return { key: ev.key, ...mods }
  }
  return { key: ev.key, ...mods, ...shift }
}

/** Chords the browser or OS keeps (§20.5); binding them would never work reliably. */
export function reservedReason(spec: KeySpec): string | null {
  const k = (spec.key ?? spec.code ?? '').toLowerCase()
  const ctrl = spec.ctrl === true
  const shift = spec.shift === true
  const alt = spec.alt === true
  if (ctrl && !alt && !shift && ['n', 't', 'w', 'l', 'tab'].includes(k)) return 'The browser keeps this shortcut.'
  if (ctrl && shift && !alt && ['n', 't', 'w', 'i', 'j', 'c', 'k', 'h', 'b', 'd', 'o'].includes(k)) return 'The browser keeps this shortcut.'
  if (ctrl && !alt && /^digit[1-9]$/.test(k)) return 'The browser uses Ctrl+1…9 to switch tabs.'
  if (alt && !ctrl && ['arrowleft', 'arrowright'].includes(k)) return 'The browser uses Alt+←/→ for back and forward.'
  if (alt && !ctrl && !shift && ['f', 'e', 'v', 's', 'b', 'd', 'h'].includes(k)) return 'Alt+letter opens browser menus.'
  if (alt && k === 'f4') return 'Alt+F4 closes the window.'
  if (!ctrl && !alt && ['f7', 'f11', 'f12'].includes(k)) return 'The browser keeps this key.'
  if (shift && !ctrl && !alt && k === 'escape') return 'The browser keeps this shortcut.'
  if (!ctrl && !alt && !shift && k === 'escape') return 'Esc always cancels and returns to the board.'
  if (k === 'tab' && !ctrl && !alt) return 'Tab moves focus between controls.'
  return null
}

function scopesOverlap(a: Scope, b: Scope): boolean {
  return a === b || a === 'global' || b === 'global'
}

/** Commands (other than `id`) that already use `spec` in an overlapping scope for `preset`. */
export function bindingConflicts(registry: CommandRegistry, id: string, spec: KeySpec, preset: KeymapPreset): string[] {
  const cmd = registry.get(id)
  if (!cmd) return []
  const sig = keySignature(spec)
  const out: string[] = []
  for (const other of registry.all()) {
    if (other.id === id) continue
    if ((other.phase ?? 'capture') !== (cmd.phase ?? 'capture')) continue
    if (!scopesOverlap(other.scope, cmd.scope)) continue
    if (registry.keysFor(other.id, preset).some((s) => keySignature(s) === sig)) out.push(other.id)
  }
  return out
}

/** The preset's own keys of a command (ignoring user overrides). */
export function defaultKeys(registry: CommandRegistry, id: string, preset: KeymapPreset): readonly KeySpec[] {
  const cmd = registry.get(id)
  if (!cmd) return []
  return cmd.keys[preset] ?? (preset === 'modern' ? [] : (cmd.keys.modern ?? []))
}

export function sameKeys(a: readonly KeySpec[], b: readonly KeySpec[]): boolean {
  if (a.length !== b.length) return false
  return a.every((s, i) => keySignature(s) === keySignature(b[i]))
}
