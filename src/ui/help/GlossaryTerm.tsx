/**
 * A glossary term in running text (UI-SPEC §18.2): dotted underline in
 * --text-3; the plain-language definition appears in a 280 px card after
 * 400 ms on hover or keyboard focus; clicking opens Help at the term.
 *
 *   <GlossaryTerm term="stat">stats</GlossaryTerm>
 */

import type { ReactElement, ReactNode } from 'react'
import { useStore } from '../../state/store'
import { Tooltip, cx } from '../primitives'
import { glossaryEntry } from './content/glossary'
import styles from './Help.module.css'

export interface GlossaryTermProps {
  /** Glossary key or alias: 'stat', 'cycle', 'under', 'title screen', 'flag', 'passage', 'exit', 'bind', 'tick', … */
  readonly term: string
  /** The words shown; defaults to the glossary term. */
  readonly children?: ReactNode
  readonly className?: string
}

export function GlossaryTerm({ term, children, className }: GlossaryTermProps): ReactElement {
  const entry = glossaryEntry(term)
  const openHelp = useStore((s) => s.view.openHelp)
  if (!entry) return <span className={className}>{children ?? term}</span>
  const content = (
    <span className={styles.glossaryCard}>
      <strong className={styles.glossaryCardTerm}>{entry.term}</strong>
      <span>{entry.definition}</span>
    </span>
  )
  return (
    <Tooltip content={content}>
      <button type="button" className={cx(styles.glossaryTerm, className)} onClick={() => openHelp(`glossary#${entry.key}`)}>
        {children ?? entry.term}
      </button>
    </Tooltip>
  )
}
