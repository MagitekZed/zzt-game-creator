/**
 * Screen-reader announcements (UI-SPEC §23): a polite live region that
 * reads the keyboard-cursor tile (throttled 250 ms, last only; Settings can
 * turn it off), mode changes ("Draw mode on"), selection size, tool changes
 * and HUD refusals. Written imperatively from store subscriptions, so cursor
 * moves never re-render React.
 */

import { useEffect, useRef } from 'react'
import { appStore } from '../../state/store'
import type { RootState } from '../../state/store'
import { announceCell } from './readout'
import { modeChips } from './ModeChip'
import { TOOL_NAMES } from './ToolRail'

const CURSOR_THROTTLE_MS = 250

function spokenModes(s: RootState): string {
  return modeChips(s)
    .filter((c) => c.kind !== 'leader')
    .map((c) => c.spoken)
    .join('. ')
}

export function Announcer() {
  const politeRef = useRef<HTMLDivElement | null>(null)
  const alertRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const say = (text: string, urgent = false): void => {
      const el = urgent ? alertRef.current : politeRef.current
      if (!el || text === '') return
      // Re-setting identical text is not announced again; alternate a trailing space.
      el.textContent = el.textContent === text ? `${text} ` : text
    }

    let cursorTimer: ReturnType<typeof setTimeout> | null = null
    let lastCursorAt = 0
    const announceCursor = (): void => {
      cursorTimer = null
      lastCursorAt = Date.now()
      const s = appStore.getState()
      if (!s.prefs.announceCursor || s.view.screen !== 'editor') return
      say(announceCell(s.doc.world, s.editor.boardIndex, s.editor.cursor.x, s.editor.cursor.y))
    }
    const onCursor = (): void => {
      const s = appStore.getState()
      if (!s.prefs.announceCursor || s.editor.modality !== 'keyboard') return
      if (cursorTimer !== null) clearTimeout(cursorTimer)
      const wait = Math.max(0, CURSOR_THROTTLE_MS - (Date.now() - lastCursorAt))
      cursorTimer = setTimeout(announceCursor, wait)
    }

    let modes = spokenModes(appStore.getState())
    const offs = [
      appStore.subscribe((s) => s.editor.cursor, onCursor),
      appStore.subscribe(
        (s) => spokenModes(s),
        (next) => {
          if (next === modes) return
          const before = modes
          modes = next
          if (next === '' && before.includes('mode on')) say('Normal mode')
          else say(next)
        },
      ),
      appStore.subscribe(
        (s) => s.editor.tool,
        (t) => say(`${TOOL_NAMES[t]} tool`),
      ),
      appStore.subscribe(
        (s) => s.view.hud,
        (h) => {
          if (h && (h.kind === 'refusal' || h.kind === 'warning')) say(h.text, h.kind === 'refusal')
        },
      ),
    ]
    return () => {
      offs.forEach((off) => off())
      if (cursorTimer !== null) clearTimeout(cursorTimer)
    }
  }, [])

  return (
    <>
      <div ref={politeRef} className="zgc-sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="Announcer" />
      <div ref={alertRef} className="zgc-sr-only" role="alert" aria-live="assertive" aria-atomic="true" />
    </>
  )
}
