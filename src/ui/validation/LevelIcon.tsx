import { LEVEL_ICONS } from '../icons'
import { LEVEL_WORDS } from '../../state/validation'
import type { UiLevel } from '../../state/types'
import { cx } from '../primitives'
import styles from './LevelIcon.module.css'

export interface LevelIconProps {
  readonly level: UiLevel
  /** Accessible name; default the level word ("Blocker"). Pass '' for a decorative icon. */
  readonly label?: string
  readonly className?: string
}

/** Severity icon: shape + colour, never colour alone (UI-SPEC §14.1, §23). */
export function LevelIcon({ level, label, className }: LevelIconProps) {
  const Icon = LEVEL_ICONS[level]
  const name = label ?? LEVEL_WORDS[level].one
  return (
    <span
      className={cx(styles.icon, className)}
      data-level={level}
      {...(name === '' ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name })}
    >
      <Icon aria-hidden />
    </span>
  )
}
