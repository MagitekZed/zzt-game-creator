/**
 * CommandRegistry (C3, UI-SPEC §24.1, §20.0). Every user-visible action is a
 * Command: menus, the command palette, keyboard shortcuts, tooltips, the
 * shortcut sheet and Settings › Keyboard all read this registry.
 *
 * Keys per preset: `keys.modern` is the default; `keys.zzt` / `keys.kevedit`
 * fall back to `keys.modern` when undefined. An explicit empty array means
 * "unbound in this preset". User rebindings (prefs.keyOverrides) win.
 *
 * Matching rules (§20.0, §25.10), implemented by `keySpecMatches`:
 * - Letters match `event.key` case-insensitively (follow the layout); Shift
 *   must be stated explicitly (`{ key: 'c', shift: true }` = Shift+C). The
 *   letter's case never implies Shift: `{ key: 'C' }` and `keys('C')` are the
 *   plain C key (UI-SPEC tables write plain keys in capitals). KevEdit's
 *   upper-case bindings ("C", "X", "F") must be written 'Shift+C' etc.
 * - Digits (and Shift+digits) match `event.code` (`Digit1`); a spec may give
 *   `key: '1'` or `code: 'Digit1'`.
 * - Other single characters ('?', '/', '`', '=') match `event.key`; Shift is
 *   ignored unless the spec states it.
 * - Alt chords on printable keys match `event.code` (macOS Option changes
 *   `key`). Ctrl/Cmd chords on non-Latin layouts fall back to `event.code`.
 * - Named keys (ArrowUp, Enter, F5, Escape, Delete…) match `event.key`; Space
 *   is `' '` or `'Space'`. Numpad keys use `code` (`Numpad8`).
 * - Ctrl/Alt/Meta must match exactly. On macOS, `ctrl: true` means Cmd for
 *   the Cmd-native chords (Z Y S O C X V A K P F G E D , = − 0 Enter).
 * - Nothing matches while `isComposing`.
 * - A leader spec (`leader: 'O'`) matches only the key after the leader.
 *
 * Scope rules (§4.1): a command fires when its scope equals the active scope;
 * 'global' commands fire in every scope except 'dialog' and 'playtest'. In an
 * editable target (inputs, code) global commands skip text-editing chords,
 * and outside Board scope they never take plain printable keys (lists use
 * letters for type-ahead). Board/global commands never take the keys a
 * focused control handles natively: Enter/Space/Tab on a button-like control
 * (`MatchOptions.control`), and additionally arrows/Home/End/PgUp/PgDn inside
 * an arrow-key widget such as tabs, radio groups, toolbars or menus
 * (`MatchOptions.composite`).
 */

import { createContext, useContext } from 'react'
import { appStore } from './store'
import type { RootState } from './store'
import type { KeymapPreset, Scope, Screen } from './types'

// ---------------------------------------------------------------------------
// Types (C3)
// ---------------------------------------------------------------------------

export interface KeySpec {
  readonly key?: string
  readonly code?: string
  readonly ctrl?: boolean
  readonly shift?: boolean
  readonly alt?: boolean
  readonly meta?: boolean
  readonly leader?: 'O'
}

export interface CommandKeys {
  readonly modern?: readonly KeySpec[]
  readonly zzt?: readonly KeySpec[]
  readonly kevedit?: readonly KeySpec[]
}

/** The fields of KeyboardEvent the matcher reads (real events satisfy it). */
export interface KeyEventLike {
  readonly key: string
  readonly code: string
  readonly ctrlKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
  readonly metaKey: boolean
  readonly repeat?: boolean
  readonly isComposing?: boolean
  readonly keyCode?: number
}

export type CommandSource = 'key' | 'menu' | 'palette' | 'button' | 'toast' | 'api'

export interface CommandContext {
  /** Live state getter (state may change while a command runs). */
  readonly get: () => RootState
  readonly source: CommandSource
  /** Active focus scope when invoked by a key; 'global' otherwise. */
  readonly scope: Scope
  readonly preset: KeymapPreset
  readonly event?: KeyEventLike
  /** Command-specific argument (e.g. edit.historyJump's index). */
  readonly args?: unknown
}

/** `false` = not handled (the key event is not consumed). Promises are fire-and-forget (errors are logged). */
export type CommandResult = void | boolean | Promise<unknown>

export interface Command {
  /** Namespaced ID: 'file.save', 'edit.undo', 'tool.pencil', 'board.next', 'view.zoomIn', … */
  readonly id: string
  readonly title: string
  /** Menu / palette group: 'File', 'Edit', 'View', 'Board', 'World', 'Help', 'Tools', 'Brush', 'Cursor', … */
  readonly category: string
  readonly scope: Scope
  run(ctx: CommandContext): CommandResult
  enabled?(ctx: CommandContext): boolean
  checked?(ctx: CommandContext): boolean
  readonly keys: CommandKeys
  /** Listed in the command palette (default true). */
  readonly palette?: boolean
  // --- WP0a extensions (optional) ---
  /** Fire on auto-repeat (movement, nudge, undo). Default false: repeats are swallowed. */
  readonly repeat?: boolean
  /**
   * 'capture' (default): matched in the window capture phase, before
   * components. 'bubble': matched after components had their chance and only
   * if they did not preventDefault (used by the Esc cascade).
   */
  readonly phase?: 'capture' | 'bubble'
  readonly description?: string
  /** Extra palette search words. */
  readonly keywords?: readonly string[]
}

/** Rebindings per preset: command id → keys. */
export type KeyOverrides = Partial<Record<KeymapPreset, Readonly<Record<string, readonly KeySpec[]>>>>

export type Platform = 'mac' | 'other'

export interface MatchOptions {
  /** Armed leader key; only leader specs match while armed. */
  readonly leader?: 'O' | null
  /** The focus target is editable (input, textarea, contenteditable, select). */
  readonly editable?: boolean
  /** The focus target is a button-like control (Enter/Space activate it natively; Tab moves focus). */
  readonly control?: boolean
  /** The focus target is inside an ARIA widget that handles arrows/Home/End/PgUp/PgDn itself. */
  readonly composite?: boolean
  readonly phase?: 'capture' | 'bubble'
  readonly platform?: Platform
}

export interface ContextInit {
  readonly source?: CommandSource
  readonly scope?: Scope
  readonly preset?: KeymapPreset
  readonly event?: KeyEventLike
  readonly args?: unknown
}

// ---------------------------------------------------------------------------
// Key matching (pure)
// ---------------------------------------------------------------------------

export function detectPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'other'
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
  const p = nav.userAgentData?.platform ?? nav.platform ?? ''
  return /mac|iphone|ipad|ipod/i.test(p) ? 'mac' : 'other'
}

const NAMED_ALIASES: Readonly<Record<string, string>> = {
  ' ': 'space',
  spacebar: 'space',
  esc: 'escape',
  del: 'delete',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
  pgup: 'pageup',
  pgdn: 'pagedown',
  ins: 'insert',
  return: 'enter',
}

/** Lower-cased canonical name of a named key ('space', 'escape', 'arrowup', 'f5', …). */
export function normalizeKeyName(k: string): string {
  const l = k.toLowerCase()
  return NAMED_ALIASES[l] ?? NAMED_ALIASES[k] ?? l
}

const SYMBOL_CODES: Readonly<Record<string, string>> = {
  '/': 'Slash',
  '\\': 'Backslash',
  '.': 'Period',
  ',': 'Comma',
  ';': 'Semicolon',
  "'": 'Quote',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '-': 'Minus',
  '=': 'Equal',
  '`': 'Backquote',
}

/** The physical code of a printable character on a US layout ('a' → 'KeyA', '1' → 'Digit1', '/' → 'Slash'). */
export function charToCode(ch: string): string | undefined {
  if (/^[a-z]$/i.test(ch)) return `Key${ch.toUpperCase()}`
  if (/^[0-9]$/.test(ch)) return `Digit${ch}`
  return SYMBOL_CODES[ch]
}

const CMD_NATIVE = new Set(['z', 'y', 's', 'o', 'c', 'x', 'v', 'a', 'k', 'p', 'f', 'g', 'e', 'd', ',', '=', '-', '0', 'enter'])

function specBaseKey(spec: KeySpec): string {
  if (spec.code !== undefined) {
    const m = /^(?:Key|Digit)(.)$/.exec(spec.code)
    return m ? m[1].toLowerCase() : spec.code.toLowerCase()
  }
  return spec.key !== undefined ? normalizeKeyName(spec.key) : ''
}

/** True for chords that use Cmd instead of Ctrl on macOS (§20.0). */
export function isCmdNativeSpec(spec: KeySpec): boolean {
  return CMD_NATIVE.has(specBaseKey(spec))
}

function isAsciiPrintable(k: string): boolean {
  return k.length === 1 && k.charCodeAt(0) >= 0x20 && k.charCodeAt(0) < 0x7f
}

/** Does `spec` match the key event? (§20.0; see module comment.) */
export function keySpecMatches(spec: KeySpec, ev: KeyEventLike, platform: Platform = 'other'): boolean {
  if (platform === 'mac' && spec.ctrl && !spec.meta && isCmdNativeSpec(spec)) {
    if (!ev.metaKey || ev.ctrlKey) return false
  } else {
    if (ev.ctrlKey !== (spec.ctrl === true)) return false
    if (ev.metaKey !== (spec.meta === true)) return false
  }
  if (ev.altKey !== (spec.alt === true)) return false
  const ignoreShift = spec.leader !== undefined && spec.shift === undefined
  const shiftOk = ignoreShift || ev.shiftKey === (spec.shift === true)

  if (spec.code !== undefined) return shiftOk && ev.code === spec.code
  const key = spec.key
  if (key === undefined || key === '') return false

  if (key === ' ' || normalizeKeyName(key) === 'space') return shiftOk && normalizeKeyName(ev.key) === 'space'
  if (/^[0-9]$/.test(key)) return shiftOk && ev.code === `Digit${key}`
  if (key.length === 1) {
    const letter = /^[a-z]$/i.test(key)
    if (letter || spec.shift !== undefined) {
      if (!shiftOk) return false
    }
    if (ev.altKey || ((ev.ctrlKey || ev.metaKey) && !isAsciiPrintable(ev.key))) {
      const code = charToCode(key)
      if (code !== undefined) return ev.code === code
    }
    return letter ? ev.key.toLowerCase() === key.toLowerCase() : ev.key === key
  }
  return shiftOk && normalizeKeyName(ev.key) === normalizeKeyName(key)
}

const EDITING_NAMED = new Set(['backspace', 'delete', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'home', 'end', 'pageup', 'pagedown', 'enter', 'tab'])
const EDITING_MOD_NAMED = new Set(['backspace', 'delete', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'home', 'end'])
const EDITING_MOD_LETTERS = new Set(['a', 'c', 'v', 'x', 'z', 'y'])

/**
 * Keys an editable control handles itself (§4.1 "inside Text input and Code
 * only chords that are not text-editing chords fire"): typing, caret
 * movement/selection, Enter/Tab, deletion, and Ctrl/Cmd + A C V X Z Y.
 */
export function isTextEditingChord(ev: KeyEventLike): boolean {
  const mod = ev.ctrlKey || ev.metaKey
  const name = normalizeKeyName(ev.key)
  if (!mod && !ev.altKey) return ev.key.length === 1 || EDITING_NAMED.has(name)
  if (mod && !ev.altKey) {
    if (EDITING_MOD_NAMED.has(name)) return true
    if (ev.key.length === 1) {
      const code = /^Key([A-Z])$/.exec(ev.code)
      const letter = isAsciiPrintable(ev.key) ? ev.key.toLowerCase() : code ? code[1].toLowerCase() : ''
      return EDITING_MOD_LETTERS.has(letter)
    }
  }
  return false
}

/** A printable key with no Ctrl/Alt/Meta (Shift allowed): letters, digits, symbols, Space. */
export function isPlainPrintable(ev: KeyEventLike): boolean {
  return !ev.ctrlKey && !ev.altKey && !ev.metaKey && ev.key.length === 1
}

/** Modifier keys alone never trigger or cancel anything. */
export function isModifierKey(ev: KeyEventLike): boolean {
  return ev.key === 'Shift' || ev.key === 'Control' || ev.key === 'Alt' || ev.key === 'Meta' || ev.key === 'AltGraph' || ev.key === 'CapsLock' || ev.key === 'OS'
}

/** Keys a focused button-like control handles itself (activation, focus traversal). */
const CONTROL_KEYS: ReadonlySet<string> = new Set(['Enter', ' ', 'Tab'])
/** Keys an ARIA arrow-key widget (tabs, radios, toolbar, menu, slider) handles itself. */
const NAVIGATION_KEYS: ReadonlySet<string> = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'])

function eligible(cmd: Command, scope: Scope): boolean {
  return cmd.scope === scope || (cmd.scope === 'global' && scope !== 'dialog' && scope !== 'playtest')
}

/** Canonical string of a key spec (conflict detection, de-duplication). */
export function keySignature(spec: KeySpec): string {
  const code = spec.code ?? (spec.key !== undefined && /^[0-9]$/.test(spec.key) ? `Digit${spec.key}` : undefined)
  const base = code ?? (spec.key !== undefined ? (spec.key.length === 1 ? (/^[a-z]$/i.test(spec.key) ? spec.key.toLowerCase() : spec.key) : normalizeKeyName(spec.key)) : '')
  return [spec.leader ?? '', spec.ctrl ? 'C' : '', spec.alt ? 'A' : '', spec.shift === undefined ? '' : spec.shift ? 'S' : 's', spec.meta ? 'M' : '', base === ' ' ? 'space' : base].join('|')
}

// ---------------------------------------------------------------------------
// Screens (UI-SPEC §15.1, xp-4)
// ---------------------------------------------------------------------------

/** Commands that apply off the editor screen (Home). */
const OFF_EDITOR_COMMANDS: ReadonlySet<string> = new Set([
  'file.new',
  'file.open',
  'file.openRecent',
  'app.settings',
  'app.escape',
  'view.commandPalette',
  'view.shortcutSheet',
  'view.cycleRegion',
  'view.cycleRegionBack',
])
/** Command namespaces that never touch the world: Help and Settings (preferences). */
const OFF_EDITOR_PREFIXES: readonly string[] = ['help.', 'settings.']

/**
 * Whether a command applies on a screen. Home has no world open (§15.1): the
 * world kept in memory is hidden and detached from storage, so only File ›
 * New / Open / Open recent, Help, Settings, the command palette and the focus
 * keys apply there. Every other command is disabled off the editor screen,
 * however it is invoked (keys, menus, the command palette, buttons, the API).
 */
export function commandAppliesOnScreen(screen: Screen, id: string): boolean {
  if (screen === 'editor') return true
  return OFF_EDITOR_COMMANDS.has(id) || OFF_EDITOR_PREFIXES.some((p) => id.startsWith(p))
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export interface RegistryOptions {
  readonly getState: () => RootState
  readonly platform?: Platform
}

export interface KeyConflict {
  readonly signature: string
  readonly ids: readonly string[]
}

export class CommandRegistry {
  private readonly commands = new Map<string, Command>()
  private overrides: KeyOverrides = {}
  private readonly listeners = new Set<() => void>()
  private versionNo = 0
  private readonly getState: () => RootState
  readonly platform: Platform

  constructor(opts: RegistryOptions) {
    this.getState = opts.getState
    this.platform = opts.platform ?? detectPlatform()
  }

  /** Register a command; a later registration with the same id replaces it (with a warning). Returns an unregister function. */
  register(cmd: Command): () => void {
    if (this.commands.has(cmd.id)) console.warn(`CommandRegistry: command '${cmd.id}' registered twice; the later one wins`)
    this.commands.set(cmd.id, cmd)
    this.changed()
    return () => {
      if (this.commands.get(cmd.id) === cmd) {
        this.commands.delete(cmd.id)
        this.changed()
      }
    }
  }

  registerAll(cmds: readonly Command[]): () => void {
    const offs = cmds.map((c) => this.register(c))
    return () => offs.forEach((off) => off())
  }

  get(id: string): Command | undefined {
    return this.commands.get(id)
  }

  has(id: string): boolean {
    return this.commands.has(id)
  }

  /** All commands in registration order. */
  all(): Command[] {
    return [...this.commands.values()]
  }

  /** Build a context for running/querying commands outside a key event. */
  context(init: ContextInit = {}): CommandContext {
    const get = this.getState
    return {
      get,
      source: init.source ?? 'api',
      scope: init.scope ?? 'global',
      preset: init.preset ?? get().prefs.keymap,
      ...(init.event ? { event: init.event } : {}),
      ...(init.args !== undefined ? { args: init.args } : {}),
    }
  }

  isEnabled(id: string, init?: ContextInit): boolean {
    const cmd = this.commands.get(id)
    if (!cmd || !this.onScreen(id)) return false
    return cmd.enabled ? cmd.enabled(this.context(init)) : true
  }

  /** Whether the command applies on the current screen (editor commands are off on Home, xp-4). */
  private onScreen(id: string): boolean {
    const screen = this.getState().view?.screen
    return screen === undefined || commandAppliesOnScreen(screen, id)
  }

  isChecked(id: string, init?: ContextInit): boolean {
    const cmd = this.commands.get(id)
    return cmd?.checked ? cmd.checked(this.context(init)) : false
  }

  /**
   * Run a command. Returns true when it ran and handled the request (run did
   * not return false); false when unknown, disabled or not handled.
   */
  run(id: string, init?: ContextInit): boolean {
    const cmd = this.commands.get(id)
    if (!cmd) {
      console.warn(`CommandRegistry: unknown command '${id}'`)
      return false
    }
    if (!this.onScreen(id)) return false
    const ctx = this.context(init)
    if (cmd.enabled && !cmd.enabled(ctx)) return false
    try {
      const r = cmd.run(ctx)
      if (r instanceof Promise) {
        r.catch((err: unknown) => console.error(`Command '${id}' failed`, err))
        return true
      }
      return r !== false
    } catch (err) {
      console.error(`Command '${id}' failed`, err)
      return true
    }
  }

  /** Effective keys of a command for a preset (overrides → preset keys → modern keys). */
  keysFor(id: string, preset: KeymapPreset): readonly KeySpec[] {
    const override = this.overrides[preset]?.[id]
    if (override) return override
    const cmd = this.commands.get(id)
    if (!cmd) return []
    return cmd.keys[preset] ?? (preset === 'modern' ? [] : (cmd.keys.modern ?? []))
  }

  setOverrides(o: KeyOverrides): void {
    if (o === this.overrides) return
    this.overrides = o
    this.changed()
  }

  /**
   * The command a key event triggers in `scope` for `preset`, or undefined.
   * Commands of the active scope win over global ones.
   */
  match(ev: KeyEventLike, scope: Scope, preset: KeymapPreset, opts: MatchOptions = {}): Command | undefined {
    if (ev.isComposing || ev.keyCode === 229) return undefined
    if (isModifierKey(ev)) return undefined
    const leader = opts.leader ?? null
    const phase = opts.phase ?? 'capture'
    const platform = opts.platform ?? this.platform
    // A focused control keeps its native keys (board/global commands only; scoped lists still get Enter).
    if ((scope === 'board' || scope === 'global') && !ev.ctrlKey && !ev.altKey && !ev.metaKey && leader === null) {
      if ((opts.control || opts.composite) && CONTROL_KEYS.has(ev.key)) return undefined
      if (opts.composite && NAVIGATION_KEYS.has(ev.key)) return undefined
    }
    const specific: Command[] = []
    const global: Command[] = []
    for (const cmd of this.commands.values()) {
      if ((cmd.phase ?? 'capture') !== phase || !eligible(cmd, scope)) continue
      if (cmd.scope === 'global' && scope !== 'global') global.push(cmd)
      else specific.push(cmd)
    }
    for (const cmd of [...specific, ...global]) {
      if (cmd.scope === 'global' && leader === null) {
        if (opts.editable && isTextEditingChord(ev)) continue
        if (scope !== 'board' && isPlainPrintable(ev)) continue
      }
      for (const spec of this.keysFor(cmd.id, preset)) {
        if ((spec.leader ?? null) !== leader) continue
        if (keySpecMatches(spec, ev, platform)) return cmd
      }
    }
    return undefined
  }

  /** Commands sharing a key in overlapping scopes for a preset (Settings › Keyboard conflict highlight). */
  conflicts(preset: KeymapPreset): KeyConflict[] {
    const bySig = new Map<string, Command[]>()
    for (const cmd of this.commands.values()) {
      for (const spec of this.keysFor(cmd.id, preset)) {
        const sig = keySignature(spec)
        const list = bySig.get(sig) ?? []
        if (!list.includes(cmd)) list.push(cmd)
        bySig.set(sig, list)
      }
    }
    const out: KeyConflict[] = []
    for (const [signature, cmds] of bySig) {
      const clashing = cmds.filter((a) => cmds.some((b) => a !== b && (a.phase ?? 'capture') === (b.phase ?? 'capture') && (a.scope === b.scope || a.scope === 'global' || b.scope === 'global')))
      if (clashing.length > 1) out.push({ signature, ids: clashing.map((c) => c.id) })
    }
    return out
  }

  /** Listen for registrations and override changes (menus, palette, shortcut sheet). */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Increments on every registration/override change (useSyncExternalStore snapshot). */
  version(): number {
    return this.versionNo
  }

  private changed(): void {
    this.versionNo++
    for (const l of this.listeners) l()
  }
}

/** The application's registry (bound to the app store). */
export const commandRegistry = new CommandRegistry({ getState: () => appStore.getState() })

/** React access to the registry (tests may provide another one). */
export const CommandRegistryContext = createContext<CommandRegistry>(commandRegistry)

export function useCommandRegistry(): CommandRegistry {
  return useContext(CommandRegistryContext)
}

/** Each WP folder's commands.ts exports a function of this type named `registerCommands`. */
export type RegisterCommands = (registry: CommandRegistry) => void
