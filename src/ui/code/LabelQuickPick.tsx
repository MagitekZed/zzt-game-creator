/**
 * Label quick-pick (UI-SPEC §11.6, Alt+L): type to filter the program's
 * labels, ↑/↓ to choose, Enter to jump.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Input, Popover } from '../primitives'
import type { AnchorProp } from '../primitives'
import { SearchIcon } from '../icons'
import styles from './CodePanel.module.css'

export interface LabelPickItem {
  readonly name: string
  readonly line: number
  readonly zapped: boolean
  readonly event: boolean
}

export interface LabelQuickPickProps {
  readonly open: boolean
  readonly anchor: AnchorProp
  readonly items: readonly LabelPickItem[]
  /** Jump to a 0-based line. */
  readonly onPick: (line: number) => void
  readonly onClose: () => void
}

let pickId = 0

export function LabelQuickPick({ open, anchor, items, onPick, onClose }: LabelQuickPickProps) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const input = useRef<HTMLInputElement | null>(null)
  const id = useMemo(() => `zgc-label-pick-${++pickId}`, [])
  useEffect(() => {
    if (open) {
      setQuery('')
      setIndex(0)
    }
  }, [open])
  const filtered = useMemo(() => {
    const q = query.trim().replace(/^[:']/, '').toUpperCase()
    return q === '' ? items : items.filter((i) => i.name.includes(q))
  }, [items, query])
  const pick = (i: number): void => {
    const item = filtered[i]
    if (!item) return
    onPick(item.line)
    onClose()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const n = filtered.length
      if (n > 0) setIndex((v) => (v + (e.key === 'ArrowDown' ? 1 : n - 1)) % n)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      pick(index)
    }
  }
  const active = filtered[Math.min(index, filtered.length - 1)]
  return (
    <Popover open={open} onClose={() => onClose()} anchor={anchor} placement="bottom-start" width={300} title="Go to label" initialFocus={input}>
      <Input
        ref={input}
        aria-label="Label name"
        placeholder="Type a label…"
        leading={<SearchIcon />}
        mono
        value={query}
        onChange={(e) => {
          setQuery(e.currentTarget.value)
          setIndex(0)
        }}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-expanded
        aria-controls={id}
        aria-activedescendant={active ? `${id}-${active.line}` : undefined}
        autoComplete="off"
        spellCheck={false}
      />
      {filtered.length === 0 ? (
        <div className={styles.outlineEmpty} style={{ padding: '8px 0 0' }}>
          {items.length === 0 ? 'This program has no labels.' : 'No label matches.'}
        </div>
      ) : (
        <ul className={styles.pickList} role="listbox" id={id} aria-label="Labels">
          {filtered.map((item, i) => (
            <li
              key={`${item.name}:${item.line}`}
              id={`${id}-${item.line}`}
              role="option"
              aria-selected={i === index}
              className={styles.pickItem}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
              onMouseEnter={() => setIndex(i)}
            >
              <span className={`${styles.pickName} ${item.zapped ? styles.struck : ''}`}>
                {item.zapped ? "'" : ':'}
                {item.name.toLowerCase()}
              </span>
              {item.event && <span className={styles.count}>event</span>}
              <span className={styles.pickLine}>line {item.line + 1}</span>
            </li>
          ))}
        </ul>
      )}
    </Popover>
  )
}
