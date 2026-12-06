import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { getElement } from '../../../core/elements'
import { appStore, useStore } from '../../../state/store'
import type { UiLevel } from '../../../state/types'
import { Badge, Button, ConfirmDialog, EmptyState, Glyph, Input, Meter, Switch, cx } from '../../primitives'
import { ArrowRightIcon, BanIcon, ChevronDownIcon, ChevronUpIcon, LEVEL_ICONS, LayersIcon, LinkIcon, LockIcon, SearchIcon } from '../../icons'
import { cellGlyph, fmtCodeSize } from '../logic/format'
import { LEVEL_LABEL, LEVEL_RANK } from '../logic/diagnostics'
import type { ShownProblem } from '../logic/diagnostics'
import { buildStatRows, canHaveCode, parseStatFilter, rowName, sortRows } from '../logic/statsQuery'
import type { SortKey, StatRow } from '../logic/statsQuery'
import { applyProblemFix, deleteStat, locateStat, moveStatInOrder, openCode, showInspectorTab } from '../actions'
import { useBoardProblems, useIsExpert } from '../hooks'
import { inspectorUi, useInspectorUi } from '../uiStore'
import { resolveInspectedStat } from '../tile/TileInspector'
import shared from '../Inspector.module.css'
import styles from './stats.module.css'

const MAX_ACTIVE = 150

interface Columns {
  readonly order: boolean
  readonly params: boolean
}

function FlagIcons({ row, level }: { row: StatRow; level: UiLevel | null }) {
  const Sev = level ? LEVEL_ICONS[level] : null
  return (
    <span className={styles.flags}>
      {row.shared > 1 && (
        <span title={`Shares code with ${row.shared - 1} other stat${row.shared === 2 ? '' : 's'}`}>
          <LinkIcon size={12} aria-label="shared code" role="img" />
        </span>
      )}
      {row.linked && (
        <span title="Centipede links set">
          <ArrowRightIcon size={12} aria-label="linked" role="img" />
        </span>
      )}
      {row.locked && (
        <span title="Locked at start">
          <LockIcon size={12} aria-label="locked" role="img" />
        </span>
      )}
      {row.stackedWith.length > 0 && (
        <span title={`Stacked with #${row.stackedWith.join(', #')}`}>
          <LayersIcon size={12} aria-label="stacked" role="img" />
        </span>
      )}
      {!row.onBoard && !row.isTimer && (
        <span title="Outside the board">
          <BanIcon size={12} aria-label="off-board" role="img" />
        </span>
      )}
      {Sev && level && (
        <span className={styles[`sev_${level}`]} title={LEVEL_LABEL[level]}>
          <Sev size={12} aria-label={LEVEL_LABEL[level]} role="img" />
        </span>
      )}
    </span>
  )
}

/**
 * Stats tab (UI-SPEC §10.5): every stat of the current board with index,
 * glyph, name, position, speed, (Expert) P1–P3, code size, flags and
 * severity. Header sorts are view-only; the player row stays pinned; the
 * engine's message timer and off-board stats are grouped. Click locates and
 * inspects; double-click opens code or the Tile tab; Del removes the stat
 * (core removeStat). Keyboard: ↑/↓, Home/End, Enter, Ctrl+E, Del, typing
 * filters; in Expert, Alt+↑/↓ moves the stat in the real stat order (core
 * reorderStat; never stat 0).
 */
export function StatsList() {
  const boardIndex = useStore((s) => s.editor.boardIndex)
  const board = useStore((s) => s.doc.world.boards[boardIndex])
  const expert = useIsExpert()
  const problems = useBoardProblems(boardIndex)
  const highlight = useInspectorUi((s) => s.statsHighlight)
  const [filter, setFilter] = useState('')
  const [element, setElement] = useState<number | 'all'>('all')
  const [onlyProblems, setOnlyProblems] = useState(false)
  const [showOff, setShowOff] = useState(true)
  const [showOrder, setShowOrder] = useState(false)
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null)
  /** Index into `flat` of the active row; -1 while there is none (the inspected stat is out of the world). */
  const [active, setActive] = useState(0)
  const [confirm, setConfirm] = useState<StatRow | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)
  const filterRef = useRef<HTMLInputElement | null>(null)
  const gridId = useId()

  const rows = useMemo(() => (board ? buildStatRows(board) : []), [board])
  const levels = useMemo(() => {
    const m = new Map<number, UiLevel>()
    for (const p of problems) {
      const i = p.location.stat
      if (i === undefined) continue
      const cur = m.get(i)
      if (!cur || LEVEL_RANK[p.level] > LEVEL_RANK[cur]) m.set(i, p.level)
    }
    return m
  }, [problems])
  const presentElements = useMemo(() => {
    const ids = new Set<number>()
    for (const r of rows) if (r.element >= 0) ids.add(r.element)
    return [...ids].sort((a, b) => getElement(a).displayName.localeCompare(getElement(b).displayName))
  }, [rows])

  const pred = useMemo(() => parseStatFilter(filter), [filter])
  const visible = useMemo(() => {
    const keep = (r: StatRow) =>
      pred(r) && (element === 'all' || r.element === element) && (!onlyProblems || levels.has(r.index)) && (showOff || r.onBoard || r.isTimer)
    const player = rows.filter((r) => r.isPlayer && keep(r))
    const main = rows.filter((r) => !r.isPlayer && r.onBoard && keep(r))
    const off = rows.filter((r) => !r.isPlayer && !r.onBoard && keep(r))
    const sorted = sort ? sortRows(main, sort.key, sort.dir) : main
    return { player, main: sorted, off }
  }, [rows, pred, element, onlyProblems, showOff, levels, sort])
  const flat = useMemo(() => [...visible.player, ...visible.main, ...visible.off], [visible])

  useEffect(() => {
    setActive((a) => Math.min(a, Math.max(0, flat.length - 1)))
  }, [flat.length])

  // "Select in Stats" from the Tile tab.
  useEffect(() => {
    if (!highlight || highlight.boardIndex !== boardIndex) return
    const k = flat.findIndex((r) => r.index === highlight.statIndex)
    if (k >= 0) {
      setActive(k)
      gridRef.current?.focus({ preventScroll: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlight])

  // The active row follows the inspected stat whenever the board's stats change, and on mount
  // (after the highlight above, so a stale highlight loses). editor.inspected.statIndex follows its
  // stat by identity through every change (history.worldChange; undo/redo of a stat move included),
  // so the row is re-derived from it and Alt+↑/↓ keeps moving the stat the Inspector shows (bb-7);
  // a Move or a Cut + Paste brings it back to the same stat. Inspected by cell only: the stat there
  // (resolveInspectedStat).
  const stats = board?.stats
  const syncedStats = useRef<typeof stats>(undefined)
  useEffect(() => {
    if (!board || stats === syncedStats.current) return
    syncedStats.current = stats
    const ins = appStore.getState().editor.inspected
    // The inspected stat is out of the world (a Move float, a Cut, an erase, its board deleted): no active row until
    // it is back, so the row keys (Alt+↑/↓, Enter, Ctrl+E, Del) never act on the stat that holds its old index now (br-1).
    if (ins && ins.statIndex === undefined && ins.sid !== undefined) {
      setActive(-1)
      return
    }
    if (!ins || ins.boardIndex !== boardIndex) return
    const si = ins.statIndex ?? resolveInspectedStat(board, ins)
    if (si < 0) return
    const k = flat.findIndex((r) => r.index === si)
    if (k >= 0) setActive(k)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats])

  useEffect(() => {
    const el = gridRef.current?.querySelector<HTMLElement>('[data-active="true"]')
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (!board) return null
  const activeCount = board.stats.length - 1
  const rowId = (r: StatRow) => `${gridId}-row-${r.index}`
  const cols: Columns = { order: expert || showOrder, params: expert }

  const inspect = (r: StatRow, locate: boolean): void => {
    if (locate) locateStat(boardIndex, r.index)
    else appStore.getState().editor.inspect({ boardIndex, x: r.x, y: r.y, statIndex: r.index })
  }
  const remove = (r: StatRow): void => {
    if (r.isPlayer) {
      appStore.getState().view.showHud({ text: 'The player (stat 0) cannot be removed.', kind: 'refusal' })
      return
    }
    if (r.codeBytes > 0 && r.shared <= 1) setConfirm(r)
    else deleteStat(boardIndex, r.index)
  }
  const open = (r: StatRow): void => {
    if (canHaveCode(r.element)) openCode(boardIndex, r.index)
    else {
      inspect(r, true)
      showInspectorTab('tile')
      requestAnimationFrame(() => {
        const first = document.querySelector<HTMLElement>('[data-inspector-panel="tile"] [role="slider"], [data-inspector-panel="tile"] input, [data-inspector-panel="tile"] [role="radio"][tabindex="0"]')
        first?.focus()
      })
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (flat.length === 0) return
    const r = flat[active]
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (e.altKey) {
        // Expert "Move up/down in stat order" (§10.5): by stat index, whatever the view's sort or grouping; never stat 0.
        if (!expert || !r) return
        e.preventDefault()
        const dir = e.key === 'ArrowDown' ? 1 : -1
        const at = moveStatInOrder(boardIndex, r.index, dir)
        if (at >= 0) inspectorUi.getState().highlightStat(boardIndex, at)
        return
      }
      e.preventDefault()
      const k = Math.max(0, Math.min(flat.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)))
      setActive(k)
      inspect(flat[k], false)
      return
    }
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      const k = e.key === 'Home' ? 0 : flat.length - 1
      setActive(k)
      inspect(flat[k], false)
      return
    }
    if (e.key === 'Enter' && r) {
      e.preventDefault()
      inspect(r, true)
      return
    }
    if ((e.key === 'e' || e.key === 'E') && (e.ctrlKey || e.metaKey) && r && canHaveCode(r.element)) {
      e.preventDefault()
      openCode(boardIndex, r.index)
      return
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && r) {
      e.preventDefault()
      remove(r)
      return
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && e.key !== ' ') {
      e.preventDefault()
      setFilter((f) => f + e.key)
      filterRef.current?.focus()
    }
  }

  const header = (key: SortKey | null, label: ReactNode, cls: string, title?: string) => {
    const sorted = sort && key && sort.key === key
    return (
      <div role="columnheader" className={cx(styles.cell, cls)} aria-sort={sorted ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
        {key ? (
          <button
            type="button"
            className={styles.sortButton}
            title={title}
            tabIndex={-1}
            onClick={() => setSort((s) => (s && s.key === key ? (s.dir === 1 ? { key, dir: -1 } : null) : { key, dir: 1 }))}
          >
            {label}
            {sorted && (sort.dir === 1 ? <ChevronUpIcon size={12} aria-hidden="true" /> : <ChevronDownIcon size={12} aria-hidden="true" />)}
          </button>
        ) : (
          label
        )}
      </div>
    )
  }

  const renderRow = (r: StatRow) => {
    const k = flat.indexOf(r)
    const glyph = r.onBoard ? cellGlyph(board, r.x, r.y) : { char: 0x3f, attr: 0x08 }
    const level = levels.get(r.index) ?? null
    return (
      <div
        key={r.index}
        id={rowId(r)}
        role="row"
        aria-selected={k === active}
        data-active={k === active}
        className={cx(styles.row, k === active && styles.rowActive, r.isTimer && styles.rowMuted, r.isPlayer && styles.rowPinned)}
        onClick={() => {
          setActive(k)
          inspect(r, true)
        }}
        onDoubleClick={() => open(r)}
      >
        {cols.order && (
          <div role="gridcell" className={cx(styles.cell, styles.colIndex)}>
            {r.index}
          </div>
        )}
        <div role="gridcell" className={cx(styles.cell, styles.colGlyph)}>
          <span className={styles.glyph}>
            <Glyph char={glyph.char} attr={glyph.attr} />
          </span>
        </div>
        <div
          role="gridcell"
          className={cx(styles.cell, styles.colName)}
          title={r.isTimer ? 'Message timer: engine stat — dropped on clean export' : r.objectName ? `${rowName(r)} ${r.elementName}` : rowName(r)}
        >
          {r.objectName ? (
            <>
              <strong className={styles.objName}>@{r.objectName.toLowerCase()}</strong> <span className={styles.muted}>{r.elementName}</span>
            </>
          ) : r.isTimer ? (
            <>
              Message timer <span className={styles.muted}>engine stat — dropped on clean export</span>
            </>
          ) : (
            rowName(r)
          )}
        </div>
        <div role="gridcell" className={cx(styles.cell, styles.colPos)}>
          {r.x},{r.y}
        </div>
        <div role="gridcell" className={cx(styles.cell, styles.colNum)}>
          {r.cycle}
        </div>
        {cols.params && (
          <>
            <div role="gridcell" className={cx(styles.cell, styles.colParam)}>
              {r.stat.p1}
            </div>
            <div role="gridcell" className={cx(styles.cell, styles.colParam)}>
              {r.stat.p2}
            </div>
            <div role="gridcell" className={cx(styles.cell, styles.colParam)}>
              {r.stat.p3}
            </div>
          </>
        )}
        <div role="gridcell" className={cx(styles.cell, styles.colCode)}>
          {r.codeBytes > 0 ? fmtCodeSize(r.codeBytes) : ''}
        </div>
        <div role="gridcell" className={cx(styles.cell, styles.colFlags)}>
          <FlagIcons row={r} level={level} />
        </div>
      </div>
    )
  }

  const offBlockers = visible.off.filter((r) => !r.isTimer)
  const offProblems: ShownProblem[] = problems.filter((p) => p.rule === 'S-POS-1' && p.fixes.length > 0)

  return (
    <div className={styles.wrap}>
      <div className={styles.head}>
        <Meter
          label="Active tiles"
          value={activeCount}
          max={MAX_ACTIVE}
          warnAt={140}
          blockAt={MAX_ACTIVE + 1}
          display={`${activeCount} / ${MAX_ACTIVE} (+ player)`}
          valueText={`${activeCount} of ${MAX_ACTIVE} active tiles, plus the player`}
          className={styles.wideMeter}
        />
        <Input
          ref={filterRef}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              gridRef.current?.focus()
            } else if (e.key === 'Escape' && filter !== '') {
              e.preventDefault()
              e.stopPropagation()
              setFilter('')
            }
          }}
          placeholder="Filter: lion, @guard, cyc:0, code>1000, x:12"
          aria-label="Filter stats"
          leading={<SearchIcon size={14} aria-hidden="true" />}
        />
        <div className={`${shared.row} ${shared.wrap}`}>
          <select className={shared.select} aria-label="Element filter" value={element} onChange={(e) => setElement(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
            <option value="all">All elements</option>
            {presentElements.map((id) => (
              <option key={id} value={id}>
                {getElement(id).displayName}
              </option>
            ))}
          </select>
          {!expert && <Switch checked={showOrder} onChange={setShowOrder} label="Show order" />}
        </div>
        <div className={`${shared.row} ${shared.wrap}`}>
          <Switch checked={onlyProblems} onChange={setOnlyProblems} label="Only with problems" />
          <Switch checked={showOff} onChange={setShowOff} label="Show off-board stats" />
        </div>
        {sort && (
          <div className={shared.row}>
            <Badge tone="info" variant="outline">
              Sorted view — real order unchanged
            </Badge>
            <button type="button" className={shared.link} onClick={() => setSort(null)}>
              Real order
            </button>
          </div>
        )}
      </div>

      {activeCount === 0 && rows.length <= 1 ? (
        <EmptyState size="sm" title="Only the player so far." description="Creatures, objects, passages and other active tiles appear here." />
      ) : null}

      <div
        ref={gridRef}
        role="grid"
        aria-label={`Stats on board ${boardIndex}`}
        aria-rowcount={flat.length + 1}
        aria-activedescendant={flat[active] ? rowId(flat[active]) : undefined}
        tabIndex={0}
        className={styles.grid}
        onKeyDown={onKeyDown}
      >
        <div role="row" className={cx(styles.row, styles.headRow)}>
          {cols.order && header('index', '#', styles.colIndex, 'Stat order (tick order)')}
          {header(null, <span className="zgc-sr-only">Glyph</span>, styles.colGlyph)}
          {header('name', 'Name', styles.colName)}
          {header('pos', 'X,Y', styles.colPos)}
          {header('cycle', 'Speed', styles.colNum)}
          {cols.params && (
            <>
              {header(null, 'P1', styles.colParam)}
              {header(null, 'P2', styles.colParam)}
              {header(null, 'P3', styles.colParam)}
            </>
          )}
          {header('code', 'Code', styles.colCode)}
          {header(null, <span className="zgc-sr-only">Flags</span>, styles.colFlags)}
        </div>
        {visible.player.map(renderRow)}
        {visible.main.map(renderRow)}
        {visible.off.length > 0 && (
          <div role="row" className={styles.groupRow}>
            <div role="gridcell" className={styles.groupCell}>
              <span>Off-board</span>
              {offBlockers.length > 0 && (
                <Badge tone="block" variant="soft">
                  Blocker
                </Badge>
              )}
              {offProblems.length > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={(e) => {
                    e.stopPropagation()
                    const p = offProblems[0]
                    applyProblemFix(p, p.fixes[0].id)
                  }}
                >
                  Fix
                </Button>
              )}
            </div>
          </div>
        )}
        {visible.off.map(renderRow)}
        {flat.length === 0 && rows.length > 1 && (
          <div role="row" className={styles.groupRow}>
            <div role="gridcell" className={styles.groupCell}>
              No stat matches the filter.
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirm !== null}
        tone="danger"
        title={confirm ? `Delete ${rowName(confirm)} (#${confirm.index})?` : ''}
        message="Its program is deleted with it. Undo (Ctrl+Z) brings it back."
        confirmLabel="Delete stat"
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const r = confirm
          setConfirm(null)
          if (r) deleteStat(boardIndex, r.index)
        }}
      />
    </div>
  )
}
