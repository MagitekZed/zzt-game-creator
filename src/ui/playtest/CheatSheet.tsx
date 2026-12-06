/**
 * Cheat sheet (UI-SPEC §17.3; right, 300 w): ZZT's in-game keys and the
 * `?` debug prompt commands from src/playtest/keys.ts, each debug command
 * with a [Type it] button (injects ?, the command and Enter one key at a
 * time, with a progress underline), plus "Good to know" and this run's
 * notes from the test-copy builder.
 */

import { useId, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { PAUSED_NOTE } from '../../core/playtest'
import { DEBUG_PROMPT_WIDTH, ZZT_DEBUG_COMMANDS, ZZT_KEY_HELP } from '../../playtest/keys'
import type { ZztDebugCommandHelp, ZztKeyContext, ZztKeyHelp } from '../../playtest/keys'
import { useStore, useStoreShallow } from '../../state/store'
import { InfoIcon } from '../icons'
import { Button, Input, Kbd, Tooltip, cx } from '../primitives'
import { keyCaption } from './model'
import styles from './CheatSheet.module.css'

const KEY_SECTIONS: ReadonlyArray<{ context: ZztKeyContext; title: string }> = [
  { context: 'play', title: 'Playing' },
  { context: 'paused', title: 'While paused' },
  { context: 'prompt', title: 'Yes / no questions' },
]

/** Debug rows shown as fixed commands; +FLAG / -FLAG get the flag field instead. */
const FIXED_DEBUG = ZZT_DEBUG_COMMANDS.filter((c) => c.command !== '+FLAG' && c.command !== '-FLAG')
const FLAG_HELP = ZZT_DEBUG_COMMANDS.find((c) => c.command === '+FLAG')

function Note({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip content={children} side="left">
      <button type="button" className={styles.noteButton} aria-label={`About ${label}`}>
        <InfoIcon size={14} aria-hidden="true" />
      </button>
    </Tooltip>
  )
}

function KeyRow({ entry }: { entry: ZztKeyHelp }) {
  const cap = keyCaption(entry.keys)
  return (
    <li className={styles.keyRow}>
      <span className={styles.keys}>
        {cap.chords.map((chord, i) => (
          <span key={i} className={styles.chord}>
            {i > 0 && <span className={styles.or}>or</span>}
            <Kbd keys={chord} />
          </span>
        ))}
        {cap.extra !== undefined && <span className={styles.extra}>{cap.extra}</span>}
      </span>
      <span className={styles.action}>{entry.action}</span>
      {entry.note !== undefined && <Note label={entry.action}>{entry.note}</Note>}
    </li>
  )
}

interface TypeItState {
  readonly disabledReason: string | null
  readonly activeText: string | null
  readonly progress: number
}

function useTypeIt(): TypeItState {
  return useStoreShallow((s) => {
    const pt = s.playtest
    const cheat = pt.cheat
    let disabledReason: string | null = null
    if (pt.status === 'error' || pt.stopping || pt.run === null) disabledReason = 'The game is not running.'
    // ZZT is back on its title screen (the game ended, r3-3).
    else if (pt.gameState === 'title') disabledReason = 'The game is on the title screen: press P to play.'
    else if (pt.step !== 'playing') disabledReason = 'Works once the game is playing.'
    // Before the busy check: the '?' prompt that Type it opens itself reads as 'busy'.
    else if (cheat !== null) disabledReason = `Typing ${cheat.text}…`
    // A sidebar prompt ("End this game?", a save name) or a window is open: typed keys would answer it (r3-4).
    else if (pt.gameState === 'busy') disabledReason = 'ZZT is asking a question or showing a window: finish it in the game first.'
    // The screen-read paused state when known (P, passages and zaps pause again), else the first direction key.
    else if (pt.gamePaused ?? !pt.gameKeyPressed) disabledReason = 'ZZT is paused: press an arrow key in the game first.'
    return {
      disabledReason,
      activeText: cheat?.text ?? null,
      progress: cheat !== null && cheat.total > 0 ? cheat.delivered / cheat.total : 0,
    }
  })
}

function TypeItButton({ text, state, label }: { text: string; state: TypeItState; label?: string }) {
  const inject = useStore((s) => s.playtest.injectCheat)
  const canInject = useStore((s) => s.playtest.capabilities?.canInjectKeys !== false)
  const active = state.activeText === text
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={active}
      disabled={state.disabledReason !== null && !active}
      disabledReason={state.disabledReason ?? undefined}
      aria-label={`${label ?? 'Type it'}: ${text}`}
      title={canInject ? undefined : 'Copies the command; type it in the game yourself'}
      onClick={() => inject(text)}
    >
      {label ?? 'Type it'}
    </Button>
  )
}

function ProgressLine({ value }: { value: number }) {
  return (
    <span className={styles.progress} aria-hidden="true">
      <span className={styles.progressFill} style={{ width: `${Math.round(value * 100)}%` }} />
    </span>
  )
}

function DebugRow({ entry, state }: { entry: ZztDebugCommandHelp; state: TypeItState }) {
  const active = state.activeText === entry.command
  return (
    <li className={cx(styles.debugRow, active && styles.active)}>
      <code className={styles.command}>{entry.command}</code>
      <span className={styles.effect}>{entry.effect}</span>
      {entry.note !== undefined && <Note label={entry.command}>{entry.note}</Note>}
      <TypeItButton text={entry.command} state={state} />
      {active && <ProgressLine value={state.progress} />}
    </li>
  )
}

/** +NAME / -NAME: set or clear a flag typed by the author (11-character prompt). */
function FlagRow({ state }: { state: TypeItState }) {
  const [name, setName] = useState('')
  const inject = useStore((s) => s.playtest.injectCheat)
  const fieldId = useId()
  const max = DEBUG_PROMPT_WIDTH - 1
  const clean = name.trim().toUpperCase()
  const valid = /^[A-Z0-9:_]+$/.test(clean) && !/^[0-9]/.test(clean)
  const error = clean !== '' && !valid ? 'Use A–Z, 0–9, ":" or "_", not starting with a digit.' : undefined
  const active = state.activeText !== null && state.activeText.slice(1) === clean && /^[+-]/.test(state.activeText)
  const reason = state.disabledReason ?? (!valid ? 'Type a flag name first.' : null)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (reason === null) inject(`+${clean}`)
  }
  return (
    <li className={cx(styles.flagRow, active && styles.active)}>
      <form className={styles.flagForm} onSubmit={submit}>
        <Input
          id={fieldId}
          label="Set or clear a flag"
          mono
          size="md"
          value={name}
          maxLength={max}
          placeholder="NAME"
          error={error}
          hint={FLAG_HELP?.note}
          onChange={(e) => setName(e.target.value.toUpperCase())}
          autoComplete="off"
          spellCheck={false}
        />
        <div className={styles.flagButtons}>
          <Button
            size="sm"
            type="submit"
            disabled={reason !== null}
            disabledReason={reason ?? undefined}
            aria-label={`Set flag ${clean || 'NAME'} (types +${clean || 'NAME'})`}
          >
            Set (+)
          </Button>
          <Button
            size="sm"
            disabled={reason !== null}
            disabledReason={reason ?? undefined}
            aria-label={`Clear flag ${clean || 'NAME'} (types -${clean || 'NAME'})`}
            onClick={() => {
              if (reason === null) inject(`-${clean}`)
            }}
          >
            Clear (−)
          </Button>
        </div>
      </form>
      {active && <ProgressLine value={state.progress} />}
    </li>
  )
}

const GOOD_TO_KNOW: readonly string[] = [
  PAUSED_NOTE,
  'Restart (F5) starts this test again from the beginning, in a fresh ZZT.',
  'Boards remember what happened on them until the game restarts.',
  "Walking off an edge into the next board doesn't pause; going through a passage does.",
  "The test copy is named ZGCTEST.ZZT. Games you save (S) live only in this test; you can download them when you go back to the editor.",
]

export function CheatSheet() {
  const state = useTypeIt()
  const { notes, warning, canInject } = useStoreShallow((s) => ({
    notes: s.playtest.run?.notes,
    warning: s.playtest.warning,
    canInject: s.playtest.capabilities?.canInjectKeys !== false,
  }))
  const runNotes = (notes ?? []).filter((n) => n !== PAUSED_NOTE)
  return (
    <aside className={styles.sheet} aria-label="Cheat sheet" data-testid="CheatSheet">
      <section className={styles.section} aria-labelledby="zgc-pt-keys">
        <h2 id="zgc-pt-keys" className={styles.heading}>
          Keys
        </h2>
        {KEY_SECTIONS.map(({ context, title }) => (
          <div key={context} className={styles.group}>
            <h3 className={styles.subheading}>{title}</h3>
            <ul className={styles.list}>
              {ZZT_KEY_HELP.filter((k) => k.context === context).map((k) => (
                <KeyRow key={`${k.context}-${k.keys}-${k.action}`} entry={k} />
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section className={styles.section} aria-labelledby="zgc-pt-debug">
        <h2 id="zgc-pt-debug" className={styles.heading}>
          Debug prompt
        </h2>
        <p className={styles.caption}>
          In the game press <Kbd>?</Kbd>, type a command ({DEBUG_PROMPT_WIDTH} characters at most) and press <Kbd>Enter</Kbd>. It works
          while you play, not while ZZT is paused.{' '}
          {canInject ? 'Type it does this for you.' : 'This emulator cannot type for you: the button copies the command.'}
        </p>
        <ul className={styles.list}>
          {FIXED_DEBUG.map((c) => (
            <DebugRow key={c.command} entry={c} state={state} />
          ))}
          <FlagRow state={state} />
        </ul>
      </section>

      {(runNotes.length > 0 || warning !== null) && (
        <section className={styles.section} aria-labelledby="zgc-pt-notes">
          <h2 id="zgc-pt-notes" className={styles.heading}>
            About this test
          </h2>
          <ul className={styles.bullets}>
            {warning !== null && <li className={styles.warning}>{warning}</li>}
            {runNotes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </section>
      )}

      <section className={styles.section} aria-labelledby="zgc-pt-know">
        <h2 id="zgc-pt-know" className={styles.heading}>
          Good to know
        </h2>
        <ul className={styles.bullets}>
          {GOOD_TO_KNOW.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </section>
    </aside>
  )
}
