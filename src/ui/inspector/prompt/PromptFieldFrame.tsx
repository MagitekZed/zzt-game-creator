import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { cx } from '../../primitives'
import { appStore, useStore } from '../../../state/store'
import type { CellRef, PromptField, PromptState } from '../../../state/types'
import shared from '../Inspector.module.css'

/** Whether `prompt` is placing the stat at `ref`. */
export function promptTargets(prompt: PromptState | null, ref: CellRef | null): boolean {
  if (!prompt || !ref) return false
  return prompt.ref.boardIndex === ref.boardIndex && prompt.ref.x === ref.x && prompt.ref.y === ref.y
}

/** The prompt's current field, or null. */
export function currentPromptField(prompt: PromptState | null): PromptField | null {
  return prompt ? (prompt.fields[prompt.step] ?? null) : null
}

const FOCUSABLE = 'button:not([disabled]):not([aria-disabled="true"]), [role="slider"], [role="radio"][tabindex="0"], input:not([disabled]), [tabindex="0"]'

export interface PromptFieldFrameProps {
  /** The prompt field this control answers (§10.4 order P1 → code → P2 → bullet type → direction → board). */
  field: PromptField
  /** The cell the inspector shows (the frame is live only when the prompt places that cell). */
  cell: CellRef | null
  /** Extra action when Enter accepts this field (e.g. open the program editor). Runs after the prompt advanced. */
  onAccept?: () => void
  /** Move focus into the field when it becomes current (default true; off where a popover takes focus). */
  autoFocus?: boolean
  children: ReactNode
  className?: string
}

/**
 * Wraps an inspector control that a placement prompt visits (UI-SPEC §10.4):
 * while it is the current field it gets the 2 px accent bar, receives focus,
 * and Enter moves the prompt on (editor.advancePrompt; the state machine is
 * WP3's). Esc is the app's Esc cascade (cancelPrompt).
 */
export function PromptFieldFrame({ field, cell, onAccept, autoFocus = true, children, className }: PromptFieldFrameProps) {
  const prompt = useStore((s) => s.editor.placementPrompt)
  const active = promptTargets(prompt, cell) && currentPromptField(prompt) === field
  const ref = useRef<HTMLDivElement | null>(null)
  const step = prompt?.step ?? -1

  useEffect(() => {
    if (!active || !autoFocus) return
    const el = ref.current?.querySelector<HTMLElement>(FOCUSABLE)
    el?.focus({ preventScroll: false })
  }, [active, step, autoFocus])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (!active || e.key !== 'Enter' || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
    // Events from portalled popovers bubble through React; only keys typed in the field itself advance.
    if (!(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return
    e.preventDefault()
    e.stopPropagation()
    // Let a focused number field commit its draft first (blur commits).
    const t = e.target as HTMLElement
    if (t.tagName === 'INPUT') t.blur()
    appStore.getState().editor.advancePrompt()
    onAccept?.()
  }

  return (
    <div
      ref={ref}
      className={cx(shared.promptField, active && shared.promptActive, className)}
      data-prompt-field={field}
      data-prompt-active={active || undefined}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  )
}
