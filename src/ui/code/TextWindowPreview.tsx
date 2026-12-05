/**
 * TextWindowPreview (UI-SPEC §11.9, Alt+V): the turn containing the caret,
 * drawn exactly as ZZT draws it with the EGA font at 1× — a 50-column text
 * window (title from @name, $1E/$1F colours, centred $ lines, ! lines with ►)
 * or, for a one-line turn, the bottom message bar.
 *
 * Keys on the focused preview work like ZZT's window: ↑ ↓ PgUp PgDn Home End
 * move the selection; Enter (or a click) on a hyperlink jumps to its label.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, MouseEvent } from 'react'
import type { ByteString } from '../../core/model'
import { bstrToUnicode } from '../../core/cp437'
import { analyzeCode } from '../../core/oop/analyze'
import { EGA_8X14_CELL_H } from '../../render/font'
import { deviceScaleFor, useDevicePixelRatio } from '../primitives'
import { prefersReducedMotion } from '../styles/tokens'
import { analysisCode } from './problems'
import { paintGrid } from './paintGrid'
import {
  MESSAGE_START_P2,
  TEXT_WINDOW_HEIGHT,
  drawMessageBar,
  drawTextWindow,
  hyperlinkOf,
  lineAtRow,
  titleAfterMove,
  turnTextAt,
  windowTitle,
} from './textWindow'
import styles from './CodePanel.module.css'

export interface TextWindowPreviewProps {
  /** Editor text of the program. */
  readonly text: string
  /** 0-based caret line. */
  readonly caretLine: number
  readonly kind: 'object' | 'scroll'
  /** A hyperlink was chosen (Enter or click): its link as ZZT reads it ('label' or 'TARGET:label'). */
  readonly onHyperlink?: (link: ByteString) => void
}

export function TextWindowPreview({ text, caretLine, kind, onHyperlink }: TextWindowPreviewProps) {
  const dpr = useDevicePixelRatio()
  const k = deviceScaleFor(1, dpr)
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const { lines, title } = useMemo(() => {
    const program = analyzeCode(analysisCode(text))
    return { lines: turnTextAt(program, caretLine).lines, title: windowTitle(program, kind) }
  }, [text, caretLine, kind])
  const linesKey = lines.join('\r')
  const [linePos, setLinePos] = useState(1)
  const [moved, setMoved] = useState(false)
  useEffect(() => {
    setLinePos(1)
    setMoved(false)
  }, [linesKey])

  // The message bar cycles colours 9–15 as ElementMessageTimerTick does (static under reduced motion).
  const [p2, setP2] = useState(MESSAGE_START_P2)
  const single = lines.length === 1
  useEffect(() => {
    if (!single || prefersReducedMotion()) return
    setP2(MESSAGE_START_P2)
    const id = setInterval(() => setP2((v) => (v <= 1 ? MESSAGE_START_P2 : v - 1)), 110)
    return () => clearInterval(id)
  }, [single, linesKey])

  const grid = useMemo(() => {
    if (lines.length === 0) return null
    if (lines.length === 1) return drawMessageBar(lines[0] ?? '', p2)
    return drawTextWindow(lines, title, { linePos, ...(moved ? { titleOverride: titleAfterMove(lines, linePos, title) } : {}) })
  }, [lines, title, linePos, moved, p2])

  useLayoutEffect(() => {
    if (canvas.current && grid) paintGrid(canvas.current, grid, k, dpr)
  }, [grid, k, dpr])

  const move = (to: number): void => {
    const n = Math.max(1, Math.min(lines.length, to))
    if (n !== linePos) {
      setLinePos(n)
      setMoved(true)
    }
  }

  const choose = (lpos: number): boolean => {
    const link = hyperlinkOf(lines[lpos - 1] ?? '')
    if (link === null) return false
    onHyperlink?.(link)
    return true
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (lines.length < 2) return
    const page = TEXT_WINDOW_HEIGHT - 4
    const handled: Record<string, () => void> = {
      ArrowUp: () => move(linePos - 1),
      ArrowDown: () => move(linePos + 1),
      PageUp: () => move(linePos - page),
      PageDown: () => move(linePos + page),
      Home: () => move(1),
      End: () => move(lines.length),
      Enter: () => {
        choose(linePos)
      },
    }
    const f = handled[e.key]
    if (f) {
      e.preventDefault()
      e.stopPropagation()
      f()
    }
  }

  const onClick = (e: MouseEvent<HTMLCanvasElement>): void => {
    if (lines.length < 2) return
    const rect = e.currentTarget.getBoundingClientRect()
    const rowPx = rect.height / (TEXT_WINDOW_HEIGHT + 1)
    const row = Math.floor((e.clientY - rect.top) / (rowPx || EGA_8X14_CELL_H))
    const lpos = lineAtRow(lines, linePos, row)
    if (lpos === null) return
    if (!choose(lpos)) move(lpos)
  }

  if (!grid) {
    return (
      <div className={styles.preview} data-testid="TextWindowPreview">
        <div className={styles.previewNote}>This turn shows no text. Put the caret on text lines (after a label) to preview their window.</div>
      </div>
    )
  }

  const plain = lines.map((l) => bstrToUnicode(l))
  const description = single
    ? `Message bar: ${plain[0] ?? ''}`
    : `Text window "${bstrToUnicode(title)}", ${lines.length} lines. Line ${linePos} selected. Arrow keys move; Enter chooses a hyperlink.`
  return (
    <div className={styles.preview} data-testid="TextWindowPreview">
      <div className={styles.previewFrame} tabIndex={0} role="group" aria-label={description} onKeyDown={onKeyDown}>
        <canvas ref={canvas} className={styles.previewCanvas} onClick={onClick} aria-hidden="true" data-cols={grid.cols} data-rows={grid.rows} />
      </div>
      <ol className="zgc-sr-only">
        {plain.map((l, i) => (
          <li key={i}>{l === '' ? '(blank)' : l}</li>
        ))}
      </ol>
      <div className={styles.previewNote}>
        {single
          ? 'One line: ZZT shows it in the message bar at the bottom of the board.'
          : `${lines.length} lines in this turn's window. Click a hyperlink (►) to jump to its label.`}
      </div>
    </div>
  )
}
