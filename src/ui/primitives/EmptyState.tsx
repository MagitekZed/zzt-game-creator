import type { HTMLAttributes, ReactNode } from 'react'
import { cx } from './internal/cx'
import styles from './EmptyState.module.css'

export interface EmptyStateProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  icon?: ReactNode
  /** One plain sentence, e.g. "No problems. ZZT will load this world." */
  title: ReactNode
  description?: ReactNode
  /** Buttons or suggestion chips. */
  actions?: ReactNode
  /** 'ok' tints the icon --ok (e.g. Problems: none). */
  tone?: 'neutral' | 'ok'
  size?: 'sm' | 'md'
}

/** Empty / nothing-here state (UI-SPEC §19): icon, one sentence, optional actions. */
export function EmptyState({ icon, title, description, actions, tone = 'neutral', size = 'md', className, ...rest }: EmptyStateProps) {
  return (
    <div className={cx(styles.empty, size === 'sm' && styles.sm, tone === 'ok' && styles.ok, className)} {...rest}>
      {icon !== undefined && (
        <span className={styles.icon} aria-hidden="true">
          {icon}
        </span>
      )}
      <p className={styles.title}>{title}</p>
      {description !== undefined && <p className={styles.description}>{description}</p>}
      {actions !== undefined && <div className={styles.actions}>{actions}</div>}
    </div>
  )
}
