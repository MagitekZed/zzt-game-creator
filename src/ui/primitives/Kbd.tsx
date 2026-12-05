import type { HTMLAttributes, ReactNode } from 'react'
import { cx } from './internal/cx'
import styles from './Kbd.module.css'

const KEY_LABELS: Readonly<Record<string, string>> = {
  ' ': 'Space',
  Spacebar: 'Space',
  Control: 'Ctrl',
  Escape: 'Esc',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  Delete: 'Del',
  Insert: 'Ins',
}

/** Display text for one key name ('ArrowUp' → '↑', 'Control' → 'Ctrl', ' ' → 'Space'). Case is kept: KevEdit keys are case-sensitive. */
export function formatKeyLabel(key: string): string {
  return KEY_LABELS[key] ?? key
}

/**
 * Splits a chord such as 'Ctrl+Shift+K' into keys. A '+' key is written as
 * the last part: 'Ctrl++' → ['Ctrl', '+'], '+' → ['+'].
 */
export function splitCombo(combo: string): string[] {
  const keys: string[] = []
  let cur = ''
  for (const ch of combo) {
    if (ch === '+' && cur !== '') {
      keys.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  if (cur !== '') keys.push(cur)
  return keys.map((k) => (k === ' ' ? k : k.trim())).filter((k) => k !== '')
}

const ARIA_KEY_NAMES: Readonly<Record<string, string>> = {
  ctrl: 'Control',
  control: 'Control',
  cmd: 'Meta',
  meta: 'Meta',
  win: 'Meta',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
  esc: 'Escape',
  del: 'Delete',
  ins: 'Insert',
  pgup: 'PageUp',
  pgdn: 'PageDown',
  space: 'Space',
  ' ': 'Space',
  '+': 'Plus',
  '↑': 'ArrowUp',
  '↓': 'ArrowDown',
  '←': 'ArrowLeft',
  '→': 'ArrowRight',
}

/**
 * aria-keyshortcuts value for a chord ('Ctrl+Shift+K' or ['Ctrl', 'K'] →
 * 'Control+Shift+K'; 'Esc' → 'Escape'). An array is the keys of ONE
 * chord, as for <Kbd keys>. Returns undefined for nothing.
 */
export function toAriaKeyShortcuts(shortcut: string | readonly string[] | undefined): string | undefined {
  if (shortcut === undefined) return undefined
  const keys = typeof shortcut === 'string' ? splitCombo(shortcut) : shortcut
  if (keys.length === 0) return undefined
  return keys.map((k) => ARIA_KEY_NAMES[k.toLowerCase()] ?? k).join('+')
}

export interface KbdProps extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  /** Keys of one chord, each drawn as a keycap (e.g. ['Ctrl', 'K']). */
  keys?: readonly string[]
  /** A chord as text, split on '+' (e.g. 'Ctrl+Shift+K'). */
  combo?: string
  /** A single keycap's content (used when neither keys nor combo is given). */
  children?: ReactNode
  /** Dimmer text (menus, tooltips). */
  quiet?: boolean
}

/**
 * Keycap(s): JetBrains Mono 11, h18, radius 4, 2 px bottom border (UI-SPEC §3.7).
 * Renders nested <kbd> elements for chords, as HTML recommends.
 */
export function Kbd({ keys, combo, children, quiet, className, ...rest }: KbdProps) {
  const list = keys ?? (combo !== undefined ? splitCombo(combo) : undefined)
  if (list === undefined) {
    return (
      <kbd className={cx(styles.key, quiet && styles.quiet, className)} {...rest}>
        {typeof children === 'string' ? formatKeyLabel(children) : children}
      </kbd>
    )
  }
  return (
    <kbd className={cx(styles.combo, className)} {...rest}>
      {list.map((k, i) => (
        <kbd key={`${k}-${i}`} className={cx(styles.key, quiet && styles.quiet)}>
          {formatKeyLabel(k)}
        </kbd>
      ))}
    </kbd>
  )
}
