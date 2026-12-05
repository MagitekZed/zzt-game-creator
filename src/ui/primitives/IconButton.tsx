import type { ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react'
import { cx } from './internal/cx'
import type { Side } from './internal/position'
import { toAriaKeyShortcuts } from './Kbd'
import { Tooltip } from './Tooltip'
import styles from './IconButton.module.css'

export type IconButtonVariant = 'ghost' | 'secondary' | 'primary' | 'danger' | 'rail'
export type IconButtonSize = 'sm' | 'md' | 'lg' | 'rail'

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'disabled' | 'aria-label'> {
  /** The icon (from src/ui/icons). */
  icon: ReactNode
  /** Accessible name; also the tooltip text unless `tooltip` is given. Required: icon-only buttons need a name. */
  label: string
  /** Shortcut shown in the tooltip as keycaps and exposed as aria-keyshortcuts ('Ctrl+K' or ['Shift', '1']). */
  shortcut?: string | readonly string[]
  /** Tooltip content override (e.g. "Pencil — B · Shift+click draws a straight line"), or false for none. */
  tooltip?: ReactNode | false
  /** Tooltip side. Default 'bottom' ('right' for the rail). */
  tooltipSide?: Side
  /** ghost (default) · secondary · primary · danger · rail (tool rail button). */
  variant?: IconButtonVariant
  /** sm 24 · md 28 (default) · lg 32 · rail 36 (default for the rail variant). */
  size?: IconButtonSize
  /** Toggle button state: sets aria-pressed and the active look. */
  pressed?: boolean
  /** Active look without aria-pressed (e.g. when the parent uses aria-checked / aria-current). */
  active?: boolean
  /** Small key badge in the bottom-right corner (rail: the active preset's key). */
  cornerKey?: string
  disabled?: boolean
  disabledReason?: string
  ref?: Ref<HTMLButtonElement>
}

/**
 * Square icon-only button with a tooltip (name + keycaps). Variants per
 * UI-SPEC §3.7 and §2.6 (rail). Disabled uses aria-disabled so it stays
 * focusable and the tooltip can say why.
 */
export function IconButton({
  icon,
  label,
  shortcut,
  tooltip,
  tooltipSide,
  variant = 'ghost',
  size,
  pressed,
  active,
  cornerKey,
  disabled = false,
  disabledReason,
  type = 'button',
  className,
  onClick,
  ref,
  ...rest
}: IconButtonProps) {
  const sz = size ?? (variant === 'rail' ? 'rail' : 'md')
  const on = pressed === true || active === true
  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (disabled) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    onClick?.(e)
  }
  const tip: ReactNode =
    tooltip === false ? undefined : disabled && disabledReason ? `${label} — ${disabledReason}` : (tooltip ?? label)
  return (
    <Tooltip
      content={tip}
      shortcut={tooltip === false ? undefined : shortcut}
      side={tooltipSide ?? (variant === 'rail' ? 'right' : 'bottom')}
      describe={tip !== label}
    >
      <button
        ref={ref}
        type={type}
        className={cx(
          styles.button,
          styles[variant],
          sz === 'sm' && styles.sm,
          sz === 'lg' && styles.lg,
          sz === 'rail' && styles.railSize,
          on && styles.on,
          className,
        )}
        aria-label={label}
        aria-pressed={pressed}
        aria-disabled={disabled || undefined}
        aria-keyshortcuts={toAriaKeyShortcuts(shortcut)}
        data-active={on || undefined}
        onClick={handleClick}
        {...rest}
      >
        <span className={styles.icon} aria-hidden="true">
          {icon}
        </span>
        {cornerKey !== undefined && (
          <span className={styles.cornerKey} aria-hidden="true">
            {cornerKey}
          </span>
        )}
      </button>
    </Tooltip>
  )
}
