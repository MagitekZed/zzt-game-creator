/**
 * CanvasInputController (UI-SPEC §4.2, §4.6, §25 note 4, §24.3 WP2): the
 * transparent input surface over the canvas well. It turns pointer events
 * into ToolPointerEvents (src/ui/tools/types.ts: 1-based clamped cells,
 * pointer capture, coalesced samples expanded) and calls the active tool
 * module from getToolModule(editor.tool) (WP3; its Stroke joins skipped cells).
 *
 * Also: hover (pointerStore, no React renders), modality (> 4 px pointer
 * travel → mouse), Ctrl+click inspect, Alt+click temporary eyedropper,
 * right button per Settings (context menu / erase / pick), middle-drag,
 * Space+drag and Hand panning, wheel pan / Ctrl+wheel and pinch zoom
 * anchored at the pointer cell, double-click (open code / flood-select /
 * select similar) and dropping palette elements.
 */

import { useEffect, useRef } from 'react'
import type { DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import { appStore } from '../../state/store'
import { pointerStore } from '../../state/slices/pointer'
import type { CellPos, ToolId } from '../../state/types'
import { getToolModule } from '../tools'
import type { ToolContext, ToolModule, ToolPointerEvent } from '../tools/types'
import { toolPreviewStore } from '../tools/types'
import { focusBoard as focusBoardRegion } from '../input'
import { boardUiStore } from './boardUiStore'
import { cellAtPoint } from './geometry'
import { codeStatAt, handleAtPoint, isRectangularSelection } from './overlayModel'
import { dropElementOnCell } from './placement'
import { ELEMENT_DRAG_TYPE, readElementDrag } from '../palette/placement'
import { nextZoomStep } from './geometry'
import styles from './BoardViewport.module.css'

/** MIME type a palette row puts on dataTransfer when dragged (value: the element ID as decimal text): the palette's one constant. */
export const ELEMENT_DRAG_MIME = ELEMENT_DRAG_TYPE

/** Wheel zoom: accumulate |deltaY| ≥ 60 per step, 150 ms cooldown (§4.6). */
export const WHEEL_ZOOM_THRESHOLD = 60
export const WHEEL_ZOOM_COOLDOWN_MS = 150
/** Pointer travel that switches to mouse modality (§4.2). */
export const MODALITY_TRAVEL_PX = 4

export interface InputGeometry {
  readonly boardClientX: number
  readonly boardClientY: number
  readonly cellW: number
  readonly cellH: number
}

export interface CanvasInputControllerProps {
  /** Board position and cell size; default: the live viewport geometry. */
  readonly getGeometry?: () => InputGeometry | null
  /** Pan by CSS px (positive = content moves up/left). */
  readonly panBy?: (dx: number, dy: number) => void
  /** Zoom one step in (1) or out (-1), keeping the board point under (clientX, clientY). */
  readonly zoomAt?: (dir: 1 | -1, clientX: number, clientY: number) => void
  /** Give the board keyboard focus. */
  readonly focusBoard?: () => void
  readonly className?: string
}

/** Last pointer position in client coordinates (HoverCard placement). */
export const pointerClient = { x: 0, y: 0 }

const ctx: ToolContext = { getState: appStore.getState }

function primaryButton(buttons: number): number {
  if (buttons & 1) return 0
  if (buttons & 4) return 1
  if (buttons & 2) return 2
  return -1
}

function pointerType(t: string): ToolPointerEvent['pointerType'] {
  return t === 'pen' || t === 'touch' ? t : 'mouse'
}

export function makeToolEvent(
  e: Pick<PointerEvent, 'buttons' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey' | 'pointerType' | 'timeStamp' | 'clientX' | 'clientY'>,
  hit: { cell: CellPos; inside: boolean },
  button: number,
  extra: { readonly clickCount?: number; readonly handle?: ToolPointerEvent['handle'] } = {},
): ToolPointerEvent {
  return {
    cell: hit.cell,
    inside: hit.inside,
    button,
    buttons: e.buttons,
    shift: e.shiftKey,
    ctrl: e.ctrlKey,
    alt: e.altKey,
    meta: e.metaKey,
    pointerType: pointerType(e.pointerType),
    timeStamp: e.timeStamp,
    clientX: e.clientX,
    clientY: e.clientY,
    ...(extra.clickCount !== undefined ? { clickCount: extra.clickCount } : {}),
    ...(extra.handle !== undefined ? { handle: extra.handle } : {}),
  }
}

function defaultGeometry(): InputGeometry | null {
  return boardUiStore.getState().geometry
}

function defaultPanBy(dx: number, dy: number): void {
  const v = appStore.getState().view
  v.setScroll(v.scroll.x + dx, v.scroll.y + dy)
}

function defaultZoomAt(dir: 1 | -1, clientX: number, clientY: number): void {
  const g = boardUiStore.getState().geometry
  const v = appStore.getState().view
  const dpr = g?.dpr ?? (window.devicePixelRatio || 1)
  const next = nextZoomStep(v.zoomStep, dir, dpr)
  if (next === v.zoomStep) return
  if (g) {
    const u = (clientX - g.boardClientX) / (g.cellW * BOARD_WIDTH)
    const w = (clientY - g.boardClientY) / (g.cellH * BOARD_HEIGHT)
    boardUiStore.getState().setZoomAnchor({ u: Math.max(0, Math.min(1, u)), v: Math.max(0, Math.min(1, w)), px: clientX - g.well.x, py: clientY - g.well.y })
  }
  v.setZoom(next)
}

type Gesture =
  | {
      readonly kind: 'tool'
      readonly mod: ToolModule
      readonly pointerId: number
      readonly button: number
      last: CellPos
      lastInside: boolean
    }
  | { readonly kind: 'pan'; readonly pointerId: number; lastX: number; lastY: number }

/** The module for a tool (WP3's tool registry). */
export function activeToolModule(tool: ToolId): ToolModule | undefined {
  return getToolModule(tool)
}

export function CanvasInputController({
  getGeometry = defaultGeometry,
  panBy = defaultPanBy,
  zoomAt = defaultZoomAt,
  focusBoard = focusBoardRegion,
  className,
}: CanvasInputControllerProps) {
  const ref = useRef<HTMLDivElement | null>(null)
  const gesture = useRef<Gesture | null>(null)
  const travel = useRef<{ x: number; y: number } | null>(null)
  const lastHoverCell = useRef<CellPos | null>(null)
  /** The last hover event delivered to the tool (inside the board, no gesture, mouse modality), replayed by `replayHover`. */
  const lastHover = useRef<ToolPointerEvent | null>(null)
  /** True while a replayed hover is being delivered (a tool's hover handler must not re-trigger the replay). */
  const replaying = useRef(false)
  const wheel = useRef({ acc: 0, last: 0 })
  const cbs = useRef({ getGeometry, panBy, zoomAt, focusBoard })
  cbs.current = { getGeometry, panBy, zoomAt, focusBoard }

  const hitAt = (clientX: number, clientY: number): { cell: CellPos; inside: boolean } | null => {
    const g = cbs.current.getGeometry()
    if (!g) return null
    return cellAtPoint(clientX - g.boardClientX, clientY - g.boardClientY, g.cellW, g.cellH)
  }

  /** The selection resize handle under a client point (Select tool, rectangular selection, §7.6). */
  const handleAt = (clientX: number, clientY: number): ToolPointerEvent['handle'] => {
    const s = appStore.getState()
    const sel = s.editor.selection
    if (s.editor.tool !== 'select' || s.editor.float || !isRectangularSelection(sel)) return undefined
    const g = cbs.current.getGeometry()
    if (!g) return undefined
    return handleAtPoint(sel.bounds, clientX - g.boardClientX, clientY - g.boardClientY, g.cellW, g.cellH)
  }

  const setCursorStyle = (): void => {
    const el = ref.current
    if (!el) return
    const s = appStore.getState()
    const g = gesture.current
    let cursor: string
    if (g?.kind === 'pan') cursor = 'grabbing'
    else if (s.editor.tool === 'hand' || boardUiStore.getState().spaceHeld) cursor = 'grab'
    else if (s.doc.world.boards[s.editor.boardIndex]?.parseError !== undefined) cursor = 'not-allowed'
    else cursor = toolPreviewStore.getState().cursor !== 'default' ? toolPreviewStore.getState().cursor : (activeToolModule(s.editor.tool)?.cursor(ctx) ?? 'default')
    if (el.style.cursor !== cursor) el.style.cursor = cursor
  }

  const updateHover = (hit: { cell: CellPos; inside: boolean } | null): void => {
    pointerStore.getState().setHover(hit && hit.inside ? hit.cell : null)
  }

  /**
   * Hover previews describe the board shown and the cell under the pointer (§7.0.6, rg-8): re-deliver a
   * resting pointer's hover to the active tool so it recomputes its preview (Fill's region and count).
   * The pointer is hit-tested again with the current geometry, so after a wheel pan, a zoom or a pan
   * gesture the tool gets the cell under the pointer now, not the one recorded before (r5-1).
   * `force` re-delivers an unchanged cell too: the board under it, the brush or a tool option (Fill's
   * match mode, r5-2) changed. Mouse modality only (§4.2: keyboard modality hides the hover), never
   * during a gesture, and not in Text mode: every typed character changes the board, and a replay would
   * cut the caret's 200 ms player-skip flash short (§7.8, r5-3).
   */
  const replayHover = (force: boolean): void => {
    const ev = lastHover.current
    if (!ev || gesture.current || replaying.current) return
    const s = appStore.getState()
    if (s.editor.modality !== 'mouse' || s.editor.mode === 'text') return
    const { x, y } = pointerClient
    const hit = hitAt(x, y)
    if (!hit) return
    const moved = hit.inside !== ev.inside || hit.cell.x !== ev.cell.x || hit.cell.y !== ev.cell.y
    if (!moved && !force) return
    const next: ToolPointerEvent = { ...ev, cell: hit.cell, inside: hit.inside, button: -1, buttons: 0, clientX: x, clientY: y, handle: handleAt(x, y) }
    // The hover cell (HoverCard, status readout) changes only when another cell is under the pointer.
    if (moved) updateHover(hit)
    lastHoverCell.current = hit.inside ? hit.cell : null
    lastHover.current = hit.inside ? next : null
    const mod = activeToolModule(s.editor.tool)
    if (!mod) return
    replaying.current = true
    try {
      mod.onPointerMove(next, ctx)
    } finally {
      replaying.current = false
    }
  }

  /**
   * Keyboard modality hides the hover (§4.2, ba-3): when an arrow, Tab, Enter or F-key takes over, the
   * tool's hover ghost and label (Fill's region and count) go, instead of staying painted and going stale
   * on the next board switch, undo or brush change. Keyboard shape previews are drawn after this (the
   * dispatcher sets the modality before it runs the key's command). Text mode keeps no hover preview.
   */
  const hideHover = (): void => {
    if (gesture.current) return
    const had = lastHover.current !== null
    lastHover.current = null
    lastHoverCell.current = null
    const s = appStore.getState()
    if (!had || s.editor.mode === 'text') return
    activeToolModule(s.editor.tool)?.onCancel(ctx)
  }

  const hoverFns = useRef({ replayHover, hideHover })
  hoverFns.current = { replayHover, hideHover }

  // Wheel (non-passive so Ctrl+wheel / pinch never zooms the page), cursor style and Space tracking.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1
      if (e.ctrlKey || e.metaKey) {
        const now = performance.now()
        const w = wheel.current
        if (now - w.last < WHEEL_ZOOM_COOLDOWN_MS) return
        w.acc += e.deltaY * unit
        if (Math.abs(w.acc) >= WHEEL_ZOOM_THRESHOLD) {
          const dir: 1 | -1 = w.acc < 0 ? 1 : -1
          w.acc = 0
          w.last = now
          cbs.current.zoomAt(dir, e.clientX, e.clientY)
        }
        return
      }
      if (e.shiftKey) cbs.current.panBy((e.deltaY || e.deltaX) * unit, 0)
      else cbs.current.panBy(e.deltaX * unit, e.deltaY * unit)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    const unsubPreview = toolPreviewStore.subscribe((s, p) => {
      if (s.cursor !== p.cursor) setCursorStyle()
    })
    const unsubApp = appStore.subscribe(
      (s) => s.editor.tool,
      () => {
        setCursorStyle()
      },
    )
    const unsubUi = boardUiStore.subscribe(
      (s) => s.spaceHeld,
      () => setCursorStyle(),
    )
    // Hover previews describe the board shown (§7.0.6, rg-8): when the board under a resting pointer changes
    // (board switch, undo, a keyboard edit), the brush does or a tool option does (G toggling Fill's match
    // mode, the options bar), the tool gets the hover again and recomputes its preview (Fill's region and
    // count) instead of keeping the old one. A pan or zoom moves the board under the pointer: the hover
    // follows the cell under it now. Keyboard modality hides the hover.
    const rehover = (): void => hoverFns.current.replayHover(true)
    const unsubBoard = appStore.subscribe((s) => s.doc.world.boards[s.editor.boardIndex], rehover)
    const unsubBrush = appStore.subscribe((s) => s.editor.brush, rehover)
    const unsubOptions = appStore.subscribe((s) => s.editor.toolOptions, rehover)
    const unsubGeometry = boardUiStore.subscribe(
      (s) => s.geometry,
      () => hoverFns.current.replayHover(false),
    )
    const unsubModality = appStore.subscribe(
      (s) => s.editor.modality,
      (m) => {
        if (m !== 'mouse') hoverFns.current.hideHover()
      },
    )
    // Space+drag pans in mouse modality (§4.6). Tracking only: never consumes the key.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== ' ' && e.code !== 'Space') return
      const down = e.type === 'keydown'
      if (down && appStore.getState().editor.modality !== 'mouse') return
      boardUiStore.getState().setSpaceHeld(down)
    }
    const onBlur = (): void => {
      boardUiStore.getState().setSpaceHeld(false)
      const g = gesture.current
      if (g?.kind === 'tool') g.mod.onCancel(ctx)
      gesture.current = null
      pointerStore.getState().setDragging(false)
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKey, true)
    window.addEventListener('blur', onBlur)
    setCursorStyle()
    return () => {
      el.removeEventListener('wheel', onWheel)
      unsubPreview()
      unsubApp()
      unsubUi()
      unsubBoard()
      unsubBrush()
      unsubOptions()
      unsubGeometry()
      unsubModality()
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKey, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  const noteTravel = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const s = appStore.getState()
    if (s.editor.modality === 'mouse') {
      travel.current = null
      return
    }
    const t = travel.current
    if (!t) {
      travel.current = { x: e.clientX, y: e.clientY }
      return
    }
    if (Math.hypot(e.clientX - t.x, e.clientY - t.y) > MODALITY_TRAVEL_PX) {
      s.editor.setModality('mouse')
      travel.current = null
    }
  }

  const deliverMoves = (g: Extract<Gesture, { kind: 'tool' }>, e: ReactPointerEvent<HTMLDivElement>): CellPos | null => {
    const native = e.nativeEvent
    const samples: PointerEvent[] = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : []
    const list = samples.length ? samples : [native]
    let last: CellPos | null = null
    for (const sample of list) {
      const hit = hitAt(sample.clientX, sample.clientY)
      if (!hit) continue
      if (hit.cell.x === g.last.x && hit.cell.y === g.last.y && hit.inside === g.lastInside) continue
      // WP3's Stroke joins skipped cells itself (Bresenham), so every sample goes through as is.
      g.mod.onPointerMove(makeToolEvent(sample, hit, primaryButton(sample.buttons)), ctx)
      g.last = hit.cell
      g.lastInside = hit.inside
      last = hit.cell
    }
    return last
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    pointerClient.x = e.clientX
    pointerClient.y = e.clientY
    if (gesture.current) return
    const s = appStore.getState()
    const hit = hitAt(e.clientX, e.clientY)
    if (!hit) return
    if (e.button !== 2) cbs.current.focusBoard()
    if (e.pointerType === 'mouse' && s.editor.modality !== 'mouse') s.editor.setModality('mouse')
    const el = ref.current
    const capture = (): void => {
      try {
        el?.setPointerCapture(e.pointerId)
      } catch {
        // Synthetic events (tests) have no active pointer.
      }
    }
    // Pan: middle button, Hand tool, Space held (mouse modality).
    if (e.button === 1 || (e.button === 0 && (s.editor.tool === 'hand' || boardUiStore.getState().spaceHeld))) {
      e.preventDefault()
      gesture.current = { kind: 'pan', pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY }
      capture()
      pointerStore.getState().setDragging(true)
      setCursorStyle()
      return
    }
    // WP3's tool modules handle Ctrl+click, Alt+click, the right button per Settings, floats,
    // double-clicks (clickCount) and read-only boards themselves (tools/common.ts).
    const mod = getToolModule(s.editor.tool)
    if (!mod) return
    if (e.button === 2 && (s.prefs.rightButton === 'menu' || e.shiftKey)) return
    if (e.button !== 0 && e.button !== 2) return
    if (!hit.inside && !s.editor.float) return
    gesture.current = { kind: 'tool', mod, pointerId: e.pointerId, button: e.button, last: hit.cell, lastInside: hit.inside }
    // The hover before the gesture is stale once it ends (the next pointer move sets it again).
    lastHover.current = null
    capture()
    pointerStore.getState().setDragging(true)
    mod.onPointerDown(makeToolEvent(e, hit, e.button, { clickCount: e.detail, handle: handleAt(e.clientX, e.clientY) }), ctx)
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    pointerClient.x = e.clientX
    pointerClient.y = e.clientY
    noteTravel(e)
    const g = gesture.current
    if (g?.kind === 'pan') {
      cbs.current.panBy(g.lastX - e.clientX, g.lastY - e.clientY)
      g.lastX = e.clientX
      g.lastY = e.clientY
      return
    }
    const hit = hitAt(e.clientX, e.clientY)
    updateHover(hit)
    if (!hit) return
    if (g?.kind === 'tool') {
      deliverMoves(g, e)
      return
    }
    // Hover: tools draw their ghost previews, in mouse modality only (§4.2: keyboard modality hides the
    // hover; a nudge under 4 px must not paint a preview that nothing refreshes or clears, ba-3).
    if (appStore.getState().editor.modality !== 'mouse') {
      lastHoverCell.current = null
      lastHover.current = null
      return
    }
    const prev = lastHoverCell.current
    const tool = appStore.getState().editor.tool
    if (prev && prev.x === hit.cell.x && prev.y === hit.cell.y && hit.inside && tool !== 'select' && tool !== 'hand') return
    lastHoverCell.current = hit.inside ? hit.cell : null
    const mod = activeToolModule(appStore.getState().editor.tool)
    const ev = makeToolEvent(e.nativeEvent, hit, -1, { handle: handleAt(e.clientX, e.clientY) })
    lastHover.current = hit.inside ? ev : null
    mod?.onPointerMove(ev, ctx)
  }

  const finish = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean): void => {
    const g = gesture.current
    if (!g || g.pointerId !== e.pointerId) return
    gesture.current = null
    pointerStore.getState().setDragging(false)
    try {
      ref.current?.releasePointerCapture(e.pointerId)
    } catch {
      // not captured
    }
    if (g.kind === 'tool') {
      if (cancelled) {
        g.mod.onCancel(ctx)
      } else {
        deliverMoves(g, e)
        const hit = hitAt(e.clientX, e.clientY) ?? { cell: g.last, inside: g.lastInside }
        // Cursor follows clicks (§4.2) is done by WP3's tool modules themselves.
        g.mod.onPointerUp(makeToolEvent(e.nativeEvent, hit, g.button), ctx)
      }
    } else {
      // A pan clamped at the scroll limits leaves another cell under the pointer (r5-1).
      replayHover(false)
    }
    setCursorStyle()
  }

  const onPointerLeave = (): void => {
    if (gesture.current) return
    pointerStore.getState().setHover(null)
    lastHoverCell.current = null
    lastHover.current = null
    travel.current = null
    // Clear the tool's hover ghost (only hover previews exist in mouse modality; keyboard shape previews stay).
    if (appStore.getState().editor.modality === 'mouse') activeToolModule(appStore.getState().editor.tool)?.onCancel(ctx)
  }

  const onDoubleClick = (e: ReactMouseEvent<HTMLDivElement>): void => {
    // WP3's modules see clickCount on pointerdown and handle double-clicks themselves.
    if (getToolModule(appStore.getState().editor.tool)) return
    const hit = hitAt(e.clientX, e.clientY)
    if (!hit || !hit.inside || e.button !== 0) return
    const s = appStore.getState()
    const board = s.doc.world.boards[s.editor.boardIndex]
    if (!board) return
    const tool = s.editor.tool
    const statIndex = codeStatAt(board, hit.cell.x, hit.cell.y)
    // Ctrl+double-click (any tool), or double-click with Select/Eyedropper, on an Object/Scroll opens its code (§4.6).
    if (statIndex > 0 && (e.ctrlKey || e.metaKey || tool === 'select' || tool === 'eyedropper')) {
      s.editor.inspect({ boardIndex: s.editor.boardIndex, x: hit.cell.x, y: hit.cell.y, statIndex })
      s.code.openCode({ boardIndex: s.editor.boardIndex, statIndex })
      return
    }
    // Select: double-click = flood-select (ZZT match); Shift+double-click = select similar (§7.6).
    if (tool === 'select') {
      if (e.shiftKey) s.editor.selectSimilar(hit.cell.x, hit.cell.y)
      else s.editor.selectFlood(hit.cell.x, hit.cell.y, 'zzt')
    }
  }

  const onContextMenu = (e: ReactMouseEvent<HTMLDivElement>): void => {
    e.preventDefault()
    const s = appStore.getState()
    if (s.prefs.rightButton !== 'menu' && !e.shiftKey) return
    const hit = hitAt(e.clientX, e.clientY)
    if (!hit || !hit.inside) return
    boardUiStore.getState().openContextMenu({ clientX: e.clientX, clientY: e.clientY, cell: hit.cell })
  }

  const isElementDrag = (e: ReactDragEvent<HTMLDivElement>): boolean => {
    const types = e.dataTransfer?.types
    return types !== undefined && Array.from(types).includes(ELEMENT_DRAG_MIME)
  }

  const onDragOver = (e: ReactDragEvent<HTMLDivElement>): void => {
    if (!isElementDrag(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    updateHover(hitAt(e.clientX, e.clientY))
  }

  const onDrop = (e: ReactDragEvent<HTMLDivElement>): void => {
    if (!isElementDrag(e)) return
    e.preventDefault()
    const id = readElementDrag(e.dataTransfer)
    const hit = hitAt(e.clientX, e.clientY)
    if (id === null || !hit || !hit.inside) return
    cbs.current.focusBoard()
    // Drop places the element at the drop cell and sets the brush (§4.6), with the palette's rules (§9.1):
    // an Unsafe element is refused outside Expert and needs the "Place anyway?" popover in Expert.
    if (dropElementOnCell(appStore.getState, id, hit.cell) === 'confirm') {
      boardUiStore.getState().openDropConfirm({ element: id, cell: hit.cell, clientX: e.clientX, clientY: e.clientY })
    }
  }

  return (
    <div
      ref={ref}
      className={className ?? styles.inputSurface}
      data-testid="CanvasInputController"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finish(e, false)}
      onPointerCancel={(e) => finish(e, true)}
      onLostPointerCapture={(e) => finish(e, true)}
      onPointerLeave={onPointerLeave}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      onDragOver={onDragOver}
      onDrop={onDrop}
    />
  )
}
