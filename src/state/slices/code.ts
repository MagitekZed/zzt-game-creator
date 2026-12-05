/**
 * Code panel slice (UI-SPEC §11.1, §24.2).
 *
 * INITIAL STUB by WP0a — owned and completed by WP6. The buffer bookkeeping
 * below already works (open/close/switch, max 8 buffers with LRU close).
 */

import type { SliceCreator } from '../store'

/** A program buffer: the object or scroll at stats[statIndex] of boards[boardIndex]. */
export interface CodeBufferRef {
  readonly boardIndex: number
  readonly statIndex: number
}

/** Where to put the caret when a buffer opens (problem/reference Locate). */
export interface CodeReveal {
  readonly line: number
  readonly col?: number
}

export type CodeToggle = 'maximized' | 'outlineOpen' | 'previewOpen' | 'followSelection'

export interface CodeState {
  readonly buffers: readonly CodeBufferRef[]
  /** Index into buffers, -1 when none. */
  readonly active: number
  /** The Code panel replaces the RightDock while open (§11.1). */
  readonly panelOpen: boolean
  readonly maximized: boolean
  readonly outlineOpen: boolean
  readonly previewOpen: boolean
  readonly followSelection: boolean
  /** Pending caret placement for the active buffer; the editor clears it after applying. */
  readonly reveal: CodeReveal | null
}

export interface CodeActions {
  openCode(ref: CodeBufferRef, at?: CodeReveal): void
  closeBuffer(i: number): void
  closePanel(): void
  setActive(i: number): void
  toggle(k: CodeToggle): void
  clearReveal(): void
}

export type CodeSlice = CodeState & CodeActions

/** Max open buffer chips (§11.1). */
export const MAX_CODE_BUFFERS = 8

export const createCodeSlice: SliceCreator<CodeSlice> = (set) => {
  const setCode = (fn: (c: CodeState) => Partial<CodeState>): void => set((s) => ({ code: { ...s.code, ...fn(s.code) } }))

  return {
    buffers: [],
    active: -1,
    panelOpen: false,
    maximized: false,
    outlineOpen: false,
    previewOpen: false,
    followSelection: false,
    reveal: null,

    openCode(ref, at) {
      setCode((c) => {
        const existing = c.buffers.findIndex((b) => b.boardIndex === ref.boardIndex && b.statIndex === ref.statIndex)
        let buffers = c.buffers
        let active = existing
        if (existing < 0) {
          buffers = [...c.buffers, ref]
          // LRU: drop the oldest non-active buffer beyond the limit.
          if (buffers.length > MAX_CODE_BUFFERS) buffers = buffers.slice(buffers.length - MAX_CODE_BUFFERS)
          active = buffers.length - 1
        }
        return { buffers, active, panelOpen: true, reveal: at ?? null }
      })
    },

    closeBuffer(i) {
      setCode((c) => {
        if (i < 0 || i >= c.buffers.length) return {}
        const buffers = c.buffers.filter((_, k) => k !== i)
        const active = buffers.length === 0 ? -1 : Math.min(c.active > i ? c.active - 1 : c.active, buffers.length - 1)
        return { buffers, active, panelOpen: buffers.length > 0 && c.panelOpen }
      })
    },

    closePanel() {
      setCode(() => ({ panelOpen: false, maximized: false }))
    },

    setActive(i) {
      setCode((c) => (i >= 0 && i < c.buffers.length ? { active: i, panelOpen: true } : {}))
    },

    toggle(k) {
      setCode((c) => ({ [k]: !c[k] }))
    },

    clearReveal() {
      setCode((c) => (c.reveal ? { reveal: null } : {}))
    },
  }
}
