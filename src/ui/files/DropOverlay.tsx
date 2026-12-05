/**
 * Drop veil (UI-SPEC §15.3): shown while files are dragged over the window.
 * Veil --drop-veil + 2 px dashed --accent border inset 16 px, radius 12;
 * centred 360 w card; fade 120 ms; z 90.
 */

import { BanIcon, UploadIcon } from '../icons'
import { Portal } from '../primitives'
import { dropMessage } from '../../state/persistence/naming'
import { useStore } from '../../state/store'
import { useDropState } from './dropState'
import styles from './files.module.css'

export function DropOverlay() {
  const { active, names } = useDropState()
  const worldOpen = useStore((s) => s.view.screen === 'editor')
  if (!active) return null
  const msg = dropMessage(names, worldOpen)
  return (
    <Portal>
      <div className={styles.drop} data-testid="DropOverlay" aria-hidden="true">
        <div className={[styles.dropCard, msg.ok ? '' : styles.rejected].filter(Boolean).join(' ')}>
          {msg.ok ? <UploadIcon /> : <BanIcon />}
          <span>{msg.text}</span>
          {msg.name && <span className={styles.dropName}>{msg.name}</span>}
        </div>
      </div>
    </Portal>
  )
}
