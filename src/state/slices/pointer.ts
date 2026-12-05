/**
 * Pointer store (UI-SPEC §24.2): a SEPARATE vanilla Zustand store for the
 * mouse hover cell and input timestamps. It changes on every pointer move, so
 * React components must not subscribe to it with hooks; the overlay canvas
 * and the StatusBar readout subscribe imperatively
 * (`pointerStore.subscribe((s) => s.hover, draw)`).
 */

import { createStore } from 'zustand/vanilla'
import { subscribeWithSelector } from 'zustand/middleware'
import type { CellPos } from '../types'

export interface PointerState {
  /** Hovered board cell (1-based), null when the pointer is off the board. */
  readonly hover: CellPos | null
  /** performance/Date timestamp of the last pointer move over the canvas. */
  readonly lastPointerTs: number
  /** Timestamp of the last cursor keydown (StatusBar shows whichever moved last, §4.2). */
  readonly lastKeyTs: number
  /** A pointer gesture (stroke, drag, pan) is in progress. */
  readonly dragging: boolean
}

export interface PointerActions {
  setHover(cell: CellPos | null): void
  markKey(): void
  setDragging(b: boolean): void
}

export type PointerStoreState = PointerState & PointerActions

export function createPointerStore() {
  return createStore<PointerStoreState>()(
    subscribeWithSelector((set, get) => ({
      hover: null,
      lastPointerTs: 0,
      lastKeyTs: 0,
      dragging: false,

      setHover(cell) {
        const h = get().hover
        const same = h === cell || (h !== null && cell !== null && h.x === cell.x && h.y === cell.y)
        set(same ? { lastPointerTs: Date.now() } : { hover: cell, lastPointerTs: Date.now() })
      },

      markKey() {
        set({ lastKeyTs: Date.now() })
      },

      setDragging(b) {
        if (get().dragging !== b) set({ dragging: b })
      },
    })),
  )
}

export type PointerStore = ReturnType<typeof createPointerStore>

/** The app's pointer store. */
export const pointerStore: PointerStore = createPointerStore()

/** Which input moved most recently (the StatusBar readout follows it, §4.2). */
export function lastMoved(s: PointerState): 'pointer' | 'key' {
  return s.lastPointerTs > s.lastKeyTs ? 'pointer' : 'key'
}
