import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Badge, Button, Input, Popover, cx } from '../../primitives'
import { ChevronDownIcon, PlusIcon, SearchIcon, WarningIcon } from '../../icons'
import { useStore, useStoreShallow } from '../../../state/store'
import { boardTitle } from '../logic/format'
import { BoardThumb } from './BoardThumb'
import styles from './widgets.module.css'

export type BoardPickerMode = 'exit' | 'passage'

interface Item {
  readonly index: number
  /** -1 = "None" (exits). */
  readonly title: string
}

/** Board list rows matching `query`: digits match indices first (exact, then prefix), words match titles. */
export function filterBoardItems(items: readonly Item[], query: string): Item[] {
  const q = query.trim().toLowerCase()
  if (q === '') return items.slice()
  if (/^\d+$/.test(q)) {
    const exact = items.filter((it) => it.index >= 0 && String(it.index) === q)
    const prefix = items.filter((it) => it.index >= 0 && String(it.index) !== q && String(it.index).startsWith(q))
    const title = items.filter((it) => it.index >= 0 && !String(it.index).startsWith(q) && it.title.toLowerCase().includes(q))
    return [...exact, ...prefix, ...title]
  }
  return items.filter((it) => (it.index < 0 ? 'none'.startsWith(q) : it.title.toLowerCase().includes(q)))
}

export interface BoardListProps {
  value: number
  mode: BoardPickerMode
  onPick: (index: number) => void
  /** Esc (never clears the value). */
  onCancel?: () => void
  /** "+ New board…" in the footer (creates and selects). */
  onCreate?: () => void
  autoFocus?: boolean
  /** Accessible name of the list. */
  label?: string
  /** Extra footer content (e.g. a checkbox). */
  footer?: ReactNode
}

/**
 * The searchable board list used by BoardPicker and the passage destination
 * popover (UI-SPEC §10.2): search field (combobox), 40 h rows with a 48×35
 * thumbnail, `3 · Dungeon entrance` and START / TITLE / DARK badges. Exits
 * get a "None" row on top; passages list board 0 as `0 · Title screen ⚠`.
 */
export function BoardList({ value, mode, onPick, onCancel, onCreate, autoFocus = true, label = 'Boards', footer }: BoardListProps) {
  const listId = useId()
  const optionId = (i: number): string => `${listId}-opt-${i < 0 ? 'none' : i}`
  const boards = useStoreShallow((s) => s.doc.world.boards.map((b) => boardTitle(b)))
  const startBoard = useStore((s) => s.doc.world.info.currentBoard)
  const dark = useStoreShallow((s) => s.doc.world.boards.map((b) => b.info.isDark !== 0))
  const [query, setQuery] = useState('')
  const items = useMemo<Item[]>(() => {
    const all: Item[] = boards.map((title, index) => ({ index, title }))
    return mode === 'exit' ? [{ index: -1, title: 'None' }, ...all.slice(1)] : all
  }, [boards, mode])
  const shown = useMemo(() => filterBoardItems(items, query), [items, query])
  const initial = (): number => {
    const want = mode === 'exit' && value === 0 ? -1 : value
    return Math.max(0, shown.findIndex((it) => it.index === want))
  }
  const [active, setActive] = useState(initial)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLUListElement | null>(null)

  useEffect(() => {
    setActive((a) => Math.min(a, Math.max(0, shown.length - 1)))
  }, [shown.length])

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus({ preventScroll: true })
  }, [autoFocus])

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-active="true"]`)
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' })
  }, [active])

  const pick = (it: Item | undefined): void => {
    if (!it) return
    onPick(it.index < 0 ? 0 : it.index)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setActive((a) => Math.min(shown.length - 1, a + 1))
        return
      case 'ArrowUp':
        e.preventDefault()
        setActive((a) => Math.max(0, a - 1))
        return
      case 'PageDown':
        e.preventDefault()
        setActive((a) => Math.min(shown.length - 1, a + 7))
        return
      case 'PageUp':
        e.preventDefault()
        setActive((a) => Math.max(0, a - 7))
        return
      case 'Enter':
        e.preventDefault()
        pick(shown[active])
        return
      case 'Escape':
        if (onCancel) {
          e.preventDefault()
          e.stopPropagation()
          onCancel()
        }
        return
    }
  }

  const want = mode === 'exit' && value === 0 ? -1 : value
  return (
    <div className={styles.list}>
      <Input
        ref={inputRef}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setActive(0)
        }}
        onKeyDown={onKeyDown}
        placeholder="Search boards or type a number"
        leading={<SearchIcon size={14} aria-hidden="true" />}
        role="combobox"
        aria-label={`${label}: search`}
        aria-expanded={true}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown[active] ? optionId(shown[active].index) : undefined}
      />
      <ul id={listId} role="listbox" aria-label={label} className={styles.listbox} ref={listRef}>
        {shown.length === 0 && <li className={styles.empty}>No board matches “{query}”.</li>}
        {shown.map((it, k) => {
          const selected = it.index === want
          return (
            <li
              key={it.index}
              id={optionId(it.index)}
              role="option"
              aria-selected={selected}
              data-active={k === active}
              className={cx(styles.option, k === active && styles.optionActive, selected && styles.optionSelected)}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(k)}
              onClick={() => pick(it)}
            >
              {it.index < 0 ? (
                <span className={styles.optionNone} aria-hidden="true">
                  —
                </span>
              ) : (
                <BoardThumb boardIndex={it.index} />
              )}
              <span className={styles.optionName}>
                {it.index < 0 ? (
                  'None'
                ) : (
                  <>
                    <span className={styles.pickerIndex}>{it.index}</span> · {it.title}
                  </>
                )}
              </span>
              <span className={styles.optionBadges}>
                {it.index === 0 && mode === 'passage' && (
                  <span title="Destination 0 is the title screen, not “nowhere” (P-PASS-3)">
                    <WarningIcon size={14} aria-label="Warning: the title screen" />
                  </span>
                )}
                {it.index === 0 && <Badge tone="neutral">TITLE</Badge>}
                {it.index >= 0 && it.index === startBoard && <Badge tone="accent">START</Badge>}
                {it.index >= 0 && dark[it.index] && <Badge tone="info">DARK</Badge>}
              </span>
            </li>
          )
        })}
      </ul>
      {(onCreate || footer) && (
        <div className={styles.listFooter}>
          {footer ?? <span />}
          {onCreate && (
            <Button size="sm" variant="ghost" icon={<PlusIcon size={14} aria-hidden="true" />} onClick={onCreate}>
              New board…
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

export interface BoardPickerProps {
  value: number
  onChange: (index: number) => void
  mode: BoardPickerMode
  /** Accessible name, e.g. "Leads to" or "North exit". */
  label: string
  /** "+ New board…": create a board and return its index (or null when refused). */
  onCreateBoard?: () => number | null
  disabled?: boolean
  className?: string
  /** Extra content before the text (e.g. an exit status glyph). */
  leading?: ReactNode
  /** Open the list at mount (placement prompts). */
  defaultOpen?: boolean
  /** Narrow trigger (compass sides): no chevron, tighter padding; the full name is in the tooltip. */
  compact?: boolean
  /** Opens the list (and focuses the trigger) whenever this number changes after mount, e.g. a fix's "Choose destination…" request. */
  openRequest?: number
}

/** Board combobox (UI-SPEC §10.2): h28 trigger, 360 w popover with BoardList. Esc cancels and never clears. */
export function BoardPicker({ value, onChange, mode, label, onCreateBoard, disabled, className, leading, defaultOpen, compact, openRequest }: BoardPickerProps) {
  const [open, setOpen] = useState(!!defaultOpen && !disabled)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const seenRequest = useRef(openRequest)
  useEffect(() => {
    if (openRequest === undefined || openRequest === seenRequest.current) return
    seenRequest.current = openRequest
    if (disabled) return
    // Focus the trigger first so the popover returns focus there when it closes.
    triggerRef.current?.focus({ preventScroll: false })
    setOpen(true)
  }, [openRequest, disabled])
  const title = useStore((s) => (value < s.doc.world.boards.length ? boardTitle(s.doc.world.boards[value]) : null))
  const text =
    mode === 'exit' && value === 0 ? (
      <span className={styles.muted}>None</span>
    ) : title === null ? (
      <>
        <span className={styles.pickerIndex}>{value}</span> · missing board
      </>
    ) : (
      <>
        <span className={styles.pickerIndex}>{value}</span> · {title}
      </>
    )
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={cx(styles.pickerTrigger, compact && styles.pickerCompact, className)}
        title={mode === 'exit' && value === 0 ? `${label}: none` : `${label}: ${value} · ${title ?? 'missing board'}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${mode === 'exit' && value === 0 ? 'none' : `board ${value}${title ? `, ${title}` : ', missing'}`}`}
        aria-disabled={disabled || undefined}
        onClick={() => !disabled && setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'ArrowDown' || e.key === 'F4')) {
            e.preventDefault()
            setOpen(true)
          }
        }}
      >
        {leading}
        <span className={styles.pickerText}>{text}</span>
        {!compact && (
          <span className={styles.pickerChevron} aria-hidden="true">
            <ChevronDownIcon size={14} />
          </span>
        )}
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={triggerRef} width={360} aria-label={label} placement="bottom-start">
        <BoardList
          value={value}
          mode={mode}
          label={label}
          onPick={(i) => {
            setOpen(false)
            if (i !== value) onChange(i)
          }}
          onCancel={() => setOpen(false)}
          onCreate={
            onCreateBoard
              ? () => {
                  const i = onCreateBoard()
                  setOpen(false)
                  if (i !== null && i !== value) onChange(i)
                }
              : undefined
          }
        />
      </Popover>
    </>
  )
}
