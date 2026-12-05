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
