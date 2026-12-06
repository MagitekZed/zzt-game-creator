/**
 * Palette-local UI state (session only, not part of the document): the
 * selected category tab, the search text, the colour view, recent colours,
 * and requests from commands to components (focus the search field, open
 * the colour matrix). A vanilla Zustand store so commands can write it
 * without React.
 */

import { createStore } from 'zustand/vanilla'
import { useStore as useZustand } from 'zustand'
import type { PaletteCategory } from './catalog'

/** Recent colours row in the Full view (§6.3): 8 attribute bytes, most recent first. */
export const RECENT_COLOUR_COUNT = 8

export interface MatrixRequest {
  /** Increments per request. */
  readonly id: number
  /** Keyboard requests anchor near the board cursor; mouse requests below the swatch. */
  readonly via: 'keyboard' | 'mouse'
  readonly anchor: HTMLElement | null
}

/** Element palette layout (§9.1): rows, or 36×44 tiles in 6 columns. */
export type PaletteView = 'list' | 'grid'

export interface PaletteUiState {
  readonly category: PaletteCategory
  readonly query: string
  /** Element list layout ("A grid view toggle shows 36×44 tiles, 6 columns"). */
  readonly view: PaletteView
  /** null = the default for the experience level (Basic → simple, Expert → full). */
  readonly colourView: 'simple' | 'full' | null
  readonly recentColours: readonly number[]
  /** Open request for the colour matrix popover (Shift+K). */
  readonly matrix: MatrixRequest | null
  /** Incremented to ask the visible element search field to take focus (`/`). */
  readonly searchFocus: number
  /**
   * The last `searchFocus` request an ElementPalette has answered. A palette
   * that mounts while `searchFocus` is ahead of it takes the request: '/'
   * can bring the palette up in the same tick (left flyout, Focus mode, a
   * collapsed dock, the Boards tab), so mounting must not swallow it (r4-11).
   */
  readonly searchFocusHandled: number
  /** Mounted brush hosts (BrushPanel, MiniToolbelt) that can show the matrix; the last one shows it. */
  readonly matrixHosts: readonly string[]
  /** "Move player" pointer armed from the Player row (§9.1). */
  readonly movePlayerArmed: boolean
  setCategory(c: PaletteCategory): void
  setQuery(q: string): void
  setView(v: PaletteView): void
  setColourView(v: 'simple' | 'full'): void
  pushRecentColour(attr: number): void
  /** Open the colour matrix; `anchor` = the control that asked (mouse), else near the board cursor. */
  requestMatrix(via: 'keyboard' | 'mouse', anchor?: HTMLElement | null): void
  closeMatrix(): void
  requestSearchFocus(): void
  /** Take a pending search-focus request: true (and marks it answered) when there is one. */
  takeSearchFocus(): boolean
  addMatrixHost(id: string): () => void
  setMovePlayerArmed(b: boolean): void
}

export function createPaletteStore() {
  return createStore<PaletteUiState>()((set, get) => ({
    category: 'items',
    query: '',
    view: 'list',
    colourView: null,
    recentColours: [],
    matrix: null,
    searchFocus: 0,
    searchFocusHandled: 0,
    matrixHosts: [],
    movePlayerArmed: false,
    setCategory: (category) => {
      if (get().category !== category) set({ category })
    },
    setQuery: (query) => {
      if (get().query !== query) set({ query })
    },
    setView: (view) => {
      if (get().view !== view) set({ view })
    },
    setColourView: (colourView) => set({ colourView }),
    pushRecentColour: (attr) => {
      const a = attr & 0xff
      set((s) => ({ recentColours: [a, ...s.recentColours.filter((c) => c !== a)].slice(0, RECENT_COLOUR_COUNT) }))
    },
    requestMatrix: (via, anchor = null) => set((s) => ({ matrix: { id: (s.matrix?.id ?? 0) + 1, via, anchor } })),
    closeMatrix: () => {
      if (get().matrix) set({ matrix: null })
    },
    requestSearchFocus: () => set((s) => ({ searchFocus: s.searchFocus + 1 })),
    takeSearchFocus: () => {
      const { searchFocus, searchFocusHandled } = get()
      if (searchFocus === searchFocusHandled) return false
      set({ searchFocusHandled: searchFocus })
      return true
    },
    addMatrixHost: (id) => {
      set((s) => ({ matrixHosts: [...s.matrixHosts.filter((h) => h !== id), id] }))
      return () => set((s) => ({ matrixHosts: s.matrixHosts.filter((h) => h !== id) }))
    },
    setMovePlayerArmed: (movePlayerArmed) => {
      if (get().movePlayerArmed !== movePlayerArmed) set({ movePlayerArmed })
    },
  }))
}

export type PaletteStore = ReturnType<typeof createPaletteStore>

/** The app's palette UI store. */
export const paletteStore: PaletteStore = createPaletteStore()

export function usePaletteStore<U>(selector: (s: PaletteUiState) => U): U {
  return useZustand(paletteStore, selector)
}
