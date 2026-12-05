import { useId, type ButtonHTMLAttributes, type MouseEvent, type ReactNode, type Ref } from 'react'
import { cx } from './internal/cx'
import styles from './Switch.module.css'

export interface SwitchProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'children' | 'role' | 'disabled'> {
  checked: boolean
  onChange: (checked: boolean) => void
  /** Visible label, placed before the switch (row layout). Without it, pass aria-label. */
  label?: ReactNode
  /** One-line description under the label (Overlays popover style). */
  description?: ReactNode
  disabled?: boolean
  /** Class for the row wrapper (when label/description are given). */
  rowClassName?: string
  ref?: Ref<HTMLButtonElement>
}

/**
 * On/off switch (UI-SPEC §3.7: 28×16, 12 px knob, 120 ms --ease-out).
 * A <button role="switch" aria-checked>; Space/Enter toggle. Clicking the
 * label toggles too.
 */
export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  className,
  rowClassName,
  id,
  onClick,
  ref,
  ...rest
}: SwitchProps) {
  const autoId = useId()
  const switchId = id ?? autoId
  const labelId = `${switchId}-label`
  const descId = `${switchId}-desc`
  const toggle = (e: MouseEvent<HTMLButtonElement>) => {
    onClick?.(e)
    if (e.defaultPrevented || disabled) return
    onChange(!checked)
  }
  const control = (
    <button
      ref={ref}
      id={switchId}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      aria-labelledby={label !== undefined ? labelId : undefined}
      aria-describedby={description !== undefined ? descId : undefined}
      className={cx(styles.switch, className)}
      onClick={toggle}
      {...rest}
    >
      <span className={styles.knob} aria-hidden="true" />
    </button>
  )
  if (label === undefined && description === undefined) return control
  return (
    <div className={cx(styles.row, disabled && styles.disabled, rowClassName)}>
      <div className={styles.text}>
        {label !== undefined && (
          // Clicking the visible label toggles, like a native <label>.
          <span
            id={labelId}
            className={styles.label}
            onClick={() => {
              if (!disabled) onChange(!checked)
            }}
          >
            {label}
          </span>
        )}
        {description !== undefined && (
          <span id={descId} className={styles.description}>
            {description}
          </span>
        )}
      </div>
      {control}
    </div>
  )
}
