/**
 * Colour matrix popover (UI-SPEC §6.3, ▦ / Shift+K Modern / k KevEdit):
 * 16 columns (foreground) × 8 rows (background) of 24×28 cells, each drawing
 * the brush glyph (▒ for Empty) in that combination; a blink switch on top.
 * Arrows move, Enter applies, Esc closes. Opened from the keyboard it is
 * anchored 12 px from the board's keyboard cursor; from the mouse, below
 * the control that opened it.
 *
 * `MatrixHost` renders it for the requests in the palette store; it lives in
 * the BrushPanel and the MiniToolbelt (the most recently mounted host shows it).
 */

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { appStore, useStoreShallow } from '../../state/store'
import { choiceToByte } from '../../state/slices/editor'
import type { ChoiceColour } from '../../state/types'
import { Glyph, Popover, Switch, cx } from '../primitives'
import type { AnchorProp, VirtualAnchor } from '../primitives'
import { colourName, derivedColourFor, describeAttr, hexByte } from './colour'
import { swatchGlyph } from './glyphs'
import { useBlinkMode } from './hooks'
import { paletteStore, usePaletteStore } from './paletteStore'
import { pickChoice, egaStyle } from './ColourPicker'
import styles from './ColourMatrix.module.css'

const FGS = Array.from({ length: 16 }, (_, i) => i)
const BGS = Array.from({ length: 8 }, (_, i) => i)

/** Next (fg, bg) for a navigation key in the 16×8 matrix (pure; tests). */
export function navigateMatrix(fg: number, bg: number, key: string): { fg: number; bg: number } | null {
  switch (key) {
    case 'ArrowLeft':
      return { fg: (fg + 15) % 16, bg }
    case 'ArrowRight':
      return { fg: (fg + 1) % 16, bg }
    case 'ArrowUp':
      return { fg, bg: (bg + 7) % 8 }
    case 'ArrowDown':
      return { fg, bg: (bg + 1) % 8 }
    case 'Home':
      return { fg: 0, bg }
    case 'End':
      return { fg: 15, bg }
    default:
      return null
  }
}

/** A virtual anchor 12 px right of the board's keyboard cursor cell, if the board canvas is on screen. */
export function cursorAnchor(cursor: { x: number; y: number }): VirtualAnchor | null {
  if (typeof document === 'undefined') return null
  const canvas = document.querySelector<HTMLCanvasElement>('[data-region="board"] canvas')
  if (!canvas) return null
  const r = canvas.getBoundingClientRect()
  if (r.width <= 0 || r.height <= 0) return null
  const w = r.width / 60
  const h = r.height / 25
  const left = r.left + cursor.x * w + 12
  const top = r.top + (cursor.y - 1) * h
  return {
    getBoundingClientRect: () => ({ x: left, y: top, left, top, right: left, bottom: top + h, width: 0, height: h, toJSON: () => ({}) }) as DOMRect,
  }
}

export interface ColourMatrixPopoverProps {
  open: boolean
  anchor: AnchorProp
  onClose: () => void
  placement?: 'right-start' | 'bottom-start' | 'top-start'
}

export function ColourMatrixPopover({ open, anchor, onClose, placement = 'bottom-start' }: ColourMatrixPopoverProps) {
  const gridRef = useRef<HTMLDivElement | null>(null)
  return (
    <Popover open={open} anchor={anchor} onClose={onClose} title="Colour matrix" placement={placement} offset={placement === 'right-start' ? 0 : 4} initialFocus={gridRef} width="auto">
      {open && <MatrixBody gridRef={gridRef} onDone={onClose} />}
    </Popover>
  )
}

function MatrixBody({ gridRef, onDone }: { gridRef: RefObject<HTMLDivElement | null>; onDone: () => void }) {
  const base = useId().replace(/:/g, '')
  const { brush, choice, zzt } = useStoreShallow((s) => ({ brush: s.editor.brush, choice: s.editor.choice, zzt: s.editor.zztColours }))
  const blinkMode = useBlinkMode()
  const [active, setActive] = useState<{ fg: number; bg: number }>({ fg: choice.fg, bg: choice.bg })
  const cellId = (fg: number, bg: number): string => `${base}-${bg}-${fg}`

  const apply = (c: ChoiceColour): void => {
    pickChoice(c)
    onDone()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return
    const next = navigateMatrix(active.fg, active.bg, e.key)
    if (next) {
      e.preventDefault()
      setActive(next)
      return
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      apply({ fg: active.fg, bg: active.bg, blink: choice.blink })
    }
  }

  const cells = useMemo(
    () =>
      BGS.map((bg) =>
        FGS.map((fg) => {
          const c = { fg, bg, blink: choice.blink }
          const exact = choiceToByte(c)
          // Text brushes show their style for the foreground; everything else the exact combination.
          const d = derivedColourFor(brush, c, false)
          return { fg, bg, g: swatchGlyph(brush, d.element, d.element === brush.element ? exact : d.colour), exact }
        }),
      ),
    [brush, choice.blink],
  )

  return (
    <div className={styles.matrix}>
      <div className={styles.top}>
        <Switch checked={choice.blink} onChange={(b) => pickChoice({ ...choice, blink: b })} label="Blink" />
        <span className={styles.readout}>
          {hexByte(choiceToByte({ ...active, blink: choice.blink }))} · {describeAttr(choiceToByte({ ...active, blink: choice.blink }))}
        </span>
      </div>
      {zzt && <p className={styles.note}>ZZT colours is on: the element's own rule still applies when you place it.</p>}
      <div className={styles.table}>
        <div className={styles.corner} aria-hidden="true" />
        {FGS.map((fg) => (
          <div key={fg} className={styles.colHead} aria-hidden="true" title={colourName(fg)}>
            <span className={styles.headChip} style={egaStyle(fg)} />
          </div>
        ))}
      </div>
      <div
        ref={gridRef}
        role="grid"
        aria-label="Foreground and background colours"
        aria-activedescendant={cellId(active.fg, active.bg)}
        tabIndex={0}
        className={styles.grid}
        onKeyDown={onKeyDown}
      >
        {cells.map((row, bg) => (
          <div role="row" key={bg} className={styles.row}>
            <div role="rowheader" className={styles.rowHead} title={`Background ${colourName(bg)}`}>
              <span className={styles.headChip} style={egaStyle(bg)} />
              <span className={styles.rowName}>{colourName(bg)}</span>
            </div>
            {row.map(({ fg, g, exact }) => {
              const selected = fg === choice.fg && bg === choice.bg
              const isActive = fg === active.fg && bg === active.bg
              return (
                <div
                  key={fg}
                  id={cellId(fg, bg)}
                  role="gridcell"
                  aria-selected={selected}
                  aria-label={`${colourName(fg)} on ${colourName(bg).toLowerCase()}, ${hexByte(exact)}`}
                  className={cx(styles.cell, selected && styles.selected, isActive && styles.active)}
                  style={egaStyle(bg)}
                  onPointerEnter={() => setActive({ fg, bg })}
                  onClick={() => apply({ fg, bg, blink: choice.blink })}
                >
                  <Glyph char={g.char} attr={g.attr} scale={2} blink={blinkMode} />
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Renders the colour matrix for palette-store requests (Shift+K, ▦ buttons)
 * while this host is the active one.
 */
export function MatrixHost({ fallbackAnchor }: { fallbackAnchor: RefObject<HTMLElement | null> }) {
  const id = useId()
  const hosts = usePaletteStore((s) => s.matrixHosts)
  const request = usePaletteStore((s) => s.matrix)
  useEffect(() => paletteStore.getState().addMatrixHost(id), [id])
  const mine = hosts[hosts.length - 1] === id
  const open = mine && request !== null
  const anchor = useMemo<AnchorProp | null>(() => {
    if (!request) return null
    if (request.via === 'mouse' && request.anchor?.isConnected) return request.anchor
    if (request.via === 'keyboard') {
      // Read the cursor when the request arrives: no re-render on cursor moves.
      const a = cursorAnchor(appStore.getState().editor.cursor)
      if (a) return a
    }
    return fallbackAnchor.current
  }, [request, fallbackAnchor])
  if (!open || !anchor) return null
  const nearCursor = request.via === 'keyboard' && anchor !== fallbackAnchor.current
  return <ColourMatrixPopover open anchor={anchor} placement={nearCursor ? 'right-start' : 'bottom-start'} onClose={() => paletteStore.getState().closeMatrix()} />
}
