import { useState } from 'react'
import { Badge, Button, cx } from '../../primitives'
import { LEVEL_ICONS } from '../../icons'
import type { ShownProblem } from '../logic/diagnostics'
import { LEVEL_LABEL, bySeverity } from '../logic/diagnostics'
import { applyProblemFix } from '../actions'
import { useIsExpert } from '../hooks'
import styles from './tile.module.css'

export interface ProblemStripProps {
  problems: readonly ShownProblem[]
  disabled?: boolean
  /** Max rows before "+n more". Default 4. */
  max?: number
}

/**
 * Problem strip (UI-SPEC §10.1): 28 h rows with a severity icon (shape +
 * text, never colour alone), the plain message and `[Fix]`. Clicking a row
 * shows what ZZT does with it. Expert mode shows the rule ID.
 */
export function ProblemStrip({ problems, disabled, max = 4 }: ProblemStripProps) {
  const expert = useIsExpert()
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  if (problems.length === 0) return null
  const sorted = bySeverity(problems)
  const shown = all ? sorted : sorted.slice(0, max)
  return (
    <ul className={styles.problems} aria-label="Problems with this tile">
      {shown.map((p) => {
        const Icon = LEVEL_ICONS[p.level]
        const expanded = open === p.id
        return (
          <li key={p.id} className={cx(styles.problem, styles[`problem_${p.level}`])}>
            <div className={styles.problemRow}>
              <span className={styles.problemIcon}>
                <Icon size={14} aria-label={LEVEL_LABEL[p.level]} role="img" />
              </span>
              <button type="button" className={styles.problemText} aria-expanded={expanded} onClick={() => setOpen(expanded ? null : p.id)}>
                {p.title}
              </button>
              {expert && (
                <Badge tone="neutral" variant="outline" className={styles.rule}>
                  {p.rule}
                </Badge>
              )}
              {p.fixes.map((f) => (
                <Button key={f.id} size="sm" variant="secondary" disabled={disabled} onClick={() => applyProblemFix(p, f.id)}>
                  {f.label}
                </Button>
              ))}
            </div>
            {expanded && <p className={styles.problemExplain}>{p.explanation}</p>}
          </li>
        )
      })}
      {sorted.length > max && (
        <li>
          <button type="button" className={styles.more} onClick={() => setAll((a) => !a)}>
            {all ? 'Show fewer' : `+${sorted.length - max} more`}
          </button>
        </li>
      )}
    </ul>
  )
}
