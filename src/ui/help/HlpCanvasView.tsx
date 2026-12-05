/**
 * "View as in ZZT" (UI-SPEC §18.1): the help document in ZZT's own blue text
 * window, drawn on a canvas with the EGA 8×14 font at an integer device
 * scale. ↑/↓ (PgUp/PgDn, Home/End) move ZZT's » « line selector, Enter or a
 * click follows a ► link, as in ZZT.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactElement } from 'react'
import { EGA_8X14_CELL_H, EGA_8X14_CELL_W, blitCells } from '../../render'
import { deviceScaleFor, useDevicePixelRatio } from '../primitives'
import type { HlpFileName, HlpLine } from './hlp'
import { ZZT_VIEW_COLS, zztViewCells, zztViewLineAtRow, zztViewRowOfLine } from './hlp/zztView'
import { hlpLinkTopic } from './topics'
import styles from './Help.module.css'

export interface HlpCanvasViewProps {
  readonly file: HlpFileName
  readonly title: string
  readonly lines: readonly HlpLine[]
  readonly onNavigate: (topic: string) => void
  /** Line to select first (e.g. the anchor's line), else the first line. */
  readonly initialLine?: number
}

function canDraw(): boolean {
  return typeof navigator === 'undefined' || !/jsdom/i.test(navigator.userAgent)
}

export function HlpCanvasView({ file, title, lines, onNavigate, initialLine = 0 }: HlpCanvasViewProps): ReactElement {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const [selected, setSelected] = useState(() => Math.max(0, Math.min(initialLine, lines.length - 1)))
  const dpr = useDevicePixelRatio()
  const k = deviceScaleFor(1, dpr)
  const view = useMemo(() => zztViewCells(lines, title, selected), [lines, title, selected])
  const widthCss = ZZT_VIEW_COLS * EGA_8X14_CELL_W
  const heightCss = view.rows * EGA_8X14_CELL_H

  useEffect(() => {
    setSelected(Math.max(0, Math.min(initialLine, lines.length - 1)))
  }, [lines, initialLine])

  useLayoutEffect(() => {
    const canvas = ref.current
    if (!canvas || !canDraw()) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const off = document.createElement('canvas')
    off.width = widthCss
    off.height = heightCss
    const octx = off.getContext('2d')
    if (!octx) return
    blitCells(octx, view.cells, view.cols, view.rows)
    ctx.imageSmoothingEnabled = false
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(off, 0, 0, widthCss * k, heightCss * k)
  }, [view, k, widthCss, heightCss])

  // Keep the selected line in view.
  useEffect(() => {
    const canvas = ref.current
    const scroller = canvas?.closest<HTMLElement>('[data-help-scroll]')
    if (!canvas || !scroller) return
    const top = canvas.offsetTop + zztViewRowOfLine(selected) * EGA_8X14_CELL_H
    const bottom = top + EGA_8X14_CELL_H
    if (top - 3 * EGA_8X14_CELL_H < scroller.scrollTop) scroller.scrollTop = Math.max(0, top - 3 * EGA_8X14_CELL_H)
    else if (bottom + 3 * EGA_8X14_CELL_H > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = bottom + 3 * EGA_8X14_CELL_H - scroller.clientHeight
  }, [selected])

  const follow = (index: number): void => {
    const line = lines[index]
    if (!line || line.kind !== 'link') return
    const topic = hlpLinkTopic(file, line)
    if (topic !== null) onNavigate(topic)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLCanvasElement>): void => {
    const page = 14
    const last = lines.length - 1
    let next = selected
    switch (e.key) {
      case 'ArrowUp':
        next = selected - 1
        break
      case 'ArrowDown':
        next = selected + 1
        break
      case 'PageUp':
        next = selected - page
        break
      case 'PageDown':
        next = selected + page
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = last
        break
      case 'Enter':
        e.preventDefault()
        follow(selected)
        return
      default:
        return
    }
    e.preventDefault()
    setSelected(Math.max(0, Math.min(last, next)))
  }

  const onClick = (e: MouseEvent<HTMLCanvasElement>): void => {
    const rect = e.currentTarget.getBoundingClientRect()
    const row = Math.floor((e.clientY - rect.top) / EGA_8X14_CELL_H)
    const index = zztViewLineAtRow(row, lines.length)
    if (index < 0) return
    setSelected(index)
    follow(index)
  }

  const current = lines[selected]
  return (
    <div className={styles.zztView}>
      <canvas
        ref={ref}
        width={widthCss * k}
        height={heightCss * k}
        style={{ width: widthCss, height: heightCss }}
        className={styles.zztCanvas}
        tabIndex={0}
        role="img"
        aria-label={`${title}, shown as ZZT’s text window. Arrow keys move the selector, Enter follows a link. Turn off “View as in ZZT” for readable text.`}
        onKeyDown={onKeyDown}
        onClick={onClick}
        data-selected-line={selected}
      />
      <p className="zgc-sr-only" aria-live="polite">
        {current ? (current.kind === 'link' ? `Link: ${current.text}` : current.text) : ''}
      </p>
    </div>
  )
}
