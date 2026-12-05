/**
 * Playtest status chip (UI-SPEC §17.2 boot steps): "Building test copy…" →
 * "Starting ZZT…" → "Pressing P in 1.0 s" (progress ring) → "Playing · from
 * board 3" (flashes --ok once). Announced politely to screen readers.
 */

import { CheckIcon, CircleAlertIcon, SpinnerIcon } from '../icons'
import { cx } from '../primitives'
import { useStoreShallow } from '../../state/store'
import { statusChip } from './model'
import styles from './StatusChip.module.css'

export function StatusChip() {
  const pt = useStoreShallow((s) => ({
    status: s.playtest.status,
    step: s.playtest.step,
    confirmed: s.playtest.confirmed,
    origin: s.playtest.origin,
    stopping: s.playtest.stopping,
    options: s.playtest.options,
    runId: s.playtest.run?.id ?? 0,
  }))
  const model = statusChip(pt)
  const icon =
    model.countdownMs !== undefined ? (
      <svg className={styles.ring} viewBox="0 0 16 16" aria-hidden="true">
        <circle className={styles.ringTrack} cx="8" cy="8" r="6" />
        <circle className={styles.ringFill} cx="8" cy="8" r="6" style={{ animationDuration: `${model.countdownMs}ms` }} />
      </svg>
    ) : model.tone === 'busy' ? (
      <SpinnerIcon className={styles.spin} size={14} aria-hidden="true" />
    ) : model.tone === 'ok' ? (
      <CheckIcon size={14} aria-hidden="true" />
    ) : (
      <CircleAlertIcon size={14} aria-hidden="true" />
    )
  return (
    <div className={styles.wrap} role="status" aria-live="polite">
      {/* Keyed by step so each step fades in (120 ms stagger) and "Playing" flashes once. */}
      <span key={`${pt.runId}-${pt.step ?? ''}-${pt.status}-${String(pt.stopping)}`} className={cx(styles.chip, styles[model.tone])} data-tone={model.tone}>
        {icon}
        <span className={styles.label}>{model.label}</span>
      </span>
    </div>
  )
}
