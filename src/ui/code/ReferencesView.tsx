/**
 * ReferencesView (UI-SPEC §11.6; BottomDrawer › References): the result of
 * "Find all references" (Shift+F12), grouped by object (and board), with a
 * `This board | World` scope toggle and "← Back" to where the search
 * started. A row opens the program at that line and pulses the object.
 */

import { useMemo, useRef } from 'react'
import type { KeyboardEvent } from 'react'
import { Button, EmptyState, Glyph, Segmented } from '../primitives'
import { ChevronLeftIcon, SearchIcon } from '../icons'
import { scopeProps } from '../input'
import { useStore, getState } from '../../state/store'
import type { ReferenceQuery } from '../../state/slices/code'
import { tileGlyph } from '../../core/render'
import { runReferences, ROW_KIND_LABEL } from './references'
import type { ReferenceGroup, ReferenceRow } from './references'
import styles from './CodePanel.module.css'

const SCOPES = [
  { value: 'board' as const, label: 'This board' },
  { value: 'world' as const, label: 'World' },
]

function GroupGlyph({ g }: { g: ReferenceGroup }) {
  const b = useStore((s) => s.doc.world.boards[g.boardIndex])
  const glyph = useMemo(() => (b && g.x >= 1 && g.x <= 60 && g.y >= 1 && g.y <= 25 ? tileGlyph(b, g.x, g.y) : null), [b, g.x, g.y])
  return glyph ? <Glyph char={glyph.char} attr={glyph.attr} /> : null
}

function openRow(g: ReferenceGroup, row: ReferenceRow): void {
  getState().view.locate({
    boardIndex: g.boardIndex,
    x: g.x,
    y: g.y,
    statIndex: g.statIndex,
    code: { statIndex: g.statIndex, line: row.line + 1, col: row.col + 1 },
  })
}

function describe(q: ReferenceQuery): string {
  if (q.kind === 'flag') return `flag ${q.word.toLowerCase()}`
  if (q.kind === 'name') return `@${q.word.toLowerCase()}`
  return `:${q.word.toLowerCase()}`
}

export function ReferencesView() {
  const query = useStore((s) => s.code.references)
  const back = useStore((s) => s.code.referencesBack)
  const world = useStore((s) => s.doc.world)
  const boardCount = useStore((s) => s.doc.world.boards.length)
  const result = useMemo(() => (query ? runReferences(world, query) : null), [world, query])
  const list = useRef<HTMLDivElement | null>(null)

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
    const rows = [...(list.current?.querySelectorAll<HTMLButtonElement>('button[data-ref-row]') ?? [])]
    if (rows.length === 0) return
    const i = rows.indexOf(document.activeElement as HTMLButtonElement)
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))
    rows[next]?.focus()
    e.preventDefault()
  }

  if (!query || !result) {
    return (
      <div className={styles.refs} data-testid="ReferencesView" {...scopeProps('list')}>
        <EmptyState
          icon={<SearchIcon />}
          title="No search yet"
          description="In the code editor, put the caret on a label, @name, send or flag and press Shift+F12 to list everything that uses it."
        />
      </div>
    )
  }

  const flags = query.kind === 'flag'
  const where = flags ? 'in this world' : query.scope === 'world' ? 'in this world' : `on board ${query.boardIndex}`
  return (
    <div className={styles.refs} data-testid="ReferencesView" {...scopeProps('list')}>
      <div className={styles.refsHeader}>
        {back && (
          <Button size="sm" variant="ghost" icon={<ChevronLeftIcon />} onClick={() => getState().code.openCode(back.ref, back.at)}>
            Back
          </Button>
        )}
        <div className={styles.refsTitle} role="status">
          {result.count === 0 ? 'No references' : `${result.count} reference${result.count === 1 ? '' : 's'}`} to <code>{describe(query)}</code> {where}
        </div>
        {!flags && boardCount > 1 && (
          <Segmented size="sm" aria-label="Search scope" value={query.scope} options={SCOPES} onChange={(v) => getState().code.setReferenceScope(v)} />
        )}
      </div>
      {result.count === 0 ? (
        <EmptyState
          title={`No references to ${describe(query)} ${where}.`}
          actions={
            !flags && query.scope === 'board' && boardCount > 1 ? (
              <Button size="sm" onClick={() => getState().code.setReferenceScope('world')}>
                Search world
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className={styles.refsBody} ref={list} onKeyDown={onKeyDown} role="list" aria-label={`References to ${describe(query)}`}>
          {result.groups.map((g) => (
            <div key={`${g.boardIndex}:${g.statIndex}`} className={styles.refsGroup} role="listitem">
              <div className={styles.refsGroupHead}>
                <GroupGlyph g={g} />
                <span>{g.title}</span>
                <span className={styles.count}>{query.scope === 'world' || flags ? `board ${g.boardIndex} · ` : ''}({g.x}, {g.y})</span>
              </div>
              {g.rows.map((row, i) => (
                <button key={i} type="button" data-ref-row="" className={styles.refsRow} onClick={() => openRow(g, row)} aria-label={`${g.title}, line ${row.line + 1}, ${ROW_KIND_LABEL[row.kind]}: ${row.text}`}>
                  <span className={styles.refsLine}>line {row.line + 1}</span>
                  <span className={styles.refsKind}>{ROW_KIND_LABEL[row.kind]}</span>
                  <span className={styles.refsCode}>
                    {row.text.slice(0, row.col)}
                    <mark className={styles.refsMatch}>{row.text.slice(row.col, row.colTo)}</mark>
                    {row.text.slice(row.colTo)}
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
