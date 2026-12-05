/**
 * Notes about this run (UI-SPEC §17.1: cursor-start notes "appear as a 3 s
 * chip in the overlay"): what the test-copy builder changed or warns about
 * (a stat removed at the cursor, a boxed-in player, Blockers played
 * anyway…). Shown at the start of each run for 3 s plus reading time; the
 * cheat sheet keeps them. A non-fatal engine warning stays until dismissed.
 */

import { useEffect, useState } from 'react'
import { PAUSED_NOTE } from '../../core/playtest'
import { useStoreShallow } from '../../state/store'
import { CloseIcon, InfoIcon, WarningIcon } from '../icons'
import { IconButton } from '../primitives'
import styles from './PlaytestOverlay.module.css'

/** 3 s plus ~40 ms per character, at most 10 s. */
export function noteDurationMs(notes: readonly string[]): number {
  const chars = notes.reduce((n, s) => n + s.length, 0)
  return Math.min(10_000, 3000 + chars * 40)
}

export function RunNotes() {
  const { runId, notes, warning } = useStoreShallow((s) => ({
    runId: s.playtest.run?.id ?? 0,
    notes: s.playtest.run?.notes,
    warning: s.playtest.warning,
  }))
  const shown = (notes ?? []).filter((n) => n !== PAUSED_NOTE)
  const [hiddenRun, setHiddenRun] = useState<number | null>(null)
  const [dismissedWarning, setDismissedWarning] = useState<string | null>(null)
  const count = shown.length
  const duration = noteDurationMs(shown)

  useEffect(() => {
    if (count === 0) return
    const t = setTimeout(() => setHiddenRun(runId), duration)
    return () => clearTimeout(t)
  }, [runId, count, duration])

  const showNotes = count > 0 && hiddenRun !== runId
  const showWarning = warning !== null && warning !== dismissedWarning
  if (!showNotes && !showWarning) return null
  return (
    <div className={styles.notes}>
      {showWarning && (
        <div className={styles.note} data-tone="warning" role="status">
          <WarningIcon size={14} className={styles.noteIcon} aria-hidden="true" />
          <span>{warning}</span>
          <IconButton icon={<CloseIcon />} label="Dismiss" size="sm" onClick={() => setDismissedWarning(warning)} />
        </div>
      )}
      {showNotes && (
        <div className={styles.note} role="status">
          <InfoIcon size={14} className={styles.noteIcon} aria-hidden="true" />
          <ul className={styles.noteList}>
            {shown.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <IconButton icon={<CloseIcon />} label="Hide notes" size="sm" onClick={() => setHiddenRun(runId)} />
        </div>
      )}
    </div>
  )
}
