import { describe, expect, it } from 'vitest'
import type { Board, World } from '../../core/model'
import { BOARD_TILES, EXIT_EAST, EXIT_NORTH, EXIT_SOUTH, EXIT_WEST } from '../../core/model'
import { E } from '../../core/elements'
import { placeElement, setExit, setStatCode, updateStat } from '../../core/ops'
import { rectSelection } from '../../state/slices/editor'
import { worldWithBoards, withStat, withTile } from '../../state/testUtils'
import type { UiDiagnostic } from '../../state/types'
import { blockedEntries, entryBlocked, exitChip } from './exits'
import {
  blinkCellIndices,
  blinkRayCells,
  colouredEmpties,
  handleAtPoint,
  invalidCells,
  isRectangularSelection,
  maskOutline,
  objectNameLabels,
  passageLabels,
  problemMarkers,
  selectionHandles,
  statMarkers,
  underMarkers,
  visibleLabels,
} from './overlayModel'

function withBoard(world: World, i: number, fn: (b: Board) => Board): World {
  const boards = world.boards.slice()
  boards[i] = fn(boards[i])
  return { ...world, boards }
}

function diag(p: Partial<UiDiagnostic> & Pick<UiDiagnostic, 'level' | 'location'>): UiDiagnostic {
  return { rule: 'X', severity: 'warn', message: '', explanation: '', id: Math.random().toString(36), title: 't', fixes: [], ...p }
}

describe('markers (§5.3)', () => {
  it('stat markers skip the player; under markers need a non-default Under', () => {
    let w = worldWithBoards(2)
    w = withBoard(w, 1, (b) => placeElement(placeElement(b, 5, 5, E.LION, 0x0c, { exactColor: true }).board, 6, 5, E.WATER, 0x19, { exactColor: true }).board)
    w = withBoard(w, 1, (b) => placeElement(b, 6, 5, E.OBJECT, 0x0f, { exactColor: true }).board)
    const b = w.boards[1]
    expect(statMarkers(b).map((m) => [m.x, m.y, m.index])).toEqual([
      [5, 5, 1],
      [6, 5, 2],
    ])
    // The object stands on Water: Under = Water.
    expect(underMarkers(b)).toEqual([{ x: 6, y: 5, fg: 0x09 }])
  })

  it('coloured empties exclude $00 and $0F', () => {
    let w = withTile(worldWithBoards(2), 1, 3, 3, E.EMPTY, 0x1e)
    w = withTile(w, 1, 4, 3, E.EMPTY, 0x0f)
    expect(colouredEmpties(w.boards[1])).toEqual([{ x: 3, y: 3, colour: 0x1e }])
  })

  it('invalid cells: unknown elements, stat elements without a stat, stacked stats', () => {
    let w = withTile(worldWithBoards(2), 1, 2, 2, 60, 0x0f)
    w = withTile(w, 1, 3, 2, E.LION, 0x0c)
    w = withStat(w, 1, { x: 9, y: 9 })
    w = withStat(w, 1, { x: 9, y: 9 })
    w = withTile(w, 1, 9, 9, E.LION, 0x0c)
    const cells = invalidCells(w.boards[1])
    expect(cells).toContainEqual({ x: 2, y: 2 })
    expect(cells).toContainEqual({ x: 3, y: 2 })
    expect(cells).toContainEqual({ x: 9, y: 9 })
    expect(invalidCells(worldWithBoards(2).boards[1])).toEqual([])
  })

  it('problem markers keep the worst level per cell and locate by stat', () => {
    let w = worldWithBoards(2)
    w = withBoard(w, 1, (b) => placeElement(b, 7, 7, E.LION, 0x0c, { exactColor: true }).board)
    const b = w.boards[1]
    const ds = [
      diag({ level: 'warning', location: { board: 1, x: 3, y: 3 } }),
      diag({ level: 'blocker', location: { board: 1, x: 3, y: 3 } }),
      diag({ level: 'error', location: { board: 1, stat: 1 } }),
      diag({ level: 'info', location: { board: 1, x: 4, y: 4 } }),
    ]
    expect(problemMarkers(ds, b)).toEqual([
      { x: 3, y: 3, level: 'blocker' },
      { x: 7, y: 7, level: 'error' },
    ])
    expect(problemMarkers(ds, b, [ds[1].id])).toContainEqual({ x: 3, y: 3, level: 'warning' })
  })

  it('finds blinking cells', () => {
    const cells = new Uint16Array(BOARD_TILES)
    cells[10] = 0x8e41
    expect(blinkCellIndices(cells)).toEqual([10])
  })
})

describe('labels (§5.3 N, P)', () => {
  it('names objects and passages, warning when no matching passage exists there (P-PASS-4)', () => {
    let w = worldWithBoards(3)
    w = withBoard(w, 1, (b) => {
      let nb = placeElement(b, 10, 10, E.OBJECT, 0x0f, { exactColor: true }).board
      nb = setStatCode(nb, 1, '@guard\r')
      nb = placeElement(nb, 20, 10, E.PASSAGE, 0x1f, { exactColor: true }).board
      return updateStat(nb, 2, { p3: 2 })
    })
    expect(objectNameLabels(w.boards[1])).toEqual([{ x: 10, y: 10, text: '@guard' }])
    expect(passageLabels(w, 1)).toEqual([{ x: 20, y: 10, text: '→ 2', hoverText: '→ 2 · Board 2', warn: true }])
    w = withBoard(w, 2, (b) => placeElement(b, 5, 5, E.PASSAGE, 0x1f, { exactColor: true }).board)
    expect(passageLabels(w, 1)[0].warn).toBe(false)
  })

  it('collapses overlapping labels', () => {
    const labels = [
      { x: 1, y: 1, text: 'a' },
      { x: 2, y: 1, text: 'b' },
      { x: 9, y: 1, text: 'c' },
    ]
    const shown = visibleLabels(labels, (l) => ({ x: l.x * 10, y: 0, w: 15, h: 5 }))
    expect(shown.map((l) => l.text)).toEqual(['a', 'c'])
  })
})

describe('marching ants outline', () => {
  it('outlines a rectangle with four merged runs', () => {
    const sel = rectSelection({ x: 2, y: 3 }, { x: 4, y: 4 })
    const segs = maskOutline(sel.mask, 60, 25)
    expect(segs).toHaveLength(4)
    expect(segs).toContainEqual({ x1: 1, y1: 2, x2: 4, y2: 2, side: 1 })
    expect(segs).toContainEqual({ x1: 1, y1: 4, x2: 4, y2: 4, side: -1 })
    expect(segs).toContainEqual({ x1: 1, y1: 2, x2: 1, y2: 4, side: 1 })
    expect(segs).toContainEqual({ x1: 4, y1: 2, x2: 4, y2: 4, side: -1 })
  })

  it('outlines a float mask at its board position', () => {
    const mask = Uint8Array.of(1, 0, 1, 1)
    const segs = maskOutline(mask, 2, 2, 10, 5)
    // L-shape: 6 boundary runs.
    expect(segs).toHaveLength(6)
    expect(segs.every((s) => s.x1 >= 9 && s.x2 <= 11 && s.y1 >= 4 && s.y2 <= 6)).toBe(true)
  })

  it('places 8 handles on a rectangular selection and hit-tests them', () => {
    const sel = rectSelection({ x: 2, y: 3 }, { x: 4, y: 4 })
    expect(isRectangularSelection(sel)).toBe(true)
    const hs = selectionHandles(sel.bounds!)
    expect(hs.map((h) => h.id)).toEqual(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'])
    // Cell 16×28 CSS: the SE corner is at (4·16, 4·28).
    expect(handleAtPoint(sel.bounds!, 64 + 2, 112 - 3, 16, 28)).toBe('se')
    expect(handleAtPoint(sel.bounds!, 40, 90, 16, 28)).toBeUndefined()
  })
})

describe('exits (§5.2, P-EXIT)', () => {
  it('classifies two-way, one-way, missing and none', () => {
    let w = worldWithBoards(4)
    const set = (b: number, dir: number, t: number, rec = false): void => {
      const r = setExit(w, b, dir, t, { reciprocal: rec })
      if (r.ok) w = r.world
    }
    set(1, EXIT_NORTH, 2, true)
    set(1, EXIT_EAST, 3)
    w = withBoard(w, 1, (b) => ({ ...b, info: { ...b.info, exits: [2, 99, 0, 3] } }))
    expect(exitChip(w, 1, EXIT_NORTH)).toMatchObject({ state: 'twoWay', target: 2, title: 'Board 2' })
    expect(exitChip(w, 1, EXIT_EAST)).toMatchObject({ state: 'oneWay', back: 0, canMakeTwoWay: true })
    expect(exitChip(w, 1, EXIT_SOUTH)).toMatchObject({ state: 'missing', target: 99 })
    expect(exitChip(w, 1, EXIT_WEST).state).toBe('none')
  })

  it('finds entry cells a player would bounce from (P-EXIT-3)', () => {
    let w = worldWithBoards(3)
    const r = setExit(w, 1, EXIT_SOUTH, 2)
    if (r.ok) w = r.world
    // Board 2 is entered on its top row (north edge); its border is Normal walls.
    const b = blockedEntries(w, 2)
    expect(b.entered).toEqual([EXIT_NORTH])
    expect(b.cells).toHaveLength(60)
    expect(blockedEntries(w, 1).cells).toHaveLength(0)
    expect(entryBlocked(E.NORMAL)).toBe(true)
    expect(entryBlocked(E.EMPTY)).toBe(false)
    expect(entryBlocked(E.GEM)).toBe(false)
    expect(entryBlocked(E.PLAYER)).toBe(false)
  })
})

describe('blinkRayCells (§10.2, ELEMENTS.PAS ElementBlinkWallTick)', () => {
  function wallAt(stepX: number, stepY: number): World {
    let w = worldWithBoards(2)
    w = withTile(w, 1, 10, 10, E.BLINK_WALL, 0x0e)
    w = withStat(w, 1, { x: 10, y: 10, stepX, stepY, p1: 4, p2: 4 })
    return w
  }
  const xs = (cells: { x: number; y: number }[]): string => cells.map((c) => `${c.x},${c.y}`).join(' ')

  it('runs through Empty cells to the board edge', () => {
    const b = wallAt(1, 0).boards[1]
    const cells = blinkRayCells(b, 10, 10)
    expect(cells[0]).toEqual({ x: 11, y: 10 })
    expect(cells.at(-1)).toEqual({ x: 59, y: 10 }) // the default border wall at x = 60 stops it
    expect(cells).toHaveLength(49)
  })

  it('goes north/south too and stops at non-destructible tiles', () => {
    let w = wallAt(0, -1)
    w = withTile(w, 1, 10, 6, E.NORMAL, 0x0e)
    expect(xs(blinkRayCells(w.boards[1], 10, 10))).toBe('10,9 10,8 10,7')
  })

  it('destroys destructibles (statless, or a stat over Empty) but stops at one whose Under is not Empty', () => {
    let w = wallAt(1, 0)
    w = withTile(w, 1, 12, 10, E.GEM, 0x0b)
    w = withTile(w, 1, 14, 10, E.LION, 0x0c)
    w = withStat(w, 1, { x: 14, y: 10 })
    w = withTile(w, 1, 16, 10, E.LION, 0x0c)
    w = withStat(w, 1, { x: 16, y: 10, underElement: E.FAKE, underColor: 0x0e })
    expect(xs(blinkRayCells(w.boards[1], 10, 10))).toBe('11,10 12,10 13,10 14,10 15,10')
  })

  /** The player (stat 0) moved to (x, y) on board 1, its old tile emptied. */
  function playerAt(w: World, x: number, y: number, under: number = E.EMPTY): World {
    const p = w.boards[1].stats[0]
    let out = withTile(w, 1, p.x, p.y, E.EMPTY, 0x00)
    out = withTile(out, 1, x, y, E.PLAYER, 0x1f)
    return withBoard(out, 1, (b) => ({ ...b, stats: [{ ...b.stats[0], x, y, underElement: under }, ...b.stats.slice(1)] }))
  }

  it('pushes the player aside and goes on (MoveStat to an Empty cell beside it, L838-847)', () => {
    // EW ray: the player at (7,10) steps up to the Empty (7,9); its Under (Empty) takes the ray, which runs to the west border.
    const w = playerAt(wallAt(-1, 0), 7, 10)
    expect(xs(blinkRayCells(w.boards[1], 10, 10))).toBe('9,10 8,10 7,10 6,10 5,10 4,10 3,10 2,10')
    // Above blocked, below Empty: still pushed aside.
    expect(blinkRayCells(withTile(w, 1, 7, 9, E.NORMAL, 0x0e).boards[1], 10, 10)).toHaveLength(8)
  })

  it('moves the player right on an NS ray even when only its left is Empty (the engine bug), and goes on', () => {
    let w = playerAt(wallAt(0, -1), 10, 7)
    w = withTile(w, 1, 11, 7, E.NORMAL, 0x0e)
    expect(xs(blinkRayCells(w.boards[1], 10, 10))).toBe('10,9 10,8 10,7 10,6 10,5 10,4 10,3 10,2')
  })

  it('stops at a boxed-in player (zapped), and at a player whose Under is not Empty', () => {
    let boxed = playerAt(wallAt(-1, 0), 7, 10)
    boxed = withTile(boxed, 1, 7, 9, E.NORMAL, 0x0e)
    boxed = withTile(boxed, 1, 7, 11, E.SOLID, 0x0e)
    expect(xs(blinkRayCells(boxed.boards[1], 10, 10))).toBe('9,10 8,10')
    let ns = playerAt(wallAt(0, 1), 10, 13)
    ns = withTile(ns, 1, 9, 13, E.NORMAL, 0x0e)
    ns = withTile(ns, 1, 11, 13, E.NORMAL, 0x0e)
    expect(xs(blinkRayCells(ns.boards[1], 10, 10))).toBe('10,11 10,12')
    // Pushed aside, but it stood on a Fake wall: the Fake wall stays and stops the ray.
    const onFake = playerAt(wallAt(-1, 0), 7, 10, E.FAKE)
    expect(xs(blinkRayCells(onFake.boards[1], 10, 10))).toBe('9,10 8,10')
  })

  it('goes through a boxed-in player with Re-enter when zapped (DamageStat sends it to the start)', () => {
    let w = playerAt(wallAt(-1, 0), 7, 10)
    w = withTile(w, 1, 7, 9, E.NORMAL, 0x0e)
    w = withTile(w, 1, 7, 11, E.NORMAL, 0x0e)
    w = withBoard(w, 1, (b) => ({ ...b, info: { ...b.info, reenterWhenZapped: 1 } }))
    expect(blinkRayCells(w.boards[1], 10, 10)).toHaveLength(8)
  })

  it('clears a statless player tile like any destructible', () => {
    const w = withTile(wallAt(1, 0), 1, 13, 10, E.PLAYER, 0x1f) // stat 0 stays at (30,12)
    expect(blinkRayCells(w.boards[1], 10, 10)).toHaveLength(49)
  })

  it('draws nothing for a zero step or a non-wall cell', () => {
    const w = wallAt(-1, 0)
    expect(blinkRayCells(wallAt(0, 0).boards[1], 10, 10)).toEqual([])
    expect(blinkRayCells(w.boards[1], 11, 10)).toEqual([])
  })

  it('treats the run of the wall’s own rays next to it as part of the ray; other rays stop it', () => {
    let w = wallAt(1, 0)
    w = withTile(w, 1, 11, 10, E.BLINK_RAY_EW, 0x0e)
    w = withTile(w, 1, 12, 10, E.BLINK_RAY_EW, 0x0e)
    w = withTile(w, 1, 14, 10, E.BLINK_RAY_EW, 0x0c)
    expect(xs(blinkRayCells(w.boards[1], 10, 10))).toBe('11,10 12,10 13,10')
    // A ray of the wall's colour further out (not in the run next to the wall) is not cleared: it stops the ray.
    let far = wallAt(1, 0)
    far = withTile(far, 1, 13, 10, E.BLINK_RAY_EW, 0x0e)
    expect(xs(blinkRayCells(far.boards[1], 10, 10))).toBe('11,10 12,10')
  })
})
