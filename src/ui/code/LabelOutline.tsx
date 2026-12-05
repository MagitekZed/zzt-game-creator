/**
 * LabelOutline (UI-SPEC §11.6, toggled from ⋯): the program at a glance —
 * Name · Events · Labels (with incoming reference counts) · Zapped (struck
 * through) · Sends out · Flags. Click jumps; the label section holding the
 * caret is highlighted.
 */

import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { cx } from '../primitives'
import { labelLineContaining, outlineOf } from './navigation'
import type { OutlineItem, OutlineLabel, ProgramContext } from './navigation'
import styles from './CodePanel.module.css'

export interface LabelOutlineProps {
  /** Editor text of the program. */
  readonly text: string
  /** 0-based caret line. */
  readonly caretLine: number
  /** Where the program lives (for incoming reference counts); null without a world. */
  readonly context: ProgramContext | null
  /** Jump to a 0-based line. */
  readonly onJump: (line: number) => void
}

const FLAG_USE = { set: '#set', clear: '#clear', test: '#if' } as const

export function LabelOutline({ text, caretLine, context, onJump }: LabelOutlineProps) {
  const outline = useMemo(() => outlineOf(text, context), [text, context])
  const current = useMemo(() => labelLineContaining(text, caretLine), [text, caretLine])

  const labelRow = (l: OutlineLabel) => (
    <li key={`${l.name}:${l.line}`}>
      <button
        type="button"
        className={cx(styles.outlineItem, current === l.line && styles.outlineCurrent)}
        aria-current={current === l.line ? 'location' : undefined}
        onClick={() => onJump(l.line)}
        title={`:${l.name.toLowerCase()} — line ${l.line + 1}${l.incoming > 0 ? ` · reached by ${l.incoming} send${l.incoming === 1 ? '' : 's'} on this board` : ''}`}
      >
        <span className={styles.outlineWord}>:{l.name.toLowerCase()}</span>
        {l.incoming > 0 && <span className={styles.count}>×{l.incoming}</span>}
      </button>
    </li>
  )
  const plainRow = (i: OutlineItem, key: string, extra?: string, struck = false) => (
    <li key={key}>
      <button type="button" className={styles.outlineItem} onClick={() => onJump(i.line)} title={`Line ${i.line + 1}`}>
        <span className={cx(styles.outlineWord, struck && styles.struck)}>{i.text.toLowerCase()}</span>
        {extra && <span className={styles.count}>{extra}</span>}
      </button>
    </li>
  )
  const section = (title: string, children: ReactNode[], empty?: string) =>
    children.length === 0 && !empty ? null : (
      <section className={styles.outlineSection} aria-label={title}>
        <h3 className={styles.outlineHeading}>{title}</h3>
        {children.length === 0 ? <div className={styles.outlineEmpty}>{empty}</div> : <ul className={styles.outlineList}>{children}</ul>}
      </section>
    )

  return (
    <nav className={styles.outline} aria-label="Program outline" data-testid="LabelOutline">
      {section('Name', outline.name ? [plainRow({ text: `@${outline.name.text}`, line: 0 }, 'name')] : [], 'No @name')}
      {section('Events', outline.events.map(labelRow))}
      {section('Labels', outline.labels.map(labelRow), outline.events.length === 0 ? 'No labels yet' : undefined)}
      {section(
        'Zapped',
        outline.zapped.map((z, i) => plainRow({ text: `'${z.text}`, line: z.line }, `z${i}`, undefined, true)),
      )}
      {section(
        'Sends out',
        outline.sends.map((s, i) => plainRow(s, `s${i}`)),
      )}
      {section(
        'Flags',
        outline.flags.map((f, i) => plainRow(f, `f${i}`, FLAG_USE[f.use])),
      )}
    </nav>
  )
}
