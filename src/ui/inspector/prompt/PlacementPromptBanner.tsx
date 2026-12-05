import { E, getElement } from '../../../core/elements'
import { appStore, useStore } from '../../../state/store'
import type { PromptField, PromptState } from '../../../state/types'
import { Button } from '../../primitives'
import { promptLabel } from '../logic/params'
import shared from '../Inspector.module.css'
import styles from './prompt.module.css'

/** Human name of a prompt field for an element ("Intelligence", "Program", "Destination"…). */
export function promptFieldName(element: number, field: PromptField): string {
  const d = getElement(element)
  switch (field) {
    case 'p1':
      return promptLabel(d.param1Name) || 'P1'
    case 'p2':
      return promptLabel(d.param2Name) || 'P2'
    case 'code':
      return element === E.SCROLL ? 'Text' : 'Program'
    case 'bulletType':
      return promptLabel(d.paramBulletTypeName) || 'Firing type'
    case 'direction':
      return promptLabel(d.paramDirName) || 'Direction'
    case 'board':
      return 'Destination'
  }
}

/** Whether the passage destination popover handles this prompt instead of the banner (Essentials, passage). */
export function popoverOnlyPrompt(prompt: PromptState, mode: 'never' | 'essentials' | 'always'): boolean {
  return mode !== 'always' && prompt.element === E.PASSAGE && prompt.fields.length === 1 && prompt.fields[0] === 'board'
}

/**
 * Placement prompt banner (UI-SPEC §10.4, Always (ZZT) mode): 36 h
 * --accent-subtle "Placing Lion — Enter: next · Esc: cancel placement" with
 * the current step. The prompt state machine is WP3's; this renders it and
 * calls editor.advancePrompt / acceptPrompt / cancelPrompt.
 */
export function PlacementPromptBanner() {
  const prompt = useStore((s) => s.editor.placementPrompt)
  const mode = useStore((s) => s.prefs.placementPrompts)
  if (!prompt || popoverOnlyPrompt(prompt, mode)) return null
  const name = getElement(prompt.element).displayName
  const field = prompt.fields[prompt.step]
  const last = prompt.step >= prompt.fields.length - 1
  const ed = () => appStore.getState().editor
  return (
    <div className={`${shared.banner} ${shared.banner_accent} ${styles.banner}`} role="status" aria-live="polite">
      <span className={shared.bannerText}>
        <strong>Placing {name}</strong> — Enter: {last ? 'done' : 'next'} · Esc: cancel placement
        {field && (
          <span className={styles.step}>
            Step {prompt.step + 1} of {prompt.fields.length}: {promptFieldName(prompt.element, field)}
          </span>
        )}
      </span>
      <Button size="sm" variant="ghost" onClick={() => ed().acceptPrompt()}>
        Accept
      </Button>
      <Button size="sm" variant="ghost" onClick={() => ed().cancelPrompt()}>
        Cancel
      </Button>
    </div>
  )
}
