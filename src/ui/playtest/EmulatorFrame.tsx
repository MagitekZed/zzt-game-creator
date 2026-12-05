/**
 * EmulatorFrame (UI-SPEC §17.2): hosts the playtest iframe (PlaytestSession
 * via PlaytestHost, mounted with import.meta.env.BASE_URL) at an exact
 * device-integer size, square corners and a 1 px black frame, plus what
 * sits on top of the game: the focus veil, the error panel, the "Press P
 * to play" pill and the first-run coach chip.
 */

import { useEffect, useRef } from 'react'
import { appStore, useStore, useStoreShallow } from '../../state/store'
import { BlockerIcon, CloseIcon, DownloadIcon, RestartIcon } from '../icons'
import { Button, IconButton } from '../primitives'
import { downloadBytes } from '../../state/persistence/fileAccess'
import { FocusVeil } from './FocusVeil'
import { usePlaytestHost } from './hostContext'
import styles from './EmulatorFrame.module.css'

/** prefs.onboarding.tipsSeen id of the first-run "starts paused" coach chip. */
export const PAUSED_TIP_ID = 'playtest.startsPaused'

export const OFFLINE_MESSAGE =
  'Playtest needs to download the ZZT engine (a few hundred KB) the first time. Check your internet connection, then press Retry.'

function markTipSeen(id: string): void {
  const prefs = appStore.getState().prefs
  if (prefs.onboarding.tipsSeen.includes(id)) return
  prefs.set('onboarding', { ...prefs.onboarding, tipsSeen: [...prefs.onboarding.tipsSeen, id] })
}

function ErrorPanel() {
  const { error, run } = useStoreShallow((s) => ({ error: s.playtest.error, run: s.playtest.run }))
  const restart = useStore((s) => s.playtest.restart)
  const stop = useStore((s) => s.playtest.stop)
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false
  return (
    <div className={styles.error} role="alert">
      <BlockerIcon className={styles.errorIcon} size={20} aria-hidden="true" />
      <h2 className={styles.errorTitle}>ZZT couldn't start</h2>
      <p className={styles.errorText}>{offline ? OFFLINE_MESSAGE : (error ?? 'The emulator stopped unexpectedly.')}</p>
      <div className={styles.errorActions}>
        <Button variant="primary" icon={<RestartIcon />} onClick={restart} disabled={run === null}>
          Retry
        </Button>
        {run !== null && (
          <Button icon={<DownloadIcon />} onClick={() => downloadBytes(run.payload.worldBytes, `${run.payload.stem}.ZZT`)}>
            Download test copy (.ZZT)
          </Button>
        )}
        <Button variant="ghost" onClick={stop}>
          Back to editor
        </Button>
      </div>
    </div>
  )
}

/** Shown on the title screen when auto-P is off or keys cannot be injected (§17.2). */
function PressPPill() {
  const canInject = useStore((s) => s.playtest.capabilities?.canInjectKeys === true)
  const pressP = useStore((s) => s.playtest.pressP)
  if (canInject) {
    return (
      <button type="button" className={styles.pill} onClick={() => pressP()}>
        Press P to play
      </button>
    )
  }
  return (
    <div className={styles.pill} role="note">
      Click the game, then press P to play
    </div>
  )
}

/** First run only: "ZZT starts paused…" until the first key in the game (§17.2). */
function CoachChip() {
  const { show, keyPressed } = useStoreShallow((s) => ({
    show: s.playtest.step === 'playing' && !s.playtest.stopping && !s.prefs.onboarding.tipsSeen.includes(PAUSED_TIP_ID),
    keyPressed: s.playtest.gameKeyPressed,
  }))
  useEffect(() => {
    if (keyPressed) markTipSeen(PAUSED_TIP_ID)
  }, [keyPressed])
  if (!show || keyPressed) return null
  return (
    <div className={styles.coach} role="note">
      <span>ZZT starts paused. Press an arrow key to begin (you'll take one step).</span>
      <IconButton icon={<CloseIcon />} label="Dismiss tip" size="sm" onClick={() => markTipSeen(PAUSED_TIP_ID)} />
    </div>
  )
}

export interface EmulatorFrameProps {
  /** CSS size (device-integer scale of 640 × 350). */
  readonly width: number
  readonly height: number
}

export function EmulatorFrame({ width, height }: EmulatorFrameProps) {
  const host = usePlaytestHost()
  const hostRef = useRef<HTMLDivElement | null>(null)
  const { status, focusLost, step, stopping } = useStoreShallow((s) => ({
    status: s.playtest.status,
    focusLost: s.playtest.focusLost,
    step: s.playtest.step,
    stopping: s.playtest.stopping,
  }))

  useEffect(() => {
    const el = hostRef.current
    if (el === null) return
    return host.attach(el)
  }, [host])

  const failed = status === 'error'
  return (
    <div className={styles.frame} style={{ width, height }} data-testid="EmulatorFrame">
      <div ref={hostRef} className={styles.host} />
      {failed && <ErrorPanel />}
      {!failed && !stopping && focusLost && <FocusVeil onActivate={() => host.focusGame()} />}
      {!failed && !stopping && step === 'title' && <PressPPill />}
      {!failed && <CoachChip />}
    </div>
  )
}
