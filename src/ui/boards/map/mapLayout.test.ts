import { describe, expect, it } from 'vitest'
import { EXIT_EAST, EXIT_NORTH, EXIT_SOUTH, EXIT_WEST } from '../../../core/model'
import type { World } from '../../../core/model'
import { E } from '../../../core/elements'
import { setExit } from '../../../core/ops'
import { withStat, withTile, worldWithBoards } from '../../../state/testUtils'
import {
  MAP_MARGIN,
  NODE_W,
  PITCH_X,
  PITCH_Y,
  adjacentInDirection,
  exitEdges,
  fitView,
  isAligned,
  layoutWorld,
  nearestInDirection,
  nodeAt,
  passageEdges,
  reachableBoards,
} from './mapLayout'

function link(w: World, from: number, dir: number, to: number, reciprocal = true): World {
  const r = setExit(w, from, dir, to, { reciprocal })
  if (!r.ok) throw new Error(r.error)
  return r.world
}

function passage(w: World, board: number, x: number, y: number, dest: number, colour = 0x1f): World {
  return withStat(withTile(w, board, x, y, E.PASSAGE, colour), board, { x, y, p3: dest, cycle: 0 })
}

function start(w: World, b: number): World {
  return { ...w, info: { ...w.info, currentBoard: b } }
}

const col = (x: number) => (x - MAP_MARGIN) / PITCH_X
const row = (y: number) => (y - MAP_MARGIN) / PITCH_Y

describe('layoutWorld', () => {
  it('pins board 0 top-left and lays out exits on the grid with north up', () => {
    let w = start(worldWithBoards(5), 1)
    w = link(w, 1, EXIT_EAST, 2)
    w = link(w, 1, EXIT_SOUTH, 3)
    w = link(w, 3, EXIT_EAST, 4)
    const { nodes } = layoutWorld(w)
    expect([col(nodes[0].x), row(nodes[0].y)]).toEqual([0, 0])
    const p = (b: number) => [col(nodes[b].x), row(nodes[b].y)]
    expect(p(1)).toEqual([1, 0])
    expect(p(2)).toEqual([2, 0])
    expect(p(3)).toEqual([1, 1])
    expect(p(4)).toEqual([2, 1])
    expect(nodes.every((n) => !n.shelf)).toBe(true)
  })

  it('normalises clusters that grow north or west', () => {
    let w = start(worldWithBoards(3), 1)
    w = link(w, 1, EXIT_NORTH, 2)
    const { nodes } = layoutWorld(w)
    expect(row(nodes[2].y)).toBe(0)
    expect(row(nodes[1].y)).toBe(1)
  })

  it('moves colliding boards to the nearest free cell', () => {
    let w = start(worldWithBoards(4), 1)
    w = link(w, 1, EXIT_EAST, 2)
    w = link(w, 1, EXIT_SOUTH, 3, false)
    // Board 2's south also wants the cell east of 3? Make 3's east lead to 2 (one-way): 2 is already placed.
    w = link(w, 2, EXIT_WEST, 3, false)
    const { nodes } = layoutWorld(w)
    const cells = nodes.slice(1).map((n) => `${col(n.x)},${row(n.y)}`)
    expect(new Set(cells).size).toBe(cells.length)
  })

  it('puts boards without exits on the shelf and other clusters to the right', () => {
    let w = start(worldWithBoards(6), 1)
    w = link(w, 1, EXIT_EAST, 2)
    w = link(w, 4, EXIT_SOUTH, 5)
    const lay = layoutWorld(w)
    expect(lay.nodes[3].shelf).toBe(true)
    expect(lay.shelf).not.toBeNull()
    expect(lay.nodes[3].y).toBeGreaterThan(lay.nodes[5].y)
    expect(col(lay.nodes[4].x)).toBeGreaterThan(col(lay.nodes[2].x))
  })

  it('uses dragged positions', () => {
    const w = worldWithBoards(3)
    const lay = layoutWorld(w, { 2: { x: 500, y: 600 } })
    expect(lay.nodes[2]).toMatchObject({ x: 500, y: 600, placed: 'manual' })
  })

  it('dims boards unreachable from the start through exits and passages', () => {
    let w = start(worldWithBoards(5), 1)
    w = link(w, 1, EXIT_EAST, 2, false)
    w = passage(w, 2, 10, 10, 3)
    const r = reachableBoards(w)
    expect(r).toEqual([true, true, true, true, false])
    expect(layoutWorld(w).nodes[4].reachable).toBe(false)
  })
})

describe('edges', () => {
  it('classifies two-way, one-way and dangling exits', () => {
    let w = worldWithBoards(4)
    w = link(w, 1, EXIT_EAST, 2)
    w = link(w, 2, EXIT_SOUTH, 3, false)
    w = { ...w, boards: w.boards.map((b, i) => (i === 3 ? { ...b, info: { ...b.info, exits: [0, 9, 0, 0] } } : b)) }
    expect(exitEdges(w)).toEqual([
      { from: 1, dir: EXIT_EAST, to: 2, kind: 'two-way' },
      { from: 2, dir: EXIT_SOUTH, to: 3, kind: 'one-way' },
      { from: 3, dir: EXIT_SOUTH, to: 9, kind: 'dangling' },
    ])
  })

  it('finds where passages arrive (same colour, last in column-major order)', () => {
    let w = worldWithBoards(3)
    w = passage(w, 1, 5, 5, 2, 0x1f)
    w = passage(w, 2, 40, 3, 1, 0x1f)
    w = passage(w, 2, 10, 20, 1, 0x1f)
    w = passage(w, 2, 50, 1, 1, 0x2f)
    const edges = passageEdges(w)
    const fromOne = edges.find((e) => e.from === 1)
    expect(fromOne).toMatchObject({ to: 2, colour: 0x1f, arrive: { x: 40, y: 3 } })
    const blue = edges.find((e) => e.from === 2 && e.colour === 0x2f)
    expect(blue?.arrive).toBeNull()
  })
})

describe('geometry', () => {
  it('finds neighbours in a direction and nodes under a point', () => {
    let w = start(worldWithBoards(4), 1)
    w = link(w, 1, EXIT_EAST, 2)
    w = link(w, 1, EXIT_SOUTH, 3)
    const { nodes } = layoutWorld(w)
    expect(nearestInDirection(nodes, 1, EXIT_EAST)).toBe(2)
    expect(nearestInDirection(nodes, 1, EXIT_SOUTH)).toBe(3)
    expect(nearestInDirection(nodes, 1, EXIT_WEST)).toBe(0)
    expect(adjacentInDirection(nodes, 3, EXIT_EAST)).toBeNull()
    expect(adjacentInDirection(nodes, 1, EXIT_EAST)).toBe(2)
    expect(nodeAt(nodes, { x: nodes[2].x + 10, y: nodes[2].y + 10 })).toBe(2)
    expect(nodeAt(nodes, { x: -100, y: -100 })).toBeNull()
    expect(isAligned(EXIT_EAST, nodes[1], nodes[2])).toBe(true)
    expect(isAligned(EXIT_NORTH, nodes[1], nodes[2])).toBe(false)
  })

  it('fits the bounds into the viewport within 25–100%', () => {
    const v = fitView({ x: 0, y: 0, w: NODE_W * 10, h: 400 }, 900, 600)
    expect(v.zoom).toBeLessThan(1)
    expect(v.zoom).toBeGreaterThanOrEqual(0.25)
    expect(fitView({ x: 0, y: 0, w: 100, h: 100 }, 900, 600).zoom).toBe(1)
  })
})
