/**
 * MapLayout (UI-SPEC §13.4): a pure function placing boards on the world map
 * by their exits, plus the map's edges and geometry helpers.
 *
 * - BFS from the starting board along exits on a grid (pitch 220×120, north
 *   up). A board whose grid cell is taken goes to the nearest free cell (its
 *   link is then drawn bent and dashed: a "non-grid link").
 * - Other exit-linked groups of boards cluster to the right; boards without
 *   any exit sit on a bottom shelf "Not linked by exits"; board 0 (the title
 *   screen) is pinned top-left.
 * - Positions the user dragged (doc.meta.atlasPositions) win over the layout.
 * - A board is unreachable when no chain of exits and passages leads to it
 *   from the starting board (the map dims it).
 *
 * Exits and passage destinations come straight from the model; passage
 * arrival follows GAME.PAS BoardPassageTeleport (core validate passageTiles:
 * column-major scan, the last passage of the same colour wins).
 */

import { tileIndex } from '../../../core/model'
import type { Board, World } from '../../../core/model'
import { E } from '../../../core/elements'
import { oppositeExit, passageStats } from '../../../core/ops'
import { passageTiles } from '../../../core/validate/util'
import type { CellPos } from '../../../state/types'

export const NODE_W = 180
export const THUMB_H = 75
export const LABEL_H = 20
export const NODE_H = THUMB_H + LABEL_H
export const PITCH_X = 220
export const PITCH_Y = 120
export const MAP_MARGIN = 40
/** Extra space above the shelf for its label. */
export const SHELF_GAP = 36
/** Thumbnail pixels per tile on a node (180×75). */
export const NODE_SCALE = 3

/** Grid offsets per exit direction (N S W E; north is up). */
const DELTA: readonly (readonly [number, number])[] = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]

export interface LayoutNode {
  readonly board: number
  /** Top-left of the node in map pixels. */
  readonly x: number
  readonly y: number
  /** 'manual' = dragged by the user (doc.meta.atlasPositions). */
  readonly placed: 'auto' | 'manual'
  /** On the "Not linked by exits" shelf. */
  readonly shelf: boolean
  readonly reachable: boolean
}

export interface MapLayout {
  /** By board index. */
  readonly nodes: readonly LayoutNode[]
  /** Top-left of the shelf label, or null when no board sits on the shelf. */
  readonly shelf: { readonly x: number; readonly y: number } | null
  readonly bounds: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
}

function validTarget(world: World, t: number): boolean {
  return t >= 1 && t < world.boards.length
}

/** Boards reachable from the starting board through exits and passages (board 0 always counts as reachable). */
export function reachableBoards(world: World): boolean[] {
  const n = world.boards.length
  const seen = new Array<boolean>(n).fill(false)
  const start = world.info.currentBoard >= 0 && world.info.currentBoard < n ? world.info.currentBoard : 0
  const queue = [start]
  seen[start] = true
  while (queue.length) {
    const b = queue.shift() as number
    const board = world.boards[b]
    const next: number[] = []
    for (const t of board.info.exits) if (validTarget(world, t)) next.push(t)
    if (board.parseError === undefined) for (const i of passageStats(board)) next.push(board.stats[i].p3)
    for (const t of next) {
      if (t >= 0 && t < n && !seen[t]) {
        seen[t] = true
        queue.push(t)
      }
    }
  }
  seen[0] = true
  return seen
}

interface Adj {
  readonly dir: number
  readonly to: number
}

/** Undirected exit adjacency between boards 1..n-1 (outgoing exits first, then incoming ones). */
function exitAdjacency(world: World): Adj[][] {
  const n = world.boards.length
  const out: Adj[][] = Array.from({ length: n }, () => [])
  const incoming: Adj[][] = Array.from({ length: n }, () => [])
  for (let b = 1; b < n; b++) {
    world.boards[b].info.exits.forEach((t, dir) => {
      if (!validTarget(world, t) || t === b) return
      out[b].push({ dir, to: t })
      incoming[t].push({ dir: oppositeExit(dir), to: b })
    })
  }
  return out.map((o, b) => [...o, ...incoming[b]])
}

const key = (x: number, y: number) => `${x},${y}`

/** The free grid cell nearest to (x, y), preferring the closest ring, then the smallest offset. */
function nearestFree(occ: Map<string, number>, x: number, y: number): [number, number] {
  if (!occ.has(key(x, y))) return [x, y]
  for (let r = 1; r < 200; r++) {
    let best: [number, number] | null = null
    let bestD = Infinity
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
        if (occ.has(key(x + dx, y + dy))) continue
        const d = dx * dx + dy * dy
        if (d < bestD) {
          bestD = d
          best = [x + dx, y + dy]
        }
      }
    }
    if (best) return best
  }
  return [x, y]
}

/** Lays out the world map (pure; see the module comment). */
export function layoutWorld(world: World, positions: Readonly<Record<number, CellPos>> = {}): MapLayout {
  const n = world.boards.length
  const adj = exitAdjacency(world)
  const reachable = reachableBoards(world)
  const grid = new Map<number, { col: number; row: number; shelf: boolean }>()
  if (n > 0) grid.set(0, { col: 0, row: 0, shelf: false })

  // Exit-linked clusters, the starting board's first.
  const roots: number[] = []
  const start = world.info.currentBoard
  if (validTarget(world, start) && adj[start].length > 0) roots.push(start)
  for (let b = 1; b < n; b++) if (adj[b].length > 0 && b !== start) roots.push(b)
  const placed = new Set<number>()
  let clusterCol = n > 0 ? 1 : 0
  let maxRows = 1
  for (const root of roots) {
    if (placed.has(root)) continue
    const occ = new Map<string, number>()
    const local = new Map<number, [number, number]>()
    local.set(root, [0, 0])
    occ.set(key(0, 0), root)
    placed.add(root)
    const queue = [root]
    while (queue.length) {
      const b = queue.shift() as number
      const [bx, by] = local.get(b) as [number, number]
      for (const { dir, to } of adj[b]) {
        if (placed.has(to)) continue
        const [dx, dy] = DELTA[dir]
        const cell = nearestFree(occ, bx + dx, by + dy)
        local.set(to, cell)
        occ.set(key(cell[0], cell[1]), to)
        placed.add(to)
        queue.push(to)
      }
    }
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const [x, y] of local.values()) {
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
    }
    for (const [b, [x, y]] of local) grid.set(b, { col: clusterCol + x - minX, row: y - minY, shelf: false })
    clusterCol += maxX - minX + 1.5
    maxRows = Math.max(maxRows, maxY - minY + 1)
  }

  // Shelf: boards without any exit link.
  const shelfBoards: number[] = []
  for (let b = 1; b < n; b++) if (!placed.has(b)) shelfBoards.push(b)
  const perRow = Math.max(6, Math.ceil(clusterCol))
  shelfBoards.forEach((b, k) => grid.set(b, { col: k % perRow, row: maxRows + Math.floor(k / perRow), shelf: true }))

  const shelfTop = MAP_MARGIN + maxRows * PITCH_Y + SHELF_GAP
  const nodes: LayoutNode[] = []
  for (let b = 0; b < n; b++) {
    const g = grid.get(b) ?? { col: 0, row: 0, shelf: false }
    const manual = positions[b]
    const auto = {
      x: MAP_MARGIN + g.col * PITCH_X,
      y: g.shelf ? shelfTop + (g.row - maxRows) * PITCH_Y : MAP_MARGIN + g.row * PITCH_Y,
    }
    nodes.push({
      board: b,
      x: manual ? manual.x : auto.x,
      y: manual ? manual.y : auto.y,
      placed: manual ? 'manual' : 'auto',
      shelf: g.shelf,
      reachable: reachable[b] ?? true,
    })
  }
  const shelf = shelfBoards.some((b) => !positions[b]) ? { x: MAP_MARGIN, y: shelfTop - SHELF_GAP + 8 } : null
  return { nodes, shelf, bounds: nodeBounds(nodes) }
}

export function nodeBounds(nodes: readonly { readonly x: number; readonly y: number }[]): MapLayout['bounds'] {
  if (nodes.length === 0) return { x: 0, y: 0, w: 0, h: 0 }
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const nd of nodes) {
    x0 = Math.min(x0, nd.x)
    y0 = Math.min(y0, nd.y)
    x1 = Math.max(x1, nd.x + NODE_W)
    y1 = Math.max(y1, nd.y + NODE_H)
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

// ---------------------------------------------------------------------------
// Edges
// ---------------------------------------------------------------------------

export type ExitKind = 'two-way' | 'one-way' | 'dangling'

export interface ExitEdge {
  /** Board with the exit (for two-way edges the lower index). */
  readonly from: number
  readonly dir: number
  /** Destination (>= board count when dangling). */
  readonly to: number
  readonly kind: ExitKind
}

/** Exits as map edges: two-way pairs once, one-way exits, dangling exits (P-EXIT-1). Self-exits (wrap) are left out. */
export function exitEdges(world: World): ExitEdge[] {
  const n = world.boards.length
  const out: ExitEdge[] = []
  world.boards.forEach((board, a) => {
    board.info.exits.forEach((t, dir) => {
      if (t === 0 || t === a) return
      if (t >= n) {
        out.push({ from: a, dir, to: t, kind: 'dangling' })
        return
      }
      const back = world.boards[t].info.exits[oppositeExit(dir)] ?? 0
      if (back === a) {
        if (a < t) out.push({ from: a, dir, to: t, kind: 'two-way' })
        return
      }
      out.push({ from: a, dir, to: t, kind: 'one-way' })
    })
  })
  return out
}

export interface PassageEdge {
  readonly from: number
  readonly stat: number
  /** Passage cell on the source board (1-based). */
  readonly x: number
  readonly y: number
  /** The passage's colour byte (matching on the destination is by this exact byte). */
  readonly colour: number
  readonly to: number
  /** Where the player arrives on the destination, or null when no passage there matches. */
  readonly arrive: CellPos | null
}

/** The cell a passage of `colour` leads to on `target` (BoardPassageTeleport), or null. */
export function passageArrival(target: Board, colour: number): CellPos | null {
  if (target.parseError !== undefined) return null
  const matches = passageTiles(target).filter((p) => p.color === colour)
  const last = matches[matches.length - 1]
  if (last) return { x: last.x, y: last.y }
  const p = target.stats[0]
  if (p && p.underElement === E.PASSAGE && p.underColor === colour) return { x: p.x, y: p.y }
  return null
}

/** Passages between different existing boards, with their arrival cells. */
export function passageEdges(world: World): PassageEdge[] {
  const n = world.boards.length
  const out: PassageEdge[] = []
  world.boards.forEach((board, b) => {
    if (board.parseError !== undefined) return
    for (const i of passageStats(board)) {
      const s = board.stats[i]
      const to = s.p3
      if (to >= n || to === b) continue
      const ti = tileIndex(s.x, s.y)
      const colour = board.elements[ti] === E.PASSAGE ? board.colors[ti] : board.stats[0].underColor
      out.push({ from: b, stat: i, x: s.x, y: s.y, colour, to, arrive: passageArrival(world.boards[to], colour) })
    }
  })
  return out
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

export interface Pt {
  readonly x: number
  readonly y: number
}

/** Side midpoint of a node in exit direction `dir` (N top of the thumbnail, S bottom of the label). */
export function anchor(node: Pt, dir: number): Pt {
  switch (dir) {
    case 0:
      return { x: node.x + NODE_W / 2, y: node.y }
    case 1:
      return { x: node.x + NODE_W / 2, y: node.y + NODE_H }
    case 2:
      return { x: node.x, y: node.y + THUMB_H / 2 }
    default:
      return { x: node.x + NODE_W, y: node.y + THUMB_H / 2 }
  }
}

export function nodeCentre(node: Pt): Pt {
  return { x: node.x + NODE_W / 2, y: node.y + NODE_H / 2 }
}

/** A map point for a board cell drawn on a node's 180×75 thumbnail. */
export function cellPoint(node: Pt, x: number, y: number): Pt {
  return { x: node.x + (x - 0.5) * NODE_SCALE, y: node.y + (y - 0.5) * NODE_SCALE }
}

/** Is `to` laid out in exit direction `dir` of `from` (so a straight link reads right)? */
export function isAligned(dir: number, from: Pt, to: Pt): boolean {
  const dx = to.x - from.x
  const dy = to.y - from.y
  switch (dir) {
    case 0:
      return dy <= -NODE_H && Math.abs(dx) < NODE_W / 2
    case 1:
      return dy >= NODE_H && Math.abs(dx) < NODE_W / 2
    case 2:
      return dx <= -NODE_W && Math.abs(dy) < NODE_H / 2
    default:
      return dx >= NODE_W && Math.abs(dy) < NODE_H / 2
  }
}

/** SVG path for an exit link: straight when aligned, else a bent curve leaving/entering along the exit directions. */
export function exitPath(from: Pt, dir: number, to: Pt, aligned: boolean): string {
  const a = anchor(from, dir)
  const b = anchor(to, oppositeExit(dir))
  if (aligned) return `M${a.x} ${a.y}L${b.x} ${b.y}`
  const [ux, uy] = DELTA[dir]
  const [vx, vy] = DELTA[oppositeExit(dir)]
  const k = 60
  return `M${a.x} ${a.y}C${a.x + ux * k} ${a.y + uy * k} ${b.x + vx * k} ${b.y + vy * k} ${b.x} ${b.y}`
}

/** Short stub for a dangling exit. */
export function stubPath(from: Pt, dir: number, length = 28): string {
  const a = anchor(from, dir)
  const [ux, uy] = DELTA[dir]
  return `M${a.x} ${a.y}L${a.x + ux * length} ${a.y + uy * length}`
}

/** A gentle Bézier between two points (passages). */
export function curvePath(a: Pt, b: Pt): string {
  const mx = (a.x + b.x) / 2
  const my = (a.y + b.y) / 2
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy) || 1
  const bend = Math.min(80, len * 0.25)
  const cx = mx - (dy / len) * bend
  const cy = my + (dx / len) * bend
  return `M${a.x} ${a.y}Q${cx} ${cy} ${b.x} ${b.y}`
}

/** The nearest node in exit direction `dir` of node `from` (keyboard arrows on the map), or null. */
export function nearestInDirection(nodes: readonly LayoutNode[], from: number, dir: number): number | null {
  const src = nodes[from]
  if (!src) return null
  const c = nodeCentre(src)
  const [ux, uy] = DELTA[dir]
  let best: number | null = null
  let bestScore = Infinity
  for (const nd of nodes) {
    if (nd.board === from) continue
    const p = nodeCentre(nd)
    const along = (p.x - c.x) * ux + (p.y - c.y) * uy
    const across = Math.abs((p.x - c.x) * uy - (p.y - c.y) * ux)
    if (along <= 0 || across > along * 1.5 + 1) continue
    const score = along + across * 2
    if (score < bestScore) {
      bestScore = score
      best = nd.board
    }
  }
  return best
}

/** The node sitting one grid step away in direction `dir` (E + arrow links to it), or null. */
export function adjacentInDirection(nodes: readonly LayoutNode[], from: number, dir: number): number | null {
  const src = nodes[from]
  if (!src) return null
  const c = nodeCentre(src)
  const [ux, uy] = DELTA[dir]
  const pitch = ux !== 0 ? PITCH_X : PITCH_Y
  for (const nd of nodes) {
    if (nd.board === from) continue
    const p = nodeCentre(nd)
    const along = (p.x - c.x) * ux + (p.y - c.y) * uy
    const across = Math.abs((p.x - c.x) * uy - (p.y - c.y) * ux)
    if (along > 0 && along <= pitch * 1.5 && across < (ux !== 0 ? PITCH_Y : PITCH_X) / 2) return nd.board
  }
  return null
}

/** The node under a map point, or null. */
export function nodeAt(nodes: readonly LayoutNode[], p: Pt): number | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const nd = nodes[i]
    if (p.x >= nd.x && p.x <= nd.x + NODE_W && p.y >= nd.y && p.y <= nd.y + NODE_H) return nd.board
  }
  return null
}

/** Zoom limits (25–200%). */
export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 2

/** Zoom and pan that fit `bounds` into a viewport of `vw × vh` (with a margin). */
export function fitView(bounds: MapLayout['bounds'], vw: number, vh: number, margin = 32): { zoom: number; panX: number; panY: number } {
  if (bounds.w <= 0 || bounds.h <= 0 || vw <= 0 || vh <= 0) return { zoom: 1, panX: margin, panY: margin }
  const zoom = Math.max(MIN_ZOOM, Math.min(1, Math.min((vw - margin * 2) / bounds.w, (vh - margin * 2) / bounds.h)))
  const panX = (vw - bounds.w * zoom) / 2 - bounds.x * zoom
  const panY = (vh - bounds.h * zoom) / 2 - bounds.y * zoom
  return { zoom, panX, panY }
}

