import { afterEach, describe, expect, it, vi } from 'vitest'
import { CommandRegistry } from '../../state/commands'
import type { Command } from '../../state/commands'
import { keys } from '../../state/keymaps'
import { storeWith } from '../../state/testUtils'
import { createKeyDispatcher } from './dispatcher'
import type { DispatchEvent } from './dispatcher'
import { clearKeyLayers, pushKeyLayer } from './layers'
import type { TargetInfo } from './scope'
import { EMPTY_TARGET } from './scope'

interface FakeEvent extends DispatchEvent {
  prevented: boolean
  stopped: boolean
}

function key(k: string, init: Partial<DispatchEvent> = {}): FakeEvent {
  const code = /^[a-z]$/i.test(k) ? `Key${k.toUpperCase()}` : /^[0-9]$/.test(k) ? `Digit${k}` : k
  const e: FakeEvent = {
    key: k,
    code,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    repeat: false,
    isComposing: false,
    defaultPrevented: false,
    prevented: false,
    stopped: false,
    ...init,
    preventDefault() {
      e.prevented = true
    },
    stopPropagation() {
      e.stopped = true
    },
  }
  return e
}

function setup(target: TargetInfo = EMPTY_TARGET) {
  const store = storeWith()
  const registry = new CommandRegistry({ getState: store.getState, platform: 'other' })
  let info = target
  const markKey = vi.fn()
  const d = createKeyDispatcher({ registry, getState: store.getState, describe: () => info, markKey })
  const add = (c: Partial<Command> & Pick<Command, 'id' | 'scope' | 'keys'>) => {
    const run = vi.fn(c.run ?? (() => {}))
    registry.register({ title: c.id, category: 'Test', ...c, run })
    return run
  }
  return { store, registry, d, add, markKey, setTarget: (t: TargetInfo) => (info = t) }
}

afterEach(() => clearKeyLayers())

describe('createKeyDispatcher', () => {
  it('runs the matched command and consumes the key; unmatched keys pass through untouched', () => {
    const { d, add } = setup()
    const run = add({ id: 'tool.pencil', scope: 'board', keys: { modern: keys('B') } })
    const e = key('b')
    expect(d.handleCapture(e)).toBe(true)
    expect(run).toHaveBeenCalledOnce()
    expect(e.prevented && e.stopped).toBe(true)
    const other = key('q')
    expect(d.handleCapture(other)).toBe(false)
    expect(other.prevented).toBe(false)
  })

  it('on Home (focus on <body>) board keys never fire; global chords still do', () => {
    const { d, add, store } = setup()
    const erase = add({ id: 'draw.erase', scope: 'board', keys: { modern: keys('Delete') } })
    const palette = add({ id: 'view.commandPalette', scope: 'global', keys: { modern: keys('Ctrl+K') } })
    store.getState().view.setScreen('home')
    const e = key('Delete')
    expect(d.handleCapture(e)).toBe(false)
    expect(erase).not.toHaveBeenCalled()
    expect(e.prevented).toBe(false)
    d.handleCapture(key('k', { ctrlKey: true }))
    expect(palette).toHaveBeenCalledOnce()
    store.getState().view.setScreen('editor')
    d.handleCapture(key('Delete'))
    expect(erase).toHaveBeenCalledOnce()
  })

  it('does not preventDefault when the command declines (returns false)', () => {
    const { d, add } = setup()
    add({ id: 'maybe', scope: 'board', keys: { modern: keys('M') }, run: () => false })
    const e = key('m')
    expect(d.handleCapture(e)).toBe(false)
    expect(e.prevented).toBe(false)
  })

  it('uses the active preset', () => {
    const { d, add, store } = setup()
    const fill = add({ id: 'fill', scope: 'board', keys: { modern: keys('F'), zzt: keys('X') } })
    store.getState().prefs.set('keymap', 'zzt')
    d.handleCapture(key('f'))
    expect(fill).not.toHaveBeenCalled()
    d.handleCapture(key('x'))
    expect(fill).toHaveBeenCalledOnce()
  })

  it('board keys do not fire in text inputs; non-editing global chords do', () => {
    const { d, add, setTarget } = setup()
    const tool = add({ id: 'tool', scope: 'board', keys: { modern: keys('B') } })
    const undo = add({ id: 'undo', scope: 'global', keys: { modern: keys('Ctrl+Z') } })
    const save = add({ id: 'save', scope: 'global', keys: { modern: keys('Ctrl+S') } })
    setTarget({ domScopes: [], editable: true, control: false, region: 'rightDock' })
    const typed = key('b')
    expect(d.handleCapture(typed)).toBe(false)
    expect(typed.prevented).toBe(false)
    expect(d.handleCapture(key('z', { ctrlKey: true }))).toBe(false)
    expect(d.handleCapture(key('s', { ctrlKey: true }))).toBe(true)
    expect(tool).not.toHaveBeenCalled()
    expect(undo).not.toHaveBeenCalled()
    expect(save).toHaveBeenCalledOnce()
  })

  it('modal dialogs and playtest block global commands', () => {
    const { d, add, store } = setup()
    const palette = add({ id: 'palette', scope: 'global', keys: { modern: keys('Ctrl+K') } })
    store.getState().view.openDialog({ kind: 'settings' })
    expect(d.handleCapture(key('k', { ctrlKey: true }))).toBe(false)
    store.setState((s) => ({ view: { ...s.view, dialogs: [] }, playtest: { ...s.playtest, status: 'running' } }))
    expect(d.handleCapture(key('k', { ctrlKey: true }))).toBe(false)
    expect(palette).not.toHaveBeenCalled()
  })

  it('auto-repeat only runs commands that allow it, but the key is still consumed', () => {
    const { d, add } = setup()
    const toggle = add({ id: 'toggle', scope: 'board', keys: { modern: keys('K') } })
    const move = add({ id: 'move', scope: 'board', keys: { modern: keys('ArrowUp') }, repeat: true })
    const held = key('k', { repeat: true })
    expect(d.handleCapture(held)).toBe(true)
    expect(held.prevented).toBe(true)
    expect(toggle).not.toHaveBeenCalled()
    d.handleCapture(key('ArrowUp', { repeat: true }))
    expect(move).toHaveBeenCalledOnce()
  })

  it('disabled commands: chords are swallowed (no browser default), plain keys pass', () => {
    const { d, add } = setup()
    add({ id: 'save', scope: 'global', keys: { modern: keys('Ctrl+S') }, enabled: () => false })
    add({ id: 'del', scope: 'board', keys: { modern: keys('Delete') }, enabled: () => false })
    const chord = key('s', { ctrlKey: true })
    expect(d.handleCapture(chord)).toBe(true)
    expect(chord.prevented).toBe(true)
    const plain = key('Delete')
    expect(d.handleCapture(plain)).toBe(false)
    expect(plain.prevented).toBe(false)
  })

  it('sets keyboard modality and marks the key time for cursor keys in board scope', () => {
    const { d, store, markKey } = setup()
    store.getState().editor.setModality('mouse')
    d.handleCapture(key('ArrowLeft'))
    expect(store.getState().editor.modality).toBe('keyboard')
    expect(markKey).toHaveBeenCalledOnce()
  })

  it('overlay leader: the next key fires a leader binding; unlisted keys and Esc only disarm', () => {
    const { d, add, store } = setup()
    add({ id: 'leader', scope: 'board', keys: { modern: keys('O') }, run: (ctx) => ctx.get().editor.setLeader('O') })
    const grid = add({ id: 'grid', scope: 'global', keys: { modern: keys('O G') } })
    const fill = add({ id: 'fill', scope: 'board', keys: { modern: keys('G') } })
    d.handleCapture(key('o'))
    expect(store.getState().editor.leader).toBe('O')
    expect(d.handleCapture(key('g'))).toBe(true)
    expect(grid).toHaveBeenCalledOnce()
    expect(fill).not.toHaveBeenCalled()
    expect(store.getState().editor.leader).toBeNull()

    d.handleCapture(key('o'))
    const unlisted = key('q')
    expect(d.handleCapture(unlisted)).toBe(true)
    expect(store.getState().editor.leader).toBeNull()

    d.handleCapture(key('o'))
    d.handleCapture(key('Shift', { shiftKey: true }))
    expect(store.getState().editor.leader).toBe('O')
    expect(d.handleCapture(key('Escape'))).toBe(true)
    expect(store.getState().editor.leader).toBeNull()
    expect(fill).not.toHaveBeenCalled()
  })

  it('key layers see keys first', () => {
    const { d, add } = setup()
    const tool = add({ id: 'tool', scope: 'board', keys: { modern: keys('L') } })
    const onKeyDown = vi.fn((e: { key: string }) => e.key === 'l')
    const pop = pushKeyLayer({ id: 'fmenu', scope: 'popover', onKeyDown })
    expect(d.handleCapture(key('l'))).toBe(true)
    expect(tool).not.toHaveBeenCalled()
    pop()
    d.handleCapture(key('l'))
    expect(tool).toHaveBeenCalledOnce()
  })

  it('bubble phase: runs bubble commands only if nobody prevented the event', () => {
    const { d, add } = setup()
    const esc = add({ id: 'esc', scope: 'global', keys: { modern: keys('Escape') }, phase: 'bubble' })
    expect(d.handleCapture(key('Escape'))).toBe(false)
    expect(d.handleBubble(key('Escape', { defaultPrevented: true }))).toBe(false)
    expect(esc).not.toHaveBeenCalled()
    expect(d.handleBubble(key('Escape'))).toBe(true)
    expect(esc).toHaveBeenCalledOnce()
  })

  it('ignores IME composition and lone modifiers', () => {
    const { d, add } = setup()
    const t = add({ id: 't', scope: 'board', keys: { modern: keys('T') } })
    expect(d.handleCapture(key('t', { isComposing: true }))).toBe(false)
    expect(d.handleCapture(key('Control', { ctrlKey: true }))).toBe(false)
    expect(t).not.toHaveBeenCalled()
  })
})
