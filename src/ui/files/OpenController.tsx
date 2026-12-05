/**
 * OpenController (UI-SPEC §15.3, §24.3 WP8; mounted once by the AppShell):
 * starts persistence (storage, autosave, tab lock, crash detection), opens
 * files dropped anywhere on the window, and renders the files package's
 * floating UI: editor banners, modal prompts and the 2 px progress bar
 * shown when a file operation takes longer than 300 ms.
 */

import { useEffect, useLayoutEffect, useState } from 'react'
import { appStore, getState, useStore } from '../../state/store'
import { startPersistence } from '../../state/persistence/runtime'
import type { PersistenceDeps } from '../../state/persistence/runtime'
import { installDropListeners } from './dropState'
import { FileNotices } from './FileNotices'
import { FilesPromptHost } from './FilesPrompt'
import styles from './files.module.css'

export interface OpenControllerProps {
  /** Test hook: persistence dependencies (storage, channels, clock). */
  readonly persistence?: PersistenceDeps
}

const BUSY_DELAY_MS = 300

function BusyBar() {
  const busy = useStore((s) => s.files.busy)
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (!busy) {
      setShow(false)
      return
    }
    const t = setTimeout(() => setShow(true), Math.max(0, BUSY_DELAY_MS - (Date.now() - busy.since)))
    return () => clearTimeout(t)
  }, [busy])
  if (!busy || !show) return null
  return <div className={styles.busy} role="progressbar" aria-label={busy.kind === 'open' ? 'Opening the file' : 'Saving'} />
}

export function OpenController({ persistence }: OpenControllerProps = {}) {
  useLayoutEffect(() => {
    // Before the first paint, so the app opens on Home without a flash of the editor.
    // Idempotent; never stopped on unmount (StrictMode mounts twice, and the app keeps one runtime).
    startPersistence(appStore, persistence)
  }, [persistence])

  useEffect(() => {
    if (typeof window === 'undefined') return
    return installDropListeners(window, {
      accept: () => {
        const s = getState()
        return s.playtest.status === 'idle' && !s.view.dialogs.some((d) => d.modal) && s.files.prompt === null
      },
      onDrop: (file) => void getState().files.open(file),
    })
  }, [])

  return (
    <>
      <span hidden data-testid="OpenController" />
      <FileNotices />
      <FilesPromptHost />
      <BusyBar />
    </>
  )
}
