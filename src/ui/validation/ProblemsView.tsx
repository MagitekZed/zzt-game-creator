/**
 * Problems (UI-SPEC §14.3): the BottomDrawer's Problems tab.
 *
 * Toolbar: scope [This board | All boards], level chips with counts, search,
 * "Checking…" while results are stale, [Apply all tidy-ups (n)]. A tree
 * (§23) grouped by board (sticky headers), then severity, then position;
 * "Ignored (n)" collapsed at the end (with ignores whose stat or program is
 * no longer in the world, and [Forget all] for those). Rows: icon · title ·
 * location caption · rule chip (Expert) · hover actions [Locate] [Fix]
 * [Explain] [Ignore].
 *
 * Keyboard (list scope): ↑/↓ Home End move · → expand / open group · ←
 * collapse / to group · Enter locate · Space explain · Shift+Enter or
 * Ctrl+. fix · Del ignore (unignore in Ignored).
 */

import { memo, useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, MouseEvent } from 'react'
import { appStore, useStore } from '../../state/store'
import { clipIdentityTokens, lastSeen } from '../../state/identity'
import { HUD_EDIT_LOCKED, selectIsEditLocked } from '../../state/selectors'
import type { UiDiagnostic, UiLevel } from '../../state/types'
import {
  LEVEL_ORDER,
  LEVEL_WORDS,
  boardBytesBreakdown,
  buildProblemsModel,
  canLocate,
  formatBreakdown,
  isIgnorableLevel,
  lineSuppressedDiagnostics,
  locationCaption,
  parkedIgnoreDiagnostics,
} from '../../state/validation'
import type { ProblemGroup, ProblemsScope } from '../../state/validation'
import { ChevronDownIcon, ChevronRightIcon, CircleCheckIcon, LocateIcon, SearchIcon, SpinnerIcon, TidyIcon } from '../icons'
import { Button, EmptyState, Input, Segmented, cx } from '../primitives'
import { fixWithFeedback, howToFix, locate, ruleHelpTopic } from './actions'
import { onPanelFocusRequest, takePanelFocus } from './focusRequests'
import { LevelIcon } from './LevelIcon'
import styles from './ProblemsView.module.css'

const getState = appStore.getState

/** Runs after React has committed the current update (also in background tabs, unlike requestAnimationFrame). */
function afterRender(fn: () => void): void {
  setTimeout(fn, 0)
}

type Item =
  | { readonly kind: 'group'; readonly key: string; readonly label: string; readonly count: number; readonly collapsed: boolean; readonly worst: UiLevel | null }
  | { readonly kind: 'row'; readonly key: string; readonly d: UiDiagnostic; readonly group: string; readonly ignored: boolean; readonly pos: number; readonly size: number }

const IGNORED_GROUP = 'ignored'

/** The showStyleLint value last copied into the Style chip (module-wide, so reopening the drawer keeps the chip). */
let syncedStylePref: boolean | undefined

function rowKey(groupKey: string, id: string): string {
  return `${groupKey}\u0000${id}`
}

function worstOf(items: readonly UiDiagnostic[]): UiLevel | null {
  return items.length > 0 ? items[0].level : null
}

export interface ProblemsViewProps {
  readonly className?: string
}

export function ProblemsView({ className }: ProblemsViewProps = {}) {
  const byBoard = useStore((s) => s.validation.byBoard)
  const worldDiags = useStore((s) => s.validation.world)
  const oop = useStore((s) => s.validation.oop)
  const stale = useStore((s) => s.validation.stale)
  const filter = useStore((s) => s.validation.filter)
  const focus = useStore((s) => s.validation.focus)
  const boardIndex = useStore((s) => s.editor.boardIndex)
  const expert = useStore((s) => s.prefs.experience === 'expert')
  const showStyleLint = useStore((s) => s.prefs.showStyleLint)
  const ignoredIds = useStore((s) => s.doc.meta.ignoredDiagnostics)
  const suppressions = useStore((s) => s.doc.meta.suppressions)
  // A read-only tab (§15.3 Multi-tab): Ignore / Unignore are refused, so their buttons are disabled.
  const locked = useStore(selectIsEditLocked)
  // Only labels, captions and line-ignored findings read the world: deferred, so painting never waits for this list.
  const world = useDeferredValue(useStore((s) => s.doc.world))
  // Findings the Code panel's "Ignore on this line" hides, and ignores whose stat or program is no longer in
  // the world (erased, cut, cleared; parked until it comes back, fc1-3): listed under Ignored, where Unignore
  // removes them. A Move float's (or a pasted Cut's) stats are not gone: they come back when it is placed.
  const history = useDeferredValue(useStore((s) => s.history))
  const floatClip = useStore((s) => s.editor.float?.clip)
  const hidden = useMemo(() => {
    const floating = clipIdentityTokens(floatClip as Parameters<typeof clipIdentityTokens>[0])
    // lastSeen gives the board in the live numbering (a deleted board, or one seen before a version restore: no location, c1-3, c2-1).
    const parked = parkedIgnoreDiagnostics(world, ignoredIds, suppressions, { floating, lastSeen: (f) => lastSeen(history, f, world) })
    return [...lineSuppressedDiagnostics(world, suppressions), ...parked]
  }, [world, suppressions, ignoredIds, history, floatClip])
  const parkedCount = useMemo(() => hidden.filter((d) => d.parked).length, [hidden])

  const model = useMemo(
    () => buildProblemsModel({ byBoard, world: worldDiags, oop }, filter, { boardIndex, expert, ignored: ignoredIds, world, hidden }),
    [byBoard, worldDiags, oop, filter, boardIndex, expert, ignoredIds, world, hidden],
  )

  /** Tidy-ups anywhere in the world (the button applies them all). */
  const tidyTotal = useMemo(() => {
    let n = 0
    const count = (list: readonly UiDiagnostic[] | undefined) => {
      for (const d of list ?? []) if (d.level === 'tidy' && d.fixId !== undefined) n++
    }
    count(worldDiags)
    for (const k of Object.keys(byBoard)) count(byBoard[Number(k)])
    return n
  }, [byBoard, worldDiags])

  // Settings › Code › "Show STYLE lint (Expert)" sets the Style chip when it changes.
  useEffect(() => {
    if (syncedStylePref === showStyleLint) return
    syncedStylePref = showStyleLint
    const f = getState().validation.filter
    if (f.levels.style !== showStyleLint) getState().validation.setFilter({ levels: { ...f.levels, style: showStyleLint } })
  }, [showStyleLint])

  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set([IGNORED_GROUP]))
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const [active, setActive] = useState<string | null>(null)
  const itemRefs = useRef(new Map<string, HTMLElement>())
  const treeRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const baseId = useId()

  const items = useMemo<Item[]>(() => {
    const out: Item[] = []
    const addGroup = (key: string, label: string, list: readonly UiDiagnostic[], ignored: boolean) => {
      const isCollapsed = collapsed.has(key)
      out.push({ kind: 'group', key: `g:${key}`, label, count: list.length, collapsed: isCollapsed, worst: ignored ? null : worstOf(list) })
      if (isCollapsed) return
      list.forEach((d, i) => out.push({ kind: 'row', key: rowKey(key, d.id), d, group: `g:${key}`, ignored, pos: i + 1, size: list.length }))
    }
    for (const g of model.groups) addGroup(g.key, g.label, g.items, false)
    if (model.ignored.length > 0) addGroup(IGNORED_GROUP, 'Ignored', model.ignored, true)
    return out
  }, [model, collapsed])

  const activeKey = active !== null && items.some((it) => it.key === active) ? active : (items[0]?.key ?? null)

  const focusItem = useCallback((key: string | null) => {
    if (key === null) return
    setActive(key)
    afterRender(() => itemRefs.current.get(key)?.focus())
  }, [])

  // --- reveal requests (F8, toasts, gate "Show in Problems") ------------------
  const focusSeq = focus?.seq
  useEffect(() => {
    if (!focus) return
    const group = model.groups.find((g: ProblemGroup) => g.items.some((d) => d.id === focus.id))
    const inIgnored = model.ignored.some((d) => d.id === focus.id)
    const gKey = group ? group.key : inIgnored ? IGNORED_GROUP : null
    if (gKey === null) return
    setCollapsed((c) => {
      if (!c.has(gKey)) return c
      const n = new Set(c)
      n.delete(gKey)
      return n
    })
    if (focus.expand) setExpanded((e) => (e.has(focus.id) ? e : new Set(e).add(focus.id)))
    const key = rowKey(gKey, focus.id)
    setActive(key)
    afterRender(() => itemRefs.current.get(key)?.scrollIntoView?.({ block: 'nearest' }))
    // Only on new requests; the model changing under a request must not re-scroll.
  }, [focusSeq])

  // --- "problems.open": move DOM focus into the list -------------------------
  const activeKeyRef = useRef(activeKey)
  activeKeyRef.current = activeKey
  const takeFocus = useCallback(() => {
    if (!takePanelFocus('problems')) return
    afterRender(() => {
      const key = activeKeyRef.current
      const el = key ? itemRefs.current.get(key) : undefined
      if (el) el.focus()
      else searchRef.current?.focus()
    })
  }, [])
  useEffect(() => {
    takeFocus()
    return onPanelFocusRequest('problems', takeFocus)
  }, [takeFocus])

  // --- "Checking…" after 300 ms of stale results -----------------------------
  const [checking, setChecking] = useState(false)
  useEffect(() => {
    if (!stale) {
      setChecking(false)
      return
    }
    const t = setTimeout(() => setChecking(true), 300)
    return () => clearTimeout(t)
  }, [stale])

  // --- actions ---------------------------------------------------------------
  const toggleGroup = useCallback((key: string) => {
    const g = key.slice(2)
    setCollapsed((c) => {
      const n = new Set(c)
      if (n.has(g)) n.delete(g)
      else n.add(g)
      return n
    })
  }, [])
  const setGroupCollapsed = useCallback((key: string, value: boolean) => {
    const g = key.slice(2)
    setCollapsed((c) => {
      if (c.has(g) === value) return c
      const n = new Set(c)
      if (value) n.add(g)
      else n.delete(g)
      return n
    })
  }, [])
  const toggleExplain = useCallback((id: string, value?: boolean) => {
    setExpanded((e) => {
      const open = value ?? !e.has(id)
      if (open === e.has(id)) return e
      const n = new Set(e)
      if (open) n.add(id)
      else n.delete(id)
      return n
    })
  }, [])
  const onLocate = useCallback((d: UiDiagnostic) => {
    getState().validation.focusProblem(d.id)
    locate(getState, d)
  }, [])
  const onFix = useCallback((d: UiDiagnostic, fixId?: string) => {
    fixWithFeedback(getState, d, fixId)
  }, [])
  const onIgnore = useCallback((d: UiDiagnostic) => getState().validation.ignore(d.id), [])
  const onUnignore = useCallback((d: UiDiagnostic) => getState().validation.unignore(d.id), [])

  const onTreeKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLButtonElement && (e.key === 'Enter' || e.key === ' ')) return
    const i = items.findIndex((it) => it.key === activeKey)
    const item = items[i]
    if (!item) return
    const move = (to: number) => {
      const t = items[Math.max(0, Math.min(items.length - 1, to))]
      if (t) focusItem(t.key)
    }
    let handled = true
    switch (e.key) {
      case 'ArrowDown':
        move(i + 1)
        break
      case 'ArrowUp':
        move(i - 1)
        break
      case 'Home':
        move(0)
        break
      case 'End':
        move(items.length - 1)
        break
      case 'ArrowRight':
        if (item.kind === 'group') {
          if (item.collapsed) setGroupCollapsed(item.key, false)
          else move(i + 1)
        } else toggleExplain(item.d.id, true)
        break
      case 'ArrowLeft':
        if (item.kind === 'group') setGroupCollapsed(item.key, true)
        else if (expanded.has(item.d.id)) toggleExplain(item.d.id, false)
        else focusItem(item.group)
        break
      case 'Enter':
        if (item.kind === 'group') toggleGroup(item.key)
        else if (e.shiftKey) onFix(item.d)
        else onLocate(item.d)
        break
      case ' ':
        if (item.kind === 'group') toggleGroup(item.key)
        else toggleExplain(item.d.id)
        break
      case '.':
        if (item.kind === 'row' && (e.ctrlKey || e.metaKey)) onFix(item.d)
        else handled = false
        break
      case 'Delete':
        if (item.kind === 'row') {
          if (item.ignored) onUnignore(item.d)
          else if (isIgnorableLevel(item.d.level)) onIgnore(item.d)
        }
        break
      default:
        handled = false
    }
    if (handled) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  const registerRef = useCallback((key: string, el: HTMLElement | null) => {
    if (el) itemRefs.current.set(key, el)
    else itemRefs.current.delete(key)
  }, [])

  // --- toolbar ---------------------------------------------------------------
  const levels = LEVEL_ORDER.filter((l) => l !== 'style' || expert)
  const setScope = (scope: ProblemsScope) => getState().validation.setFilter({ scope })
  const toggleLevel = (l: UiLevel) => getState().validation.setFilter({ levels: { ...filter.levels, [l]: !filter.levels[l] } })
  const headline = model.counts.blocker + model.counts.error + model.counts.warning

  const emptyNoProblems = model.flat.length === 0 && model.ignored.length === 0 && filter.query.trim() === '' && headline === 0
  const focusedId = focus?.id ?? null

  return (
    <div className={cx(styles.root, className)} data-testid="ProblemsView">
      <div className={styles.toolbar}>
        <Segmented<ProblemsScope>
          size="sm"
          aria-label="Which boards"
          value={filter.scope}
          onChange={setScope}
          options={[
            { value: 'board', label: 'This board' },
            { value: 'all', label: 'All boards' },
          ]}
        />
        <div className={styles.chips} role="group" aria-label="Show levels">
          {levels.map((l) => (
            <button
              key={l}
              type="button"
              className={styles.chip}
              aria-pressed={filter.levels[l]}
              aria-label={`${LEVEL_WORDS[l].many} ${model.counts[l]}`}
              data-empty={model.counts[l] === 0 || undefined}
              onClick={() => toggleLevel(l)}
              title={`${LEVEL_WORDS[l].many}: ${LEVEL_WORDS[l].meaning}`}
            >
              <LevelIcon level={l} label="" />
              <span className={styles.chipLabel}>{LEVEL_WORDS[l].many}</span>
              <span className={styles.chipCount}>{model.counts[l]}</span>
            </button>
          ))}
        </div>
        <Input
          ref={searchRef}
          fieldClassName={styles.search}
          type="search"
          aria-label="Filter problems"
          placeholder="Filter problems"
          leading={<SearchIcon aria-hidden />}
          value={filter.query}
          onChange={(e) => getState().validation.setFilter({ query: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && items.length > 0) {
              e.preventDefault()
              focusItem(activeKey)
            } else if (e.key === 'Escape' && filter.query !== '') {
              e.preventDefault()
              getState().validation.setFilter({ query: '' })
            }
          }}
        />
        <span className={styles.status} role="status" aria-live="polite">
          {checking ? (
            <>
              <SpinnerIcon className={styles.spinner} aria-hidden />
              Checking…
            </>
          ) : null}
        </span>
        {tidyTotal > 0 && (
          <Button size="sm" icon={<TidyIcon aria-hidden />} onClick={() => getState().validation.applyAllTidyUps()}>
            Apply all tidy-ups ({tidyTotal})
          </Button>
        )}
        {parkedCount > 0 && (
          <Button
            size="sm"
            variant="secondary"
            disabled={locked}
            title="Forget the ignores whose object or program is no longer in the world (erased, cut, cleared). Not undoable."
            onClick={() => getState().validation.forgetParked()}
          >
            Forget ignores no longer in the world ({parkedCount})
          </Button>
        )}
      </div>

      {emptyNoProblems ? (
        <EmptyState
          className={styles.empty}
          size="sm"
          tone="ok"
          icon={<CircleCheckIcon aria-hidden />}
          title={filter.scope === 'board' ? 'No problems on this board.' : 'No problems. ZZT will load this world.'}
        />
      ) : items.length === 0 ? (
        <EmptyState className={styles.empty} size="sm" title="No problems match these filters." description={`${model.totalInScope} hidden by the level chips or the search.`} />
      ) : (
        <div
          ref={treeRef}
          className={styles.tree}
          role="tree"
          aria-label="Problems"
          aria-busy={stale || undefined}
          aria-describedby={`${baseId}-keys`}
          onKeyDown={onTreeKeyDown}
        >
          {items.map((it) =>
            it.kind === 'group' ? (
              <GroupHeader key={it.key} item={it} active={it.key === activeKey} registerRef={registerRef} onToggle={toggleGroup} onActivate={setActive} />
            ) : (
              <ProblemRow
                key={it.key}
                itemKey={it.key}
                d={it.d}
                caption={locationCaption(it.d, world)}
                world={world}
                expert={expert}
                ignored={it.ignored}
                locked={locked}
                active={it.key === activeKey}
                current={it.d.id === focusedId}
                expanded={expanded.has(it.d.id)}
                pos={it.pos}
                size={it.size}
                baseId={baseId}
                registerRef={registerRef}
                onActivate={setActive}
                onLocate={onLocate}
                onFix={onFix}
                onToggle={toggleExplain}
                onIgnore={onIgnore}
                onUnignore={onUnignore}
              />
            ),
          )}
        </div>
      )}
      <span id={`${baseId}-keys`} className="zgc-sr-only">
        Enter locates. Space explains. Shift+Enter applies the fix. Delete ignores.
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------

interface GroupHeaderProps {
  readonly item: Extract<Item, { kind: 'group' }>
  readonly active: boolean
  readonly registerRef: (key: string, el: HTMLElement | null) => void
  readonly onToggle: (key: string) => void
  readonly onActivate: (key: string) => void
}

const GroupHeader = memo(function GroupHeader({ item, active, registerRef, onToggle, onActivate }: GroupHeaderProps) {
  const Chevron = item.collapsed ? ChevronRightIcon : ChevronDownIcon
  return (
    <div
      ref={(el) => registerRef(item.key, el)}
      className={styles.groupHeader}
      role="treeitem"
      aria-level={1}
      aria-expanded={!item.collapsed}
      aria-selected={false}
      aria-label={`${item.label}, ${item.count} ${item.count === 1 ? 'problem' : 'problems'}`}
      tabIndex={active ? 0 : -1}
      onClick={() => {
        onActivate(item.key)
        onToggle(item.key)
      }}
      onFocus={() => onActivate(item.key)}
    >
      <Chevron className={styles.chevron} aria-hidden />
      {item.worst && <LevelIcon level={item.worst} label="" />}
      <span className={styles.groupLabel}>{item.label}</span>
      <span className={styles.groupCount}>({item.count})</span>
    </div>
  )
})

interface ProblemRowProps {
  readonly itemKey: string
  readonly d: UiDiagnostic
  readonly caption: string
  readonly world: ReturnType<typeof getState>['doc']['world']
  readonly expert: boolean
  readonly ignored: boolean
  /** A read-only tab: Ignore / Unignore are disabled. */
  readonly locked: boolean
  readonly active: boolean
  readonly current: boolean
  readonly expanded: boolean
  readonly pos: number
  readonly size: number
  readonly baseId: string
  readonly registerRef: (key: string, el: HTMLElement | null) => void
  readonly onActivate: (key: string) => void
  readonly onLocate: (d: UiDiagnostic) => void
  readonly onFix: (d: UiDiagnostic, fixId?: string) => void
  readonly onToggle: (id: string, value?: boolean) => void
  readonly onIgnore: (d: UiDiagnostic) => void
  readonly onUnignore: (d: UiDiagnostic) => void
}

function stop(e: MouseEvent): void {
  e.stopPropagation()
}

const ProblemRow = memo(
  function ProblemRow(p: ProblemRowProps) {
    const { d } = p
    const domId = `${p.baseId}-${p.itemKey.replace(/[^a-zA-Z0-9_-]/g, '_')}`
    const fix = d.fixes[0]
    const canIgnore = !p.ignored && isIgnorableLevel(d.level)
    return (
      <div
        ref={(el) => p.registerRef(p.itemKey, el)}
        className={cx(styles.row, p.current && styles.current, p.ignored && styles.ignoredRow)}
        role="treeitem"
        aria-label={`${LEVEL_WORDS[d.level].one}: ${d.title} ${p.caption}`}
        aria-level={2}
        aria-posinset={p.pos}
        aria-setsize={p.size}
        aria-selected={p.current}
        aria-describedby={p.expanded ? `${domId}-explain` : undefined}
        tabIndex={p.active ? 0 : -1}
        data-level={d.level}
        onClick={() => {
          p.onActivate(p.itemKey)
          p.onLocate(d)
        }}
        onFocus={(e) => {
          if (e.target === e.currentTarget) p.onActivate(p.itemKey)
        }}
      >
        <div className={styles.rowMain}>
          <LevelIcon level={d.level} />
          <div className={styles.rowText}>
            <span className={styles.title}>{d.title}</span>
            <span className={styles.caption}>
              <span className={styles.location}>{p.caption}</span>
              {p.expert && <span className={styles.rule}>{d.rule}</span>}
            </span>
          </div>
          <div className={styles.actions} onClick={stop}>
            {canLocate(d) && (
              <Button size="sm" variant="ghost" tabIndex={-1} icon={<LocateIcon aria-hidden />} onClick={() => p.onLocate(d)}>
                Locate
              </Button>
            )}
            {fix && !p.ignored && (
              <Button size="sm" variant="primary" tabIndex={-1} onClick={() => p.onFix(d, fix.id)} title={fix.label}>
                {d.level === 'tidy' ? 'Apply' : 'Fix'}
              </Button>
            )}
            <Button size="sm" variant="ghost" tabIndex={-1} aria-expanded={p.expanded} onClick={() => p.onToggle(d.id)}>
              Explain
            </Button>
            {canIgnore && (
              <Button size="sm" variant="ghost" tabIndex={-1} disabled={p.locked} disabledReason={HUD_EDIT_LOCKED} onClick={() => p.onIgnore(d)}>
                Ignore
              </Button>
            )}
            {p.ignored && (
              <Button size="sm" variant="ghost" tabIndex={-1} disabled={p.locked} disabledReason={HUD_EDIT_LOCKED} onClick={() => p.onUnignore(d)}>
                Unignore
              </Button>
            )}
          </div>
        </div>
        {p.expanded && (
          <Explanation d={d} world={p.world} id={`${domId}-explain`} ignored={p.ignored} canIgnore={canIgnore} locked={p.locked} onFix={p.onFix} onIgnore={p.onIgnore} onUnignore={p.onUnignore} />
        )}
      </div>
    )
  },
  (a, b) =>
    a.d === b.d &&
    a.caption === b.caption &&
    a.expert === b.expert &&
    a.ignored === b.ignored &&
    a.locked === b.locked &&
    a.active === b.active &&
    a.current === b.current &&
    a.expanded === b.expanded &&
    a.pos === b.pos &&
    a.size === b.size &&
    (!a.expanded || a.world === b.world),
)

interface ExplanationProps {
  readonly d: UiDiagnostic
  readonly world: ReturnType<typeof getState>['doc']['world']
  readonly id: string
  readonly ignored: boolean
  readonly canIgnore: boolean
  readonly locked: boolean
  readonly onFix: (d: UiDiagnostic, fixId?: string) => void
  readonly onIgnore: (d: UiDiagnostic) => void
  readonly onUnignore: (d: UiDiagnostic) => void
}

function Explanation({ d, world, id, ignored, canIgnore, locked, onFix, onIgnore, onUnignore }: ExplanationProps) {
  const board = d.location.board !== undefined ? world.boards[d.location.board] : undefined
  const breakdown = board && (d.rule === 'B-SIZE-1' || d.rule === 'B-SIZE-2') ? boardBytesBreakdown(board) : null
  return (
    <div className={styles.explain} id={id} onClick={stop}>
      <p className={styles.what}>
        <span className={styles.explainLabel}>What happens in ZZT: </span>
        {d.explanation}
      </p>
      {breakdown && (
        <div className={styles.breakdown}>
          <p className={styles.mono}>{formatBreakdown(breakdown)}</p>
          {breakdown.topPrograms.length > 0 && (
            <ul className={styles.topList} aria-label="Largest programs">
              {breakdown.topPrograms.map((t) => (
                <li key={t.statIndex}>
                  <button
                    type="button"
                    className={styles.link}
                    onClick={() =>
                      getState().view.locate({ boardIndex: d.location.board ?? 0, x: t.x, y: t.y, statIndex: t.statIndex })
                    }
                  >
                    {t.element} #{t.statIndex} at ({t.x}, {t.y})
                  </button>{' '}
                  <span className={styles.mono}>{t.bytes.toLocaleString('en-US')} bytes</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <p className={styles.how}>{howToFix(d)}</p>
      <div className={styles.explainActions}>
        {!ignored &&
          d.fixes.map((f, i) => (
            <Button key={f.id} size="sm" variant={i === 0 ? 'primary' : 'secondary'} onClick={() => onFix(d, f.id)}>
              {f.label}
            </Button>
          ))}
        <Button size="sm" variant="ghost" onClick={() => getState().view.openHelp(ruleHelpTopic(d.rule))}>
          Learn more
        </Button>
        {canIgnore && (
          <Button size="sm" variant="ghost" disabled={locked} disabledReason={HUD_EDIT_LOCKED} onClick={() => onIgnore(d)}>
            Ignore
          </Button>
        )}
        {ignored && (
          <Button size="sm" variant="ghost" disabled={locked} disabledReason={HUD_EDIT_LOCKED} onClick={() => onUnignore(d)}>
            Unignore
          </Button>
        )}
      </div>
    </div>
  )
}
