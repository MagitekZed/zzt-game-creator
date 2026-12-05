import { afterEach, describe, expect, it, vi } from 'vitest'
import { E } from '../../../core/elements'
import { tileIndex } from '../../../core/model'
import { rectSelection } from '../../../state/slices/editor'
import {
  PASTE_FALLBACK_MS,
  clipArt,
  clipHtml,
  clipboardClip,
  decodeClip,
  encodeClip,
  handleCopyEvent,
  handlePasteEvent,
  parseClipHtml,
  textToClip,
} from '../clipboardService'
import type { ClipboardEventLike } from '../clipboardService'
import { copySelectionClip } from '../floatOps'
import type { TestEnv } from './helpers'
import { board, historyLabels, key, layerKey, setup, syntheticSetup, tile } from './helpers'

let env: TestEnv | null = null
afterEach(() => {
  env?.dispose()
  env = null
  vi.useRealTimers()
})

function fakeEvent(data: Record<string, string> = {}): ClipboardEventLike & { written: Record<string, string>; prevented: boolean } {
  const written: Record<string, string> = {}
  const ev = {
    written,
    prevented: false,
    clipboardData: {
      getData: (t: string) => data[t] ?? '',
      setData: (t: string, v: string) => {
        written[t] = v
      },
    },
    target: null,
    preventDefault() {
      ev.prevented = true
    },
  }
  return ev
}

describe('clip encoding (§8.5)', () => {
  it('round-trips a DEMO.ZZT clip with stats and code through JSON and data-zgc-clip HTML', () => {
    env = setup({ boardIndex: 11 })
    const sel = rectSelection({ x: 1, y: 18 }, { x: 60, y: 24 })
    const clip = copySelectionClip(board(env), sel, { worldId: 'w1', boardIndex: 11 })
    expect(clip.stats.length).toBe(4)
    const back = decodeClip(encodeClip(clip))!
    expect(back.w).toBe(clip.w)
    expect(Array.from(back.elements)).toEqual(Array.from(clip.elements))
    expect(back.stats.map((s) => s.code)).toEqual(clip.stats.map((s) => s.code))
    expect(back.source).toEqual({ worldId: 'w1', boardIndex: 11 })
    const html = clipHtml(clip)
    expect(html).toMatch(/^<pre data-zgc-clip="[A-Za-z0-9+/=]+">/)
    expect(parseClipHtml(`<html><body><!--StartFragment-->${html}<!--EndFragment--></body></html>`)?.stats.length).toBe(4)
  })

  it('rejects malformed clips instead of throwing', () => {
    expect(decodeClip('{')).toBeNull()
    expect(decodeClip(JSON.stringify({ v: 1, w: 2, h: 1, x: 1, y: 1, mask: 'AQ==', elements: 'AQ==', colors: 'AQ==', stats: [] }))).toBeNull()
    expect(parseClipHtml('<pre data-zgc-clip="!!!">x</pre>')).toBeNull()
  })

  it('ART renders CP437 glyphs as Unicode rows', () => {
    env = syntheticSetup()
    const sel = rectSelection({ x: 1, y: 1 }, { x: 3, y: 2 })
    const art = clipArt(copySelectionClip(board(env), sel))
    expect(art).toBe('▓▓▓\n▓')
  })

  it('text → a text clip in the text colour; unmappable characters skipped', () => {
    const t = textToClip('Hi €\r\nyo', E.TEXT_WHITE)!
    expect(t.clip.w).toBe(4)
    expect(t.clip.h).toBe(2)
    expect(t.skipped).toBe(1)
    expect(t.clip.mask[3]).toBe(0)
    expect(t.clip.elements[0]).toBe(E.TEXT_WHITE)
    expect(t.clip.colors[4]).toBe('y'.charCodeAt(0))
  })
})

describe('copy / cut / paste (§8.2, §8.5)', () => {
  it('Ctrl+C keeps the clip in memory and lets the browser fire its copy event, which writes HTML + ART', () => {
    env = syntheticSetup()
    env.get().editor.setSelection(rectSelection({ x: 1, y: 1 }, { x: 3, y: 1 }))
    // Key presses are not consumed (run returns false) so the native copy event follows.
    expect(env.registry.run('edit.copy', { source: 'key' })).toBe(false)
    expect(clipboardClip()?.w).toBe(3)
    const ev = fakeEvent()
    expect(handleCopyEvent(ev, env.get)).toBe(true)
    expect(ev.prevented).toBe(true)
    expect(ev.written['text/plain']).toBe('▓▓▓')
    expect(parseClipHtml(ev.written['text/html'])?.w).toBe(3)
    // Nothing pending: a later unrelated copy event is left alone.
    expect(handleCopyEvent(fakeEvent(), env.get)).toBe(false)
  })

  it('Cut copies and deletes in one undo step', () => {
    env = setup({ boardIndex: 9 })
    env.get().editor.setSelection(rectSelection({ x: 1, y: 1 }, { x: 12, y: 12 }))
    const before = board(env).stats.length
    env.registry.run('edit.cut', { source: 'menu' })
    expect(board(env).stats.length).toBeLessThan(before)
    expect(historyLabels(env)).toEqual(['Cut 12×12'])
    expect(clipboardClip()?.stats.length).toBe(before - board(env).stats.length)
  })

  it('paste event with data-zgc-clip HTML starts a float at the cursor', () => {
    env = syntheticSetup()
    const src = copySelectionClip(board(env), rectSelection({ x: 1, y: 1 }, { x: 4, y: 1 }))
    env.get().editor.setCursor(10, 10)
    const ev = fakeEvent({ 'text/html': clipHtml(src), 'text/plain': clipArt(src) })
    expect(handlePasteEvent(ev, env.get)).toBe(true)
    expect(env.get().editor.float).toMatchObject({ x: 10, y: 10, origin: 'paste' })
    layerKey(key('Enter'))
    expect(tile(env, 13, 10).element).toBe(E.NORMAL)
    expect(historyLabels(env)).toEqual(['Paste 4×1'])
  })

  it('plain text pastes as a text float; in Text mode it is typed instead', () => {
    env = syntheticSetup()
    env.get().editor.setCursor(5, 5)
    handlePasteEvent(fakeEvent({ 'text/plain': 'ok' }), env.get)
    expect(env.get().editor.float?.clip.w).toBe(2)
    layerKey(key('Enter'))
    expect(tile(env, 6, 5)).toEqual({ element: E.TEXT_YELLOW, colour: 'k'.charCodeAt(0) })

    env.get().editor.setCursor(5, 7)
    env.registry.run('draw.textMode', { source: 'key' })
    handlePasteEvent(fakeEvent({ 'text/plain': 'zz' }), env.get)
    expect(env.get().editor.float).toBeNull()
    expect(tile(env, 6, 7).colour).toBe('z'.charCodeAt(0))
  })

  it('the in-memory clip wins when the system text is its own ART; other text wins otherwise', () => {
    env = setup({ boardIndex: 9 })
    env.get().editor.setSelection(rectSelection({ x: 1, y: 1 }, { x: 10, y: 5 }))
    env.registry.run('edit.copy', { source: 'menu' })
    const clip = clipboardClip()!
    env.get().editor.clearSelection()
    handlePasteEvent(fakeEvent({ 'text/plain': clipArt(clip) }), env.get)
    expect(env.get().editor.float?.clip).toBe(clip)
    env.get().editor.cancelFloat()
    handlePasteEvent(fakeEvent({ 'text/plain': 'hello' }), env.get)
    expect(env.get().editor.float?.clip.w).toBe(5)
  })

  it('Ctrl+V without a paste event falls back to the in-memory clip; Ctrl+Shift+V pastes in place', () => {
    vi.useFakeTimers()
    env = syntheticSetup()
    env.get().editor.setSelection(rectSelection({ x: 1, y: 1 }, { x: 2, y: 2 }))
    env.registry.run('edit.copy', { source: 'menu' })
    expect(env.registry.run('edit.pasteInPlace', { source: 'key' })).toBe(false)
    vi.advanceTimersByTime(PASTE_FALLBACK_MS + 1)
    expect(env.get().editor.float).toMatchObject({ x: 1, y: 1 })
  })

  it('Ctrl+V while floating stamps the float and starts a new one (§8.3)', () => {
    env = syntheticSetup()
    env.get().editor.setSelection(rectSelection({ x: 1, y: 1 }, { x: 2, y: 1 }))
    env.registry.run('edit.copy', { source: 'menu' })
    env.get().editor.setCursor(10, 10)
    env.registry.run('edit.paste', { source: 'menu' })
    env.get().editor.setCursor(20, 10)
    env.registry.run('edit.paste', { source: 'menu' })
    expect(tile(env, 10, 10).element).toBe(E.NORMAL)
    expect(env.get().editor.float).toMatchObject({ x: 20, y: 10 })
    expect(board(env).elements[tileIndex(20, 10)]).toBe(0)
  })
})
