/**
 * First run: the Welcome sheet (UI-SPEC §18.3). 560 w, modal, shown once
 * (prefs.onboarding.welcomeDone). Rendered by the shell's DialogHost for
 * dialog kind 'welcome' with `{ dialog, onClose }`.
 *
 * 1. Take the 5-minute tutorial (default) → creates MYFIRST and starts the tour.
 * 2. I've used ZZT or KevEdit → keymap preset (Modern / ZZT 3.2 / KevEdit with
 *    their differences) and experience level (Basic / Expert). Choosing ZZT 3.2
 *    also sets Placement prompts to Always and turns on "Open code after
 *    placing an object or scroll".
 * 3. Open a .ZZT file.
 * Link "Skip — just let me draw" (opens New world).
 */

import { useId, useRef, useState, type ChangeEvent, type FormEvent, type ReactElement } from 'react'
import { useCommandRegistry } from '../../../state/commands'
import { KEYMAP_PRESETS, keymapPresetInfo } from '../../../state/keymaps'
import { appStore, useStore } from '../../../state/store'
import type { DialogState, ExperienceLevel, KeymapPreset } from '../../../state/types'
import { BookIcon, FolderOpenIcon, KeyboardIcon } from '../../icons'
import { Button, Dialog, Kbd, Segmented, cx } from '../../primitives'
import { TUTORIAL_WORLD_NAME, startTourState, tutorialStore, updateOnboarding } from './tutorialStore'
import styles from './Onboarding.module.css'

/** World created for the tutorial (UI-SPEC §18.3). */
export { TUTORIAL_WORLD_NAME }

export interface WelcomeSheetProps {
  readonly dialog: DialogState
  readonly onClose: () => void
}

type Choice = 'tutorial' | 'veteran' | 'open'

function markWelcomeDone(): void {
  updateOnboarding(appStore, (o) => (o.welcomeDone ? o : { ...o, welcomeDone: true }))
}

export function WelcomeSheet({ onClose }: WelcomeSheetProps): ReactElement {
  const registry = useCommandRegistry()
  const keymap = useStore((s) => s.prefs.keymap)
  const experience = useStore((s) => s.prefs.experience)
  const [choice, setChoice] = useState<Choice>('tutorial')
  const [preset, setPreset] = useState<KeymapPreset>(keymap === 'modern' ? 'zzt' : keymap)
  const [level, setLevel] = useState<ExperienceLevel>(experience)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const firstRef = useRef<HTMLInputElement | null>(null)
  const name = useId()
  const presetName = useId()

  const close = (): void => {
    markWelcomeDone()
    onClose()
  }

  const runCommand = (id: string): boolean => registry.has(id) && registry.isEnabled(id) && registry.run(id, { source: 'button' })

  const startTutorial = (): void => {
    const s = appStore.getState()
    s.files.newWorld({ name: TUTORIAL_WORLD_NAME })
    tutorialStore.getState().reset()
    updateOnboarding(appStore, (o) => startTourState({ ...o, welcomeDone: true }))
    onClose()
  }

  const applyVeteran = (): void => {
    const s = appStore.getState()
    s.prefs.set('experience', level)
    s.prefs.set('keymap', preset)
    s.prefs.set('placementPrompts', keymapPresetInfo(preset).placementPrompts)
    // §21 Editing: "Open code after placing object/scroll" is on in the ZZT preset (F2 O opens ZZT's program editor).
    if (preset === 'zzt') s.prefs.set('openCodeAfterPlacing', true)
    close()
  }

  const onFile = (e: ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0]
    if (!file) return
    close()
    void appStore.getState().files.open(file)
  }

  const openFile = (): void => {
    markWelcomeDone()
    if (runCommand('file.open')) {
      onClose()
      return
    }
    fileRef.current?.click()
  }

  const skip = (): void => {
    close()
    runCommand('file.new')
  }

  const submit = (e?: FormEvent): void => {
    e?.preventDefault()
    if (choice === 'tutorial') startTutorial()
    else if (choice === 'veteran') applyVeteran()
    else openFile()
  }

  const primaryLabel = choice === 'tutorial' ? 'Start the tutorial' : choice === 'veteran' ? 'Use these keys' : 'Choose a file…'

  return (
    <Dialog
      open
      onClose={close}
      title="Make a world for the real ZZT"
      description="Everything you build here plays in the original ZZT 3.2, exactly as you see it."
      width={560}
      initialFocus={firstRef}
      footerStart={
        <button type="button" className={styles.link} onClick={skip}>
          Skip — just let me draw
        </button>
      }
      footer={
        <Button variant="primary" size="lg" onClick={() => submit()}>
          {primaryLabel}
        </Button>
      }
    >
      <form onSubmit={submit} className={styles.welcome}>
        <div role="radiogroup" aria-label="How do you want to start?" className={styles.choices}>
          <label className={cx(styles.choice, choice === 'tutorial' && styles.choiceOn)}>
            <input ref={firstRef} type="radio" name={name} value="tutorial" checked={choice === 'tutorial'} onChange={() => setChoice('tutorial')} className={styles.radio} />
            <span className={styles.choiceIcon} aria-hidden="true">
              <BookIcon size={20} />
            </span>
            <span className={styles.choiceText}>
              <span className={styles.choiceTitle}>Take the 5-minute tutorial</span>
              <span className={styles.choiceDesc}>Build a small world step by step: walls, treasure, someone who talks, then play it.</span>
            </span>
          </label>

          <label className={cx(styles.choice, choice === 'veteran' && styles.choiceOn)}>
            <input type="radio" name={name} value="veteran" checked={choice === 'veteran'} onChange={() => setChoice('veteran')} className={styles.radio} />
            <span className={styles.choiceIcon} aria-hidden="true">
              <KeyboardIcon size={20} />
            </span>
            <span className={styles.choiceText}>
              <span className={styles.choiceTitle}>I’ve used ZZT or KevEdit</span>
              <span className={styles.choiceDesc}>Pick the keys your fingers already know.</span>
            </span>
          </label>

          {choice === 'veteran' && (
            <div className={styles.veteran}>
              <div role="radiogroup" aria-label="Keyboard preset" className={styles.presets}>
                {KEYMAP_PRESETS.map((p) => (
                  <label key={p.id} className={cx(styles.preset, preset === p.id && styles.choiceOn)}>
                    <input type="radio" name={presetName} value={p.id} checked={preset === p.id} onChange={() => setPreset(p.id)} className={styles.radio} />
                    <span className={styles.choiceTitle}>{p.label}</span>
                    <ul className={styles.diffs}>
                      {p.differences.map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                    </ul>
                  </label>
                ))}
              </div>
              <div className={styles.levelRow}>
                <span id={`${presetName}-level`} className={styles.levelLabel}>
                  Experience
                </span>
                <Segmented<ExperienceLevel>
                  aria-labelledby={`${presetName}-level`}
                  value={level}
                  onChange={setLevel}
                  options={[
                    { value: 'basic', label: 'Basic', tooltip: 'Plain language; advanced fields tucked away.' },
                    { value: 'expert', label: 'Expert', tooltip: 'Raw fields, rule IDs, stat numbers and overrides.' },
                  ]}
                />
              </div>
              {preset === 'zzt' && <p className={styles.note}>ZZT 3.2 keys also turn on ZZT’s placement prompts (changeable in Settings).</p>}
              <p className={styles.footnote}>
                Esc never quits. Undo is <Kbd combo="Ctrl+Z" />. Press <Kbd>?</Kbd> for every key.
              </p>
            </div>
          )}

          <label className={cx(styles.choice, choice === 'open' && styles.choiceOn)}>
            <input type="radio" name={name} value="open" checked={choice === 'open'} onChange={() => setChoice('open')} className={styles.radio} />
            <span className={styles.choiceIcon} aria-hidden="true">
              <FolderOpenIcon size={20} />
            </span>
            <span className={styles.choiceText}>
              <span className={styles.choiceTitle}>Open a .ZZT file</span>
              <span className={styles.choiceDesc}>Edit an existing world. Bytes you don’t touch are saved back exactly as they were.</span>
            </span>
          </label>
        </div>
        <input ref={fileRef} type="file" accept=".zzt,.ZZT,.sav,.SAV" hidden onChange={onFile} data-testid="welcome-file" />
      </form>
    </Dialog>
  )
}
