/**
 * ToolHud (UI-SPEC §3.7 HUD pill, §2.7, §14.4): the canvas-anchored message
 * 12 px right/below the cell the user is acting on (the hovered cell in
 * mouse modality, else the keyboard cursor). Shows `view.hud` for its
 * lifetime (refusals 1600 ms, others `durationMs` or 2000 ms) with a "Why?"
 * link when the message names a help topic; refusals shake (reduced motion:
 * a 2 px --block outline flash). Clears the store's HUD when it expires if
 * nobody replaced it meanwhile.
 */

import { useEffect, useState } from 'react'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import { appStore, useStore } from '../../state/store'
import { pointerStore } from '../../state/slices/pointer'
import type { CellPos, HudMessage } from '../../state/types'
import { DEFAULT_HUD_MS } from '../../state/slices/view'
import { MOTION_MS } from '../styles/tokens'
import styles from './BoardViewport.module.css'

export interface ToolHudProps {
  /** CSS size of one cell (the HUD is positioned in board coordinates). */
  readonly cellW: number
  readonly cellH: number
}

export function hudLifetime(h: HudMessage): number {
  return h.durationMs ?? (h.kind === 'refusal' ? MOTION_MS.hudRefusal : DEFAULT_HUD_MS)
}

export function ToolHud({ cellW, cellH }: ToolHudProps) {
  const hud = useStore((s) => s.view.hud)
  const [visible, setVisible] = useState<{ hud: HudMessage; at: CellPos } | null>(null)

  useEffect(() => {
    if (!hud) {
      setVisible(null)
      return
    }
    const s = appStore.getState()
    const hover = pointerStore.getState().hover
    const at = s.editor.modality === 'mouse' && hover ? hover : s.editor.cursor
    setVisible({ hud, at })
    const id = setTimeout(() => {
      setVisible((v) => (v && v.hud === hud ? null : v))
      if (appStore.getState().view.hud === hud) appStore.getState().view.clearHud()
    }, hudLifetime(hud))
    return () => clearTimeout(id)
  }, [hud])

  if (!visible) return null
  const { hud: h, at } = visible
  // Flip left/up near the right/bottom edges so the pill stays over the well.
  const right = at.x > BOARD_WIDTH - 12
  const below = at.y < BOARD_HEIGHT - 2
  const style = {
    left: right ? undefined : at.x * cellW + 12,
    right: right ? (BOARD_WIDTH - at.x + 1) * cellW + 12 : undefined,
    top: below ? at.y * cellH + 4 : undefined,
    bottom: below ? undefined : (BOARD_HEIGHT - at.y + 1) * cellH + 4,
  }
  const kindClass = h.kind === 'refusal' ? styles.hudRefusal : h.kind === 'warning' ? styles.hudWarning : ''
  return (
    <div key={h.ts} className={`${styles.hud} ${kindClass}`} style={style} role={h.kind === 'refusal' ? 'alert' : 'status'} data-testid="ToolHud">
      <span>{h.text}</span>
      {h.why && (
        <button type="button" className={styles.hudWhy} onClick={() => appStore.getState().view.openHelp(h.why ?? null)}>
          Why?
        </button>
      )}
    </div>
  )
}
