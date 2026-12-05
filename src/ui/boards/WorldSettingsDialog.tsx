/**
 * World settings (UI-SPEC §12): dialog 720×560 with a 160 px left nav —
 * General (name = file name, starting board, save mode), Starting inventory
 * (health, ammo, gems, torches, score, 7 keys), Flags (10 slots + flags the
 * code uses) and Advanced (Expert: torch/energizer at start, SECRET, memory
 * target, risky exports). Save = one undo step "Edit world settings".
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode, RefObject } from 'react'
import { KEY_NAMES, MAX_FLAG } from '../../core/model'
import { estimateMemory, MEMORY_PROFILES } from '../../core/validate'
import { commandRegistry } from '../../state/commands'
import { selectIsExpert } from '../../state/selectors'
import { getState, useStore } from '../../state/store'
import type { DialogState } from '../../state/types'
import { Button, ConfirmDialog, Dialog, Glyph, Input, Meter, NumberField, Segmented, Switch, cx } from '../primitives'
import { BoardSelect } from './BoardSelect'
import { boardLabel, filterFlag, filterWorldName, formatBytes } from './names'
import {
  INT16_MAX,
  INT16_MIN,
  PROFILE_IDS,
  applyDraft,
  checkDraft,
  distinctFlagCount,
  draftFromWorld,
  draftsEqual,
  flagUsage,
} from './worldSettings'
import type { FlagUse, InventoryField, WorldDraft } from './worldSettings'
import styles from './WorldSettingsDialog.module.css'

export type WorldSettingsSection = 'general' | 'inventory' | 'flags' | 'advanced'

export interface WorldSettingsDialogProps {
  readonly dialog: DialogState
  readonly onClose: () => void
}

const SECTIONS: ReadonlyArray<{ id: WorldSettingsSection; label: string; expert?: boolean }> = [
  { id: 'general', label: 'General' },
  { id: 'inventory', label: 'Starting inventory' },
  { id: 'flags', label: 'Flags' },
  { id: 'advanced', label: 'Advanced', expert: true },
]

/** Brief caption flash for rejected keystrokes (§12, §14.4). */
function useFlash(ms = 1200): [string | null, (text: string) => void] {
  const [text, setText] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])
  const flash = useCallback(
    (t: string) => {
      setText(t)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setText(null), ms)
    },
    [ms],
  )
  return [text, flash]
}

function isSection(v: unknown): v is WorldSettingsSection {
  return v === 'general' || v === 'inventory' || v === 'flags' || v === 'advanced'
}

/** A field to focus on open (`dialog.props.focus`, from Find in world / Locate / fixes). */
export type WorldSettingsFocus = 'name' | 'startBoard' | 'inventory' | 'flags' | 'general'

/**
 * The section to open: `props.section` when given, else the one `props.focus`
 * names (flags → Flags, inventory → Starting inventory, name / startBoard /
 * general → General).
 */
export function sectionFor(props: Readonly<Record<string, unknown>> | undefined): WorldSettingsSection {
  if (isSection(props?.section)) return props.section
  const focus = props?.focus
  if (focus === 'flags') return 'flags'
  if (focus === 'inventory') return 'inventory'
  return 'general'
}

export function WorldSettingsDialog({ dialog, onClose }: WorldSettingsDialogProps) {
  const world = useStore((s) => s.doc.world)
  const expert = useStore(selectIsExpert)
  const fileName = useStore((s) => s.doc.meta.origin.fileName)
  const saveMode = useStore((s) => s.files.saveMode)
  const initial = useMemo(() => draftFromWorld(getState().doc.world), [])
  const [draft, setDraft] = useState<WorldDraft>(initial)
  const [mode, setMode] = useState(saveMode)
  const [section, setSection] = useState<WorldSettingsSection>(() => {
    const s = sectionFor(dialog.props)
    return s === 'advanced' && getState().prefs.experience !== 'expert' ? 'general' : s
  })
  // props.focus 'name' / 'startBoard': that field gets the initial focus (else the Dialog's default).
  const focusField = dialog.props?.focus
  const nameRef = useRef<HTMLInputElement | null>(null)
  const startRef = useRef<HTMLDivElement | null>(null)
  const initialFocus = useMemo<RefObject<HTMLElement | null>>(
    () => ({
      get current(): HTMLElement | null {
        if (focusField === 'name') return nameRef.current
        if (focusField === 'startBoard') return startRef.current?.querySelector<HTMLElement>('button') ?? null
        return null
      },
    }),
    [focusField],
  )
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const navId = useId()

  const check = useMemo(() => checkDraft(world, draft), [world, draft])
  const modeCommandsReady = commandRegistry.has('file.saveModePreserve') && commandRegistry.has('file.saveModeClean')
  const showSaveMode = fileName !== null && modeCommandsReady
  const dirty = !draftsEqual(initial, draft) || (showSaveMode && mode !== saveMode)

  const patch = useCallback((p: Partial<WorldDraft>) => setDraft((d) => ({ ...d, ...p })), [])

  const requestClose = () => {
    if (dirty) setConfirmDiscard(true)
    else onClose()
  }

  const save = () => {
    if (!check.ok) return
    const s = getState()
    try {
      s.doc.apply('Edit world settings', (w) => applyDraft(w, draft))
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e))
      return
    }
    if (showSaveMode && mode !== saveMode) commandRegistry.run(mode === 'preserve' ? 'file.saveModePreserve' : 'file.saveModeClean', { source: 'button' })
    onClose()
  }

  const sections = SECTIONS.filter((x) => !x.expert || expert)
  const onNavKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const delta = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (delta === 0 && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const n = sections.length
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (i + delta + n) % n
    setSection(sections[next].id)
    document.getElementById(`${navId}-${sections[next].id}`)?.focus()
  }

  const errorsFor = (s: WorldSettingsSection): boolean => {
    if (s === 'general') return check.nameError !== undefined || check.startError !== undefined
    if (s === 'flags') return check.flagErrors.some(Boolean) || check.otherErrors.length > 0
    return false
  }

  return (
    <>
      <Dialog
        open
        title="World settings"
        width={720}
        height={560}
        padded={false}
        onClose={requestClose}
        initialFocus={initialFocus}
        bodyClassName={styles.body}
        footerStart={saveError ? <span className={styles.footerError} role="alert">{saveError}</span> : undefined}
        footer={
          <>
            <Button size="lg" variant="secondary" onClick={requestClose}>
              Cancel
            </Button>
            <Button size="lg" variant="primary" onClick={save} disabled={!check.ok} disabledReason="Fix the marked fields first">
              Save settings
            </Button>
          </>
        }
      >
        <div className={styles.layout}>
          <div className={styles.nav} role="tablist" aria-orientation="vertical" aria-label="World settings sections">
            {sections.map((x, i) => (
              <button
                key={x.id}
                id={`${navId}-${x.id}`}
                type="button"
                role="tab"
                aria-selected={section === x.id}
                aria-controls={`${navId}-panel`}
                tabIndex={section === x.id ? 0 : -1}
                className={cx(styles.navItem, section === x.id && styles.navActive)}
                onClick={() => setSection(x.id)}
                onKeyDown={(e) => onNavKey(e, i)}
              >
                {x.label}
                {errorsFor(x.id) && (
                  <span className={styles.navDot} aria-label="has problems">
                    !
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className={styles.panel} id={`${navId}-panel`} role="tabpanel" aria-labelledby={`${navId}-${section}`}>
            {section === 'general' && (
              <GeneralSection
                draft={draft}
                patch={patch}
                nameError={check.nameError}
                nameWarning={check.nameWarning}
                startError={check.startError}
                startWarning={check.startWarning}
                showSaveMode={showSaveMode}
                mode={mode}
                onMode={setMode}
                nameRef={nameRef}
                startRef={startRef}
              />
            )}
            {section === 'inventory' && <InventorySection draft={draft} patch={patch} warnings={check.inventoryWarnings} />}
            {section === 'flags' && <FlagsSection draft={draft} patch={patch} errors={check.flagErrors} warnings={check.flagWarnings} other={check.otherErrors} onClose={onClose} />}
            {section === 'advanced' && expert && (
              <AdvancedSection draft={draft} patch={patch} torchWarning={check.torchWarning} energizerWarning={check.energizerWarning} />
            )}
          </div>
        </div>
      </Dialog>
      <ConfirmDialog
        open={confirmDiscard}
        title="Discard changes?"
        message="Your changes to the world settings will be lost."
        confirmLabel="Discard"
        tone="danger"
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() => {
          setConfirmDiscard(false)
          onClose()
        }}
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

interface SectionProps {
  readonly draft: WorldDraft
  readonly patch: (p: Partial<WorldDraft>) => void
}

function Section({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section className={styles.section}>
      <h3 className={styles.sectionTitle}>{title}</h3>
      {note && <p className={styles.note}>{note}</p>}
      {children}
    </section>
  )
}

function Caption({ tone, children, id }: { tone: 'warn' | 'error' | 'info'; children: ReactNode; id?: string }) {
  return (
    <p id={id} className={cx(styles.caption, styles[tone])} role={tone === 'error' ? 'alert' : undefined}>
      {children}
    </p>
  )
}

function RadioRow({ name, checked, onSelect, label, description }: { name: string; checked: boolean; onSelect: () => void; label: string; description: string }) {
  const id = useId()
  return (
    <div className={styles.radioRow}>
      <input id={id} type="radio" name={name} checked={checked} onChange={onSelect} className={styles.radio} aria-describedby={`${id}-d`} />
      <label htmlFor={id} className={styles.radioLabel}>
        {label}
        <span id={`${id}-d`} className={styles.radioDesc}>
          {description}
        </span>
      </label>
    </div>
  )
}

function GeneralSection({
  draft,
  patch,
  nameError,
  nameWarning,
  startError,
  startWarning,
  showSaveMode,
  mode,
  onMode,
  nameRef,
  startRef,
}: SectionProps & {
  nameError?: string
  nameWarning?: string
  startError?: string
  startWarning?: string
  showSaveMode: boolean
  mode: 'preserve' | 'clean'
  onMode: (m: 'preserve' | 'clean') => void
  nameRef?: RefObject<HTMLInputElement | null>
  startRef?: RefObject<HTMLDivElement | null>
}) {
  const [flash, setFlash] = useFlash()
  const startId = useId()
  return (
    <Section title="General">
      <Input
        size="lg"
        mono
        className={styles.nameInput}
        ref={nameRef}
        label="World name / file name"
        value={draft.name}
        placeholder="e.g. CASTLE"
        autoComplete="off"
        spellCheck={false}
        // No DOM maxLength: it would cut pasted text before the filter drops spaces and punctuation (the filter keeps 8).
        onChange={(e) => {
          const r = filterWorldName(e.target.value)
          if (r.rejected) setFlash(/^[A-Z0-9-]*$/.test(e.target.value.toUpperCase()) ? 'At most 8 characters' : 'Letters, digits and – only')
          patch({ name: r.value })
        }}
        error={nameError ?? (flash ? flash : undefined)}
        hint="ZZT finds worlds by file name, so the world name and the file name are always the same."
      />
      <p className={styles.savesAs} aria-live="polite">
        Saves as <strong className={styles.mono}>{draft.name !== '' ? `${draft.name}.ZZT` : '—'}</strong>
      </p>
      {nameWarning && !nameError && <Caption tone="warn">{nameWarning}</Caption>}
      <p className={styles.note}>
        When ZZT is started with a world (<span className={styles.mono}>ZZT {draft.name || 'NAME'}</span>) it loads only the title screen. Pressing P
        then loads the world again from the file named after the world (<span className={styles.mono}>{draft.name || 'NAME'}.ZZT</span>). If the file was renamed,
        ZZT can't find it, or plays an older file with that name.
      </p>

      <div className={styles.field} ref={startRef}>
        <span className={styles.label} id={startId}>
          Starting board
        </span>
        <BoardSelect label="Starting board" value={draft.startBoard} onChange={(i) => patch({ startBoard: i })} note={(i) => (i === 0 ? '(title screen)' : undefined)} />
        {startError && <Caption tone="error">{startError}</Caption>}
        {startWarning && <Caption tone="warn">{startWarning}</Caption>}
        <p className={styles.note}>Players see the title screen first; pressing P starts the game on this board.</p>
      </div>

      {showSaveMode && (
        <fieldset className={styles.field}>
          <legend className={styles.label}>Saving an opened world</legend>
          <RadioRow
            name="saveMode"
            checked={mode === 'preserve'}
            onSelect={() => onMode('preserve')}
            label="Keep original bytes where unchanged (recommended)"
            description="Boards you did not touch are written back exactly as they were."
          />
          <RadioRow
            name="saveMode"
            checked={mode === 'clean'}
            onSelect={() => onMode('clean')}
            label="Rewrite cleanly"
            description="Writes every board the canonical way and applies tidy-ups."
          />
        </fieldset>
      )}
    </Section>
  )
}

const INVENTORY: ReadonlyArray<{ field: InventoryField; label: string; hint?: string }> = [
  { field: 'health', label: 'Health', hint: 'ZZT starts new worlds with 100.' },
  { field: 'ammo', label: 'Ammo' },
  { field: 'gems', label: 'Gems' },
  { field: 'torches', label: 'Torches' },
  { field: 'score', label: 'Score' },
]

/** EGA colours 9–15 of the seven keys (KEY_NAMES order). */
const KEY_COLOURS = [9, 10, 11, 12, 13, 14, 15]

function InventorySection({ draft, patch, warnings }: SectionProps & { warnings: Readonly<Partial<Record<InventoryField, string>>> }) {
  return (
    <Section title="Starting inventory" note="What the player carries when the game starts.">
      <div className={styles.grid}>
        {INVENTORY.map(({ field, label, hint }) => (
          <div key={field} className={styles.gridCell}>
            <NumberField
              label={label}
              size="lg"
              value={draft[field]}
              min={INT16_MIN}
              max={INT16_MAX}
              stepper
              hint={hint}
              onChange={(v) => patch({ [field]: v } as Partial<WorldDraft>)}
            />
            {warnings[field] && <Caption tone="warn">{warnings[field]}</Caption>}
          </div>
        ))}
      </div>
      <div className={styles.field}>
        <span className={styles.label}>Keys</span>
        <div className={styles.keys} role="group" aria-label="Keys at start">
          {KEY_NAMES.map((name, k) => {
            const on = draft.keys[k]
            return (
              <div key={name} className={styles.keyCell}>
                <button
                  type="button"
                  className={cx(styles.keyTile, on && styles.keyOn)}
                  aria-pressed={on}
                  aria-label={`${name} key`}
                  title={`${name} key`}
                  onClick={() => patch({ keys: draft.keys.map((v, i) => (i === k ? !v : v)) })}
                >
                  <Glyph char={12} attr={KEY_COLOURS[k]} scale={2} />
                </button>
                <span className={styles.keyName} aria-hidden="true">
                  {name}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </Section>
  )
}

function FlagsSection({
  draft,
  patch,
  errors,
  warnings,
  other,
  onClose,
}: SectionProps & { errors: readonly (string | undefined)[]; warnings: readonly (string | undefined)[]; other: readonly string[]; onClose: () => void }) {
  const world = useStore((s) => s.doc.world)
  const usage = useMemo(() => flagUsage(world), [world])
  const [flashSlot, setFlashSlot] = useState<{ slot: number; text: string } | null>(null)
  const [flash, setFlash] = useFlash()
  const setCount = draft.flags.filter((f) => f !== '').length
  const distinct = distinctFlagCount(usage, draft.flags)
  const inCode = usage.filter((u) => u.uses > 0)
  return (
    <Section title="Flags" note="Flags are the world's yes/no memory. Slots set here are on when the game starts; code turns flags on with #set and off with #clear.">
      <p className={styles.counter} aria-live="polite">
        {setCount} / {MAX_FLAG} set at start
      </p>
      {distinct > MAX_FLAG && (
        <div className={styles.warningCard} role="note">
          ZZT holds {MAX_FLAG} flags at once; an 11th silently replaces the 10th. This world uses {distinct} different flags.
        </div>
      )}
      <div className={styles.flagGrid}>
        {draft.flags.map((f, i) => (
          <div key={i} className={styles.flagCell}>
            <Input
              mono
              label={`Flag ${i + 1}`}
              value={f}
              placeholder="—"
              autoComplete="off"
              spellCheck={false}
              // No DOM maxLength: it would count characters the filter strips (spaces, '!'); filterFlag keeps 20 and flashes.
              onChange={(e) => {
                const r = filterFlag(e.target.value)
                if (r.rejected) {
                  setFlashSlot({ slot: i, text: r.reason === 'digit' ? "Flags can't start with a digit" : r.reason === 'length' ? 'At most 20 characters' : 'Letters, digits, _ and : only' })
                  setFlash('x')
                }
                patch({ flags: draft.flags.map((v, k) => (k === i ? r.value : v)) })
              }}
              error={errors[i] ?? (flash && flashSlot?.slot === i ? flashSlot.text : undefined)}
            />
            {warnings[i] && !errors[i] && <Caption tone="warn">{warnings[i]}</Caption>}
          </div>
        ))}
      </div>
      {other.map((m) => (
        <Caption key={m} tone="error">
          {m}
        </Caption>
      ))}
      <FlagUsageList usage={inCode} onClose={onClose} />
    </Section>
  )
}

function FlagUsageList({ usage, onClose }: { usage: readonly FlagUse[]; onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(null)
  const world = useStore((s) => s.doc.world)
  if (usage.length === 0) {
    return <p className={styles.note}>No code in this world uses flags yet.</p>
  }
  const locate = (s: FlagUse['sites'][number]) => {
    const st = getState()
    const stat = st.doc.world.boards[s.boardIndex]?.stats[s.statIndex]
    onClose()
    st.view.locate({ boardIndex: s.boardIndex, x: stat?.x, y: stat?.y, statIndex: s.statIndex, code: { statIndex: s.statIndex, line: s.line } })
  }
  return (
    <div className={styles.usage}>
      <h4 className={styles.subTitle}>Flags your code uses ({usage.length})</h4>
      <ul className={styles.usageList}>
        {usage.map((u) => (
          <li key={u.name}>
            <button type="button" className={styles.usageRow} aria-expanded={open === u.name} onClick={() => setOpen(open === u.name ? null : u.name)}>
              <span className={styles.mono}>{u.name}</span>
              <span className={styles.usageMeta}>
                {u.uses} {u.uses === 1 ? 'use' : 'uses'}
                {[u.set ? 'set' : '', u.cleared ? 'cleared' : '', u.tested ? 'tested' : ''].filter(Boolean).length > 0 &&
                  ` · ${[u.set ? 'set' : '', u.cleared ? 'cleared' : '', u.tested ? 'tested' : ''].filter(Boolean).join(', ')}`}
                {u.preset ? ' · on at start' : ''}
              </span>
            </button>
            {open === u.name && (
              <ul className={styles.sites}>
                {u.sites.map((s, k) => (
                  <li key={k}>
                    <button type="button" className={styles.siteLink} onClick={() => locate(s)}>
                      {`Board ${s.boardIndex} · ${boardLabel(world.boards[s.boardIndex], s.boardIndex)} — stat ${s.statIndex}, line ${s.line + 1} (#${s.use === 'test' ? 'if' : s.use})`}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

function AdvancedSection({ draft, patch, torchWarning, energizerWarning }: SectionProps & { torchWarning?: string; energizerWarning?: string }) {
  const world = useStore((s) => s.doc.world)
  const profile = useStore((s) => s.prefs.memoryProfile)
  const risky = useStore((s) => s.prefs.allowRiskyExports)
  const secret = draft.flags.includes('SECRET')
  const freeSlot = draft.flags.indexOf('')
  const coreProfile = MEMORY_PROFILES.find((p) => p.id === PROFILE_IDS[profile]) ?? MEMORY_PROFILES[1]
  const need = useMemo(() => estimateMemory(world), [world])
  const toggleSecret = (on: boolean) => {
    if (on) {
      if (freeSlot < 0) return
      patch({ flags: draft.flags.map((f, i) => (i === freeSlot ? 'SECRET' : f)) })
    } else patch({ flags: draft.flags.map((f) => (f === 'SECRET' ? '' : f)) })
  }
  return (
    <Section title="Advanced" note="Settings ZZT normally only uses in saved games, and expert safety switches.">
      <div className={styles.grid}>
        <div className={styles.gridCell}>
          <NumberField label="Lit torch at start (ticks)" size="lg" value={draft.torchTicks} min={INT16_MIN} max={INT16_MAX} onChange={(v) => patch({ torchTicks: v })} />
          {torchWarning && <Caption tone="warn">{torchWarning}</Caption>}
        </div>
        <div className={styles.gridCell}>
          <NumberField label="Energizer at start (ticks)" size="lg" value={draft.energizerTicks} min={INT16_MIN} max={INT16_MAX} onChange={(v) => patch({ energizerTicks: v })} />
          {energizerWarning && <Caption tone="warn">{energizerWarning}</Caption>}
        </div>
      </div>
      <Switch
        checked={secret}
        disabled={!secret && freeSlot < 0}
        onChange={toggleSecret}
        label="Protect from ZZT's built-in editor (SECRET flag)"
        description={
          !secret && freeSlot < 0
            ? 'Every flag slot is in use; free one in Flags first.'
            : "Sets the SECRET flag, which makes ZZT's own editor refuse to open the world. It uses one of the 10 flag slots."
        }
        rowClassName={styles.switchRow}
      />
      <div className={styles.field}>
        <span className={styles.label}>Memory target</span>
        <Segmented
          aria-label="Memory target"
          size="sm"
          value={profile}
          onChange={(v) => getState().prefs.set('memoryProfile', v)}
          options={[
            { value: 'dos622', label: 'MS-DOS 6.22' },
            { value: 'himem', label: 'HIMEM/EMM386' },
            { value: 'dosbox', label: 'DOSBox' },
            { value: 'zeta', label: 'Zeta' },
          ]}
        />
        <Meter
          label="Memory"
          value={need}
          max={coreProfile.freeBytes}
          warnAt={Math.round(coreProfile.freeBytes * 0.9)}
          display={`${formatBytes(need)} / ${formatBytes(coreProfile.freeBytes)}`}
          valueText={`About ${need} of ${coreProfile.freeBytes} bytes of ZZT's memory on ${coreProfile.label}`}
        />
        <p className={styles.note}>ZZT keeps every board in memory while a world is loaded. Above the target, ZZT may run out of memory on {coreProfile.label}.</p>
      </div>
      <Switch
        checked={risky}
        onChange={(v) => getState().prefs.set('allowRiskyExports', v)}
        label="Allow risky exports"
        description="Lets you export despite expert-overridable blockers, after confirming that ZZT may crash."
        rowClassName={styles.switchRow}
      />
    </Section>
  )
}
