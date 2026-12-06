import { afterEach, describe, expect, it } from 'vitest'
import { E, getElement } from '../../../core/elements'
import { statAt } from '../../../core/ops'
import { tileIndex } from '../../../core/model'
import { worldWithBoards, withStat, withTile } from '../../../state/testUtils'
import type { Brush } from '../../../state/types'
import { budgetLabel, budgetOf, changedCellCount, eraseAt, isSameAsBrush, placeBrush } from '../shared'
import { demoWorld, resetToolGlobals, setup } from './helpers'
import type { TestEnv } from './helpers'
import { rectSelection } from '../../../state/slices/editor'
import { commitRect } from '../tools/shapes'
import { eraseAtCursor } from '../keyboardDrawing'
import { placeSingle } from '../placementPrompt'

const solid: Brush = { element: E.SOLID, colour: 0x0e, source: 'palette' }
const lion: Brush = { element: E.LION, colour: 0x0c, source: 'palette', stat: { cycle: 2, p1: 4, p2: 0, p3: 0, stepX: 0, stepY: 0 } }

let env: TestEnv | null = null
afterEach(() => {
  env?.dispose()
  env = null
  resetToolGlobals()
})

describe('an edit computed before doc.apply seals an open float (latent stale results)', () => {
  function floating(): TestEnv {
    let w = worldWithBoards(2)
    w = withStat(withTile(w, 1, 10, 5, E.OBJECT, 0x0f), 1, { x: 10, y: 5, code: '@a\r' })
    const e = setup({ world: w, boardIndex: 1 })
    e.get().editor.setSelection(rectSelection({ x: 10, y: 5 }, { x: 10, y: 5 }))
    expect(e.get().editor.liftFloat()).toBe(true)
    e.get().editor.moveFloat(10, 5)
    return e
  }
  const at = (e: TestEnv, x: number, y: number) => e.get().doc.world.boards[1]!.elements[tileIndex(x, y)]

  it('a rectangle drawn while a Move floats keeps the placed float', () => {
    env = floating()
    env.get().editor.setBrush(solid, 'palette')
    expect(commitRect(env.get, { x: 30, y: 2 }, { x: 31, y: 3 }, true)).toBe(true)
    expect(at(env, 20, 10)).toBe(E.OBJECT)
    expect(statAt(env.get().doc.world.boards[1]!, 20, 10)).toBe(1)
    expect(at(env, 31, 3)).toBe(E.SOLID)
  })

  it('an erase at the cursor and a single placement while a Move floats keep the placed float', () => {
    env = floating()
    env.get().editor.setCursor(40, 20)
    env.get().doc.apply('Wall', (w) => ({ ...w, boards: w.boards.map((b, i) => (i === 1 ? placeBrush(b, 40, 20, solid).board : b)) }))
    env.get().editor.setSelection(rectSelection({ x: 20, y: 10 }, { x: 20, y: 10 }))
    expect(env.get().editor.liftFloat()).toBe(true)
    env.get().editor.moveFloat(1, 0)
    expect(eraseAtCursor(env.get)).toBe(true)
    expect(at(env, 21, 10)).toBe(E.OBJECT)
    expect(at(env, 40, 20)).toBe(E.EMPTY)
    env.get().editor.setSelection(rectSelection({ x: 21, y: 10 }, { x: 21, y: 10 }))
    expect(env.get().editor.liftFloat()).toBe(true)
    env.get().editor.moveFloat(1, 0)
    expect(placeSingle(env.get, { x: 45, y: 20 }, 'palette', solid)).toBe(true)
    expect(at(env, 22, 10)).toBe(E.OBJECT)
    expect(at(env, 45, 20)).toBe(E.SOLID)
  })
})

describe('placeBrush (UI-SPEC §7.0, core placeElement)', () => {
  it('writes a statless element with the exact brush colour', () => {
    const b = worldWithBoards(2).boards[1]
    const r = placeBrush(b, 5, 5, solid)
    expect(r.board.elements[tileIndex(5, 5)]).toBe(E.SOLID)
    expect(r.board.colors[tileIndex(5, 5)]).toBe(0x0e)
    expect(r.report.refused).toEqual([])
  })

  it('creates a stat from the brush template and is a no-op when painting the identical tile again (§7.0.7)', () => {
    const b = worldWithBoards(2).boards[1]
    const r = placeBrush(b, 5, 5, lion)
    const si = statAt(r.board, 5, 5)
    expect(si).toBe(1)
    expect(r.board.stats[si]).toMatchObject({ cycle: 2, p1: 4 })
    const again = placeBrush(r.board, 5, 5, lion)
    expect(again.board).toBe(r.board)
  })

  it('never overwrites the player cell (§7.0.1)', () => {
    const b = worldWithBoards(2).boards[1]
    const p = b.stats[0]
    const r = placeBrush(b, p.x, p.y, solid)
    expect(r.board).toBe(b)
    expect(r.report.refused[0].reason).toBe('player')
  })

  it('a Player brush moves stat 0 (F1-Z semantics)', () => {
    const b = worldWithBoards(2).boards[1]
    const r = placeBrush(b, 10, 10, { element: E.PLAYER, colour: 0x1f, source: 'pickup' })
    expect(r.board.stats[0]).toMatchObject({ x: 10, y: 10 })
    expect(r.board.elements[tileIndex(10, 10)]).toBe(E.PLAYER)
  })

  it('a stat placed on Water sits on top (Under = water, background merged) — DEMO.ZZT Terrains', () => {
    const w = demoWorld()
    const b = w.boards[6]
    // (7, 4) is water on the Terrains board.
    expect(b.elements[tileIndex(7, 4)]).toBe(E.WATER)
    const r = placeBrush(b, 7, 4, lion)
    const si = statAt(r.board, 7, 4)
    expect(r.board.stats[si]).toMatchObject({ underElement: E.WATER })
    expect(r.board.colors[tileIndex(7, 4)]).toBe((0x0c & 0x0f) | (b.colors[tileIndex(7, 4)] & 0x70))
  })

  it('Colour only rewrites the colour byte and keeps the stat (§7.1)', () => {
    let w = worldWithBoards(2)
    w = withTile(w, 1, 5, 5, E.LION, 0x0c)
    w = withStat(w, 1, { x: 5, y: 5, cycle: 2, p1: 7 })
    const b = w.boards[1]
    const r = placeBrush(b, 5, 5, { ...solid, colour: 0x09 }, 'colour')
    expect(r.board.elements[tileIndex(5, 5)]).toBe(E.LION)
    expect(r.board.colors[tileIndex(5, 5)]).toBe(0x09)
    expect(r.board.stats[1]).toBe(b.stats[1])
  })

  it('Element only keeps the colour unless the element has a fixed colour (§7.1)', () => {
    let w = worldWithBoards(2)
    w = withTile(w, 1, 5, 5, E.NORMAL, 0x3a)
    const b = w.boards[1]
    expect(placeBrush(b, 5, 5, solid, 'element').board.colors[tileIndex(5, 5)]).toBe(0x3a)
    // Ammo is always $03.
    expect(placeBrush(b, 5, 5, { element: E.AMMO, colour: 0x0e, source: 'palette' }, 'element').board.colors[tileIndex(5, 5)]).toBe(getElement(E.AMMO).color)
  })

  it('"Share code between copies" binds the new object to an identical program (core bindStats)', () => {
    const b = worldWithBoards(2).boards[1]
    const obj: Brush = { element: E.OBJECT, colour: 0x0f, source: 'eyedropper', stat: { cycle: 3, p1: 1, p2: 0, p3: 0, stepX: 0, stepY: 0, code: '@guard\r#end\r', shareCode: true } }
    const one = placeBrush(b, 5, 5, obj).board
    const two = placeBrush(one, 6, 5, obj).board
    expect(two.stats[1].code).toBe('@guard\r#end\r')
    expect(two.stats[2]).toMatchObject({ code: '', bindIndex: 1 })
    expect(isSameAsBrush(two, 5, 5, obj)).toBe(true)
  })
})

describe('eraseAt (§7.0.5)', () => {
  it('keeps the colour byte by default and writes $00 with "Erase leaves: Empty $00"', () => {
    let w = worldWithBoards(2)
    w = withTile(w, 1, 5, 5, E.NORMAL, 0x3a)
    const b = w.boards[1]
    expect(eraseAt(b, 5, 5).board.colors[tileIndex(5, 5)]).toBe(0x3a)
    expect(eraseAt(b, 5, 5, 0).board.colors[tileIndex(5, 5)]).toBe(0)
    expect(eraseAt(b, 5, 5).board.elements[tileIndex(5, 5)]).toBe(E.EMPTY)
  })

  it('removes a stat and keeps the player', () => {
    const b = demoWorld().boards[9]
    const lionAt = b.stats[2]
    const r = eraseAt(b, lionAt.x, lionAt.y)
    expect(r.board.stats.length).toBe(b.stats.length - 1)
    const p = b.stats[0]
    expect(eraseAt(b, p.x, p.y).report.refused[0].reason).toBe('player')
  })
})

describe('budget (§7.0.6)', () => {
  it('counts tiles and stats and labels the preview', () => {
    const b = worldWithBoards(2).boards[1]
    const r = placeBrush(b, 5, 5, lion)
    const budget = budgetOf(b, r)
    expect(budget).toMatchObject({ tiles: 1, need: 1, short: 0, statsAfter: 1 })
    expect(budgetLabel(budget)).toBe('1 tile · +1 stats · 1/150')
    expect(changedCellCount(b, r.board)).toBe(1)
  })
})
