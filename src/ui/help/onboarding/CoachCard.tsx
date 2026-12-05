/**
 * Tutorial coach card (UI-SPEC §18.4): bottom-left of the canvas well, 16 px
 * inset, 340 w, radius 8, E3. Caption "Step 2 of 6", title, body, an
 * instruction line with keycaps, [Show me] [Skip step], a 4 px progress bar,
 * minimise to a pill "Tutorial 2/6 ▸", and "Skip tutorial" always visible.
 * Also renders the finish card ("You made a ZZT world!").
 */

import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react'
import { useCommandRegistry } from '../../../state/commands'
import { appStore, useStore } from '../../../state/store'
import { scopeProps } from '../../input'
import { CheckIcon, ChevronRightIcon, MinimizeIcon } from '../../icons'
import { Button, IconButton, Kbd, cx } from '../../primitives'
import { CommandKeys } from '../CommandKeys'
import { finishStepNow } from './engine'
import { useReducedMotion, useTutorialUi, useWellAnchor } from './hooks'
import { BONUS_STEP_INDEX, FINISH_STEP, TOUR_LENGTH, stepAt } from './steps'
import type { InstructionPart } from './steps'
import { bonusState, endTourState, tutorialStore, updateOnboarding } from './tutorialStore'
import styles from './Onboarding.module.css'

const INSET = 16

function Instruction({ parts }: { parts: readonly InstructionPart[] }): ReactElement {
  const registry = useCommandRegistry()
  return (
    <p className={styles.instruction} data-tour="coach-keys">
      {parts.map((p, i) => {
        if (typeof p === 'string') return <span key={i}>{p}</span>
        if ('key' in p) return <Kbd key={i} combo={p.key} />
        if (registry.has(p.command) && registry.keysFor(p.command, appStore.getState().prefs.keymap).length > 0) {
          return <CommandKeys key={i} id={p.command} max={1} />
        }
        return <Kbd key={i} combo={p.fallback} />
      })}
    </p>
  )
}

async function openDemoWorld(): Promise<void> {
  const s = appStore.getState()
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}samples/DEMO.ZZT`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = new Uint8Array(await res.arrayBuffer())
    await s.files.open({ name: 'DEMO.ZZT', data })
  } catch {
    s.view.toast({ kind: 'error', message: 'Couldn’t load the demo world. Check your connection and try again.' })
  }
}

export function CoachCard(): ReactElement | null {
  const step = useStore((s) => s.prefs.onboarding.tourStep)
  const screen = useStore((s) => s.view.screen)
  const playing = useStore((s) => s.playtest.status !== 'idle')
  const openHelp = useStore((s) => s.view.openHelp)
  const minimised = useTutorialUi((s) => s.minimised)
  const stalled = useTutorialUi((s) => s.stalled)
  const doneStep = useTutorialUi((s) => s.doneStep)
  const reduced = useReducedMotion()
  const visible = step !== null && screen === 'editor' && !playing
  const anchor = useWellAnchor(visible)
  const [announce, setAnnounce] = useState('')
  const lastStep = useRef<number | null>(null)

  useEffect(() => {
    if (step === lastStep.current) return
    lastStep.current = step
    const def = step === null ? null : stepAt(step)
    if (def) setAnnounce(step === BONUS_STEP_INDEX ? `Bonus step: ${def.title}` : `Tutorial step ${(step ?? 0) + 1} of ${TOUR_LENGTH}: ${def.title}`)
    else if (step === FINISH_STEP) setAnnounce('Tutorial complete. You made a ZZT world!')
  }, [step])

  useEffect(() => {
    if (doneStep === null) return
    const def = stepAt(doneStep)
    if (def) setAnnounce(`Done: ${def.title}`)
  }, [doneStep])

  if (!visible || step === null) return null
  const pos: CSSProperties = { left: anchor.left + INSET, bottom: anchor.bottom + INSET }
  const ui = tutorialStore.getState()
  const live = (
    <p className="zgc-sr-only" aria-live="polite">
      {announce}
    </p>
  )

  const skipTutorial = (): void => {
    ui.reset()
    updateOnboarding(appStore, endTourState)
  }

  if (minimised) {
    const label = step === FINISH_STEP ? 'Tutorial done' : step === BONUS_STEP_INDEX ? 'Tutorial bonus' : `Tutorial ${step + 1}/${TOUR_LENGTH}`
    return (
      <div className={styles.pillWrap} style={pos} {...scopeProps('global')}>
        <button type="button" className={styles.pill} onClick={() => ui.setMinimised(false)} aria-label={`${label}: show the tutorial card`}>
          {label}
          <ChevronRightIcon size={14} aria-hidden="true" />
        </button>
        {live}
      </div>
    )
  }

  if (step === FINISH_STEP) {
    return (
      <section className={cx(styles.card, styles.finish, !reduced && styles.enter)} style={pos} aria-label="Tutorial" {...scopeProps('global')}>
        <div className={styles.cardTop}>
          <span className={styles.caption}>Tutorial complete</span>
          <IconButton icon={<MinimizeIcon />} label="Minimise tutorial" size="sm" onClick={() => ui.setMinimised(true)} />
        </div>
        <h2 className={styles.title}>You made a ZZT world!</h2>
        <p className={styles.body}>It plays in the real ZZT 3.2 exactly as you built it. Where to next?</p>
        <ul className={styles.finishLinks}>
          <li>
            <button type="button" className={styles.link} onClick={() => openHelp('oop:tutorial')}>
              ZZT-OOP tutorial
            </button>
          </li>
          <li>
            <button type="button" className={styles.link} onClick={() => void openDemoWorld()}>
              Explore the demo world
            </button>
          </li>
          <li>
            <button type="button" className={styles.link} onClick={() => openHelp('keys')}>
              Keyboard shortcuts
            </button>
          </li>
          <li>
            <button type="button" className={styles.link} onClick={() => updateOnboarding(appStore, bonusState)}>
              Bonus: a second room
            </button>
          </li>
        </ul>
        <div className={styles.actions}>
          <span />
          <Button variant="primary" onClick={skipTutorial}>
            Keep building
          </Button>
        </div>
        {live}
      </section>
    )
  }

  const def = stepAt(step)
  if (!def) return null
  const isBonus = step === BONUS_STEP_INDEX
  const done = doneStep === step
  const progress = isBonus ? 1 : (step + (done ? 1 : 0)) / TOUR_LENGTH
  const caption = isBonus ? 'Bonus' : `Step ${step + 1} of ${TOUR_LENGTH}`

  return (
    <section
      key={step}
      className={cx(styles.card, !reduced && styles.enter, stalled && !reduced && styles.stalled, stalled && styles.stalledStatic, done && styles.done)}
      style={pos}
      aria-label="Tutorial"
      {...scopeProps('global')}
    >
      <div className={styles.cardTop}>
        <span className={styles.caption}>{caption}</span>
        <IconButton icon={<MinimizeIcon />} label="Minimise tutorial" size="sm" onClick={() => ui.setMinimised(true)} />
      </div>
      <h2 className={styles.title}>
        <span className={cx(styles.check, done && styles.checkOn, done && !reduced && styles.checkPop)} aria-hidden="true">
          {done && <CheckIcon size={12} />}
        </span>
        <span className={cx(styles.titleText, done && styles.struck, done && !reduced && styles.strikeAnim)}>{def.title}</span>
      </h2>
      <p className={styles.body}>{def.body}</p>
      <Instruction parts={def.instruction} />
      <div className={styles.actions}>
        <button type="button" className={styles.link} onClick={skipTutorial}>
          Skip tutorial
        </button>
        <div className={styles.buttons}>
          {def.manual ? (
            <Button variant="primary" size="sm" onClick={() => finishStepNow(appStore, tutorialStore, step, false)}>
              Next
            </Button>
          ) : (
            <>
              <Button size="sm" variant={stalled ? 'primary' : 'secondary'} onClick={() => ui.startShowMe(def.targets)} disabled={done}>
                Show me
              </Button>
              <Button size="sm" variant="ghost" onClick={() => finishStepNow(appStore, tutorialStore, step, true)} disabled={done}>
                {isBonus ? 'Skip' : 'Skip step'}
              </Button>
            </>
          )}
        </div>
      </div>
      <div className={styles.progress} role="progressbar" aria-label="Tutorial progress" aria-valuemin={0} aria-valuemax={TOUR_LENGTH} aria-valuenow={isBonus ? TOUR_LENGTH : step + (done ? 1 : 0)}>
        <div className={styles.progressFill} style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
      {live}
    </section>
  )
}
