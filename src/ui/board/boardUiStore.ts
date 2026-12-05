/**
 * WP2's own vanilla store for board-canvas UI that commands and other
 * packages may open (F1–F3 element menus, Find on board, the canvas context
 * menu) and for the live viewport geometry (zoom anchoring, popover
 * anchors). There is one BoardViewport, so a module singleton is enough.
 *
 * Other packages: open the F-menus with `openElementMenu(category)` and Find
 * with `openFindOnBoard()` (both exported from src/ui/board).
 */

import { createStore } from 'zustand/vanilla'
import { subscribeWithSelector } from 'zustand/middleware'
import type { CellPos } from '../../state/types'
import type { MenuCategory } from './elementMenu'

/** Live viewport geometry (CSS px; client = viewport coordinates). */
export interface BoardGeometry {
  readonly dpr: number
  /** Integer device scale. */
  readonly step: number
  /** Board top-left in client coordinates. */
  readonly boardClientX: number
  readonly boardClientY: number
  /** CSS size of one cell. */
  readonly cellW: number
  readonly cellH: number
  /** The canvas well in client coordinates. */
  readonly well: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
}

/** A zoom anchor: keep board fraction (u, v) under well point (px, py) after the next zoom change. */
export interface ZoomAnchor {
  readonly u: number
  readonly v: number
  readonly px: number
  readonly py: number
}

export interface ContextMenuRequest {
  readonly clientX: number
  readonly clientY: number
  readonly cell: CellPos
}

/** A palette row dropped on the canvas that needs the Unsafe confirmation first (§9.1). */
export interface DropConfirmRequest {
  readonly element: number
  readonly cell: CellPos
  readonly clientX: number
  readonly clientY: number
}

export interface BoardUiState {
  readonly elementMenu: { readonly category: MenuCategory; readonly seq: number } | null
  readonly findOpen: boolean
  readonly contextMenu: ContextMenuRequest | null
  /** "Place anyway?" popover for an Unsafe element dropped on the canvas. */
  readonly dropConfirm: DropConfirmRequest | null
  readonly geometry: BoardGeometry | null
  readonly zoomAnchor: ZoomAnchor | null
  /** Space is held (mouse modality: Space+drag pans, §4.6). */
  readonly spaceHeld: boolean
  openElementMenu(category: MenuCategory): void
  closeElementMenu(): void
  openFind(): void
  closeFind(): void
  openContextMenu(req: ContextMenuRequest): void
  closeContextMenu(): void
  openDropConfirm(req: DropConfirmRequest): void
  closeDropConfirm(): void
  setGeometry(g: BoardGeometry | null): void
  setZoomAnchor(a: ZoomAnchor | null): void
  setSpaceHeld(b: boolean): void
}

let menuSeq = 0

export function createBoardUiStore() {
  return createStore<BoardUiState>()(
    subscribeWithSelector((set, get) => ({
      elementMenu: null,
      findOpen: false,
      contextMenu: null,
      dropConfirm: null,
      geometry: null,
      zoomAnchor: null,
      spaceHeld: false,
      openElementMenu(category) {
        menuSeq++
        set({ elementMenu: { category, seq: menuSeq }, contextMenu: null })
      },
      closeElementMenu() {
        if (get().elementMenu) set({ elementMenu: null })
      },
      openFind() {
        set({ findOpen: true, elementMenu: null, contextMenu: null })
      },
      closeFind() {
        if (get().findOpen) set({ findOpen: false })
      },
      openContextMenu(req) {
        set({ contextMenu: req, elementMenu: null })
      },
      closeContextMenu() {
        if (get().contextMenu) set({ contextMenu: null })
      },
      openDropConfirm(req) {
        set({ dropConfirm: req, elementMenu: null, contextMenu: null })
      },
      closeDropConfirm() {
        if (get().dropConfirm) set({ dropConfirm: null })
      },
      setGeometry(g) {
        set({ geometry: g })
      },
      setZoomAnchor(a) {
        set({ zoomAnchor: a })
      },
      setSpaceHeld(b) {
        if (get().spaceHeld !== b) set({ spaceHeld: b })
      },
    })),
  )
}

export type BoardUiStore = ReturnType<typeof createBoardUiStore>

export const boardUiStore: BoardUiStore = createBoardUiStore()

/** Open the F1/F2/F3 ElementMenuPopover (UI-SPEC §9.2): 1 = Items, 2 = Creatures, 3 = Terrain. */
export function openElementMenu(category: MenuCategory): void {
  boardUiStore.getState().openElementMenu(category)
}

/** Open the Find-on-board popover (Ctrl+F, UI-SPEC §8.2). */
export function openFindOnBoard(): void {
  boardUiStore.getState().openFind()
}
