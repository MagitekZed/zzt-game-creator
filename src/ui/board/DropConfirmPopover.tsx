/**
 * "Place anyway?" for an Unsafe element (Message timer, Monitor) dropped from
 * the palette onto the canvas in Expert mode (UI-SPEC §9.1): the same
 * confirmation the palette shows when the row is clicked, anchored at the
 * drop cell. Cancel is focused first; Esc / an outside press cancel. Only on
 * "Place anyway" is the element placed (and made the brush).
 */

import { useMemo, useRef } from 'react'
import { useStore as useVanillaStore } from 'zustand'
import { appStore } from '../../state/store'
import { Button, Popover } from '../primitives'
import type { VirtualAnchor } from '../primitives'
import { elementLabel, unsafeConfirmText } from '../palette/catalog'
import { boardUiStore } from './boardUiStore'
import type { DropConfirmRequest } from './boardUiStore'
import { placeDroppedElement } from './placement'
import styles from './BoardViewport.module.css'

/** The drop cell on screen (live geometry), else the drop point. */
function dropAnchor(req: DropConfirmRequest): VirtualAnchor {
  return {
    getBoundingClientRect: () => {
      const g = boardUiStore.getState().geometry
      if (!g) return { x: req.clientX, y: req.clientY, width: 0, height: 0 }
      return { x: g.boardClientX + (req.cell.x - 1) * g.cellW, y: g.boardClientY + (req.cell.y - 1) * g.cellH, width: g.cellW, height: g.cellH }
    },
  }
}

/**
 * The confirmation text, the palette's own (§9.1, eng-6): the element's
 * catalog note — what it really does in the playfield (ELEMENTS.PAS: a
 * Message timer away from (0,0) is an inert wall; a Monitor's stat can end
 * the game on keys) — plus "Place anyway?".
 */
export function dropConfirmText(element: number): string {
  return unsafeConfirmText(element)
}

/** Close the confirmation; on `ok`, place the dropped element. */
export function concludeDropConfirm(ok: boolean): void {
  const req = boardUiStore.getState().dropConfirm
  boardUiStore.getState().closeDropConfirm()
  if (ok && req) placeDroppedElement(appStore.getState, req.element, req.cell)
}

export function DropConfirmPopover() {
  const req = useVanillaStore(boardUiStore, (s) => s.dropConfirm)
  const cancelRef = useRef<HTMLButtonElement | null>(null)
  const anchor = useMemo(() => (req ? dropAnchor(req) : null), [req])
  const label = req ? elementLabel(req.element) : ''
  return (
    <Popover open={req !== null} anchor={anchor} onClose={() => concludeDropConfirm(false)} placement="right-start" offset={8} width={280} title={`Use ${label}?`} initialFocus={cancelRef}>
      <p className={styles.dropConfirmText}>{req ? dropConfirmText(req.element) : ''}</p>
      <div className={styles.dropConfirmActions}>
        <Button ref={cancelRef} size="sm" variant="secondary" onClick={() => concludeDropConfirm(false)}>
          Cancel
        </Button>
        <Button size="sm" variant="danger" onClick={() => concludeDropConfirm(true)}>
          Place anyway
        </Button>
      </div>
    </Popover>
  )
}
