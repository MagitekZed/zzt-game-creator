/**
 * Focus scopes (UI-SPEC §4.1). Pure rules + DOM reading helpers.
 *
 * Components declare scopes and regions with data attributes:
 *   <div {...scopeProps('list')} {...regionProps('leftDock')}>
 * The dispatcher walks from the focused element up through its ancestors,
 * collects every `data-scope`, adds 'text' for editable targets, 'dialog' when
 * a modal dialog is open, 'playtest' while playtesting, plus the scopes of
 * pushed key layers, and picks the highest priority:
 *   dialog → playtest → popover → code → text → list → atlas → board.
 * With no scope at all (focus on <body> or a plain button), the scope is
 * 'board' so board keys keep working after clicking chrome; a region marked
 * `data-scope="global"` opts out (only global chords fire there).
 *
 * ARIA composite widgets imply a scope without any data attribute: focus
 * inside role=menu/menubar is 'popover', inside role=listbox/tree/grid/treegrid
 * is 'list' (letters are type-ahead there, never board keys). Focus on an
 * activation control (button, link, checkbox…) keeps Enter/Space/Tab, and
 * focus inside an arrow-key widget (tablist, radiogroup, toolbar, slider,
 * spinbutton, menu items, options) also keeps arrows/Home/End/PgUp/PgDn
 * (`TargetInfo.composite`; see CommandRegistry.match).
 */

import type { KeyEventLike } from '../../state/commands'
import type { FocusScope, Scope } from '../../state/types'

export const SCOPE_PRIORITY: readonly FocusScope[] = Object.freeze(['dialog', 'playtest', 'popover', 'code', 'text', 'list', 'atlas', 'board'])

const SCOPES: ReadonlySet<string> = new Set<string>([...SCOPE_PRIORITY, 'global'])

export function isScope(s: string): s is Scope {
  return SCOPES.has(s)
}

export interface ScopeInput {
  readonly modalOpen: boolean
  readonly playtestActive: boolean
  /** data-scope values from the focus target outwards. */
  readonly domScopes: readonly string[]
  /** The focus target is editable. */
  readonly editable: boolean
  /** Scopes of pushed key layers (popovers that keep focus on the board). */
  readonly layerScopes?: readonly Scope[]
  /**
   * No board is on screen (Home): board keys never fire, whatever has focus
   * (after leaving the editor focus is on <body>, which would mean 'board').
   */
  readonly noBoard?: boolean
}

/** The active scope (§4.1 priority order). */
export function resolveScope(i: ScopeInput): Scope {
  const present = new Set<string>()
  if (i.modalOpen) present.add('dialog')
  if (i.playtestActive) present.add('playtest')
  for (const s of i.layerScopes ?? []) present.add(s)
  for (const s of i.domScopes) if (isScope(s)) present.add(s)
  if (i.editable && !present.has('code')) present.add('text')
  for (const s of SCOPE_PRIORITY) if (s !== 'board' && present.has(s)) return s
  if (present.has('board') && !i.noBoard) return 'board'
  if (present.has('global') || i.noBoard) return 'global'
  return 'board'
}

/** Props that put a subtree in a scope. */
export function scopeProps(scope: Scope): { 'data-scope': Scope } {
  return { 'data-scope': scope }
}

const TEXT_INPUT_TYPES = new Set([
  'text',
  'search',
  'email',
  'url',
  'tel',
  'password',
  'number',
  'date',
  'time',
  'datetime-local',
  'month',
  'week',
  'range',
  '',
])

const CONTROL_INPUT_TYPES = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image'])
const CONTROL_ROLES = new Set(['button', 'link', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'checkbox', 'radio', 'switch', 'option', 'treeitem'])

function hasDom(): boolean {
  return typeof Element !== 'undefined'
}

/** Inputs (text-like, number, range), textareas, selects and contenteditable elements. */
export function isEditableElement(el: Element): boolean {
  const tag = el.tagName
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag === 'INPUT') return TEXT_INPUT_TYPES.has((el.getAttribute('type') ?? '').toLowerCase())
  if ((el as HTMLElement).isContentEditable === true) return true
  const ce = el.closest('[contenteditable]')
  return ce !== null && ce.getAttribute('contenteditable') !== 'false'
}

/** Elements whose native Enter/Space activation must not be stolen. */
export function isActivationControl(el: Element): boolean {
  const tag = el.tagName
  if (tag === 'BUTTON' || tag === 'SUMMARY') return true
  if (tag === 'A' && el.hasAttribute('href')) return true
  if (tag === 'INPUT') return CONTROL_INPUT_TYPES.has((el.getAttribute('type') ?? '').toLowerCase())
  const role = el.getAttribute('role')
  return role !== null && CONTROL_ROLES.has(role)
}

export interface TargetInfo {
  readonly domScopes: readonly string[]
  readonly editable: boolean
  readonly control: boolean
  /** The target is (inside) an ARIA widget that navigates with arrows/Home/End/PgUp/PgDn itself. */
  readonly composite?: boolean
  /** Nearest data-region, or null. */
  readonly region: string | null
}

export const EMPTY_TARGET: TargetInfo = Object.freeze({ domScopes: [], editable: false, control: false, composite: false, region: null })

/** Container roles that imply a focus scope (§4.1): menus are popovers, list-like widgets are lists. */
const IMPLIED_SCOPE_ROLES: Readonly<Record<string, Scope>> = {
  menu: 'popover',
  menubar: 'popover',
  listbox: 'list',
  tree: 'list',
  treegrid: 'list',
  grid: 'list',
}

/** Roles whose element or container handles arrow / Home / End / PgUp / PgDn navigation natively. */
const ARROW_KEY_ROLES: ReadonlySet<string> = new Set([
  'tab',
  'tablist',
  'radio',
  'radiogroup',
  'toolbar',
  'slider',
  'spinbutton',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'treeitem',
  'gridcell',
])

/** Read scopes/region/editability of an event target (falls back to document.activeElement). */
export function describeTarget(target: unknown): TargetInfo {
  if (!hasDom()) return EMPTY_TARGET
  let el: Element | null = target instanceof Element ? target : null
  if (!el && typeof document !== 'undefined') el = document.activeElement
  if (!el || el === document.body || el === document.documentElement) return EMPTY_TARGET
  const domScopes: string[] = []
  let region: string | null = null
  let composite = false
  for (let n: Element | null = el; n; n = n.parentElement) {
    const s = n.getAttribute('data-scope')
    if (s) domScopes.push(s)
    const role = n.getAttribute('role')
    if (role !== null) {
      const implied = IMPLIED_SCOPE_ROLES[role]
      // An explicit data-scope on the same element wins (e.g. a board canvas with role=application/grid).
      if (implied && !s) domScopes.push(implied)
      if (ARROW_KEY_ROLES.has(role)) composite = true
    }
    if (region === null) region = n.getAttribute('data-region')
  }
  return { domScopes, editable: isEditableElement(el), control: isActivationControl(el), composite, region }
}

/**
 * Keys that switch to keyboard modality (§4.2): arrows, numpad 8/4/6/2, Tab,
 * Enter, F1–F4. (Space only keeps keyboard modality, so it never switches.)
 */
export function isModalityKey(ev: KeyEventLike): boolean {
  if (ev.ctrlKey || ev.altKey || ev.metaKey) return false
  switch (ev.key) {
    case 'ArrowUp':
    case 'ArrowDown':
    case 'ArrowLeft':
    case 'ArrowRight':
    case 'Tab':
    case 'Enter':
    case 'F1':
    case 'F2':
    case 'F3':
    case 'F4':
      return true
    default:
      return ev.code === 'Numpad8' || ev.code === 'Numpad4' || ev.code === 'Numpad6' || ev.code === 'Numpad2'
  }
}
