/**
 * HoverCard (UI-SPEC §5.5): after the mouse rests 600 ms on a cell (and
 * vanishes on any movement), a 260 px card offset +16/+20 from the pointer,
 * flipped at the window edges: the tile glyph at 3×, element name (+ ID in
 * Expert), colour names with hex, stat number / cycle / named
 * parameters / Under, program size for objects and scrolls, and the first
 * problem on the cell. Setting: on in Basic, off in Expert by default
 * (selectHoverCardOn). Everything here is also in the StatusBar or Inspector.
 *
 * It listens to the pointer store imperatively; React renders only when the
 * card appears or disappears.
 */

import { useEffect, useState } from 'react'
import { tileGlyph } from '../../core/render'
import { E } from '../../core/elements'
import { appStore, useStore } from '../../state/store'
import { pointerStore } from '../../state/slices/pointer'
import { selectHoverCardOn } from '../../state/selectors'
import type { CellPos, UiDiagnostic } from '../../state/types'
import { Glyph, Portal } from '../primitives'
import { LEVEL_ICONS } from '../icons'
import { pointerClient } from './CanvasInputController'
import { colourName, describeCell, hex2 } from './readout'
import type { CellInfo } from './readout'
import styles from './BoardViewport.module.css'

export const HOVER_CARD_DELAY_MS = 600
export const HOVER_CARD_WIDTH = 260

interface CardState {
  readonly info: CellInfo
  readonly glyph: { char: number; attr: number }
  readonly problem: UiDiagnostic | null
  readonly left: number
  readonly top: number
}

/** Card position: +16/+20 from the pointer, flipped to stay inside the window. */
export function hoverCardPosition(px: number, py: number, w: number, h: number, vw: number, vh: number): { left: number; top: number } {
  let left = px + 16
  let top = py + 20
  if (left + w > vw - 8) left = Math.max(8, px - 16 - w)
  if (top + h > vh - 8) top = Math.max(8, py - 20 - h)
  return { left, top }
}

function firstProblem(diags: readonly UiDiagnostic[], ignored: readonly string[], cell: CellPos, board: { stats: readonly { x: number; y: number }[] }): UiDiagnostic | null {
  const order = ['blocker', 'error', 'warning', 'tidy', 'info', 'style']
  const at = diags.filter((d) => {
    if (ignored.includes(d.id)) return false
    if (d.location.x === cell.x && d.location.y === cell.y) return true
    const s = d.location.stat !== undefined ? board.stats[d.location.stat] : undefined
    return s !== undefined && s.x === cell.x && s.y === cell.y
  })
  at.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level))
  return at[0] ?? null
}

export function HoverCard() {
  const enabled = useStore(selectHoverCardOn)
  const expert = useStore((s) => s.prefs.experience === 'expert')
  const [card, setCard] = useState<CardState | null>(null)

  useEffect(() => {
    if (!enabled) {
      setCard(null)
      return
    }
    let timer: ReturnType<typeof setTimeout> | null = null
    const hide = (): void => setCard((c) => (c ? null : c))
    const arm = (): void => {
      if (timer) clearTimeout(timer)
      timer = null
      const p = pointerStore.getState()
      if (!p.hover || p.dragging) return
      timer = setTimeout(() => {
        const s = appStore.getState()
        const ps = pointerStore.getState()
        if (!ps.hover || ps.dragging || s.editor.modality !== 'mouse') return
        const board = s.doc.world.boards[s.editor.boardIndex]
        const info = board ? describeCell(s.doc.world, s.editor.boardIndex, ps.hover.x, ps.hover.y) : null
        if (!board || !info) return
        const glyph = tileGlyph(board, ps.hover.x, ps.hover.y, { mode: s.view.overlays.invisibleAsBlock ? 'editor' : 'game' })
        const problem = firstProblem(s.validation.byBoard[s.editor.boardIndex] ?? [], s.doc.meta.ignoredDiagnostics, ps.hover, board)
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1920
        const vh = typeof window !== 'undefined' ? window.innerHeight : 1080
        const pos = hoverCardPosition(pointerClient.x, pointerClient.y, HOVER_CARD_WIDTH, 180, vw, vh)
        setCard({ info, glyph, problem, ...pos })
      }, HOVER_CARD_DELAY_MS)
    }
    const unsub = pointerStore.subscribe((st, prev) => {
      if (st.lastPointerTs !== prev.lastPointerTs || st.hover !== prev.hover || st.dragging !== prev.dragging) {
        hide()
        arm()
      }
    })
    const unsubKey = appStore.subscribe(
      (s) => s.editor.modality,
      (m) => {
        if (m !== 'mouse') hide()
      },
    )
    return () => {
      unsub()
      unsubKey()
      if (timer) clearTimeout(timer)
    }
  }, [enabled])

  if (!card) return null
  const { info, glyph, problem } = card
  const st = info.stat
  const Icon = problem ? LEVEL_ICONS[problem.level] : null
  return (
    <Portal>
      <div className={styles.hoverCard} style={{ left: card.left, top: card.top, width: HOVER_CARD_WIDTH }} role="tooltip" data-testid="HoverCard">
        <div className={styles.hoverHead}>
          <span className={styles.hoverGlyph}>
            <Glyph char={glyph.char} attr={glyph.attr} scale={3} />
          </span>
          <span className={styles.hoverTitle}>
            <span className={styles.hoverName}>
              {info.isText ? 'Text' : info.elementName}
              {expert && <span className={styles.hoverMuted}> · ID {info.element}</span>}
            </span>
            <span className={styles.hoverMuted}>
              {info.x}, {info.y}
            </span>
          </span>
        </div>
        <dl className={styles.hoverList}>
          {info.element !== E.EMPTY && (
            <>
              <dt>Colour</dt>
              <dd>
                {colourName(info.isText ? info.drawAttr : info.colour)}
                {!info.isText && ` · ${hex2(info.colour)}`}
              </dd>
            </>
          )}
          {info.hiddenColour && (
            <>
              <dt>Hidden colour</dt>
              <dd>
                {colourName(info.colour)} · {hex2(info.colour)}
              </dd>
            </>
          )}
          {info.isText && (
            <>
              <dt>Character</dt>
              <dd>{info.char}</dd>
            </>
          )}
          {st && info.element !== E.PLAYER && (
            <>
              <dt>Stat</dt>
              <dd>
                #{st.index} · cycle {st.cycle}
              </dd>
              {st.params.map((p) => (
                <div key={p.label} className={styles.hoverRow}>
                  <dt>{p.label}</dt>
                  <dd>{p.value}</dd>
                </div>
              ))}
              <dt>Under</dt>
              <dd>
                {st.underName}
                {expert && ` · ${hex2(st.underColour)}`}
              </dd>
              {(st.name || st.codeBytes > 0) && (
                <>
                  <dt>Program</dt>
                  <dd>
                    {st.name ? `@${st.name} · ` : ''}
                    {st.codeBytes.toLocaleString('en-US')} bytes{st.boundTo > 0 ? ` (shared with #${st.boundTo})` : ''}
                  </dd>
                </>
              )}
            </>
          )}
          {info.passage && (
            <>
              <dt>Leads to</dt>
              <dd>
                {info.passage.missing ? `board ${info.passage.dest} (missing)` : `board ${info.passage.dest}${info.passage.destTitle ? ` · ${info.passage.destTitle}` : ''}`}
              </dd>
            </>
          )}
        </dl>
        {(problem || info.invalid) && (
          <div className={styles.hoverProblem}>
            {Icon && <Icon size={14} aria-hidden />}
            <span>{problem ? problem.title : info.invalid}</span>
          </div>
        )}
      </div>
    </Portal>
  )
}
