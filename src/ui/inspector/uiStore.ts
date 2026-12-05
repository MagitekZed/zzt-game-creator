/**
 * Inspector-local UI state (not document state): the remembered open state
 * of the Advanced section (§10.1 "open state remembered") and the stat the
 * Stats tab should highlight after "Select in Stats".
 */

import { createStore } from 'zustand/vanilla'
import { useStore as useZustand } from 'zustand'

const ADVANCED_KEY = 'zgc.inspector.advancedOpen'

function readAdvanced(): boolean | null {
  try {
    const v = globalThis.localStorage?.getItem(ADVANCED_KEY)
    return v === '1' ? true : v === '0' ? false : null
  } catch {
    return null
  }
}

export interface InspectorUiState {
  /** null = default for the experience level (closed in Basic, open in Expert). */
  readonly advancedOpen: boolean | null
  readonly statsHighlight: { readonly boardIndex: number; readonly statIndex: number; readonly nonce: number } | null
  setAdvancedOpen(open: boolean): void
  highlightStat(boardIndex: number, statIndex: number): void
}

let nonce = 0

export const inspectorUi = createStore<InspectorUiState>()((set) => ({
  advancedOpen: readAdvanced(),
  statsHighlight: null,
  setAdvancedOpen(open) {
    try {
      globalThis.localStorage?.setItem(ADVANCED_KEY, open ? '1' : '0')
    } catch {
      /* storage unavailable */
    }
    set({ advancedOpen: open })
  },
  highlightStat(boardIndex, statIndex) {
    nonce++
    set({ statsHighlight: { boardIndex, statIndex, nonce } })
  },
}))

export function useInspectorUi<U>(selector: (s: InspectorUiState) => U): U {
  return useZustand(inspectorUi, selector)
}
