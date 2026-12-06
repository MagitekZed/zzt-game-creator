/**
 * Boards tab of the LeftDock (UI-SPEC §13.1): toolbar ([+ Add ▾], filter,
 * compact), the title screen pinned on top, one BoardRow per board with a
 * 120×50 thumbnail, meta, badges, problems and a size bar, the board context
 * menu, inline rename, drag-to-reorder and the "n / 101 boards" footer.
 *
 * Keyboard (§13.1, §20.4 lists): ↑/↓ Home End move, Enter opens, Space shows,
 * F2 renames, Del deletes, Alt+↑/↓ moves the board, Ctrl+D duplicates,
 * Insert adds after, Shift+F10 / ContextMenu opens the menu, letters and
 * digits type-ahead. The list is a role="grid" (focus scope 'list').
 */

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { MAX_BOARD_BYTES, MAX_BOARDS } from '../../core/model'
import { boardBudget } from '../../core/validate'
import { getState, useStore } from '../../state/store'
import { Badge, Button, ContextMenu, Input, IconButton, MenuButton, Tooltip, cx } from '../primitives'
import type { MenuEntry, Point } from '../primitives'
import { BanIcon, ChevronDownIcon, DarkIcon, LEVEL_ICONS, MinimizeIcon, MoreIcon, PlusIcon, SearchIcon, TimerIcon, GripIcon } from '../icons'
import { BoardThumbnail } from './BoardThumbnail'
import { BoardLinksDialog, TitleScreenDialog, addBoardAndRename, addMenuItems, boardMenuItems, openBoard } from './BoardMenu'
import { duplicateBoardAt, moveBoardTo, renameBoard } from './boardOps'
import { onRenameRequest, takeRenameRequest } from './boardsUi'
import { boardLabel, boardTitleText, formatBytes } from './names'
import { problemText, selectBoardProblems } from './problems'
import styles from './BoardsTab.module.css'

const BOARD_LIMIT_REASON = `ZZT allows ${MAX_BOARDS} boards including the title screen`
/** Whether a board matches the filter text (index digits or title words). */
export function matchesFilter(index: number, title: string, filter: string): boolean {
  const f = filter.trim().toLowerCase()
  if (f === '') return true
  if (/^\d+$/.test(f)) return String(index).startsWith(f) || title.toLowerCase().includes(f)
  return title.toLowerCase().includes(f)
}

/** Where a dragged board lands: "before row k" → the moveBoard target index (never 0). */
export function dropTarget(from: number, insertBefore: number): number {
  const to = insertBefore > from ? insertBefore - 1 : insertBefore
  return Math.max(1, to)
}

interface DragState {
  readonly from: number
  readonly insertBefore: number
  readonly active: boolean
}

export function BoardsTab() {
  const count = useStore((s) => s.doc.world.boards.length)
  const current = useStore((s) => s.editor.boardIndex)
  const world = useStore((s) => s.doc.world)
  const [filter, setFilter] = useState('')
  const [compact, setCompact] = useState(false)
  const [active, setActive] = useState(current)
  const [renaming, setRenaming] = useState<number | null>(null)
  const [menu, setMenu] = useState<{ index: number; at: Point } | null>(null)
  const [links, setLinks] = useState<number | null>(null)
  const [titleDialog, setTitleDialog] = useState(false)
  const [drag, setDrag] = useState<DragState | null>(null)
  /** Ends the drag in progress without committing (pointercancel, unmount, a new press). */
  const abortDrag = useRef<(() => void) | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)
  const typeAhead = useRef<{ text: string; at: number }>({ text: '', at: 0 })
  const suppressClick = useRef(false)
  const gridId = useId()
  const full = count >= MAX_BOARDS

  const visible = useMemo(() => {
    const out: number[] = []
    for (let i = 0; i < world.boards.length; i++) if (matchesFilter(i, boardTitleText(world.boards[i]), filter)) out.push(i)
    return out
  }, [world, filter])

  // Keep the active row valid and following the current board when it changes elsewhere.
  useEffect(() => setActive(current), [current])
  useEffect(() => {
    if (active >= count) setActive(Math.max(0, count - 1))
  }, [active, count])

  // Inline rename for boards just added (commands, AddBoardMenu, Insert).
  useEffect(() => {
    const take = () => {
      const i = takeRenameRequest()
      if (i !== null) {
        setFilter('')
        setActive(i)
        setRenaming(i)
      }
    }
    take()
    return onRenameRequest(take)
  }, [])

  // A drag never outlives the list: its window listeners and scroll loop go with it.
  useEffect(() => () => abortDrag.current?.(), [])

  // Scroll the active row into view.
  useEffect(() => {
    const el = document.getElementById(`${gridId}-cell-${active}`)
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [active, gridId])

  const cellId = (i: number) => `${gridId}-cell-${i}`
  const focusGrid = () => gridRef.current?.focus({ preventScroll: true })

  const openMenuAt = useCallback((index: number, at: Point) => {
    setActive(index)
    setMenu({ index, at })
  }, [])

  const select = useCallback((index: number) => {
    setActive(index)
    getState().editor.switchBoard(index, { via: 'list' })
  }, [])

  const finishRename = useCallback(
    (index: number, text: string | null) => {
      setRenaming(null)
      if (text !== null) renameBoard(getState, index, text)
      requestAnimationFrame?.(() => focusGrid())
    },
    [],
  )

  const moveActive = (delta: number) => {
    if (visible.length === 0) return
    const pos = visible.indexOf(active)
    const next = visible[Math.max(0, Math.min(visible.length - 1, (pos < 0 ? 0 : pos) + delta))]
    setActive(next)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return // inline rename input handles its own keys
    const key = e.key
    const mod = e.ctrlKey || e.metaKey
    if (e.altKey && (key === 'ArrowUp' || key === 'ArrowDown')) {
      e.preventDefault()
      const to = active + (key === 'ArrowUp' ? -1 : 1)
      if (active === 0 || to < 1 || to >= count) return
      const out = moveBoardTo(getState, active, to)
      if (out.ok) setActive(to)
      return
    }
    if (mod && !e.altKey && key.toLowerCase() === 'd') {
      e.preventDefault()
      const out = duplicateBoardAt(getState, active)
      if (out.ok) setActive(out.value)
      return
    }
    if (mod || e.altKey) return
    switch (key) {
      case 'ArrowUp':
        e.preventDefault()
        moveActive(-1)
        return
      case 'ArrowDown':
        e.preventDefault()
        moveActive(1)
        return
      case 'Home':
        e.preventDefault()
        if (visible.length) setActive(visible[0])
        return
      case 'End':
        e.preventDefault()
        if (visible.length) setActive(visible[visible.length - 1])
        return
      case 'PageUp':
        e.preventDefault()
        moveActive(-8)
        return
      case 'PageDown':
        e.preventDefault()
        moveActive(8)
        return
      case 'Enter':
        e.preventDefault()
        openBoard(active)
        return
      case ' ':
        e.preventDefault()
        select(active)
        return
      case 'F2':
        e.preventDefault()
        if (getState().doc.world.boards[active]?.parseError === undefined) setRenaming(active)
        return
      case 'Delete':
        e.preventDefault()
        if (active !== 0) getState().view.openDialog({ kind: 'deleteBoard', props: { boardIndex: active } })
        return
      case 'Insert':
        e.preventDefault()
        addBoardAndRename(active)
        return
      case 'ContextMenu':
        e.preventDefault()
        openMenuFromKeyboard()
        return
      case 'F10':
        if (e.shiftKey) {
          e.preventDefault()
          openMenuFromKeyboard()
        }
        return
      default:
        if (key.length === 1 && key !== ' ') {
          e.preventDefault()
          runTypeAhead(key)
        }
    }
  }

  const openMenuFromKeyboard = () => {
    const el = document.getElementById(cellId(active))
    const r = el?.getBoundingClientRect()
    openMenuAt(active, r ? { x: r.left + 24, y: r.top + Math.min(24, r.height / 2) } : { x: 0, y: 0 })
  }

  const runTypeAhead = (ch: string) => {
    const now = Date.now()
    const t = typeAhead.current
    t.text = now - t.at > 700 ? ch : t.text + ch
    t.at = now
    const q = t.text.toLowerCase()
    const boards = getState().doc.world.boards
    const startPos = Math.max(0, visible.indexOf(active))
    const ordered = [...visible.slice(startPos + (q.length === 1 ? 1 : 0)), ...visible.slice(0, startPos + (q.length === 1 ? 1 : 0))]
    const byIndex = /^\d+$/.test(q) ? ordered.find((i) => String(i).startsWith(q)) : undefined
    const hit = byIndex ?? ordered.find((i) => boardLabel(boards[i], i).toLowerCase().startsWith(q))
    if (hit !== undefined) setActive(hit)
  }

  // -------------------------------------------------------------------------
  // Drag to reorder (pointer events; 2 px accent insertion line; auto-scroll)
  // -------------------------------------------------------------------------

  const startDrag = (e: ReactPointerEvent<HTMLDivElement>, index: number) => {
    if (e.button !== 0 || index === 0 || filter.trim() !== '' || renaming !== null) return
    if ((e.target as HTMLElement).closest('button, input')) return
    abortDrag.current?.()
    const startY = e.clientY
    let state: DragState = { from: index, insertBefore: index, active: false }
    let lastY = startY
    let raf = 0
    const insertionAt = (y: number): number => {
      const rows = gridRef.current?.querySelectorAll<HTMLElement>('[data-board-row]') ?? []
      for (const row of rows) {
        const i = Number(row.dataset.boardRow)
        if (i === 0) continue
        const r = row.getBoundingClientRect()
        if (y < r.top + r.height / 2) return i
      }
      return getState().doc.world.boards.length
    }
    const scrollLoop = () => {
      const grid = gridRef.current
      if (grid && state.active) {
        const r = grid.getBoundingClientRect()
        if (lastY < r.top + 24) grid.scrollTop -= 8
        else if (lastY > r.bottom - 24) grid.scrollTop += 8
        const ins = insertionAt(lastY)
        if (ins !== state.insertBefore) {
          state = { ...state, insertBefore: ins }
          setDrag(state)
        }
      }
      raf = requestAnimationFrame(scrollLoop)
    }
    const onMove = (ev: PointerEvent) => {
      lastY = ev.clientY
      if (!state.active) {
        if (Math.abs(ev.clientY - startY) < 4) return
        state = { ...state, active: true }
        raf = requestAnimationFrame(scrollLoop)
      }
      const ins = insertionAt(ev.clientY)
      if (ins !== state.insertBefore || !state.active) state = { ...state, insertBefore: ins }
      setDrag(state)
    }
    const end = (commit: boolean) => {
      abortDrag.current = null
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      cancelAnimationFrame(raf)
      setDrag(null)
      if (!state.active) return
      suppressClick.current = true
      setTimeout(() => (suppressClick.current = false), 0)
      if (!commit) return
      const to = dropTarget(state.from, state.insertBefore)
      if (to !== state.from && to < getState().doc.world.boards.length) {
        const out = moveBoardTo(getState, state.from, to)
        if (out.ok) setActive(to)
      }
    }
    const onUp = () => end(true)
    // The browser took the gesture over (touch scroll, pen lifted out of range): nothing is committed.
    const onCancel = () => end(false)
    const onKey = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault()
        ev.stopPropagation()
        end(false)
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
    abortDrag.current = () => end(false)
  }

  const menuItems: MenuEntry[] = menu
    ? boardMenuItems({
        index: menu.index,
        onRename: () => setRenaming(menu.index),
        onFindLinks: () => setLinks(menu.index),
        onUseAsTitle: () => setTitleDialog(true),
      })
    : []

  const dropBefore = drag?.active ? drag.insertBefore : null
  const rowProps = (i: number) => ({
    index: i,
    current: i === current,
    active: i === active,
    compact,
    renaming: renaming === i,
    dragging: drag?.active === true && drag.from === i,
    dropBefore: dropBefore === i && drag !== null && i !== drag.from && i !== drag.from + 1,
    dropAfter: dropBefore === count && i === count - 1 && drag !== null && drag.from !== count - 1,
    cellId: cellId(i),
    onSelect: (idx: number) => {
      if (suppressClick.current) return
      select(idx)
      focusGrid()
    },
    onOpen: openBoard,
    onStartRename: (idx: number) => setRenaming(idx),
    onFinishRename: finishRename,
    onMenu: openMenuAt,
    onPointerDown: startDrag,
  })

  const title = visible.filter((i) => i === 0)
  const rest = visible.filter((i) => i !== 0)

  return (
    <div className={styles.tab}>
      <div className={styles.toolbar}>
        <div className={styles.split}>
          <Button size="md" variant="secondary" icon={<PlusIcon />} disabled={full} disabledReason={BOARD_LIMIT_REASON} onClick={() => addBoardAndRename(current)} className={styles.splitMain}>
            Add
          </Button>
          <MenuButton
            label="More ways to add a board"
            iconOnly
            icon={<ChevronDownIcon size={14} />}
            iconVariant="secondary"
            disabled={full}
            disabledReason={BOARD_LIMIT_REASON}
            items={addMenuItems(current)}
            className={styles.splitCaret}
          />
        </div>
        <Input
          aria-label="Filter boards"
          placeholder="Filter"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          leading={<SearchIcon size={14} />}
          fieldClassName={styles.filter}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && filter !== '') {
              e.preventDefault()
              setFilter('')
            } else if (e.key === 'ArrowDown') {
              e.preventDefault()
              focusGrid()
            }
          }}
        />
        <IconButton icon={<MinimizeIcon />} label="Compact rows" pressed={compact} onClick={() => setCompact(!compact)} />
      </div>
      <div
        ref={gridRef}
        className={styles.grid}
        role="grid"
        aria-label="Boards"
        aria-rowcount={count}
        aria-activedescendant={visible.includes(active) ? cellId(active) : undefined}
        tabIndex={0}
        onKeyDown={onKeyDown}
      >
        {title.length > 0 && (
          <div role="rowgroup" className={styles.group}>
            <div className={styles.groupLabel} aria-hidden="true">
              Title screen
            </div>
            <BoardRow {...rowProps(0)} />
          </div>
        )}
        <div role="rowgroup" className={styles.group}>
          {title.length > 0 && rest.length > 0 && <div className={styles.divider} aria-hidden="true" />}
          {rest.map((i) => (
            <BoardRow key={i} {...rowProps(i)} />
          ))}
          {visible.length === 0 && <p className={styles.empty}>No board matches '{filter}'.</p>}
        </div>
      </div>
      <div className={styles.footer}>
        <span className={styles.count}>
          {count} / {MAX_BOARDS} boards
        </span>
      </div>
      <ContextMenu items={menuItems} position={menu?.at ?? null} onClose={() => setMenu(null)} aria-label={menu ? `Board ${menu.index} menu` : 'Board menu'} />
      {links !== null && <BoardLinksDialog index={links} onClose={() => setLinks(null)} />}
      {titleDialog && <TitleScreenDialog onClose={() => setTitleDialog(false)} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// BoardRow
// ---------------------------------------------------------------------------

interface BoardRowProps {
  readonly index: number
  readonly current: boolean
  readonly active: boolean
  readonly compact: boolean
  readonly renaming: boolean
  readonly dragging: boolean
  readonly dropBefore: boolean
  readonly dropAfter: boolean
  readonly cellId: string
  readonly onSelect: (index: number) => void
  readonly onOpen: (index: number) => void
  readonly onStartRename: (index: number) => void
  readonly onFinishRename: (index: number, text: string | null) => void
  readonly onMenu: (index: number, at: Point) => void
  readonly onPointerDown: (e: ReactPointerEvent<HTMLDivElement>, index: number) => void
}

export const BoardRow = memo(function BoardRow({
  index,
  current,
  active,
  compact,
  renaming,
  dragging,
  dropBefore,
  dropAfter,
  cellId,
  onSelect,
  onOpen,
  onStartRename,
  onFinishRename,
  onMenu,
  onPointerDown,
}: BoardRowProps) {
  const board = useStore((s) => s.doc.world.boards[index])
  const isStart = useStore((s) => s.doc.world.info.currentBoard === index)
  // Blockers, errors and warnings among every finding on the board (validator, located world findings and code lint),
  // ignored ones excluded (§13.1, §14.1); tidy-ups never make a dot (r3-2).
  const problems = useStore((s) => selectBoardProblems(s, index))
  const warnBytes = useStore((s) => s.prefs.meterThresholds.bytes)
  const budget = useMemo(() => (board ? boardBudget(board) : null), [board])
  if (!board || !budget) return null
  const title = boardTitleText(board)
  const label = boardLabel(board, index)
  const stats = board.stats.length - 1
  const readOnly = board.parseError !== undefined
  const sizeLevel = budget.bytes > MAX_BOARD_BYTES ? 'block' : budget.bytes >= warnBytes ? 'warn' : 'normal'
  const sizePct = Math.min(100, (budget.bytes / MAX_BOARD_BYTES) * 100)
  const meta = `${stats} ${stats === 1 ? 'stat' : 'stats'} · ${formatBytes(budget.bytes)}`
  const ProblemIcon = problems ? LEVEL_ICONS[problems.level] : null
  const describe = [
    `Board ${index}, ${label}`,
    current ? 'current' : '',
    isStart ? 'starting board' : '',
    board.info.isDark !== 0 ? 'dark' : '',
    board.info.timeLimitSec > 0 ? `time limit ${board.info.timeLimitSec} seconds` : '',
    board.info.maxShots === 0 ? "player can't shoot" : '',
    readOnly ? 'read-only' : '',
    meta,
    problems ? problemText(problems) : '',
  ]
    .filter(Boolean)
    .join(', ')

  return (
    <div
      role="row"
      data-board-row={index}
      aria-selected={current}
      className={cx(
        styles.row,
        compact && styles.compact,
        current && styles.current,
        active && styles.active,
        dragging && styles.dragging,
        dropBefore && styles.dropBefore,
        dropAfter && styles.dropAfter,
      )}
      onPointerDown={(e) => onPointerDown(e, index)}
      onClick={() => onSelect(index)}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest('[data-title]') && !readOnly) onStartRename(index)
        else onOpen(index)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        onMenu(index, { x: e.clientX, y: e.clientY })
      }}
    >
      <div role="gridcell" id={cellId} aria-label={describe} className={styles.cell}>
        {index !== 0 && (
          <span className={styles.grip} aria-hidden="true">
            <GripIcon size={12} />
          </span>
        )}
        {!compact && <BoardThumbnail boardIndex={index} scale={2} className={styles.thumb} />}
        <div className={styles.main}>
          <div className={styles.line}>
            <span className={styles.index}>{index}</span>
            {renaming ? (
              <RenameField initial={title} onDone={(t) => onFinishRename(index, t)} />
            ) : (
              <Tooltip content={title || label} describe={false}>
                <span className={cx(styles.title, title === '' && styles.untitled)} data-title="">
                  {label}
                </span>
              </Tooltip>
            )}
            {problems && ProblemIcon && (
              <span className={cx(styles.problems, styles[problems.level])} title={problemText(problems)}>
                <ProblemIcon size={12} />
                {problems.count}
              </span>
            )}
          </div>
          {!compact && (
            <div className={styles.meta}>
              <span>{meta}</span>
              {isStart && (
                <Badge tone="ok" variant="outline">
                  START
                </Badge>
              )}
              {board.info.isDark !== 0 && (
                <span className={styles.badgeIcon} title="Dark room">
                  <DarkIcon size={12} />
                </span>
              )}
              {board.info.timeLimitSec > 0 && (
                <span className={styles.badgeIcon} title={`Time limit ${board.info.timeLimitSec} s`}>
                  <TimerIcon size={12} />
                  {board.info.timeLimitSec}
                </span>
              )}
              {board.info.maxShots === 0 && (
                <span className={styles.badgeIcon} title="The player can't shoot here">
                  <BanIcon size={12} />
                  shots
                </span>
              )}
              {readOnly && (
                <Badge tone="block" variant="soft" title="This board could not be read and can't be edited">
                  READ-ONLY
                </Badge>
              )}
            </div>
          )}
        </div>
        {compact && isStart && (
          <Badge tone="ok" variant="outline">
            START
          </Badge>
        )}
        <IconButton
          className={styles.more}
          icon={<MoreIcon />}
          label={`Board ${index} actions`}
          size="sm"
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation()
            const r = e.currentTarget.getBoundingClientRect()
            onMenu(index, { x: r.left, y: r.bottom })
          }}
        />
      </div>
      {!compact && <span className={cx(styles.sizeBar, styles[`size-${sizeLevel}`])} style={{ width: `${sizePct}%` }} aria-hidden="true" />}
    </div>
  )
})

function RenameField({ initial, onDone }: { initial: string; onDone: (text: string | null) => void }) {
  const [text, setText] = useState(initial)
  const done = useRef(false)
  const finish = (t: string | null) => {
    if (done.current) return
    done.current = true
    onDone(t)
  }
  const len = text.length
  return (
    <span className={styles.rename} onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      <Input
        aria-label="Board title"
        value={text}
        maxLength={50}
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => finish(text)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            finish(text)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            finish(null)
          }
        }}
        trailing={<span className={cx(styles.counter, len > 42 && styles.counterWarn)}>{len} / 50</span>}
        fieldClassName={styles.renameField}
      />
    </span>
  )
}
