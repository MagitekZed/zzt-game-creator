import { useRef, useState, type KeyboardEvent } from 'react'
import { Glyph, Popover, cx } from '../../primitives'
import { CP437Picker } from '../../palette'
import { unicodeCharToCp437 } from '../../../core/cp437'
import { charText, hex2 } from '../logic/format'
import styles from './widgets.module.css'

export interface CharPickerProps {
  /** CP437 code 0..255. */
  value: number
  onChange: (code: number) => void
  /** Accessible name, e.g. "Character". */
  label?: string
  /** Attribute to draw the glyph in (default $0F). */
  attr?: number
  /** Codes that cannot be picked (code contexts: 0, 10, 13). */
  disabledCodes?: readonly number[]
  disabled?: boolean
  className?: string
}

/** "Char 2 · ☻ · $02" */
export function charSummary(code: number): string {
  const show = code === 0 || code === 32 || code === 255 ? '' : ` · ${charText(code)}`
  return `Char ${code}${show} · ${hex2(code)}`
}

/**
 * Character field (UI-SPEC §10.2 CharPicker): glyph at 2× + "Char 2 · ☻ ·
 * $02"; opens the shared CP437 picker (WP4) in a 376 w popover. On the field
 * itself ←/→ change the code by 1, ↑/↓ by 16 and typing a character picks it
 * (ZZT's character prompt), so the picker is optional for keyboard users.
 */
export function CharPicker({ value, onChange, label = 'Character', attr = 0x0f, disabledCodes, disabled, className }: CharPickerProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement | null>(null)
  const blocked = new Set(disabledCodes ?? [])

  const set = (c: number): void => {
    if (disabled) return
    const v = Math.max(0, Math.min(255, c))
    if (blocked.has(v) || v === value) return
    onChange(v)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (disabled || e.ctrlKey || e.altKey || e.metaKey) return
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -16, ArrowDown: 16 }
    if (e.key in step) {
      e.preventDefault()
      set(value + step[e.key])
      return
    }
    if (e.key.length === 1 && e.key !== ' ') {
      const c = unicodeCharToCp437(e.key)
      if (c !== undefined) {
        e.preventDefault()
        set(c)
      }
    }
  }

  return (
    <>
      <button
        ref={ref}
        type="button"
        className={cx(styles.charField, className)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${charSummary(value)}. Arrow keys change it; Space opens the character picker.`}
        aria-disabled={disabled || undefined}
        onClick={() => !disabled && setOpen(true)}
        onKeyDown={onKeyDown}
      >
        <span className={styles.charWell} aria-hidden="true">
          <Glyph char={value} attr={attr} scale={2} />
        </span>
        <span>{charSummary(value)}</span>
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} width={376} title={`Choose the ${label.toLowerCase()}`}>
        {open && (
          <CP437Picker
            value={value}
            label={label}
            autoFocus
            disabled={disabledCodes}
            onCancel={() => setOpen(false)}
            onPick={(c: number) => {
              setOpen(false)
              set(c)
            }}
          />
        )}
      </Popover>
    </>
  )
}
