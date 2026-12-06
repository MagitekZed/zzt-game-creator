import { useEffect, useMemo, useRef, useState } from 'react'
import type { Board, Stat } from '../../../core/model'
import { inBoard, resolveCode, tileIndex } from '../../../core/model'
import { E, elementUsesStat, getElement } from '../../../core/elements'
import { statAt } from '../../../core/ops'
import { bstrToUnicode } from '../../../core/cp437'
import { statElement } from '../../../core/validate/util'
import { appStore, useStore } from '../../../state/store'
import { selectIsEditLocked } from '../../../state/selectors'
import type { CellRef } from '../../../state/types'
import { rectSelection } from '../../../state/slices/editor'
import { Badge, ConfirmDialog, EmptyState, Glyph, IconButton, MenuButton, cx } from '../../primitives'
import type { MenuEntry } from '../../primitives'
import { BanIcon, HelpIcon, LayersIcon, LinkIcon, LocateIcon, LockIcon, MoreIcon, PinIcon, PinOffIcon } from '../../icons'
import { useRunCommand } from '../../input'
import { cellGlyph, elementName, fmtCell, isNonStandard } from '../logic/format'
import type { ShownProblem } from '../logic/diagnostics'
import { problemsForCell, problemsForStat } from '../logic/diagnostics'
import { statsAtCell } from '../logic/statsQuery'
import { bindPartners } from '../widgets/BindBanner'
import { BindBanner } from '../widgets/BindBanner'
import { canMoveStat, deleteStat, editStat, moveStatInOrder, showInspectorTab } from '../actions'
import { useBoardProblems, useHasCommand, useIsExpert } from '../hooks'
import { inspectorUi } from '../uiStore'
import { PlacementPromptBanner } from '../prompt/PlacementPromptBanner'
import { StatEditorRegistry } from './StatEditors'
import type { EditField, StatEditorProps } from './StatEditors'
import { ProblemStrip } from './ProblemStrip'
import {
  AdvancedStatFields,
  AppearanceSection,
  CycleField,
  MissingStatBanner,
  ProgramSummary,
  Section,
  SelectionSummary,
  StatlessPanel,
  UnderField,
} from './Sections'
import shared from '../Inspector.module.css'
import styles from './tile.module.css'

/** The stat the inspector shows for a cell reference: the explicit index when it still stands there, else ZZT's GetStatIdAt (lowest index). */
export function resolveInspectedStat(board: Board, ref: CellRef): number {
  if (ref.statIndex !== undefined) {
    const s = board.stats[ref.statIndex]
    if (s && s.x === ref.x && s.y === ref.y) return ref.statIndex
  }
  if (!inBoard(ref.x, ref.y)) return -1
  return statAt(board, ref.x, ref.y)
}

/**
 * Tile tab (UI-SPEC §10.1). Follows `editor.inspected` (never raw hover):
 * header, problem strip, Behaviour (§10.2 editors), Appearance, Program,
 * Speed, Floor underneath, Advanced. Statless tiles, stat elements missing
 * their stat, multi-cell selections and the empty state have their own
 * layouts.
 */
export function TileInspector() {
  const selection = useStore((s) => s.editor.selection)
  const boardIndex = useStore((s) => s.editor.boardIndex)
  const ref = useStore((s) => s.editor.inspected)
  if (selection && selection.count > 1) return <SelectionSummary boardIndex={boardIndex} />
  // An inspected stat on no board: its board was deleted, or a version restore (or undo / redo across one) replaced
  // the world with one that does not hold it. History keeps it there until Undo or Redo brings it back (c1-4, k1-1):
  // when Undo itself took it away (the undo of a restore or of an added board), only Redo does (k2-2).
  const away = ref !== null && ref.boardIndex < 0
  if (!ref || away) {
    return (
      <div className={shared.panel}>
        <EmptyState
          icon={
            <span className={styles.emptyGlyph}>
              <Glyph char={2} attr={0x1f} scale={4} />
            </span>
          }
          title={away ? 'No longer in the world' : 'Nothing inspected yet'}
          description={
            away
              ? 'The inspected stat went with a deleted board or a version restore. Undo or Redo brings it back. Ctrl+click a tile, or press Enter at the cursor, to inspect another.'
              : 'Ctrl+click a tile, or press Enter at the cursor, to inspect it. Tiles you place appear here automatically.'
          }
        />
      </div>
    )
  }
  return <InspectedCell cellRef={ref} />
}

function InspectedCell({ cellRef }: { cellRef: CellRef }) {
  const board = useStore((s) => s.doc.world.boards[cellRef.boardIndex])
  const expert = useIsExpert()
  const problemsAll = useBoardProblems(cellRef.boardIndex)
  const locked = useStore(selectIsEditLocked)
  if (!board) return null
  const statIndex = resolveInspectedStat(board, cellRef)
  const stat = statIndex >= 0 ? board.stats[statIndex] : undefined
  const onBoard = inBoard(cellRef.x, cellRef.y)
  const ti = onBoard ? tileIndex(cellRef.x, cellRef.y) : -1
  const tileElement = ti >= 0 ? board.elements[ti] : -1
  const colour = ti >= 0 ? board.colors[ti] : 0
  // Opaque board (parse error, banner below) or a read-only tab (§15.3 Multi-tab: another tab holds the lock).
  const opaque = board.parseError !== undefined
  const readOnly = opaque || locked
  const cell: CellRef = { boardIndex: cellRef.boardIndex, x: cellRef.x, y: cellRef.y }
  const problems = stat ? problemsForStat(problemsAll, statIndex, cellRef.x, cellRef.y) : problemsForCell(problemsAll, cellRef.x, cellRef.y)
  // The element whose behaviour the stat has (a passage the player stands on is still a passage).
  const element = stat ? (statIndex > 0 && onBoard ? statElement(board, statIndex) : tileElement) : tileElement
  const missingStat = !stat && tileElement >= 0 && elementUsesStat(tileElement) && tileElement !== E.PLAYER

  return (
    <div className={shared.panel}>
      <InspectorHeader board={board} cell={cellRef} statIndex={statIndex} element={stat ? element : tileElement} problems={problems} readOnly={readOnly} />
      <PlacementPromptBanner />
      {opaque && (
        <div className={`${shared.banner} ${shared.banner_info}`} role="note">
          <span className={shared.bannerText}>This board could not be decoded and is read-only; it is saved back byte for byte.</span>
        </div>
      )}
      <ProblemStrip problems={missingStat ? problems.filter((x) => !x.fixes.some((f) => f.id === 'stat-add')) : problems} disabled={readOnly} />
      {stat ? (
        // Only an undecodable board disables a stat's sections wholesale (rg-2). In a read-only tab (§15.3) each edit
        // control takes `readOnly` itself (and stays focusable, §3.7), while reading stays possible: Edit program /
        // Edit text open the Code panel (read-only there, as Ctrl+E does), Go / Go to destination navigate, and
        // Advanced opens.
        <fieldset className={shared.fieldset} disabled={opaque}>
          <StatSections board={board} boardIndex={cellRef.boardIndex} statIndex={statIndex} stat={stat} element={element} tileElement={tileElement} colour={colour} cell={cell} expert={expert} readOnly={readOnly} problems={problems} />
        </fieldset>
      ) : (
        <fieldset className={shared.fieldset} disabled={readOnly}>
          {missingStat ? (
            <>
              <MissingStatBanner boardIndex={cellRef.boardIndex} x={cellRef.x} y={cellRef.y} element={tileElement} colour={colour} disabled={readOnly} />
              <StatlessPanel boardIndex={cellRef.boardIndex} x={cellRef.x} y={cellRef.y} element={tileElement} colour={colour} disabled={readOnly} />
            </>
          ) : tileElement >= 0 ? (
            <StatlessPanel boardIndex={cellRef.boardIndex} x={cellRef.x} y={cellRef.y} element={tileElement} colour={colour} disabled={readOnly} />
          ) : null}
        </fieldset>
      )}
    </div>
  )
}

interface StatSectionsProps {
  board: Board
  boardIndex: number
  statIndex: number
  stat: Stat
  element: number
  tileElement: number
  colour: number
  cell: CellRef
  expert: boolean
  readOnly: boolean
  problems: readonly ShownProblem[]
}

function StatSections(p: StatSectionsProps) {
  const { boardIndex, statIndex, stat, element, problems, readOnly, cell } = p
  const editorProps: StatEditorProps = {
    boardIndex,
    statIndex,
    stat,
    element,
    cell,
    expert: p.expert,
    disabled: readOnly,
    problems,
    onChange: (patch, field: EditField, label: string) =>
      editStat(boardIndex, statIndex, patch, { label, coalesceKey: `stat:${boardIndex}:${statIndex}:${field}` }),
  }
  const offBoard = !inBoard(stat.x, stat.y)
  const hasProgram = element === E.OBJECT || element === E.SCROLL
  return (
    <>
      <BindBanner boardIndex={boardIndex} statIndex={statIndex} disabled={readOnly} />
      {offBoard ? (
        <p className={shared.text}>This stat is outside the 60×25 board. ZZT addresses it without range checks, which corrupts memory.</p>
      ) : (
        <Section title="Behaviour">
          <StatEditorRegistry {...editorProps} />
        </Section>
      )}
      {!offBoard && p.tileElement >= 0 && (
        <AppearanceSection boardIndex={boardIndex} x={stat.x} y={stat.y} element={p.tileElement} colour={p.colour} disabled={readOnly} />
      )}
      {hasProgram && <ProgramSummary boardIndex={boardIndex} statIndex={statIndex} element={element} cell={cell} disabled={readOnly} problems={problems} />}
      <CycleField boardIndex={boardIndex} statIndex={statIndex} stat={stat} element={element} disabled={readOnly} problems={problems} />
      {!offBoard && <UnderField boardIndex={boardIndex} statIndex={statIndex} stat={stat} element={element} disabled={readOnly} problems={problems} />}
      <AdvancedStatFields boardIndex={boardIndex} statIndex={statIndex} stat={stat} element={element} disabled={readOnly} problems={problems} editorProps={editorProps} />
    </>
  )
}

interface HeaderProps {
  board: Board
  cell: CellRef
  statIndex: number
  element: number
  problems: readonly ShownProblem[]
  readOnly: boolean
}

/** Header (§10.1): glyph 3× in a 40×64 well, name, `(12, 7) · Stat 14 of 38`, badges, Locate · Help · Pin · ⋯. */
function InspectorHeader({ board, cell, statIndex, element, problems, readOnly }: HeaderProps) {
  const expert = useIsExpert()
  const pinned = useStore((s) => s.editor.inspectorPinned)
  const currentBoard = useStore((s) => s.editor.boardIndex)
  const run = useRunCommand()
  const hasCopy = useHasCommand('edit.copy')
  const hasRefs = useHasCommand('code.findReferences')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const headRef = useRef<HTMLDivElement | null>(null)
  const key = `${cell.boardIndex}:${cell.x}:${cell.y}:${statIndex}`
  const first = useRef(true)

  // After an automatic change the header flashes --accent-subtle (600 ms) without moving focus.
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const el = headRef.current
    if (!el) return
    el.classList.remove(styles.flash)
    void el.offsetWidth
    el.classList.add(styles.flash)
  }, [key])

  const onBoard = inBoard(cell.x, cell.y)
  const glyph = onBoard ? cellGlyph(board, cell.x, cell.y) : { char: 0x3f, attr: 0x4f }
  const stat = statIndex >= 0 ? board.stats[statIndex] : undefined
  const stacked = onBoard ? statsAtCell(board, cell.x, cell.y) : []
  const partners = stat ? bindPartners(board, statIndex) : []
  const locked = element === E.OBJECT && stat !== undefined && stat.p2 !== 0
  const name = element >= 0 ? elementName(element) : stat ? 'Off-board stat' : 'Tile'
  const where = cell.boardIndex !== currentBoard ? `Board ${cell.boardIndex} · ` : ''
  const sub = where + (stat
    ? expert
      ? `${fmtCell(cell.x, cell.y)} · Stat ${statIndex} of ${board.stats.length - 1}`
      : `${fmtCell(cell.x, cell.y)} · ${statIndex === 0 ? 'Player' : 'Active tile'}`
    : `${fmtCell(cell.x, cell.y)} · No settings`)
  const hasCode = stat ? resolveCode(board, statIndex) !== '' : false
  const stackWarn = problems.find((p) => p.rule === 'S-STACK-1')

  const menu: MenuEntry[] = []
  if (onBoard && cell.boardIndex === currentBoard) {
    menu.push({ id: 'pick', label: 'Pick up as brush', shortcut: 'Alt+click', onSelect: () => appStore.getState().editor.pickTile(cell.x, cell.y, { source: 'pickup' }) })
    if (hasCopy) {
      menu.push({
        id: 'copy',
        label: 'Copy',
        onSelect: () => {
          appStore.getState().editor.setSelection(rectSelection({ x: cell.x, y: cell.y }, { x: cell.x, y: cell.y }))
          run('edit.copy')
        },
      })
    }
  }
  if (stat) {
    menu.push({
      id: 'stats',
      label: 'Select in Stats',
      onSelect: () => {
        inspectorUi.getState().highlightStat(cell.boardIndex, statIndex)
        showInspectorTab('stats')
      },
    })
    if (hasRefs && element === E.OBJECT) menu.push({ id: 'refs', label: 'Find references', shortcut: 'Shift+F12', onSelect: () => run('code.findReferences', { boardIndex: cell.boardIndex, statIndex }) })
    if (expert && statIndex > 0) {
      // §10.1 Expert "Move up/down in stat order" (tooltip: Order sets tick phase); never stat 0.
      const move = (dir: -1 | 1) => {
        const at = moveStatInOrder(cell.boardIndex, statIndex, dir)
        if (at >= 0) inspectorUi.getState().highlightStat(cell.boardIndex, at)
      }
      menu.push({ type: 'separator' })
      menu.push({ type: 'label', id: 'order', label: 'Stat order · Order sets tick phase' })
      // No shortcut hint: Alt+↑/↓ work in the Stats list (§10.5), not in this tab or on the board (r4-12).
      menu.push({ id: 'moveUp', label: 'Move up in stat order', disabled: readOnly || !canMoveStat(board, statIndex, -1), onSelect: () => move(-1) })
      menu.push({ id: 'moveDown', label: 'Move down in stat order', disabled: readOnly || !canMoveStat(board, statIndex, 1), onSelect: () => move(1) })
    }
    if (statIndex > 0) {
      menu.push({ type: 'separator' })
      menu.push({ id: 'delete', label: 'Delete stat', danger: true, disabled: readOnly, onSelect: () => (hasCode && partners.length === 0 ? setConfirmDelete(true) : deleteStat(cell.boardIndex, statIndex)) })
    }
  }

  return (
    <div className={styles.header} ref={headRef}>
      <span className={styles.well}>
        <Glyph char={glyph.char} attr={glyph.attr} scale={3} blink="animate" label={`${name} glyph`} />
      </span>
      <div className={styles.headText}>
        <div className={styles.nameRow}>
          <h2 className={styles.name} title={name}>
            {stat && statIndex > 0 && element === E.OBJECT ? <ObjectTitle board={board} statIndex={statIndex} /> : name}
          </h2>
          <div className={styles.headButtons}>
            {onBoard && (
              <IconButton
                size="sm"
                icon={<LocateIcon size={14} />}
                label="Locate on the board"
                onClick={() => appStore.getState().view.locate({ boardIndex: cell.boardIndex, x: cell.x, y: cell.y, ...(statIndex >= 0 ? { statIndex } : {}) })}
              />
            )}
            <IconButton size="sm" icon={<HelpIcon size={14} />} label={`Help: ${name}`} onClick={() => appStore.getState().view.openHelp(`element:${element >= 0 ? element : 0}`)} />
            <IconButton
              size="sm"
              icon={pinned ? <PinOffIcon size={14} /> : <PinIcon size={14} />}
              label={pinned ? 'Unpin the inspector' : 'Pin the inspector to this tile'}
              pressed={pinned}
              onClick={() => appStore.getState().editor.pinInspector(!pinned)}
            />
            {menu.length > 0 && <MenuButton label="More actions" iconOnly icon={<MoreIcon size={14} />} iconSize="sm" items={menu} />}
          </div>
        </div>
        <span className={styles.sub}>{sub}</span>
        <div className={styles.badges}>
          {element >= 0 && isNonStandard(element) && <Badge preset="ns" />}
          {element > 53 || element === 46 ? <Badge preset="unsafe" /> : null}
          {partners.length > 0 && (
            <Badge tone="warn" variant="outline" title={`Shares code with ${partners.length} other stat${partners.length === 1 ? '' : 's'}`}>
              <LinkIcon size={11} aria-hidden="true" /> Shared ×{partners.length + 1}
            </Badge>
          )}
          {locked && (
            <Badge tone="neutral" variant="outline">
              <LockIcon size={11} aria-hidden="true" /> Locked
            </Badge>
          )}
          {stat && !onBoard && (
            <Badge tone="block" variant="soft">
              <BanIcon size={11} aria-hidden="true" /> Off-board
            </Badge>
          )}
          {stacked.length > 1 && (
            <Badge tone={stackWarn ? 'warn' : 'neutral'} variant="outline" title="Several stats share this cell">
              <LayersIcon size={11} aria-hidden="true" /> Stacked
            </Badge>
          )}
        </div>
        {stacked.length > 1 && (
          <div className={styles.stackChips} role="group" aria-label="Stats on this cell">
            {stacked.map((i) => (
              <button
                key={i}
                type="button"
                className={cx(shared.chip, i === statIndex && shared.chipActive)}
                aria-pressed={i === statIndex}
                onClick={() => appStore.getState().editor.inspect({ boardIndex: cell.boardIndex, x: cell.x, y: cell.y, statIndex: i })}
              >
                #{i}
              </button>
            ))}
          </div>
        )}
        {stackWarn && (
          <div className={`${shared.banner} ${shared.banner_warn}`} role="note">
            <span className={shared.bannerText}>{stackWarn.title}</span>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirmDelete}
        tone="danger"
        title={`Delete ${name} #${statIndex}?`}
        message="Its program is deleted with it. Undo (Ctrl+Z) brings it back."
        confirmLabel="Delete stat"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false)
          deleteStat(cell.boardIndex, statIndex)
        }}
      />
    </div>
  )
}

function ObjectTitle({ board, statIndex }: { board: Board; statIndex: number }) {
  const label = useMemo(() => {
    const code = resolveCode(board, statIndex)
    if (!code.startsWith('@')) return null
    const end = code.indexOf('\r')
    return bstrToUnicode(code.slice(1, end < 0 ? undefined : end)).trim()
  }, [board, statIndex])
  if (!label) return <>{getElement(E.OBJECT).displayName}</>
  return (
    <>
      @{label.toLowerCase()} <span className={shared.muted}>Object</span>
    </>
  )
}
