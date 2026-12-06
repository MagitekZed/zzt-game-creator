/**
 * View slice (UI-SPEC §24.2): zoom/fit/scroll, overlays (§5.3), centre mode,
 * layout (§2.1), dialogs, toasts, HUD, command palette, flash requests and
 * `locate` (switch board, move cursor, inspect, flash).
 */

import type { SliceCreator } from '../store'
import type {
  CenterMode,
  DialogInput,
  DialogState,
  DrawerTab,
  FlashRequest,
  HudInput,
  HudMessage,
  LayoutPatch,
  LayoutState,
  LocateTarget,
  OverlayFlags,
  OverlayKey,
  Rect,
  Screen,
  Toast,
  ToastInput,
} from '../types'
import { HIDDEN_THINGS_OVERLAYS } from '../types'

export interface ViewState {
  /** Integer device scale s (UI-SPEC §2.3). BoardViewport computes it while `fit` is on. */
  readonly zoomStep: number
  readonly fit: boolean
  /** Canvas-well scroll in CSS px (owned by BoardViewport). */
  readonly scroll: { readonly x: number; readonly y: number }
  readonly overlays: OverlayFlags
  readonly centerMode: CenterMode
  readonly screen: Screen
  readonly layout: LayoutState
  /** Open dialogs, topmost last. */
  readonly dialogs: readonly DialogState[]
  readonly toasts: readonly Toast[]
  readonly hud: HudMessage | null
  readonly paletteOpen: boolean
  /** Initial palette query: '' commands, '#' boards, '@' objects, ':' labels, '=' go to cell, '/' elements… (§16.2). */
  readonly paletteQuery: string
  readonly flash: FlashRequest | null
}

export interface ViewActions {
  /** Manual zoom (turns Fit off unless keepFit, which BoardViewport uses while fitting). */
  setZoom(step: number, opts?: { keepFit?: boolean }): void
  fitZoom(): void
  setScroll(x: number, y: number): void
  /** Toggle an overlay; 'blink' cycles Animate → Still → Bright; 'hidden' toggles U/E/N/P/S together. */
  toggleOverlay(k: OverlayKey): void
  setOverlays(patch: Partial<OverlayFlags>): void
  setCenterMode(m: CenterMode): void
  /**
   * Switches between Home and the editor. Leaving the editor dismisses the
   * toasts whose actions run a callback: they act on the world that is now
   * closed ("Keep them", "Go there", …; r1-9). Command actions stay (the
   * command registry disables editor commands on Home).
   */
  setScreen(s: Screen): void
  setLayout(patch: LayoutPatch): void
  openDrawer(tab: DrawerTab): void
  closeDrawer(): void
  openHelp(topic?: string | null): void
  closeHelp(): void
  /** Opens a dialog (modal by default); returns its id. */
  openDialog(d: DialogInput): string
  closeDialog(id: string): void
  /** Shows a toast (default: info, 4000 ms); returns its id. */
  toast(t: ToastInput): string
  dismissToast(id: string): void
  showHud(msg: HudInput): void
  clearHud(): void
  openPalette(query?: string): void
  closePalette(): void
  flashRect(boardIndex: number, rect: Rect, kind: FlashRequest['kind']): void
  /** Go to a board/cell/stat: switch board, move the cursor, inspect, flash; optionally open code at a line. */
  locate(target: LocateTarget): void
}

export type ViewSlice = ViewState & ViewActions

export const DEFAULT_OVERLAYS: OverlayFlags = Object.freeze({
  invisibleAsBlock: true,
  statMarkers: true,
  statsUnder: false,
  colouredEmpties: false,
  objectNames: true,
  passageDestinations: true,
  problemMarkers: true,
  darkPreview: false,
  torchLit: false,
  blink: 'animate',
  animateTicks: false,
  grid: false,
  rulers: true,
  blockedEdges: true,
  crosshair: false,
  playerStart: true,
})

export const DEFAULT_LAYOUT: LayoutState = Object.freeze({
  leftWidth: 264,
  leftTab: 'elements',
  leftCollapsed: false,
  brushCollapsed: false,
  rightWidth: 340,
  rightTab: 'tile',
  rightCollapsed: false,
  codeWidth: 560,
  drawer: Object.freeze({ open: false, tab: 'problems', height: 240 }),
  focusMode: false,
  helpOpen: false,
  helpTopic: null,
})

export const DEFAULT_TOAST_MS = 4000
/** Toasts with an action stay longer so there is time to use it (UI-SPEC §3.7). */
export const ACTION_TOAST_MS = 6000

/** Default lifetime per UI-SPEC §3.7: errors are sticky, toasts with actions last 6 s, others 4 s. */
export function defaultToastDuration(kind: Toast['kind'], hasActions: boolean): number | null {
  if (kind === 'error') return null
  return hasActions ? ACTION_TOAST_MS : DEFAULT_TOAST_MS
}
export const DEFAULT_HUD_MS = 2000

const BLINK_CYCLE: Record<OverlayFlags['blink'], OverlayFlags['blink']> = { animate: 'still', still: 'bright', bright: 'animate' }

let idCounter = 0
function nextId(prefix: string): string {
  idCounter++
  return `${prefix}-${idCounter}`
}

let flashCounter = 0

export const createViewSlice: SliceCreator<ViewSlice> = (set, get) => {
  const setView = (p: Partial<ViewState> | ((v: ViewState) => Partial<ViewState>)): void =>
    set((s) => ({ view: { ...s.view, ...(typeof p === 'function' ? p(s.view) : p) } }))

  return {
    zoomStep: 1,
    fit: true,
    scroll: { x: 0, y: 0 },
    overlays: DEFAULT_OVERLAYS,
    centerMode: 'board',
    screen: 'editor',
    layout: DEFAULT_LAYOUT,
    dialogs: [],
    toasts: [],
    hud: null,
    paletteOpen: false,
    paletteQuery: '',
    flash: null,

    setZoom(step, opts = {}) {
      const s = Math.max(1, Math.trunc(step))
      setView((v) => {
        const fit = opts.keepFit === true ? v.fit : false
        return v.zoomStep === s && v.fit === fit ? {} : { zoomStep: s, fit }
      })
    },

    fitZoom() {
      setView({ fit: true })
    },

    setScroll(x, y) {
      setView((v) => (v.scroll.x === x && v.scroll.y === y ? {} : { scroll: { x, y } }))
    },

    toggleOverlay(k) {
      setView((v) => {
        const o = v.overlays
        if (k === 'blink') return { overlays: { ...o, blink: BLINK_CYCLE[o.blink] } }
        if (k === 'hidden') {
          const allOn = HIDDEN_THINGS_OVERLAYS.every((key) => o[key])
          const patch: Partial<Record<(typeof HIDDEN_THINGS_OVERLAYS)[number], boolean>> = {}
          for (const key of HIDDEN_THINGS_OVERLAYS) patch[key] = !allOn
          return { overlays: { ...o, ...patch } }
        }
        return { overlays: { ...o, [k]: !o[k] } }
      })
    },

    setOverlays(patch) {
      setView((v) => ({ overlays: { ...v.overlays, ...patch } }))
    },

    setCenterMode(m) {
      setView({ centerMode: m })
    },

    setScreen(screen) {
      setView((v) => {
        if (v.screen !== 'editor' || screen === 'editor') return { screen }
        const toasts = v.toasts.filter((t) => !t.actions?.some((a) => a.run !== undefined))
        return toasts.length === v.toasts.length ? { screen } : { screen, toasts }
      })
    },

    setLayout(patch) {
      setView((v) => {
        const { drawer, ...rest } = patch
        return { layout: { ...v.layout, ...rest, drawer: drawer ? { ...v.layout.drawer, ...drawer } : v.layout.drawer } }
      })
    },

    openDrawer(tab) {
      setView((v) => ({ layout: { ...v.layout, drawer: { ...v.layout.drawer, open: true, tab } } }))
    },

    closeDrawer() {
      setView((v) => (v.layout.drawer.open ? { layout: { ...v.layout, drawer: { ...v.layout.drawer, open: false } } } : {}))
    },

    openHelp(topic = null) {
      setView((v) => ({ layout: { ...v.layout, helpOpen: true, helpTopic: topic ?? v.layout.helpTopic } }))
    },

    closeHelp() {
      setView((v) => (v.layout.helpOpen ? { layout: { ...v.layout, helpOpen: false } } : {}))
    },

    openDialog(d) {
      const id = d.id ?? nextId('dialog')
      const dialog: DialogState = { id, kind: d.kind, modal: d.modal ?? true, ...(d.props ? { props: d.props } : {}) }
      setView((v) => ({ dialogs: [...v.dialogs.filter((x) => x.id !== id), dialog] }))
      return id
    },

    closeDialog(id) {
      setView((v) => ({ dialogs: v.dialogs.filter((x) => x.id !== id) }))
    },

    toast(t) {
      const id = t.id ?? nextId('toast')
      const toast: Toast = {
        id,
        kind: t.kind ?? 'info',
        message: t.message,
        ...(t.actions ? { actions: t.actions } : {}),
        durationMs:
          t.durationMs === undefined
            ? defaultToastDuration(t.kind ?? 'info', (t.actions?.length ?? 0) > 0)
            : t.durationMs,
        ts: Date.now(),
      }
      setView((v) => ({ toasts: [...v.toasts.filter((x) => x.id !== id), toast] }))
      return id
    },

    dismissToast(id) {
      setView((v) => ({ toasts: v.toasts.filter((x) => x.id !== id) }))
    },

    showHud(msg) {
      setView({ hud: { ...msg, kind: msg.kind ?? 'info', ts: Date.now() } })
    },

    clearHud() {
      if (get().view.hud) setView({ hud: null })
    },

    openPalette(query = '') {
      setView({ paletteOpen: true, paletteQuery: query })
    },

    closePalette() {
      if (get().view.paletteOpen) setView({ paletteOpen: false })
    },

    flashRect(boardIndex, rect, kind) {
      flashCounter++
      setView({ flash: { id: flashCounter, boardIndex, rect, kind } })
    },

    locate(target) {
      const s = get()
      if (target.boardIndex < 0 || target.boardIndex >= s.doc.world.boards.length) return
      if (s.view.centerMode !== 'board') setView({ centerMode: 'board' })
      if (s.view.screen !== 'editor') setView({ screen: 'editor' })
      if (target.boardIndex !== s.editor.boardIndex) s.editor.switchBoard(target.boardIndex, { via: 'locate' })
      const ed = get().editor
      if (target.x !== undefined && target.y !== undefined) {
        ed.setCursor(target.x, target.y)
        if (target.inspect !== false) {
          get().editor.inspect({
            boardIndex: target.boardIndex,
            x: target.x,
            y: target.y,
            ...(target.statIndex !== undefined ? { statIndex: target.statIndex } : {}),
          })
        }
      }
      const rect = target.rect ?? (target.x !== undefined && target.y !== undefined ? { x: target.x, y: target.y, w: 1, h: 1 } : null)
      if (rect) get().view.flashRect(target.boardIndex, rect, 'locate')
      if (target.code) {
        const at = target.code.col !== undefined ? { line: target.code.line, col: target.code.col } : { line: target.code.line }
        get().code.openCode({ boardIndex: target.boardIndex, statIndex: target.code.statIndex }, at)
      }
    },
  }
}
