import { afterEach, describe, expect, it } from 'vitest'
import { E } from '../../../core/elements'
import type { KeyEventLike } from '../../../state/commands'
import type { KeymapPreset } from '../../../state/types'
import { wp3Commands } from '../commands'
import { getToolModule } from '../toolRegistry'
import { toolPreviewStore } from '../types'
import type { TestEnv } from './helpers'
import { syntheticSetup, tile } from './helpers'

let env: TestEnv | null = null
afterEach(() => {
  env?.dispose()
  env = null
})

/** BUILD-PLAN §5, row WP3. */
const CATALOGUE = [
  'tool.select',
  'tool.pencil',
  'tool.eraser',
  'tool.line',
  'tool.rect',
  'tool.fill',
  'tool.eyedropper',
  'tool.text',
  'tool.hand',
  'draw.toggleMode',
  'draw.applyAtCursor',
  'draw.inspectAtCursor',
  'draw.pickUp',
  'draw.erase',
  'draw.fill',
  'draw.randomFill',
  'menu.items',
  'menu.creatures',
  'menu.terrain',
  'draw.textMode',
  'edit.cut',
  'edit.copy',
  'edit.paste',
  'edit.pasteInPlace',
  'edit.duplicate',
  'edit.delete',
  'edit.selectAll',
  'edit.selectSimilar',
  'edit.selectFlood',
  'edit.deselect',
  'selection.move',
  'selection.nudgeUp',
  'selection.nudgeDown',
  'selection.nudgeLeft',
  'selection.nudgeRight',
  'selection.outline',
  'selection.fillWithBrush',
  'selection.recolour',
  'player.moveHere',
]

function ev(k: string, o: Partial<KeyEventLike> = {}): KeyEventLike {
  const code = o.code ?? (/^[a-z]$/i.test(k) ? `Key${k.toUpperCase()}` : /^[0-9]$/.test(k) ? `Digit${k}` : '')
  return { key: k, code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...o }
}

function matched(e: TestEnv, k: KeyEventLike, preset: KeymapPreset): string | undefined {
  return e.registry.match(k, 'board', preset)?.id
}

describe('WP3 commands (BUILD-PLAN §5)', () => {
  it('registers every catalogue ID exactly once', () => {
    const ids = wp3Commands().map((c) => c.id)
    for (const id of CATALOGUE) expect(ids).toContain(id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('tool keys per preset (§2.6, §20.2): letters in Modern only, Shift+1…9 everywhere', () => {
    env = syntheticSetup()
    expect(matched(env, ev('v'), 'modern')).toBe('tool.select')
    expect(matched(env, ev('b'), 'modern')).toBe('tool.pencil')
    expect(matched(env, ev('h'), 'modern')).toBe('tool.hand')
    expect(matched(env, ev('!', { code: 'Digit1', shiftKey: true }), 'modern')).toBe('tool.pencil')
    expect(matched(env, ev('^', { code: 'Digit6', shiftKey: true }), 'zzt')).toBe('tool.select')
    expect(matched(env, ev('(', { code: 'Digit9', shiftKey: true }), 'kevedit')).toBe('tool.hand')
    expect(matched(env, ev('v'), 'zzt')).toBeUndefined()
    expect(matched(env, ev('b'), 'kevedit')).toBeUndefined()
  })

  it('keyboard drawing keys per preset', () => {
    env = syntheticSetup()
    expect(matched(env, ev(' ', { code: 'Space' }), 'modern')).toBe('draw.applyAtCursor')
    expect(matched(env, ev('Tab', { code: 'Tab' }), 'zzt')).toBe('draw.toggleMode')
    expect(matched(env, ev('Enter', { code: 'Enter' }), 'kevedit')).toBe('draw.inspectAtCursor')
    expect(matched(env, ev('Insert'), 'modern')).toBe('draw.pickUp')
    expect(matched(env, ev('Backspace'), 'modern')).toBe('draw.erase')
    expect(matched(env, ev('f'), 'modern')).toBe('draw.fill')
    expect(matched(env, ev('x'), 'zzt')).toBe('draw.fill')
    expect(matched(env, ev('f'), 'kevedit')).toBe('draw.fill')
    expect(matched(env, ev('F', { code: 'KeyF', shiftKey: true }), 'kevedit')).toBe('draw.randomFill')
    expect(matched(env, ev('F', { code: 'KeyF', shiftKey: true }), 'zzt')).toBeUndefined()
    expect(matched(env, ev('F2'), 'modern')).toBe('menu.creatures')
    expect(matched(env, ev('F4'), 'zzt')).toBe('draw.textMode')
    expect(matched(env, ev('m'), 'modern')).toBe('selection.move')
    expect(matched(env, ev('m'), 'zzt')).toBeUndefined()
    expect(matched(env, ev('x'), 'kevedit')).toBe('edit.selectFlood')
    expect(matched(env, ev('X', { code: 'KeyX', shiftKey: true }), 'kevedit')).toBe('edit.selectSimilar')
    expect(matched(env, ev('e'), 'kevedit')).toBe('selection.outline')
    expect(matched(env, ev('ArrowLeft', { altKey: true }), 'modern')).toBe('selection.nudgeLeft')
    expect(matched(env, ev('c', { ctrlKey: true }), 'modern')).toBe('edit.copy')
    expect(matched(env, ev('V', { code: 'KeyV', ctrlKey: true, shiftKey: true }), 'zzt')).toBe('edit.pasteInPlace')
    expect(matched(env, ev('d', { ctrlKey: true }), 'kevedit')).toBe('edit.duplicate')
    expect(matched(env, ev('a', { ctrlKey: true }), 'modern')).toBe('edit.selectAll')
  })

  it('no key conflicts with WP0a’s commands in any preset', () => {
    env = syntheticSetup()
    const mine = new Set(wp3Commands().map((c) => c.id))
    for (const preset of ['modern', 'zzt', 'kevedit'] as const) {
      const clashes = env.registry.conflicts(preset).filter((c) => c.ids.some((id) => mine.has(id)))
      expect(clashes).toEqual([])
    }
  })

  it('switching tools cancels gestures, updates the hint, and the active key toggles Rectangle/Fill options', () => {
    env = syntheticSetup()
    env.registry.run('tool.fill')
    expect(env.get().editor.tool).toBe('fill')
    expect(toolPreviewStore.getState().hint).toMatch(/ZZT match/)
    env.registry.run('tool.fill')
    expect(env.get().editor.toolOptions.fillMode).toBe('sameElement')
    expect(env.registry.isChecked('tool.fill')).toBe(true)
    getToolModule('line')!.onPointerDown({ cell: { x: 5, y: 5 }, inside: true, button: 0, buttons: 1, shift: false, ctrl: false, alt: false, meta: false, pointerType: 'mouse', timeStamp: 1 }, env.ctx)
    env.registry.run('tool.pencil')
    expect(toolPreviewStore.getState().preview).toBeNull()
  })

  it('selection commands are disabled without a selection; player.moveHere moves stat 0', () => {
    env = syntheticSetup()
    for (const id of ['edit.cut', 'edit.copy', 'edit.duplicate', 'selection.move', 'selection.outline', 'selection.fillWithBrush', 'selection.recolour', 'edit.deselect']) {
      expect(env.registry.isEnabled(id, { source: 'menu' })).toBe(false)
    }
    expect(env.registry.isEnabled('edit.paste', { source: 'menu' })).toBe(false)
    expect(env.registry.isEnabled('edit.paste', { source: 'key' })).toBe(true)
    env.registry.run('player.moveHere', { args: { x: 4, y: 4 } })
    expect(tile(env, 4, 4).element).toBe(E.PLAYER)
    expect(env.registry.isEnabled('player.moveHere', { args: { x: 4, y: 4 } })).toBe(false)
  })

  it('Outline and Recolour act on the selection', () => {
    env = syntheticSetup()
    env.get().editor.setSelection(null)
    env.registry.run('edit.selectAll')
    env.get().editor.setChoice({ fg: 9, bg: 0, blink: false })
    env.registry.run('selection.recolour')
    expect(tile(env, 1, 1)).toEqual({ element: E.NORMAL, colour: 0x09 })
    env.get().editor.setElement(E.WATER, 'palette')
    env.registry.run('selection.outline')
    expect(tile(env, 1, 1).element).toBe(E.WATER)
    expect(tile(env, 2, 2).element).toBe(0)
  })
})
