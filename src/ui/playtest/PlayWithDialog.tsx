/**
 * Play with… (UI-SPEC §17.4, dialog 480 w): where play starts (World start ·
 * This board · Cursor (x, y)), starting inventory overrides (blank = the
 * world's value), the 7 keys, flags (the world's flags + free entry, at most
 * 10), and run options (auto-press P after 600–3000 ms, hide ZZT's built-in
 * editor, blink, volume, remember per world). "Only for this test. Your
 * world isn't changed." [Play] (Enter).
 *
 * WP1's DialogHost renders this for `view.dialogs` of kind 'playWith' with
 * `{ dialog, onClose }`. The same kind carries the playtest pre-flight sheet
 * (`dialog.props.mode === 'preflight'`, opened by playtest.start()).
 */

import { useId, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { KEY_NAMES, MAX_FLAG } from '../../core/model'
import { MAX_P_DELAY_MS, MIN_P_DELAY_MS, effectivePlaytestOptions } from '../../state/slices/playtest'
import type { PlayWithDialogProps as PlayWithProps, PlaytestKind, PreflightDialogProps } from '../../state/slices/playtest'
import { appStore } from '../../state/store'
import type { DialogState, PlaytestOptions, PlaytestOverrides } from '../../state/types'
import { PlayIcon, PlusIcon } from '../icons'
import { Button, Dialog, Glyph, Input, NumberField, Segmented, Switch, cx } from '../primitives'
import type { SegmentedOption } from '../primitives'
import { checkFlagName, cursorStartInfo, parseCount, presetFlags, worldFlagNames } from './model'
import { PlaytestPreflight } from './PlaytestPreflight'
import styles from './PlayWithDialog.module.css'

export interface PlayWithDialogProps {
  readonly dialog: DialogState
  readonly onClose: () => void
}

const COUNT_FIELDS = [
  { key: 'health', label: 'Health' },
  { key: 'ammo', label: 'Ammo' },
  { key: 'gems', label: 'Gems' },
  { key: 'torches', label: 'Torches' },
  { key: 'score', label: 'Score' },
] as const

type CountKey = (typeof COUNT_FIELDS)[number]['key']

/** ZZT's key glyph (CP437 12, ♀) in the key's colour (Blue 9 … White 15) on black. */
const KEY_CHAR = 12
const keyAttr = (i: number): number => 0x09 + i

function countText(v: number | undefined): string {
  return v === undefined ? '' : String(v)
}

function isPreflight(p: Readonly<Record<string, unknown>> | undefined): boolean {
  return p !== undefined && p.mode === 'preflight' && Array.isArray(p.blockers)
}

export function PlayWithDialog({ dialog, onClose }: PlayWithDialogProps) {
  const props = dialog.props
  if (isPreflight(props)) return <PlaytestPreflight preflight={props as unknown as PreflightDialogProps} onClose={onClose} />
  const setup = (props ?? {}) as PlayWithProps
  return <PlayWithSetup initialKind={setup.kind ?? 'board'} onClose={onClose} />
}

interface SetupProps {
  readonly initialKind: PlaytestKind
  readonly onClose: () => void
}

function PlayWithSetup({ initialKind, onClose }: SetupProps) {
  // A modal dialog: the document cannot change while it is open, so read it once.
  const [ctx] = useState(() => {
    const s = appStore.getState()
    return {
      world: s.doc.world,
      options: effectivePlaytestOptions(s),
      cursor: cursorStartInfo(s),
      worldFlags: worldFlagNames(s.doc.world),
      preset: presetFlags(s.doc.world),
    }
  })
  const { world, options: o, cursor } = ctx
  const formId = useId()
  const flagFieldId = useId()
  const formRef = useRef<HTMLFormElement | null>(null)

  const [kind, setKind] = useState<PlaytestKind>(initialKind === 'cursor' && cursor.onPlayer ? 'board' : initialKind)
  const [counts, setCounts] = useState<Record<CountKey, string>>({
    health: countText(o.overrides.health),
    ammo: countText(o.overrides.ammo),
    gems: countText(o.overrides.gems),
    torches: countText(o.overrides.torches),
    score: countText(o.overrides.score),
  })
  const [keys, setKeys] = useState<boolean[] | null>(o.overrides.keys ? [...o.overrides.keys] : null)
  const [flags, setFlags] = useState<string[] | null>(o.overrides.flags ? [...o.overrides.flags] : null)
  const [flagEntry, setFlagEntry] = useState('')
  const [flagError, setFlagError] = useState<string | undefined>(undefined)
  const [autoP, setAutoP] = useState(o.autoP)
  const [delayMs, setDelayMs] = useState(Math.min(MAX_P_DELAY_MS, Math.max(MIN_P_DELAY_MS, o.delayMs)))
  const [hideEditor, setHideEditor] = useState(o.hideEditor)
  const [blink, setBlink] = useState(o.blink)
  const [volume, setVolume] = useState(o.volume)
  const [remember, setRemember] = useState(o.remember)

  const parsed = Object.fromEntries(COUNT_FIELDS.map((f) => [f.key, parseCount(counts[f.key])])) as Record<CountKey, ReturnType<typeof parseCount>>
  const worldKeys = world.info.keys.map((k) => k !== 0)
  const heldKeys = keys ?? worldKeys
  const selectedFlags = flags ?? ctx.preset
  const flagChoices = [...new Set([...ctx.worldFlags, ...selectedFlags])].sort()
  const customised = keys !== null || flags !== null || COUNT_FIELDS.some((f) => counts[f.key].trim() !== '')

  const startOptions: SegmentedOption<PlaytestKind>[] = [
    { value: 'world', label: 'World start', tooltip: `Board ${world.info.currentBoard}, as a player starts` },
    { value: 'board', label: 'This board' },
    {
      value: 'cursor',
      label: `Cursor (${cursor.x}, ${cursor.y})`,
      disabled: cursor.onPlayer,
      tooltip: cursor.onPlayer ? 'The cursor is on the player.' : (cursor.warning ?? 'The player starts at the keyboard cursor.'),
    },
  ]

  const toggleKey = (i: number): void => {
    const next = [...heldKeys]
    next[i] = !next[i]
    setKeys(next)
  }

  const toggleFlag = (flag: string): void => {
    setFlagError(undefined)
    if (selectedFlags.includes(flag)) {
      setFlags(selectedFlags.filter((f) => f !== flag))
      return
    }
    if (selectedFlags.length >= MAX_FLAG) {
      setFlagError(`ZZT holds ${MAX_FLAG} flags at once. Turn one off first.`)
      return
    }
    setFlags([...selectedFlags, flag])
  }

  const addFlag = (): void => {
    const r = checkFlagName(world, flagEntry)
    if (!r.ok) {
      setFlagError(r.error)
      return
    }
    if (!selectedFlags.includes(r.flag)) {
      if (selectedFlags.length >= MAX_FLAG) {
        setFlagError(`ZZT holds ${MAX_FLAG} flags at once. Turn one off first.`)
        return
      }
      setFlags([...selectedFlags, r.flag])
    }
    setFlagEntry('')
    setFlagError(undefined)
  }

  const resetOverrides = (): void => {
    setCounts({ health: '', ammo: '', gems: '', torches: '', score: '' })
    setKeys(null)
    setFlags(null)
    setFlagError(undefined)
  }

  const submit = (e: FormEvent): void => {
    e.preventDefault()
    const bad = COUNT_FIELDS.find((f) => !parsed[f.key].ok)
    if (bad !== undefined) {
      formRef.current?.querySelector<HTMLInputElement>(`[name="${bad.key}"]`)?.focus()
      return
    }
    const value = (k: CountKey): number | undefined => {
      const r = parsed[k]
      return r.ok ? r.value : undefined
    }
    const overrides: PlaytestOverrides = {
      ...(value('health') !== undefined ? { health: value('health') } : {}),
      ...(value('ammo') !== undefined ? { ammo: value('ammo') } : {}),
      ...(value('gems') !== undefined ? { gems: value('gems') } : {}),
      ...(value('torches') !== undefined ? { torches: value('torches') } : {}),
      ...(value('score') !== undefined ? { score: value('score') } : {}),
      ...(keys !== null ? { keys } : {}),
      ...(flags !== null ? { flags } : {}),
    }
    const options: PlaytestOptions = { autoP, delayMs, hideEditor, blink, volume, remember, overrides }
    onClose()
    const pt = appStore.getState().playtest
    pt.setOptions(options)
    pt.start(kind, { options, from: 'playWith' })
  }

  const worldValue = (k: CountKey): string => String(world.info[k])

  return (
    <Dialog
      open
      onClose={onClose}
      width={480}
      title="Play with…"
      description="Only for this test. Your world isn't changed."
      footerStart={
        customised ? (
          <Button variant="ghost" size="lg" onClick={resetOverrides}>
            Use world values
          </Button>
        ) : undefined
      }
      footer={
        <>
          <Button variant="ghost" size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" size="lg" type="submit" form={formId} icon={<PlayIcon />}>
            Play
          </Button>
        </>
      }
    >
      <form id={formId} ref={formRef} className={styles.form} onSubmit={submit} noValidate>
        <fieldset className={styles.group}>
          <legend className={styles.legend}>Start</legend>
          <Segmented<PlaytestKind> aria-label="Where play starts" fullWidth value={kind} options={startOptions} onChange={setKind} />
          {kind === 'cursor' && cursor.warning !== null && <p className={styles.caption}>{cursor.warning}</p>}
        </fieldset>

        <fieldset className={styles.group}>
          <legend className={styles.legend}>Starting inventory</legend>
          <p className={styles.caption}>Blank = the world's value.</p>
          <div className={styles.counts}>
            {COUNT_FIELDS.map((f) => {
              const r = parsed[f.key]
              return (
                <Input
                  key={f.key}
                  name={f.key}
                  label={f.label}
                  size="lg"
                  inputMode="numeric"
                  mono
                  alignEnd
                  autoComplete="off"
                  placeholder={worldValue(f.key)}
                  value={counts[f.key]}
                  error={r.ok ? undefined : r.error}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setCounts((c) => ({ ...c, [f.key]: e.target.value }))}
                />
              )
            })}
          </div>
        </fieldset>

        <fieldset className={styles.group}>
          <legend className={styles.legend}>Keys</legend>
          <div className={styles.chips}>
            {KEY_NAMES.map((name, i) => (
              <button
                key={name}
                type="button"
                className={cx(styles.chip, heldKeys[i] && styles.on)}
                aria-pressed={heldKeys[i]}
                onClick={() => toggleKey(i)}
              >
                <Glyph char={KEY_CHAR} attr={keyAttr(i)} />
                {name}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className={styles.group}>
          <legend className={styles.legend}>
            Flags <span className={styles.count}>{selectedFlags.length} / {MAX_FLAG}</span>
          </legend>
          {flagChoices.length > 0 ? (
            <div className={styles.chips}>
              {flagChoices.map((f) => (
                <button
                  key={f}
                  type="button"
                  className={cx(styles.chip, styles.mono, selectedFlags.includes(f) && styles.on)}
                  aria-pressed={selectedFlags.includes(f)}
                  onClick={() => toggleFlag(f)}
                >
                  {f}
                </button>
              ))}
            </div>
          ) : (
            <p className={styles.caption}>This world doesn't use any flags yet.</p>
          )}
          <div className={styles.flagEntry}>
            <Input
              id={flagFieldId}
              label="Add a flag"
              mono
              size="lg"
              value={flagEntry}
              maxLength={20}
              placeholder="NAME"
              autoComplete="off"
              spellCheck={false}
              error={flagError}
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                setFlagEntry(e.target.value.toUpperCase())
                setFlagError(undefined)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addFlag()
                }
              }}
            />
            <Button size="lg" icon={<PlusIcon />} onClick={addFlag} disabled={flagEntry.trim() === ''}>
              Add
            </Button>
          </div>
        </fieldset>

        <fieldset className={styles.group}>
          <legend className={styles.legend}>Options</legend>
          <div className={styles.inline}>
            <Switch checked={autoP} onChange={setAutoP} label="Auto-press P after" description="ZZT starts on its title screen; P starts play." />
            <NumberField
              aria-label="Delay before pressing P"
              value={delayMs}
              onChange={setDelayMs}
              min={MIN_P_DELAY_MS}
              max={MAX_P_DELAY_MS}
              step={100}
              largeStep={500}
              suffix="ms"
              disabled={!autoP}
              className={styles.delay}
            />
          </div>
          <Switch
            checked={hideEditor}
            onChange={setHideEditor}
            label="Hide ZZT's built-in editor"
            description="ZZT's title screen won't offer E (edit) during the test."
          />
          <Switch checked={blink} onChange={setBlink} label="Blink" description="Blinking colours blink as on a real PC; off shows them steady." />
          <label className={styles.volume}>
            <span className={styles.volumeLabel}>Volume</span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(volume * 100)}
              aria-valuetext={`${Math.round(volume * 100)}%`}
              onChange={(e) => setVolume(Number(e.target.value) / 100)}
            />
            <span className={styles.volumeValue}>{Math.round(volume * 100)}%</span>
          </label>
          <Switch
            checked={remember}
            onChange={setRemember}
            label="Remember these"
            description="Later tests of this world (Ctrl+Enter too) start the same way. Kept in this browser, never in the .ZZT."
          />
        </fieldset>
      </form>
    </Dialog>
  )
}
