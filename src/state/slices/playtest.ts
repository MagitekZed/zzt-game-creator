/**
 * Playtest slice (UI-SPEC §17, §24.2). Owned by WP10.
 *
 * State machine of one playtest run of the real ZZT.EXE (docs/PLAYTEST.md):
 *
 *   idle ──start()──► booting ──engineReady──► booting (step 'pressP')
 *     ▲                  │                       │ engineStarted
 *     │                  │ engineError(fatal)    ▼
 *     └──stop()──── error ◄──────────────── running (step 'playing' | 'title')
 *
 * - `start(kind)` first asks WP9's pre-flight (`guardPlaytest`,
 *   src/state/validation/gate.ts): with Blockers it stays 'idle' and WP9's
 *   PreflightSheet offers "Fix first" / "Play anyway" (which calls start
 *   again with `allowBlocked`). It then builds the test copy from the CURRENT
 *   document with core `buildPlaytest` (never mutating it; the copy is a new
 *   clean-written file), synchronously. If the copy itself is refused (rules
 *   ZZT cannot start at all, invalid test options, or Blockers only the copy
 *   has) it stays 'idle' and opens WP10's own pre-flight dialog (a 'playWith'
 *   dialog in preflight mode; "Play anyway" only where the build allows it).
 * - A successful build stores the run (start payload) in `run`; the UI's
 *   PlaytestHost (src/ui/playtest/host.ts) sees it and boots the emulator in
 *   a fresh iframe, then reports session events back through `engineReady`,
 *   `engineStarted`, `engineError`, `setFocusLost` and `markGameKey`.
 * - `stop()` ALWAYS returns to 'idle' (the input dispatcher is in 'playtest'
 *   scope otherwise): at once without a driver, otherwise once the driver
 *   has collected saved games (≤ STOP_GRACE_MS, guaranteed by a timer).
 * - Imperative work (stop with save collection, key injection, volume,
 *   focus) goes through the installed `PlaytestDriver` (the attached host).
 */

import { buildPlaytest } from '../../core/playtest'
import type { PlaytestInventory, PlaytestOptions as CorePlaytestOptions } from '../../core/playtest'
import { debugCommandKeys, KEYS } from '../../playtest/keys'
import type { KeyStroke, PlaytestGameState, PlaytestStartPayload } from '../../playtest/protocol'
import type { RootState, SliceCreator } from '../store'
import type { CoreDiagnostic, PlaytestOptions, PlaytestOverrides } from '../types'
import { guardPlaytest } from '../validation/gate'
import { flushPendingInput } from '../pendingInput'

export type PlaytestStatus = 'idle' | 'building' | 'booting' | 'running' | 'error'
export type PlaytestKind = 'world' | 'board' | 'cursor'

export interface PlaytestOrigin {
  readonly kind: PlaytestKind
  readonly boardIndex: number
  readonly x?: number
  readonly y?: number
}

/**
 * Boot steps shown in the status chip (§17.2): building the copy, starting
 * ZZT, the auto-P countdown, playing; 'title' = the engine runs on the title
 * screen and the player has to press P (auto-P off or keys cannot be injected).
 */
export type PlaytestStep = 'build' | 'start' | 'pressP' | 'title' | 'playing' | null

/** One run of the engine: what the iframe page is started with. */
export interface PlaytestRun {
  /** Increments for every start/restart (stale session events are dropped). */
  readonly id: number
  readonly payload: PlaytestStartPayload
  /** Plain-language notes from buildPlaytest (the first is always core PAUSED_NOTE). */
  readonly notes: readonly string[]
  /** Built with "Play anyway" despite BLOCK diagnostics. */
  readonly playAnyway: boolean
}

export interface PlaytestCapabilities {
  readonly canInjectKeys: boolean
  readonly canReadScreen: boolean
}

/** A debug-prompt command being typed into the game (§17.3 "Type it"). */
export interface PlaytestCheat {
  readonly text: string
  readonly delivered: number
  readonly total: number
}

export interface PlaytestState {
  readonly status: PlaytestStatus
  readonly origin: PlaytestOrigin | null
  /** Options of the current (or last) run. */
  readonly options: PlaytestOptions
  readonly step: PlaytestStep
  /** Fatal error of the current run (status 'error'). */
  readonly error?: string
  // --- WP10 extensions ---
  readonly run: PlaytestRun | null
  /** Engine capabilities once ZZT.EXE runs (null before). */
  readonly capabilities: PlaytestCapabilities | null
  /** After auto-P: true when "Pausing..." was seen on screen, false when it could not be confirmed. */
  readonly confirmed: boolean | null
  /** Epoch ms at which the page will press P (countdown ring), or null. */
  readonly pressPAt: number | null
  /** The game canvas lost keyboard focus (focus veil). */
  readonly focusLost: boolean
  /**
   * A direction key was pressed inside the game during this run: ZZT starts
   * paused and only a direction unpauses it (GAME.PAS › GamePlayLoop, paused
   * branch), so this is the best key-level sign that the game runs (first-run
   * coach chip, cheat sheet "Type it").
   */
  readonly gameKeyPressed: boolean
  /**
   * ZZT's paused state as the page reads it from the screen ("Pausing..." on
   * the sidebar, zgc:paused; bb-4), or null when unknown (no report yet, or
   * the screen can't be read): then `gameKeyPressed` is the best guess.
   */
  readonly gamePaused: boolean | null
  /**
   * What ZZT is doing, read from the screen (zgc:paused `state`; r3-3, r3-4):
   * 'playing', 'paused', 'title' (the title screen, also after a game ends)
   * or 'busy' (a prompt or window is open: keys answer it). Null when unknown
   * (no report yet, or the screen can't be read).
   */
  readonly gameState: PlaytestGameState | null
  /** Non-fatal problem reported after the engine started (e.g. keys cannot be injected). */
  readonly warning: string | null
  /** stop() is collecting saved games and closing (the overlay fades out). */
  readonly stopping: boolean
  readonly cheat: PlaytestCheat | null
}

export interface PlaytestStartOptions {
  /** Options for this run (Play with…); default: the world's remembered options, else Settings › Playtest. */
  readonly options?: PlaytestOptions
  /** "Play anyway": skip the pre-flight and build despite BLOCK diagnostics (never for the rules ZZT cannot start at all). */
  readonly allowBlocked?: boolean
  /** Started from the Play with… dialog (the pre-flight sheet says "with your settings"). */
  readonly from?: 'playWith'
}

/** What start() did: the run is booting, the pre-flight sheet opened, the build failed, or a run is already active. */
export type PlaytestStartResult = 'started' | 'blocked' | 'failed' | 'busy'

export interface PlaytestActions {
  start(kind: PlaytestKind, opts?: PlaytestStartOptions): PlaytestStartResult
  restart(): void
  stop(): void
  setOptions(p: Partial<PlaytestOptions>): void
  injectCheat(text: string): void
  // --- WP10 extensions ---
  /** Presses P in the game (the "Press P" button). False when keys cannot be injected. */
  pressP(): boolean
  /** Session events (PlaytestHost). `runId` = PlaytestRun.id; events of other runs are ignored. */
  engineReady(runId: number, caps: PlaytestCapabilities): void
  engineStarted(runId: number, confirmed: boolean): void
  engineError(runId: number, message: string, fatal: boolean): void
  setFocusLost(runId: number, lost: boolean): void
  /**
   * A key was typed into the game (`key` = KeyboardEvent.key). On the title
   * screen (step 'title') P starts play: the step becomes 'playing'.
   */
  markGameKey(runId: number, key?: string): void
  /** ZZT's paused state changed (session event 'paused' without a state); unpausing also counts as the first game key. */
  setGamePaused(runId: number, paused: boolean): void
  /**
   * ZZT's game state changed (session event 'paused' with its `state`). Back
   * on the title screen after a game ends, the step returns to 'title' (Press
   * P); P from the title screen starts play again (step 'playing').
   */
  setGameState(runId: number, state: PlaytestGameState): void
}

export type PlaytestSlice = PlaytestState & PlaytestActions

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const DEFAULT_PLAYTEST_OPTIONS: PlaytestOptions = Object.freeze({
  autoP: true,
  delayMs: 1000,
  hideEditor: true,
  blink: true,
  volume: 0.2,
  remember: true,
  overrides: Object.freeze({}),
})

/** Auto-press P delay range of the Play with… dialog (§17.4). */
export const MIN_P_DELAY_MS = 600
export const MAX_P_DELAY_MS = 3000

/** Zeta `render.blink_cycle_duration` for authentic EGA blinking (0.534 s, protocol.ts); 0 = steady. */
export const ZETA_BLINK_SECONDS = 0.534

/** Longest stop() waits for the driver (saved-game collection) before forcing 'idle'. */
export const STOP_GRACE_MS = 400

/** Dialog kind used for Play with… and the pre-flight sheet (rendered by WP1's DialogHost → PlayWithDialog). */
export const PLAY_WITH_DIALOG_KIND = 'playWith'

/** dialog.props of the pre-flight sheet (§17.1). */
export interface PreflightDialogProps {
  readonly mode: 'preflight'
  readonly kind: PlaytestKind
  readonly blockers: readonly CoreDiagnostic[]
  /** "Play anyway" is offered (the copy can be built with allowBlocked). */
  readonly canPlayAnyway: boolean
  /** Options of the attempted run (re-used by "Play anyway"). */
  readonly options: PlaytestOptions
}

/** dialog.props of Play with… (§17.4). */
export interface PlayWithDialogProps {
  readonly mode?: 'setup'
  /** Pre-selected start. Default 'board'. */
  readonly kind?: PlaytestKind
}

// ---------------------------------------------------------------------------
// Driver (installed by the UI host while an emulator is attached)
// ---------------------------------------------------------------------------

export interface PlaytestDriver {
  /** Collect saved games, end the run (remove the iframe), then call `done` (once). */
  stopRun(done: () => void): void
  /** Type key strokes into the game one at a time; resolves once all were delivered. */
  typeKeys(strokes: readonly KeyStroke[], onProgress: (delivered: number, total: number) => void): Promise<void>
  pressKey(stroke: KeyStroke): boolean
  setVolume(volume: number): void
  focusGame(): void
  /** Copy text to the clipboard (fallback when keys cannot be injected). */
  copyText(text: string): void
}

let driver: PlaytestDriver | null = null

/** Installs the driver; returns the uninstall function (only removes this driver). */
export function installPlaytestDriver(d: PlaytestDriver): () => void {
  driver = d
  return () => {
    if (driver === d) driver = null
  }
}

export function getPlaytestDriver(): PlaytestDriver | null {
  return driver
}

// ---------------------------------------------------------------------------
// Pure helpers (exported for the UI and tests)
// ---------------------------------------------------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

/**
 * The options a quick play uses: the world's remembered Play with… options
 * (doc.meta.playtestOptions), else the Settings › Playtest defaults.
 */
export function effectivePlaytestOptions(s: RootState): PlaytestOptions {
  const remembered = s.doc.meta.playtestOptions
  if (remembered) return remembered
  const p = s.prefs.playtest
  return {
    autoP: p.autoP,
    delayMs: p.delayMs,
    hideEditor: p.hideEditor,
    blink: DEFAULT_PLAYTEST_OPTIONS.blink,
    volume: p.volume,
    remember: p.rememberOverrides,
    overrides: {},
  }
}

/** True when the overrides change anything (inventory, keys or flags). */
export function hasOverrides(o: PlaytestOverrides): boolean {
  return (
    o.health !== undefined ||
    o.ammo !== undefined ||
    o.gems !== undefined ||
    o.torches !== undefined ||
    o.score !== undefined ||
    o.keys !== undefined ||
    o.flags !== undefined
  )
}

/** Where a run of `kind` starts, from the current editor state. */
export function originFor(s: RootState, kind: PlaytestKind): PlaytestOrigin {
  const e = s.editor
  if (kind === 'world') return { kind, boardIndex: s.doc.world.info.currentBoard }
  if (kind === 'cursor') return { kind, boardIndex: e.boardIndex, x: e.cursor.x, y: e.cursor.y }
  return { kind, boardIndex: e.boardIndex }
}

/** buildPlaytest options for an origin and run options. */
export function coreBuildOptions(origin: PlaytestOrigin, options: PlaytestOptions, expert: boolean, allowBlocked: boolean): CorePlaytestOptions {
  const o = options.overrides
  const inventory: PlaytestInventory = {}
  if (o.health !== undefined) inventory.health = o.health
  if (o.ammo !== undefined) inventory.ammo = o.ammo
  if (o.gems !== undefined) inventory.gems = o.gems
  if (o.torches !== undefined) inventory.torches = o.torches
  if (o.score !== undefined) inventory.score = o.score
  if (o.keys !== undefined) inventory.keys = o.keys.map((k) => (k ? 1 : 0))
  return {
    ...(origin.kind !== 'world' ? { startBoard: origin.boardIndex } : {}),
    ...(origin.kind === 'cursor' && origin.x !== undefined && origin.y !== undefined ? { startAt: { x: origin.x, y: origin.y } } : {}),
    ...(Object.keys(inventory).length > 0 ? { inventory } : {}),
    ...(o.flags !== undefined ? { flags: o.flags } : {}),
    hideEditor: options.hideEditor,
    expert,
    allowBlocked,
  }
}

/** The page start payload for a built copy and run options. */
export function startPayload(built: { stem: string; worldBytes: Uint8Array; cfgBytes: Uint8Array }, options: PlaytestOptions): PlaytestStartPayload {
  return {
    worldBytes: built.worldBytes,
    stem: built.stem,
    cfgBytes: built.cfgBytes,
    autoPlay: options.autoP,
    pDelayMs: clamp(Math.round(options.delayMs), 0, 60_000),
    volume: clamp(options.volume, 0, 1),
    blink: options.blink ? ZETA_BLINK_SECONDS : 0,
  }
}

/** The player's cell on a board, or null (no player stat). */
export function playerCell(s: RootState, boardIndex: number): { x: number; y: number } | null {
  const p = s.doc.world.boards[boardIndex]?.stats[0]
  return p ? { x: p.x, y: p.y } : null
}

/**
 * Keys ZZT reads as a direction (INPUT.PAS › InputUpdate: the arrow keys and
 * 8 / 4 / 6 / 2). In the paused branch of GamePlayLoop only a direction (or
 * Esc) does anything; every other key is ignored.
 */
export function isDirectionKey(key: string | undefined): boolean {
  return key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight' || key === '8' || key === '4' || key === '6' || key === '2'
}

/** "Play from cursor" is pointless on the player's own cell (§17.1). */
export function cursorOnPlayer(s: RootState): boolean {
  const p = playerCell(s, s.editor.boardIndex)
  return p !== null && p.x === s.editor.cursor.x && p.y === s.editor.cursor.y
}

// ---------------------------------------------------------------------------
// Slice
// ---------------------------------------------------------------------------

/** Everything a run sets; restored on stop (origin and options are kept for display). */
const RUN_RESET = {
  step: null,
  error: undefined,
  run: null,
  capabilities: null,
  confirmed: null,
  pressPAt: null,
  focusLost: false,
  gameKeyPressed: false,
  gamePaused: null,
  gameState: null,
  warning: null,
  stopping: false,
  cheat: null,
} as const satisfies Partial<PlaytestState>

let runCounter = 0

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

export const createPlaytestSlice: SliceCreator<PlaytestSlice> = (set, get) => {
  const setPlaytest = (p: Partial<PlaytestState>): void => set((s) => ({ playtest: { ...s.playtest, ...p } }))
  const pt = (): PlaytestSlice => get().playtest
  const isCurrent = (runId: number): boolean => pt().run?.id === runId && pt().status !== 'idle'

  /** Starts a run of a built copy. */
  const launch = (origin: PlaytestOrigin, options: PlaytestOptions, payload: PlaytestStartPayload, notes: readonly string[], playAnyway: boolean): void => {
    runCounter++
    setPlaytest({
      ...RUN_RESET,
      status: 'booting',
      step: 'start',
      origin,
      options,
      run: { id: runCounter, payload, notes, playAnyway },
    })
  }

  return {
    status: 'idle',
    origin: null,
    options: DEFAULT_PLAYTEST_OPTIONS,
    ...RUN_RESET,

    start(kind, opts = {}) {
      if (pt().status !== 'idle') return 'busy'
      // Pending input (the code editor's last ≤300 ms of typing) belongs in the test copy (st-9).
      flushPendingInput()
      const allowBlocked = opts.allowBlocked === true
      if (!allowBlocked) {
        // Soft gate (§17.1): WP9's PreflightSheet ("Fix first" / "Play anyway") for the world's Blockers.
        let clear = true
        try {
          const g = get()
          const gOrigin = originFor(g, kind)
          const gOptions = opts.options ?? effectivePlaytestOptions(g)
          const gExpert = g.prefs.experience === 'expert'
          clear = guardPlaytest(get, {
            kind: opts.from === 'playWith' ? 'with' : kind,
            // The exact "Play anyway" answer (xp-15): does the forced build start? Evaluated only when something blocks.
            canPlayAnyway: () => {
              try {
                return buildPlaytest(get().doc.world, coreBuildOptions(gOrigin, gOptions, gExpert, true)).blocked === undefined
              } catch {
                return false
              }
            },
            onPlay: () => {
              get().playtest.start(kind, { ...opts, allowBlocked: true })
            },
          })
        } catch (e) {
          console.error('playtest: the pre-flight check failed; building the test copy anyway', e)
        }
        if (!clear) return 'blocked'
      }
      const s = get()
      const origin = originFor(s, kind)
      const options = opts.options ?? effectivePlaytestOptions(s)
      const expert = s.prefs.experience === 'expert'
      // The CURRENT document (including a stroke or float in progress); buildPlaytest never mutates it.
      const world = s.doc.world
      const build = (force: boolean) => buildPlaytest(world, coreBuildOptions(origin, options, expert, force))
      let strict
      try {
        strict = build(false)
      } catch (e) {
        console.error('playtest: building the test copy failed', e)
        s.view.toast({ kind: 'error', message: `Couldn't build the test copy: ${errorMessage(e)}` })
        return 'failed'
      }
      if (strict.blocked === undefined) {
        launch(origin, options, startPayload(strict, options), strict.notes, false)
        return 'started'
      }
      // Blockers remain in the copy. "Play anyway" works unless core refuses even then
      // (rules ZZT cannot start at all: W-BC-1, W-HDR-2; invalid test options 'PT-…').
      let forced: ReturnType<typeof build> | null = null
      try {
        forced = build(true)
      } catch {
        forced = null
      }
      if (allowBlocked && forced !== null && forced.blocked === undefined) {
        launch(origin, options, startPayload(forced, options), forced.notes, true)
        return 'started'
      }
      const blockers = (allowBlocked ? forced?.blocked : undefined) ?? strict.blocked
      const canPlayAnyway = !allowBlocked && forced !== null && forced.blocked === undefined
      const props: PreflightDialogProps = { mode: 'preflight', kind, blockers, canPlayAnyway, options }
      s.view.openDialog({ kind: PLAY_WITH_DIALOG_KIND, props: props as unknown as Readonly<Record<string, unknown>> })
      return 'blocked'
    },

    restart() {
      const cur = pt()
      if (cur.status === 'idle' || cur.stopping || cur.run === null) return
      // Same copy (the document cannot change while the overlay is up), fresh iframe; current volume.
      const payload: PlaytestStartPayload = { ...cur.run.payload, volume: clamp(cur.options.volume, 0, 1) }
      launch(cur.origin ?? { kind: 'board', boardIndex: get().editor.boardIndex }, cur.options, payload, cur.run.notes, cur.run.playAnyway)
    },

    stop() {
      const cur = pt()
      if (cur.status === 'idle' || cur.stopping) return
      let finished = false
      let timer: ReturnType<typeof setTimeout> | null = null
      const finish = (): void => {
        if (finished) return
        finished = true
        if (timer !== null) clearTimeout(timer)
        setPlaytest({ ...RUN_RESET, status: 'idle' })
      }
      const d = driver
      if (d === null) {
        finish()
        return
      }
      setPlaytest({ stopping: true })
      timer = setTimeout(finish, STOP_GRACE_MS)
      try {
        d.stopRun(finish)
      } catch (e) {
        console.error('playtest: stopping the run failed', e)
        finish()
      }
    },

    setOptions(p) {
      const s = get()
      const options: PlaytestOptions = { ...s.playtest.options, ...p }
      setPlaytest({ options })
      if (p.volume !== undefined) {
        const volume = clamp(p.volume, 0, 1)
        // The volume is a global preference; keep a remembered per-world copy in step.
        if (s.prefs.playtest.volume !== volume) s.prefs.set('playtest', { ...s.prefs.playtest, volume })
        const remembered = s.doc.meta.playtestOptions
        if (remembered && p.remember === undefined && remembered.volume !== volume) {
          s.doc.setMeta((m) => (m.playtestOptions ? { ...m, playtestOptions: { ...m.playtestOptions, volume } } : m))
        }
        if (s.playtest.status !== 'idle') driver?.setVolume(volume)
      }
      // A full set from Play with… (it always carries `remember`): remember per world, or forget.
      if (p.remember !== undefined) {
        s.doc.setMeta((m) => ({ ...m, playtestOptions: options.remember ? options : null }))
      }
    },

    injectCheat(text) {
      const cur = pt()
      if (cur.status === 'idle' || cur.stopping || cur.run === null) return
      if (cur.cheat !== null) return // one command at a time
      let strokes: KeyStroke[]
      try {
        strokes = debugCommandKeys(text)
      } catch (e) {
        get().view.toast({ kind: 'warning', message: errorMessage(e) })
        return
      }
      // A prompt or window is open, or the game has ended: the keys would answer "End this game?", name a
      // saved game or drive the title screen (r3-4). Only play reads the '?' prompt.
      if (cur.gameState === 'busy' || cur.gameState === 'title') {
        get().view.toast({
          kind: 'info',
          message: cur.gameState === 'busy' ? `ZZT is asking a question or showing a window. Finish it in the game, then type ${text}.` : `The game has ended. Press P to play again, then type ${text}.`,
        })
        return
      }
      const d = driver
      if (d === null || cur.capabilities === null || !cur.capabilities.canInjectKeys) {
        d?.copyText(text)
        get().view.toast({
          kind: 'info',
          message: `Press ? in the game, then type ${text} and press Enter.${d !== null ? ' (Copied to the clipboard.)' : ''}`,
        })
        return
      }
      const runId = cur.run.id
      setPlaytest({ cheat: { text, delivered: 0, total: strokes.length } })
      const done = (): void => {
        if (pt().cheat?.text === text) setPlaytest({ cheat: null })
      }
      d.typeKeys(strokes, (delivered, total) => {
        if (isCurrent(runId) && pt().cheat?.text === text) setPlaytest({ cheat: { text, delivered, total } })
      })
        .then(() => {
          done()
          if (isCurrent(runId)) d.focusGame()
        })
        .catch((e: unknown) => {
          done()
          if (isCurrent(runId)) get().view.toast({ kind: 'warning', message: `Couldn't type ${text}: ${errorMessage(e)}` })
        })
    },

    pressP() {
      const cur = pt()
      if (cur.status === 'idle' || cur.run === null || driver === null) return false
      const ok = driver.pressKey(KEYS.P)
      if (!ok) return false
      // On the title screen P starts play (GAME.PAS › GameTitleLoop).
      if (cur.step === 'title') setPlaytest({ status: 'running', step: 'playing', confirmed: null })
      driver.focusGame()
      return true
    },

    engineReady(runId, caps) {
      if (!isCurrent(runId)) return
      const { options } = pt()
      if (options.autoP && caps.canInjectKeys) {
        setPlaytest({ capabilities: caps, status: 'booting', step: 'pressP', pressPAt: Date.now() + Math.max(0, options.delayMs), error: undefined })
      } else {
        setPlaytest({ capabilities: caps, status: 'running', step: 'title', pressPAt: null, error: undefined })
      }
    },

    engineStarted(runId, confirmed) {
      if (!isCurrent(runId)) return
      setPlaytest({ status: 'running', step: 'playing', confirmed, pressPAt: null })
    },

    engineError(runId, message, fatal) {
      if (!isCurrent(runId)) return
      if (fatal) {
        setPlaytest({ status: 'error', error: message, pressPAt: null, cheat: null })
        return
      }
      // The engine still runs (e.g. keys cannot be injected): the player presses P themselves.
      const cur = pt()
      setPlaytest({
        warning: message,
        ...(cur.step !== 'playing' ? { status: 'running' as const, step: 'title' as const, pressPAt: null } : {}),
      })
    },

    setFocusLost(runId, lost) {
      if (!isCurrent(runId) || pt().focusLost === lost) return
      setPlaytest({ focusLost: lost })
    },

    markGameKey(runId, key) {
      if (!isCurrent(runId)) return
      const cur = pt()
      if (cur.step === 'title') {
        // GAME.PAS › GameTitleLoop: P (re)loads the world and starts play, paused.
        if (key === 'p' || key === 'P') setPlaytest({ status: 'running', step: 'playing', confirmed: null })
        return
      }
      if (cur.step !== 'playing' || cur.gameKeyPressed) return
      // Any other key leaves a paused game paused (bb-4): cheats typed now would be ignored.
      if (!isDirectionKey(key)) return
      setPlaytest({ gameKeyPressed: true })
    },

    setGamePaused(runId, paused) {
      if (!isCurrent(runId)) return
      const cur = pt()
      if (cur.gamePaused === paused && (paused || cur.gameKeyPressed)) return
      setPlaytest(paused ? { gamePaused: true } : { gamePaused: false, gameKeyPressed: true })
    },

    setGameState(runId, state) {
      if (!isCurrent(runId)) return
      const cur = pt()
      if (state === 'title') {
        // GAME.PAS › GameTitleLoop again (the game ended): Press P, and the next game starts paused (r3-4).
        if (cur.gameState === 'title' && cur.step === 'title') return
        setPlaytest({
          gameState: 'title',
          gamePaused: null,
          gameKeyPressed: false,
          ...(cur.step === 'playing' ? { status: 'running' as const, step: 'title' as const, confirmed: null, pressPAt: null } : {}),
        })
        return
      }
      // Play (paused or not) seen on screen: P from the title screen started a game. A window or prompt ('busy')
      // can also open over the title screen, so it never moves the step.
      const toPlay = cur.step === 'title' && state !== 'busy' ? { status: 'running' as const, step: 'playing' as const, confirmed: null } : {}
      const paused = state !== 'playing'
      if (cur.gameState === state && cur.gamePaused === paused && Object.keys(toPlay).length === 0 && (paused || cur.gameKeyPressed)) return
      setPlaytest({ gameState: state, gamePaused: paused, ...(paused ? {} : { gameKeyPressed: true }), ...toPlay })
    },
  }
}
