/**
 * Adversarial verification of the ops package against literal ports of the
 * Pascal routines (GAME.PAS BoardOpen / RemoveStat / GetStatIdAt /
 * BoardPrepareTileForPlacement / MoveStat, EDITOR.PAS EditorFloodFill and
 * EditorPlaceTile), plus edge cases the package tests did not cover.
 *
 * The ports below are deliberately naive: they keep a 62x27 tile grid with the
 * board-edge ring, give every stat a `Data` pointer object exactly as
 * BoardOpen does (a bound stat receives the pointer of the stat it binds to),
 * and run the routines statement for statement. The model results are then
 * compared on what the engine can observe.
 */

import { describe, expect, it } from 'vitest'
import { BOARD_HEIGHT, BOARD_WIDTH, MAX_STAT, tileIndex } from '../model'
import type { Board, Stat } from '../model'
import { E, elementUsesStat, getElement } from '../elements'
import { createBoard, createWorld } from '../create'
import { makeRng } from '../format/testUtils'
import type { Rng } from '../format/testUtils'
import { addBoard, deleteBoard, importBoard, moveBoard, setExit } from './boards'
import { codeOwner } from './binds'
import { checkInvariants } from './invariants'
import { movePlayer } from './player'
import { copyRegion, pasteClip } from './region'
import { bindStats, moveStat, removeStat, setStatCode, statTemplate, unbindStat } from './stats'
import { typeText } from './text'
import { floodFill, placeElement } from './tiles'
import { setFlags, setWorldName } from './world'
import { boardWithStats, loadDemo, openBoard, stat, tileAt, withStat, withTile } from './testUtils'

// ---------------------------------------------------------------------------
// A literal engine port
// ---------------------------------------------------------------------------

interface Data {
  readonly code: string
}

interface EStat {
  x: number
  y: number
  follower: number
  leader: number
  underElement: number
  underColor: number
  /** Board.Stats[i].Data; null = nil / junk with DataLen 0. */
  data: Data | null
  dataLen: number
  p3: number
}

class Engine {
  /** Tiles[0..61][0..26]: element and colour. */
  readonly el: number[][] = []
  readonly co: number[][] = []
  readonly stats: EStat[] = []

  /** BoardOpen (tiles + stats; GAME.PAS L216-264). */
  constructor(board: Board) {
    for (let x = 0; x <= BOARD_WIDTH + 1; x++) {
      this.el.push(new Array<number>(BOARD_HEIGHT + 2).fill(E.BOARD_EDGE))
      this.co.push(new Array<number>(BOARD_HEIGHT + 2).fill(0))
    }
    for (let y = 1; y <= BOARD_HEIGHT; y++) {
      for (let x = 1; x <= BOARD_WIDTH; x++) {
        const i = tileIndex(x, y)
        ;(this.el[x] as number[])[y] = board.elements[i] as number
        ;(this.co[x] as number[])[y] = board.colors[i] as number
      }
    }
    board.stats.forEach((s, ix) => {
      const e: EStat = {
        x: s.x,
        y: s.y,
        follower: s.follower,
        leader: s.leader,
        underElement: s.underElement,
        underColor: s.underColor,
        data: null,
        dataLen: 0,
        p3: s.p3,
      }
      if (s.bindIndex > 0) {
        // DataLen < 0: Data := Stats[-DataLen].Data; DataLen := Stats[-DataLen].DataLen
        const k = s.bindIndex
        if (k >= ix) throw new Error('test boards only use backward binds')
        const t = this.stats[k] as EStat
        e.data = t.data
        e.dataLen = t.dataLen
      } else if (s.code.length > 0) {
        e.data = { code: s.code }
        e.dataLen = s.code.length
      }
      this.stats.push(e)
    })
  }

  get statCount(): number {
    return this.stats.length - 1
  }

  /** GAME.PAS RemoveStat (L927-969). */
  removeStat(statId: number): void {
    const s = this.stats[statId] as EStat
    ;(this.el[s.x] as number[])[s.y] = s.underElement
    ;(this.co[s.x] as number[])[s.y] = s.underColor
    for (let i = 1; i <= this.statCount; i++) {
      const t = this.stats[i] as EStat
      if (t.follower >= statId) t.follower = t.follower === statId ? -1 : t.follower - 1
      if (t.leader >= statId) t.leader = t.leader === statId ? -1 : t.leader - 1
    }
    this.stats.splice(statId, 1)
  }

  /** GAME.PAS GetStatIdAt (L971-983). */
  getStatIdAt(x: number, y: number): number {
    for (let i = 0; i <= this.statCount; i++) {
      const s = this.stats[i] as EStat
      if (s.x === x && s.y === y) return i
    }
    return -1
  }

  /** GAME.PAS BoardPrepareTileForPlacement (L985-1004). */
  prepare(x: number, y: number): boolean {
    const id = this.getStatIdAt(x, y)
    if (id > 0) {
      this.removeStat(id)
      return true
    }
    if (id < 0) {
      if (!getElement((this.el[x] as number[])[y] as number).placeableOnTop) (this.el[x] as number[])[y] = E.EMPTY
      return true
    }
    return false
  }

  /** GAME.PAS AddStat (L898-925) with StatTemplateDefault-like fields (links -1, no data). */
  addStat(tx: number, ty: number, element: number, color: number, p3: number): void {
    if (this.statCount >= MAX_STAT) return
    const ue = (this.el[tx] as number[])[ty] as number
    const uc = (this.co[tx] as number[])[ty] as number
    this.stats.push({ x: tx, y: ty, follower: -1, leader: -1, underElement: ue, underColor: uc, data: null, dataLen: 0, p3 })
    ;(this.co[tx] as number[])[ty] = getElement(ue).placeableOnTop ? (color & 0x0f) + (uc & 0x70) : color
    ;(this.el[tx] as number[])[ty] = element
  }

  /** GAME.PAS MoveStat (L1006-1032), data part. */
  moveStat(statId: number, nx: number, ny: number): void {
    const s = this.stats[statId] as EStat
    const iUnderE = s.underElement
    const iUnderC = s.underColor
    s.underElement = (this.el[nx] as number[])[ny] as number
    s.underColor = (this.co[nx] as number[])[ny] as number
    const curE = (this.el[s.x] as number[])[s.y] as number
    const curC = (this.co[s.x] as number[])[s.y] as number
    if (curE === E.PLAYER) (this.co[nx] as number[])[ny] = curC
    else if ((this.el[nx] as number[])[ny] === E.EMPTY) (this.co[nx] as number[])[ny] = curC & 0x0f
    else (this.co[nx] as number[])[ny] = (curC & 0x0f) + (((this.co[nx] as number[])[ny] as number) & 0x70)
    ;(this.el[nx] as number[])[ny] = curE
    ;(this.el[s.x] as number[])[s.y] = iUnderE
    ;(this.co[s.x] as number[])[s.y] = iUnderC
    s.x = nx
    s.y = ny
  }

  /**
   * EDITOR.PAS EditorLoop F1/F2/F3 branch for element `e` with menu colour
   * `color` (already editorPlacementColor'd); P3 seeded as the model does
   * (only the fields the comparison looks at matter here).
   */
  menuPlace(x: number, y: number, e: number, color: number, p3: number): void {
    if (e === E.PLAYER) {
      if (this.prepare(x, y)) this.moveStat(0, x, y)
    } else if (getElement(e).cycle === -1) {
      if (this.prepare(x, y)) {
        ;(this.el[x] as number[])[y] = e
        ;(this.co[x] as number[])[y] = color
      }
    } else if (this.statCount < MAX_STAT) {
      if (this.prepare(x, y)) this.addStat(x, y, e, color, p3)
    }
  }

  /** EDITOR.PAS EditorPlaceTile, pattern branch (`Element := pattern; Color := cursorColor`). */
  placePattern(x: number, y: number, element: number, color: number): void {
    if (this.prepare(x, y)) {
      ;(this.el[x] as number[])[y] = element
      ;(this.co[x] as number[])[y] = color
    }
  }

  /**
   * EDITOR.PAS EditorFloodFill (L588-616) with an unbounded queue (ZZT's byte
   * ring is a documented deviation) and pattern placement.
   */
  floodFill(x: number, y: number, element: number, color: number): void {
    const fromE = (this.el[x] as number[])[y] as number
    const fromC = (this.co[x] as number[])[y] as number
    const xs: number[] = []
    const ys: number[] = []
    let toFill = 1
    let filled = 0
    while (toFill !== filled) {
      const beforeE = (this.el[x] as number[])[y]
      const beforeC = (this.co[x] as number[])[y]
      this.placePattern(x, y, element, color)
      if ((this.el[x] as number[])[y] !== beforeE || (this.co[x] as number[])[y] !== beforeC) {
        for (const [dx, dy] of [
          [0, -1],
          [0, 1],
          [-1, 0],
          [1, 0],
        ] as const) {
          const nx = x + dx
          const ny = y + dy
          const ne = (this.el[nx] as number[])[ny]
          const nc = (this.co[nx] as number[])[ny]
          if (ne === fromE && (fromE === 0 || nc === fromC)) {
            xs[toFill] = nx
            ys[toFill] = ny
            toFill++
          }
        }
      }
      filled++
      x = xs[filled] as number
      y = ys[filled] as number
    }
  }
}

/** The engine-observable state of a model board, aligned with an Engine. */
function expectSameAsEngine(board: Board, eng: Engine, context: string): void {
  for (let y = 1; y <= BOARD_HEIGHT; y++) {
    for (let x = 1; x <= BOARD_WIDTH; x++) {
      const t = tileAt(board, x, y)
      const ee = (eng.el[x] as number[])[y]
      const ec = (eng.co[x] as number[])[y]
      if (t.element !== ee || t.color !== ec) {
        throw new Error(`${context}: tile (${x},${y}) model ${t.element}/${t.color} engine ${ee}/${ec}`)
      }
    }
  }
  expect(board.stats.length, context).toBe(eng.stats.length)
  board.stats.forEach((s, i) => {
    const e = eng.stats[i] as EStat
    expect(
      { x: s.x, y: s.y, follower: s.follower, leader: s.leader, under: [s.underElement, s.underColor], p3: s.p3 },
      `${context}: stat ${i}`,
    ).toEqual({ x: e.x, y: e.y, follower: e.follower, leader: e.leader, under: [e.underElement, e.underColor], p3: e.p3 })
    // The code the stat runs.
    const owner = codeOwner(board.stats, i)
    const code = owner >= 0 ? (board.stats[owner] as Stat).code : ''
    expect(code, `${context}: code of stat ${i}`).toBe(e.data?.code ?? '')
  })
  // Sharing: two stats with code share the engine pointer iff they share a model owner.
  for (let i = 1; i < board.stats.length; i++) {
    for (let j = i + 1; j < board.stats.length; j++) {
      const di = (eng.stats[i] as EStat).data
      const dj = (eng.stats[j] as EStat).data
      if (di === null || dj === null || di.code === '' || dj.code === '') continue
      expect(codeOwner(board.stats, i) === codeOwner(board.stats, j), `${context}: sharing ${i}/${j}`).toBe(di === dj)
    }
  }
}

/** A random board with objects, centipede links (incl. transient -2 and out-of-range), binds and chains. */
function randomStatBoard(r: Rng, n: number): Board {
  let b = openBoard(r.int(1, 60), r.int(1, 25))
  const used = new Set<number>([tileIndex(b.stats[0]?.x ?? 1, b.stats[0]?.y ?? 1)])
  for (let i = 1; i < n; i++) {
    let x = 1
    let y = 1
    do {
      x = r.int(1, 60)
      y = r.int(1, 25)
    } while (used.has(tileIndex(x, y)))
    used.add(tileIndex(x, y))
    const link = (): number => (r.chance(0.5) ? r.int(1, n + 2) : r.pick([-1, -1, -2]))
    const bind = i > 1 && r.chance(0.45) ? r.int(1, i - 1) : 0
    const under = r.chance(0.2) ? { underElement: E.WATER, underColor: 0xf9 } : { underElement: E.EMPTY, underColor: r.int(0, 255) }
    b = withStat(b, x, y, r.pick([E.OBJECT, E.CENTIPEDE_SEGMENT, E.CENTIPEDE_HEAD, E.PASSAGE]), r.int(0, 255), {
      follower: link(),
      leader: link(),
      code: bind > 0 ? '' : r.chance(0.7) ? `@o${i}\r#end\r` : '',
      bindIndex: bind,
      p3: r.int(0, 255),
      ...under,
    })
  }
  return b
}

describe('removeStat agrees with a literal RemoveStat port (pointer-shared code, links)', () => {
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))('random board, seed %i', (seed) => {
    const r = makeRng(seed * 7919)
    let board = randomStatBoard(r, r.int(2, 25))
    const eng = new Engine(board)
    for (let step = 0; step < 8 && board.stats.length > 1; step++) {
      const id = r.int(1, board.stats.length - 1)
      board = removeStat(board, id).board
      eng.removeStat(id)
      expectSameAsEngine(board, eng, `seed ${seed} step ${step} remove ${id}`)
    }
  })
})

describe('floodFill zzt agrees with a literal EditorFloodFill port (pattern placement)', () => {
  it.each(Array.from({ length: 60 }, (_, i) => i + 1))('random board, seed %i', (seed) => {
    const r = makeRng(seed * 104729)
    // Small palette so that regions are large and mixed; some stats to be removed.
    let board = randomStatBoard(r, r.int(1, 12))
    const palette: Array<[number, number]> = [
      [E.EMPTY, 0],
      [E.EMPTY, 0x0e],
      [E.NORMAL, 0x0e],
      [E.NORMAL, 0x0f],
      [E.WATER, 0xf9],
      [E.FAKE, 0x0e],
      [E.SOLID, 0x0e],
    ]
    for (let y = 1; y <= 25; y++) {
      for (let x = 1; x <= 60; x++) {
        const i = tileIndex(x, y)
        if (elementUsesStat(board.elements[i] as number)) continue
        const [e, c] = r.pick(palette)
        board = withTile(board, x, y, e, c)
      }
    }
    const eng = new Engine(board)
    const [x, y] = [r.int(1, 60), r.int(1, 25)]
    const [fe, fc] = r.pick([[E.EMPTY, 0x0e], [E.NORMAL, 0x0e], [E.BREAKABLE, 0x0c], [E.SOLID, 0x0f], [E.LINE, 0x0a]] as const)
    const out = floodFill(board, x, y, fe, fc, 'zzt', { exactColor: true }).board
    eng.floodFill(x, y, fe, fc)
    expectSameAsEngine(out, eng, `seed ${seed} fill (${x},${y}) with ${fe}/${fc}`)
  })
})

// ---------------------------------------------------------------------------
// Placement rules
// ---------------------------------------------------------------------------

describe('placeElement edge cases', () => {
  it("Empty is placed with the chosen colour, as EditorPlaceTile's pattern slot writes it (not Empty's def colour $70)", () => {
    const b = withTile(openBoard(), 5, 5, E.NORMAL, 0x0f)
    expect(tileAt(placeElement(b, 5, 5, E.EMPTY, 0x0e).board, 5, 5)).toEqual({ element: E.EMPTY, color: 0x0e })
  })

  it('a copied player stat (Enter on the player, then place) makes a clone with AddStat, it does not move stat 0', () => {
    const b = openBoard(30, 12)
    const tpl = statTemplate(b, 0)
    const { board, report } = placeElement(b, 10, 10, E.PLAYER, 0x1f, { template: tpl })
    expect(board.stats).toHaveLength(2)
    expect(board.stats[0]).toMatchObject({ x: 30, y: 12 })
    expect(board.stats[1]).toMatchObject({ x: 10, y: 10, cycle: 1 })
    expect(tileAt(board, 10, 10)).toEqual({ element: E.PLAYER, color: 0x1f })
    expect(report.addedStats).toEqual([1])
    expect(checkInvariants(board)).toEqual([])
    // Without a template the Player element is still F1 Z: stat 0 moves.
    const moved = placeElement(b, 10, 10, E.PLAYER, 0x1f).board
    expect(moved.stats).toHaveLength(1)
    expect(moved.stats[0]).toMatchObject({ x: 10, y: 10 })
  })

  it('a stat element on a full board is refused even where it would replace a stat (EditorPrepareModifyStatAtCursor)', () => {
    const b = boardWithStats(MAX_STAT + 1)
    const { board, report } = placeElement(b, 1, 1, E.LION, 0x0c)
    expect(board).toBe(b)
    expect(report.refused.map((f) => f.reason)).toEqual(['stat-limit'])
    // A statless element on that stat is fine and frees a slot.
    const r2 = placeElement(b, 1, 1, E.NORMAL, 0x0e)
    expect(r2.board.stats).toHaveLength(MAX_STAT)
    expect(r2.report.removedStats.map((s) => s.index)).toEqual([1])
  })

  it('a stat can be removed at the highest index (150) of a full board', () => {
    const b = boardWithStats(MAX_STAT + 1)
    const { board } = removeStat(b, MAX_STAT)
    expect(board.stats).toHaveLength(MAX_STAT)
    expect(checkInvariants(board)).toEqual([])
  })
})

describe('code and binds', () => {
  it('bindStats refuses the player on either side (DataLen = -0 cannot express a bind to stat 0)', () => {
    const b = withStat(openBoard(), 2, 2, E.OBJECT, 0x0e, { code: '@a\r' })
    expect(() => bindStats(b, 0, 1)).toThrow(RangeError)
    expect(() => bindStats(b, 1, 0)).toThrow(RangeError)
  })

  it('setStatCode on a bound member changes the code of the whole group; unbind then isolates it', () => {
    let b = withStat(openBoard(), 2, 2, E.OBJECT, 0x0e, { code: '@a\r' })
    b = withStat(b, 3, 2, E.OBJECT, 0x0e, { bindIndex: 1 })
    b = withStat(b, 4, 2, E.OBJECT, 0x0e, { bindIndex: 2 })
    b = setStatCode(b, 3, '@b\r')
    expect(b.stats.map((s) => [s.code, s.bindIndex])).toEqual([
      ['', 0],
      ['@b\r', 0],
      ['', 1],
      ['', 2],
    ])
    b = unbindStat(b, 2)
    expect(b.stats.map((s) => [s.code, s.bindIndex])).toEqual([
      ['', 0],
      ['@b\r', 0],
      ['@b\r', 0],
      ['', 1],
    ])
    expect(checkInvariants(b)).toEqual([])
  })
})

describe('player and text', () => {
  it('movePlayer onto a stacked pair removes only the lowest stat (GetStatIdAt) and stacks on the other', () => {
    let b = withStat(openBoard(), 5, 5, E.OBJECT, 0x0e)
    b = { ...b, stats: [...b.stats, stat(5, 5)] }
    const eng = new Engine(b)
    const out = movePlayer(b, 5, 5).board
    expect(eng.prepare(5, 5)).toBe(true)
    expect(out.stats).toHaveLength(2)
    expect(out.stats[0]).toMatchObject({ x: 5, y: 5 })
  })

  it('typeText with an empty string returns the same board, even off the board', () => {
    const b = openBoard()
    expect(typeText(b, 5, 5, '', E.TEXT_WHITE).board).toBe(b)
    const off = typeText(b, 0, 5, '', E.TEXT_WHITE)
    expect(off.board).toBe(b)
    expect(off.report.refused).toEqual([])
  })

  it('typeText writing into column 60 and beyond keeps only what fits', () => {
    const { board, report } = typeText(openBoard(), 59, 3, 'ABCD', E.TEXT_BLUE)
    expect(tileAt(board, 59, 3)).toEqual({ element: E.TEXT_BLUE, color: 0x41 })
    expect(tileAt(board, 60, 3)).toEqual({ element: E.TEXT_BLUE, color: 0x42 })
    expect([report.written, report.dropped]).toEqual([2, 2])
  })
})

describe('regions on a full board', () => {
  it('an in-place paste of a region of a 151-stat board fits exactly (each pasted stat replaces one)', () => {
    const b = boardWithStats(MAX_STAT + 1)
    const clip = copyRegion(b, { x: 1, y: 1, w: 60, h: 3 })
    const { board, report } = pasteClip(b, clip, 1, 1)
    expect(report.refused).toEqual([])
    expect(report.statsShort).toBe(0)
    expect(board.stats).toHaveLength(MAX_STAT + 1)
    expect(checkInvariants(board)).toEqual([])
  })

  it('every DEMO.ZZT board pasted onto a blank board keeps its code and links the engine sees', () => {
    for (const src of loadDemo().boards) {
      if (src.parseError !== undefined) continue
      const clip = copyRegion(src, { x: 1, y: 1, w: 60, h: 25 })
      const p = src.stats[0] as Stat
      // The target's player stands where the source's does (a player cell is never pasted over).
      const out = pasteClip(openBoard(p.x, p.y), clip, 1, 1).board
      // Stats keep their order (minus the player) and run the same code.
      const srcStats = src.stats.slice(1)
      const outStats = out.stats.slice(1)
      expect(outStats).toHaveLength(srcStats.length)
      outStats.forEach((s, k) => {
        const o = srcStats[k] as Stat
        expect([s.x, s.y, s.p1, s.p2, s.p3, s.cycle]).toEqual([o.x, o.y, o.p1, o.p2, o.p3, o.cycle])
        const so = codeOwner(src.stats, k + 1)
        const oo = codeOwner(out.stats, k + 1)
        expect(oo >= 0 ? out.stats[oo]?.code : '').toBe(so >= 0 ? src.stats[so]?.code : '')
      })
    }
  })
})

// ---------------------------------------------------------------------------
// Boards and world
// ---------------------------------------------------------------------------

describe('board references', () => {
  function world4() {
    let w = createWorld()
    for (let i = 0; i < 4; i++) {
      const r = addBoard(w)
      if (!r.ok) throw new Error(r.error)
      w = r.world
    }
    return w
  }

  it('out-of-range references stay out of range through insert, delete and move', () => {
    let w = world4() // boards 0..4
    const e = setExit(w, 1, 0, 4)
    if (!e.ok) throw new Error(e.error)
    w = e.world
    const b1 = w.boards[1] as Board
    w = { ...w, boards: w.boards.map((b, i) => (i === 1 ? { ...b1, info: { ...b1.info, exits: [4, 5, 9, 0] } } : b)) }
    const del = deleteBoard(w, 2)
    if (!del.ok) throw new Error(del.error)
    // 4 -> 3 (same board), 5 -> 4 and 9 -> 8: both still past the last board (3).
    expect(del.world.boards[1]?.info.exits).toEqual([3, 4, 8, 0])
    const mv = moveBoard(del.world, 1, 3)
    if (!mv.ok) throw new Error(mv.error)
    expect(mv.world.boards[3]?.info.exits).toEqual([2, 4, 8, 0])
  })

  it('deleting the starting board resets it to 0 and reports it', () => {
    const w0 = world4()
    const w = { ...w0, info: { ...w0.info, currentBoard: 3 } }
    const r = deleteBoard(w, 3)
    if (!r.ok) throw new Error(r.error)
    expect(r.world.info.currentBoard).toBe(0)
    expect(r.report.cleared.map((c) => c.kind)).toEqual(['startBoard'])
  })

  it('importBoard may replace the title screen (EditorTransferBoard imports into the current board)', () => {
    const w = world4()
    const brd = { ...createBoard('IMPORTED'), info: { ...createBoard().info, exits: [1, 2, 3, 4] } }
    const r = importBoard(w, 0, brd)
    if (!r.ok) throw new Error(r.error)
    expect(r.world.boards[0]?.title).toBe('IMPORTED')
    expect(r.world.boards[0]?.info.exits).toEqual([0, 0, 0, 0])
    expect(r.report.exitsCleared).toEqual([1, 2, 3, 4])
  })
})

describe('world header', () => {
  it('flags: 20 characters fit (OopWord is string[20]); 21 do not; a colon is a word character', () => {
    const w = createWorld()
    expect(setFlags(w, ['A'.repeat(20)]).ok).toBe(true)
    expect(setFlags(w, ['A'.repeat(21)]).ok).toBe(false)
    expect(setFlags(w, ['A:B']).ok).toBe(true)
  })

  it('name: lower case is upper-cased; spaces, dots and 9 characters are refused', () => {
    const w = createWorld()
    const ok = setWorldName(w, 'my-wld1')
    expect(ok.ok && ok.world.info.name).toBe('MY-WLD1')
    expect(setWorldName(w, 'MY WORLD').ok).toBe(false)
    expect(setWorldName(w, 'A.ZZT').ok).toBe(false)
    expect(setWorldName(w, 'ABCDEFGHI').ok).toBe(false)
  })
})

describe('F1-F3 placement and F1 Z agree with a literal EditorLoop port', () => {
  it.each(Array.from({ length: 30 }, (_, i) => i + 1))('random sequence, seed %i', (seed) => {
    const r = makeRng(seed * 31337)
    let board = randomStatBoard(r, r.int(1, 30))
    for (let k = 0; k < 300; k++) {
      const [x, y] = [r.int(1, 60), r.int(1, 25)]
      if (elementUsesStat(board.elements[tileIndex(x, y)] as number)) continue
      if (r.chance(0.3)) board = withTile(board, x, y, r.pick([E.WATER, E.FAKE, E.NORMAL, E.FOREST]), r.int(0, 255))
    }
    const eng = new Engine(board)
    const menu = [E.PLAYER, E.LION, E.OBJECT, E.PASSAGE, E.NORMAL, E.WATER, E.FAKE, E.GEM, E.SOLID, E.KEY, E.DOOR, E.PUSHER]
    for (let step = 0; step < 120; step++) {
      const [x, y] = [r.int(1, 60), r.int(1, 25)]
      const e = r.pick(menu)
      const chosen = r.int(9, 15)
      const res = placeElement(board, x, y, e, chosen)
      board = res.board
      const placedStat = board.stats.length > 0 && res.report.addedStats.length === 1 ? board.stats[board.stats.length - 1] : undefined
      eng.menuPlace(x, y, e, editorColor(e, chosen), placedStat?.p3 ?? 0)
      expectSameAsEngine(board, eng, `seed ${seed} step ${step}: place ${e} at (${x},${y})`)
    }
  })
})

function editorColor(e: number, chosen: number): number {
  const def = getElement(e).color
  if (def === 0xff) return chosen
  if (def === 0xfe) return (chosen * 0x10 - 0x71) & 0xff
  if (def === 0xfd) return ((chosen - 8) * 0x11 + 8) & 0xff
  return def
}

describe('a stat hidden under the player (player standing on a passage)', () => {
  /** The player at (10,5) on a passage (stat 1, P3 = 2) whose own Under is Empty $00: the state after BoardPassageTeleport. */
  function onPassage(): Board {
    let b = openBoard(10, 5)
    b = { ...b, stats: [{ ...(b.stats[0] as Stat), underElement: E.PASSAGE, underColor: 0x1f }, stat(10, 5, { p3: 2 })] }
    return withStat(b, 20, 5, E.OBJECT, 0x0e, { code: '@x\r' })
  }

  it('removeStat keeps the Player tile and gives stat 0 the passage Under', () => {
    const b = onPassage()
    const { board, report } = removeStat(b, 1)
    expect(tileAt(board, 10, 5)).toEqual({ element: E.PLAYER, color: 0x1f })
    expect(board.stats[0]).toMatchObject({ x: 10, y: 5, underElement: E.EMPTY, underColor: 0 })
    expect(report.removedStats).toMatchObject([{ index: 1, element: E.PASSAGE }])
    expect(checkInvariants(board)).toEqual([])
    // The player then walks off onto plain floor, not onto a stat-less passage.
    const moved = movePlayer(board, 11, 5).board
    expect(tileAt(moved, 10, 5)).toEqual({ element: E.EMPTY, color: 0 })
  })

  it('moveStat carries the passage tile away and leaves the player where it is', () => {
    const b = onPassage()
    const board = moveStat(b, 1, 15, 8)
    expect(tileAt(board, 10, 5)).toEqual({ element: E.PLAYER, color: 0x1f })
    expect(tileAt(board, 15, 8)).toEqual({ element: E.PASSAGE, color: 0x0f })
    expect(board.stats[0]).toMatchObject({ underElement: E.EMPTY, underColor: 0 })
    expect(board.stats[1]).toMatchObject({ x: 15, y: 8, underElement: E.EMPTY, underColor: 0 })
    expect(checkInvariants(board)).toEqual([])
  })
})
