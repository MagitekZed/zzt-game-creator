/**
 * Find in world (BottomDrawer › Find; Ctrl+Shift+F): code text, @names,
 * :labels, flags and elements, on this board or every board. Results are
 * grouped by board; Enter or a click locates (code results open the program
 * at the line).
 *
 * Keyboard: type to search · ↓ moves into the results · ↑/↓ Home End ·
 * Enter locates · Esc in the field clears it. "@guard" searches names only,
 * ":touch" labels only.
 */

import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { appStore, useStore } from '../../state/store'
import { FIND_KINDS, FIND_KIND_LABELS, findInWorld, groupLabel, objectName } from '../../state/validation'
import type { FindKind, FindResult } from '../../state/validation'
import { CodeIcon, FlagIcon, SearchIcon } from '../icons'
import { EmptyState, Glyph, Input, Segmented, cx } from '../primitives'
import { onPanelFocusRequest, takePanelFocus } from './focusRequests'
import styles from './FindView.module.css'

const getState = appStore.getState

/** Runs after React has committed the current update (also in background tabs, unlike requestAnimationFrame). */
function afterRender(fn: () => void): void {
  setTimeout(fn, 0)
}

/** The last search survives closing the drawer. */
const lastFind: { query: string; scope: 'board' | 'all'; kinds: ReadonlySet<FindKind> } = {
  query: '',
  scope: 'all',
  kinds: new Set(),
}

/** Locates a result: the cell (and the program at the line for code results); header flags open World settings. */
export function locateFindResult(r: FindResult): void {
  const s = getState()
  if (r.boardIndex === null) {
    s.view.openDialog({ kind: 'worldSettings', props: { focus: 'flags' } })
    return
  }
  if (r.x === undefined || r.y === undefined) {
    s.view.locate({ boardIndex: r.boardIndex })
    return
  }
  const base = { boardIndex: r.boardIndex, x: r.x, y: r.y, ...(r.statIndex !== undefined ? { statIndex: r.statIndex } : {}) }
  if ((r.kind === 'text' || r.kind === 'label' || r.kind === 'flag') && r.statIndex !== undefined && r.line !== undefined) {
    // FindResult.col is a 0-based offset; the code reveal (CodeReveal) is 1-based, as in the gutter (xp-14).
    s.view.locate({ ...base, code: { statIndex: r.statIndex, line: r.line, col: (r.col ?? 0) + 1 } })
  } else {
    s.view.locate(base)
  }
}

function KindMark({ r }: { r: FindResult }) {
  if (r.kind === 'element' && r.glyph) return <Glyph char={r.glyph.char} attr={r.glyph.attr} className={styles.glyph} />
  if (r.kind === 'flag') return <FlagIcon className={styles.kindIcon} aria-hidden />
  if (r.kind === 'text') return <CodeIcon className={styles.kindIcon} aria-hidden />
  return (
    <span className={styles.sigil} aria-hidden>
      {r.kind === 'name' ? '@' : ':'}
    </span>
  )
}

function Preview({ r }: { r: FindResult }) {
  const [a, b] = r.match
  if (b <= a) return <span className={styles.preview}>{r.preview}</span>
  return (
    <span className={cx(styles.preview, r.kind !== 'element' && styles.code)}>
      {r.preview.slice(0, a)}
      <mark className={styles.mark}>{r.preview.slice(a, b)}</mark>
      {r.preview.slice(b)}
    </span>
  )
}

function caption(r: FindResult): string {
  if (r.boardIndex === null) return 'World header · ' + (r.detail ?? '')
  const parts: string[] = []
  if (r.x !== undefined && r.y !== undefined) parts.push(`B${r.boardIndex} (${r.x},${r.y})`)
  if (r.kind !== 'element' && r.statIndex !== undefined) {
    const name = objectName(getState().doc.world, r.boardIndex, r.statIndex)
    parts.push(`${name ? `@${name}` : `#${r.statIndex}`}${r.line !== undefined ? `:${r.line}` : ''}`)
  }
  if (r.detail && r.kind !== 'element') parts.push(r.detail)
  return parts.join(' · ')
}

export function FindView({ className }: { readonly className?: string } = {}) {
  const world = useStore((s) => s.doc.world)
  const boardIndex = useStore((s) => s.editor.boardIndex)
  const [query, setQuery] = useState(lastFind.query)
  const [scope, setScope] = useState<'board' | 'all'>(lastFind.scope)
  const [kinds, setKinds] = useState<ReadonlySet<FindKind>>(lastFind.kinds)
  const [active, setActive] = useState(0)
  const deferredQuery = useDeferredValue(query)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const baseId = useId()

  lastFind.query = query
  lastFind.scope = scope
  lastFind.kinds = kinds

  // Deferred: while the author paints, searching never delays the stroke.
  const deferredWorld = useDeferredValue(world)
  const out = useMemo(
    () => findInWorld(deferredWorld, { text: deferredQuery, scope, boardIndex, kinds: [...kinds] }),
    [deferredWorld, deferredQuery, scope, boardIndex, kinds],
  )
  const results = out.results
  const current = Math.min(active, Math.max(0, results.length - 1))

  useEffect(() => setActive(0), [deferredQuery, scope, kinds])

  // Ctrl+Shift+F / Edit › Find in world: focus the field.
  const takeFocus = useCallback(() => {
    if (!takePanelFocus('find')) return
    afterRender(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
  }, [])
  useEffect(() => {
    takeFocus()
    return onPanelFocusRequest('find', takeFocus)
  }, [takeFocus])

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${current}"]`)
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [current])

  const toggleKind = (k: FindKind | 'all') => {
    if (k === 'all') {
      setKinds(new Set())
      return
    }
    setKinds((prev) => {
      const n = new Set(prev)
      if (n.has(k)) n.delete(k)
      else n.add(k)
      return n.size === FIND_KINDS.length ? new Set() : n
    })
  }

  const onListKey = (e: KeyboardEvent<HTMLElement>, fromInput: boolean) => {
    let handled = true
    switch (e.key) {
      case 'ArrowDown':
        if (fromInput) listRef.current?.focus()
        else setActive(Math.min(results.length - 1, current + 1))
        break
      case 'ArrowUp':
        if (fromInput) handled = false
        else if (current === 0) inputRef.current?.focus()
        else setActive(current - 1)
        break
      case 'Home':
        if (fromInput) handled = false
        else setActive(0)
        break
      case 'End':
        if (fromInput) handled = false
        else setActive(results.length - 1)
        break
      case 'Enter': {
        const r = results[current]
        if (r) locateFindResult(r)
        else handled = false
        break
      }
      case 'Escape':
        if (fromInput && query !== '') setQuery('')
        else handled = false
        break
      default:
        handled = false
    }
    if (handled) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  const groups = useMemo(() => {
    const g: { key: string; label: string; start: number; items: FindResult[] }[] = []
    results.forEach((r, i) => {
      const key = r.boardIndex === null ? 'world' : `b${r.boardIndex}`
      let last = g[g.length - 1]
      if (!last || last.key !== key) {
        last = { key, label: r.boardIndex === null ? 'World' : groupLabel(world, r.boardIndex), start: i, items: [] }
        g.push(last)
      }
      last.items.push(r)
    })
    return g
  }, [results, world])

  const hasQuery = deferredQuery.trim() !== '' && deferredQuery.trim() !== '@' && deferredQuery.trim() !== ':'
  const optionId = (i: number) => `${baseId}-opt-${i}`

  return (
    <div className={cx(styles.root, className)} data-testid="FindView">
      <div className={styles.toolbar}>
        <Input
          ref={inputRef}
          fieldClassName={styles.search}
          type="search"
          aria-label="Find in world"
          placeholder="Find text, @name, :label, flag or element"
          leading={<SearchIcon aria-hidden />}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => onListKey(e, true)}
          aria-controls={`${baseId}-list`}
        />
        <Segmented<'board' | 'all'>
          size="sm"
          aria-label="Where to search"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'board', label: 'This board' },
            { value: 'all', label: 'All boards' },
          ]}
        />
        <div className={styles.chips} role="group" aria-label="Search in">
          <button type="button" className={styles.chip} aria-pressed={kinds.size === 0} onClick={() => toggleKind('all')}>
            Everything
          </button>
          {FIND_KINDS.map((k) => (
            <button key={k} type="button" className={styles.chip} aria-pressed={kinds.has(k)} onClick={() => toggleKind(k)}>
              {FIND_KIND_LABELS[k]}
              {hasQuery && <span className={styles.count}>{out.counts[k]}</span>}
            </button>
          ))}
        </div>
        <span className={styles.status} role="status" aria-live="polite">
          {hasQuery
            ? out.truncated
              ? `Showing the first ${results.length} results — narrow the search`
              : `${results.length} ${results.length === 1 ? 'result' : 'results'}`
            : ''}
        </span>
      </div>

      {!hasQuery ? (
        <EmptyState
          className={styles.empty}
          size="sm"
          icon={<SearchIcon aria-hidden />}
          title="Find in world"
          description="Search object code, @names, :labels, flags and elements. Start with @ for names only or : for labels only."
        />
      ) : results.length === 0 ? (
        <EmptyState className={styles.empty} size="sm" title={scope === 'board' ? 'Nothing matches on this board.' : 'Nothing matches in this world.'} />
      ) : (
        <div
          ref={listRef}
          id={`${baseId}-list`}
          className={styles.list}
          role="listbox"
          aria-label="Find results"
          tabIndex={0}
          aria-activedescendant={optionId(current)}
          onKeyDown={(e) => onListKey(e, false)}
        >
          {groups.map((g) => (
            <div key={g.key} role="group" aria-labelledby={`${baseId}-${g.key}`}>
              <div id={`${baseId}-${g.key}`} className={styles.groupHeader} role="presentation">
                {g.label} <span className={styles.groupCount}>({g.items.length})</span>
              </div>
              {g.items.map((r, j) => {
                const i = g.start + j
                return (
                    <div
                      key={r.id}
                      id={optionId(i)}
                      data-index={i}
                      role="option"
                      aria-selected={i === current}
                      className={cx(styles.option, i === current && styles.active)}
                      onClick={() => {
                        setActive(i)
                        locateFindResult(r)
                      }}
                    >
                      <span className={styles.mark2}>
                        <KindMark r={r} />
                      </span>
                      <span className={styles.text}>
                        <Preview r={r} />
                        <span className={styles.caption}>{caption(r)}</span>
                      </span>
                    </div>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
