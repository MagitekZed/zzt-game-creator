import { afterEach, describe, expect, it, vi } from 'vitest'
import { E } from '../../../core/elements'
import { MAX_STAT } from '../../../core/model'
import { worldWithBoards, withStat, withTile } from '../../../state/testUtils'
import type { World } from '../../../core/model'
import { getToolModule } from '../toolRegistry'
import { toolPreviewStore } from '../types'
import { FILL_PREVIEW_DELAY_MS } from '../tools/fill'
import { snapLine, snapSquare } from '../tools/shapes'
import type { TestEnv } from './helpers'
import { board, historyLabels, move, pev, setup, syntheticSetup, tile } from './helpers'

let env: TestEnv | null = null
afterEach(() => {
  env?.dispose()
  env = null
  vi.useRealTimers()
})

const tool = (id: Parameters<typeof getToolModule>[0]) => getToolModule(id)!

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

describe('Straight line (UI-SPEC §7.3)', () => {
  it('previews a ghost with the HUD while dragging and commits one undo step on release', () => {
    env = syntheticSetup()
    const line = tool('line')
    line.onPointerDown(pev({ x: 5, y: 10 }), env.ctx)
    line.onPointerMove(move({ x: 15, y: 10 }, { buttons: 1 }), env.ctx)
    const p = toolPreviewStore.getState().preview
    expect(p?.ghost?.length).toBe(11)
    expect(p?.label).toBe('11 tiles')
    expect(board(env).elements.some((e) => e === E.SOLID)).toBe(false)
    line.onPointerUp(pev({ x: 15, y: 10 }), env.ctx)
    for (let x = 5; x <= 15; x++) expect(tile(env, x, 10).element).toBe(E.SOLID)
    expect(historyLabels(env)).toEqual(['Line 11 tiles (Solid)'])
    expect(toolPreviewStore.getState().preview).toBeNull()
  })

  it('Shift snaps to 0/45/90°', () => {
    expect(snapLine({ x: 10, y: 10 }, { x: 20, y: 12 })).toEqual({ x: 20, y: 10 })
    expect(snapLine({ x: 10, y: 10 }, { x: 11, y: 20 })).toEqual({ x: 10, y: 20 })
    expect(snapLine({ x: 10, y: 10 }, { x: 16, y: 14 })).toEqual({ x: 16, y: 16 })
    expect(snapLine({ x: 3, y: 3 }, { x: 1, y: 9 })).toEqual({ x: 3, y: 9 })
    // Diagonal kept on the board.
    expect(snapLine({ x: 3, y: 20 }, { x: 10, y: 28 })).toEqual({ x: 8, y: 25 })
  })

  it('stat brushes show "+N stats" and the whole line is refused over the budget (§7.0.6)', () => {
    env = setup({ world: worldWithStats(MAX_STAT - 3), boardIndex: 1 })
    env.get().editor.setElement(E.LION, 'palette')
    const line = tool('line')
    line.onPointerDown(pev({ x: 5, y: 10 }), env.ctx)
    line.onPointerMove(move({ x: 6, y: 10 }, { buttons: 1 }), env.ctx)
    expect(toolPreviewStore.getState().preview?.label).toBe(`2 tiles · +2 stats · ${MAX_STAT - 1}/${MAX_STAT}`)
    line.onPointerMove(move({ x: 14, y: 10 }, { buttons: 1 }), env.ctx)
    const p = toolPreviewStore.getState().preview
    expect(p?.blocked).toBe(true)
    expect(p?.label).toBe('Needs 10 stats · 3 free')
    line.onPointerUp(pev({ x: 14, y: 10 }), env.ctx)
    expect(env.get().history.past.length).toBe(0)
    expect(tile(env, 5, 10).element).toBe(0)
    expect(env.get().view.hud).toMatchObject({ text: 'Needs 10 stats · 3 free', kind: 'refusal' })
  })

  it('Esc cancels the drag (no change)', () => {
    env = syntheticSetup()
    const line = tool('line')
    line.onPointerDown(pev({ x: 5, y: 10 }), env.ctx)
    line.onPointerMove(move({ x: 15, y: 10 }, { buttons: 1 }), env.ctx)
    env.registry.run('app.escape', { scope: 'board' })
    line.onPointerUp(pev({ x: 15, y: 10 }), env.ctx)
    expect(env.get().history.past.length).toBe(0)
    expect(toolPreviewStore.getState().preview).toBeNull()
  })
})

describe('Rectangle (UI-SPEC §7.4)', () => {
  it('draws an outline by default and a filled one with Alt during the drag', () => {
    env = syntheticSetup()
    const rect = tool('rect')
    rect.onPointerDown(pev({ x: 5, y: 5 }), env.ctx)
    rect.onPointerMove(move({ x: 9, y: 8 }, { buttons: 1 }), env.ctx)
    expect(toolPreviewStore.getState().preview?.label).toBe('5 × 4 · 14 tiles')
    rect.onPointerUp(pev({ x: 9, y: 8 }), env.ctx)
    expect(tile(env, 5, 5).element).toBe(E.SOLID)
    expect(tile(env, 7, 6).element).toBe(0)
    expect(historyLabels(env)).toEqual(['Rectangle 5×4 (Solid)'])

    rect.onPointerDown(pev({ x: 20, y: 5 }), env.ctx)
    rect.onPointerMove(move({ x: 22, y: 7 }, { buttons: 1, alt: true }), env.ctx)
    expect(toolPreviewStore.getState().preview?.label).toBe('3 × 3 · 9 tiles')
    rect.onPointerUp(pev({ x: 22, y: 7 }, { alt: true }), env.ctx)
    expect(tile(env, 21, 6).element).toBe(E.SOLID)
    expect(historyLabels(env)[1]).toBe('Filled rectangle 3×3 (Solid)')
  })

  it('Shift makes a square (kept on the board)', () => {
    expect(snapSquare({ x: 5, y: 5 }, { x: 12, y: 7 })).toEqual({ x: 12, y: 12 })
    expect(snapSquare({ x: 5, y: 22 }, { x: 12, y: 25 })).toEqual({ x: 8, y: 25 })
  })

  it('pressing R again toggles Outline/Filled (tool.rect)', () => {
    env = syntheticSetup()
    env.registry.run('tool.rect')
    expect(env.get().editor.tool).toBe('rect')
    expect(env.get().editor.toolOptions.rectFilled).toBe(false)
    env.registry.run('tool.rect')
    expect(env.get().editor.toolOptions.rectFilled).toBe(true)
  })
})

describe('Fill (UI-SPEC §7.5)', () => {
  it('ZZT match fills the connected region; DEMO.ZZT Terrains forest patch', () => {
    env = setup({ boardIndex: 6 })
    env.get().editor.setElement(E.WATER, 'palette')
    // Forest block around (5..12, 10..14) on the Terrains board.
    expect(tile(env, 6, 10).element).toBe(E.FOREST)
    tool('fill').onPointerDown(pev({ x: 6, y: 10 }), env.ctx)
    expect(tile(env, 6, 10).element).toBe(E.WATER)
    expect(tile(env, 18, 10).element).toBe(E.FOREST) // another patch, not connected
    expect(historyLabels(env)[0]).toMatch(/^Fill \d+ tiles \(Water\)$/)
  })

  it('Shift+click fills every matching cell on the board', () => {
    env = setup({ boardIndex: 6 })
    env.get().editor.setElement(E.WATER, 'palette')
    tool('fill').onPointerDown(pev({ x: 6, y: 10 }, { shift: true }), env.ctx)
    expect(tile(env, 18, 10).element).toBe(E.WATER)
    expect(board(env).elements.includes(E.FOREST)).toBe(false)
  })

  it('Same element mode ignores colour; pressing G again toggles the mode', () => {
    env = syntheticSetup()
    let w = env.get().doc.world
    w = withTile(w, 1, 10, 10, E.NORMAL, 0x01)
    w = withTile(w, 1, 11, 10, E.NORMAL, 0x02)
    env.get().doc.loadWorld(w)
    env.get().editor.switchBoard(1)
    env.registry.run('tool.fill')
    tool('fill').onPointerDown(pev({ x: 10, y: 10 }), env.ctx)
    expect(tile(env, 11, 10).element).toBe(E.NORMAL)
    env.get().history.undo()
    env.registry.run('tool.fill')
    expect(env.get().editor.toolOptions.fillMode).toBe('sameElement')
    tool('fill').onPointerDown(pev({ x: 10, y: 10 }), env.ctx)
    expect(tile(env, 11, 10).element).toBe(E.SOLID)
  })

  it('a stat brush fill over the budget is refused as a whole; the hover preview says so after 150 ms', () => {
    vi.useFakeTimers()
    env = setup({ boardIndex: 9 })
    env.get().editor.setElement(E.LION, 'palette')
    // Board 9 has 48 non-player stats; a big empty region needs far more than 102.
    tool('fill').onPointerMove(move({ x: 30, y: 20 }, { buttons: 0 }), env.ctx)
    expect(toolPreviewStore.getState().preview).toBeNull()
    vi.advanceTimersByTime(FILL_PREVIEW_DELAY_MS + 1)
    const p = toolPreviewStore.getState().preview
    expect(p?.blocked).toBe(true)
    expect(p?.label).toMatch(/Needs [\d,]+ stats · 102 free/)
    tool('fill').onPointerDown(pev({ x: 30, y: 20 }), env.ctx)
    expect(env.get().history.past.length).toBe(0)
    expect(env.get().view.hud?.kind).toBe('refusal')
  })

  it('reports the whole region as the need, not just the refused frontier (ZZT default board, Lion brush)', () => {
    vi.useFakeTimers()
    env = syntheticSetup()
    env.get().editor.setElement(E.LION, 'palette')
    // ZZT's BoardCreate: 58×23 interior, minus the player = 1,333 Empty cells in one region.
    const empties = board(env).elements.filter((e, i) => e === E.EMPTY && i % 60 > 0 && i % 60 < 59 && i >= 60 && i < 24 * 60).length
    expect(empties).toBe(1333)
    tool('fill').onPointerDown(pev({ x: 10, y: 10 }), env.ctx)
    expect(env.get().view.hud).toMatchObject({ text: `Needs 1,333 stats · ${MAX_STAT} free`, kind: 'refusal' })
    expect(env.get().history.past.length).toBe(0)
    tool('fill').onPointerMove(move({ x: 10, y: 10 }, { buttons: 0 }), env.ctx)
    vi.advanceTimersByTime(FILL_PREVIEW_DELAY_MS + 1)
    expect(toolPreviewStore.getState().preview?.label).toBe(`1333 tiles · Needs 1,333 stats · ${MAX_STAT} free`)
  })
  it('refuses a Player brush and a start on the player', () => {
    env = syntheticSetup()
    const p = board(env).stats[0]
    tool('fill').onPointerDown(pev({ x: p.x, y: p.y }), env.ctx)
    expect(env.get().view.hud?.text).toMatch(/player stays/)
    env.get().editor.setBrush({ element: E.PLAYER, colour: 0x1f }, 'pickup')
    tool('fill').onPointerDown(pev({ x: 3, y: 3 }), env.ctx)
    expect(env.get().view.hud?.text).toMatch(/exactly one player/)
    expect(env.get().history.past.length).toBe(0)
  })
})

describe('Eyedropper (UI-SPEC §7.7)', () => {
  it('picks the tile + stat template, then returns to the Pencil after the double-click window', () => {
    vi.useFakeTimers()
    env = setup({ boardIndex: 11 })
    env.registry.run('tool.eyedropper')
    const obj = board(env).stats[2]
    tool('eyedropper').onPointerDown(pev({ x: obj.x, y: obj.y }), env.ctx)
    expect(env.get().editor.brush.element).toBe(E.OBJECT)
    expect(env.get().editor.brush.stat?.code).toBe(obj.code)
    expect(env.get().editor.brush.stat?.codeSource).toBe('#2 @shooter')
    expect(env.get().editor.tool).toBe('eyedropper')
    vi.advanceTimersByTime(500)
    expect(env.get().editor.tool).toBe('pencil')
  })

  it('double-click on an Object opens its code; Alt+Shift picks the colour only', () => {
    env = setup({ boardIndex: 11 })
    env.get().prefs.set('stayOnEyedropper', true)
    env.registry.run('tool.eyedropper')
    const obj = board(env).stats[3]
    const e = tool('eyedropper')
    e.onPointerDown(pev({ x: obj.x, y: obj.y }, { clickCount: 2 }), env.ctx)
    expect(env.get().code.buffers).toEqual([expect.objectContaining({ boardIndex: 11, statIndex: 3 })])
    const before = env.get().editor.brush
    e.onPointerDown(pev({ x: obj.x, y: obj.y }, { alt: true, shift: true }), env.ctx)
    expect(env.get().editor.brush.element).toBe(before.element)
    expect(env.get().editor.tool).toBe('eyedropper')
  })
})

describe('Hand (UI-SPEC §7.9)', () => {
  it('pans pixel-exactly with client coordinates, or by whole cells without them', () => {
    env = syntheticSetup()
    env.get().view.setScroll(100, 100)
    const hand = tool('hand')
    hand.onPointerDown(pev({ x: 10, y: 10 }, { clientX: 500, clientY: 400 }), env.ctx)
    hand.onPointerMove(move({ x: 9, y: 10 }, { clientX: 480, clientY: 390, buttons: 1 }), env.ctx)
    expect(env.get().view.scroll).toEqual({ x: 120, y: 110 })
    hand.onPointerUp(pev({ x: 9, y: 10 }), env.ctx)
    env.get().view.setZoom(2)
    hand.onPointerDown(pev({ x: 10, y: 10 }), env.ctx)
    hand.onPointerMove(move({ x: 9, y: 10 }, { buttons: 1 }), env.ctx)
    expect(env.get().view.scroll).toEqual({ x: 136, y: 110 })
    hand.onPointerUp(pev({ x: 9, y: 10 }), env.ctx)
  })
})
