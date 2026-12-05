import type { ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react'
import { cx } from './internal/cx'
import { Tooltip } from './Tooltip'
import styles from './Button.module.css'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg' | 'xl'

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'> {
  /** primary (accent fill, white text) · secondary (default) · ghost · danger. */
  variant?: ButtonVariant
  /** sm h24 · md h28 (panels, default) · lg h32 (dialogs) · xl h40. */
  size?: ButtonSize
  /** Leading icon (16 px). */
  icon?: ReactNode
  /** Trailing icon (e.g. a chevron). */
  iconEnd?: ReactNode
  /**
   * Disabled buttons use aria-disabled (not the disabled attribute) so they
   * stay focusable and can show `disabledReason` in a tooltip (§3.7).
   */
  disabled?: boolean
  /** Why the button is disabled; shown as a tooltip. */
  disabledReason?: string
  /** Shows a spinner, keeps the width, ignores clicks. */
  loading?: boolean
  fullWidth?: boolean
  ref?: Ref<HTMLButtonElement>
}

/**
 * Text button (UI-SPEC §3.7): Inter 13/500; pressed darkens (no translate);
 * disabled 40% opacity with an explanatory tooltip.
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  iconEnd,
  disabled = false,
  disabledReason,
  loading = false,
  fullWidth,
  type = 'button',
  className,
  children,
  onClick,
  ref,
  ...rest
}: ButtonProps) {
  const inert = disabled || loading
  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (inert) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    onClick?.(e)
  }
  const button = (
    <button
      ref={ref}
      type={type}
      className={cx(
        styles.button,
        styles[variant],
        size !== 'md' && styles[size],
        fullWidth && styles.fullWidth,
        loading && styles.busy,
        className,
      )}
      aria-disabled={inert || undefined}
      aria-busy={loading || undefined}
      onClick={handleClick}
      {...rest}
    >
      {icon !== undefined && (
        <span className={styles.icon} aria-hidden="true">
          {icon}
        </span>
      )}
      {children !== undefined && children !== null && <span className={styles.label}>{children}</span>}
      {iconEnd !== undefined && (
        <span className={styles.icon} aria-hidden="true">
          {iconEnd}
        </span>
      )}
      {loading && <span className={styles.spinner} aria-hidden="true" />}
    </button>
  )
  // Always wrapped (stable tree, so toggling `disabled` never remounts the button).
  return <Tooltip content={disabled ? disabledReason : undefined}>{button}</Tooltip>
}
