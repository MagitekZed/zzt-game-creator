/**
 * Focus veil (UI-SPEC §17.2): when the game canvas loses keyboard focus, a
 * rgba(0,0,0,.55) veil says "Click the game to play"; clicking it (or Enter /
 * Space on it) gives the game the keyboard back. Zeta also plays sound only
 * while the game's page has focus.
 */

import styles from './EmulatorFrame.module.css'

export interface FocusVeilProps {
  readonly onActivate: () => void
}

export function FocusVeil({ onActivate }: FocusVeilProps) {
  return (
    <button type="button" className={styles.veil} onClick={onActivate}>
      <span className={styles.veilTitle}>Click the game to play</span>
      <span className={styles.veilHint}>Keys and sound go to ZZT while the game has focus.</span>
    </button>
  )
}
