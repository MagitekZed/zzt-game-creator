/**
 * World chip (UI-SPEC §2.4 item 3) and Rename popover (§15.4, rules §12).
 *
 * Chip: `CASTLE` + `.ZZT` + status dot + status text (text hidden when
 * compact). Click opens the Rename popover. The name rules are core's
 * (ops.setWorldName: upper-case, A–Z 0–9 '-', 1–8 characters); the rename
 * is one undoable change, and an opened file's name follows the world name
 * (ZZT finds worlds by file name). A world with a file handle is offered
 * "Save as NAME.ZZT".
 */

import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type RefObject } from 'react'
import { bstrToUnicode } from '../../core/cp437'
import { setWorldName, WORLD_NAME_MAX } from '../../core/ops'
import { appStore, useStore, useStoreShallow } from '../../state/store'
import { Button, Input, Popover, Tooltip } from '../primitives'
import { CheckIcon } from './icons'
import { clockTime, filterWorldName, worldChipStatus } from './worldStatus'
import styles from './WorldChip.module.css'

/** How long the autosave has been pending/writing (re-renders when it passes 2 s). */
function usePendingFor(): number {
  const state = useStore((s) => s.files.autosave.state)
  const [since, setSince] = useState<number | null>(null)
  const [, force] = useState(0)
  const busy = state === 'pending' || state === 'writing'
  useEffect(() => {
    if (!busy) {
      setSince(null)
      return
    }
    setSince((s) => s ?? Date.now())
    const t = setTimeout(() => force((n) => n + 1), 2100)
    return () => clearTimeout(t)
  }, [busy])
  return since === null ? 0 : Date.now() - since
}

/** True for 1600 ms after a successful file write (dot pulse → check, §22 "Save success"). */
function useJustSaved(): boolean {
  const savedAt = useStore((s) => s.files.savedAt)
  const inSync = useStore((s) => s.files.savedRev === s.doc.rev)
  const [flash, setFlash] = useState(false)
  const last = useRef(savedAt)
  useEffect(() => {
    if (savedAt === null || savedAt === last.current) return
    last.current = savedAt
    if (!inSync) return
    setFlash(true)
    const t = setTimeout(() => setFlash(false), 1600)
    return () => clearTimeout(t)
  }, [savedAt, inSync])
  return flash
}

export interface WorldChipProps {
  /** Hide the status text (M breakpoint). */
  readonly compact?: boolean
}

export function WorldChip({ compact }: WorldChipProps) {
  const name = useStore((s) => bstrToUnicode(s.doc.world.info.name))
  const pendingFor = usePendingFor()
  const status = useStoreShallow((s) => worldChipStatus(s, pendingFor))
  const justSaved = useJustSaved()
  // §15.5: when the browser's storage is full, autosave stops and the Save action pulses.
  const storageFull = useStore((s) => s.files.notices.some((n) => n.kind === 'storageFull'))
  const [renaming, setRenaming] = useState(false)
  const ref = useRef<HTMLButtonElement | null>(null)
  const display = name || 'UNTITLED'

  return (
    <>
      <Tooltip content={storageFull ? "This browser's storage is full: save the .ZZT file (File › Save) to keep your work." : 'Your work is autosaved in this browser; Save writes the .ZZT file.'}>
        <button
          ref={ref}
          type="button"
          className={styles.chip}
          data-pulse={storageFull || undefined}
          aria-haspopup="dialog"
          aria-expanded={renaming}
          aria-label={`World ${display}.ZZT — ${status.text}. Rename`}
          onClick={() => setRenaming((r) => !r)}
        >
          <span className={styles.name}>{display}</span>
          <span className={styles.ext}>.ZZT</span>
          <span className={styles.dot} data-tone={status.tone} data-saved={justSaved || undefined} aria-hidden="true">
            {justSaved && <CheckIcon size={10} strokeWidth={3} />}
          </span>
          {!compact && <span className={styles.status}>{justSaved ? 'Saved' : status.text}</span>}
        </button>
      </Tooltip>
      <RenamePopover open={renaming} anchor={ref} onClose={() => setRenaming(false)} />
    </>
  )
}

export interface RenamePopoverProps {
  readonly open: boolean
  readonly anchor: RefObject<HTMLElement | null> | HTMLElement | null
  readonly onClose: () => void
}

/** Rename the world (= its file name). */
export function RenamePopover({ open, anchor, onClose }: RenamePopoverProps) {
  return (
    <Popover open={open} anchor={anchor} onClose={onClose} width={320} title="World name" placement="bottom-start">
      {open && <RenameForm onDone={onClose} />}
    </Popover>
  )
}

function RenameForm({ onDone }: { onDone: () => void }) {
  const current = bstrToUnicode(appStore.getState().doc.world.info.name)
  const [value, setValue] = useState(current)
  const [flash, setFlash] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const hintId = useId()

  useEffect(() => {
    inputRef.current?.select()
  }, [])
  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(false), 1200)
    return () => clearTimeout(t)
  }, [flash])

  const check = setWorldName(appStore.getState().doc.world, value || 'X')
  const warning = value !== '' && check.ok ? check.warnings[0] : undefined

  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const { value: v, rejected } = filterWorldName(e.target.value, WORLD_NAME_MAX)
    if (rejected) setFlash(true)
    setError(null)
    setValue(v)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const s = appStore.getState()
    const result = setWorldName(s.doc.world, value)
    if (!result.ok) {
      setError(result.errors[0] ?? 'That name cannot be used.')
      return
    }
    if (result.world === s.doc.world) {
      onDone()
      return
    }
    const name = value
    s.doc.apply(
      `Rename world to ${name}`,
      (w) => {
        const r = setWorldName(w, name)
        return r.ok ? r.world : w
      },
      { meta: (m) => (m.origin.fileName !== null ? { ...m, origin: { ...m.origin, fileName: `${name}.ZZT` } } : m) },
    )
    onDone()
    const after = appStore.getState()
    if (after.files.handle) {
      after.view.openDialog({
        kind: 'confirm',
        props: {
          title: `Your world is now ${name}`,
          message: `Save as ${name}.ZZT (a new file)? ZZT finds worlds by file name, so the file should match.`,
          confirmLabel: `Save as ${name}.ZZT`,
          cancelLabel: 'Not now',
          onConfirm: () => {
            void appStore.getState().files.saveAs({ name })
          },
        },
      })
    }
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <Input
        ref={inputRef}
        size="lg"
        mono
        aria-label="World name"
        value={value}
        maxLength={WORLD_NAME_MAX}
        autoComplete="off"
        spellCheck={false}
        onChange={onChange}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onDone()
          }
        }}
        error={error ?? undefined}
        aria-describedby={hintId}
        className={styles.nameInput}
      />
      <p id={hintId} className={styles.hint} data-flash={flash || undefined} aria-live="polite">
        {flash ? 'Letters, digits and – only (up to 8)' : value ? (
          <>
            Saves as <strong>{value}.ZZT</strong>
          </>
        ) : (
          'Type 1–8 letters, digits or –'
        )}
      </p>
      {warning && <p className={styles.warning}>{warning}</p>}
      <p className={styles.help}>ZZT finds worlds by file name, so the world name and the file name are always the same.</p>
      <div className={styles.actions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" disabled={value === ''} disabledReason="Type a name first">
          Rename
        </Button>
      </div>
    </form>
  )
}

/** "12:04" helper re-exported for the status bar. */
export { clockTime }
