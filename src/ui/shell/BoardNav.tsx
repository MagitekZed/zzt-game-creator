/**
 * BoardNav (UI-SPEC §2.4 item 4): `‹` · pill `[3 · Dungeon entrance ▾]` · `›`.
 * Arrows = previous/next board (board.prev / board.next, PgUp/PgDn); the pill
 * opens the Board switcher (§13.3): a 520 w popover with a search field and
 * one row per board (thumbnail, `3 · Cave`, badges). Digits match board
 * numbers first; ↑/↓ move, Enter opens, Esc closes; the last row adds a
 * board (ZZT habit).
 */

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { bstrToUnicode } from '../../core/cp437'
import type { UiDiagnostic } from '../../state/types'
import { useCommandRegistry } from '../../state/commands'
import { appStore, useStore } from '../../state/store'
import { useCommandEnabled, useRunCommand } from '../input/useCommand'
import { useFirstKeyLabel } from './hooks'
import { Badge, IconButton, Input, Popover } from '../primitives'
import { BoardThumb } from './BoardThumb'
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, DarkIcon, LEVEL_ICONS, PlusIcon, SearchIcon, TimerIcon } from './icons'
import { boardItems } from './palette'
import { shellStore, useShell } from './shellStore'
import styles from './BoardNav.module.css'

function boardTitle(i: number): string {
  const b = appStore.getState().doc.world.boards[i]
  const t = b ? bstrToUnicode(b.title) : ''
  return t || (i === 0 ? 'Title screen' : 'Untitled')
}

/** Go to a board through the owning command when it exists, else directly. */
function useGoBoard(): (dir: 1 | -1) => void {
  const registry = useCommandRegistry()
  const run = useRunCommand()
  return (dir) => {
    const id = dir > 0 ? 'board.next' : 'board.prev'
    // board.prev/next belong to WP7; fall back to the editor action while they are missing.
    if (registry.has(id) && run(id, undefined, 'button')) return
    const s = appStore.getState()
    const target = s.editor.boardIndex + dir
    if (target >= 0 && target < s.doc.world.boards.length) s.editor.switchBoard(target, { via: 'nav' })
  }
}

export function BoardNav() {
  const index = useStore((s) => s.editor.boardIndex)
  const count = useStore((s) => s.doc.world.boards.length)
  const title = useStore((s) => {
    const b = s.doc.world.boards[s.editor.boardIndex]
    return b ? bstrToUnicode(b.title) : ''
  })
  const open = useShell((s) => s.switcherOpen)
  const pill = useRef<HTMLButtonElement | null>(null)
  const go = useGoBoard()
  const prevKey = useFirstKeyLabel('board.prev')
  const nextKey = useFirstKeyLabel('board.next')
  const switcherKey = useFirstKeyLabel('board.switcher')
  const shown = title || (index === 0 ? 'Title screen' : 'Untitled')

  return (
    <nav className={styles.nav} aria-label="Boards">
      <IconButton
        icon={<ChevronLeftIcon />}
        label="Previous board"
        shortcut={prevKey || 'PgUp'}
        size="md"
        disabled={index <= 0}
        disabledReason="This is the first board"
        onClick={() => go(-1)}
        className={styles.arrow}
      />
      <button
        ref={pill}
        type="button"
        className={styles.pill}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Board ${index}: ${shown} (${count} boards). Switch board${switcherKey ? ` (${switcherKey})` : ''}`}
        title={shown}
        onClick={() => (open ? shellStore.getState().closeSwitcher() : shellStore.getState().openSwitcher())}
      >
        <span className={styles.index}>{index}</span>
        <span className={styles.sep} aria-hidden="true">
          ·
        </span>
        <span className={styles.title}>{shown}</span>
        <ChevronDownIcon size={14} className={styles.chevron} aria-hidden="true" />
      </button>
      <IconButton
        icon={<ChevronRightIcon />}
        label="Next board"
        shortcut={nextKey || 'PgDn'}
        size="md"
        disabled={index >= count - 1}
        disabledReason="This is the last board"
        onClick={() => go(1)}
        className={styles.arrow}
      />
      <BoardSwitcher open={open} anchor={pill} onClose={() => shellStore.getState().closeSwitcher()} />
    </nav>
  )
}

export interface BoardSwitcherProps {
  readonly open: boolean
  readonly anchor: RefObject<HTMLElement | null> | HTMLElement | null
  readonly onClose: () => void
}

export function BoardSwitcher({ open, anchor, onClose }: BoardSwitcherProps) {
  return (
    <Popover open={open} anchor={anchor} onClose={onClose} width={520} placement="bottom" aria-label="Switch board" padded={false}>
      {open && <SwitcherBody onClose={onClose} />}
    </Popover>
  )
}

function worstProblem(list: readonly UiDiagnostic[] | undefined, ignored: readonly string[]): { level: 'blocker' | 'error' | 'warning'; count: number } | null {
  if (!list) return null
  const live = list.filter((d) => !ignored.includes(d.id))
  for (const level of ['blocker', 'error', 'warning'] as const) {
    const n = live.filter((d) => d.level === level).length
    if (n > 0) return { level, count: n }
  }
  return null
}

function SwitcherBody({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const world = useStore((s) => s.doc.world)
  const current = useStore((s) => s.editor.boardIndex)
  const byBoard = useStore((s) => s.validation.byBoard)
  const ignored = useStore((s) => s.doc.meta.ignoredDiagnostics)
  const canAdd = useCommandEnabled('board.add')
  const run = useRunCommand()
  const listId = useId()
  const listRef = useRef<HTMLUListElement | null>(null)

  const items = useMemo(() => boardItems(world, query.trim(), current), [world, query, current])
  const rows = canAdd ? items.length + 1 : items.length

  // Start on the current board when the query is empty.
  useEffect(() => {
    if (query.trim() === '') setActive(Math.max(0, items.findIndex((it) => it.action.type === 'board' && it.action.index === current)))
    else setActive(0)
  }, [query])

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-row="${active}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [active])

  const choose = (row: number) => {
    if (row >= items.length) {
      onClose()
      run('board.add', undefined, 'button')
      return
    }
    const it = items[row]
    if (it && it.action.type === 'board') {
      appStore.getState().editor.switchBoard(it.action.index, { via: 'switcher' })
      onClose()
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (rows === 0) return
      setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + rows) % rows)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      choose(active)
    } else if (e.key === 'PageDown' || e.key === 'PageUp') {
      e.preventDefault()
      setActive((a) => Math.max(0, Math.min(rows - 1, a + (e.key === 'PageDown' ? 8 : -8))))
    }
  }

  return (
    <div className={styles.switcher}>
      <div className={styles.search}>
        <Input
          autoFocus
          size="lg"
          leading={<SearchIcon />}
          placeholder="Board number or title"
          aria-label="Find a board"
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={rows > 0 ? `${listId}-${active}` : undefined}
          aria-autocomplete="list"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <ul ref={listRef} id={listId} role="listbox" aria-label="Boards" className={styles.list}>
        {items.map((it, row) => {
          if (it.action.type !== 'board') return null
          const i = it.action.index
          const b = world.boards[i]
          const problem = worstProblem(byBoard[i], ignored)
          const ProblemIcon = problem ? LEVEL_ICONS[problem.level] : null
          return (
            <li
              key={it.key}
              id={`${listId}-${row}`}
              data-row={row}
              role="option"
              aria-selected={row === active}
              aria-current={i === current ? 'true' : undefined}
              className={styles.row}
              data-active={row === active || undefined}
              data-current={i === current || undefined}
              onPointerMove={() => setActive(row)}
              onClick={() => choose(row)}
            >
              {b && <BoardThumb board={b} />}
              <span className={styles.rowIndex}>{i}</span>
              <span className={styles.rowTitle} title={boardTitle(i)}>
                {boardTitle(i)}
              </span>
              <span className={styles.badges}>
                {i === 0 && (
                  <Badge tone="neutral" variant="outline">
                    Title
                  </Badge>
                )}
                {i === world.info.currentBoard && i !== 0 && (
                  <Badge tone="ok" variant="soft">
                    Start
                  </Badge>
                )}
                {b && b.info.isDark !== 0 && (
                  <span className={styles.badgeIcon} title="Dark board">
                    <DarkIcon size={14} aria-label="Dark" />
                  </span>
                )}
                {b && b.info.timeLimitSec > 0 && (
                  <span className={styles.badgeIcon} title={`Time limit ${b.info.timeLimitSec} s`}>
                    <TimerIcon size={14} aria-hidden="true" />
                    {b.info.timeLimitSec}
                  </span>
                )}
                {problem && ProblemIcon && (
                  <span className={styles.problem} data-level={problem.level} title={`${problem.count} ${problem.level}${problem.count === 1 ? '' : 's'}`}>
                    <ProblemIcon size={14} aria-hidden="true" />
                    {problem.count}
                  </span>
                )}
              </span>
            </li>
          )
        })}
        {canAdd && (
          <li
            id={`${listId}-${items.length}`}
            data-row={items.length}
            role="option"
            aria-selected={active === items.length}
            className={styles.row}
            data-active={active === items.length || undefined}
            onPointerMove={() => setActive(items.length)}
            onClick={() => choose(items.length)}
          >
            <span className={styles.addIcon} aria-hidden="true">
              <PlusIcon />
            </span>
            <span className={styles.rowTitle}>Add new board…</span>
          </li>
        )}
      </ul>
      {items.length === 0 && <p className={styles.empty}>No boards match '{query.trim()}'.</p>}
    </div>
  )
}
