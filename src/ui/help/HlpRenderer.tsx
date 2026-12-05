/**
 * Modern view of a ZZT .HLP document (UI-SPEC §18.1): `$` lines become
 * centred headings (15/600), `!target;text` lines become links with ►,
 * `:label;text` lines become anchors, and the text keeps ZZT's fixed-width
 * layout in the CP437 DOS font (Web437).
 */

import type { ReactElement } from 'react'
import { cx } from '../primitives'
import { headingAnchor, labelAnchor } from './hlp'
import type { HlpFileName, HlpLine } from './hlp'
import { hlpLinkTopic } from './topics'
import styles from './Help.module.css'

export interface HlpRendererProps {
  readonly file: HlpFileName
  readonly lines: readonly HlpLine[]
  /** Follow a link: receives a help topic. */
  readonly onNavigate: (topic: string) => void
  /** Label/heading anchor to highlight (lower case), e.g. 'lions'. */
  readonly highlight?: string
  readonly className?: string
}

/** Group consecutive text/blank lines so they render as one pre-formatted block. */
function groups(lines: readonly HlpLine[]): (HlpLine | HlpLine[])[] {
  const out: (HlpLine | HlpLine[])[] = []
  let block: HlpLine[] | null = null
  for (const l of lines) {
    if (l.kind === 'text' || l.kind === 'blank') {
      if (!block) {
        block = []
        out.push(block)
      }
      block.push(l)
    } else {
      block = null
      out.push(l)
    }
  }
  // Trim blank lines at block edges (vertical rhythm comes from CSS).
  return out
    .map((g) => {
      if (!Array.isArray(g)) return g
      let a = 0
      let b = g.length
      while (a < b && g[a].kind === 'blank') a++
      while (b > a && g[b - 1].kind === 'blank') b--
      return g.slice(a, b)
    })
    .filter((g) => !Array.isArray(g) || g.length > 0)
}

export function HlpRenderer({ file, lines, onNavigate, highlight, className }: HlpRendererProps): ReactElement {
  return (
    <div className={cx(styles.hlp, className)}>
      {groups(lines).map((g) => {
        if (Array.isArray(g)) {
          return (
            <pre key={`t${g[0].index}`} className={styles.hlpText}>
              {g.map((l) => l.text).join('\n')}
            </pre>
          )
        }
        const line = g
        switch (line.kind) {
          case 'centred': {
            const anchor = headingAnchor(line.text)
            const decorative = !/[a-z0-9]/i.test(line.text)
            if (decorative) {
              return (
                <div key={line.index} className={styles.hlpRule} aria-hidden="true">
                  {line.text.trim()}
                </div>
              )
            }
            return (
              <h3 key={line.index} className={cx(styles.hlpHeading, highlight === anchor && styles.flash)} data-anchor={anchor}>
                {line.text.trim()}
              </h3>
            )
          }
          case 'label': {
            const anchor = labelAnchor(line.target ?? '')
            return (
              <p
                key={line.index}
                className={cx(styles.hlpLabel, anchor !== '' && highlight === anchor && styles.flash)}
                data-anchor={anchor === '' ? undefined : anchor}
              >
                {line.text}
              </p>
            )
          }
          case 'link': {
            const topic = hlpLinkTopic(file, line)
            const label = line.text.trim() || line.target || 'Link'
            if (topic === null) {
              return (
                <p key={line.index} className={styles.hlpLinkDead}>
                  <span className={styles.hlpArrow} aria-hidden="true">
                    ►
                  </span>
                  {label}
                </p>
              )
            }
            return (
              <p key={line.index} className={styles.hlpLinkRow}>
                <button type="button" className={styles.hlpLink} onClick={() => onNavigate(topic)}>
                  <span className={styles.hlpArrow} aria-hidden="true">
                    ►
                  </span>
                  {label}
                </button>
              </p>
            )
          }
          default:
            return null
        }
      })}
    </div>
  )
}
