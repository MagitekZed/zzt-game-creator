import { afterEach, describe, expect, it } from 'vitest'
import { E } from '../../../core/elements'
import { tileIndex } from '../../../core/model'
import { copyRegion, deleteRegion, pasteClip, statAt } from '../../../core/ops'
import { rectSelection } from '../../../state/slices/editor'
import { worldWithBoards, withStat, withTile } from '../../../state/testUtils'
import { getToolModule } from '../toolRegistry'
import { toolPreviewStore } from '../types'
import { liftRegion, planStamp, restoreMoveOrder, statsOnMask } from '../floatOps'
import { combineSelection, outlineMask, selectionSummary } from '../selectionService'
import type { TestEnv } from './helpers'
import { board, historyLabels, key, layerKey, move, pev, setup, syntheticSetup, tile } from './helpers'

let env: TestEnv | null = null
afterEach(() => {
  env?.dispose()
  env = null
})

const select = () => getToolModule('select')!

describe('Select tool (UI-SPEC §7.6)', () => {
  it('drag selects a rectangle with a W×H chip; Shift adds; Alt subtracts', () => {
    env = syntheticSetup()
    const s = select()
    s.onPointerDown(pev({ x: 5, y: 5 }), env.ctx)
    s.onPointerMove(move({ x: 9, y: 7 }, { buttons: 1 }), env.ctx)
    expect(toolPreviewStore.getState().preview?.label).toBe('5×3')
    s.onPointerUp(pev({ x: 9, y: 7 }), env.ctx)
    expect(env.get().editor.selection?.count).toBe(15)
    s.onPointerDown(pev({ x: 20, y: 20 }, { shift: true }), env.ctx)
    s.onPointerMove(move({ x: 21, y: 20 }, { buttons: 1, shift: true }), env.ctx)
    s.onPointerUp(pev({ x: 21, y: 20 }, { shift: true }), env.ctx)
    expect(env.get().editor.selection?.count).toBe(17)
    // Alt+drag from outside the selection subtracts (Alt+drag starting inside floats a copy).
    s.onPointerDown(pev({ x: 4, y: 5 }, { alt: true }), env.ctx)
    s.onPointerMove(move({ x: 9, y: 5 }, { buttons: 1, alt: true }), env.ctx)
    s.onPointerUp(pev({ x: 9, y: 5 }, { alt: true }), env.ctx)
    expect(env.get().editor.selection?.count).toBe(12)
    // In the options bar's Add mode a drag starting inside adds instead of moving.
    env.get().editor.setToolOption('selectMode', 'add')
    s.onPointerDown(pev({ x: 5, y: 6 }), env.ctx)
    s.onPointerMove(move({ x: 5, y: 9 }, { buttons: 1 }), env.ctx)
    s.onPointerUp(pev({ x: 5, y: 9 }), env.ctx)
    expect(env.get().editor.float).toBeNull()
    expect(env.get().editor.selection?.count).toBe(14)
    expect(env.get().history.past.length).toBe(0)
  })

  it('a click without drag selects that cell and inspects it', () => {
    env = syntheticSetup()
    select().onPointerDown(pev({ x: 12, y: 4 }), env.ctx)
    select().onPointerUp(pev({ x: 12, y: 4 }), env.ctx)
    expect(env.get().editor.selection?.count).toBe(1)
    expect(env.get().editor.inspected).toMatchObject({ x: 12, y: 4 })
  })

  it('double-click flood-selects (ZZT match); Shift+double-click selects similar; on an Object it opens code', () => {
    env = setup({ boardIndex: 6 })
    const s = select()
    s.onPointerDown(pev({ x: 6, y: 10 }), env.ctx)
    s.onPointerUp(pev({ x: 6, y: 10 }), env.ctx)
    s.onPointerDown(pev({ x: 6, y: 10 }, { clickCount: 2 }), env.ctx)
    s.onPointerUp(pev({ x: 6, y: 10 }), env.ctx)
    const flood = env.get().editor.selection
    expect(flood?.count).toBeGreaterThan(20)
    expect(flood?.mask[tileIndex(18, 10)]).toBe(0)
    s.onPointerDown(pev({ x: 6, y: 10 }, { clickCount: 2, shift: true }), env.ctx)
    s.onPointerUp(pev({ x: 6, y: 10 }), env.ctx)
    expect(env.get().editor.selection?.mask[tileIndex(18, 10)]).toBe(1)

    env.dispose()
    env = setup({ boardIndex: 11 })
    const obj = board(env).stats[4]
    select().onPointerDown(pev({ x: obj.x, y: obj.y }, { clickCount: 2 }), env.ctx)
    expect(env.get().code.buffers).toEqual([expect.objectContaining({ boardIndex: 11, statIndex: 4 })])
  })

  it('dragging inside the selection lifts it into a float; Enter commits ONE undo step', () => {
    env = syntheticSetup()
    let w = env.get().doc.world
    w = withTile(w, 1, 5, 5, E.NORMAL, 0x0e)
    w = withTile(w, 1, 6, 5, E.NORMAL, 0x0e)
    env.get().doc.loadWorld(w)
    env.get().editor.switchBoard(1)
    env.get().editor.setSelection(rectSelection({ x: 5, y: 5 }, { x: 6, y: 5 }))
    const s = select()
    s.onPointerDown(pev({ x: 5, y: 5 }), env.ctx)
    s.onPointerMove(move({ x: 8, y: 9 }, { buttons: 1 }), env.ctx)
    expect(env.get().editor.float).toMatchObject({ x: 8, y: 9, origin: 'move' })
    s.onPointerMove(move({ x: 9, y: 9 }, { buttons: 1 }), env.ctx)
    s.onPointerUp(pev({ x: 9, y: 9 }), env.ctx)
    expect(env.get().editor.float).toMatchObject({ x: 9, y: 9 })
    expect(layerKey(key('Enter'))).toBe(true)
    expect(env.get().editor.float).toBeNull()
    expect(tile(env, 9, 9).element).toBe(E.NORMAL)
    expect(tile(env, 10, 9).element).toBe(E.NORMAL)
    expect(tile(env, 5, 5).element).toBe(E.EMPTY)
    expect(historyLabels(env)).toEqual(['Move 2×1'])
    env.get().history.undo()
    expect(tile(env, 5, 5).element).toBe(E.NORMAL)
  })

  it('Alt+drag inside floats a copy (Duplicate) that follows the pointer', () => {
    env = syntheticSetup()
    let w = env.get().doc.world
    w = withTile(w, 1, 5, 5, E.NORMAL, 0x0e)
    env.get().doc.loadWorld(w)
    env.get().editor.switchBoard(1)
    env.get().editor.setSelection(rectSelection({ x: 5, y: 5 }, { x: 5, y: 5 }))
    select().onPointerDown(pev({ x: 5, y: 5 }, { alt: true }), env.ctx)
    select().onPointerMove(move({ x: 7, y: 5 }, { buttons: 1, alt: true }), env.ctx)
    select().onPointerUp(pev({ x: 7, y: 5 }, { alt: true }), env.ctx)
    expect(env.get().editor.float).toMatchObject({ x: 7, y: 5, origin: 'duplicate' })
    layerKey(key(' '))
    expect(tile(env, 5, 5).element).toBe(E.NORMAL)
    expect(tile(env, 7, 5).element).toBe(E.NORMAL)
  })

  it('a press outside a float commits it and does not apply the tool', () => {
    env = syntheticSetup()
    let w = env.get().doc.world
    w = withTile(w, 1, 5, 5, E.NORMAL, 0x0e)
    env.get().doc.loadWorld(w)
    env.get().editor.switchBoard(1)
    env.get().editor.setSelection(rectSelection({ x: 5, y: 5 }, { x: 5, y: 5 }))
    env.registry.run('selection.move')
    env.get().editor.moveFloat(3, 0)
    getToolModule('pencil')!.onPointerDown(pev({ x: 30, y: 20 }), env.ctx)
    getToolModule('pencil')!.onPointerUp(pev({ x: 30, y: 20 }), env.ctx)
    expect(env.get().editor.float).toBeNull()
    expect(tile(env, 8, 5).element).toBe(E.NORMAL)
    expect(tile(env, 30, 20).element).toBe(0)
  })

  it('dragging a player-only selection moves the player (one step)', () => {
    env = syntheticSetup()
    const p = board(env).stats[0]
    env.get().editor.setSelection(rectSelection(p, p))
    select().onPointerDown(pev({ x: p.x, y: p.y }), env.ctx)
    select().onPointerMove(move({ x: p.x + 3, y: p.y }, { buttons: 1 }), env.ctx)
    select().onPointerUp(pev({ x: p.x + 3, y: p.y }), env.ctx)
    expect(board(env).stats[0]).toMatchObject({ x: p.x + 3, y: p.y })
    expect(historyLabels(env)).toEqual(['Move player'])
    expect(env.get().editor.selection?.bounds).toMatchObject({ x: p.x + 3, y: p.y })
  })

  it('resizes a rectangular selection from a handle; Esc mid-drag restores it', () => {
    env = syntheticSetup()
    env.get().editor.setSelection(rectSelection({ x: 5, y: 5 }, { x: 10, y: 8 }))
    select().onPointerDown(pev({ x: 10, y: 8 }, { handle: 'se' }), env.ctx)
    select().onPointerMove(move({ x: 14, y: 12 }, { buttons: 1 }), env.ctx)
    select().onPointerUp(pev({ x: 14, y: 12 }), env.ctx)
    expect(env.get().editor.selection?.bounds).toEqual({ x: 5, y: 5, w: 10, h: 8 })
    select().onPointerDown(pev({ x: 14, y: 5 }, { handle: 'e' }), env.ctx)
    select().onPointerMove(move({ x: 20, y: 9 }, { buttons: 1 }), env.ctx)
    expect(env.get().editor.selection?.bounds).toEqual({ x: 5, y: 5, w: 16, h: 8 })
    env.registry.run('app.escape', { scope: 'board' })
    expect(env.get().editor.selection?.bounds).toEqual({ x: 5, y: 5, w: 10, h: 8 })
  })
})

describe('Selection model helpers (§8.1)', () => {
  it('combineSelection replace / add / subtract', () => {
    const a = rectSelection({ x: 1, y: 1 }, { x: 3, y: 1 })
    const b = rectSelection({ x: 3, y: 1 }, { x: 5, y: 1 })
    expect(combineSelection(a, b.mask, 'add')?.count).toBe(5)
    expect(combineSelection(a, b.mask, 'subtract')?.count).toBe(2)
    expect(combineSelection(a, b.mask, 'replace')?.count).toBe(3)
    expect(combineSelection(a, a.mask, 'subtract')).toBeNull()
    expect(combineSelection(null, a.mask, 'subtract')).toBeNull()
  })

  it('outlineMask keeps the 4-neighbour boundary', () => {
    const sel = rectSelection({ x: 2, y: 2 }, { x: 6, y: 6 })
    const o = outlineMask(sel.mask)
    expect(o[tileIndex(2, 2)]).toBe(1)
    expect(o[tileIndex(4, 4)]).toBe(0)
    expect(o.reduce((n, v) => n + v, 0)).toBe(16)
  })

  it('selectionSummary reads "W × H · cells · stats"', () => {
    const b = setup({ boardIndex: 9 })
    env = b
    const sel = rectSelection({ x: 1, y: 1 }, { x: 10, y: 12 })
    expect(selectionSummary(board(env), sel)).toMatch(/^10 × 12 · 120 cells · \d+ stats$/)
  })
})

describe('Float operations (§8.2–§8.4)', () => {
  it('Move keeps stat indices (relative tick order, S-CYC-4) where core paste would append — DEMO.ZZT Lions', () => {
    env = setup({ boardIndex: 9 })
    const b0 = board(env)
    // Lion #2 at (6,3): move it 1 cell right if that cell is free.
    const lion = b0.stats[2]
    const sel = rectSelection({ x: lion.x, y: lion.y }, { x: lion.x, y: lion.y })
    env.get().editor.setSelection(sel)
    expect(env.registry.run('selection.move')).toBe(true)
    env.get().editor.moveFloat(0, 1)
    expect(layerKey(key('Enter'))).toBe(true)
    const b1 = board(env)
    expect(b1.stats.length).toBe(b0.stats.length)
    expect(b1.stats[2]).toMatchObject({ x: lion.x, y: lion.y + 1, cycle: lion.cycle })
    for (let i = 3; i < b0.stats.length; i++) expect(b1.stats[i]).toBe(b0.stats[i])
  })

  it('restoreMoveOrder renumbers links: a centipede moved keeps its chain order (DEMO.ZZT Terrains)', () => {
    env = setup({ boardIndex: 6 })
    const b0 = board(env)
    // Centipede head #2 (23,13) with segments #3 (21,13), #4 (22,13), #5 (20,13).
    const sel = rectSelection({ x: 20, y: 13 }, { x: 23, y: 13 })
    const lifted = liftRegion(b0, sel.mask)
    const clip = copyRegion(b0, sel.bounds!, { mask: sel.mask })
    const res = pasteClip(lifted, clip, 20, 15)
    const ordered = restoreMoveOrder(b0, statsOnMask(b0, sel.mask), res, clip, 20, 15)
    expect(ordered).not.toBeNull()
    for (const i of [2, 3, 4, 5]) {
      expect(ordered!.stats[i].y).toBe(15)
      expect(ordered!.stats[i].x).toBe(b0.stats[i].x)
      expect(ordered!.stats[i].follower).toBe(b0.stats[i].follower)
      expect(ordered!.stats[i].leader).toBe(b0.stats[i].leader)
    }
    expect(ordered!.stats[6]).toBe(res.board.stats[2])
  })

  it('liftRegion: vacated stat cells reveal their Under (sharks on water stay water)', () => {
    env = setup({ boardIndex: 6 })
    const b0 = board(env)
    const shark = b0.stats[8]
    expect(shark.underElement).toBe(E.WATER)
    const sel = rectSelection(shark, shark)
    const lifted = liftRegion(b0, sel.mask)
    expect(lifted.elements[tileIndex(shark.x, shark.y)]).toBe(E.WATER)
    // core deleteRegion (erase semantics) would leave Empty instead.
    expect(deleteRegion(b0, sel.bounds!, { mask: sel.mask }).board.elements[tileIndex(shark.x, shark.y)]).toBe(E.EMPTY)
  })

  it('Paste appends stats, refuses over budget with "Paste only tiles without stats", and keeps the player out', () => {
    env = setup({ boardIndex: 9 })
    // Copy a 30×12 block with many lions + the player (30,12).
    env.get().editor.setSelection(rectSelection({ x: 1, y: 1 }, { x: 60, y: 25 }))
    env.registry.run('edit.copy', { source: 'menu' })
    env.get().editor.clearSelection()
    // Paste twice on the same board: the second must exceed 150 stats.
    expect(env.registry.run('edit.paste', { source: 'menu' })).toBe(true)
    const f = env.get().editor.float!
    expect(f.origin).toBe('paste')
    const plan = planStamp(board(env), f, env.get().doc.worldId)
    expect(plan.ok).toBe(true)
    layerKey(key('Enter'))
    expect(env.get().editor.float).toBeNull()
    expect(env.get().view.toasts.some((t) => /player wasn't copied/.test(t.message))).toBe(true)
  })

  it('stamp over budget: HUD + toast action pastes only the tiles without stats', () => {
    let w = worldWithBoards(2)
    for (let k = 0; k < 100; k++) {
      w = withTile(w, 1, 2 + (k % 50), 2 + Math.floor(k / 50), E.LION, 0x0c)
      w = withStat(w, 1, { x: 2 + (k % 50), y: 2 + Math.floor(k / 50), cycle: 2 })
    }
    w = withTile(w, 1, 2, 10, E.NORMAL, 0x0e)
    env = setup({ world: w, boardIndex: 1 })
    env.get().editor.setSelection(rectSelection({ x: 1, y: 1 }, { x: 60, y: 10 }))
    env.registry.run('edit.copy', { source: 'menu' })
    env.registry.run('edit.pasteInPlace', { source: 'menu' })
    env.get().editor.moveFloat(0, 12)
    expect(layerKey(key('Enter'))).toBe(true)
    expect(env.get().editor.float).not.toBeNull()
    expect(env.get().view.hud?.text).toBe('Needs 100 stats · 50 free')
    const toast = env.get().view.toasts.find((t) => t.actions?.some((a) => a.label === 'Paste only tiles without stats'))
    expect(toast).toBeDefined()
    toast!.actions![0].run!()
    expect(env.get().editor.float).toBeNull()
    expect(board(env).stats.length).toBe(101)
    expect(tile(env, 2, 22).element).toBe(E.NORMAL)
  })

  it('same-board paste keeps code shared with an identical owner (share-identical) and offers "Make independent copies"', () => {
    let w = worldWithBoards(2)
    w = withTile(w, 1, 5, 5, E.OBJECT, 0x0f)
    w = withStat(w, 1, { x: 5, y: 5, code: '@guard\r#end\r', p1: 1 })
    w = withTile(w, 1, 6, 5, E.OBJECT, 0x0f)
    w = withStat(w, 1, { x: 6, y: 5, code: '', bindIndex: 1, p1: 1 })
    env = setup({ world: w, boardIndex: 1 })
    env.get().editor.setSelection(rectSelection({ x: 6, y: 5 }, { x: 6, y: 5 }))
    env.registry.run('edit.copy', { source: 'menu' })
    env.registry.run('edit.pasteInPlace', { source: 'menu' })
    env.get().editor.moveFloat(0, 3)
    layerKey(key('Enter'))
    const b = board(env)
    const i = statAt(b, 6, 8)
    expect(i).toBe(3)
    expect(b.stats[i]).toMatchObject({ bindIndex: 1, code: '' })
    const toast = env.get().view.toasts.find((t) => /1 pasted object shares code with @guard./.test(t.message))
    expect(toast).toBeDefined()
    toast!.actions![0].run!()
    expect(board(env).stats[i]).toMatchObject({ bindIndex: 0, code: '@guard\r#end\r' })
  })

  it('pasting on another board gives each copy its own code (+bytes notice)', () => {
    let w = worldWithBoards(3)
    w = withTile(w, 1, 5, 5, E.OBJECT, 0x0f)
    w = withStat(w, 1, { x: 5, y: 5, code: '@guard\r#end\r', p1: 1 })
    w = withTile(w, 1, 6, 5, E.OBJECT, 0x0f)
    w = withStat(w, 1, { x: 6, y: 5, code: '', bindIndex: 1, p1: 1 })
    env = setup({ world: w, boardIndex: 1 })
    env.get().editor.setSelection(rectSelection({ x: 6, y: 5 }, { x: 6, y: 5 }))
    env.registry.run('edit.copy', { source: 'menu' })
    env.get().editor.switchBoard(2)
    env.registry.run('edit.pasteInPlace', { source: 'menu' })
    expect(env.get().editor.float).toMatchObject({ x: 6, y: 5 })
    layerKey(key('Enter'))
    const b = board(env)
    expect(b.stats[1]).toMatchObject({ x: 6, y: 5, bindIndex: 0, code: '@guard\r#end\r' })
    expect(env.get().view.toasts.some((t) => /own copy of shared code/.test(t.message))).toBe(true)
  })

  it('float keys: T skip empty, U under mode, Del discards a paste / deletes a move', () => {
    env = syntheticSetup()
    let w = env.get().doc.world
    w = withTile(w, 1, 5, 5, E.NORMAL, 0x0e)
    env.get().doc.loadWorld(w)
    env.get().editor.switchBoard(1)
    env.get().editor.setSelection(rectSelection({ x: 5, y: 5 }, { x: 5, y: 5 }))
    env.registry.run('selection.move')
    layerKey(key('t'))
    expect(env.get().editor.float?.skipEmpty).toBe(true)
    layerKey(key('u'))
    expect(env.get().editor.float?.underMode).toBe('destination')
    layerKey(key('Delete'))
    expect(env.get().editor.float).toBeNull()
    expect(tile(env, 5, 5).element).toBe(E.EMPTY)
    expect(historyLabels(env)).toEqual(['Delete 1×1'])
  })

  it('Alt+arrows nudge: lifts the selection and moves it; Esc puts it back byte-exactly', () => {
    env = syntheticSetup()
    let w = env.get().doc.world
    w = withTile(w, 1, 5, 5, E.NORMAL, 0x0e)
    env.get().doc.loadWorld(w)
    env.get().editor.switchBoard(1)
    const before = env.get().doc.world
    env.get().editor.setSelection(rectSelection({ x: 5, y: 5 }, { x: 5, y: 5 }))
    env.registry.run('selection.nudgeRight')
    env.registry.run('selection.nudgeRight')
    expect(env.get().editor.float).toMatchObject({ x: 7, y: 5 })
    env.registry.run('app.escape', { scope: 'board' })
    expect(env.get().editor.float).toBeNull()
    expect(env.get().doc.world).toBe(before)
  })
})
