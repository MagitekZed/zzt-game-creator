/**
 * CP437Picker (UI-SPEC §24.3 WP4, §10.2 CharPicker): the shared character
 * picker used by the brush (text character, Object character), the
 * Inspector (WP5) and the code editor's Insert character (WP6).
 *
 * A 16×16 grid of 20×28 cells (glyph at 2× in $0F by default), a header
 * with the active glyph at 4× and its code in decimal/hex, and a row of the
 * 16 most recently picked characters. Keys: arrows (↑/↓ = ±16), Home/End
 * (row start/end), Ctrl+Home/End (0/255), typing a character jumps to it,
 * typing 3 digits within 800 ms jumps by code, Enter picks, Esc cancels.
 * `disabled` codes (e.g. 0, 10, 13 in code) are dimmed and cannot be picked.
 *
 * `CP437PickerPopover` wraps it in a 376 px Popover.
 */

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { CP437_TO_UNICODE, unicodeCharToCp437 } from '../../core/cp437'
import { Glyph, Popover, cx } from '../primitives'
import type { AnchorProp, Placement } from '../primitives'
import { hexByte } from './colour'
import styles from './CP437Picker.module.css'

export interface CP437PickerProps {
  /** Current character (highlighted, and the initial active cell); null = none. */
  value: number | null
  onPick: (code: number) => void
  /** Esc. */
  onCancel?: () => void
  /** Codes that cannot be picked here. */
  disabled?: readonly number[]
  /** Tooltip for disabled codes. Default "Not allowed here". */
  disabledReason?: string
  /** Attribute the glyphs are drawn in. Default $0F. */
  attr?: number
  /** Focus the grid on mount. */
  autoFocus?: boolean
  /** Accessible name of the grid. */
  label?: string
  className?: string
}

const RECENT_MAX = 16
let recentChars: number[] = []
const recentListeners = new Set<() => void>()

/** Recently picked characters (shared by every picker in the session). */
export function recentCharacters(): readonly number[] {
  return recentChars
}

export function pushRecentCharacter(code: number): void {
  recentChars = [code & 0xff, ...recentChars.filter((c) => c !== (code & 0xff))].slice(0, RECENT_MAX)
  for (const l of recentListeners) l()
}

/** "Char 65 · 'A' · $41" */
export function describeChar(code: number): string {
  const ch = CP437_TO_UNICODE[code] ?? '?'
  const shown = code === 0 || code === 32 || code === 255 ? '' : ` · ${ch}`
  return `Char ${code}${shown} · ${hexByte(code)}`
}

/** Next active code for a navigation key, or null (pure; exported for tests). */
export function navigateChar(code: number, key: string, ctrl = false): number | null {
  switch (key) {
    case 'ArrowLeft':
      return Math.max(0, code - 1)
    case 'ArrowRight':
      return Math.min(255, code + 1)
    case 'ArrowUp':
      return code >= 16 ? code - 16 : code
    case 'ArrowDown':
      return code <= 239 ? code + 16 : code
    case 'Home':
      return ctrl ? 0 : code - (code % 16)
    case 'End':
      return ctrl ? 255 : code - (code % 16) + 15
    case 'PageUp':
      return code % 16
    case 'PageDown':
      return 240 + (code % 16)
    default:
      return null
  }
}

const CODES = Array.from({ length: 256 }, (_, i) => i)
const ROWS = Array.from({ length: 16 }, (_, r) => r)

interface CellProps {
  code: number
  id: string
  attr: number
  active: boolean
  selected: boolean
  disabled: boolean
  disabledReason: string
  onPick: (code: number) => void
  onHover: (code: number) => void
}

const Cell = memo(function Cell({ code, id, attr, active, selected, disabled, disabledReason, onPick, onHover }: CellProps) {
  return (
    <div
      id={id}
      role="gridcell"
      aria-selected={selected}
      aria-disabled={disabled || undefined}
      aria-label={describeChar(code)}
      title={disabled ? disabledReason : undefined}
      data-code={code}
      className={cx(styles.cell, active && styles.active, selected && styles.selected, disabled && styles.disabled)}
      onPointerEnter={() => onHover(code)}
      onClick={() => {
        if (!disabled) onPick(code)
      }}
    >
      <Glyph char={code} attr={attr} scale={2} />
    </div>
  )
})

export function CP437Picker({
  value,
  onPick,
  onCancel,
  disabled,
  disabledReason = 'Not allowed here',
  attr = 0x0f,
  autoFocus,
  label = 'Characters',
  className,
}: CP437PickerProps) {
  const base = useId().replace(/:/g, '')
  const gridRef = useRef<HTMLDivElement | null>(null)
  const [active, setActive] = useState<number>(value ?? 65)
  const [hover, setHover] = useState<number | null>(null)
  const [recent, setRecent] = useState<readonly number[]>(recentChars)
  const digits = useRef<{ text: string; at: number }>({ text: '', at: 0 })
  const disabledSet = useMemo(() => new Set(disabled ?? []), [disabled])

  useEffect(() => {
    const l = (): void => setRecent(recentChars)
    recentListeners.add(l)
    return () => {
      recentListeners.delete(l)
    }
  }, [])

  useEffect(() => {
    if (autoFocus) gridRef.current?.focus({ preventScroll: true })
  }, [autoFocus])

  const cellId = useCallback((code: number) => `${base}-c${code}`, [base])

  useEffect(() => {
    const el = typeof document !== 'undefined' ? document.getElementById(cellId(active)) : null
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [active, cellId])

  const pick = useCallback(
    (code: number) => {
      if (disabledSet.has(code)) return
      pushRecentCharacter(code)
      onPick(code)
    },
    [disabledSet, onPick],
  )

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.metaKey) return
    const nav = navigateChar(active, e.key, e.ctrlKey)
    if (nav !== null) {
      e.preventDefault()
      setActive(nav)
      return
    }
    if (e.ctrlKey) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      pick(active)
      return
    }
    if (e.key === 'Escape') {
      if (onCancel) {
        e.preventDefault()
        onCancel()
      }
      return
    }
    if (e.key.length === 1) {
      e.preventDefault()
      const now = Date.now()
      if (/^[0-9]$/.test(e.key)) {
        const d = digits.current
        const text = now - d.at <= 800 ? d.text + e.key : e.key
        digits.current = { text: text.length >= 3 ? '' : text, at: now }
        if (text.length >= 3) {
          const n = Number.parseInt(text, 10)
          if (n <= 255) setActive(n)
          return
        }
        if (text.length === 1) setActive(e.key.charCodeAt(0))
        return
      }
      digits.current = { text: '', at: 0 }
      const code = unicodeCharToCp437(e.key)
      if (code !== undefined) setActive(code)
    }
  }

  const shown = hover ?? active
  return (
    <div className={cx(styles.picker, className)}>
      <div className={styles.header} aria-live="polite">
        <span className={styles.big}>
          <Glyph char={shown} attr={attr} scale={4} />
        </span>
        <span className={styles.info}>
          <span className={styles.code}>{describeChar(shown)}</span>
          {disabledSet.has(shown) && <span className={styles.note}>{disabledReason}</span>}
        </span>
      </div>
      {recent.length > 0 && (
        <div className={styles.recent} role="group" aria-label="Recently used characters">
          {recent.map((code) => (
            <button
              key={code}
              type="button"
              className={styles.recentCell}
              aria-label={describeChar(code)}
              title={describeChar(code)}
              disabled={disabledSet.has(code)}
              tabIndex={-1}
              onPointerEnter={() => setHover(code)}
              onPointerLeave={() => setHover(null)}
              onClick={() => pick(code)}
            >
              <Glyph char={code} attr={attr} scale={1} />
            </button>
          ))}
        </div>
      )}
      <div
        ref={gridRef}
        role="grid"
        aria-label={label}
        aria-activedescendant={cellId(active)}
        tabIndex={0}
        className={styles.grid}
        onKeyDown={onKeyDown}
        onPointerLeave={() => setHover(null)}
      >
        {ROWS.map((r) => (
          <div role="row" key={r} className={styles.row}>
            {CODES.slice(r * 16, r * 16 + 16).map((code) => (
              <Cell
                key={code}
                code={code}
                id={cellId(code)}
                attr={attr}
                active={code === active}
                selected={code === value}
                disabled={disabledSet.has(code)}
                disabledReason={disabledReason}
                onPick={pick}
                onHover={setHover}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

export interface CP437PickerPopoverProps extends Omit<CP437PickerProps, 'onCancel' | 'autoFocus'> {
  open: boolean
  anchor: AnchorProp
  onClose: () => void
  title?: string
  placement?: Placement
}

/** The picker in a 376 px popover (closes after a pick; Esc cancels). */
export function CP437PickerPopover({ open, anchor, onClose, title = 'Choose a character', placement = 'bottom-start', onPick, ...rest }: CP437PickerPopoverProps) {
  return (
    <Popover open={open} anchor={anchor} onClose={onClose} title={title} width={376} placement={placement}>
      {open && (
        <CP437Picker
          {...rest}
          autoFocus
          onCancel={onClose}
          onPick={(c) => {
            onPick(c)
            onClose()
          }}
        />
      )}
    </Popover>
  )
}
