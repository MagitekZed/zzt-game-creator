/**
 * PlaytestSession: hosts the playtest page (public/playtest/index.html) in a
 * same-origin iframe and drives it over the postMessage protocol in
 * protocol.ts. DOM-only (no React) so the UI can wrap it.
 *
 * Every run gets a fresh iframe: Zeta installs global listeners and has no
 * teardown, so the only reliable reset is a new browsing context (05 B.5.1).
 * The session waits for the page's `zgc:hello` (the page script is loaded and
 * listening) before posting `zgc:start`.
 */

import {
  isPageToHostMessage,
  isKeyStroke,
  startPayloadProblems,
  type KeyStroke,
  type PlaytestGameState,
  type PlaytestHotkeyAction,
  type PlaytestStartPayload,
  type ZgcHostToPageMessage,
  type ZgcPageToHostMessage,
  type ZgcStartMessage,
} from './protocol'

/** Path of the playtest page below the app's base URL. */
export const PLAYTEST_PAGE_PATH = 'playtest/index.html'

/** `${baseUrl}playtest/index.html`, adding the missing '/' to `baseUrl` if needed. */
export function playtestPageUrl(baseUrl: string): string {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  return `${base}${PLAYTEST_PAGE_PATH}`
}

/**
 * - idle: mounted, no run (yet, or after stop())
 * - loading: a run was requested; waiting for the page and for Zeta to boot
 * - ready: ZZT.EXE is running (title screen; P not injected yet or autoPlay off)
 * - started: P was injected (see `started.confirmed`)
 * - error: the last run reported an error or timed out
 * - destroyed: destroy() was called
 */
export type PlaytestState = 'idle' | 'loading' | 'ready' | 'started' | 'error' | 'destroyed'

/** What the running engine supports (reported by the page with `zgc:ready`). */
export interface PlaytestCapabilities {
  /** Keys can be injected (pressKey / pressKeys / typeKeys work). */
  readonly canInjectKeys: boolean
  /** The page can read the emulated screen, so `started.confirmed` is meaningful. */
  readonly canReadScreen: boolean
}

export interface PlaytestSessionEventMap {
  readonly stateChange: { readonly runId: number; readonly state: PlaytestState }
  readonly ready: { readonly runId: number } & PlaytestCapabilities
  readonly started: { readonly runId: number; readonly confirmed: boolean }
  /**
   * ZZT's game state changed, read from the screen (only when it can be read;
   * see PlaytestGameState in protocol.ts): 'playing', 'paused' ("Pausing..."),
   * 'title' ("Pick a command:") or 'busy' (a prompt, window, load or save).
   * `paused` is true unless `state` is 'playing', i.e. keys typed for the game
   * (cheats) would not reach play now.
   */
  readonly paused: { readonly runId: number; readonly paused: boolean; readonly state: PlaytestGameState }
  readonly error: { readonly runId: number; readonly message: string }
  readonly focusLost: { readonly runId: number }
  readonly focusGained: { readonly runId: number }
  /**
   * An editor shortcut was typed while the game had the keyboard (UI-SPEC
   * §17.2): 'return' (Ctrl+Enter, Alt+T) or 'restart' (F5). The page keeps
   * these keys from ZZT; the UI decides what to do.
   */
  readonly hotkey: { readonly runId: number; readonly action: PlaytestHotkeyAction }
}

export type PlaytestSessionEvent = keyof PlaytestSessionEventMap
export type PlaytestSessionListener<K extends PlaytestSessionEvent> = (event: PlaytestSessionEventMap[K]) => void

export interface PlaytestSessionOptions {
  /** Time allowed from start() until the page reports `zgc:ready`. Default 30 000 ms. */
  readonly bootTimeoutMs?: number
  /** Time allowed for a getFile/listFiles answer. Default 5 000 ms. */
  readonly requestTimeoutMs?: number
  /** Focus the game when the engine is ready. Default true. */
  readonly autoFocus?: boolean
}

export const DEFAULT_BOOT_TIMEOUT_MS = 30_000
export const DEFAULT_REQUEST_TIMEOUT_MS = 5_000

type TimerHandle = ReturnType<typeof setTimeout>

/** A typeKeys() call waiting for the page's `zgc:keyDone` acknowledgements. */
interface KeyBatch {
  readonly total: number
  delivered: number
  readonly resolve: () => void
  readonly reject: (reason: Error) => void
  readonly onProgress: ((delivered: number, total: number) => void) | undefined
}

interface PendingRequest {
  readonly kind: 'file' | 'fileList'
  readonly resolve: (value: Uint8Array | null | readonly string[]) => void
  readonly reject: (reason: Error) => void
  readonly timer: TimerHandle
}

type ListenerSet = Set<(event: never) => void>

export class PlaytestSession {
  private readonly bootTimeoutMs: number
  private readonly requestTimeoutMs: number
  private readonly autoFocus: boolean

  private container: HTMLElement | null = null
  private hostWindow: Window | null = null
  private pageUrl = ''
  private iframe: HTMLIFrameElement | null = null
  /** The current iframe has been given a run (a fresh iframe is needed for the next one). */
  private iframeUsed = false
  /** The current iframe's page said `zgc:hello`. */
  private pageListening = false
  /** The start message of the current run, posted once the page listens. */
  private runMessage: ZgcStartMessage | null = null
  /** runMessage was posted to the current page (only then can it answer `zgc:ready`). */
  private runPosted = false
  private lastPayload: PlaytestStartPayload | null = null
  private engineReady = false
  private caps: PlaytestCapabilities | null = null
  private bootTimer: TimerHandle | null = null
  private nextRequestId = 1
  private readonly pending = new Map<number, PendingRequest>()
  private readonly keyBatches = new Map<number, KeyBatch>()
  private readonly listeners = new Map<PlaytestSessionEvent, ListenerSet>()
  private currentState: PlaytestState = 'idle'
  private currentRunId = 0

  private readonly onMessage = (event: MessageEvent): void => {
    this.handleMessage(event)
  }

  constructor(options: PlaytestSessionOptions = {}) {
    this.bootTimeoutMs = options.bootTimeoutMs ?? DEFAULT_BOOT_TIMEOUT_MS
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
    this.autoFocus = options.autoFocus ?? true
  }

  get state(): PlaytestState {
    return this.currentState
  }

  /** Increments on every start()/restart(); events carry the run they belong to. */
  get runId(): number {
    return this.currentRunId
  }

  get isMounted(): boolean {
    return this.container !== null
  }

  /** True once the current run's engine is up (keys and file requests are accepted). */
  get isEngineReady(): boolean {
    return this.engineReady
  }

  /** The running engine's capabilities, or null before `ready`. */
  get capabilities(): PlaytestCapabilities | null {
    return this.engineReady ? this.caps : null
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  /**
   * Creates the playtest iframe inside `container`. `baseUrl` is the app's
   * base URL (pass `import.meta.env.BASE_URL`). The page preloads and waits,
   * so the first start() does not have to wait for it.
   */
  mount(container: HTMLElement, baseUrl: string): void {
    if (this.currentState === 'destroyed') throw new Error('PlaytestSession: mount() after destroy()')
    if (this.container !== null) throw new Error('PlaytestSession: already mounted')
    const win = container.ownerDocument.defaultView
    if (win === null) throw new Error('PlaytestSession: the container is not in a window')
    this.container = container
    this.hostWindow = win
    this.pageUrl = playtestPageUrl(baseUrl)
    win.addEventListener('message', this.onMessage)
    this.replaceIframe()
  }

  /**
   * Boots a new run of the real engine with `payload`. Throws when the payload
   * is unusable (see startPayloadProblems) or the session is not mounted.
   * Results arrive as `ready` / `started` / `error` events.
   */
  start(payload: PlaytestStartPayload): void {
    this.assertMounted('start')
    const problems = startPayloadProblems(payload)
    if (problems.length > 0) throw new Error(`Invalid playtest payload: ${problems.join('; ')}`)

    this.rejectPending('A new playtest run was started')
    this.clearBootTimer()
    if (this.iframe === null || this.iframeUsed) this.replaceIframe()
    this.iframeUsed = true
    this.lastPayload = payload
    this.engineReady = false
    this.caps = null
    this.currentRunId += 1
    this.runMessage = buildStartMessage(payload)
    this.runPosted = false
    this.setState('loading')
    this.armBootTimer()
    if (this.pageListening) this.postRun()
  }

  /**
   * Restarts the last run from scratch in a fresh iframe (same world bytes).
   * This is deliberately a full reload rather than ZZT's own "Esc, Y, P": that
   * key sequence replays from memory when play was never unpaused, and after a
   * game over with a score it lands in the high-score name prompt
   * (EDITOR.PAS › HighScoresAdd), so it is not a reliable restart.
   */
  restart(): void {
    if (this.lastPayload === null) throw new Error('PlaytestSession: nothing to restart')
    this.start(this.lastPayload)
  }

  /**
   * Ends the current run: removes its iframe (which stops the emulator) and
   * rejects pending requests. The session stays mounted; start() or
   * restart() creates a fresh iframe. Read files you need (getFile) first.
   */
  stop(): void {
    this.assertMounted('stop')
    this.rejectPending('The playtest run was stopped')
    this.clearBootTimer()
    this.iframe?.remove()
    this.iframe = null
    this.iframeUsed = false
    this.pageListening = false
    this.runMessage = null
    this.runPosted = false
    this.engineReady = false
    this.caps = null
    this.setState('idle')
  }

  /** Removes the iframe and every listener. The session cannot be reused. */
  destroy(): void {
    if (this.currentState === 'destroyed') return
    this.rejectPending('The playtest session was destroyed')
    this.clearBootTimer()
    this.hostWindow?.removeEventListener('message', this.onMessage)
    this.iframe?.remove()
    this.iframe = null
    this.container = null
    this.hostWindow = null
    this.runMessage = null
    this.runPosted = false
    this.engineReady = false
    this.caps = null
    this.pageListening = false
    this.setState('destroyed')
    this.listeners.clear()
  }

  // -------------------------------------------------------------------------
  // Commands
  // -------------------------------------------------------------------------

  /**
   * Injects one key press into ZZT (e.g. KEYS.P from keys.ts). The page feeds
   * queued keys one at a time, because ZZT's InputUpdate keeps only one of
   * several buffered keys (05 B.3.2). Returns false when no engine is running
   * or it cannot take injected keys (see `capabilities`).
   */
  pressKey(stroke: KeyStroke): boolean
  pressKey(charCode: number, scanCode: number): boolean
  pressKey(strokeOrChar: KeyStroke | number, scanCode?: number): boolean {
    const stroke: KeyStroke =
      typeof strokeOrChar === 'number' ? { charCode: strokeOrChar, scanCode: scanCode ?? 0 } : strokeOrChar
    if (!isKeyStroke(stroke)) throw new RangeError('PlaytestSession.pressKey: charCode and scanCode must be bytes, not both 0')
    if (!this.canSendKeys()) return false
    this.post({ type: 'zgc:key', charCode: stroke.charCode, scanCode: stroke.scanCode })
    return true
  }

  /** Injects several keys in order (see pressKey). Returns false when keys cannot be sent. */
  pressKeys(strokes: readonly KeyStroke[]): boolean {
    for (const stroke of strokes) {
      if (!isKeyStroke(stroke)) throw new RangeError('PlaytestSession.pressKeys: invalid key stroke')
    }
    if (!this.canSendKeys()) return false
    for (const stroke of strokes) this.post({ type: 'zgc:key', charCode: stroke.charCode, scanCode: stroke.scanCode })
    return true
  }

  /**
   * Like pressKeys, but resolves once ZZT has been given every key (the page
   * acknowledges each one), calling `onProgress(delivered, total)` after each
   * key: for the cheat sheet's "Type it" progress, e.g. with
   * `debugCommandKeys('HEALTH')`. Delivery waits while the emulator is paused
   * (page not rendered). Rejects when keys cannot be sent, or when the run is
   * replaced, stopped or destroyed first.
   */
  typeKeys(strokes: readonly KeyStroke[], onProgress?: (delivered: number, total: number) => void): Promise<void> {
    for (const stroke of strokes) {
      if (!isKeyStroke(stroke)) return Promise.reject(new RangeError('PlaytestSession.typeKeys: invalid key stroke'))
    }
    if (!this.canSendKeys()) {
      return Promise.reject(new Error('PlaytestSession: no running engine can take injected keys'))
    }
    if (strokes.length === 0) return Promise.resolve()
    return new Promise<void>((resolve, reject) => {
      const batch: KeyBatch = { total: strokes.length, delivered: 0, resolve, reject, onProgress }
      for (const stroke of strokes) {
        const requestId = this.nextRequestId++
        this.keyBatches.set(requestId, batch)
        this.post({ type: 'zgc:key', charCode: stroke.charCode, scanCode: stroke.scanCode, requestId })
      }
    })
  }

  /**
   * Reads a file from the emulator's RAM file system, e.g. 'SAVED.SAV' or
   * 'ZGCTEST.HI' (05 B.3.5 step 8). Names are case-insensitive. Resolves null
   * when the file does not exist; rejects when no engine is running, the run
   * is replaced, or the page does not answer in time.
   */
  getFile(name: string): Promise<Uint8Array | null> {
    if (name.length === 0) return Promise.reject(new Error('PlaytestSession.getFile: empty file name'))
    return this.request<Uint8Array | null>('file', (requestId) => ({ type: 'zgc:getFile', requestId, name }))
  }

  /** Lists the emulator's files (upper-case names, sorted by Zeta). */
  listFiles(): Promise<readonly string[]> {
    return this.request<readonly string[]>('fileList', (requestId) => ({ type: 'zgc:listFiles', requestId }))
  }

  /** Sets the audio volume (0..1) of the running engine. Returns false when no engine is running. */
  setVolume(volume: number): boolean {
    if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
      throw new RangeError('PlaytestSession.setVolume: volume must be between 0 and 1')
    }
    if (!this.engineReady) return false
    this.post({ type: 'zgc:setVolume', volume })
    return true
  }

  /** Moves keyboard focus into the game (the iframe, then its canvas). */
  focus(): void {
    const frame = this.iframe
    if (frame === null) return
    frame.focus()
    frame.contentWindow?.focus()
    if (this.pageListening) this.post({ type: 'zgc:focus' })
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------

  /** Subscribes to an event; returns the unsubscribe function. */
  on<K extends PlaytestSessionEvent>(type: K, listener: PlaytestSessionListener<K>): () => void {
    let set = this.listeners.get(type)
    if (set === undefined) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(listener)
    return () => this.off(type, listener)
  }

  off<K extends PlaytestSessionEvent>(type: K, listener: PlaytestSessionListener<K>): void {
    this.listeners.get(type)?.delete(listener)
  }

  private emit<K extends PlaytestSessionEvent>(type: K, event: PlaytestSessionEventMap[K]): void {
    const set = this.listeners.get(type)
    if (set === undefined) return
    // A throwing listener must not stop the others or the session's own
    // bookkeeping (e.g. a stateChange listener would otherwise swallow `ready`).
    for (const listener of [...set]) {
      try {
        ;(listener as PlaytestSessionListener<K>)(event)
      } catch (err) {
        console.error(`PlaytestSession: a '${type}' listener threw`, err)
      }
    }
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  private assertMounted(method: string): void {
    if (this.currentState === 'destroyed') throw new Error(`PlaytestSession: ${method}() after destroy()`)
    if (this.container === null) throw new Error(`PlaytestSession: ${method}() before mount()`)
  }

  private setState(state: PlaytestState): void {
    if (this.currentState === state) return
    this.currentState = state
    this.emit('stateChange', { runId: this.currentRunId, state })
  }

  private replaceIframe(): void {
    const container = this.container
    if (container === null) return
    this.iframe?.remove()
    const frame = container.ownerDocument.createElement('iframe')
    frame.title = 'ZZT playtest'
    frame.setAttribute('allow', 'autoplay')
    frame.style.cssText = 'display:block;width:100%;height:100%;border:0;background:#000'
    frame.src = this.pageUrl
    container.appendChild(frame)
    this.iframe = frame
    this.iframeUsed = false
    this.pageListening = false
    this.runPosted = false
  }

  private postRun(): void {
    if (this.runMessage === null) return
    this.post(this.runMessage)
    this.runPosted = true
  }

  private post(message: ZgcHostToPageMessage): void {
    const target = this.iframe?.contentWindow
    const win = this.hostWindow
    if (target === null || target === undefined || win === null) return
    // Same origin only. Typed arrays are copied (no transfer list), so the
    // caller's world bytes stay usable for restart().
    target.postMessage(message, win.location.origin)
  }

  private handleMessage(event: MessageEvent): void {
    const win = this.hostWindow
    const frame = this.iframe
    if (win === null || frame === null) return
    if (event.origin !== win.location.origin) return
    if (frame.contentWindow === null || event.source !== frame.contentWindow) return
    const data: unknown = event.data
    if (!isPageToHostMessage(data)) return
    this.dispatch(data)
  }

  private dispatch(message: ZgcPageToHostMessage): void {
    const runId = this.currentRunId
    switch (message.type) {
      case 'zgc:hello':
        // Also covers the page reloading itself: a fresh page needs the run again.
        this.pageListening = true
        if (this.runMessage !== null) {
          // A reloaded page has lost the old page's queued keys and file
          // requests: settle them now instead of letting typeKeys() hang.
          if (this.runPosted) this.rejectPending('The playtest page reloaded')
          this.engineReady = false
          this.caps = null
          this.setState('loading')
          if (this.bootTimer === null) this.armBootTimer()
          this.postRun()
        }
        return
      case 'zgc:ready': {
        if (!this.runPosted) return
        this.clearBootTimer()
        this.engineReady = true
        this.caps = { canInjectKeys: message.canInjectKeys, canReadScreen: message.canReadScreen }
        this.setState('ready')
        this.emit('ready', { runId, ...this.caps })
        if (this.autoFocus) this.focus()
        return
      }
      case 'zgc:started':
        if (!this.engineReady) return
        this.setState('started')
        this.emit('started', { runId, confirmed: message.confirmed })
        return
      case 'zgc:paused':
        if (!this.engineReady) return
        this.emit('paused', { runId, paused: message.paused, state: message.state })
        return
      case 'zgc:error':
        this.clearBootTimer()
        this.setState('error')
        this.emit('error', { runId, message: message.message })
        return
      case 'zgc:file':
        this.settle(message.requestId, 'file', message.data)
        return
      case 'zgc:fileList':
        this.settle(message.requestId, 'fileList', message.names)
        return
      case 'zgc:keyDone':
        this.keyDelivered(message.requestId)
        return
      case 'zgc:hotkey':
        this.emit('hotkey', { runId, action: message.action })
        return
      case 'zgc:focus-lost':
        this.emit('focusLost', { runId })
        return
      case 'zgc:focus-gained':
        this.emit('focusGained', { runId })
        return
    }
  }

  private request<T extends Uint8Array | null | readonly string[]>(
    kind: PendingRequest['kind'],
    build: (requestId: number) => ZgcHostToPageMessage,
  ): Promise<T> {
    if (this.currentState === 'destroyed') return Promise.reject(new Error('PlaytestSession: destroyed'))
    if (!this.engineReady) return Promise.reject(new Error('PlaytestSession: no playtest engine is running'))
    const requestId = this.nextRequestId++
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId)
        reject(new Error(`PlaytestSession: the playtest page did not answer within ${this.requestTimeoutMs} ms`))
      }, this.requestTimeoutMs)
      this.pending.set(requestId, {
        kind,
        resolve: (value) => resolve(value as T),
        reject,
        timer,
      })
      this.post(build(requestId))
    })
  }

  private settle(requestId: number, kind: PendingRequest['kind'], value: Uint8Array | null | readonly string[]): void {
    const pending = this.pending.get(requestId)
    if (pending === undefined || pending.kind !== kind) return
    this.pending.delete(requestId)
    clearTimeout(pending.timer)
    pending.resolve(value)
  }

  private canSendKeys(): boolean {
    return this.engineReady && this.caps !== null && this.caps.canInjectKeys
  }

  private keyDelivered(requestId: number): void {
    const batch = this.keyBatches.get(requestId)
    if (batch === undefined) return
    this.keyBatches.delete(requestId)
    batch.delivered += 1
    try {
      batch.onProgress?.(batch.delivered, batch.total)
    } catch (err) {
      console.error('PlaytestSession: a typeKeys progress callback threw', err)
    }
    if (batch.delivered === batch.total) batch.resolve()
  }

  private rejectPending(reason: string): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(new Error(`PlaytestSession: ${reason}`))
    }
    this.pending.clear()
    for (const batch of new Set(this.keyBatches.values())) batch.reject(new Error(`PlaytestSession: ${reason}`))
    this.keyBatches.clear()
  }

  private armBootTimer(): void {
    this.clearBootTimer()
    const runId = this.currentRunId
    this.bootTimer = setTimeout(() => {
      this.bootTimer = null
      if (runId !== this.currentRunId || this.engineReady) return
      const seconds = Math.round(this.bootTimeoutMs / 1000)
      const message = this.pageListening
        ? `The ZZT engine did not finish loading within ${seconds} s.`
        : `The playtest page (${this.pageUrl}) did not load within ${seconds} s.`
      this.setState('error')
      this.emit('error', { runId, message })
    }, this.bootTimeoutMs)
  }

  private clearBootTimer(): void {
    if (this.bootTimer !== null) {
      clearTimeout(this.bootTimer)
      this.bootTimer = null
    }
  }
}

/** Picks exactly the protocol fields (callers may pass objects with extra properties). */
function buildStartMessage(payload: PlaytestStartPayload): ZgcStartMessage {
  return {
    type: 'zgc:start',
    worldBytes: payload.worldBytes,
    stem: payload.stem,
    cfgBytes: payload.cfgBytes,
    autoPlay: payload.autoPlay,
    pDelayMs: payload.pDelayMs,
    ...(payload.volume !== undefined ? { volume: payload.volume } : {}),
    ...(payload.blink !== undefined ? { blink: payload.blink } : {}),
  }
}
