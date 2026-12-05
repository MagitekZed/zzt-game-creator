import { describe, expect, it, vi } from 'vitest'
import { CommandRegistry, isTextEditingChord, keySignature, keySpecMatches } from './commands'
import type { Command, KeyEventLike, KeySpec } from './commands'
import { formatKeySpec, formatKeys, keymapPresetInfo, keys, parseKeySpec } from './keymaps'
import { createAppStore } from './store'

function ev(key: string, init: Partial<KeyEventLike> = {}): KeyEventLike {
  const code =
    init.code ??
    (/^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^[0-9]$/.test(key) ? `Digit${key}` : key === ' ' ? 'Space' : key)
  return { key, code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...init }
}

function makeRegistry() {
  const store = createAppStore()
  const registry = new CommandRegistry({ getState: store.getState, platform: 'other' })
  return { store, registry }
}

function cmd(id: string, scope: Command['scope'], k: Command['keys'], extra: Partial<Command> = {}): Command {
  return { id, title: id, category: 'Test', scope, keys: k, run: () => {}, ...extra }
}

describe('parseKeySpec / formatKeySpec', () => {
  it('parses chords, digits, named keys and leaders', () => {
    expect(parseKeySpec('Ctrl+Shift+Z')).toEqual({ key: 'z', ctrl: true, shift: true })
    expect(parseKeySpec('Shift+1')).toEqual({ code: 'Digit1', shift: true })
    expect(parseKeySpec('Alt+Enter')).toEqual({ key: 'Enter', alt: true })
    expect(parseKeySpec('F5')).toEqual({ key: 'F5' })
    expect(parseKeySpec('Numpad8')).toEqual({ code: 'Numpad8' })
    expect(parseKeySpec('Space')).toEqual({ key: ' ' })
    expect(parseKeySpec('?')).toEqual({ key: '?' })
    expect(parseKeySpec('Ctrl+=')).toEqual({ key: '=', ctrl: true })
    expect(parseKeySpec('Ctrl++')).toEqual({ key: '+', ctrl: true })
    expect(parseKeySpec('O I')).toEqual({ key: 'i', leader: 'O' })
    expect(parseKeySpec('PgDn')).toEqual({ key: 'PageDown' })
    expect(() => parseKeySpec('Hyper+K')).toThrow()
    expect(() => parseKeySpec('')).toThrow()
  })

  it('formats for display (Windows/Linux and macOS)', () => {
    expect(formatKeySpec(parseKeySpec('Ctrl+Shift+Z'))).toBe('Ctrl+Shift+Z')
    expect(formatKeySpec(parseKeySpec('Shift+1'))).toBe('Shift+1')
    expect(formatKeySpec(parseKeySpec('O I'))).toBe('O I')
    expect(formatKeySpec(parseKeySpec('ArrowUp'))).toBe('↑')
    expect(formatKeySpec(parseKeySpec('Numpad8'))).toBe('Num 8')
    expect(formatKeySpec(parseKeySpec('Ctrl+K'), 'mac')).toBe('⌘K')
    expect(formatKeySpec(parseKeySpec('Ctrl+\\'), 'mac')).toBe('⌃\\')
    expect(formatKeys(keys('Ctrl+K', 'Ctrl+Shift+P'))).toBe('Ctrl+K, Ctrl+Shift+P')
  })

  it('has preset metadata (ZZT sets Always prompts)', () => {
    expect(keymapPresetInfo('zzt').placementPrompts).toBe('always')
    expect(keymapPresetInfo('modern').label).toBe('Modern')
  })
})

describe('keySpecMatches (§20.0)', () => {
  const m = (spec: string | KeySpec, e: KeyEventLike, platform: 'mac' | 'other' = 'other') =>
    keySpecMatches(typeof spec === 'string' ? parseKeySpec(spec) : spec, e, platform)

  it('letters match event.key case-insensitively with explicit Shift', () => {
    expect(m('C', ev('c'))).toBe(true)
    expect(m('C', ev('C', { shiftKey: true }))).toBe(false)
    expect(m('Shift+C', ev('C', { shiftKey: true }))).toBe(true)
    // Caps Lock: key 'C' without shift is still plain C.
    expect(m('C', ev('C'))).toBe(true)
    // AZERTY: the key labelled A sends key 'a' with code KeyQ.
    expect(m('A', ev('a', { code: 'KeyQ' }))).toBe(true)
  })

  it('digits match event.code (physical), including Shift+digit', () => {
    expect(m('1', ev('1'))).toBe(true)
    expect(m('Shift+1', ev('!', { code: 'Digit1', shiftKey: true }))).toBe(true)
    // AZERTY: Digit1 without shift produces '&'.
    expect(m('1', ev('&', { code: 'Digit1' }))).toBe(true)
    expect(m('1', ev('1', { code: 'Numpad1' }))).toBe(false)
  })

  it('symbols match event.key and ignore Shift unless stated', () => {
    expect(m('?', ev('?', { code: 'Slash', shiftKey: true }))).toBe(true)
    expect(m('`', ev('`', { code: 'Backquote' }))).toBe(true)
    expect(m('Ctrl+=', ev('+', { code: 'Equal', ctrlKey: true, shiftKey: true }))).toBe(false)
  })

  it('Alt chords match event.code (macOS Option changes key)', () => {
    expect(m('Alt+A', ev('å', { code: 'KeyA', altKey: true }))).toBe(true)
    expect(m('Alt+T', ev('†', { code: 'KeyT', altKey: true }))).toBe(true)
    expect(m('Alt+Enter', ev('Enter', { altKey: true }))).toBe(true)
  })

  it('Ctrl chords on non-Latin layouts fall back to code', () => {
    expect(m('Ctrl+Z', ev('я', { code: 'KeyZ', ctrlKey: true }))).toBe(true)
  })

  it('modifiers must match exactly', () => {
    expect(m('Ctrl+K', ev('k', { ctrlKey: true, shiftKey: true }))).toBe(false)
    expect(m('Ctrl+K', ev('k', { ctrlKey: true, altKey: true }))).toBe(false)
    expect(m('K', ev('k', { ctrlKey: true }))).toBe(false)
  })

  it('macOS: Ctrl means Cmd for Cmd-native chords only', () => {
    expect(m('Ctrl+Z', ev('z', { metaKey: true }), 'mac')).toBe(true)
    expect(m('Ctrl+Z', ev('z', { ctrlKey: true }), 'mac')).toBe(false)
    expect(m('Ctrl+\\', ev('\\', { ctrlKey: true }), 'mac')).toBe(true)
    expect(m('Ctrl+Enter', ev('Enter', { metaKey: true }), 'mac')).toBe(true)
  })

  it('named keys, Space, numpad codes', () => {
    expect(m('ArrowUp', ev('ArrowUp'))).toBe(true)
    expect(m('ArrowUp', ev('ArrowUp', { shiftKey: true }))).toBe(false)
    expect(m('Space', ev(' '))).toBe(true)
    expect(m('Escape', ev('Esc'))).toBe(true)
    expect(m('Numpad8', ev('8', { code: 'Numpad8' }))).toBe(true)
    expect(m('Numpad8', ev('ArrowUp', { code: 'Numpad8' }))).toBe(true)
    expect(m('F5', ev('F5'))).toBe(true)
  })

  it('leader specs ignore Shift unless stated', () => {
    expect(m('O I', ev('I', { shiftKey: true }))).toBe(true)
    expect(m('O I', ev('i'))).toBe(true)
  })

  it('isTextEditingChord', () => {
    expect(isTextEditingChord(ev('a'))).toBe(true)
    expect(isTextEditingChord(ev('ArrowLeft', { shiftKey: true }))).toBe(true)
    expect(isTextEditingChord(ev('z', { ctrlKey: true }))).toBe(true)
    expect(isTextEditingChord(ev('Z', { ctrlKey: true, shiftKey: true }))).toBe(true)
    expect(isTextEditingChord(ev('k', { ctrlKey: true }))).toBe(false)
    expect(isTextEditingChord(ev('Enter', { ctrlKey: true }))).toBe(false)
    expect(isTextEditingChord(ev('F5'))).toBe(false)
    expect(isTextEditingChord(ev('Escape'))).toBe(false)
  })

  it('keySignature canonicalises', () => {
    expect(keySignature(parseKeySpec('Shift+1'))).toBe(keySignature({ key: '1', shift: true }))
    expect(keySignature({ key: 'C' })).toBe(keySignature({ key: 'c' }))
  })
})

describe('CommandRegistry', () => {
  it('register / get / all / unregister; later registration wins with a warning', () => {
    const { registry } = makeRegistry()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const off = registry.register(cmd('a.one', 'global', {}))
    registry.register(cmd('a.two', 'global', {}))
    expect(registry.all().map((c) => c.id)).toEqual(['a.one', 'a.two'])
    const replacement = cmd('a.one', 'board', {})
    registry.register(replacement)
    expect(warn).toHaveBeenCalled()
    expect(registry.get('a.one')).toBe(replacement)
    off() // stale unregister must not remove the replacement
    expect(registry.get('a.one')).toBe(replacement)
    warn.mockRestore()
  })

  it('run respects enabled and returns whether it handled', () => {
    const { registry } = makeRegistry()
    const run = vi.fn()
    registry.register(cmd('x.ok', 'global', {}, { run }))
    registry.register(cmd('x.off', 'global', {}, { run, enabled: () => false }))
    registry.register(cmd('x.no', 'global', {}, { run: () => false }))
    registry.register(cmd('x.args', 'global', {}, { run: (ctx) => ctx.args === 7 }))
    expect(registry.run('x.ok')).toBe(true)
    expect(registry.run('x.off')).toBe(false)
    expect(registry.run('x.no')).toBe(false)
    expect(registry.run('x.args', { args: 7 })).toBe(true)
    expect(run).toHaveBeenCalledTimes(1)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(registry.run('nope')).toBe(false)
    warn.mockRestore()
  })

  it('keysFor falls back to modern; [] unbinds; overrides win', () => {
    const { registry } = makeRegistry()
    registry.register(cmd('fill', 'board', { modern: keys('F'), zzt: keys('X'), kevedit: keys('F') }))
    registry.register(cmd('undo', 'global', { modern: keys('Ctrl+Z') }))
    registry.register(cmd('rand', 'board', { modern: keys('Shift+F'), zzt: [] }))
    expect(registry.keysFor('undo', 'zzt')).toEqual(keys('Ctrl+Z'))
    expect(registry.keysFor('rand', 'zzt')).toEqual([])
    expect(registry.keysFor('fill', 'zzt')).toEqual(keys('X'))
    registry.setOverrides({ zzt: { fill: keys('Shift+X') } })
    expect(registry.keysFor('fill', 'zzt')).toEqual(keys('Shift+X'))
    expect(registry.keysFor('fill', 'modern')).toEqual(keys('F'))
  })

  it('match picks the binding of the active preset', () => {
    const { registry } = makeRegistry()
    registry.register(cmd('tool.fill', 'board', { modern: keys('G', 'Shift+5'), zzt: keys('Shift+5'), kevedit: keys('Shift+5') }))
    registry.register(cmd('fill.cursor', 'board', { modern: keys('F'), zzt: keys('X'), kevedit: keys('F') }))
    registry.register(cmd('colour.swap', 'board', { modern: keys('X'), zzt: [], kevedit: keys('R') }))
    expect(registry.match(ev('x'), 'board', 'modern')?.id).toBe('colour.swap')
    expect(registry.match(ev('x'), 'board', 'zzt')?.id).toBe('fill.cursor')
    expect(registry.match(ev('x'), 'board', 'kevedit')).toBeUndefined()
    expect(registry.match(ev('g'), 'board', 'zzt')).toBeUndefined()
    expect(registry.match(ev('%', { code: 'Digit5', shiftKey: true }), 'board', 'zzt')?.id).toBe('tool.fill')
  })

  it('scope rules: board keys only in board scope; global everywhere but dialog/playtest; specific scope wins', () => {
    const { registry } = makeRegistry()
    registry.register(cmd('tool.pencil', 'board', { modern: keys('B') }))
    registry.register(cmd('palette', 'global', { modern: keys('Ctrl+K') }))
    registry.register(cmd('code.find', 'code', { modern: keys('Ctrl+F') }))
    registry.register(cmd('board.find', 'global', { modern: keys('Ctrl+F') }))
    expect(registry.match(ev('b'), 'board', 'modern')?.id).toBe('tool.pencil')
    expect(registry.match(ev('b'), 'list', 'modern')).toBeUndefined()
    expect(registry.match(ev('k', { ctrlKey: true }), 'list', 'modern')?.id).toBe('palette')
    expect(registry.match(ev('k', { ctrlKey: true }), 'dialog', 'modern')).toBeUndefined()
    expect(registry.match(ev('k', { ctrlKey: true }), 'playtest', 'modern')).toBeUndefined()
    expect(registry.match(ev('f', { ctrlKey: true }), 'code', 'modern', { editable: true })?.id).toBe('code.find')
    expect(registry.match(ev('f', { ctrlKey: true }), 'board', 'modern')?.id).toBe('board.find')
  })

  it('editable targets keep text-editing chords; non-editing chords still fire', () => {
    const { registry } = makeRegistry()
    registry.register(cmd('edit.undo', 'global', { modern: keys('Ctrl+Z') }))
    registry.register(cmd('play', 'global', { modern: keys('Ctrl+Enter') }))
    registry.register(cmd('help', 'global', { modern: keys('?') }))
    expect(registry.match(ev('z', { ctrlKey: true }), 'text', 'modern', { editable: true })).toBeUndefined()
    expect(registry.match(ev('z', { ctrlKey: true }), 'board', 'modern')?.id).toBe('edit.undo')
    expect(registry.match(ev('Enter', { ctrlKey: true }), 'text', 'modern', { editable: true })?.id).toBe('play')
    // Plain printable global keys never fire outside the board (type-ahead in lists).
    expect(registry.match(ev('?', { shiftKey: true }), 'list', 'modern')).toBeUndefined()
    expect(registry.match(ev('?', { shiftKey: true }), 'board', 'modern')?.id).toBe('help')
  })

  it('Enter/Space on a focused button are left to the button', () => {
    const { registry } = makeRegistry()
    registry.register(cmd('apply', 'board', { modern: keys('Space', 'Enter') }))
    registry.register(cmd('open', 'list', { modern: keys('Enter') }))
    expect(registry.match(ev(' '), 'board', 'modern', { control: true })).toBeUndefined()
    expect(registry.match(ev(' '), 'board', 'modern')?.id).toBe('apply')
    expect(registry.match(ev('Enter'), 'list', 'modern', { control: true })?.id).toBe('open')
  })

  it('focused controls keep Tab; arrow-key widgets (tabs, radios, menus) keep arrows/Home/End/PgUp/PgDn (review fix)', () => {
    const { registry } = makeRegistry()
    registry.register(cmd('mode.draw', 'board', { modern: keys('Tab') }))
    registry.register(cmd('cursor.left', 'board', { modern: keys('ArrowLeft') }))
    registry.register(cmd('cursor.home', 'board', { modern: keys('Home') }))
    registry.register(cmd('board.next', 'board', { modern: keys('PageDown') }))
    registry.register(cmd('tool.pencil', 'board', { modern: keys('B') }))
    registry.register(cmd('follow.west', 'board', { modern: keys('Ctrl+ArrowLeft') }))
    // Plain button: Tab moves focus, arrows still drive the board.
    expect(registry.match(ev('Tab'), 'board', 'modern', { control: true })).toBeUndefined()
    expect(registry.match(ev('Tab', { shiftKey: true }), 'board', 'modern', { control: true })).toBeUndefined()
    expect(registry.match(ev('ArrowLeft'), 'board', 'modern', { control: true })?.id).toBe('cursor.left')
    // A tab / radio / menu item: navigation keys belong to the widget; letters and chords still reach the board.
    const composite = { control: true, composite: true }
    expect(registry.match(ev('ArrowLeft'), 'board', 'modern', composite)).toBeUndefined()
    expect(registry.match(ev('Home'), 'board', 'modern', composite)).toBeUndefined()
    expect(registry.match(ev('PageDown'), 'board', 'modern', composite)).toBeUndefined()
    expect(registry.match(ev('Tab'), 'board', 'modern', composite)).toBeUndefined()
    expect(registry.match(ev('b'), 'board', 'modern', composite)?.id).toBe('tool.pencil')
    expect(registry.match(ev('ArrowLeft', { ctrlKey: true }), 'board', 'modern', composite)?.id).toBe('follow.west')
    // Without a focused control the board gets everything.
    expect(registry.match(ev('Tab'), 'board', 'modern')?.id).toBe('mode.draw')
    expect(registry.match(ev('ArrowLeft'), 'board', 'modern')?.id).toBe('cursor.left')
  })

  it('leader specs match only while the leader is armed', () => {
    const { registry } = makeRegistry()
    registry.register(cmd('overlay.grid', 'global', { modern: keys('O G', "Ctrl+'") }))
    registry.register(cmd('tool.fill', 'board', { modern: keys('G') }))
    expect(registry.match(ev('g'), 'board', 'modern')?.id).toBe('tool.fill')
    expect(registry.match(ev('g'), 'board', 'modern', { leader: 'O' })?.id).toBe('overlay.grid')
    expect(registry.match(ev("'", { ctrlKey: true, code: 'Quote' }), 'list', 'modern')?.id).toBe('overlay.grid')
  })

  it('never matches while composing', () => {
    const { registry } = makeRegistry()
    registry.register(cmd('t', 'board', { modern: keys('T') }))
    expect(registry.match(ev('t', { isComposing: true }), 'board', 'modern')).toBeUndefined()
    expect(registry.match(ev('Process', { keyCode: 229 }), 'board', 'modern')).toBeUndefined()
  })

  it('phase separates capture and bubble commands', () => {
    const { registry } = makeRegistry()
    registry.register(cmd('esc', 'global', { modern: keys('Escape') }, { phase: 'bubble' }))
    expect(registry.match(ev('Escape'), 'board', 'modern')).toBeUndefined()
    expect(registry.match(ev('Escape'), 'board', 'modern', { phase: 'bubble' })?.id).toBe('esc')
  })

  it('conflicts lists clashing bindings in overlapping scopes', () => {
    const { registry } = makeRegistry()
    registry.register(cmd('a', 'board', { modern: keys('X') }))
    registry.register(cmd('b', 'board', { modern: keys('X') }))
    registry.register(cmd('c', 'list', { modern: keys('Ctrl+D') }))
    registry.register(cmd('d', 'code', { modern: keys('Ctrl+D') }))
    expect(registry.conflicts('modern')).toEqual([{ signature: keySignature({ key: 'x' }), ids: ['a', 'b'] }])
  })

  it('notifies subscribers on changes', () => {
    const { registry } = makeRegistry()
    const listener = vi.fn()
    const off = registry.subscribe(listener)
    const v = registry.version()
    registry.register(cmd('a', 'board', {}))
    registry.setOverrides({ modern: {} })
    expect(listener).toHaveBeenCalledTimes(2)
    expect(registry.version()).toBe(v + 2)
    off()
  })
})
