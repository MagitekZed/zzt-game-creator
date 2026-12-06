/**
 * WorldMap (UI-SPEC §13.4): every board as a node (180×75 thumbnail + label,
 * badges), exits as lines (two-way / one-way / dangling / bent non-grid),
 * passages as dashed curves in the passage's colour, the "Not linked by
 * exits" shelf, pan / zoom (25–200%) / fit, dragging nodes to arrange them
 * (doc.meta.atlasPositions via doc.setMeta), EdgeHandles to create exits,
 * and the keyboard model of §20.4 (arrows, Enter, E + arrow, Del, + − F, Esc).
 *
 * Focus scope 'atlas' (data-scope). Pan/drag gestures update local state;
 * nothing here listens to the board cursor or hover.
 */

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import { MAX_BOARDS } from '../../../core/model'
import type { World } from '../../../core/model'
import { PALETTE_RGB } from '../../../core/elements'
import { oppositeExit } from '../../../core/ops'
import { selectIsEditLocked } from '../../../state/selectors'
import { getState, useStore } from '../../../state/store'
import { focusRegion } from '../../input/focus'
import { Badge, Button, ConfirmDialog, ContextMenu, IconButton, Tooltip, cx } from '../../primitives'
import type { MenuEntry, Point } from '../../primitives'
import { DarkIcon, FitIcon, LEVEL_ICONS, MapIcon, MinusIcon, PlusIcon, RestartIcon } from '../../icons'
import { BoardThumbnail } from '../BoardThumbnail'
import { BoardLinksDialog, TitleScreenDialog, addBoardAndRename, boardMenuItems, openBoard } from '../BoardMenu'
import { DIR_NAMES, addLinkedBoard, linkBoards, unlinkExit } from '../boardOps'
import { boardLabel, formatBytes } from '../names'
import { boardBudget } from '../../../core/validate'
import { problemText, selectBoardProblemMap } from '../problems'
import type { ProblemSummary } from '../problems'
import {
  LABEL_H,
  MAX_ZOOM,
  MIN_ZOOM,
  NODE_H,
  NODE_W,
  THUMB_H,
  adjacentInDirection,
  anchor,
  cellPoint,
  curvePath,
  exitEdges,
  exitPath,
  fitView,
  isAligned,
  layoutWorld,
  nearestInDirection,
  nodeAt,
  nodeBounds,
  nodeCentre,
  passageEdges,
  stubPath,
} from './mapLayout'
import type { ExitEdge, LayoutNode, PassageEdge, Pt } from './mapLayout'
import styles from './WorldMap.module.css'

interface Toggles {
  readonly exits: boolean
  readonly passages: boolean
  readonly labels: boolean
  readonly problems: boolean
}

interface ViewState {
  readonly zoom: number
  readonly panX: number
  readonly panY: number
}

interface LinkDrag {
  readonly from: number
  readonly dir: number
  readonly to: Pt
}

interface PendingConfirm {
  readonly title: string
  readonly message: string
  readonly confirmLabel: string
  readonly danger?: boolean
  readonly run: () => void
}

/** Last pan/zoom per world, so coming back to the map keeps the view. */
const savedViews = new Map<string, ViewState>()

const KEY_DIRS: Readonly<Record<string, number>> = { ArrowUp: 0, ArrowDown: 1, ArrowLeft: 2, ArrowRight: 3 }
const ZOOM_STEP = 1.25

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z))
}

/** Bright version of a passage's background colour (`bg | 8`, §13.4). */
function passageStroke(colour: number): string {
  return PALETTE_RGB[((colour >> 4) & 7) | 8]
}

function exitDescription(world: World, e: ExitEdge): string {
  const name = DIR_NAMES[e.dir]
  if (e.kind === 'dangling') return `Exit ${name} of board ${e.from} leads to board ${e.to}, which doesn't exist`
  const to = `${e.to} ${boardLabel(world.boards[e.to], e.to)}`
  if (e.kind === 'two-way') return `Exit ${name}: ${e.from} ${boardLabel(world.boards[e.from], e.from)} ⇄ ${to} (two-way)`
  return `Exit ${name}: ${e.from} → ${to} (one-way: board ${e.to} doesn't lead back)`
}

function passageDescription(world: World, p: PassageEdge): string {
  const hex = `$${p.colour.toString(16).toUpperCase().padStart(2, '0')}`
  const arrive = p.arrive ? ` · arrives at (${p.arrive.x},${p.arrive.y})` : ` · no ${hex} passage there: the player appears at its start position`
  return `Passage (${p.x},${p.y}) ${hex} → ${p.to} ${boardLabel(world.boards[p.to], p.to)}${arrive}`
}

export function WorldMap() {
  const world = useStore((s) => s.doc.world)
  const worldId = useStore((s) => s.doc.worldId)
  const positions = useStore((s) => s.doc.meta.atlasPositions)
  const editLocked = useStore(selectIsEditLocked)
  const current = useStore((s) => s.editor.boardIndex)
  // Every finding per board (validator, located world findings, code lint), ignored ones excluded (§13.4, §14.1).
  // Blockers, errors and warnings per board (tidy-ups never make a dot, r3-2).
  const summaries = useStore(selectBoardProblemMap)
  const [toggles, setToggles] = useState<Toggles>({ exits: true, passages: true, labels: true, problems: true })
  const [view, setView] = useState<ViewState>(() => savedViews.get(worldId) ?? { zoom: 1, panX: 24, panY: 24 })
  const [nodeDrag, setNodeDrag] = useState<{ board: number; x: number; y: number } | null>(null)
  const [linkDrag, setLinkDrag] = useState<LinkDrag | null>(null)
  const [selectedEdge, setSelectedEdge] = useState<ExitEdge | null>(null)
  const [pendingE, setPendingE] = useState(false)
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null)
  const [menu, setMenu] = useState<{ index: number; at: Point } | null>(null)
  const [links, setLinks] = useState<number | null>(null)
  const [titleDialog, setTitleDialog] = useState(false)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  /** Ends the pointer gesture in progress without committing anything (pointercancel, unmount, a new press). */
  const abortGesture = useRef<(() => void) | null>(null)
  const viewRef = useRef(view)
  viewRef.current = view

  const layout = useMemo(() => layoutWorld(world, positions), [world, positions])
  const nodes = useMemo<readonly LayoutNode[]>(
    () => (nodeDrag ? layout.nodes.map((n) => (n.board === nodeDrag.board ? { ...n, x: nodeDrag.x, y: nodeDrag.y, placed: 'manual' } : n)) : layout.nodes),
    [layout, nodeDrag],
  )
  const exits = useMemo(() => exitEdges(world), [world])
  const passages = useMemo(() => passageEdges(world), [world])
  const nodesRef = useRef(nodes)
  nodesRef.current = nodes

  useEffect(() => {
    savedViews.set(worldId, view)
  }, [worldId, view])

  // A gesture never outlives the map: leaving it mid-drag (Shift+M) removes the window listeners, committing nothing.
  useEffect(() => () => abortGesture.current?.(), [])

  /**
   * Runs one pointer gesture on window listeners: `up` commits on pointerup;
   * pointercancel, another press or unmount call `abort` instead.
   */
  const trackGesture = useCallback((move: (ev: PointerEvent) => void, up: (ev: PointerEvent) => void, abort: () => void = () => {}) => {
    abortGesture.current?.()
    const stop = (): void => {
      if (abortGesture.current === cancel) abortGesture.current = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', cancel)
    }
    const onUp = (ev: PointerEvent): void => {
      stop()
      up(ev)
    }
    const cancel = (): void => {
      stop()
      abort()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', cancel)
    abortGesture.current = cancel
  }, [])

  // Fit the first time this world's map is shown.
  useLayoutEffect(() => {
    if (savedViews.has(worldId)) return
    const el = viewportRef.current
    if (!el) return
    const f = fitView(layout.bounds, el.clientWidth, el.clientHeight)
    setView(f)
    // Only on first show of a world.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [worldId])

  // Take keyboard focus when the map replaces the board view (focus fell back to <body>).
  useEffect(() => {
    const a = document.activeElement
    if (!a || a === document.body) viewportRef.current?.focus({ preventScroll: true })
  }, [])

  // Clear an edge selection that no longer exists.
  useEffect(() => {
    if (selectedEdge && !exits.some((e) => e.from === selectedEdge.from && e.dir === selectedEdge.dir)) setSelectedEdge(null)
  }, [exits, selectedEdge])

  // Wheel: pan (Shift = horizontal), Ctrl+wheel / pinch zooms at the pointer. Non-passive to keep the page still.
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const v = viewRef.current
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect()
        const px = e.clientX - r.left
        const py = e.clientY - r.top
        const zoom = clampZoom(v.zoom * Math.exp(-e.deltaY * 0.002))
        setView({ zoom, panX: px - ((px - v.panX) / v.zoom) * zoom, panY: py - ((py - v.panY) / v.zoom) * zoom })
      } else if (e.shiftKey) setView({ ...v, panX: v.panX - (e.deltaY || e.deltaX) })
      else setView({ ...v, panX: v.panX - e.deltaX, panY: v.panY - e.deltaY })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const toMap = useCallback((clientX: number, clientY: number): Pt => {
    const el = viewportRef.current
    const r = el?.getBoundingClientRect() ?? { left: 0, top: 0 }
    const v = viewRef.current
    return { x: (clientX - r.left - v.panX) / v.zoom, y: (clientY - r.top - v.panY) / v.zoom }
  }, [])

  const zoomBy = (factor: number) => {
    const el = viewportRef.current
    const cx0 = (el?.clientWidth ?? 0) / 2
    const cy0 = (el?.clientHeight ?? 0) / 2
    setView((v) => {
      const zoom = clampZoom(v.zoom * factor)
      return { zoom, panX: cx0 - ((cx0 - v.panX) / v.zoom) * zoom, panY: cy0 - ((cy0 - v.panY) / v.zoom) * zoom }
    })
  }

  const fit = () => {
    const el = viewportRef.current
    if (!el) return
    setView(fitView(nodeBounds(nodesRef.current), el.clientWidth, el.clientHeight))
  }

  const selectBoard = useCallback((i: number) => {
    const s = getState()
    s.editor.switchBoard(i, { via: 'map' })
    s.view.setLayout({ rightTab: 'board' })
  }, [])

  const backToBoard = () => {
    getState().view.setCenterMode('board')
    requestAnimationFrame(() => focusRegion('board'))
  }

  // -------------------------------------------------------------------------
  // Linking
  // -------------------------------------------------------------------------

  /** Link `from` → `to` in `dir`, asking first if that replaces existing exits. */
  const requestLink = useCallback((from: number, dir: number, to: number, twoWay: boolean) => {
    const w = getState().doc.world
    const src = w.boards[from]
    const dst = w.boards[to]
    if (!src || !dst) return
    const replace: string[] = []
    const cur = src.info.exits[dir] ?? 0
    if (cur !== 0 && cur !== to) replace.push(`Board ${from}'s ${DIR_NAMES[dir]} exit leads to ${cur} · ${boardLabel(w.boards[cur], cur)}.`)
    const back = dst.info.exits[oppositeExit(dir)] ?? 0
    const two = twoWay && from !== 0
    if (two && back !== 0 && back !== from) replace.push(`Board ${to}'s ${DIR_NAMES[oppositeExit(dir)]} exit leads to ${back} · ${boardLabel(w.boards[back], back)}.`)
    const run = () => {
      linkBoards(getState, from, dir, to, two)
      setSelectedEdge(null)
    }
    if (replace.length === 0) run()
    else setConfirm({ title: 'Replace an existing exit?', message: `${replace.join(' ')} Replace with the new link?`, confirmLabel: 'Replace', run })
  }, [])

  /** E + arrow / handle dropped on empty space: link to the neighbour there, or make a new board. */
  const exitToward = (from: number, dir: number, at?: Pt) => {
    const target = at ? nodeAt(nodesRef.current, at) : adjacentInDirection(nodesRef.current, from, dir)
    if (target !== null && target !== from) {
      requestLink(from, dir, target, true)
      return
    }
    if (target === from) return
    const position = at ? { x: Math.round(at.x - NODE_W / 2), y: Math.round(at.y - THUMB_H / 2) } : undefined
    addLinkedBoard(getState, from, dir, { position })
  }

  // -------------------------------------------------------------------------
  // Pointer gestures
  // -------------------------------------------------------------------------

  const onBackgroundPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const t = e.target as HTMLElement
    if (t.closest('[data-map-node], [data-map-edge], [data-map-ui]')) return
    viewportRef.current?.focus({ preventScroll: true })
    setSelectedEdge(null)
    const start = { x: e.clientX, y: e.clientY, panX: viewRef.current.panX, panY: viewRef.current.panY }
    const move = (ev: PointerEvent) => setView((v) => ({ ...v, panX: start.panX + ev.clientX - start.x, panY: start.panY + ev.clientY - start.y }))
    trackGesture(move, () => {})
  }

  const onNodePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>, board: number) => {
      if (e.button !== 0) return
      e.stopPropagation()
      viewportRef.current?.focus({ preventScroll: true })
      const node = nodesRef.current[board]
      if (!node) return
      // A read-only tab can't move nodes (doc.setMeta refuses the position, r1-5): a press only selects.
      if (selectIsEditLocked(getState())) {
        selectBoard(board)
        return
      }
      const start = { x: e.clientX, y: e.clientY }
      let moved = false
      let last = { x: node.x, y: node.y }
      const move = (ev: PointerEvent) => {
        const dx = (ev.clientX - start.x) / viewRef.current.zoom
        const dy = (ev.clientY - start.y) / viewRef.current.zoom
        if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 4) return
        moved = true
        last = { x: Math.round(node.x + dx), y: Math.round(node.y + dy) }
        setNodeDrag({ board, ...last })
      }
      const up = () => {
        if (moved) {
          getState().doc.setMeta((m) => ({ ...m, atlasPositions: { ...m.atlasPositions, [board]: last } }))
          setNodeDrag(null)
        } else selectBoard(board)
      }
      trackGesture(move, up, () => setNodeDrag(null))
    },
    [selectBoard, trackGesture],
  )

  const onHandlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>, board: number, dir: number) => {
      if (e.button !== 0) return
      e.stopPropagation()
      e.preventDefault()
      const node = nodesRef.current[board]
      if (!node) return
      setLinkDrag({ from: board, dir, to: anchor(node, dir) })
      const move = (ev: PointerEvent) => setLinkDrag({ from: board, dir, to: toMap(ev.clientX, ev.clientY) })
      const up = (ev: PointerEvent) => {
        setLinkDrag(null)
        const p = toMap(ev.clientX, ev.clientY)
        if (Math.hypot(p.x - anchor(node, dir).x, p.y - anchor(node, dir).y) < 12) return
        const target = nodeAt(nodesRef.current, p)
        if (target === board) return
        if (target !== null) requestLink(board, dir, target, !ev.altKey)
        else exitToward(board, dir, p)
      }
      trackGesture(move, up, () => setLinkDrag(null))
    },
    // exitToward/requestLink read refs and the store only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [toMap, requestLink, trackGesture],
  )

  const onNodeContextMenu = useCallback((e: ReactMouseEvent, board: number) => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ index: board, at: { x: e.clientX, y: e.clientY } })
  }, [])

  const removeEdge = (edge: ExitEdge) => {
    const both = edge.kind === 'two-way'
    setConfirm({
      title: 'Remove this exit?',
      message: both
        ? `Boards ${edge.from} and ${edge.to} stop leading to each other (both exits are removed). You can undo this.`
        : `Board ${edge.from}'s ${DIR_NAMES[edge.dir]} exit is removed. You can undo this.`,
      confirmLabel: 'Remove exit',
      danger: true,
      run: () => {
        unlinkExit(getState, edge.from, edge.dir, both)
        setSelectedEdge(null)
      },
    })
  }

  // -------------------------------------------------------------------------
  // Keyboard (§20.4 Atlas: Arrows · Enter · E + arrow · Del · + − · F · Esc)
  // -------------------------------------------------------------------------

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey) return
    const dir = KEY_DIRS[e.key]
    if (dir !== undefined && !e.altKey) {
      e.preventDefault()
      if (pendingE) {
        setPendingE(false)
        exitToward(current, dir)
        return
      }
      const next = nearestInDirection(nodesRef.current, current, dir)
      if (next !== null) selectBoard(next)
      return
    }
    switch (e.key) {
      case 'Enter':
        e.preventDefault()
        openBoard(current)
        return
      case 'e':
      case 'E':
        e.preventDefault()
        setPendingE(true)
        return
      case 'Delete':
      case 'Backspace':
        e.preventDefault()
        if (selectedEdge) removeEdge(selectedEdge)
        return
      case '+':
      case '=':
        e.preventDefault()
        zoomBy(ZOOM_STEP)
        return
      case '-':
      case '_':
        e.preventDefault()
        zoomBy(1 / ZOOM_STEP)
        return
      case 'f':
      case 'F':
        e.preventDefault()
        fit()
        return
      case 'ContextMenu':
        e.preventDefault()
        openMenuForCurrent()
        return
      case 'F10':
        if (e.shiftKey) {
          e.preventDefault()
          openMenuForCurrent()
        }
        return
      case 'Escape':
        e.preventDefault()
        if (pendingE) setPendingE(false)
        else if (selectedEdge) setSelectedEdge(null)
        else backToBoard()
        return
    }
  }

  const openMenuForCurrent = () => {
    const el = document.getElementById(`map-node-${current}`)
    const r = el?.getBoundingClientRect()
    setMenu({ index: current, at: r ? { x: r.left + 16, y: r.top + 16 } : { x: 0, y: 0 } })
  }

  const menuItems: MenuEntry[] = menu
    ? boardMenuItems({ index: menu.index, onFindLinks: () => setLinks(menu.index), onUseAsTitle: () => setTitleDialog(true) })
    : []
  const onePlayBoard = world.boards.length <= 2 && exits.length === 0 && passages.length === 0
  const selected = world.boards[current]
  const status = pendingE
    ? 'New exit: press an arrow key for its direction (Esc cancels). A board next to it is linked; otherwise a new board is made.'
    : selectedEdge
      ? `${exitDescription(world, selectedEdge)} · Del removes it`
      : 'Drag empty space to pan · drag a board to arrange · drag a + handle to another board to link (Alt: one-way)'

  return (
    <div className={styles.root} data-testid="WorldMap">
      <div className={styles.toolbar} data-map-ui="">
        <div className={styles.toggles} role="group" aria-label="Show on the map">
          {(['exits', 'passages', 'labels', 'problems'] as const).map((k) => (
            <Button key={k} size="sm" variant="ghost" aria-pressed={toggles[k]} className={cx(styles.toggle, toggles[k] && styles.toggleOn)} onClick={() => setToggles((t) => ({ ...t, [k]: !t[k] }))}>
              {k[0].toUpperCase() + k.slice(1)}
            </Button>
          ))}
        </div>
        <span className={styles.sep} />
        <Button
          size="sm"
          variant="ghost"
          icon={<RestartIcon />}
          onClick={() => getState().doc.setMeta((m) => ({ ...m, atlasPositions: {} }))}
          disabled={editLocked || Object.keys(positions).length === 0}
          disabledReason={editLocked ? 'Read-only: this world is open in another tab' : 'No board has been moved by hand'}
        >
          Re-layout
        </Button>
        <span className={styles.grow} />
        <IconButton icon={<MinusIcon />} label="Zoom out" shortcut="-" size="sm" onClick={() => zoomBy(1 / ZOOM_STEP)} disabled={view.zoom <= MIN_ZOOM} />
        <span className={styles.zoom} aria-live="polite">
          {Math.round(view.zoom * 100)}%
        </span>
        <IconButton icon={<PlusIcon />} label="Zoom in" shortcut="+" size="sm" onClick={() => zoomBy(ZOOM_STEP)} disabled={view.zoom >= MAX_ZOOM} />
        <IconButton icon={<FitIcon />} label="Fit" shortcut="F" size="sm" onClick={fit} />
        <Button size="sm" variant="ghost" icon={<MapIcon />} onClick={backToBoard}>
          Board view
        </Button>
      </div>
      <div
        ref={viewportRef}
        className={cx(styles.viewport, linkDrag && styles.linking)}
        data-scope="atlas"
        role="application"
        aria-roledescription="world map"
        aria-label={`World map, ${world.boards.length} boards`}
        aria-describedby="world-map-help"
        aria-activedescendant={`map-node-${current}`}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onBackgroundPointerDown}
        style={{
          backgroundPosition: `${view.panX}px ${view.panY}px`,
          backgroundSize: `${24 * view.zoom}px ${24 * view.zoom}px`,
        }}
      >
        <div className={styles.world} style={{ transform: `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})` }}>
          {layout.shelf && (
            <div className={styles.shelfLabel} style={{ left: layout.shelf.x, top: layout.shelf.y }}>
              Not linked by exits
            </div>
          )}
          <MapEdges
            world={world}
            nodes={nodes}
            exits={toggles.exits ? exits : []}
            passages={toggles.passages ? passages : []}
            selected={selectedEdge}
            onSelect={(edge) => {
              setSelectedEdge(edge)
              viewportRef.current?.focus({ preventScroll: true })
            }}
            linkDrag={linkDrag}
          />
          {nodes.map((n) => (
            <MapNode
              key={n.board}
              node={n}
              selected={n.board === current}
              dragging={nodeDrag?.board === n.board}
              showLabel={toggles.labels}
              problems={toggles.problems ? (summaries[n.board] ?? null) : null}
              isStart={world.info.currentBoard === n.board}
              onPointerDown={onNodePointerDown}
              onHandlePointerDown={onHandlePointerDown}
              onOpen={openBoard}
              onContextMenu={onNodeContextMenu}
            />
          ))}
        </div>
        {onePlayBoard && (
          <div className={styles.empty} data-map-ui="">
            <p>Connect boards with exits (Board tab) or passages to see your world map here.</p>
            <Button size="md" variant="secondary" icon={<PlusIcon />} disabled={world.boards.length >= MAX_BOARDS} onClick={() => addBoardAndRename(current)}>
              Add board
            </Button>
          </div>
        )}
      </div>
      <div className={styles.status} id="world-map-help">
        {status}
      </div>
      <div className="zgc-sr-only" aria-live="polite">
        {selected ? describeNode(world, current) : ''}
      </div>
      <ContextMenu items={menuItems} position={menu?.at ?? null} onClose={() => setMenu(null)} aria-label={menu ? `Board ${menu.index} menu` : 'Board menu'} />
      {links !== null && <BoardLinksDialog index={links} onClose={() => setLinks(null)} />}
      {titleDialog && <TitleScreenDialog onClose={() => setTitleDialog(false)} />}
      {confirm && (
        <ConfirmDialog
          open
          title={confirm.title}
          message={confirm.message}
          confirmLabel={confirm.confirmLabel}
          tone={confirm.danger ? 'danger' : 'default'}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const c = confirm
            setConfirm(null)
            c.run()
          }}
        />
      )}
    </div>
  )
}

/** Screen-reader summary of a node: number, title, start, darkness, exits. */
export function describeNode(world: World, i: number): string {
  const b = world.boards[i]
  if (!b) return ''
  const exits = b.info.exits
    .map((t, d) => (t === 0 ? '' : `${DIR_NAMES[d]} to ${t}`))
    .filter(Boolean)
    .join(', ')
  return [
    `Board ${i}, ${boardLabel(b, i)}`,
    world.info.currentBoard === i ? 'starting board' : '',
    b.info.isDark !== 0 ? 'dark' : '',
    exits ? `exits ${exits}` : 'no exits',
    `${b.stats.length - 1} of 150 stats`,
  ]
    .filter(Boolean)
    .join('. ')
}

// ---------------------------------------------------------------------------
// MapNode + EdgeHandle
// ---------------------------------------------------------------------------

interface MapNodeProps {
  readonly node: LayoutNode
  readonly selected: boolean
  readonly dragging: boolean
  readonly showLabel: boolean
  readonly problems: ProblemSummary | null
  readonly isStart: boolean
  readonly onPointerDown: (e: ReactPointerEvent<HTMLElement>, board: number) => void
  readonly onHandlePointerDown: (e: ReactPointerEvent<HTMLElement>, board: number, dir: number) => void
  readonly onOpen: (board: number) => void
  readonly onContextMenu: (e: ReactMouseEvent, board: number) => void
}

export const MapNode = memo(function MapNode({ node, selected, dragging, showLabel, problems, isStart, onPointerDown, onHandlePointerDown, onOpen, onContextMenu }: MapNodeProps) {
  const board = useStore((s) => s.doc.world.boards[node.board])
  if (!board) return null
  const i = node.board
  const label = `${i} · ${boardLabel(board, i)}`
  const ProblemIcon = problems ? LEVEL_ICONS[problems.level] : null
  const tip = `${label} · ${board.stats.length - 1}/150 stats · ${formatBytes(boardBudget(board).bytes)}${board.info.isDark !== 0 ? ' · dark' : ''}${
    board.info.exits.some((e) => e !== 0)
      ? ` · exits ${board.info.exits
          .map((t, d) => (t === 0 ? '' : `${DIR_NAMES[d][0].toUpperCase()}→${t}`))
          .filter(Boolean)
          .join(' ')}`
      : ''
  }`
  return (
    <Tooltip content={tip} describe={false} delay={500}>
      <div
        id={`map-node-${i}`}
        data-map-node={i}
        role="button"
        aria-label={label}
        aria-pressed={selected}
        className={cx(styles.node, selected && styles.selected, dragging && styles.nodeDragging, !node.reachable && styles.unreachable)}
        style={{ left: node.x, top: node.y, width: NODE_W, height: NODE_H }}
        onPointerDown={(e) => onPointerDown(e, i)}
        onDoubleClick={() => onOpen(i)}
        onContextMenu={(e) => onContextMenu(e, i)}
      >
        <BoardThumbnail boardIndex={i} scale={3} className={styles.thumb} />
        <div className={styles.nodeLabel} style={{ height: LABEL_H }}>
          {showLabel && <span className={styles.nodeTitle}>{label}</span>}
          {isStart && (
            <Badge tone="ok" variant="soft">
              START
            </Badge>
          )}
          {i === 0 && (
            <Badge tone="neutral" variant="outline">
              TITLE
            </Badge>
          )}
          {board.info.isDark !== 0 && (
            <span className={styles.dark} title="Dark room">
              <DarkIcon size={12} />
            </span>
          )}
          {problems && ProblemIcon && (
            <span className={cx(styles.problem, styles[problems.level])} title={problemText(problems)}>
              <ProblemIcon size={12} />
              {problems.count}
            </span>
          )}
        </div>
        {!node.reachable && <span className={styles.unreachableChip}>Unreachable</span>}
        {[0, 1, 2, 3].map((dir) => (
          <span
            key={dir}
            className={cx(styles.handle, styles[`handle${dir}`])}
            aria-hidden="true"
            title={`Drag to link ${DIR_NAMES[dir]} (Alt: one-way)`}
            onPointerDown={(e) => onHandlePointerDown(e, i, dir)}
          >
            +
          </span>
        ))}
      </div>
    </Tooltip>
  )
})

// ---------------------------------------------------------------------------
// MapEdges
// ---------------------------------------------------------------------------

interface MapEdgesProps {
  readonly world: World
  readonly nodes: readonly LayoutNode[]
  readonly exits: readonly ExitEdge[]
  readonly passages: readonly PassageEdge[]
  readonly selected: ExitEdge | null
  readonly onSelect: (edge: ExitEdge) => void
  readonly linkDrag: LinkDrag | null
}

const BRIGHT = [8, 9, 10, 11, 12, 13, 14, 15]
/** Room around the nodes for stubs, curves and the link preview. */
const PAD = 400

function MapEdges({ world, nodes, exits, passages, selected, onSelect, linkDrag }: MapEdgesProps) {
  // Size the SVG to the content (a zero-sized SVG is not painted, overflow or not).
  const b = nodeBounds(nodes)
  const w = Math.max(1, b.x + b.w + PAD)
  const h = Math.max(1, b.y + b.h + PAD)
  return (
    <svg className={styles.edges} width={w} height={h} style={{ width: w, height: h }} aria-hidden="true">
      <defs>
        <marker id="map-arrow-warn" viewBox="0 0 6 6" refX="5.5" refY="3" markerWidth="6" markerHeight="6" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
          <path d="M0 0L6 3L0 6z" style={{ fill: 'var(--warn)' }} />
        </marker>
        <marker id="map-arrow-accent" viewBox="0 0 6 6" refX="5.5" refY="3" markerWidth="6" markerHeight="6" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
          <path d="M0 0L6 3L0 6z" style={{ fill: 'var(--accent)' }} />
        </marker>
        {BRIGHT.map((c) => (
          <marker key={c} id={`map-arrow-p${c}`} viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto" markerUnits="userSpaceOnUse">
            <path d="M0 0L6 3L0 6z" fill={PALETTE_RGB[c]} stroke={PALETTE_RGB[0]} strokeWidth="0.6" />
          </marker>
        ))}
      </defs>
      {passages.map((p) => {
        const from = nodes[p.from]
        const to = nodes[p.to]
        if (!from || !to) return null
        const a = cellPoint(from, p.x, p.y)
        const b = p.arrive ? cellPoint(to, p.arrive.x, p.arrive.y) : nodeCentre(to)
        const d = curvePath(a, b)
        const colour = passageStroke(p.colour)
        const bright = ((p.colour >> 4) & 7) | 8
        return (
          <g key={`p${p.from}-${p.stat}`}>
            <title>{passageDescription(world, p)}</title>
            <path d={d} className={styles.casing} />
            {p.arrive ? (
              <path d={d} className={styles.passage} style={{ stroke: colour }} markerEnd={`url(#map-arrow-p${bright})`} />
            ) : (
              <>
                <path d={d} className={cx(styles.passage, styles.passageMissing)} />
                <circle cx={b.x} cy={b.y} r={6} className={styles.missingDot} />
                <text x={b.x} y={b.y + 3.5} className={styles.missingMark}>
                  !
                </text>
              </>
            )}
          </g>
        )
      })}
      {exits.map((e) => {
        const from = nodes[e.from]
        if (!from) return null
        const isSel = selected?.from === e.from && selected.dir === e.dir
        if (e.kind === 'dangling') {
          const d = stubPath(from, e.dir)
          const end = anchor(from, e.dir)
          return (
            <g key={`x${e.from}-${e.dir}`} data-map-edge="" onPointerDown={(ev) => { ev.stopPropagation(); onSelect(e) }}>
              <title>{exitDescription(world, e)}</title>
              <path d={d} className={styles.hit} />
              <path d={d} className={cx(styles.exit, styles.dangling, isSel && styles.edgeSelected)} />
              <circle cx={end.x + [0, 0, -28, 28][e.dir]} cy={end.y + [-28, 28, 0, 0][e.dir]} r={3} className={styles.danglingEnd} />
            </g>
          )
        }
        const to = nodes[e.to]
        if (!to) return null
        const aligned = isAligned(e.dir, from, to)
        const d = exitPath(from, e.dir, to, aligned)
        const marker = e.kind === 'one-way' ? (isSel ? 'url(#map-arrow-accent)' : 'url(#map-arrow-warn)') : undefined
        return (
          <g key={`x${e.from}-${e.dir}`} data-map-edge="" onPointerDown={(ev) => { ev.stopPropagation(); onSelect(e) }}>
            <title>{exitDescription(world, e)}</title>
            <path d={d} className={styles.hit} />
            <path
              d={d}
              className={cx(styles.exit, e.kind === 'one-way' && styles.oneWay, !aligned && styles.bent, isSel && styles.edgeSelected)}
              markerEnd={marker}
            />
          </g>
        )
      })}
      {linkDrag && nodes[linkDrag.from] && (() => {
        const a = anchor(nodes[linkDrag.from], linkDrag.dir)
        return <path d={`M${a.x} ${a.y}L${linkDrag.to.x} ${linkDrag.to.y}`} className={styles.linkPreview} markerEnd="url(#map-arrow-accent)" />
      })()}
    </svg>
  )
}
