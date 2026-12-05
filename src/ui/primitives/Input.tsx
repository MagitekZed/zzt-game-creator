import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from 'react'
import { cx } from './internal/cx'
import styles from './Input.module.css'

export type InputSize = 'md' | 'lg'

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  /** md h28 (panels, default) · lg h32 (dialogs). */
  size?: InputSize
  /** Visible label above the control (linked with htmlFor). */
  label?: ReactNode
  /** Helper caption below (12 px, --text-3). */
  hint?: ReactNode
  /** Error caption below; `true` marks the control invalid without a caption. Sets aria-invalid. */
  error?: ReactNode | boolean
  /** Leading adornment (e.g. a search icon). */
  leading?: ReactNode
  /** Trailing adornment (e.g. a unit or a clear button). */
  trailing?: ReactNode
  /** JetBrains Mono text (hex, coordinates, names). */
  mono?: boolean
  /** Right-align the text (numbers). */
  alignEnd?: boolean
  /** Class for the outer field wrapper. */
  fieldClassName?: string
  ref?: Ref<HTMLInputElement>
}

/**
 * Text input (UI-SPEC §3.7): h28 panels / h32 dialogs, --bg-input, 1 px
 * border, radius 4, padding 0 8, focus border --accent, invalid --block
 * border + 12 px caption.
 */
export function Input({
  size = 'md',
  label,
  hint,
  error,
  leading,
  trailing,
  mono,
  alignEnd,
  className,
  fieldClassName,
  id,
  disabled,
  ref,
  'aria-describedby': describedBy,
  ...rest
}: InputProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const invalid = error !== undefined && error !== false && error !== null
  const errorText = invalid && error !== true ? error : undefined
  const caption = errorText ?? hint
  const captionId = caption !== undefined && caption !== null ? `${inputId}-caption` : undefined
  const describedByAll = [describedBy, captionId].filter(Boolean).join(' ') || undefined

  return (
    <div className={cx(styles.field, fieldClassName)}>
      {label !== undefined && (
        <label className={styles.label} htmlFor={inputId}>
          {label}
        </label>
      )}
      <div
        className={cx(
          styles.control,
          size === 'lg' && styles.lg,
          invalid && styles.invalid,
          disabled && styles.disabled,
          mono && styles.mono,
          alignEnd && styles.alignEnd,
          className,
        )}
      >
        {leading !== undefined && <span className={styles.adornment}>{leading}</span>}
        <input
          ref={ref}
          id={inputId}
          className={styles.input}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={describedByAll}
          spellCheck={false}
          autoComplete="off"
          {...rest}
        />
        {trailing !== undefined && <span className={styles.adornment}>{trailing}</span>}
      </div>
      {captionId !== undefined && (
        <div id={captionId} className={cx(styles.caption, errorText !== undefined && styles.error)}>
          {caption}
        </div>
      )}
    </div>
  )
}
