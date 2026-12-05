/**
 * Playtest pre-flight sheet (UI-SPEC §17.1): the test copy still has
 * Blockers after the automatic tidy-ups. "ZZT may crash during this test:
 * Board 3 is over 20,000 bytes." [Fix first] (default) [Play anyway]. Play
 * anyway is offered only when the copy can be built at all (core refuses
 * W-BC-1 / W-HDR-2 and invalid test options). Warnings never interrupt.
 *
 * Rendered by PlayWithDialog for a 'playWith' dialog whose props have
 * `mode: 'preflight'` (opened by playtest.start()).
 */

import { useRef } from 'react'
import type { PreflightDialogProps } from '../../state/slices/playtest'
import { appStore } from '../../state/store'
import type { CoreDiagnostic } from '../../state/types'
import { BlockerIcon, OctagonAlertIcon } from '../icons'
import { Button, Dialog } from '../primitives'
import styles from './PlayWithDialog.module.css'

const MAX_ROWS = 6

function where(d: CoreDiagnostic): string {
  const { board, x, y } = d.location
  const parts: string[] = []
  if (board !== undefined) parts.push(`Board ${board}`)
  if (x !== undefined && y !== undefined) parts.push(`(${x}, ${y})`)
  return parts.length > 0 ? parts.join(' ') : 'World'
}

/** "Fix first": show the Problems drawer and go to the first blocker on the board. */
export function fixFirst(blockers: readonly CoreDiagnostic[]): void {
  const view = appStore.getState().view
  view.openDrawer('problems')
  const first = blockers.find((d) => d.location.board !== undefined)
  if (first === undefined || first.location.board === undefined) return
  const { board, x, y } = first.location
  view.locate(x !== undefined && y !== undefined ? { boardIndex: board, x, y } : { boardIndex: board })
}

export interface PlaytestPreflightProps {
  readonly preflight: PreflightDialogProps
  readonly onClose: () => void
}

export function PlaytestPreflight({ preflight, onClose }: PlaytestPreflightProps) {
  const fixRef = useRef<HTMLButtonElement | null>(null)
  const { blockers, canPlayAnyway, kind, options } = preflight
  const shown = blockers.slice(0, MAX_ROWS)
  const more = blockers.length - shown.length
  const first = blockers[0]
  const summary =
    blockers.length === 1 && first !== undefined
      ? first.message
      : `${blockers.length} problems could make ZZT crash or misbehave during this test.`

  const onFix = (): void => {
    onClose()
    fixFirst(blockers)
  }
  const onPlayAnyway = (): void => {
    onClose()
    appStore.getState().playtest.start(kind, { options, allowBlocked: true })
  }

  return (
    <Dialog
      open
      onClose={onClose}
      role="alertdialog"
      position="top"
      width={480}
      icon={<OctagonAlertIcon className={styles.blockIcon} aria-hidden="true" />}
      title={canPlayAnyway ? 'ZZT may crash during this test' : "ZZT can't start this test"}
      description={summary}
      initialFocus={fixRef}
      footer={
        <>
          {canPlayAnyway ? (
            <Button variant="secondary" size="lg" onClick={onPlayAnyway}>
              Play anyway
            </Button>
          ) : (
            <Button variant="ghost" size="lg" onClick={onClose}>
              Cancel
            </Button>
          )}
          <Button ref={fixRef} variant="primary" size="lg" onClick={onFix}>
            Fix first
          </Button>
        </>
      }
    >
      <ul className={styles.blockers} aria-label="Blockers">
        {shown.map((d, i) => (
          <li key={`${d.rule}-${i}`} className={styles.blocker}>
            <BlockerIcon className={styles.blockIcon} size={14} aria-label="Blocker" />
            <span className={styles.blockerText}>
              <span>{d.message}</span>
              <span className={styles.blockerWhere}>{where(d)}</span>
            </span>
          </li>
        ))}
      </ul>
      {more > 0 && <p className={styles.caption}>…and {more} more in Problems.</p>}
      <p className={styles.caption}>
        {canPlayAnyway
          ? 'Play anyway runs a copy of your world, so the editor is safe even if ZZT crashes. Fix first opens Problems.'
          : 'Fix first opens Problems at the first one.'}
      </p>
    </Dialog>
  )
}
