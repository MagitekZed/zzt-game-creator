/**
 * Editor banners of the files package (UI-SPEC §15.3, §15.5): open result
 * ("Opened with 3 problems ZZT may trip on. [Review]"), older file layout,
 * protected world, read-only tab ("[Edit here instead]"), storage full,
 * "Allow access to CASTLE.ZZT to save in place". Floating under the
 * CenterHeader, above the canvas; each can be dismissed.
 */

import type { ReactNode } from 'react'
import { BlockerIcon, CloseIcon, InfoIcon, WarningIcon } from '../icons'
import { Button, IconButton } from '../primitives'
import { useRunCommand } from '../input'
import { getState, useStore, useStoreShallow } from '../../state/store'
import type { FileNotice } from '../../state/slices/files'
import { bstrToUnicode } from '../../core/cp437'
import styles from './files.module.css'

export function noticeText(n: FileNotice, worldName: string): string {
  const name = worldName || 'This world'
  switch (n.kind) {
    case 'problems':
      return `Opened with ${n.count ?? 1} problem${(n.count ?? 1) === 1 ? '' : 's'} ZZT may trip on.`
    case 'legacy':
      return 'Older ZZT file layout (before version 3.2). ZZT 3.2 still loads it; a clean save writes the 3.2 layout.'
    case 'protected':
      return "This world was protected from ZZT's own editor. You can edit it here; the protection stays unless you remove it in World settings."
    case 'readonly':
      return `${name} is open in another tab. Changes made here are not kept.`
    case 'storageFull':
      return 'Browser storage is full — autosave paused. Save a .ZZT now.'
    case 'allowAccess':
      return `Allow access to ${n.message || 'the file'} to save in place.`
    case 'storageMemory':
      return "This browser isn't letting the editor keep worlds (a private window?). Your work lasts only until this tab closes, so save .ZZT files."
  }
}

const ICONS: Record<FileNotice['tone'], ReactNode> = {
  info: <InfoIcon />,
  warning: <WarningIcon />,
  block: <BlockerIcon />,
}

export function FileNotices() {
  const notices = useStoreShallow((s) => s.files.notices.filter((n) => n.kind !== 'storageMemory'))
  const onEditor = useStore((s) => s.view.screen === 'editor')
  const worldName = useStore((s) => bstrToUnicode(s.doc.world.info.name))
  const run = useRunCommand()
  if (!onEditor || notices.length === 0) return null

  const act = (n: FileNotice): ReactNode => {
    const files = () => getState().files
    switch (n.action) {
      case 'review':
        return (
          <Button size="sm" onClick={() => getState().view.openDrawer('problems')}>
            Review
          </Button>
        )
      case 'takeLock':
        return (
          <Button size="sm" variant="primary" onClick={() => void files().takeLock()}>
            Edit here instead
          </Button>
        )
      case 'save':
        return (
          <>
            <Button size="sm" variant="primary" onClick={() => run('file.save')}>
              Save
            </Button>
            <Button size="sm" onClick={() => getState().view.setScreen('home')}>
              Manage storage
            </Button>
          </>
        )
      case 'allowAccess':
        return (
          <Button size="sm" variant="primary" onClick={() => void files().allowAccess()}>
            Allow
          </Button>
        )
      default:
        return null
    }
  }

  return (
    <div className={styles.notices} data-testid="FileNotices">
      {notices.map((n) => (
        <div key={n.id} className={[styles.notice, styles[n.tone]].join(' ')} role={n.tone === 'block' ? 'alert' : 'status'}>
          {ICONS[n.tone]}
          <span className={styles.noticeText}>{noticeText(n, worldName)}</span>
          <span className={styles.noticeActions}>
            {act(n)}
            {n.kind !== 'readonly' && n.kind !== 'storageFull' && (
              <IconButton icon={<CloseIcon />} label="Dismiss" size="sm" onClick={() => getState().files.dismissNotice(n.id)} />
            )}
          </span>
        </div>
      ))}
    </div>
  )
}
