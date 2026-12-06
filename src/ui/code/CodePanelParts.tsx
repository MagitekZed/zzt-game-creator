/**
 * Parts of the Code panel (UI-SPEC §11.1, §11.5, §11.7): buffer chips,
 * header, bind banner, problems strip and status line.
 */

import { useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Board, World } from '../../core/model'
import { tileIndex } from '../../core/model'
import { E } from '../../core/elements'
import { tileGlyph } from '../../core/render'
import { boardByteSize } from '../../core/format'
import { bindGroupOf, unbindStat, updateStat } from '../../core/ops'
import { Badge, Button, Glyph, IconButton, NumberField, Tooltip, cx } from '../primitives'
import { CloseIcon, ErrorIcon, EyeIcon, HelpIcon, LinkIcon, LocateIcon, StyleIcon, WarningIcon, ChevronDownIcon, ChevronRightIcon, CircleCheckIcon } from '../icons'
import { getState, useStore } from '../../state/store'
import { meter } from '../../state/slices/validation'
import type { CodeBufferRef } from '../../state/slices/code'
import { bufferKey } from '../../state/slices/code'
import { useSignal } from './signal'
import type { Signal } from './signal'
import type { CaretInfo } from './controller'
import type { CodeProblem } from './problems'
import { programDisplayName } from './session'
import { CharPicker } from './CharPicker'
import styles from './CodePanel.module.css'

const fmt = new Intl.NumberFormat('en-US')

function mapBoard(boardIndex: number, f: (b: Board) => Board) {
  return (w: World): World => {
    const b = w.boards[boardIndex]
    if (!b) return w
    const next = f(b)
    if (next === b) return w
    const boards = w.boards.slice()
    boards[boardIndex] = next
    return { ...w, boards }
  }
}

// ---------------------------------------------------------------------------
// Buffer chips
// ---------------------------------------------------------------------------

export function CodeBufferChips() {
  const buffers = useStore((s) => s.code.buffers)
  const active = useStore((s) => s.code.active)
  const current = useStore((s) => s.editor.boardIndex)
  const names = useStore((s) => buffers.map((b) => (b.parked ? (b.label ?? 'Object') : chipName(s.doc.world.boards[b.boardIndex], b))).join('\u0000'))
  const labels = names.split('\u0000')
  return (
    <div className={styles.chips} role="tablist" aria-label="Open programs" data-testid="CodeBufferChips">
      {buffers.map((b, i) => {
        const label = labels[i] ?? ''
        // A parked buffer: its program is not in the world (erased, cut or being moved); it comes back with it.
        const full = b.parked ? `${label} (no longer in the world)` : `${b.boardIndex !== current ? `Board ${b.boardIndex} · ` : ''}#${b.statIndex} ${label}`
        return (
          <span key={bufferKey(b)} className={cx(styles.chip, i === active && styles.chipActive, b.parked && styles.chipParked)} data-parked={b.parked || undefined}>
            <button type="button" role="tab" aria-selected={i === active} className={styles.chipLabel} title={full} onClick={() => getState().code.setActive(i)}>
              <span className={styles.chipIndex}>{b.parked ? '–' : `${b.boardIndex !== current ? `B${b.boardIndex} ` : ''}#${b.statIndex}`}</span>
              <span className={styles.chipText}>{label}</span>
            </button>
            <button type="button" className={styles.chipClose} aria-label={`Close ${full}`} title="Close (Alt+W)" onClick={() => getState().code.closeBuffer(i)}>
              <CloseIcon size={12} />
            </button>
          </span>
        )
      })}
    </div>
  )
}

function chipName(board: Board | undefined, b: CodeBufferRef): string {
  const n = programDisplayName(board, b.statIndex)
  if (n.startsWith('@')) return n
  return n.startsWith('Scroll') ? 'Scroll' : n.startsWith('Object') ? 'Object' : n
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

export interface CodeHeaderProps {
  readonly bufferRef: CodeBufferRef
  readonly readOnly: boolean
}

export function CodeHeader({ bufferRef, readOnly }: CodeHeaderProps) {
  const { boardIndex, statIndex } = bufferRef
  const board = useStore((s) => s.doc.world.boards[boardIndex])
  const previewOpen = useStore((s) => s.code.previewOpen)
  const stat = board?.stats[statIndex]
  const [charOpen, setCharOpen] = useState(false)
  const charButton = useRef<HTMLButtonElement | null>(null)
  if (!board || !stat) return null
  const i = tileIndex(stat.x, stat.y)
  const element = i < 0 ? 0 : (board.elements[i] ?? 0)
  const isObject = element === E.OBJECT
  const glyph = i < 0 ? null : tileGlyph(board, stat.x, stat.y)
  const name = programDisplayName(board, statIndex)
  const set = (label: string, patch: Parameters<typeof updateStat>[2], key: string): void => {
    getState().doc.apply(label, mapBoard(boardIndex, (b) => updateStat(b, statIndex, patch)), { boardIndex, coalesceKey: key })
  }
  return (
    <div className={styles.header} data-testid="CodeHeader">
      {glyph && <Glyph char={glyph.char} attr={glyph.attr} scale={2} label={`${isObject ? 'Object' : 'Scroll'} glyph`} />}
      <div className={styles.headerName}>
        <span className={styles.name} title={name}>
          {name}
        </span>
        <span className={styles.coords}>
          ({stat.x},{stat.y}) · stat {statIndex}
        </span>
      </div>
      <Tooltip content="Speed (cycle): the object runs every N game ticks. 1 is fastest; 0 never runs its program.">
        <span className={styles.speed}>
          <NumberField
            aria-label="Speed (cycle)"
            value={stat.cycle}
            min={0}
            max={32767}
            stepper
            size="md"
            readOnly={readOnly}
            onChange={(v) => set(`Set speed of ${name}`, { cycle: v }, `speed:${boardIndex}:${statIndex}`)}
          />
        </span>
      </Tooltip>
      {isObject && (
        <>
          <Tooltip content="Character the object is drawn with (#char changes it while playing)">
            <button ref={charButton} type="button" className={styles.charButton} aria-label={`Character ${stat.p1}`} disabled={readOnly} onClick={() => setCharOpen(true)}>
              <Glyph char={stat.p1} attr={0x0f} />
            </button>
          </Tooltip>
          <CharPicker
            open={charOpen}
            anchor={charButton}
            title="Object character"
            value={stat.p1}
            onClose={() => setCharOpen(false)}
            onPick={(c) => set(`Set character of ${name}`, { p1: c }, `char:${boardIndex}:${statIndex}`)}
          />
        </>
      )}
      {isObject && stat.p2 !== 0 && (
        <Tooltip content="Starts locked (P2 ≠ 0): it ignores touch, shot and sends from others until it runs #unlock.">
          <Badge tone="warn" variant="outline" tabIndex={0}>
            Locked
          </Badge>
        </Tooltip>
      )}
      <div className={styles.headerTools}>
        <IconButton icon={<LocateIcon />} label="Show on the board" onClick={() => getState().view.locate({ boardIndex, x: stat.x, y: stat.y, statIndex })} />
        <IconButton icon={<EyeIcon />} label="Text window preview" shortcut="Alt+V" pressed={previewOpen} onClick={() => getState().code.toggle('previewOpen')} />
        <IconButton icon={<HelpIcon />} label="ZZT-OOP help" onClick={() => getState().view.openHelp('zzt-oop')} />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bind banner
// ---------------------------------------------------------------------------

export function BindBanner({ bufferRef, readOnly }: { readonly bufferRef: CodeBufferRef; readonly readOnly: boolean }) {
  const { boardIndex, statIndex } = bufferRef
  const count = useStore((s) => {
    const b = s.doc.world.boards[boardIndex]
    return b && b.stats[statIndex] ? bindGroupOf(b, statIndex).length : 1
  })
  if (count < 2) return null
  return (
    <div className={styles.banner} role="note" data-testid="BindBanner">
      <span className={styles.bannerIcon}>
        <LinkIcon />
      </span>
      <span className={styles.bannerText}>Shared by {count} objects — edits apply to all of them (#bind).</span>
      <Button
        size="sm"
        variant="secondary"
        disabled={readOnly}
        onClick={() => {
          // The group keeps its program (the tab would follow it there); this object gets its own copy: keep showing it.
          if (getState().doc.apply('Unbind program', mapBoard(boardIndex, (b) => unbindStat(b, statIndex)), { boardIndex })) getState().code.retarget({ boardIndex, statIndex })
        }}
      >
        Unbind this one
      </Button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Problems strip (§11.5)
// ---------------------------------------------------------------------------

const SEV_ICON = { error: <ErrorIcon size={14} />, warning: <WarningIcon size={14} />, style: <StyleIcon size={14} /> } as const
const SEV_CLASS = { error: styles.sevError, warning: styles.sevWarning, style: styles.sevStyle } as const
const SEV_WORD = { error: 'Error', warning: 'Warning', style: 'Style' } as const

export function CodeProblemsStrip({ problems, onGo }: { readonly problems: Signal<CodeProblem[]>; readonly onGo: (p: CodeProblem) => void }) {
  const list = useSignal(problems)
  const open = useStore((s) => s.code.problemsOpen)
  const expert = useStore((s) => s.prefs.experience === 'expert')
  return (
    <section className={styles.section} aria-label="Problems in this program" data-testid="CodeProblemsStrip">
      <button type="button" className={styles.sectionHeader} aria-expanded={open} onClick={() => getState().code.toggle('problemsOpen')}>
        {open ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
        <span className={styles.sectionTitle}>Problems in this program ({list.length})</span>
      </button>
      {open &&
        (list.length === 0 ? (
          <div className={styles.noProblems}>
            <CircleCheckIcon size={14} /> No problems in this program.
          </div>
        ) : (
          <ul className={styles.problemList}>
            {list.map((p, i) => (
              <li key={`${p.rule}:${p.from}:${i}`}>
                <button type="button" className={styles.problemRow} onClick={() => onGo(p)} title={`${p.message} ${p.explanation}`}>
                  <span className={SEV_CLASS[p.severity]} role="img" aria-label={SEV_WORD[p.severity]}>
                    {SEV_ICON[p.severity]}
                  </span>
                  <span className={styles.problemText}>{p.message}</span>
                  {expert && <span className={styles.ruleChip}>{p.rule}</span>}
                  <span className={styles.problemLine}>line {p.line + 1}</span>
                </button>
              </li>
            ))}
          </ul>
        ))}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Status line (§11.7)
// ---------------------------------------------------------------------------

export function CodeStatusLine({ caret, boardIndex, finalCr, extra }: { readonly caret: Signal<CaretInfo>; readonly boardIndex: number; readonly finalCr: boolean; readonly extra?: ReactNode }) {
  const c = useSignal(caret)
  const board = useStore((s) => s.doc.world.boards[boardIndex])
  const warnAt = useStore((s) => s.prefs.meterThresholds.bytes)
  const bytes = useMemo(() => (board ? boardByteSize(board) : 0), [board])
  const m = meter(bytes, 20000, warnAt)
  const lenClass = c.limit === null ? undefined : c.cut ? styles.block : c.measured > c.limit ? styles.warn : undefined
  const boardClass = m.level === 'over' || m.level === 'full' ? styles.block : m.level === 'warn' ? styles.warn : undefined
  const sep = <span className={styles.sep}>·</span>
  return (
    <div className={styles.status} data-testid="CodeStatusLine">
      <span>
        Ln <b>{c.line}</b>, Col <b>{c.col}</b>
      </span>
      {/* The text-window width counter (§11.7) only on lines a text window shows (not @, #, :, ', /, ? lines). */}
      {c.limit !== null && (
        <>
          {sep}
          <Tooltip content={`Text windows show ${c.limit} characters cleanly${c.limit === 37 ? ' after ";" on hyperlink lines' : ''}; lines are cut at 50.`}>
            <span className={lenClass} tabIndex={0} aria-label={`Text width ${c.measured} of ${c.limit} characters`}>
              line {c.measured}/{c.limit}
            </span>
          </Tooltip>
        </>
      )}
      {sep}
      <span>{fmt.format(c.lines)} lines</span>
      {sep}
      <Tooltip content="Bytes this program takes (shared code counts once).">
        <span tabIndex={0}>{fmt.format(c.bytes)} B</span>
      </Tooltip>
      {sep}
      <Tooltip content="Board size as ZZT stores it; a board must stay under 20,000 bytes.">
        <span className={boardClass} tabIndex={0}>
          Board {fmt.format(bytes)} / 20,000 B
        </span>
      </Tooltip>
      {sep}
      <Tooltip
        content={
          c.hasLf
            ? 'This program contains LF bytes (␊), which are not line breaks in ZZT. Quick fix: Ctrl+.'
            : finalCr
              ? 'Lines end with CR only, plus a final CR, as ZZT writes them.'
              : 'The stored program has no final CR; editing it (or a clean export) adds one.'
        }
      >
        <span className={c.hasLf ? styles.block : finalCr ? styles.ok : styles.warn} tabIndex={0}>
          {c.hasLf ? 'LF ✗' : finalCr ? 'CR ✓' : 'CR –'}
        </span>
      </Tooltip>
      <span className={styles.statusSpacer} />
      {extra}
    </div>
  )
}
