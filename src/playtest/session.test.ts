import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlaytestStartPayload, ZgcPageToHostMessage } from './protocol'
import { KEYS, debugCommandKeys } from './keys'
import { PlaytestSession, playtestPageUrl, type PlaytestSessionEventMap } from './session'

// ---------------------------------------------------------------------------
// Fakes: just the DOM surface PlaytestSession uses (no real browser)
// ---------------------------------------------------------------------------

const ORIGIN = 'http://localhost:5173'

interface Posted {
  readonly message: unknown
  readonly targetOrigin: string
}

class FakeChildWindow {
  readonly posted: Posted[] = []
  focusCalls = 0
  postMessage(message: unknown, targetOrigin: string): void {
    this.posted.push({ message, targetOrigin })
  }
  focus(): void {
    this.focusCalls++
  }
  messagesOfType(type: string): Record<string, unknown>[] {
    return this.posted
      .map((p) => p.message as Record<string, unknown>)
      .filter((m) => m.type === type)
  }
}

class FakeIframe {
  src = ''
  title = ''
  readonly attributes = new Map<string, string>()
  readonly style = { cssText: '' }
  contentWindow: FakeChildWindow | null = new FakeChildWindow()
  removed = false
  focusCalls = 0
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value)
  }
  remove(): void {
    this.removed = true
    this.contentWindow = null // a detached iframe has no browsing context
  }
  focus(): void {
    this.focusCalls++
  }
}

type MessageListener = (event: MessageEvent) => void

class FakeHostWindow {
  readonly location = { origin: ORIGIN }
  readonly listeners = new Set<MessageListener>()
  addEventListener(type: string, listener: MessageListener): void {
    if (type === 'message') this.listeners.add(listener)
  }
  removeEventListener(type: string, listener: MessageListener): void {
    if (type === 'message') this.listeners.delete(listener)
  }
  deliver(data: unknown, source: unknown, origin = ORIGIN): void {
    const event = { data, source, origin } as unknown as MessageEvent
    for (const l of [...this.listeners]) l(event)
  }
}

class FakeDocument {
  readonly iframes: FakeIframe[] = []
  constructor(readonly defaultView: FakeHostWindow | null) {}
  createElement(tag: string): FakeIframe {
    if (tag !== 'iframe') throw new Error(`unexpected element ${tag}`)
    const frame = new FakeIframe()
    this.iframes.push(frame)
    return frame
  }
}

class FakeContainer {
  readonly children: FakeIframe[] = []
  constructor(readonly ownerDocument: FakeDocument) {}
  appendChild(child: FakeIframe): FakeIframe {
    this.children.push(child)
    return child
  }
}

interface Harness {
  readonly win: FakeHostWindow
  readonly doc: FakeDocument
  readonly container: FakeContainer
  readonly session: PlaytestSession
  /** The current (last created) iframe. */
  frame(): FakeIframe
  child(): FakeChildWindow
  /** Simulates a message from the current iframe's page. */
  fromPage(message: ZgcPageToHostMessage, from?: unknown, origin?: string): void
  events: { type: keyof PlaytestSessionEventMap; event: unknown }[]
}

function setup(options: ConstructorParameters<typeof PlaytestSession>[0] = {}, mount = true): Harness {
  const win = new FakeHostWindow()
  const doc = new FakeDocument(win)
  const container = new FakeContainer(doc)
  const session = new PlaytestSession(options)
  const events: Harness['events'] = []
  const types: (keyof PlaytestSessionEventMap)[] = [
    'stateChange',
    'ready',
    'started',
    'error',
    'focusLost',
    'focusGained',
    'hotkey',
    'paused',
  ]
  for (const type of types) session.on(type, (event) => events.push({ type, event }))
  if (mount) session.mount(container as unknown as HTMLElement, '/zzt-game-creator/')
  const frame = (): FakeIframe => {
    const f = doc.iframes[doc.iframes.length - 1]
    if (f === undefined) throw new Error('no iframe')
    return f
  }
  const child = (): FakeChildWindow => {
    const c = frame().contentWindow
    if (c === null) throw new Error('iframe has no window')
    return c
  }
  return {
    win,
    doc,
    container,
    session,
    frame,
    child,
    fromPage: (message, from, origin) => win.deliver(message, from === undefined ? child() : from, origin),
    events,
  }
}

/** A header-only world whose Name (offset 29) is ZGCTEST. */
function world(name = 'ZGCTEST'): Uint8Array {
  const bytes = new Uint8Array(512)
  bytes[0] = 0xff
  bytes[1] = 0xff
  bytes[29] = name.length
  for (let i = 0; i < name.length; i++) bytes[30 + i] = name.charCodeAt(i)
  return bytes
}

function payload(overrides: Partial<PlaytestStartPayload> = {}): PlaytestStartPayload {
  return {
    worldBytes: world(),
    stem: 'ZGCTEST',
    cfgBytes: new TextEncoder().encode('*ZGCTEST\r\nREGISTERED\r\n'),
    autoPlay: true,
    pDelayMs: 2000,
    ...overrides,
  }
}

const READY = { type: 'zgc:ready', canInjectKeys: true, canReadScreen: true } as const

/** Boots a run to the `ready` state. */
function bootReady(h: Harness, p: PlaytestStartPayload = payload()): void {
  h.fromPage({ type: 'zgc:hello' })
  h.session.start(p)
  h.fromPage(READY)
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

// ---------------------------------------------------------------------------

describe('playtestPageUrl', () => {
  it('joins the base URL and the page path', () => {
    expect(playtestPageUrl('/zzt-game-creator/')).toBe('/zzt-game-creator/playtest/index.html')
    expect(playtestPageUrl('/zzt-game-creator')).toBe('/zzt-game-creator/playtest/index.html')
    expect(playtestPageUrl('/')).toBe('/playtest/index.html')
  })
})

describe('mount', () => {
  it('creates a same-origin iframe for the playtest page', () => {
    const h = setup()
    expect(h.doc.iframes).toHaveLength(1)
    expect(h.container.children).toEqual([h.frame()])
    expect(h.frame().src).toBe('/zzt-game-creator/playtest/index.html')
    expect(h.frame().title).toBe('ZZT playtest')
    expect(h.frame().attributes.get('allow')).toBe('autoplay')
    expect(h.win.listeners.size).toBe(1)
    expect(h.session.state).toBe('idle')
    expect(h.session.isMounted).toBe(true)
  })

  it('refuses to mount twice, after destroy, or outside a window', () => {
    const h = setup()
    expect(() => h.session.mount(h.container as unknown as HTMLElement, '/')).toThrow(/already mounted/)
    h.session.destroy()
    expect(() => h.session.mount(h.container as unknown as HTMLElement, '/')).toThrow(/destroy/)
    const orphan = new FakeContainer(new FakeDocument(null))
    expect(() => new PlaytestSession().mount(orphan as unknown as HTMLElement, '/')).toThrow(/window/)
  })
})

describe('start', () => {
  it('throws before mount and for unusable payloads', () => {
    const unmounted = setup({}, false)
    expect(() => unmounted.session.start(payload())).toThrow(/before mount/)
    const h = setup()
    expect(() => h.session.start(payload({ stem: 'BAD NAME' }))).toThrow(/Invalid playtest payload/)
    // P reloads by the header Name (GAME.PAS GameTitleLoop), so a mismatch can never play.
    expect(() => h.session.start(payload({ worldBytes: world('OTHER') }))).toThrow(/must equal the stem/)
    expect(h.session.state).toBe('idle')
  })

  it('waits for the page hello, then posts exactly the protocol fields to the own origin', () => {
    const h = setup()
    const p = { ...payload({ volume: 0.3 }), notes: ['extra fields are not forwarded'] }
    h.session.start(p)
    expect(h.session.state).toBe('loading')
    expect(h.child().posted).toHaveLength(0)
    h.fromPage({ type: 'zgc:hello' })
    expect(h.child().posted).toHaveLength(1)
    const sent = h.child().posted[0]
    expect(sent?.targetOrigin).toBe(ORIGIN)
    expect(sent?.message).toEqual({
      type: 'zgc:start',
      worldBytes: p.worldBytes,
      stem: 'ZGCTEST',
      cfgBytes: p.cfgBytes,
      autoPlay: true,
      pDelayMs: 2000,
      volume: 0.3,
    })
    expect(Object.keys(sent?.message as object)).not.toContain('notes')
    expect(Object.keys(sent?.message as object)).not.toContain('blink')
  })

  it('reuses the preloaded iframe for the first run when the page is already listening', () => {
    const h = setup()
    h.fromPage({ type: 'zgc:hello' })
    h.session.start(payload())
    expect(h.doc.iframes).toHaveLength(1)
    expect(h.child().messagesOfType('zgc:start')).toHaveLength(1)
  })

  it('reloads the iframe for every later run (Zeta has no teardown)', () => {
    const h = setup()
    bootReady(h)
    const first = h.frame()
    const firstWindow = h.child()
    h.session.start(payload({ autoPlay: false }))
    expect(h.doc.iframes).toHaveLength(2)
    expect(first.removed).toBe(true)
    expect(h.container.children).toHaveLength(2)
    expect(h.session.state).toBe('loading')
    expect(h.session.isEngineReady).toBe(false)
    // Messages from the old page are ignored.
    h.fromPage(READY, firstWindow)
    expect(h.session.state).toBe('loading')
    h.fromPage({ type: 'zgc:hello' })
    expect(h.child().messagesOfType('zgc:start')[0]?.autoPlay).toBe(false)
    expect(h.session.runId).toBe(2)
  })

  it('re-sends the run when the page reloads itself (a second hello)', () => {
    const h = setup()
    bootReady(h)
    h.fromPage({ type: 'zgc:hello' })
    expect(h.session.state).toBe('loading')
    expect(h.session.isEngineReady).toBe(false)
    expect(h.child().messagesOfType('zgc:start')).toHaveLength(2)
  })
})

describe('page messages', () => {
  it('ignores other origins, other sources and malformed data', () => {
    const h = setup()
    h.fromPage({ type: 'zgc:hello' }, h.child(), 'http://evil.example')
    h.fromPage({ type: 'zgc:hello' }, new FakeChildWindow())
    h.fromPage({ type: 'zgc:hello' }, null)
    h.win.deliver('zzt_tick', h.child())
    h.win.deliver({ type: 'zgc:hello', extra: 1 }, h.child(), 'null')
    h.session.start(payload())
    expect(h.child().posted).toHaveLength(0)
  })

  it('reports ready, started and error with the run id', () => {
    const h = setup()
    bootReady(h)
    expect(h.session.state).toBe('ready')
    expect(h.session.isEngineReady).toBe(true)
    h.fromPage({ type: 'zgc:started', confirmed: true })
    expect(h.session.state).toBe('started')
    h.fromPage({ type: 'zgc:error', message: 'boom' })
    expect(h.session.state).toBe('error')
    expect(h.events.filter((e) => e.type !== 'stateChange')).toEqual([
      { type: 'ready', event: { runId: 1, canInjectKeys: true, canReadScreen: true } },
      { type: 'started', event: { runId: 1, confirmed: true } },
      { type: 'error', event: { runId: 1, message: 'boom' } },
    ])
    expect(h.events.filter((e) => e.type === 'stateChange').map((e) => (e.event as { state: string }).state)).toEqual([
      'loading',
      'ready',
      'started',
      'error',
    ])
  })

  it('ignores ready before a run and started before ready', () => {
    const h = setup()
    h.fromPage(READY)
    expect(h.session.state).toBe('idle')
    h.session.start(payload())
    h.fromPage({ type: 'zgc:started', confirmed: true })
    expect(h.session.state).toBe('loading')
    // A fresh page that has not been sent the run yet cannot be ready.
    const h2 = setup()
    bootReady(h2)
    h2.session.start(payload())
    h2.fromPage(READY)
    expect(h2.session.state).toBe('loading')
    expect(h2.session.isEngineReady).toBe(false)
  })

  it('forwards the game state (zgc:paused) of a ready engine, and drops malformed or early reports (r3-3)', () => {
    const h = setup()
    h.fromPage({ type: 'zgc:hello' })
    h.session.start(payload())
    h.fromPage({ type: 'zgc:paused', paused: true, state: 'paused' }) // before ready
    h.fromPage(READY)
    h.fromPage({ type: 'zgc:started', confirmed: true })
    h.fromPage({ type: 'zgc:paused', paused: true, state: 'paused' })
    h.fromPage({ type: 'zgc:paused', paused: false, state: 'busy' }) // inconsistent: dropped
    h.fromPage({ type: 'zgc:paused', paused: true, state: 'busy' })
    h.fromPage({ type: 'zgc:paused', paused: false, state: 'playing' })
    h.fromPage({ type: 'zgc:paused', paused: true, state: 'title' })
    expect(h.events.filter((e) => e.type === 'paused').map((e) => e.event)).toEqual([
      { runId: 1, paused: true, state: 'paused' },
      { runId: 1, paused: true, state: 'busy' },
      { runId: 1, paused: false, state: 'playing' },
      { runId: 1, paused: true, state: 'title' },
    ])
  })

  it('forwards focus changes', () => {
    const h = setup()
    bootReady(h)
    h.fromPage({ type: 'zgc:focus-lost' })
    h.fromPage({ type: 'zgc:focus-gained' })
    expect(h.events.filter((e) => e.type === 'focusLost' || e.type === 'focusGained').map((e) => e.type)).toEqual([
      'focusLost',
      'focusGained',
    ])
  })

  it('focuses the game when the engine is ready (autoFocus) and not when disabled', () => {
    const h = setup()
    bootReady(h)
    expect(h.frame().focusCalls).toBe(1)
    expect(h.child().focusCalls).toBe(1)
    expect(h.child().messagesOfType('zgc:focus')).toHaveLength(1)

    const quiet = setup({ autoFocus: false })
    bootReady(quiet)
    expect(quiet.frame().focusCalls).toBe(0)
    quiet.session.focus()
    expect(quiet.frame().focusCalls).toBe(1)
    expect(quiet.child().messagesOfType('zgc:focus')).toHaveLength(1)
  })
})

describe('boot timeout', () => {
  it('reports a page that never loads', () => {
    const h = setup({ bootTimeoutMs: 1000 })
    h.session.start(payload())
    vi.advanceTimersByTime(999)
    expect(h.session.state).toBe('loading')
    vi.advanceTimersByTime(1)
    expect(h.session.state).toBe('error')
    const err = h.events.find((e) => e.type === 'error')?.event as { message: string }
    expect(err.message).toMatch(/playtest page \(\/zzt-game-creator\/playtest\/index.html\) did not load/)
  })

  it('reports an engine that never becomes ready', () => {
    const h = setup({ bootTimeoutMs: 1000 })
    h.fromPage({ type: 'zgc:hello' })
    h.session.start(payload())
    vi.advanceTimersByTime(1000)
    const err = h.events.find((e) => e.type === 'error')?.event as { message: string }
    expect(err.message).toMatch(/engine did not finish loading/)
  })

  it('is cancelled by ready, and a replaced run does not time out', () => {
    const h = setup({ bootTimeoutMs: 1000 })
    bootReady(h)
    vi.advanceTimersByTime(5000)
    expect(h.session.state).toBe('ready')
    h.session.start(payload())
    vi.advanceTimersByTime(500)
    h.session.start(payload())
    vi.advanceTimersByTime(700)
    expect(h.events.filter((e) => e.type === 'error')).toHaveLength(0)
    vi.advanceTimersByTime(300)
    expect(h.events.filter((e) => e.type === 'error')).toEqual([
      { type: 'error', event: expect.objectContaining({ runId: 3 }) },
    ])
  })
})

describe('restart', () => {
  it('re-runs the last payload in a fresh iframe', () => {
    const h = setup()
    const p = payload({ pDelayMs: 1500 })
    bootReady(h, p)
    h.session.restart()
    expect(h.doc.iframes).toHaveLength(2)
    h.fromPage({ type: 'zgc:hello' })
    const sent = h.child().messagesOfType('zgc:start')[0]
    expect(sent?.worldBytes).toBe(p.worldBytes)
    expect(sent?.pDelayMs).toBe(1500)
    expect(h.session.runId).toBe(2)
  })

  it('throws when nothing ran yet', () => {
    const h = setup()
    expect(() => h.session.restart()).toThrow(/nothing to restart/)
  })
})

describe('keys and volume', () => {
  it('posts one zgc:key per stroke once the engine is ready', () => {
    const h = setup()
    expect(h.session.pressKey(KEYS.P)).toBe(false)
    h.session.start(payload())
    expect(h.session.pressKey(KEYS.P)).toBe(false)
    h.fromPage({ type: 'zgc:hello' })
    expect(h.session.pressKey(KEYS.P)).toBe(false)
    h.fromPage(READY)
    expect(h.session.pressKey(KEYS.P)).toBe(true)
    expect(h.session.pressKey(121, 0x15)).toBe(true)
    expect(h.session.pressKeys([KEYS.ESC, KEYS.Y])).toBe(true)
    expect(h.child().messagesOfType('zgc:key')).toEqual([
      { type: 'zgc:key', charCode: 112, scanCode: 0x19 },
      { type: 'zgc:key', charCode: 121, scanCode: 0x15 },
      { type: 'zgc:key', charCode: 27, scanCode: 0x01 },
      { type: 'zgc:key', charCode: 121, scanCode: 0x15 },
    ])
  })

  it('rejects invalid strokes', () => {
    const h = setup()
    bootReady(h)
    expect(() => h.session.pressKey(0, 0)).toThrow(RangeError)
    expect(() => h.session.pressKey(300, 1)).toThrow(RangeError)
    expect(() => h.session.pressKeys([KEYS.P, { charCode: -1, scanCode: 2 }])).toThrow(RangeError)
    expect(h.child().messagesOfType('zgc:key')).toHaveLength(0)
  })

  it('sets the volume of a running engine', () => {
    const h = setup()
    expect(h.session.setVolume(0.5)).toBe(false)
    bootReady(h)
    expect(h.session.setVolume(0)).toBe(true)
    expect(h.child().messagesOfType('zgc:setVolume')).toEqual([{ type: 'zgc:setVolume', volume: 0 }])
    expect(() => h.session.setVolume(1.1)).toThrow(RangeError)
  })
})

describe('getFile and listFiles', () => {
  it('resolves with the answer that carries the same request id', async () => {
    const h = setup()
    bootReady(h)
    const promise = h.session.getFile('SAVED.SAV')
    const req = h.child().messagesOfType('zgc:getFile')[0]
    expect(req).toMatchObject({ type: 'zgc:getFile', name: 'SAVED.SAV' })
    const requestId = req?.requestId as number
    const data = new Uint8Array([1, 2, 3])
    h.fromPage({ type: 'zgc:fileList', requestId, names: [] }) // wrong kind: ignored
    h.fromPage({ type: 'zgc:file', requestId: requestId + 100, data: null }) // unknown id: ignored
    h.fromPage({ type: 'zgc:file', requestId, data })
    await expect(promise).resolves.toBe(data)
  })

  it('resolves null for a missing file', async () => {
    const h = setup()
    bootReady(h)
    const promise = h.session.getFile('NOPE.SAV')
    const requestId = h.child().messagesOfType('zgc:getFile')[0]?.requestId as number
    h.fromPage({ type: 'zgc:file', requestId, data: null })
    await expect(promise).resolves.toBeNull()
  })

  it('lists files', async () => {
    const h = setup()
    bootReady(h)
    const promise = h.session.listFiles()
    const requestId = h.child().messagesOfType('zgc:listFiles')[0]?.requestId as number
    h.fromPage({ type: 'zgc:fileList', requestId, names: ['ZGCTEST.ZZT', 'ZZT.CFG'] })
    await expect(promise).resolves.toEqual(['ZGCTEST.ZZT', 'ZZT.CFG'])
  })

  it('rejects without a running engine, on timeout, and when the run is replaced', async () => {
    const h = setup({ requestTimeoutMs: 100 })
    await expect(h.session.getFile('A')).rejects.toThrow(/no playtest engine/)
    bootReady(h)
    await expect(h.session.getFile('')).rejects.toThrow(/empty/)
    const late = h.session.getFile('SAVED.SAV')
    vi.advanceTimersByTime(100)
    await expect(late).rejects.toThrow(/did not answer within 100 ms/)
    const replaced = h.session.listFiles()
    h.session.restart()
    await expect(replaced).rejects.toThrow(/new playtest run/)
  })
})

describe('events', () => {
  it('on() returns an unsubscribe function and off() removes listeners', () => {
    const h = setup()
    const seen: number[] = []
    const off = h.session.on('ready', (e) => seen.push(e.runId))
    bootReady(h)
    off()
    h.session.restart()
    h.fromPage({ type: 'zgc:hello' })
    h.fromPage(READY)
    expect(seen).toEqual([1])
    const listener = (): void => {
      seen.push(-1)
    }
    h.session.on('started', listener)
    h.session.off('started', listener)
    h.fromPage({ type: 'zgc:started', confirmed: false })
    expect(seen).toEqual([1])
  })
})

describe('destroy', () => {
  it('removes the iframe and listener, rejects pending requests, and is idempotent', async () => {
    const h = setup()
    bootReady(h)
    const child = h.child()
    const pending = h.session.getFile('SAVED.SAV')
    h.session.destroy()
    await expect(pending).rejects.toThrow(/destroyed/)
    expect(h.frame().removed).toBe(true)
    expect(h.win.listeners.size).toBe(0)
    expect(h.session.state).toBe('destroyed')
    expect(h.events[h.events.length - 1]).toEqual({ type: 'stateChange', event: { runId: 1, state: 'destroyed' } })
    const count = h.events.length
    h.win.deliver({ type: 'zgc:ready' }, child)
    expect(h.events).toHaveLength(count)
    expect(() => h.session.start(payload())).toThrow(/destroy/)
    expect(h.session.pressKey(KEYS.P)).toBe(false)
    await expect(h.session.listFiles()).rejects.toThrow(/destroyed/)
    h.session.destroy()
  })
})

describe('capabilities', () => {
  it('reports what the engine supports and refuses keys it cannot inject', async () => {
    const h = setup()
    expect(h.session.capabilities).toBeNull()
    h.fromPage({ type: 'zgc:hello' })
    h.session.start(payload())
    h.fromPage({ type: 'zgc:ready', canInjectKeys: false, canReadScreen: true })
    expect(h.session.capabilities).toEqual({ canInjectKeys: false, canReadScreen: true })
    expect(h.session.pressKey(KEYS.P)).toBe(false)
    expect(h.session.pressKeys([KEYS.P])).toBe(false)
    await expect(h.session.typeKeys([KEYS.P])).rejects.toThrow(/injected keys/)
    expect(h.child().messagesOfType('zgc:key')).toHaveLength(0)
    h.session.restart()
    expect(h.session.capabilities).toBeNull()
  })
})

describe('typeKeys', () => {
  it('sends keys with request ids and resolves after every acknowledgement, reporting progress', async () => {
    const h = setup()
    bootReady(h)
    const progress: string[] = []
    const strokes = debugCommandKeys('AMMO')
    const done = h.session.typeKeys(strokes, (delivered, total) => progress.push(`${delivered}/${total}`))
    const sent = h.child().messagesOfType('zgc:key')
    expect(sent).toHaveLength(6)
    expect(sent.map((m) => m.charCode)).toEqual(strokes.map((k) => k.charCode))
    const ids = sent.map((m) => m.requestId as number)
    expect(new Set(ids).size).toBe(6)
    let resolved = false
    void done.then(() => {
      resolved = true
    })
    h.fromPage({ type: 'zgc:keyDone', requestId: 999 }) // unknown: ignored
    for (const id of ids.slice(0, 5)) h.fromPage({ type: 'zgc:keyDone', requestId: id })
    await Promise.resolve()
    expect(resolved).toBe(false)
    h.fromPage({ type: 'zgc:keyDone', requestId: ids[5] as number })
    await done
    expect(progress).toEqual(['1/6', '2/6', '3/6', '4/6', '5/6', '6/6'])
  })

  it('resolves at once for no keys and rejects invalid strokes, a missing engine, and replaced runs', async () => {
    const h = setup()
    await expect(h.session.typeKeys([KEYS.P])).rejects.toThrow(/no running engine/)
    bootReady(h)
    await expect(h.session.typeKeys([])).resolves.toBeUndefined()
    await expect(h.session.typeKeys([{ charCode: 0, scanCode: 0 }])).rejects.toThrow(RangeError)
    const pending = h.session.typeKeys([KEYS.P, KEYS.ENTER])
    h.session.restart()
    await expect(pending).rejects.toThrow(/new playtest run/)
  })
})

describe('hotkeys from the game (UI-SPEC 17.2)', () => {
  it('forwards return and restart requests as events without acting on them', () => {
    const h = setup()
    bootReady(h)
    h.fromPage({ type: 'zgc:hotkey', action: 'restart' })
    h.fromPage({ type: 'zgc:hotkey', action: 'return' })
    expect(h.events.filter((e) => e.type === 'hotkey').map((e) => e.event)).toEqual([
      { runId: 1, action: 'restart' },
      { runId: 1, action: 'return' },
    ])
    expect(h.doc.iframes).toHaveLength(1)
    expect(h.session.state).toBe('ready')
  })
})

describe('stop', () => {
  it('ends the run, keeps the session mounted, and the next start uses a fresh iframe', async () => {
    const h = setup()
    expect(() => setup({}, false).session.stop()).toThrow(/before mount/)
    bootReady(h)
    const pending = h.session.getFile('SAVED.SAV')
    h.session.stop()
    await expect(pending).rejects.toThrow(/stopped/)
    expect(h.frame().removed).toBe(true)
    expect(h.session.state).toBe('idle')
    expect(h.session.isEngineReady).toBe(false)
    expect(h.session.pressKey(KEYS.P)).toBe(false)
    expect(h.win.listeners.size).toBe(1)
    h.session.restart()
    expect(h.doc.iframes).toHaveLength(2)
    expect(h.frame().removed).toBe(false)
    h.fromPage({ type: 'zgc:hello' })
    expect(h.child().messagesOfType('zgc:start')).toHaveLength(1)
    h.fromPage(READY)
    expect(h.session.state).toBe('ready')
  })
})

// ---------------------------------------------------------------------------
// Adversarial checks (verifier)
// ---------------------------------------------------------------------------

describe('page reload in the middle of a run', () => {
  it('rejects the old page\'s pending typeKeys and getFile instead of hanging', async () => {
    const h = setup({ requestTimeoutMs: 60_000 })
    bootReady(h)
    const typed = h.session.typeKeys(debugCommandKeys('AMMO'))
    const file = h.session.getFile('SAVED.SAV')
    // The page reloads (a second hello): its key queue and requests are gone.
    h.fromPage({ type: 'zgc:hello' })
    await expect(typed).rejects.toThrow(/reloaded/)
    await expect(file).rejects.toThrow(/reloaded/)
    expect(h.session.capabilities).toBeNull()
    expect(h.session.pressKey(KEYS.P)).toBe(false)
    // An acknowledgement for the old request ids is ignored afterwards.
    h.fromPage({ type: 'zgc:keyDone', requestId: 1 })
    h.fromPage(READY)
    expect(h.session.state).toBe('ready')
  })

  it('does not reject anything on the first hello of a fresh page', async () => {
    const h = setup()
    h.session.start(payload())
    h.fromPage({ type: 'zgc:hello' })
    h.fromPage(READY)
    const file = h.session.getFile('X.SAV')
    h.fromPage({ type: 'zgc:file', requestId: 1, data: null })
    await expect(file).resolves.toBeNull()
  })
})

describe('listener isolation', () => {
  it('a throwing stateChange listener does not swallow ready or the auto focus', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const h = setup()
    h.session.on('stateChange', () => {
      throw new Error('UI bug')
    })
    bootReady(h)
    expect(h.events.some((e) => e.type === 'ready')).toBe(true)
    expect(h.session.state).toBe('ready')
    expect(h.frame().focusCalls).toBe(1)
    expect(errors).toHaveBeenCalled()
    errors.mockRestore()
  })

  it('a throwing typeKeys progress callback does not stop the promise from resolving', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const h = setup()
    bootReady(h)
    const done = h.session.typeKeys([KEYS.P], () => {
      throw new Error('progress bug')
    })
    const keyMsg = h.child().messagesOfType('zgc:key')[0]
    h.fromPage({ type: 'zgc:keyDone', requestId: keyMsg?.requestId as number })
    await expect(done).resolves.toBeUndefined()
    errors.mockRestore()
  })
})

describe('header checks before a run (GAME.PAS WorldLoad, BoardOpen)', () => {
  it('refuses worlds whose CurrentBoard is not loaded or whose header is not ZZT 3.2', () => {
    const h = setup()
    const oldLayout = world()
    oldLayout[0] = 0
    oldLayout[1] = 0
    expect(() => h.session.start(payload({ worldBytes: oldLayout }))).toThrow(/format marker -1/)
    const badBoard = world()
    badBoard[17] = 3 // CurrentBoard 3, BoardCount 0
    expect(() => h.session.start(payload({ worldBytes: badBoard }))).toThrow(/CurrentBoard is 3/)
    expect(h.doc.iframes).toHaveLength(1)
    expect(h.session.state).toBe('idle')
  })
})

describe('run bookkeeping', () => {
  it('ignores keyDone and file answers that belong to no request', async () => {
    const h = setup()
    bootReady(h)
    h.fromPage({ type: 'zgc:keyDone', requestId: 999 })
    h.fromPage({ type: 'zgc:file', requestId: 999, data: null })
    h.fromPage({ type: 'zgc:fileList', requestId: 999, names: [] })
    const list = h.session.listFiles()
    // An answer of the wrong kind with the right id is ignored too.
    h.fromPage({ type: 'zgc:file', requestId: 1, data: null })
    h.fromPage({ type: 'zgc:fileList', requestId: 1, names: ['ZZT.EXE'] })
    await expect(list).resolves.toEqual(['ZZT.EXE'])
  })

  it('restart() after stop() boots the last payload again in a fresh iframe', () => {
    const h = setup()
    bootReady(h, payload({ autoPlay: false }))
    h.session.stop()
    expect(h.session.state).toBe('idle')
    h.session.restart()
    expect(h.doc.iframes).toHaveLength(2)
    h.fromPage({ type: 'zgc:hello' })
    expect(h.child().messagesOfType('zgc:start')[0]?.autoPlay).toBe(false)
    expect(h.session.runId).toBe(2)
  })
})
