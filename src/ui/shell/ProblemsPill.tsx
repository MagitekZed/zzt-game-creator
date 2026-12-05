/**
 * ProblemsPill (UI-SPEC §2.4 item 5): `⛔2 ✕3 ▲5` (non-zero counts only;
 * green ✓ "No problems" otherwise). Click opens BottomDrawer › Problems.
 * A new Blocker pops the pill once (§22: scale 1→1.15→1, 240 ms).
 */

import { useEffect, useRef, useState } from 'react'
import { useCommandRegistry } from '../../state/commands'
import { selectAllDiagnostics } from '../../state/selectors'
import { appStore, useStore } from '../../state/store'
import { useRunCommand } from '../input/useCommand'
import { Tooltip } from '../primitives'
import { BlockerIcon, CircleCheckIcon, ErrorIcon, WarningIcon } from './icons'
import styles from './ProblemsPill.module.css'

export interface ProblemCounts {
  readonly blockers: number
  readonly errors: number
  readonly warnings: number
}

/** Count blockers / errors / warnings (ignored diagnostics excluded). */
export function problemCounts(s: Parameters<typeof selectAllDiagnostics>[0]): ProblemCounts {
  let blockers = 0
  let errors = 0
  let warnings = 0
  for (const d of selectAllDiagnostics(s)) {
    if (d.level === 'blocker') blockers++
    else if (d.level === 'error') errors++
    else if (d.level === 'warning') warnings++
  }
  return { blockers, errors, warnings }
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

export function ProblemsPill() {
  const key = useStore((s) => {
    const c = problemCounts(s)
    return `${c.blockers},${c.errors},${c.warnings}`
  })
  const [blockers, errors, warnings] = key.split(',').map(Number)
  const checking = useStore((s) => s.validation.stale && s.validation.rev >= 0)
  const registry = useCommandRegistry()
  const run = useRunCommand()
  const [pop, setPop] = useState(0)
  const prev = useRef(blockers)
  useEffect(() => {
    if (blockers > prev.current) setPop((n) => n + 1)
    prev.current = blockers
  }, [blockers])

  const none = blockers + errors + warnings === 0
  const parts: string[] = []
  if (blockers) parts.push(plural(blockers, 'blocker', 'blockers'))
  if (errors) parts.push(plural(errors, 'error', 'errors'))
  if (warnings) parts.push(plural(warnings, 'warning', 'warnings'))
  const summary = none ? 'No problems' : parts.join(', ')
  const tip = none ? 'No problems. ZZT will load this world.' : blockers ? `${summary}. Blockers stop the .ZZT file from being written.` : `${summary}. The world still saves.`

  const open = () => {
    if (registry.has('problems.open') && run('problems.open', undefined, 'button')) return
    appStore.getState().view.openDrawer('problems')
  }

  return (
    <Tooltip content={tip} describe={false}>
      <button
        type="button"
        key={pop}
        className={styles.pill}
        data-pop={pop > 0 || undefined}
        data-none={none || undefined}
        aria-label={`Problems: ${summary}${checking ? ' (checking…)' : ''}. Open the Problems list`}
        onClick={open}
      >
        {none ? (
          <span className={styles.ok}>
            <CircleCheckIcon size={14} aria-hidden="true" />
            <span className={styles.okText}>No problems</span>
          </span>
        ) : (
          <>
            {blockers > 0 && (
              <span className={styles.count} data-level="blocker">
                <BlockerIcon size={14} aria-hidden="true" />
                {blockers}
              </span>
            )}
            {errors > 0 && (
              <span className={styles.count} data-level="error">
                <ErrorIcon size={14} aria-hidden="true" />
                {errors}
              </span>
            )}
            {warnings > 0 && (
              <span className={styles.count} data-level="warning">
                <WarningIcon size={14} aria-hidden="true" />
                {warnings}
              </span>
            )}
          </>
        )}
      </button>
    </Tooltip>
  )
}
