/**
 * CP437 character picker (UI-SPEC §11.4 Alt+A "CP437 insert", and the code
 * header's Char button): the 256 glyphs drawn with the board's EGA font in a
 * 32 × 8 grid. Arrow keys / Home / End move, Enter picks, Esc closes; the
 * highlighted cell is shown inverted like a ZZT selection.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, MouseEvent } from 'react'
import { CP437_TO_UNICODE } from '../../core/cp437'
import { Popover, deviceScaleFor, useDevicePixelRatio } from '../primitives'
import type { AnchorProp } from '../primitives'
import { paintGrid } from './paintGrid'
import type { CellGrid } from './textWindow'
import styles from './CodePanel.module.css'

export const CHAR_GRID_COLS = 32
export const CHAR_GRID_ROWS = 8
const SCALE = 2

/** The picker grid: white on black, disabled dark grey, the selection inverted. */
export function charGridCells(selected: number, disabled: ReadonlySet<number>): CellGrid {
  const cells = new Uint16Array(256)
  for (let c = 0; c < 256; c++) {
    const attr = c === selected ? 0x70 : disabled.has(c) ? 0x08 : 0x0f
    cells[c] = (attr << 8) | c
  }
  return { cols: CHAR_GRID_COLS, rows: CHAR_GRID_ROWS, cells }
}

const hex = (n: number): string => `$${n.toString(16).toUpperCase().padStart(2, '0')}`

export interface CharPickerProps {
  readonly open: boolean
  readonly anchor: AnchorProp
  readonly title: string
  /** Initially highlighted character. */
  readonly value?: number
  /** Characters that cannot be picked (e.g. 0, 10, 13 in code). */
  readonly disabled?: readonly number[]
  readonly onPick: (char: number) => void
  readonly onClose: () => void
}

export function CharPicker({ open, anchor, title, value = 1, disabled = [], onPick, onClose }: CharPickerProps) {
  const [sel, setSel] = useState(value)
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const wrap = useRef<HTMLDivElement | null>(null)
  const dpr = useDevicePixelRatio()
  const k = deviceScaleFor(SCALE, dpr)
  const blocked = new Set(disabled)
  const blockedKey = disabled.join(',')
  useEffect(() => {
    if (open) setSel(value)
  }, [open, value])
  useLayoutEffect(() => {
    if (open && canvas.current) paintGrid(canvas.current, charGridCells(sel, new Set(blockedKey === '' ? [] : blockedKey.split(',').map(Number))), k, dpr)
  }, [open, sel, k, dpr, blockedKey])

  const pick = (c: number): void => {
    if (blocked.has(c)) return
    onPick(c)
    onClose()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -CHAR_GRID_COLS, ArrowDown: CHAR_GRID_COLS }
    if (e.key in moves) {
      e.preventDefault()
      e.stopPropagation()
      setSel((v) => (v + (moves[e.key] ?? 0) + 256) % 256)
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      e.stopPropagation()
      setSel(e.key === 'Home' ? 0 : 255)
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      pick(sel)
    }
  }
  const cellAt = (e: MouseEvent<HTMLCanvasElement>): number => {
    const r = e.currentTarget.getBoundingClientRect()
    const col = Math.floor(((e.clientX - r.left) / r.width) * CHAR_GRID_COLS)
    const row = Math.floor(((e.clientY - r.top) / r.height) * CHAR_GRID_ROWS)
    return Math.max(0, Math.min(255, row * CHAR_GRID_COLS + col))
  }
  return (
    <Popover open={open} onClose={() => onClose()} anchor={anchor} placement="bottom-start" title={title} width="auto" initialFocus={wrap}>
      <div
        ref={wrap}
        className={styles.charGridWrap}
        tabIndex={0}
        role="grid"
        aria-label={`${title}: character ${sel} (${hex(sel)}) ${CP437_TO_UNICODE[sel] ?? ''}${blocked.has(sel) ? ', not available' : ''}. Arrow keys move, Enter picks.`}
        onKeyDown={onKeyDown}
      >
        <canvas
          ref={canvas}
          className={styles.charGrid}
          aria-hidden="true"
          onMouseMove={(e) => setSel(cellAt(e))}
          onClick={(e) => pick(cellAt(e))}
        />
      </div>
      <div className={styles.charInfo} aria-hidden="true">
        {sel} · {hex(sel)} · {CP437_TO_UNICODE[sel]}
        {blocked.has(sel) ? ' · not available here' : ''}
      </div>
    </Popover>
  )
}
