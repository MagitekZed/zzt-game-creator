/**
 * TemplatePicker (UI-SPEC §11.10): `[Insert starter]` and `[Templates ▾]`
 * for an empty program (the starter is shown as ghost text; Tab also
 * inserts it). Every template lints clean.
 */

import { Button, MenuButton } from '../primitives'
import { CODE_TEMPLATES, STARTER_TEXT } from './templates'
import type { CodeTemplate } from './templates'
import styles from './CodePanel.module.css'

export interface TemplatePickerProps {
  /** Insert a program text (the starter or a template). */
  readonly onInsert: (text: string, template: CodeTemplate | null) => void
  readonly className?: string
}

export function TemplatePicker({ onInsert, className }: TemplatePickerProps) {
  return (
    <div className={className ?? styles.templateBar} data-testid="TemplatePicker">
      <Button size="sm" variant="secondary" onClick={() => onInsert(STARTER_TEXT, null)} title="Insert the starter shown above (Tab)">
        Insert starter
      </Button>
      <MenuButton
        size="sm"
        variant="ghost"
        label="Templates"
        items={CODE_TEMPLATES.map((t) => ({ id: t.id, label: t.title, textValue: t.title, onSelect: () => onInsert(t.text, t) }))}
        minWidth={220}
      />
    </div>
  )
}
