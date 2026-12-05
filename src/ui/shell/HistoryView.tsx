/**
 * History (BottomDrawer tab; UI-SPEC §16.1): 28 h rows (type icon, label,
 * board badge, relative time), newest first; the current position is
 * highlighted, redo-able rows are dimmed; click (or Enter) jumps there with
 * history.jumpTo. "Clear history" is in the ⋯ menu (confirm). Empty:
 * "Nothing to undo yet."
 */

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { appStore, useStore } from '../../state/store'
import { scopeProps } from '../input/scope'
import { EmptyState, MenuButton } from '../primitives'
import { EraserIcon, HistoryIcon, LayersIcon, PaintBucketIcon, PasteIcon, PencilIcon, CodeIcon, FlagIcon, TypeIcon, SlidersIcon, MoreIcon } from './icons'
import { useTicker } from './hooks'
import { historyRows, relativeTime } from './historyRows'
import type { HistoryKind } from './historyRows'
import styles from './HistoryView.module.css'

const KIND_ICON: Readonly<Record<HistoryKind, typeof PencilIcon>> = {
  draw: PencilIcon,
  erase: EraserIcon,
  fill: PaintBucketIcon,
  paste: PasteIcon,
  board: LayersIcon,
  code: CodeIcon,
  world: FlagIcon,
  text: TypeIcon,
  stat: SlidersIcon,
  other: HistoryIcon,
}

export function HistoryView() {
  const past = useStore((s) => s.history.past)
  const future = useStore((s) => s.history.future)
  const rows = useMemo(() => historyRows({ past, future }), [past, future])
  useTicker(30_000, rows.length > 0)
  const now = Date.now()
  const currentRow = Math.max(0, rows.findIndex((r) => r.current))
  const [focus, setFocus] = useState<number | null>(null)
  const refs = useRef<Array<HTMLLIElement | null>>([])
  const active = focus !== null && focus < rows.length ? focus : currentRow

  useEffect(() => {
    refs.current[currentRow]?.scrollIntoView?.({ block: 'nearest' })
  }, [currentRow, rows.length])

  if (rows.length === 0) {
    return (
      <div className={styles.view} {...scopeProps('list')}>
        <EmptyState size="sm" icon={<HistoryIcon />} title="Nothing to undo yet." description="Every change you make shows up here; click a row to go back to it." />
      </div>
    )
  }

  const jump = (index: number) => {
    appStore.getState().history.jumpTo(index)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    let next = -1
    if (e.key === 'ArrowDown') next = Math.min(rows.length - 1, active + 1)
    else if (e.key === 'ArrowUp') next = Math.max(0, active - 1)
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = rows.length - 1
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      jump(rows[active].index)
      return
    }
    if (next < 0) return
    e.preventDefault()
    setFocus(next)
    refs.current[next]?.focus()
  }

  return (
    <div className={styles.view}>
      <div className={styles.toolbar}>
        <span className={styles.count}>
          {past.length} change{past.length === 1 ? '' : 's'}
          {future.length > 0 ? ` · ${future.length} to redo` : ''}
        </span>
        <MenuButton
          label="History options"
          iconOnly
          icon={<MoreIcon />}
          iconSize="sm"
          placement="bottom-end"
          items={[
            {
              id: 'clear',
              label: 'Clear history…',
              danger: true,
              onSelect: () =>
                appStore.getState().view.openDialog({
                  kind: 'confirm',
                  props: {
                    title: 'Clear history?',
                    message: 'Undo and redo forget every change so far. The world itself stays exactly as it is now. This cannot be undone.',
                    confirmLabel: 'Clear history',
                    tone: 'danger',
                    onConfirm: () => appStore.getState().history.clear(),
                  },
                }),
            },
          ]}
        />
      </div>
      <ul role="listbox" aria-label="History" className={styles.list} onKeyDown={onKeyDown} {...scopeProps('list')}>
        {rows.map((r, i) => {
          const Icon = KIND_ICON[r.kind]
          return (
            <li
              key={`${r.index}-${r.redoable ? 'r' : 'p'}`}
              ref={(el) => {
                refs.current[i] = el
              }}
              role="option"
              aria-selected={r.current}
              aria-current={r.current ? 'step' : undefined}
              tabIndex={i === active ? 0 : -1}
              className={styles.row}
              data-current={r.current || undefined}
              data-redo={r.redoable || undefined}
              onClick={() => jump(r.index)}
              onFocus={() => setFocus(i)}
              title={r.redoable ? 'Undone — click to redo up to here' : r.current ? 'You are here' : 'Click to go back to this point'}
            >
              <Icon size={14} className={styles.icon} aria-hidden="true" />
              <span className={styles.label}>{r.label}</span>
              {r.boardIndex !== null && <span className={styles.board}>B{r.boardIndex}</span>}
              <span className={styles.time}>{r.ts !== null ? relativeTime(r.ts, now) : ''}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
