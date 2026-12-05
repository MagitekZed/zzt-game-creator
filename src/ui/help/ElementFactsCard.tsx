/**
 * Engine facts for one element (UI-SPEC §18.1): glyph at 3×, behaviour
 * flags, colour rule, stat fields with meanings, OOP kind word, editor menu
 * key, quirks and related rule IDs. Engine values come from src/core/elements.
 */

import type { ReactElement } from 'react'
import { getElement, isDefinedElement } from '../../core/elements'
import { CheckIcon, MinusIcon } from '../icons'
import { Badge, Glyph, cx } from '../primitives'
import { GlossaryTerm } from './GlossaryTerm'
import { attrName, behaviourFlags, colourRule, elementGroup, elementNote, GROUP_LABELS, kindWord, menuKeys, sampleGlyph } from './content/elements'
import type { StatField } from './content/elements'
import { findRule } from './content/rules'
import styles from './Help.module.css'

export interface ElementFactsCardProps {
  readonly elementId: number
  /** Open a related topic (rule IDs). Without it rule IDs are plain text. */
  readonly onNavigate?: (topic: string) => void
  readonly className?: string
}

const FIELD_LABELS: Readonly<Record<StatField, string>> = {
  p1: 'P1',
  p2: 'P2',
  p3: 'P3',
  step: 'Direction',
  cycle: 'Speed',
  code: 'Program',
}

export function ElementFactsCard({ elementId, onNavigate, className }: ElementFactsCardProps): ReactElement {
  const def = getElement(elementId)
  const note = elementNote(elementId)
  const glyph = sampleGlyph(elementId)
  const word = kindWord(def)
  const menu = menuKeys(def)
  const flags = behaviourFlags(def)
  const promptNames = [
    def.param1Name && `P1 “${def.param1Name.replace(/;..$/, '')}”`,
    def.param2Name && `P2 “${def.param2Name.replace(/;..$/, '')}”`,
    def.paramBulletTypeName && `“${def.paramBulletTypeName}”`,
    def.paramDirName && `“${def.paramDirName}”`,
    def.paramBoardName && `“${def.paramBoardName}”`,
    def.paramTextName && `“${def.paramTextName}”`,
  ].filter((s): s is string => typeof s === 'string' && s !== '')

  return (
    <section className={cx(styles.facts, className)} aria-label={`Engine facts: ${def.displayName}`}>
      <header className={styles.factsHeader}>
        <span className={styles.factsGlyph}>
          <Glyph char={glyph.char} attr={glyph.attr} scale={3} label={`${def.displayName} glyph, ${attrName(glyph.attr)}`} />
        </span>
        <div className={styles.factsTitle}>
          <h2 className={styles.factsName}>{def.displayName}</h2>
          <p className={styles.factsMeta}>
            Element {def.id} · {GROUP_LABELS[elementGroup(def)]}
            {menu && <> · {menu}</>}
          </p>
          <div className={styles.factsBadges}>
            {def.cycle >= 0 && <Badge preset="stat" />}
            {!isDefinedElement(elementId) && <Badge preset="unsafe" />}
          </div>
        </div>
      </header>
      <p className={styles.factsSummary}>{note.summary}</p>

      <dl className={styles.factsList}>
        <dt>Colour</dt>
        <dd>{colourRule(def)}</dd>
        {word !== null && (
          <>
            <dt>ZZT-OOP kind</dt>
            <dd>
              <code className={styles.mono}>{word}</code>
              {def.color < 0xf0 && def.id !== 0 ? ' (fixed colour)' : ''}
            </dd>
          </>
        )}
        <dt>
          <GlossaryTerm term="stat">Active tile</GlossaryTerm>
        </dt>
        <dd>{def.cycle >= 0 ? `Yes, default speed ${def.cycle}${def.cycle === 0 ? ' (never acts on its own)' : ''}.` : 'No.'}</dd>
        {promptNames.length > 0 && (
          <>
            <dt>ZZT’s editor asks</dt>
            <dd>{promptNames.join(', ')}</dd>
          </>
        )}
      </dl>

      <ul className={styles.flagList} aria-label="Behaviour">
        {flags.map((f) => (
          <li key={f.key} className={cx(styles.flag, f.on ? styles.flagOn : styles.flagOff)} title={f.meaning}>
            <span className={styles.flagIcon} aria-hidden="true">
              {f.on ? <CheckIcon size={14} /> : <MinusIcon size={14} />}
            </span>
            <span>{f.label}</span>
            <span className="zgc-sr-only">{f.on ? ': yes. ' : ': no. '}{f.meaning}</span>
          </li>
        ))}
      </ul>

      {note.fields && note.fields.length > 0 && (
        <>
          <h3 className={styles.overline}>Settings</h3>
          <dl className={styles.factsList}>
            {note.fields.map((f) => (
              <div key={f.field} className={styles.factsRow}>
                <dt>{FIELD_LABELS[f.field]}</dt>
                <dd>{f.meaning}</dd>
              </div>
            ))}
          </dl>
        </>
      )}

      {note.quirks && note.quirks.length > 0 && (
        <>
          <h3 className={styles.overline}>Quirks</h3>
          <ul className={styles.bullets}>
            {note.quirks.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </>
      )}

      {note.rules && note.rules.length > 0 && (
        <p className={styles.factsRules}>
          <span className={styles.overlineInline}>Rules</span>
          {note.rules.map((id) => {
            const rule = findRule(id)
            const label = rule ? `${id}: ${rule.title}` : id
            return onNavigate && rule ? (
              <button key={id} type="button" className={styles.ruleChip} onClick={() => onNavigate(`rules#${rule.id}`)} title={rule.title}>
                {id}
              </button>
            ) : (
              <span key={id} className={styles.ruleChip} title={label}>
                {id}
              </span>
            )
          })}
        </p>
      )}
    </section>
  )
}
