import { afterEach, describe, expect, it, vi } from 'vitest'
import { E } from '../../../core/elements'
import { MAX_STAT, tileIndex } from '../../../core/model'
import { statAt } from '../../../core/ops'
import { worldWithBoards, withStat, withTile } from '../../../state/testUtils'
import type { World } from '../../../core/model'
import { getToolModule } from '../toolRegistry'
import { toolPreviewStore } from '../types'
import { REFUSED_FLASH_MS } from '../shared'
import type { TestEnv } from './helpers'
import { board, historyLabels, move, pev, setup, syntheticSetup, tile } from './helpers'

let env: TestEnv | null = null
afterEach(() => {
  env?.dispose()
  env = null
  vi.useRealTimers()
})

const pencil = () => getToolModule('pencil')!
const eraser = () => getToolModule('eraser')!

function lionBrush(e: TestEnv): void {
  e.get().editor.setElement(E.LION, 'palette')
}

/** A world whose board 1 already has `n` non-player stats (Lions in row 2). */
function worldWithStats(n: number): World {
  let w = worldWithBoards(2)
  for (let k = 0; k < n; k++) {
    const x = 2 + (k % 58)
    const y = 2 + Math.floor(k / 58)
    w = withTile(w, 1, x, y, E.LION, 0x0c)
    w = withStat(w, 1, { x, y, cycle: 2 })
  }
  return w
}

describe('Pencil (UI-SPEC §7.1)', () => {
  it('a drag is ONE transaction and one undo step, joined with Bresenham lines, each cell once', () => {
    env = syntheticSetup()
    const { ctx } = env
    const before = env.get().history.past.length
    pencil().onPointerDown(pev({ x: 5, y: 5 }), ctx)
    expect(env.get().doc.txn).not.toBeNull()
    pencil().onPointerMove(move({ x: 10, y: 5 }, { buttons: 1 }), ctx)
    pencil().onPointerMove(move({ x: 10, y: 8 }, { buttons: 1 }), ctx)
    pencil().onPointerMove(move({ x: 5, y: 5 }, { buttons: 1 }), ctx)
    pencil().onPointerUp(pev({ x: 5, y: 5 }), ctx)
    expect(env.get().doc.txn).toBeNull()
    expect(env.get().history.past.length).toBe(before + 1)
    for (let x = 5; x <= 10; x++) expect(tile(env, x, 5).element).toBe(E.SOLID)
    for (let y = 5; y <= 8; y++) expect(tile(env, 10, y).element).toBe(E.SOLID)
    expect(historyLabels(env).at(-1)).toMatch(/^Draw \d+ tiles \(Solid\)$/)
    env.get().history.undo()
    expect(tile(env, 7, 5).element).toBe(0)
  })

  it('uses 4-connected joins for a Line-wall brush (§7.1)', () => {
    env = syntheticSetup()
    env.get().editor.setElement(E.LINE, 'palette')
    pencil().onPointerDown(pev({ x: 5, y: 5 }), env.ctx)
    pencil().onPointerMove(move({ x: 8, y: 8 }, { buttons: 1 }), env.ctx)
    pencil().onPointerUp(pev({ x: 8, y: 8 }), env.ctx)
    // A diagonal joined 4-connected touches (6,5) or (5,6) between the corners.
    expect(tile(env, 6, 5).element === E.LINE || tile(env, 5, 6).element === E.LINE).toBe(true)
  })

  it('Esc / cancel restores the board byte-exactly with no history', () => {
    env = syntheticSetup()
    const before = env.get().doc.world
    pencil().onPointerDown(pev({ x: 5, y: 5 }), env.ctx)
    pencil().onPointerMove(move({ x: 9, y: 5 }, { buttons: 1 }), env.ctx)
    // The Esc cascade's step 2 calls the installed cancelGesture service.
    env.registry.run('app.escape', { scope: 'board' })
    expect(env.get().doc.world).toBe(before)
    expect(env.get().doc.txn).toBeNull()
    expect(env.get().history.past.length).toBe(0)
  })

  it('refuses the player cell with the HUD and leaves the player alone (§7.0.1)', () => {
    env = syntheticSetup()
    const p = board(env).stats[0]
    pencil().onPointerDown(pev({ x: p.x, y: p.y }), env.ctx)
    pencil().onPointerUp(pev({ x: p.x, y: p.y }), env.ctx)
    expect(tile(env, p.x, p.y).element).toBe(E.PLAYER)
    expect(env.get().view.hud?.text).toMatch(/player stays/)
    expect(env.get().history.past.length).toBe(0)
  })

  it('paints until the stat table is full, then refuses further cells with a red X (§7.0.6)', () => {
    vi.useFakeTimers()
    env = setup({ world: worldWithStats(MAX_STAT - 2), boardIndex: 1 })
    lionBrush(env)
    env.get().prefs.set('placementPrompts', 'never')
    pencil().onPointerDown(pev({ x: 10, y: 10 }), env.ctx)
    pencil().onPointerMove(move({ x: 14, y: 10 }, { buttons: 1 }), env.ctx)
    expect(toolPreviewStore.getState().preview?.refused?.length).toBe(3)
    pencil().onPointerUp(pev({ x: 14, y: 10 }), env.ctx)
    expect(board(env).stats.length).toBe(MAX_STAT + 1)
    expect(tile(env, 11, 10).element).toBe(E.LION)
    expect(tile(env, 12, 10).element).toBe(0)
    expect(env.get().view.hud?.text).toMatch(/Stat limit/)
    vi.advanceTimersByTime(REFUSED_FLASH_MS + 1)
    expect(toolPreviewStore.getState().preview?.refused).toBeUndefined()
  })

  it('Shift+click draws a straight line from the last placed cell', () => {
    env = syntheticSetup()
    pencil().onPointerDown(pev({ x: 5, y: 5 }), env.ctx)
    pencil().onPointerUp(pev({ x: 5, y: 5 }), env.ctx)
    pencil().onPointerDown(pev({ x: 15, y: 5 }, { shift: true }), env.ctx)
    pencil().onPointerUp(pev({ x: 15, y: 5 }, { shift: true }), env.ctx)
    for (let x = 5; x <= 15; x++) expect(tile(env, x, 5).element).toBe(E.SOLID)
    expect(env.get().history.past.length).toBe(2)
  })

  it('a Player brush moves the player continuously; only the release counts and walls crossed survive (§7.0.1)', () => {
    env = syntheticSetup()
    let w = env.get().doc.world
    w = withTile(w, 1, 12, 5, E.NORMAL, 0x0e)
    env.get().doc.loadWorld(w)
    env.get().editor.switchBoard(1)
    env.get().editor.setBrush({ element: E.PLAYER, colour: 0x1f }, 'pickup')
    pencil().onPointerDown(pev({ x: 10, y: 5 }), env.ctx)
    pencil().onPointerMove(move({ x: 12, y: 5 }, { buttons: 1 }), env.ctx)
    pencil().onPointerMove(move({ x: 14, y: 5 }, { buttons: 1 }), env.ctx)
    pencil().onPointerUp(pev({ x: 14, y: 5 }), env.ctx)
    expect(board(env).stats[0]).toMatchObject({ x: 14, y: 5 })
    expect(tile(env, 12, 5).element).toBe(E.NORMAL)
    expect(historyLabels(env)).toEqual(['Move player'])
  })

  it('publishes a ghost of the brush under the pointer while hovering', () => {
    env = syntheticSetup()
    pencil().onPointerMove(move({ x: 7, y: 7 }, { buttons: 0 }), env.ctx)
    const p = toolPreviewStore.getState().preview
    expect(p?.ghost?.[0]).toMatchObject({ x: 7, y: 7, char: 219 })
  })

  it('a single click with an Object in Essentials inspects it and hints at its program (§10.4)', () => {
    env = syntheticSetup()
    env.get().editor.setElement(E.OBJECT, 'palette')
    pencil().onPointerDown(pev({ x: 20, y: 6 }), env.ctx)
    pencil().onPointerUp(pev({ x: 20, y: 6 }), env.ctx)
    const si = statAt(board(env), 20, 6)
    expect(si).toBeGreaterThan(0)
    expect(env.get().editor.inspected).toMatchObject({ x: 20, y: 6, statIndex: si })
    expect(env.get().view.layout.rightTab).toBe('tile')
    expect(env.get().view.hud?.text).toMatch(/Enter to write its program/)
    expect(env.get().doc.txn).toBeNull()
  })

  it('a single click with a Passage opens the destination prompt; Esc in Always removes it with no history', () => {
    env = syntheticSetup()
    env.get().prefs.set('placementPrompts', 'always')
    env.get().editor.setElement(E.PASSAGE, 'palette')
    pencil().onPointerDown(pev({ x: 20, y: 6 }), env.ctx)
    pencil().onPointerUp(pev({ x: 20, y: 6 }), env.ctx)
    expect(env.get().editor.placementPrompt).toMatchObject({ element: E.PASSAGE, fields: ['board'] })
    expect(env.get().doc.txn).not.toBeNull()
    env.get().editor.cancelPrompt()
    expect(tile(env, 20, 6).element).toBe(0)
    expect(env.get().history.past.length).toBe(0)
  })

  it('DEMO.ZZT Lions board: painting over a Lion removes its stat first (later indices shift, §7.0.2)', () => {
    env = setup({ boardIndex: 9 })
    const b0 = board(env)
    const victim = b0.stats[2]
    pencil().onPointerDown(pev({ x: victim.x, y: victim.y }), env.ctx)
    pencil().onPointerUp(pev({ x: victim.x, y: victim.y }), env.ctx)
    const b1 = board(env)
    expect(b1.stats.length).toBe(b0.stats.length - 1)
    expect(b1.stats[2]).toBe(b0.stats[3])
    expect(b1.elements[tileIndex(victim.x, victim.y)]).toBe(E.SOLID)
  })
})

describe('Eraser (UI-SPEC §7.2)', () => {
  it('erases a stroke in one transaction, keeping colours, skipping the player', () => {
    env = setup({ boardIndex: 6 })
    const before = board(env)
    const p = before.stats[0]
    // Row 14 on Terrains passes through the player at (38, 14).
    eraser().onPointerDown(pev({ x: 35, y: 14 }), env.ctx)
    eraser().onPointerMove(move({ x: 41, y: 14 }, { buttons: 1 }), env.ctx)
    eraser().onPointerUp(pev({ x: 41, y: 14 }), env.ctx)
    expect(tile(env, p.x, p.y).element).toBe(E.PLAYER)
    expect(tile(env, 40, 14).element).toBe(E.EMPTY)
    expect(tile(env, 40, 14).colour).toBe(before.colors[tileIndex(40, 14)])
    expect(env.get().history.past.length).toBe(1)
    expect(historyLabels(env)[0]).toMatch(/^Erase \d+ tiles$/)
  })

  it('"Erase leaves: Empty $00" writes colour 0', () => {
    env = setup({ boardIndex: 6 })
    env.get().prefs.set('eraseLeaves', 'zero')
    eraser().onPointerDown(pev({ x: 40, y: 14 }), env.ctx)
    eraser().onPointerUp(pev({ x: 40, y: 14 }), env.ctx)
    expect(tile(env, 40, 14)).toEqual({ element: E.EMPTY, colour: 0 })
  })

  it('shows not-allowed over the player while hovering', () => {
    env = syntheticSetup()
    const p = board(env).stats[0]
    eraser().onPointerMove(move({ x: p.x, y: p.y }, { buttons: 0 }), env.ctx)
    expect(toolPreviewStore.getState().preview?.refused).toEqual([{ x: p.x, y: p.y }])
    expect(toolPreviewStore.getState().cursor).toBe('not-allowed')
  })

  it('right button erases with any tool when Settings › Right mouse button = Erase (§4.6)', () => {
    env = syntheticSetup()
    pencil().onPointerDown(pev({ x: 5, y: 5 }), env.ctx)
    pencil().onPointerUp(pev({ x: 5, y: 5 }), env.ctx)
    env.get().prefs.set('rightButton', 'erase')
    pencil().onPointerDown(pev({ x: 5, y: 5 }, { button: 2, buttons: 2 }), env.ctx)
    pencil().onPointerUp(pev({ x: 5, y: 5 }, { button: 2, buttons: 0 }), env.ctx)
    expect(tile(env, 5, 5).element).toBe(E.EMPTY)
  })
})

describe('Shared pointer behaviour (§4.6)', () => {
  it('Ctrl+click moves the cursor and inspects without applying the tool', () => {
    env = syntheticSetup()
    pencil().onPointerDown(pev({ x: 8, y: 9 }, { ctrl: true }), env.ctx)
    pencil().onPointerUp(pev({ x: 8, y: 9 }, { ctrl: true }), env.ctx)
    expect(tile(env, 8, 9).element).toBe(0)
    expect(env.get().editor.cursor).toEqual({ x: 8, y: 9 })
    expect(env.get().editor.inspected).toMatchObject({ x: 8, y: 9 })
  })

  it('Alt+click with a paint tool picks the tile (and stat template) into the brush; the tool stays', () => {
    env = setup({ boardIndex: 9 })
    const lionCell = board(env).stats[2]
    pencil().onPointerDown(pev({ x: lionCell.x, y: lionCell.y }, { alt: true }), env.ctx)
    expect(env.get().editor.brush).toMatchObject({ element: E.LION, colour: 0x0c, source: 'eyedropper' })
    expect(env.get().editor.brush.stat?.cycle).toBe(2)
    expect(env.get().editor.tool).toBe('pencil')
  })
})
