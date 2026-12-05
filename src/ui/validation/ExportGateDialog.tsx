/**
 * Export gate (UI-SPEC §14.5), dialog kind 'exportGate'. Opened by the
 * files slice's write path (or `passExportGate`, src/state/validation) when
 * Ctrl+S / Export finds a Blocker; `dialog.props` = ExportGateProps (action,
 * fileName, retry, exportAnyway | proceed | proceedCommand + proceedArgs).
 * `retry` continues the save once nothing blocks; `exportAnyway` is the
 * Expert override; `proceed` / `proceedCommand` are the fallback for both.
 *
 * The list is live: it re-checks the current world, so fixing a blocker (here
 * or anywhere else) removes its row. Buttons: [Fix automatically (n)] when
 * every blocker has a fix (then the save continues), [Show in Problems],
 * [Close], and — Expert + "Allow risky exports" only, when every blocker is
 * expert-overridable — [Export anyway] behind "I understand ZZT may crash".
 */

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { bstrToUnicode } from '../../core/cp437'
import { appStore, useStore } from '../../state/store'
import type { DialogState, UiDiagnostic } from '../../state/types'
import {
  applyDirectFixes,
  checkBlockers,
  gateContinuation,
  gateOverride,
  isDirectFix,
  locationCaption,
  readExportGateProps,
  validateOptionsFor,
} from '../../state/validation'
import { useRunCommand } from '../input'
import { CircleCheckIcon, LocateIcon, OctagonAlertIcon } from '../icons'
import { Button, Dialog } from '../primitives'
import { fixWithFeedback, locate, showInProblems } from './actions'
import { LevelIcon } from './LevelIcon'
import styles from './ExportGateDialog.module.css'

const getState = appStore.getState

export interface ExportGateDialogProps {
  readonly dialog: DialogState
  readonly onClose: () => void
}

/** "3 s ago", "4 min ago" (autosave age in the body copy). */
export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s} s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  return `${Math.round(m / 60)} h ago`
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

export function ExportGateDialog({ dialog, onClose }: ExportGateDialogProps) {
  const props = readExportGateProps(dialog.props)
  const run = useRunCommand()
  const world = useStore((s) => s.doc.world)
  const origin = useStore((s) => s.doc.meta.origin)
  const thresholds = useStore((s) => s.prefs.meterThresholds)
  const memoryProfile = useStore((s) => s.prefs.memoryProfile)
  const expert = useStore((s) => s.prefs.experience === 'expert')
  const allowRisky = useStore((s) => s.prefs.allowRiskyExports)
  const autosavedAt = useStore((s) => s.files.autosave.at)
  const [understood, setUnderstood] = useState(false)
  const checkboxId = useId()
  const primaryRef = useRef<HTMLButtonElement>(null)

  const check = useMemo(
    () => checkBlockers(world, validateOptionsFor(getState()), getState().editor.boardIndex),
    // The validator options derive from these settings.
    [world, origin, thresholds, memoryProfile],
  )
  const n = check.blockers.length
  const fileName = props.fileName ?? `${bstrToUnicode(world.info.name).trim() || 'UNTITLED'}.ZZT`
  const verb = props.action === 'exportClean' || props.action === 'export' ? 'export' : 'save'
  const continuation = gateContinuation(props)
  const override = gateOverride(props)
  const canProceed = continuation !== null
  const canOverride = expert && allowRisky && check.overridable && n > 0 && override !== null
  const fixableCount = check.blockers.filter((d) => d.fixes.some((f) => isDirectFix(f.id))).length

  useEffect(() => {
    if (!canOverride) setUnderstood(false)
  }, [canOverride])

  const runCommand = (): void => {
    if (props.proceedCommand) run(props.proceedCommand, props.proceedArgs, 'button')
  }

  /** Continue the save now that nothing blocks (the write re-checks the gate itself). */
  const proceed = (): void => {
    onClose()
    if (continuation === 'retry') props.retry?.()
    else if (continuation === 'proceed') props.proceed?.()
    else if (continuation === 'command') runCommand()
  }

  /** Expert "Export anyway": write with the expert-overridable blockers waived. */
  const exportAnyway = (): void => {
    onClose()
    if (override === 'exportAnyway') props.exportAnyway?.()
    else if (override === 'proceed') props.proceed?.()
    else if (override === 'command') runCommand()
  }

  const fixAll = (): void => {
    const changed = applyDirectFixes({ get: getState }, check.blockers, `Fix ${plural(fixableCount, 'problem')} for ZZT`)
    if (!changed) return
    void getState().validation.validateNow()
    const left = checkBlockers(getState().doc.world, validateOptionsFor(getState()))
    getState().view.toast({
      kind: 'success',
      message: `Fixed ${plural(n - left.blockers.length, 'problem')} that would stop ZZT.`,
      actions: [{ label: 'Undo', commandId: 'edit.undo' }],
    })
    if (left.blockers.length === 0 && canProceed) proceed()
  }

  const showProblems = (): void => {
    onClose()
    showInProblems(getState, check.blockers[0] ?? null, { expand: true })
  }

  const autosave = autosavedAt !== null ? `it's autosaved in this browser (${ago(Date.now() - autosavedAt)})` : "it's kept in this browser"
  const description =
    n > 0
      ? `${plural(n, 'problem')} would make ZZT crash or fail to load. Your work is safe — ${autosave}.`
      : `Nothing blocks ${verb === 'save' ? 'saving' : 'exporting'} now. Your work is safe — ${autosave}.`

  const footer =
    n === 0 ? (
      <>
        <Button size="lg" onClick={onClose}>
          Close
        </Button>
        {canProceed && (
          <Button ref={primaryRef} size="lg" variant="primary" onClick={proceed}>
            {verb === 'save' ? `Save ${fileName}` : `Export ${fileName}`}
          </Button>
        )}
      </>
    ) : (
      <>
        <Button size="lg" onClick={onClose}>
          Close
        </Button>
        <Button size="lg" variant={check.fixable ? 'secondary' : 'primary'} onClick={showProblems} ref={check.fixable ? undefined : primaryRef}>
          Show in Problems
        </Button>
        {check.fixable && (
          <Button ref={primaryRef} size="lg" variant="primary" onClick={fixAll}>
            Fix automatically ({n})
          </Button>
        )}
      </>
    )

  return (
    <Dialog
      open
      onClose={onClose}
      width={560}
      role="alertdialog"
      icon={n > 0 ? <OctagonAlertIcon className={styles.octagon} aria-hidden /> : <CircleCheckIcon className={styles.ok} aria-hidden />}
      title={n > 0 ? `Can't ${verb} ${fileName} yet` : `Ready to ${verb} ${fileName}`}
      description={description}
      initialFocus={primaryRef}
      footer={footer}
    >
      {n > 0 && (
        <ul className={styles.list} aria-label="Problems that block saving">
          {check.blockers.map((d) => (
            <BlockerRow
              key={d.id}
              d={d}
              caption={locationCaption(d, world)}
              onLocate={() => {
                onClose()
                getState().validation.focusProblem(d.id)
                locate(getState, d)
              }}
            />
          ))}
        </ul>
      )}
      {n > 0 && canOverride && (
        // The Expert override on its own row (rg-7): the checkbox next to the button it unlocks, inside the dialog.
        <div className={styles.override} role="group" aria-label="Export anyway">
          <label className={styles.understand} htmlFor={checkboxId}>
            <input id={checkboxId} type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
            I understand ZZT may crash
          </label>
          <Button variant="danger" disabled={!understood} disabledReason="Tick “I understand ZZT may crash” first." onClick={exportAnyway}>
            Export anyway
          </Button>
        </div>
      )}
    </Dialog>
  )
}

function BlockerRow({ d, caption, onLocate }: { d: UiDiagnostic; caption: string; onLocate: () => void }) {
  const fix = d.fixes.find((f) => isDirectFix(f.id)) ?? d.fixes[0]
  return (
    <li className={styles.row}>
      <LevelIcon level={d.level} />
      <div className={styles.text}>
        <span className={styles.title}>{d.title}</span>
        <span className={styles.caption}>{caption}</span>
      </div>
      <div className={styles.actions}>
        <Button size="sm" variant="ghost" icon={<LocateIcon aria-hidden />} onClick={onLocate} aria-label={`Locate: ${d.title}`}>
          Locate
        </Button>
        {fix && (
          <Button size="sm" onClick={() => fixWithFeedback(getState, d, fix.id)} title={fix.label} aria-label={`${fix.label}: ${d.title}`}>
            Fix
          </Button>
        )}
      </div>
    </li>
  )
}
