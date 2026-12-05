/**
 * Playtest pre-flight (UI-SPEC §17.1): a 480 w sheet under the Play button
 * when the world has Blockers — "ZZT may crash during this test: Board 3 is
 * over 20,000 bytes." [Fix first] (default) [Play anyway]. Warnings never
 * interrupt. Blockers the test can't run with at all (W-BC-1; W-HDR-2 for the
 * world) get "ZZT can't start this test", what ZZT would do, and only [Fix first]. Playtest is a soft gate: the emulator is sandboxed and the test
 * runs on a copy.
 *
 * Two ways to use it:
 * - Uncontrolled (recommended): mount `<PreflightSheet />` once next to the
 *   Play button (give the button `data-play-button`, or pass `anchor`); then
 *   `guardPlaytest(getState, { kind, onPlay })` from any command shows it.
 * - Controlled: `open`, `blockers`, `onPlayAnyway`, `onClose`.
 */

import { useEffect, useRef } from 'react'
import { useStore as useVanillaStore } from 'zustand'
import { appStore } from '../../state/store'
import type { UiDiagnostic } from '../../state/types'
import { preflightStore } from '../../state/validation'
import type { PreflightKind } from '../../state/validation'
import { PlayIcon } from '../icons'
import { Button, Popover } from '../primitives'
import type { AnchorProp } from '../primitives'
import { locate, showInProblems } from './actions'
import { LevelIcon } from './LevelIcon'
import styles from './PreflightSheet.module.css'

const getState = appStore.getState

export interface PreflightSheetProps {
  /** The Play button. Default: the element with `data-play-button`, else the top centre of the window. */
  readonly anchor?: AnchorProp
  /** Controlled mode (omit to follow `guardPlaytest` requests). */
  readonly open?: boolean
  readonly blockers?: readonly UiDiagnostic[]
  readonly kind?: PreflightKind
  /** False hides "Play anyway" (ZZT can't start this test with these blockers). Default true. */
  readonly canPlayAnyway?: boolean
  readonly onPlayAnyway?: () => void
  readonly onClose?: () => void
}

const TEST_LABEL: Readonly<Record<PreflightKind, string>> = {
  board: 'The test of this board',
  world: 'The test of the world',
  cursor: 'The test from the cursor',
  with: 'The test with your settings',
}

/**
 * Why a test can't start, as the engine has it (rg-6). ZZT itself loads such a
 * world: WorldLoad (GAME.PAS) checks neither the board count nor the start
 * board. It is the editor that won't build the test copy, because of what ZZT
 * would then do.
 */
const CANT_START: Readonly<Record<string, string>> = {
  'W-HDR-2': "ZZT would open a starting board that doesn't exist and run garbage or crash",
  'W-BC-1': 'ZZT loads boards without checking the count, so the boards past its limit would overwrite its memory',
}

/** The sheet's note when "Play anyway" can't start the test. */
export function cantStartNote(blockers: readonly UiDiagnostic[], kind: PreflightKind): string {
  const one = blockers.length === 1
  const reason = blockers.find((d) => CANT_START[d.rule] !== undefined)
  const why = reason ? `: ${CANT_START[reason.rule]}` : ''
  return `${TEST_LABEL[kind]} can't run with ${one ? 'this problem' : 'these problems'}${why}. Fix ${one ? 'it' : 'them'} first.`
}

function defaultAnchor(): AnchorProp {
  const el = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('[data-play-button]') : null
  if (el) return el
  return {
    getBoundingClientRect: () => {
      const w = typeof window !== 'undefined' ? window.innerWidth : 1280
      return { x: w / 2, y: 44, width: 0, height: 0 }
    },
  }
}

export function PreflightSheet(props: PreflightSheetProps) {
  const controlled = props.open !== undefined
  const request = useVanillaStore(preflightStore, (s) => s.request)
  const fixRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (controlled) return
    return preflightStore.getState().mount()
  }, [controlled])

  const open = controlled ? props.open === true : request !== null
  const blockers = (controlled ? props.blockers : request?.blockers) ?? []
  const kind = (controlled ? props.kind : request?.kind) ?? 'board'
  const canPlayAnyway = (controlled ? props.canPlayAnyway : request?.canPlayAnyway) ?? true

  const close = (): void => {
    if (controlled) props.onClose?.()
    else preflightStore.getState().close()
  }
  const playAnyway = (): void => {
    if (controlled) {
      props.onClose?.()
      props.onPlayAnyway?.()
    } else preflightStore.getState().playAnyway()
  }
  const fixFirst = (): void => {
    close()
    const first = blockers[0]
    if (!first) return
    showInProblems(getState, first, { expand: true })
    locate(getState, first)
  }

  if (!open || blockers.length === 0) return null
  const first = blockers[0]
  const more = blockers.length - 1

  return (
    <Popover
      open
      onClose={close}
      anchor={props.anchor ?? defaultAnchor()}
      placement="bottom-end"
      width={480}
      title={canPlayAnyway ? 'ZZT may crash during this test' : "ZZT can't start this test"}
      initialFocus={fixRef}
      className={styles.sheet}
    >
      <p className={styles.lead}>
        <LevelIcon level="blocker" />
        <span>
          {first.title}
          {more > 0 ? ` And ${more} more ${more === 1 ? 'problem' : 'problems'}.` : ''}
        </span>
      </p>
      {more > 0 && (
        <ul className={styles.list} aria-label="Other problems">
          {blockers.slice(1, 4).map((d) => (
            <li key={d.id} className={styles.item}>
              <LevelIcon level={d.level} />
              <span>{d.title}</span>
            </li>
          ))}
        </ul>
      )}
      <p className={styles.note}>
        {canPlayAnyway
          ? `Only saving the .ZZT file is blocked. ${TEST_LABEL[kind]} runs on a copy; your world isn't changed.`
          : cantStartNote(blockers, kind)}
      </p>
      <div className={styles.footer}>
        {canPlayAnyway && (
          <Button icon={<PlayIcon aria-hidden />} onClick={playAnyway}>
            Play anyway
          </Button>
        )}
        <Button ref={fixRef} variant="primary" onClick={fixFirst}>
          Fix first
        </Button>
      </div>
    </Popover>
  )
}
