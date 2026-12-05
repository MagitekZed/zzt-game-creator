/**
 * A command's key(s) as keycaps (UI-SPEC §3.7 Kbd): 'Ctrl+Shift+Z' → [Ctrl][Shift][Z];
 * leader chords 'O G' → [O] [G].
 */

import type { KeySpec, Platform } from '../../state/commands'
import { formatKeySpec } from '../../state/keymaps'
import { Kbd } from '../primitives'
import styles from './KeyChord.module.css'

export function KeyChord({ spec, platform = 'other', quiet }: { spec: KeySpec; platform?: Platform; quiet?: boolean }) {
  if (spec.leader) {
    const rest = formatKeySpec({ ...spec, leader: undefined }, platform)
    return (
      <span className={styles.chord}>
        <Kbd quiet={quiet}>{spec.leader}</Kbd>
        <Kbd combo={rest} quiet={quiet} />
      </span>
    )
  }
  const label = formatKeySpec(spec, platform)
  return <Kbd combo={label === '+' ? undefined : label} quiet={quiet}>{label === '+' ? '+' : undefined}</Kbd>
}

/** Several alternatives: [Ctrl][K] or [Ctrl][Shift][P]. */
export function KeyChords({ specs, platform = 'other', quiet, max = 2 }: { specs: readonly KeySpec[]; platform?: Platform; quiet?: boolean; max?: number }) {
  if (specs.length === 0) return null
  return (
    <span className={styles.list}>
      {specs.slice(0, max).map((s, i) => (
        <span key={i} className={styles.alt}>
          {i > 0 && <span className={styles.or}>or</span>}
          <KeyChord spec={s} platform={platform} quiet={quiet} />
        </span>
      ))}
    </span>
  )
}
