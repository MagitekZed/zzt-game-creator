// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { E } from '../../../core/elements'
import { rectSelection } from '../../../state/slices/editor'
import { createKeyDispatcher } from '../../input/dispatcher'
import type { DispatchEvent } from '../../input/dispatcher'
import { CLIP_STORAGE_KEY, clipboardClip, encodeClip, installClipboardListeners, resetClipboard } from '../clipboardService'
import { copySelectionClip } from '../floatOps'
import { setup, syntheticSetup, tile } from './helpers'
import type { TestEnv } from './helpers'

let env: TestEnv | null = null
let cleanup: (() => void)[] = []
afterEach(() => {
  for (const c of cleanup) c()
  cleanup = []
  env?.dispose()
  env = null
  document.body.innerHTML = ''
})

function boardEl(): HTMLElement {
  const el = document.createElement('div')
  el.setAttribute('data-scope', 'board')
  el.setAttribute('data-region', 'board')
  el.tabIndex = 0
  document.body.appendChild(el)
  return el
}

function keydown(target: EventTarget, init: Partial<KeyboardEventInit> & { key: string }): { ev: DispatchEvent; prevented: boolean } {
  const out = { prevented: false, ev: null as unknown as DispatchEvent }
  out.ev = {
    key: init.key,
    code: init.code ?? '',
    ctrlKey: init.ctrlKey ?? false,
    shiftKey: init.shiftKey ?? false,
    altKey: init.altKey ?? false,
    metaKey: init.metaKey ?? false,
    repeat: false,
    target,
    preventDefault() {
      out.prevented = true
    },
    stopPropagation() {},
  }
  return out
}

describe('key routing through the InputDispatcher (§4.1, §20.2)', () => {
  it('float scope overrides board keys: T toggles "Skip empty" instead of picking the Text tool', () => {
    env = syntheticSetup()
    const d = createKeyDispatcher({ registry: env.registry, getState: env.get, markKey: () => {} })
    const el = boardEl()
    el.focus()
    env.get().editor.setSelection(rectSelection({ x: 2, y: 2 }, { x: 3, y: 3 }))
    const m = keydown(el, { key: 'm', code: 'KeyM' })
    d.handleCapture(m.ev)
    expect(m.prevented).toBe(true)
    expect(env.get().editor.float).not.toBeNull()
    d.handleCapture(keydown(el, { key: 't', code: 'KeyT' }).ev)
    expect(env.get().editor.float?.skipEmpty).toBe(true)
    expect(env.get().editor.tool).toBe('pencil')
    d.handleCapture(keydown(el, { key: 'ArrowRight', code: 'ArrowRight' }).ev)
    expect(env.get().editor.float?.x).toBe(3)
    d.handleCapture(keydown(el, { key: 'Enter', code: 'Enter' }).ev)
    expect(env.get().editor.float).toBeNull()
    // After the float, T is the Text tool again (the layer removed itself).
    d.handleCapture(keydown(el, { key: 't', code: 'KeyT' }).ev)
    expect(env.get().editor.tool).toBe('text')
  })

  it('Text mode types on the board but never steals keys from an input field', () => {
    env = syntheticSetup()
    const d = createKeyDispatcher({ registry: env.registry, getState: env.get, markKey: () => {} })
    const el = boardEl()
    const input = document.createElement('input')
    document.body.appendChild(input)
    env.get().editor.setCursor(5, 5)
    el.focus()
    d.handleCapture(keydown(el, { key: 'F4', code: 'F4' }).ev)
    expect(env.get().editor.mode).toBe('text')
    d.handleCapture(keydown(el, { key: 'Q', code: 'KeyQ', shiftKey: true }).ev)
    expect(tile(env, 5, 5).colour).toBe('Q'.charCodeAt(0))
    input.focus()
    const typed = keydown(input, { key: 'w', code: 'KeyW' })
    d.handleCapture(typed.ev)
    expect(typed.prevented).toBe(false)
    expect(tile(env, 6, 5).element).toBe(0)
  })

  it('Ctrl+C on the board is not consumed, so the browser can fire its copy event', () => {
    env = syntheticSetup()
    const d = createKeyDispatcher({ registry: env.registry, getState: env.get, markKey: () => {} })
    const el = boardEl()
    el.focus()
    env.get().editor.setSelection(rectSelection({ x: 1, y: 1 }, { x: 2, y: 1 }))
    const c = keydown(el, { key: 'c', code: 'KeyC', ctrlKey: true })
    expect(d.handleCapture(c.ev)).toBe(false)
    expect(c.prevented).toBe(false)
    expect(clipboardClip()?.w).toBe(2)
  })
})

describe('document clipboard listeners (§8.5)', () => {
  function clipboardEvent(type: string, data: Record<string, string>, target: EventTarget): Event & { written: Record<string, string> } {
    const written: Record<string, string> = {}
    const ev = new Event(type, { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown; written: Record<string, string> }
    Object.defineProperty(ev, 'clipboardData', {
      value: { getData: (t: string) => data[t] ?? '', setData: (t: string, v: string) => (written[t] = v) },
    })
    ev.written = written
    target.dispatchEvent(ev)
    return ev
  }

  it('writes the system clipboard on copy and creates a float on paste', () => {
    env = syntheticSetup()
    cleanup.push(installClipboardListeners(document, env.get))
    const el = boardEl()
    el.focus()
    env.get().editor.setSelection(rectSelection({ x: 1, y: 1 }, { x: 3, y: 1 }))
    env.registry.run('edit.copy', { source: 'key' })
    const copy = clipboardEvent('copy', {}, el)
    expect(copy.defaultPrevented).toBe(true)
    expect(copy.written['text/plain']).toBe('▓▓▓')
    env.get().editor.setCursor(10, 10)
    const paste = clipboardEvent('paste', { 'text/html': copy.written['text/html'], 'text/plain': copy.written['text/plain'] }, el)
    expect(paste.defaultPrevented).toBe(true)
    expect(env.get().editor.float).toMatchObject({ x: 10, y: 10 })
  })

  it('ignores paste events in an input', () => {
    env = syntheticSetup()
    cleanup.push(installClipboardListeners(document, env.get))
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.focus()
    const paste = clipboardEvent('paste', { 'text/plain': 'hello' }, input)
    expect(paste.defaultPrevented).toBe(false)
    expect(env.get().editor.float).toBeNull()
  })

  it('a clip copied in another tab (localStorage mirror, newer) is pasted', () => {
    env = setup({ boardIndex: 9 })
    const other = copySelectionClip(env.get().doc.world.boards[9], rectSelection({ x: 1, y: 1 }, { x: 9, y: 9 }))
    resetClipboard()
    localStorage.setItem(CLIP_STORAGE_KEY, JSON.stringify({ ts: Date.now() + 10, clip: encodeClip(other) }))
    expect(clipboardClip()?.w).toBe(9)
    expect(env.registry.run('edit.paste', { source: 'menu' })).toBe(true)
    expect(env.get().editor.float?.clip.w).toBe(9)
    expect((env.get().editor.float?.clip as unknown as { elements: Uint8Array }).elements.includes(E.LION)).toBe(true)
  })
})

describe('Enter focuses the Tile panel (§7.10)', () => {
  function tilePanel(): { input: HTMLInputElement } {
    const panel = document.createElement('div')
    panel.setAttribute('data-inspector-panel', 'tile')
    const input = document.createElement('input')
    panel.appendChild(input)
    document.body.appendChild(panel)
    return { input }
  }
  const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()))

  it('moves focus to the first field after inspecting a non-program tile', async () => {
    env = setup({ boardIndex: 9 })
    const el = boardEl()
    el.focus()
    const { input } = tilePanel()
    const lion = env.get().doc.world.boards[9].stats.find((s, i) => i > 0 && env!.get().doc.world.boards[9].elements[(s.y - 1) * 60 + (s.x - 1)] === E.LION)
    expect(lion).toBeDefined()
    env.get().editor.setCursor(lion!.x, lion!.y)
    env.registry.run('draw.inspectAtCursor', { source: 'key', preset: 'modern' })
    await frame()
    await frame()
    expect(document.activeElement).toBe(input)
    expect(env.get().view.layout.rightTab).toBe('tile')
  })

  it('leaves focus alone when an Object opens its code', async () => {
    env = setup({ boardIndex: 11 })
    const el = boardEl()
    el.focus()
    tilePanel()
    const obj = env.get().doc.world.boards[11].stats[2]
    env.get().editor.setCursor(obj.x, obj.y)
    env.registry.run('draw.inspectAtCursor', { source: 'key', preset: 'modern' })
    await frame()
    await frame()
    expect(document.activeElement).toBe(el)
    expect(env.get().code.panelOpen).toBe(true)
  })
})
