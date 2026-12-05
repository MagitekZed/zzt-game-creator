/**
 * PlaytestController (UI-SPEC §24.3 WP10): the headless half of the
 * playtest. The state machine and the test-copy build live in the playtest
 * slice (src/state/slices/playtest.ts, core buildPlaytest from the current
 * document); the emulator session is driven by PlaytestHost, attached by the
 * overlay's EmulatorFrame. This component finishes the return (§17.5): when
 * a test ends, focus goes back to the board with the cursor, selection,
 * zoom and scroll exactly as before (the editor state was never touched).
 *
 * Works whether the shell mounts it always or only while
 * `playtest.status !== 'idle'` (the store notifies synchronously, before
 * React unmounts it).
 */

import { useEffect } from 'react'
import { appStore } from '../../state/store'
import { focusBoard } from '../input'

/** Focus the board once the overlay has gone (next frame), unless something else took focus meanwhile. */
export function restoreBoardFocus(): void {
  const run = (): void => {
    if (appStore.getState().playtest.status !== 'idle') return
    if (appStore.getState().view.dialogs.some((d) => d.modal)) return
    focusBoard()
  }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run)
  else setTimeout(run, 0)
}

export function PlaytestController(): null {
  useEffect(
    () =>
      appStore.subscribe(
        (s) => s.playtest.status,
        (status, previous) => {
          if (status === 'idle' && previous !== 'idle') restoreBoardFocus()
        },
      ),
    [],
  )
  return null
}
