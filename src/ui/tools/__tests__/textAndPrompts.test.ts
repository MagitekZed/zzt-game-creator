import { afterEach, describe, expect, it, vi } from 'vitest'
import { E } from '../../../core/elements'
import { statAt } from '../../../core/ops'
import { getToolModule } from '../toolRegistry'
import { textModeStore, typeTextLines } from '../textMode'
import { concludePlacement, placeSingle, promptDecision, promptStyle } from '../placementPrompt'
import type { TestEnv } from './helpers'
import { board, historyLabels, key, layerKey, pev, setup, syntheticSetup, tile } from './helpers'

let env: TestEnv | null = null
afterEach(() => {
  env?.dispose()
  env = null
  vi.useRealTimers()
})

function typeString(s: string): void {
  for (const ch of s) layerKey(key(ch))
}

describe('Text mode (UI-SPEC §7.8)', () => {
  it('F4 starts typing at the cursor: text tiles hold the character, the element is the text colour', () => {
    env = syntheticSetup()
    env.get().editor.setCursor(5, 5)
    env.registry.run('draw.textMode', { source: 'key' })
    expect(env.get().editor.mode).toBe('text')
    typeString('Hi!')
    expect(tile(env, 5, 5)).toEqual({ element: E.TEXT_YELLOW, colour: 'H'.charCodeAt(0) })
    expect(tile(env, 7, 5)).toEqual({ element: E.TEXT_YELLOW, colour: '!'.charCodeAt(0) })
    expect(env.get().editor.cursor).toEqual({ x: 8, y: 5 })
    // One session = one undo step.
    expect(historyLabels(env)).toEqual(['Type text'])
    env.registry.run('draw.textMode', { source: 'key' })
    expect(env.get().editor.mode).toBe('normal')
  })

  it('converts Unicode with a CP437 equivalent and refuses the rest with a caret shake', () => {
    env = syntheticSetup()
    env.get().editor.setCursor(5, 5)
    env.registry.run('draw.textMode', { source: 'key' })
    layerKey(key('é'))
    expect(tile(env, 5, 5).colour).toBe(0x82)
    const shake = textModeStore.getState().shakeId
    layerKey(key('€'))
    expect(textModeStore.getState().shakeId).toBe(shake + 1)
    expect(env.get().view.hud?.text).toBe("'€' isn't in ZZT's character set")
    expect(env.get().editor.cursor.x).toBe(6)
  })

  it('Enter: new line at the start column (Modern); ZZT preset exits', () => {
    env = syntheticSetup()
    env.get().editor.setCursor(10, 5)
    env.registry.run('draw.textMode', { source: 'key' })
    typeString('ab')
    layerKey(key('Enter'))
    expect(env.get().editor.cursor).toEqual({ x: 10, y: 6 })
    typeString('c')
    expect(tile(env, 10, 6).colour).toBe('c'.charCodeAt(0))
    env.get().prefs.set('keymap', 'zzt')
    layerKey(key('Enter'))
    expect(env.get().editor.mode).toBe('normal')
  })

  it('Backspace clears the cell to the left (erase semantics) and moves there; Del clears at the caret', () => {
    env = syntheticSetup()
    env.get().editor.setCursor(10, 5)
    env.registry.run('draw.textMode', { source: 'key' })
    typeString('abc')
    layerKey(key('Backspace'))
    expect(tile(env, 12, 5)).toEqual({ element: E.EMPTY, colour: 'c'.charCodeAt(0) })
    expect(env.get().editor.cursor.x).toBe(12)
    layerKey(key('ArrowLeft'))
    expect(env.get().editor.cursor.x).toBe(12)
    env.registry.run('cursor.moveLeft', { scope: 'board' })
    layerKey(key('Delete'))
    expect(tile(env, 11, 5).element).toBe(E.EMPTY)
  })

  it('skips the player cell and stops at column 60', () => {
    env = syntheticSetup()
    const p = board(env).stats[0]
    env.get().editor.setCursor(p.x - 1, p.y)
    env.registry.run('draw.textMode', { source: 'key' })
    typeString('xyz')
    expect(tile(env, p.x, p.y).element).toBe(E.PLAYER)
    expect(tile(env, p.x + 1, p.y).colour).toBe('z'.charCodeAt(0))
    env.get().editor.setCursor(60, 3)
    typeString('pq')
    expect(tile(env, 60, 3).colour).toBe('q'.charCodeAt(0))
    expect(env.get().editor.cursor.x).toBe(60)
  })

  it('Alt+C cycles the text colour; Alt+A asks for the CP437 picker', () => {
    env = syntheticSetup()
    env.registry.run('draw.textMode', { source: 'key' })
    layerKey(key('c', { altKey: true, code: 'KeyC' }))
    expect(env.get().editor.choice.fg).toBe(15)
    layerKey(key('c', { altKey: true, code: 'KeyC' }))
    expect(env.get().editor.choice.fg).toBe(9)
    layerKey(key('a', { altKey: true, code: 'KeyA' }))
    expect(textModeStore.getState().pickerOpen).toBe(true)
  })

  it('a Text-tool click starts typing there; Esc leaves Text mode', () => {
    env = syntheticSetup()
    env.registry.run('tool.text')
    getToolModule('text')!.onPointerDown(pev({ x: 20, y: 20 }), env.ctx)
    expect(env.get().editor.mode).toBe('text')
    expect(env.get().editor.textCaret).toMatchObject({ x: 20, y: 20, startX: 20 })
    layerKey(key('Escape'))
    expect(env.get().editor.mode).toBe('normal')
  })

  it('pasted plain text is typed line by line (one undo step)', () => {
    env = syntheticSetup()
    env.get().editor.setCursor(5, 5)
    env.registry.run('draw.textMode', { source: 'key' })
    typeTextLines(env.get, 'ab\r\ncd')
    expect(tile(env, 5, 6).colour).toBe('c'.charCodeAt(0))
    expect(env.get().editor.cursor).toEqual({ x: 7, y: 6 })
    expect(env.get().history.past.length).toBe(1)
  })

  it('a pause of 2 s ends the text session’s undo step', () => {
    vi.useFakeTimers()
    env = syntheticSetup()
    env.get().editor.setCursor(5, 5)
    env.registry.run('draw.textMode', { source: 'key' })
    typeString('a')
    vi.setSystemTime(Date.now() + 2500)
    typeString('b')
    expect(env.get().history.past.length).toBe(2)
  })
})

describe('Placement prompts (UI-SPEC §10.4)', () => {
  it('decision matrix: Never / Essentials / Always', () => {
    env = syntheticSetup()
    const s = () => env!.get()
    env.get().prefs.set('placementPrompts', 'never')
    expect(promptDecision(s(), E.PASSAGE, 'click')).toBe('none')
    env.get().prefs.set('placementPrompts', 'essentials')
    expect(promptDecision(s(), E.PASSAGE, 'click')).toBe('prompt')
    expect(promptDecision(s(), E.PASSAGE, 'key')).toBe('prompt')
    expect(promptDecision(s(), E.PASSAGE, 'plot')).toBe('none')
    expect(promptDecision(s(), E.OBJECT, 'menu')).toBe('inspect')
    expect(promptDecision(s(), E.LION, 'menu')).toBe('none')
    env.get().prefs.set('placementPrompts', 'always')
    expect(promptDecision(s(), E.LION, 'menu')).toBe('prompt')
    expect(promptDecision(s(), E.LION, 'click')).toBe('none')
    expect(promptDecision(s(), E.BOMB, 'menu')).toBe('none')
    expect(promptDecision(s(), E.SOLID, 'menu')).toBe('none')
    expect(promptDecision(s(), E.PLAYER, 'menu')).toBe('none')
  })

  it('Always: the prompt walks ZZT’s fields; Enter advances and commits once; Esc removes with no history', () => {
    env = syntheticSetup()
    env.get().prefs.set('placementPrompts', 'always')
    env.get().editor.setElement(E.TIGER, 'menu')
    placeSingle(env.get, { x: 9, y: 9 }, 'menu')
    expect(env.get().editor.placementPrompt).toMatchObject({ element: E.TIGER, fields: ['p1', 'p2', 'bulletType'], step: 0 })
    expect(promptStyle(env.get())).toBe('banner')
    env.registry.run('draw.inspectAtCursor', { source: 'key' })
    env.registry.run('draw.inspectAtCursor', { source: 'key' })
    expect(env.get().editor.placementPrompt?.step).toBe(2)
    env.registry.run('draw.inspectAtCursor', { source: 'key' })
    expect(env.get().editor.placementPrompt).toBeNull()
    expect(historyLabels(env)).toEqual(['Place Tiger'])

    placeSingle(env.get, { x: 11, y: 9 }, 'menu')
    env.registry.run('app.escape', { scope: 'board' })
    expect(tile(env, 11, 9).element).toBe(0)
    expect(historyLabels(env)).toEqual(['Place Tiger'])
  })

  it('Essentials: a passage opens the destination popover style; accepting keeps it', () => {
    env = syntheticSetup()
    env.get().editor.setElement(E.PASSAGE, 'palette')
    placeSingle(env.get, { x: 9, y: 9 }, 'palette')
    expect(promptStyle(env.get())).toBe('passagePopover')
    env.get().editor.acceptPrompt()
    expect(tile(env, 9, 9).element).toBe(E.PASSAGE)
    expect(env.get().history.past.length).toBe(1)
  })

  it('Essentials: an Object is inspected with "Enter to write its program"; the setting opens its code', () => {
    env = syntheticSetup()
    env.get().prefs.set('openCodeAfterPlacing', true)
    env.get().editor.setElement(E.OBJECT, 'palette')
    placeSingle(env.get, { x: 9, y: 9 }, 'palette')
    const si = statAt(board(env), 9, 9)
    expect(env.get().editor.inspected).toMatchObject({ x: 9, y: 9, statIndex: si })
    expect(env.get().code.buffers).toEqual([expect.objectContaining({ boardIndex: 1, statIndex: si })])
  })

  it('a refused placement (player cell) opens nothing and adds no history', () => {
    env = syntheticSetup()
    const p = board(env).stats[0]
    env.get().editor.setElement(E.LION, 'menu')
    expect(placeSingle(env.get, { x: p.x, y: p.y }, 'menu')).toBe(false)
    expect(env.get().editor.placementPrompt).toBeNull()
    expect(env.get().doc.txn).toBeNull()
  })

  it('concludePlacement commits when nothing needs asking', () => {
    env = setup({ boardIndex: 6 })
    env.get().doc.begin('Place Gem')
    env.get().doc.update((w) => w)
    expect(concludePlacement(env.get, { boardIndex: 6, x: 3, y: 3 }, E.GEM, 'menu')).toBe('none')
    expect(env.get().doc.txn).toBeNull()
  })
})
