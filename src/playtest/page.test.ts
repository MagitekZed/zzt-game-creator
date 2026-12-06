/**
 * Tests for the plain-JS playtest page controller (public/playtest/playtest.js).
 * The script is evaluated as a classic script without a document, so it only
 * defines `ZgcPlaytest` and does not bootstrap; the controller is then driven
 * with a fake host window, a fake Zeta loader and a fake emulator whose RAM
 * holds an 80x25 text screen at 0xB8000 (as Zeta's `_frame` reads it).
 */
import { readFileSync } from 'node:fs'
import { runInThisContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isHostToPageMessage, isPageToHostMessage } from './protocol'

const ORIGIN = 'http://localhost:5173'
const RAM_BASE = 4096
const VRAM = 0xb8000

interface PageEnv {
  readonly self: unknown
  readonly parent: unknown
  readonly origin: string
  readonly canvas: unknown
  readonly zetaLoad: unknown
  readonly zetaPath: string
  readonly enginePath: string
  readonly setTimeout: (fn: () => void, ms: number) => unknown
  readonly clearTimeout: (id: unknown) => void
  readonly focusCanvas: () => void
  readonly isFocused: () => boolean
  readonly ui: { readonly status: (text: string | null) => void; readonly error: (text: string) => void }
}

interface PlaytestPage {
  handleMessage(event: { data: unknown; origin: string; source: unknown }): void
  boot(options: unknown): void
  fail(message: string): void
  notifyFocusChange(): void
  announce(): void
  hotkey(action: string): void
  getState(): string
  getEmulator(): unknown
}

interface HotkeyEvent {
  key: string
  code?: string
  ctrlKey?: boolean
  altKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
  isComposing?: boolean
}

interface PlaytestModule {
  createPlaytestPage(env: PageEnv): PlaytestPage
  hotkeyAction(event: HotkeyEvent): 'return' | 'restart' | null
  routeEmulatorChatter(con: unknown): void
  constants: {
    readonly KEY_P: { charCode: number; scanCode: number }
    readonly KEYUP_DELAY_MS: number
    readonly KEY_GAP_MS: number
    readonly PROBE_INTERVAL_MS: number
    readonly PAUSE_WATCH_MS: number
    readonly TITLE_WAIT_MS: number
    readonly PLAY_WAIT_MS: number
    readonly TITLE_SETTLE_MS: number
    readonly P_RETRY_AFTER_MS: number
    readonly MAX_P_PRESSES: number
    readonly BOOT_WATCHDOG_MS: number
    readonly VRAM_OFFSET: number
    readonly BIOS_TICKS_OFFSET: number
    readonly PIT_TICK_MS: number
    readonly MAX_WALL_WAIT_MS: number
    readonly TITLE_MARKER: { x: number; y: number; text: string }
    readonly PAUSE_MARKER: { x: number; y: number; text: string }
    readonly PLAYER_SIDEBAR_MARKER: { x: number; y: number; text: string }
    readonly MODAL_FRAMES: readonly (readonly { x: number; y: number; text: string }[])[]
    readonly PLAYING_SETTLE_MS: number
  }
}

const SCRIPT = readFileSync(new URL('../../public/playtest/playtest.js', import.meta.url), 'utf8')

function loadModule(): PlaytestModule {
  const holder = globalThis as unknown as { ZgcPlaytest?: PlaytestModule }
  runInThisContext(SCRIPT, { filename: 'playtest.js' })
  const mod = holder.ZgcPlaytest
  delete holder.ZgcPlaytest
  if (mod === undefined) throw new Error('playtest.js did not define ZgcPlaytest')
  return mod
}

const MOD = loadModule()
const C = MOD.constants

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

/**
 * Fake Zeta emulator. Its RAM holds the text screen at 0xB8000 and the BIOS
 * timer tick count at 0x46C, which advances at 18.2 Hz of (fake) wall time
 * unless the emulator is frozen (as Zeta is while the page is not rendered).
 */
class FakeEmulator {
  readonly heap = new Uint8Array(RAM_BASE + VRAM + 80 * 25 * 2)
  readonly calls: string[] = []
  readonly files = new Map<string, Uint8Array | number[]>()
  volume: number | null = null
  readonly emu: Record<string, unknown>
  private readonly createdAt = Date.now()
  private frozenSince: number | null = null
  private frozenTotal = 0

  constructor(opts: { probe?: boolean; keys?: boolean } = {}) {
    const native: Record<string, unknown> = {}
    if (opts.probe ?? true) {
      native.HEAPU8 = this.heap
      native._zzt_get_ram = (): number => {
        this.storeTicks()
        return RAM_BASE
      }
      native._zzt_get_screen_width = (): number => 80
    }
    if (opts.keys ?? true) {
      native._zzt_key = (charCode: number, scanCode: number): void => {
        this.calls.push(`key ${charCode},${scanCode}`)
      }
      native._zzt_keyup = (scanCode: number): void => {
        this.calls.push(`up ${scanCode}`)
      }
    }
    this.emu = native
  }

  writeScreen(x: number, y: number, text: string): void {
    for (let i = 0; i < text.length; i++) this.heap[RAM_BASE + VRAM + (y * 80 + x + i) * 2] = text.charCodeAt(i)
  }

  freeze(): void {
    if (this.frozenSince === null) this.frozenSince = Date.now()
  }

  thaw(): void {
    if (this.frozenSince !== null) this.frozenTotal += Date.now() - this.frozenSince
    this.frozenSince = null
  }

  keys(): string[] {
    return this.calls.filter((c) => c.startsWith('key'))
  }

  private storeTicks(): void {
    const end = this.frozenSince ?? Date.now()
    const ticks = Math.floor((end - this.createdAt - this.frozenTotal) / C.PIT_TICK_MS)
    new DataView(this.heap.buffer).setUint32(RAM_BASE + C.BIOS_TICKS_OFFSET, ticks, true)
  }

  getFile(name: string): Uint8Array | number[] | null {
    return this.files.get(name.toUpperCase()) ?? null
  }

  listFiles(): unknown[] {
    return [...this.files.keys(), 42]
  }

  setVolume(volume: number): boolean {
    this.volume = volume
    return true
  }
}

type ZetaCallback = (emulator: unknown, error?: unknown) => void

interface Harness {
  readonly page: PlaytestPage
  readonly posted: Record<string, unknown>[]
  readonly zetaCalls: { options: Record<string, unknown>; callback: ZetaCallback }[]
  readonly canvas: object
  readonly parent: object
  readonly ui: { status: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> }
  readonly focusCanvas: ReturnType<typeof vi.fn>
  focused: boolean
  send(data: unknown, origin?: string, source?: unknown): void
  /** Sends a valid start message and completes Zeta's callback with `emulator`. */
  boot(emulator: FakeEmulator, overrides?: Record<string, unknown>): void
  types(): string[]
}

function startMessage(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: 'zgc:start',
    worldBytes: new Uint8Array(512),
    stem: 'ZGCTEST',
    cfgBytes: new TextEncoder().encode('*ZGCTEST\r\nREGISTERED\r\n'),
    autoPlay: true,
    pDelayMs: 2000,
    ...overrides,
  }
}

function setup(opts: { topLevel?: boolean; zetaLoad?: unknown } = {}): Harness {
  const posted: Record<string, unknown>[] = []
  const self = {}
  const parent = opts.topLevel
    ? self
    : {
        postMessage(message: unknown, targetOrigin: string): void {
          expect(targetOrigin).toBe(ORIGIN)
          // Everything the page posts must be a valid protocol message.
          expect(isPageToHostMessage(message), JSON.stringify(message)).toBe(true)
          posted.push(message as Record<string, unknown>)
        },
      }
  const zetaCalls: Harness['zetaCalls'] = []
  const zetaLoad =
    'zetaLoad' in opts
      ? opts.zetaLoad
      : (options: Record<string, unknown>, callback: ZetaCallback): void => {
          zetaCalls.push({ options, callback })
        }
  const ui = { status: vi.fn(), error: vi.fn() }
  const focusCanvas = vi.fn()
  const canvas = { id: 'screen' }
  const h: Harness = {
    page: undefined as unknown as PlaytestPage,
    posted,
    zetaCalls,
    canvas,
    parent,
    ui,
    focusCanvas,
    focused: false,
    send: (data, origin = ORIGIN, source = parent) => h.page.handleMessage({ data, origin, source }),
    boot: (emulator, overrides = {}) => {
      h.send(startMessage(overrides))
      const call = zetaCalls[zetaCalls.length - 1]
      if (call === undefined) throw new Error('ZetaLoad was not called')
      call.callback(emulator)
    },
    types: () => posted.map((m) => String(m.type)),
  }
  const page = MOD.createPlaytestPage({
    self,
    parent,
    origin: ORIGIN,
    canvas,
    zetaLoad,
    zetaPath: './zeta/',
    enginePath: './engine/',
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
    focusCanvas,
    isFocused: () => h.focused,
    ui,
  })
  ;(h as { page: PlaytestPage }).page = page
  return h
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

// ---------------------------------------------------------------------------

describe('message filtering', () => {
  it("ignores Zeta's own zzt_tick messages, foreign origins and foreign sources", () => {
    const h = setup()
    h.send('zzt_tick')
    h.send(startMessage(), 'http://evil.example')
    h.send(startMessage(), ORIGIN, {})
    h.send(null)
    expect(h.zetaCalls).toHaveLength(0)
    expect(h.posted).toHaveLength(0)
    expect(h.page.getState()).toBe('waiting')
  })

  it('announces itself with zgc:hello; a top-level page posts nothing', () => {
    const h = setup()
    h.page.announce()
    expect(h.types()).toEqual(['zgc:hello'])
    const top = setup({ topLevel: true })
    top.page.announce()
    expect(top.posted).toHaveLength(0)
  })
})

describe('boot', () => {
  it('starts Zeta with ZZT.EXE, ZZT.DAT, the cfg and the world, keyboard skip and no storage (05 B.5.1)', () => {
    const h = setup()
    const msg = startMessage({ stem: 'zgctest' })
    h.send(msg)
    expect(h.zetaCalls).toHaveLength(1)
    const options = h.zetaCalls[0]?.options ?? {}
    expect(options.render).toEqual({ canvas: h.canvas })
    expect(options.path).toBe('./zeta/')
    expect(options.arg).toBe('ZGCTEST.ZZT')
    expect(options.engine).toEqual({ skip_kc: true })
    expect(options).not.toHaveProperty('storage')
    expect(options).not.toHaveProperty('audio')
    expect(options.files).toEqual([
      { type: 'file', url: './engine/ZZT.EXE', filename: 'ZZT.EXE' },
      { type: 'file', url: './engine/ZZT.DAT', filename: 'ZZT.DAT' },
      { type: 'array', filename: 'ZZT.CFG', data: msg.cfgBytes },
      { type: 'array', filename: 'ZGCTEST.ZZT', data: msg.worldBytes },
    ])
    expect(h.page.getState()).toBe('booting')
    expect(h.ui.status).toHaveBeenLastCalledWith('Loading ZZT…')
  })

  it('passes blink and volume through, and re-applies the volume after boot (Zeta treats 0 as default)', () => {
    const h = setup()
    const emu = new FakeEmulator()
    h.boot(emu, { blink: -1, volume: 0 })
    const options = h.zetaCalls[0]?.options ?? {}
    expect(options.render).toEqual({ canvas: h.canvas, blink_cycle_duration: -1 })
    expect(options.audio).toEqual({ volume: 0 })
    expect(emu.volume).toBe(0)
  })

  it('posts ready, hides the status and focuses the canvas', () => {
    const h = setup()
    h.boot(new FakeEmulator(), { autoPlay: false })
    expect(h.page.getState()).toBe('running')
    expect(h.types()).toEqual(['zgc:ready', 'zgc:focus-lost'])
    expect(h.posted[0]).toEqual({ type: 'zgc:ready', canInjectKeys: true, canReadScreen: true })
    expect(h.ui.status).toHaveBeenLastCalledWith(null)
    expect(h.focusCanvas).toHaveBeenCalled()
  })

  it('rejects invalid start messages without consuming the page, then refuses a second run', () => {
    const h = setup()
    h.send(startMessage({ stem: 'NOT VALID' }))
    h.send(startMessage({ worldBytes: [0, 1] }))
    expect(h.zetaCalls).toHaveLength(0)
    expect(h.page.getState()).toBe('waiting')
    h.send(startMessage())
    h.send(startMessage())
    expect(h.zetaCalls).toHaveLength(1)
    expect(h.posted.map((m) => m.message)).toEqual([
      'Invalid zgc:start message.',
      'Invalid zgc:start message.',
      'This playtest page already started a run; reload it to start another.',
    ])
  })

  it('reports Zeta failures', () => {
    const h = setup()
    h.send(startMessage())
    h.zetaCalls[0]?.callback(undefined, 'Error downloading ./engine/ZZT.EXE (404)')
    expect(h.page.getState()).toBe('failed')
    expect(h.posted).toEqual([
      { type: 'zgc:error', message: 'Zeta could not start ZZT: Error downloading ./engine/ZZT.EXE (404)' },
    ])
    expect(h.ui.error).toHaveBeenCalledWith('Zeta could not start ZZT: Error downloading ./engine/ZZT.EXE (404)')

    const throwing = setup({
      zetaLoad: () => {
        throw new Error('Missing option: render!')
      },
    })
    throwing.send(startMessage())
    expect(throwing.posted[0]?.message).toBe('Zeta could not start ZZT: Missing option: render!')

    const missing = setup({ zetaLoad: undefined })
    missing.send(startMessage())
    expect(missing.posted[0]?.message).toMatch(/zeta_loader\.js is missing/)
  })

  it('fails when Zeta never calls back (watchdog)', () => {
    const h = setup()
    h.send(startMessage())
    vi.advanceTimersByTime(C.BOOT_WATCHDOG_MS - 1)
    expect(h.posted).toHaveLength(0)
    vi.advanceTimersByTime(1)
    expect(h.posted[0]?.message).toMatch(/did not finish loading/)
    // A late callback is ignored.
    h.zetaCalls[0]?.callback(new FakeEmulator())
    expect(h.types()).toEqual(['zgc:error'])
  })
})

/**
 * Waits measured in emulated time end on 18.2 Hz BIOS tick boundaries and are
 * polled, so they finish up to one tick plus one poll later than nominal.
 */
const SLACK_MS = 160

describe('auto play (05 B.3.2-B.3.3)', () => {
  it('waits for pDelayMs and the title screen, then injects P and confirms "Pausing..."', () => {
    const h = setup()
    const emu = new FakeEmulator()
    h.boot(emu, { pDelayMs: 1000 })
    vi.advanceTimersByTime(1000 + 3 * C.PROBE_INTERVAL_MS)
    expect(emu.calls).toEqual([]) // no title screen yet: P would be lost in the about screen
    emu.writeScreen(C.TITLE_MARKER.x, C.TITLE_MARKER.y, 'Pick a command:')
    vi.advanceTimersByTime(C.PROBE_INTERVAL_MS + C.TITLE_SETTLE_MS - SLACK_MS)
    expect(emu.calls).toEqual([]) // settle time: a stray buffered key goes first
    vi.advanceTimersByTime(2 * SLACK_MS)
    expect(emu.keys()).toEqual(['key 112,25'])
    vi.advanceTimersByTime(C.KEYUP_DELAY_MS + C.KEY_GAP_MS + SLACK_MS + 3 * C.PROBE_INTERVAL_MS)
    expect(emu.calls).toEqual(['key 112,25', 'up 25'])
    expect(h.types()).not.toContain('zgc:started')
    emu.writeScreen(C.PAUSE_MARKER.x, C.PAUSE_MARKER.y, 'Pausing...')
    vi.advanceTimersByTime(C.PROBE_INTERVAL_MS)
    expect(h.posted[h.posted.length - 1]).toEqual({ type: 'zgc:started', confirmed: true })
  })

  it('reports confirmed:false when play never shows "Pausing..." (e.g. the reload by Name failed)', () => {
    const h = setup()
    const emu = new FakeEmulator()
    emu.writeScreen(C.TITLE_MARKER.x, C.TITLE_MARKER.y, 'Pick a command:')
    h.boot(emu, { pDelayMs: 0 })
    vi.advanceTimersByTime(C.TITLE_SETTLE_MS + SLACK_MS)
    expect(emu.keys()).toEqual(['key 112,25'])
    // ZZT took P: GAME.PAS WorldLoad writes 'Loading.....' at (62, 5), then the load fails.
    emu.writeScreen(62, 5, 'Loading.....   ')
    vi.advanceTimersByTime(C.PLAY_WAIT_MS - 1000)
    expect(h.types()).not.toContain('zgc:started')
    vi.advanceTimersByTime(1000 + C.KEYUP_DELAY_MS + C.KEY_GAP_MS + 2 * SLACK_MS)
    expect(h.posted[h.posted.length - 1]).toEqual({ type: 'zgc:started', confirmed: false })
    expect(emu.calls).toEqual(['key 112,25', 'up 25'])
  })

  it('presses P again while "Pick a command:" stays intact (the key was lost), at most MAX_P_PRESSES times', () => {
    const h = setup()
    const emu = new FakeEmulator()
    emu.writeScreen(C.TITLE_MARKER.x, C.TITLE_MARKER.y, 'Pick a command:')
    h.boot(emu, { pDelayMs: 0 })
    // P #1 at ~300 ms; each retry follows ~250 ms of key handling + 1500 ms of intact title.
    vi.advanceTimersByTime(1800)
    expect(emu.keys()).toHaveLength(1)
    vi.advanceTimersByTime(800)
    expect(emu.keys()).toHaveLength(2)
    vi.advanceTimersByTime(2000)
    expect(emu.keys()).toHaveLength(C.MAX_P_PRESSES)
    vi.advanceTimersByTime(C.PLAY_WAIT_MS + 1000)
    expect(emu.keys()).toHaveLength(C.MAX_P_PRESSES)
    expect(h.posted[h.posted.length - 1]).toEqual({ type: 'zgc:started', confirmed: false })
  })

  it('confirms play after a retried P', () => {
    const h = setup()
    const emu = new FakeEmulator()
    emu.writeScreen(C.TITLE_MARKER.x, C.TITLE_MARKER.y, 'Pick a command:')
    h.boot(emu, { pDelayMs: 0 })
    vi.advanceTimersByTime(2600)
    expect(emu.keys()).toHaveLength(2)
    emu.writeScreen(62, 5, '  Pausing...   ')
    vi.advanceTimersByTime(C.PROBE_INTERVAL_MS)
    expect(h.posted[h.posted.length - 1]).toEqual({ type: 'zgc:started', confirmed: true })
  })

  it('neither retries nor times out while the emulator is frozen (page not rendered)', () => {
    const h = setup()
    const emu = new FakeEmulator()
    emu.writeScreen(C.TITLE_MARKER.x, C.TITLE_MARKER.y, 'Pick a command:')
    h.boot(emu, { pDelayMs: 0 })
    vi.advanceTimersByTime(C.TITLE_SETTLE_MS + SLACK_MS)
    expect(emu.keys()).toHaveLength(1)
    emu.freeze()
    vi.advanceTimersByTime(60_000)
    expect(emu.keys()).toHaveLength(1)
    expect(h.types()).not.toContain('zgc:started')
    emu.thaw()
    emu.writeScreen(62, 5, '  Pausing...   ')
    vi.advanceTimersByTime(C.KEYUP_DELAY_MS + C.KEY_GAP_MS + SLACK_MS + C.PROBE_INTERVAL_MS)
    // The paused-state watcher may report right after the start (zgc:paused follows zgc:started).
    expect(h.posted.filter((m) => m.type !== 'zgc:paused').at(-1)).toEqual({ type: 'zgc:started', confirmed: true })
  })

  it('gives up after MAX_WALL_WAIT_MS of real time even if the emulator stays frozen', () => {
    const h = setup()
    const emu = new FakeEmulator()
    emu.writeScreen(C.TITLE_MARKER.x, C.TITLE_MARKER.y, 'Pick a command:')
    h.boot(emu, { pDelayMs: 0 })
    vi.advanceTimersByTime(C.TITLE_SETTLE_MS + C.KEYUP_DELAY_MS + C.KEY_GAP_MS + 2 * SLACK_MS)
    emu.freeze()
    vi.advanceTimersByTime(C.MAX_WALL_WAIT_MS + 1000)
    expect(h.posted[h.posted.length - 1]).toEqual({ type: 'zgc:started', confirmed: false })
    expect(emu.keys()).toHaveLength(1)
  })

  it('still presses P when the title screen never appears', () => {
    const h = setup()
    const emu = new FakeEmulator()
    h.boot(emu, { pDelayMs: 0 })
    vi.advanceTimersByTime(C.TITLE_WAIT_MS - 200)
    expect(emu.calls).toEqual([])
    vi.advanceTimersByTime(200 + SLACK_MS)
    expect(emu.keys()).toEqual(['key 112,25'])
  })

  it('falls back to "P after pDelayMs" with confirmed:false when the screen cannot be read', () => {
    const h = setup()
    const emu = new FakeEmulator({ probe: false })
    h.boot(emu, { pDelayMs: 2000 })
    vi.advanceTimersByTime(1999)
    expect(emu.calls).toEqual([])
    vi.advanceTimersByTime(1)
    expect(emu.calls).toEqual(['key 112,25'])
    // Without the BIOS timer the key gap is wall-clock time.
    vi.advanceTimersByTime(C.KEYUP_DELAY_MS + C.KEY_GAP_MS)
    expect(h.posted[h.posted.length - 1]).toEqual({ type: 'zgc:started', confirmed: false })
  })

  it('never presses P without autoPlay', () => {
    const h = setup()
    const emu = new FakeEmulator()
    emu.writeScreen(C.TITLE_MARKER.x, C.TITLE_MARKER.y, 'Pick a command:')
    h.boot(emu, { autoPlay: false })
    vi.advanceTimersByTime(60_000)
    expect(emu.calls).toEqual([])
    expect(h.types()).not.toContain('zgc:started')
  })

  it('reports an error instead of hanging when key injection is unavailable', () => {
    const h = setup()
    h.boot(new FakeEmulator({ keys: false, probe: false }), { pDelayMs: 0 })
    expect(h.posted[0]).toEqual({ type: 'zgc:ready', canInjectKeys: false, canReadScreen: false })
    vi.advanceTimersByTime(10)
    expect(h.posted[h.posted.length - 1]?.message).toMatch(/cannot inject keys/)
  })
})

describe('zgc:key', () => {
  it('feeds queued keys one at a time: press, release after 50 ms, next key after the gap', () => {
    const h = setup()
    const emu = new FakeEmulator()
    h.boot(emu, { autoPlay: false })
    h.send({ type: 'zgc:key', charCode: 27, scanCode: 1 })
    h.send({ type: 'zgc:key', charCode: 121, scanCode: 21 })
    h.send({ type: 'zgc:key', charCode: 0, scanCode: 72 })
    expect(emu.calls).toEqual(['key 27,1'])
    vi.advanceTimersByTime(C.KEYUP_DELAY_MS)
    expect(emu.calls).toEqual(['key 27,1', 'up 1'])
    vi.advanceTimersByTime(C.KEY_GAP_MS - 50)
    expect(emu.calls).toHaveLength(2) // the gap is at least 200 ms of emulated time
    vi.advanceTimersByTime(50 + SLACK_MS - 60)
    expect(emu.keys()).toEqual(['key 27,1', 'key 121,21'])
    vi.advanceTimersByTime(2 * (C.KEYUP_DELAY_MS + C.KEY_GAP_MS + SLACK_MS))
    expect(emu.calls).toEqual(['key 27,1', 'up 1', 'key 121,21', 'up 21', 'key 0,72', 'up 72'])
  })

  it('waits for the emulator before the next key, so keys never pile up in the BIOS buffer (05 B.3.2)', () => {
    const h = setup()
    const emu = new FakeEmulator()
    h.boot(emu, { autoPlay: false })
    emu.freeze()
    h.send({ type: 'zgc:key', charCode: 121, scanCode: 21 })
    h.send({ type: 'zgc:key', charCode: 112, scanCode: 25 })
    vi.advanceTimersByTime(30_000)
    expect(emu.calls).toEqual(['key 121,21', 'up 21'])
    emu.thaw()
    vi.advanceTimersByTime(C.KEY_GAP_MS + SLACK_MS)
    expect(emu.keys()).toEqual(['key 121,21', 'key 112,25'])
  })

  it('acknowledges keys that carry a request id once they are delivered', () => {
    const h = setup()
    const emu = new FakeEmulator({ probe: false })
    h.boot(emu, { autoPlay: false })
    h.posted.length = 0
    h.send({ type: 'zgc:key', charCode: 63, scanCode: 53, requestId: 11 })
    h.send({ type: 'zgc:key', charCode: 65, scanCode: 30 })
    h.send({ type: 'zgc:key', charCode: 13, scanCode: 28, requestId: 12 })
    h.send({ type: 'zgc:key', charCode: 13, scanCode: 28, requestId: -1 }) // invalid id: dropped
    vi.advanceTimersByTime(C.KEYUP_DELAY_MS + C.KEY_GAP_MS - 1)
    expect(h.posted).toEqual([])
    vi.advanceTimersByTime(1)
    expect(h.posted).toEqual([{ type: 'zgc:keyDone', requestId: 11 }])
    vi.advanceTimersByTime(2 * (C.KEYUP_DELAY_MS + C.KEY_GAP_MS))
    expect(h.posted).toEqual([
      { type: 'zgc:keyDone', requestId: 11 },
      { type: 'zgc:keyDone', requestId: 12 },
    ])
    expect(emu.keys()).toEqual(['key 63,53', 'key 65,30', 'key 13,28'])
  })

  it('holds keys that arrive before the engine is up, and ignores invalid ones', () => {
    const h = setup()
    const emu = new FakeEmulator()
    h.send({ type: 'zgc:key', charCode: 0, scanCode: 0 })
    h.send({ type: 'zgc:key', charCode: 256, scanCode: 1 })
    h.send({ type: 'zgc:key', charCode: 112, scanCode: 25 })
    h.boot(emu, { autoPlay: false })
    expect(emu.calls).toEqual(['key 112,25'])
  })

  it('keeps the gap between a queued user key and the automatic P', () => {
    const h = setup()
    const emu = new FakeEmulator({ probe: false })
    h.boot(emu, { pDelayMs: 0 })
    h.send({ type: 'zgc:key', charCode: 121, scanCode: 21 })
    vi.advanceTimersByTime(0)
    expect(emu.calls).toEqual(['key 121,21'])
    vi.advanceTimersByTime(C.KEYUP_DELAY_MS + C.KEY_GAP_MS)
    expect(emu.calls).toEqual(['key 121,21', 'up 21', 'key 112,25'])
  })
})

describe('files, volume and focus', () => {
  it('answers getFile with bytes or null, converting number arrays', () => {
    const h = setup()
    const before = setup()
    before.send({ type: 'zgc:getFile', requestId: 1, name: 'SAVED.SAV' })
    expect(before.posted).toEqual([{ type: 'zgc:file', requestId: 1, data: null }])

    const emu = new FakeEmulator()
    const sav = new Uint8Array([1, 2, 3])
    emu.files.set('SAVED.SAV', sav)
    emu.files.set('ZGCTEST.HI', [4, 5])
    h.boot(emu, { autoPlay: false })
    h.posted.length = 0
    h.send({ type: 'zgc:getFile', requestId: 7, name: 'saved.sav' })
    h.send({ type: 'zgc:getFile', requestId: 8, name: 'ZGCTEST.HI' })
    h.send({ type: 'zgc:getFile', requestId: 9, name: 'NONE.SAV' })
    h.send({ type: 'zgc:getFile', requestId: 10, name: '' })
    expect(h.posted).toHaveLength(3)
    expect(h.posted[0]).toEqual({ type: 'zgc:file', requestId: 7, data: sav })
    expect(Array.from(h.posted[1]?.data as Uint8Array)).toEqual([4, 5])
    expect(h.posted[2]).toEqual({ type: 'zgc:file', requestId: 9, data: null })
  })

  it('answers listFiles with the string names', () => {
    const h = setup()
    const emu = new FakeEmulator()
    emu.files.set('ZZT.EXE', new Uint8Array(1))
    h.boot(emu, { autoPlay: false })
    h.posted.length = 0
    h.send({ type: 'zgc:listFiles', requestId: 3 })
    expect(h.posted).toEqual([{ type: 'zgc:fileList', requestId: 3, names: ['ZZT.EXE'] }])
  })

  it('sets the volume of the running emulator', () => {
    const h = setup()
    const emu = new FakeEmulator()
    h.boot(emu, { autoPlay: false })
    h.send({ type: 'zgc:setVolume', volume: 0.75 })
    expect(emu.volume).toBe(0.75)
    h.send({ type: 'zgc:setVolume', volume: 3 })
    expect(emu.volume).toBe(0.75)
  })

  it('reports focus changes only after boot and only when they change', () => {
    const h = setup()
    h.page.notifyFocusChange()
    expect(h.posted).toHaveLength(0)
    h.focused = true
    h.boot(new FakeEmulator(), { autoPlay: false })
    expect(h.types()).toEqual(['zgc:ready', 'zgc:focus-gained'])
    h.page.notifyFocusChange()
    h.focused = false
    h.page.notifyFocusChange()
    h.page.notifyFocusChange()
    h.focused = true
    h.page.notifyFocusChange()
    expect(h.types()).toEqual(['zgc:ready', 'zgc:focus-gained', 'zgc:focus-lost', 'zgc:focus-gained'])
  })

  it('focuses the canvas on zgc:focus', () => {
    const h = setup()
    h.send({ type: 'zgc:focus' })
    expect(h.focusCanvas).toHaveBeenCalledTimes(1)
  })
})

describe('editor hotkeys inside the game (UI-SPEC 17.2, 20.4)', () => {
  it('recognises Ctrl+Enter and Alt+T as return and F5 as restart; everything else goes to ZZT', () => {
    const a = MOD.hotkeyAction
    expect(a({ key: 'Enter', ctrlKey: true })).toBe('return')
    expect(a({ key: 'Enter', metaKey: true })).toBe('return')
    expect(a({ key: 't', code: 'KeyT', altKey: true })).toBe('return')
    expect(a({ key: '†', code: 'KeyT', altKey: true })).toBe('return') // macOS Option+T
    expect(a({ key: 'F5' })).toBe('restart')
    expect(a({ key: 'F5', ctrlKey: true })).toBe('restart')
    expect(a({ key: 'Enter' })).toBeNull()
    expect(a({ key: 'Enter', ctrlKey: true, altKey: true })).toBeNull()
    expect(a({ key: 't', code: 'KeyT' })).toBeNull()
    expect(a({ key: 't', code: 'KeyT', altKey: true, ctrlKey: true })).toBeNull() // AltGr
    expect(a({ key: 'Escape' })).toBeNull()
    expect(a({ key: 'F5', isComposing: true })).toBeNull()
  })

  it('forwards a hotkey to the host', () => {
    const h = setup()
    h.page.hotkey('restart')
    expect(h.posted).toEqual([{ type: 'zgc:hotkey', action: 'restart' }])
  })
})

// ---------------------------------------------------------------------------
// Adversarial checks (verifier)
// ---------------------------------------------------------------------------

describe('emulator console chatter', () => {
  type Fn = (...args: unknown[]) => void
  function fakeConsole(): { con: { log: Fn; error: Fn; debug: Fn }; log: unknown[][]; error: unknown[][]; debug: unknown[][] } {
    const out = { log: [] as unknown[][], error: [] as unknown[][], debug: [] as unknown[][] }
    const con = {
      log: (...a: unknown[]) => void out.log.push(a),
      error: (...a: unknown[]) => void out.error.push(a),
      debug: (...a: unknown[]) => void out.debug.push(a),
    }
    return { con, ...out }
  }

  it('sends the per-run BIOS trace, the .HI probe, the banner and the command line to console.debug', () => {
    const f = fakeConsole()
    MOD.routeEmulatorChatter(f.con)
    // zeta_native.js binds stdio when ZetaInitialize runs, after the page wrapped the console.
    const stderr = f.con.error.bind(f.con)
    const stdout = f.con.log.bind(f.con)
    stderr('int 0x10 AX=0F00 AH=0F AL=00 BX=0000 BL=00')
    stderr('int 0x10 AX=1130 AH=11 AL=30 BX=0200 BL=00')
    stderr('open: file not found: ZGCTEST.HI')
    stdout('zeta 1.2.0 (emsdk 3.1.74)')
    // zeta.min.js: ZetaInitialize logs its ASCII-art logo, then "executing <exe> <args>".
    const logo = [
      '         _        ',
      ' _______| |_ __ _ ',
      String.raw`|_  / _ \ __/ _` + '` |',
      ' / /  __/ || (_| |',
      String.raw`/___\___|\__\__,_|`,
      '',
      ' 1.2.0',
    ].join('\n')
    f.con.log(logo)
    f.con.log('executing zzt.exe ZGCTEST.ZZT')
    expect(f.error).toEqual([])
    expect(f.log).toEqual([])
    expect(f.debug.map((a) => a[0])).toEqual([
      'int 0x10 AX=0F00 AH=0F AL=00 BX=0000 BL=00',
      'int 0x10 AX=1130 AH=11 AL=30 BX=0200 BL=00',
      'open: file not found: ZGCTEST.HI',
      'zeta 1.2.0 (emsdk 3.1.74)',
      logo,
      'executing zzt.exe ZGCTEST.ZZT',
    ])
  })

  it('passes everything else through unchanged, including real emulator errors', () => {
    const f = fakeConsole()
    MOD.routeEmulatorChatter(f.con)
    const err = new Error('boom')
    f.con.error('int 0x21: unimplemented call AX=4400')
    f.con.error('int 0x10: unimplemented font pointer specifier 07')
    f.con.error('int 0x16 AX=1200')
    f.con.error('open: file not found: ZZT.DAT')
    f.con.error('Zeta could not start ZZT:', err)
    f.con.error(err)
    f.con.log('plain log', 1)
    expect(f.error).toEqual([
      ['int 0x21: unimplemented call AX=4400'],
      ['int 0x10: unimplemented font pointer specifier 07'],
      ['int 0x16 AX=1200'],
      ['open: file not found: ZZT.DAT'],
      ['Zeta could not start ZZT:', err],
      [err],
    ])
    expect(f.log).toEqual([['plain log', 1]])
    expect(f.debug).toEqual([])
  })

  it('wraps once, and leaves a console without debug alone', () => {
    const f = fakeConsole()
    MOD.routeEmulatorChatter(f.con)
    const wrapped = f.con.error
    MOD.routeEmulatorChatter(f.con)
    expect(f.con.error).toBe(wrapped)
    f.con.error('int 0x10 AX=0200 AH=02 AL=00 BX=0000 BL=00')
    expect(f.debug.length).toBe(1)
    const bare = { log: () => {}, error: () => {} }
    const before = { ...bare }
    MOD.routeEmulatorChatter(bare)
    expect(bare).toEqual(before)
    expect(() => MOD.routeEmulatorChatter(undefined)).not.toThrow()
  })
})

describe('page start check mirrors protocol.ts', () => {
  it('boots for exactly the zgc:start messages isHostToPageMessage accepts', () => {
    const variants: Record<string, unknown>[] = [
      {},
      { stem: '12345678' },
      { stem: '123456789' },
      { stem: 'A.B' },
      { stem: '' },
      { pDelayMs: 60_000 },
      { pDelayMs: 60_001 },
      { pDelayMs: -1 },
      { pDelayMs: Number.NaN },
      { volume: 0 },
      { volume: 1.01 },
      { blink: -1 },
      { blink: Number.POSITIVE_INFINITY },
      { autoPlay: 1 },
      { worldBytes: new Int8Array(512) },
      { cfgBytes: [42] },
    ]
    for (const v of variants) {
      const h = setup()
      const msg = startMessage(v)
      h.send(msg)
      expect(h.zetaCalls.length === 1, JSON.stringify(v)).toBe(isHostToPageMessage(msg))
    }
  })
})

describe('emulated-time waits across the BIOS midnight rollover (0040:006C wraps at 0x1800B0)', () => {
  it('keeps feeding keys when the tick count wraps to 0', () => {
    const h = setup()
    const heap = new Uint8Array(RAM_BASE + VRAM + 80 * 25 * 2)
    const view = new DataView(heap.buffer)
    let ticks = 0x1800b0 - 2
    const calls: string[] = []
    const native = {
      HEAPU8: heap,
      _zzt_get_ram: (): number => {
        view.setUint32(RAM_BASE + C.BIOS_TICKS_OFFSET, ticks, true)
        return RAM_BASE
      },
      _zzt_key: (c: number, s: number): void => {
        calls.push(`key ${c},${s}`)
      },
      _zzt_keyup: (s: number): void => {
        calls.push(`up ${s}`)
      },
    }
    const timer = setInterval(() => {
      ticks = (ticks + 1) % 0x1800b0
    }, C.PIT_TICK_MS)
    h.boot({ emu: native } as unknown as FakeEmulator, { autoPlay: false })
    h.send({ type: 'zgc:key', charCode: 121, scanCode: 21 })
    h.send({ type: 'zgc:key', charCode: 112, scanCode: 25 })
    vi.advanceTimersByTime(C.KEYUP_DELAY_MS + C.KEY_GAP_MS + 2 * SLACK_MS)
    expect(ticks).toBeLessThan(100) // wrapped
    expect(calls.filter((c) => c.startsWith('key'))).toEqual(['key 121,21', 'key 112,25'])
    clearInterval(timer)
  })
})

describe('auto play does not retry once ZZT took P', () => {
  it('never presses P twice when the title marker is replaced by the load (GAME.PAS WorldLoad)', () => {
    const h = setup()
    const emu = new FakeEmulator()
    emu.writeScreen(C.TITLE_MARKER.x, C.TITLE_MARKER.y, 'Pick a command:')
    h.boot(emu, { pDelayMs: 0 })
    vi.advanceTimersByTime(C.TITLE_SETTLE_MS + SLACK_MS)
    expect(emu.keys()).toHaveLength(1)
    // GamePlayLoop ends with SidebarClearLine(5), then WorldLoad writes 'Loading.....'.
    emu.writeScreen(60, 5, '                    ')
    emu.writeScreen(62, 5, 'Loading.....')
    vi.advanceTimersByTime(5000)
    expect(emu.keys()).toHaveLength(1)
    emu.writeScreen(60, 5, '    Pausing...      ')
    vi.advanceTimersByTime(C.PROBE_INTERVAL_MS)
    expect(h.posted[h.posted.length - 1]).toEqual({ type: 'zgc:started', confirmed: true })
    expect(emu.keys()).toHaveLength(1)
  })
})

// --- Screen drawing as the engine does it (GAME.PAS, TXTWIND.PAS) ---------

/** GAME.PAS › SidebarClearLine(y): #179 at column 60, then 19 spaces. */
function sidebarClearLine(emu: FakeEmulator, y: number): void {
  emu.writeScreen(60, y, '\xB3' + ' '.repeat(19))
}

/** GamePlayLoop › GameDrawSidebar for the player (E_PLAYER): SidebarClear (rows 3-24), then the labels. */
function drawPlayerSidebar(emu: FakeEmulator): void {
  for (let y = 3; y <= 24; y++) sidebarClearLine(emu, y)
  emu.writeScreen(64, 7, ' Health:')
  emu.writeScreen(64, 8, '   Ammo:')
  emu.writeScreen(62, 21, ' S ')
  emu.writeScreen(65, 21, ' Save game')
}

/** GameDrawSidebar for the title screen (E_MONITOR), then "Pick a command:" (GamePlayLoop). */
function drawTitleSidebar(emu: FakeEmulator, pickACommand = true): void {
  for (let y = 3; y <= 24; y++) sidebarClearLine(emu, y)
  emu.writeScreen(62, 7, ' W ')
  emu.writeScreen(65, 7, ' World:')
  emu.writeScreen(62, 11, ' P ')
  emu.writeScreen(65, 11, ' Play')
  if (pickACommand) emu.writeScreen(62, 5, 'Pick a command:')
}

/** GAME.PAS › SidebarPromptYesNo: clears rows 3-5, writes the question at (63, 5) and a '_' after it. */
function drawYesNoPrompt(emu: FakeEmulator, message: string): void {
  for (const y of [3, 4, 5]) sidebarClearLine(emu, y)
  emu.writeScreen(63, 5, message + '_')
}

/** TXTWIND.PAS › TextWindowDrawOpen (open), or PopupPromptString when `popup`. */
function drawModalFrame(emu: FakeEmulator, popup = false): void {
  const frame = C.MODAL_FRAMES[popup ? 1 : 0]!
  for (const line of frame) emu.writeScreen(line.x, line.y, line.text)
}

function clearPlayfieldRows(emu: FakeEmulator, from: number, to: number): void {
  for (let y = from; y <= to; y++) emu.writeScreen(0, y, ' '.repeat(60))
}

/** Boots with auto play and confirms the start: ZZT shows the player's sidebar and "Pausing...". */
function bootToPausedPlay(): { h: Harness; emu: FakeEmulator } {
  const h = setup()
  const emu = new FakeEmulator()
  drawTitleSidebar(emu)
  h.boot(emu, { pDelayMs: 0 })
  vi.advanceTimersByTime(C.TITLE_SETTLE_MS + SLACK_MS)
  expect(emu.keys()).toHaveLength(1)
  drawPlayerSidebar(emu)
  emu.writeScreen(64, 5, 'Pausing...')
  vi.advanceTimersByTime(C.KEYUP_DELAY_MS + C.KEY_GAP_MS + SLACK_MS + C.PROBE_INTERVAL_MS + C.PAUSE_WATCH_MS)
  expect(h.posted.filter((m) => m.type !== 'zgc:paused').at(-1)).toEqual({ type: 'zgc:started', confirmed: true })
  expect(h.posted.at(-1)).toEqual(PAUSED)
  return { h, emu }
}

/** Waits long enough for unpaused play to be reported (PLAYING_SETTLE_MS of emulated time, two watch ticks). */
const PLAYING_REPORT_MS = 2 * C.PAUSE_WATCH_MS + C.PROBE_INTERVAL_MS

const PAUSED = { type: 'zgc:paused', paused: true, state: 'paused' }
const PLAYING = { type: 'zgc:paused', paused: false, state: 'playing' }
const BUSY = { type: 'zgc:paused', paused: true, state: 'busy' }
const TITLE = { type: 'zgc:paused', paused: true, state: 'title' }

function gameStates(h: Harness): unknown[] {
  return h.posted.filter((m) => m.type === 'zgc:paused').map((m) => m.state)
}

describe('paused state (zgc:paused, bb-4)', () => {
  it('reports "Pausing..." at (64, 5) whenever it appears or goes, after zgc:started', () => {
    const h = setup()
    const emu = new FakeEmulator()
    drawTitleSidebar(emu)
    h.boot(emu, { pDelayMs: 0 })
    vi.advanceTimersByTime(C.TITLE_SETTLE_MS + SLACK_MS)
    expect(h.types()).not.toContain('zgc:paused')
    // GameTitleLoop 'P' -> play starts paused.
    drawPlayerSidebar(emu)
    emu.writeScreen(64, 5, 'Pausing...')
    vi.advanceTimersByTime(C.KEYUP_DELAY_MS + C.KEY_GAP_MS + SLACK_MS + C.PROBE_INTERVAL_MS + C.PAUSE_WATCH_MS)
    const started = h.types().indexOf('zgc:started')
    expect(started).toBeGreaterThanOrEqual(0)
    expect(h.posted.slice(started + 1)).toEqual([PAUSED])
    // A direction unpauses: SidebarClearLine(5).
    sidebarClearLine(emu, 5)
    vi.advanceTimersByTime(PLAYING_REPORT_MS)
    expect(h.posted.at(-1)).toEqual(PLAYING)
    // No repeats while nothing changes; P during play (or a passage) pauses again.
    vi.advanceTimersByTime(5 * C.PAUSE_WATCH_MS)
    expect(h.posted.filter((m) => m.type === 'zgc:paused')).toHaveLength(2)
    emu.writeScreen(64, 5, 'Pausing...')
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    expect(h.posted.at(-1)).toEqual(PAUSED)
  })
})

describe('game state (zgc:paused state, r3-3)', () => {
  it('"End this game?" raised from the paused game is busy, not unpaused play; N pauses again', () => {
    const { h, emu } = bootToPausedPlay()
    // GamePlayLoop paused branch: Esc -> GamePromptEndPlay -> SidebarPromptYesNo('End this game? ').
    drawYesNoPrompt(emu, 'End this game? ')
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    expect(h.posted.at(-1)).toEqual(BUSY)
    vi.advanceTimersByTime(10 * C.PAUSE_WATCH_MS)
    expect(gameStates(h)).toEqual(['paused', 'busy'])
    // N: SidebarClearLine(5), and the next pass writes "Pausing..." again.
    sidebarClearLine(emu, 5)
    emu.writeScreen(64, 5, 'Pausing...')
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    expect(h.posted.at(-1)).toEqual(PAUSED)
  })

  it('every sidebar prompt during play is busy: End this game?, the save-game name, Saving..., and the ? prompt', () => {
    const { h, emu } = bootToPausedPlay()
    const play = (): void => {
      sidebarClearLine(emu, 3)
      sidebarClearLine(emu, 4)
      sidebarClearLine(emu, 5)
      vi.advanceTimersByTime(PLAYING_REPORT_MS)
      expect(h.posted.at(-1)).toEqual(PLAYING)
    }
    play()

    // ElementPlayerTick Esc / Q.
    drawYesNoPrompt(emu, 'End this game? ')
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    expect(h.posted.at(-1)).toEqual(BUSY)
    play()

    // S -> GameWorldSave -> SidebarPromptString('Save game:', '.SAV'): prompt on row 3,
    // '        .SAV' at (63, 5), PromptString's arrow on row 4.
    for (const y of [3, 4, 5]) sidebarClearLine(emu, y)
    emu.writeScreen(65, 3, 'Save game:')
    emu.writeScreen(63, 5, '        .SAV')
    emu.writeScreen(63, 4, '\x1F')
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    expect(h.posted.at(-1)).toEqual(BUSY)
    // Enter -> WorldSave writes 'Saving...' at (63, 5) (the prompt cleared rows 3-5 first).
    for (const y of [3, 4, 5]) sidebarClearLine(emu, y)
    emu.writeScreen(63, 5, 'Saving...')
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    expect(gameStates(h).at(-1)).toBe('busy')
    play()

    // ? -> GameDebugPrompt: rows 4-5 cleared, PromptString(63, 5, width 11) with an empty
    // input leaves row 5 blank; only its arrow (#31) at (63, 4) shows the prompt.
    sidebarClearLine(emu, 4)
    sidebarClearLine(emu, 5)
    emu.writeScreen(63, 4, '\x1F' + ' '.repeat(11))
    emu.writeScreen(63, 5, ' '.repeat(11))
    vi.advanceTimersByTime(3 * C.PAUSE_WATCH_MS)
    expect(h.posted.at(-1)).toEqual(BUSY)
    // Typing moves the arrow and fills row 5.
    emu.writeScreen(63, 4, ' \x1F')
    emu.writeScreen(63, 5, 'K')
    vi.advanceTimersByTime(3 * C.PAUSE_WATCH_MS)
    expect(h.posted.at(-1)).toEqual(BUSY)
    // Enter: SidebarClearLine(4), SidebarClearLine(5).
    play()
    expect(gameStates(h)).toEqual(['paused', 'playing', 'busy', 'playing', 'busy', 'playing', 'busy', 'playing'])
  })

  it('text windows and the high-score name prompt are busy, whatever the sidebar shows', () => {
    const { h, emu } = bootToPausedPlay()
    // A scroll touched from the paused game: "Pausing..." stays on the sidebar under the window.
    drawModalFrame(emu)
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    expect(h.posted.at(-1)).toEqual(BUSY)
    clearPlayfieldRows(emu, 3, 21)
    sidebarClearLine(emu, 5) // the player stepped onto the scroll's tile and play resumed
    vi.advanceTimersByTime(PLAYING_REPORT_MS)
    expect(h.posted.at(-1)).toEqual(PLAYING)
    // An object's message during play.
    drawModalFrame(emu)
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    expect(h.posted.at(-1)).toEqual(BUSY)
    clearPlayfieldRows(emu, 3, 21)
    vi.advanceTimersByTime(PLAYING_REPORT_MS)
    expect(h.posted.at(-1)).toEqual(PLAYING)
    // Game over -> HighScoresAdd -> PopupPromptString at (3, 18)..(3, 23); the sidebar still shows play.
    drawModalFrame(emu, true)
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    expect(h.posted.at(-1)).toEqual(BUSY)
  })

  it('a frame only partly on screen (board art, a window still opening) is not a window', () => {
    const { h, emu } = bootToPausedPlay()
    sidebarClearLine(emu, 5)
    emu.writeScreen(C.MODAL_FRAMES[0]![0]!.x, C.MODAL_FRAMES[0]![0]!.y, C.MODAL_FRAMES[0]![0]!.text)
    vi.advanceTimersByTime(PLAYING_REPORT_MS)
    expect(h.posted.at(-1)).toEqual(PLAYING)
  })

  it('reports the title screen after a game ends, and nothing on it as play (About, speed slider, Quit ZZT?)', () => {
    const { h, emu } = bootToPausedPlay()
    sidebarClearLine(emu, 5)
    vi.advanceTimersByTime(PLAYING_REPORT_MS)
    expect(h.posted.at(-1)).toEqual(PLAYING)
    // Esc, Y: back in GameTitleLoop, GamePlayLoop draws the title sidebar and "Pick a command:".
    drawYesNoPrompt(emu, 'End this game? ')
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    drawTitleSidebar(emu)
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    expect(h.posted.at(-1)).toEqual(TITLE)
    // A: GamePlayLoop ends with SidebarClearLine(5), then the about screen opens.
    sidebarClearLine(emu, 5)
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    drawModalFrame(emu)
    vi.advanceTimersByTime(3 * C.PAUSE_WATCH_MS)
    expect(h.posted.at(-1)).toEqual(BUSY)
    drawTitleSidebar(emu)
    clearPlayfieldRows(emu, 3, 21)
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    expect(h.posted.at(-1)).toEqual(TITLE)
    // S: SidebarPromptSlider on the title sidebar; row 5 is blank but this is not play.
    sidebarClearLine(emu, 5)
    emu.writeScreen(66, 21, 'Game speed:')
    vi.advanceTimersByTime(4 * C.PAUSE_WATCH_MS)
    expect(h.posted.at(-1)).toEqual(BUSY)
    // Esc / Q: 'Quit ZZT? ' at (63, 5).
    drawTitleSidebar(emu, false)
    drawYesNoPrompt(emu, 'Quit ZZT? ')
    vi.advanceTimersByTime(4 * C.PAUSE_WATCH_MS)
    expect(gameStates(h)).toEqual(['paused', 'playing', 'busy', 'title', 'busy', 'title', 'busy'])
  })

  it('does not report the moment before a new game shows "Pausing..." as play', () => {
    const { h, emu } = bootToPausedPlay()
    drawTitleSidebar(emu)
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    expect(h.posted.at(-1)).toEqual(TITLE)
    // P: 'Loading.....' at (62, 5), then WorldLoad's SidebarClearLine(5), then GamePlayLoop draws
    // the player's sidebar and the board transition runs before the first "Pausing...".
    sidebarClearLine(emu, 5)
    emu.writeScreen(62, 5, 'Loading.....')
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    drawPlayerSidebar(emu)
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    emu.writeScreen(64, 5, 'Pausing...')
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    expect(gameStates(h)).toEqual(['paused', 'title', 'busy', 'paused'])
  })

  it('does not report play while the emulator is frozen (no emulated time passes)', () => {
    const { h, emu } = bootToPausedPlay()
    emu.freeze()
    sidebarClearLine(emu, 5)
    vi.advanceTimersByTime(20 * C.PAUSE_WATCH_MS)
    expect(gameStates(h)).toEqual(['paused'])
    emu.thaw()
    vi.advanceTimersByTime(PLAYING_REPORT_MS)
    expect(h.posted.at(-1)).toEqual(PLAYING)
  })

  it('without auto play reports nothing until play is first seen paused (boot, about screen, title)', () => {
    const h = setup()
    const emu = new FakeEmulator()
    h.boot(emu, { autoPlay: false })
    // Even a screen that reads as play is not reported before play was first seen paused.
    drawPlayerSidebar(emu)
    vi.advanceTimersByTime(4 * C.PAUSE_WATCH_MS)
    // JustStarted: the about screen, then the title screen.
    drawModalFrame(emu)
    vi.advanceTimersByTime(4 * C.PAUSE_WATCH_MS)
    clearPlayfieldRows(emu, 3, 21)
    drawTitleSidebar(emu)
    vi.advanceTimersByTime(4 * C.PAUSE_WATCH_MS)
    expect(h.types()).not.toContain('zgc:paused')
    // The player presses P.
    drawPlayerSidebar(emu)
    emu.writeScreen(64, 5, 'Pausing...')
    vi.advanceTimersByTime(C.PAUSE_WATCH_MS)
    expect(h.posted.at(-1)).toEqual(PAUSED)
    sidebarClearLine(emu, 5)
    vi.advanceTimersByTime(PLAYING_REPORT_MS)
    expect(gameStates(h)).toEqual(['paused', 'playing'])
  })
})
