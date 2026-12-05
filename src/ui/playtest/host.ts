/**
 * PlaytestHost: binds one PlaytestSession (src/playtest/session.ts, the
 * iframe running ZZT.EXE in Zeta) to the playtest slice.
 *
 * - `attach(container)` (EmulatorFrame mount) creates and mounts a session
 *   with the app's base URL, installs the host as the slice's driver, and
 *   follows `playtest.run`: every new run id starts a fresh iframe with its
 *   payload; `run === null` ends the run. `detach()` destroys the session.
 *   Attach/detach are idempotent and survive React StrictMode's double mount
 *   (a re-attach restarts the current run in a new iframe).
 * - Session events are mapped to slice actions for the run that produced
 *   them: ready / started / error (fatal only before the engine is up) /
 *   focus / hotkeys (Ctrl+Enter, Alt+T → stop; F5 → restart).
 * - `stopRun` collects saved games (*.SAV) from the emulator's RAM disk
 *   before the iframe goes away and offers them as downloads (§17.5). A
 *   restart (F5, Restart, retry) replaces the iframe too, so it collects and
 *   offers them first as well.
 */

import { PlaytestSession } from '../../playtest/session'
import type { PlaytestSessionEvent, PlaytestSessionListener } from '../../playtest/session'
import type { KeyStroke, PlaytestStartPayload } from '../../playtest/protocol'
import { installPlaytestDriver } from '../../state/slices/playtest'
import type { PlaytestCapabilities, PlaytestDriver, PlaytestRun } from '../../state/slices/playtest'
import type { AppStore } from '../../state/store'
import { downloadBytes } from '../../state/persistence/fileAccess'

/** The PlaytestSession surface the host uses (tests pass a fake). */
export interface SessionLike {
  readonly isEngineReady: boolean
  readonly capabilities: PlaytestCapabilities | null
  readonly runId: number
  mount(container: HTMLElement, baseUrl: string): void
  start(payload: PlaytestStartPayload): void
  stop(): void
  destroy(): void
  pressKey(stroke: KeyStroke): boolean
  typeKeys(strokes: readonly KeyStroke[], onProgress?: (delivered: number, total: number) => void): Promise<void>
  getFile(name: string): Promise<Uint8Array | null>
  listFiles(): Promise<readonly string[]>
  setVolume(volume: number): boolean
  focus(): void
  on<K extends PlaytestSessionEvent>(type: K, listener: PlaytestSessionListener<K>): () => void
}

export interface PlaytestHostOptions {
  readonly store: Pick<AppStore, 'getState' | 'subscribe'>
  readonly createSession?: () => SessionLike
  /** App base URL (default import.meta.env.BASE_URL). */
  readonly baseUrl?: string
  /** How long stopRun waits for saved games. Default 250 ms (§17.5: return in under 250 ms). */
  readonly savesTimeoutMs?: number
  /** Offer a download (default: a Blob download link). */
  readonly download?: (name: string, bytes: Uint8Array) => void
}

/** A saved game read from the emulator. */
export interface SavedGameFile {
  readonly name: string
  readonly bytes: Uint8Array
}

/** More than anyone saves in one test; keeps a runaway game from flooding the downloads. */
const MAX_SAVES = 32

/** Resolves `fallback` when `p` takes longer than `ms` or rejects. */
function settleWithin<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms)
    p.then(
      (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      () => {
        clearTimeout(timer)
        resolve(fallback)
      },
    )
  })
}

/** Reads every *.SAV file ZZT wrote during the run (S in the game). */
export async function collectSavedGames(session: Pick<SessionLike, 'listFiles' | 'getFile'>): Promise<SavedGameFile[]> {
  const names = (await session.listFiles()).filter((n) => /\.SAV$/i.test(n)).slice(0, MAX_SAVES)
  const out: SavedGameFile[] = []
  for (const name of names) {
    const bytes = await session.getFile(name)
    if (bytes !== null && bytes.length > 0) out.push({ name: name.toUpperCase(), bytes })
  }
  return out
}

function defaultBaseUrl(): string {
  return import.meta.env.BASE_URL
}

export class PlaytestHost implements PlaytestDriver {
  private readonly store: PlaytestHostOptions['store']
  private readonly createSession: () => SessionLike
  private readonly baseUrl: string
  private readonly savesTimeoutMs: number
  private readonly download: (name: string, bytes: Uint8Array) => void

  private session: SessionLike | null = null
  private container: HTMLElement | null = null
  private cleanups: Array<() => void> = []
  /** Slice run started in the current session, and the session run id it got. */
  private runId: number | null = null
  private sessionRunId = -1
  private removeGameKeyListener: (() => void) | null = null

  constructor(opts: PlaytestHostOptions) {
    this.store = opts.store
    this.createSession = opts.createSession ?? (() => new PlaytestSession())
    this.baseUrl = opts.baseUrl ?? defaultBaseUrl()
    this.savesTimeoutMs = opts.savesTimeoutMs ?? 250
    this.download = opts.download ?? ((name, bytes) => downloadBytes(bytes, name))
  }

  get isAttached(): boolean {
    return this.session !== null
  }

  /** The session's container is mounted: create the session and follow the store. Returns detach. */
  attach(container: HTMLElement): () => void {
    if (this.container === container && this.session !== null) return () => this.detach(container)
    this.detach()
    const session = this.createSession()
    this.session = session
    this.container = container
    this.runId = null
    this.sessionRunId = -1
    try {
      session.mount(container, this.baseUrl)
    } catch (e) {
      console.error('playtest: mounting the emulator failed', e)
    }
    this.cleanups.push(
      installPlaytestDriver(this),
      session.on('ready', (e) => {
        const run = this.ownRun(e.runId)
        if (run === null) return
        this.watchGameKeys(run)
        this.store.getState().playtest.engineReady(run, { canInjectKeys: e.canInjectKeys, canReadScreen: e.canReadScreen })
      }),
      session.on('started', (e) => {
        const run = this.ownRun(e.runId)
        if (run !== null) this.store.getState().playtest.engineStarted(run, e.confirmed)
      }),
      session.on('paused', (e) => {
        const run = this.ownRun(e.runId)
        if (run !== null) this.store.getState().playtest.setGamePaused(run, e.paused)
      }),
      session.on('error', (e) => {
        const run = this.ownRun(e.runId)
        if (run !== null) this.store.getState().playtest.engineError(run, e.message, !session.isEngineReady)
      }),
      session.on('focusLost', (e) => {
        const run = this.ownRun(e.runId)
        if (run !== null) this.store.getState().playtest.setFocusLost(run, true)
      }),
      session.on('focusGained', (e) => {
        const run = this.ownRun(e.runId)
        if (run !== null) this.store.getState().playtest.setFocusLost(run, false)
      }),
      session.on('hotkey', (e) => {
        if (this.ownRun(e.runId) === null) return
        const pt = this.store.getState().playtest
        if (e.action === 'return') pt.stop()
        else pt.restart()
      }),
      this.store.subscribe((s) => s.playtest.run, (run) => this.follow(run), { fireImmediately: true }),
      this.store.subscribe(
        (s) => s.playtest.options.volume,
        (v) => {
          if (this.session?.isEngineReady) this.session.setVolume(Math.min(1, Math.max(0, v)))
        },
      ),
    )
    return () => this.detach(container)
  }

  /** Destroys the session (only if `container` is still the attached one, when given). */
  detach(container?: HTMLElement): void {
    if (container !== undefined && container !== this.container) return
    for (const c of this.cleanups.splice(0)) c()
    this.removeGameKeyListener?.()
    this.removeGameKeyListener = null
    this.session?.destroy()
    this.session = null
    this.container = null
    this.runId = null
    this.sessionRunId = -1
  }

  // -------------------------------------------------------------------------
  // PlaytestDriver
  // -------------------------------------------------------------------------

  stopRun(done: () => void): void {
    const session = this.session
    const finish = (saves: readonly SavedGameFile[]): void => {
      this.endRun()
      done()
      if (saves.length > 0) this.offerSaves(saves)
    }
    if (session === null || !session.isEngineReady) {
      finish([])
      return
    }
    void settleWithin(collectSavedGames(session), this.savesTimeoutMs, [] as SavedGameFile[]).then(finish)
  }

  typeKeys(strokes: readonly KeyStroke[], onProgress: (delivered: number, total: number) => void): Promise<void> {
    if (this.session === null) return Promise.reject(new Error('The game is not running.'))
    return this.session.typeKeys(strokes, onProgress)
  }

  pressKey(stroke: KeyStroke): boolean {
    return this.session?.pressKey(stroke) ?? false
  }

  setVolume(volume: number): void {
    if (this.session?.isEngineReady) this.session.setVolume(Math.min(1, Math.max(0, volume)))
  }

  focusGame(): void {
    this.session?.focus()
  }

  copyText(text: string): void {
    const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
    clip?.writeText(text).catch(() => undefined)
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  /** The slice run id of a session event, or null when it belongs to another run. */
  private ownRun(sessionRunId: number): number | null {
    return this.runId !== null && sessionRunId === this.sessionRunId ? this.runId : null
  }

  private follow(run: PlaytestRun | null): void {
    const session = this.session
    if (session === null) return
    if (run === null) {
      if (this.runId !== null) this.endRun()
      return
    }
    if (run.id === this.runId) return
    const replacing = this.runId !== null && session.isEngineReady
    this.runId = run.id
    if (replacing) {
      // Restart replaces the iframe and its RAM disk: games saved in the old run are collected and offered first (bb-2).
      this.sessionRunId = -1 // the old run's events no longer count
      this.removeGameKeyListener?.()
      this.removeGameKeyListener = null
      void settleWithin(collectSavedGames(session), this.savesTimeoutMs, [] as SavedGameFile[]).then((saves) => {
        if (saves.length > 0) this.offerSaves(saves)
        if (this.session === session && this.runId === run.id) this.startRun(session, run)
      })
      return
    }
    this.startRun(session, run)
  }

  private startRun(session: SessionLike, run: PlaytestRun): void {
    try {
      session.start(run.payload)
      this.sessionRunId = session.runId
    } catch (e) {
      this.sessionRunId = -1
      const message = e instanceof Error ? e.message : String(e)
      this.store.getState().playtest.engineError(run.id, message, true)
    }
  }

  private endRun(): void {
    this.removeGameKeyListener?.()
    this.removeGameKeyListener = null
    this.runId = null
    this.sessionRunId = -1
    try {
      this.session?.stop()
    } catch (e) {
      console.error('playtest: stopping the emulator failed', e)
    }
  }

  /**
   * Keys typed into the game: P on the title screen starts play, the first
   * key during play hides the first-run coach chip. The page is same-origin,
   * so a passive capture listener on its window sees keys without touching
   * them (they still go to ZZT). Removed when the run ends.
   */
  private watchGameKeys(runId: number): void {
    this.removeGameKeyListener?.()
    this.removeGameKeyListener = null
    const win = this.container?.querySelector('iframe')?.contentWindow ?? null
    if (win === null) return
    const onKey = (ev: Event): void => {
      const key = (ev as KeyboardEvent).key
      this.store.getState().playtest.markGameKey(runId, typeof key === 'string' ? key : undefined)
    }
    try {
      win.addEventListener('keydown', onKey, true)
      this.removeGameKeyListener = () => {
        try {
          win.removeEventListener('keydown', onKey, true)
        } catch {
          /* the iframe is gone */
        }
      }
    } catch {
      /* not reachable (should not happen: same origin) */
    }
  }

  /** One toast for the games a run saved; its action downloads every one it mentions (bb-3). */
  private offerSaves(saves: readonly SavedGameFile[]): void {
    const view = this.store.getState().view
    const first = saves[0]
    const message =
      saves.length === 1
        ? `Your test saved a game (${first.name}). It is not kept after this playtest.`
        : `Your test saved ${saves.length} games (${saves.map((f) => f.name).join(', ')}). They are not kept after this playtest.`
    view.toast({
      kind: 'info',
      message,
      durationMs: 12_000,
      actions: [
        saves.length === 1
          ? { label: `Download ${first.name}`, run: () => this.download(first.name, first.bytes) }
          : {
              label: `Download all (${saves.length})`,
              run: () => {
                for (const f of saves) this.download(f.name, f.bytes)
              },
            },
      ],
    })
  }
}
