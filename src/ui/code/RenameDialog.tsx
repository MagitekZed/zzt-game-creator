/**
 * RenameDialog (UI-SPEC §11.6, F2): rename a label or an @name across the
 * board with a preview of every change ("Change 6 occurrences in 3
 * objects"), applied as one undo step.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Dialog, Input } from '../primitives'
import { getState, useStore } from '../../state/store'
import { applyRename, planRename, renameSummary } from './rename'
import type { RenameRequest } from './rename'
import styles from './CodePanel.module.css'

export interface RenameDialogProps {
  /** The label or name to rename; null = closed. */
  readonly request: RenameRequest | null
  /** The name as written in the code (initial value). */
  readonly initial?: string
  readonly onClose: () => void
  /** After a successful rename. */
  readonly onRenamed?: (newName: string) => void
}

export function RenameDialog({ request, initial, onClose, onRenamed }: RenameDialogProps) {
  const world = useStore((s) => s.doc.world)
  const [value, setValue] = useState('')
  const input = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (request) setValue(initial ?? request.word.toLowerCase())
  }, [request, initial])
  useEffect(() => {
    if (request) requestAnimationFrame(() => input.current?.select())
  }, [request])
  const plan = useMemo(() => (request ? planRename(world, request, value) : null), [world, request, value])
  if (!request || !plan) return null

  const what = request.kind === 'label' ? `:${request.word.toLowerCase()}` : `@${request.word.toLowerCase()}`
  const canApply = plan.error === null && plan.count > 0
  const apply = (): void => {
    if (!canApply) return
    const label = request.kind === 'label' ? `Rename :${request.word.toLowerCase()} → :${value.trim()}` : `Rename @${request.word.toLowerCase()} → @${value.trim()}`
    getState().doc.apply(label, (w) => applyRename(w, plan), { boardIndex: request.boardIndex })
    onRenamed?.(value.trim())
    onClose()
  }

  return (
    <Dialog
      open
      title={`Rename ${what}`}
      description={request.kind === 'label' ? 'Renames the label and every send, jump and hyperlink on this board that reaches it.' : 'Renames every object with this name and everything on this board that targets it.'}
      width={560}
      initialFocus={input}
      onClose={() => onClose()}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!canApply} disabledReason={plan.error ?? 'Nothing to change'} onClick={apply}>
            Rename
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          apply()
        }}
      >
        <Input ref={input} label="New name" mono value={value} onChange={(e) => setValue(e.currentTarget.value)} error={plan.error && value.trim() !== '' ? plan.error : undefined} spellCheck={false} autoComplete="off" />
      </form>
      {plan.error === null && (
        <>
          <div className={styles.renameSummary} role="status">
            {renameSummary(plan)}
          </div>
          <div className={styles.renameList}>
            {plan.objects.map((o) => (
              <div key={o.statIndex}>
                <div className={styles.renameObject}>{o.title}</div>
                {o.changes.map((c) => (
                  <div key={c.line}>
                    <div className={`${styles.renameLine} ${styles.renameBefore}`} aria-label={`line ${c.line + 1} before`}>
                      − {c.before}
                    </div>
                    <div className={`${styles.renameLine} ${styles.renameAfter}`} aria-label={`line ${c.line + 1} after`}>
                      + {c.after}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
      {plan.skipped > 0 && (
        <div className={styles.renameNote}>
          {plan.skipped} broadcast send{plan.skipped === 1 ? '' : 's'} (all: / others:) also reach{plan.skipped === 1 ? 'es' : ''} other objects and {plan.skipped === 1 ? 'is' : 'are'} left unchanged.
        </div>
      )}
      {plan.warnings.map((w) => (
        <div key={w} className={styles.renameWarn}>
          {w}
        </div>
      ))}
      <div className={styles.renameNote}>One undo step (Ctrl+Z) reverts the whole rename.</div>
    </Dialog>
  )
}
