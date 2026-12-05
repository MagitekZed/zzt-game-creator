import { useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { MinusIcon, PlusIcon } from '../icons'
import { Input, type InputSize } from './Input'
import styles from './NumberField.module.css'

export type NumberFormat = 'dec' | 'hex'

/**
 * Parses what a user typed into a numeric field: a whole decimal number
 * (`12`, `-3`, `+7`) or hexadecimal written `$0C` / `0x0C` (optionally
 * signed, any case). Surrounding spaces are ignored. Returns null for
 * anything else (empty, fractions, junk).
 */
export function parseNumberInput(text: string): number | null {
  const t = text.trim()
  const hex = /^([+-]?)(?:\$|0x)([0-9a-f]+)$/i.exec(t)
  if (hex) {
    const v = parseInt(hex[2], 16)
    if (!Number.isSafeInteger(v)) return null
    return hex[1] === '-' ? -v : v
  }
  if (/^[+-]?\d+$/.test(t)) {
    const v = Number(t)
    return Number.isSafeInteger(v) ? v : null
  }
  return null
}

/** Formats a value for display: decimal, or `$` + upper-case hex padded to `hexDigits`. */
export function formatNumberValue(value: number, format: NumberFormat = 'dec', hexDigits = 2): string {
  if (format === 'dec' || !Number.isInteger(value)) return String(value)
  const abs = Math.abs(value).toString(16).toUpperCase().padStart(hexDigits, '0')
  return value < 0 ? `-$${abs}` : `$${abs}`
}

/** Clamps to [min, max] (either bound optional). */
export function clampNumber(value: number, min?: number, max?: number): number {
  let v = value
  if (min !== undefined && v < min) v = min
  if (max !== undefined && v > max) v = max
  return v
}

export type NumberEvaluation = { ok: true; value: number } | { ok: false; message: string }

/** Parses and range-checks a draft the way NumberField commits it. */
export function evaluateNumberInput(
  text: string,
  opts: { min?: number; max?: number; clamp?: boolean; format?: NumberFormat; hexDigits?: number; invalidMessage?: string } = {},
): NumberEvaluation {
  const v = parseNumberInput(text)
  if (v === null) return { ok: false, message: opts.invalidMessage ?? 'Enter a whole number, like 12 or $0C.' }
  const inRange = (opts.min === undefined || v >= opts.min) && (opts.max === undefined || v <= opts.max)
  if (inRange) return { ok: true, value: v }
  if (opts.clamp !== false) return { ok: true, value: clampNumber(v, opts.min, opts.max) }
  const f = (n: number) => formatNumberValue(n, opts.format, opts.hexDigits)
  if (opts.min !== undefined && opts.max !== undefined) return { ok: false, message: `Must be between ${f(opts.min)} and ${f(opts.max)}.` }
  if (opts.min !== undefined) return { ok: false, message: `Must be at least ${f(opts.min)}.` }
  return { ok: false, message: `Must be at most ${f(opts.max ?? 0)}.` }
}

export interface NumberFieldProps {
  value: number
  /** Called with the committed value (Enter, blur, arrow keys, stepper). */
  onChange: (value: number) => void
  min?: number
  max?: number
  /** Arrow Up/Down step. Default 1. */
  step?: number
  /** Shift+Arrow and PageUp/PageDown step. Default 10 (16 for hex). */
  largeStep?: number
  /** How the value is shown: decimal (default) or `$hex`. Both forms are always accepted. */
  format?: NumberFormat
  /** Minimum hex digits when format is 'hex'. Default 2. */
  hexDigits?: number
  /** Out-of-range input is clamped (default) instead of rejected with a caption. */
  clamp?: boolean
  /** Caption shown for unparseable input. */
  invalidMessage?: string
  /** Screen-reader text for a value (default: hex fields read "12 ($0C)"). */
  valueText?: (value: number) => string
  label?: ReactNode
  hint?: ReactNode
  size?: InputSize
  disabled?: boolean
  readOnly?: boolean
  /** Show −/+ buttons (mouse only; keyboard users use the arrow keys). */
  stepper?: boolean
  /** Trailing unit text, e.g. "s". */
  suffix?: ReactNode
  id?: string
  name?: string
  placeholder?: string
  className?: string
  'aria-label'?: string
  'aria-labelledby'?: string
  ref?: Ref<HTMLInputElement>
}

/**
 * Integer field that accepts decimal or `$hex` entry (UI-SPEC §3.7).
 * role="spinbutton": Arrow Up/Down step, Shift+Arrow / PageUp / PageDown
 * take large steps, Enter commits, Escape reverts the draft (and lets
 * Escape through when there is nothing to revert), blur commits valid input
 * and reverts invalid input.
 */
export function NumberField({
  value,
  onChange,
  min,
  max,
  step = 1,
  largeStep,
  format = 'dec',
  hexDigits = 2,
  clamp = true,
  invalidMessage,
  valueText,
  label,
  hint,
  size,
  disabled,
  readOnly,
  stepper,
  suffix,
  id,
  name,
  placeholder,
  className,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  ref,
}: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const big = largeStep ?? (format === 'hex' ? 16 : 10)
  const shown = draft ?? formatNumberValue(value, format, hexDigits)
  const evalOpts = { min, max, clamp, format, hexDigits, invalidMessage }

  const commit = (): boolean => {
    if (draft === null) return true
    const r = evaluateNumberInput(draft, evalOpts)
    if (!r.ok) {
      setError(r.message)
      return false
    }
    setDraft(null)
    setError(null)
    if (r.value !== value) onChange(r.value)
    return true
  }

  const stepBy = (delta: number) => {
    if (disabled || readOnly) return
    const base = draft !== null ? (parseNumberInput(draft) ?? value) : value
    const next = clampNumber(base + delta, min, max)
    setDraft(null)
    setError(null)
    if (next !== value) onChange(next)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case 'Enter':
        e.preventDefault()
        commit()
        return
      case 'Escape':
        if (draft !== null || error !== null) {
          e.preventDefault()
          e.stopPropagation()
          setDraft(null)
          setError(null)
        }
        return
      case 'ArrowUp':
      case 'ArrowDown': {
        e.preventDefault()
        const dir = e.key === 'ArrowUp' ? 1 : -1
        stepBy(dir * (e.shiftKey ? big : step))
        return
      }
      case 'PageUp':
      case 'PageDown':
        e.preventDefault()
        stepBy((e.key === 'PageUp' ? 1 : -1) * big)
        return
    }
  }

  const text = valueText ? valueText(value) : format === 'hex' ? `${value} (${formatNumberValue(value, 'hex', hexDigits)})` : undefined

  const trailing =
    stepper || suffix !== undefined ? (
      <>
        {suffix !== undefined && <span className={styles.suffix}>{suffix}</span>}
        {stepper && (
          <span className={styles.stepper}>
            <button
              type="button"
              tabIndex={-1}
              className={styles.stepButton}
              aria-label="Decrease"
              disabled={disabled || readOnly || (min !== undefined && value <= min)}
              onClick={() => stepBy(-step)}
            >
              <MinusIcon size={12} />
            </button>
            <button
              type="button"
              tabIndex={-1}
              className={styles.stepButton}
              aria-label="Increase"
              disabled={disabled || readOnly || (max !== undefined && value >= max)}
              onClick={() => stepBy(step)}
            >
              <PlusIcon size={12} />
            </button>
          </span>
        )}
      </>
    ) : undefined

  return (
    <Input
      ref={ref}
      id={id}
      name={name}
      size={size}
      label={label}
      hint={hint}
      error={error ?? undefined}
      mono
      alignEnd={format === 'dec'}
      className={className}
      disabled={disabled}
      readOnly={readOnly}
      placeholder={placeholder}
      type="text"
      inputMode={format === 'hex' ? 'text' : 'numeric'}
      role="spinbutton"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuetext={text}
      value={shown}
      trailing={trailing}
      onChange={(e) => {
        setDraft(e.target.value)
        setError(null)
      }}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => {
        if (draft === null) return
        if (!commit()) {
          setDraft(null)
          setError(null)
        }
      }}
      onKeyDown={onKeyDown}
    />
  )
}
