/**
 * postMessage protocol between the editor (the host window) and the playtest
 * page (public/playtest/index.html + playtest.js) that runs the real ZZT.EXE
 * in the Zeta emulator inside a same-origin iframe.
 *
 * This file is the source of truth for the message shapes. The page is plain
 * browser JavaScript served as a static file (no bundling), so
 * public/playtest/playtest.js mirrors these shapes and checks by hand. Keep
 * both in sync; docs/PLAYTEST.md describes the protocol for humans.
 *
 * Both sides only accept messages whose `origin` is their own origin and
 * whose `source` is the expected window (the iframe's contentWindow on the
 * host side, `window.parent` on the page side).
 */

// ---------------------------------------------------------------------------
// Shared value types
// ---------------------------------------------------------------------------

/**
 * One key press as Zeta's web build feeds it to the emulated BIOS:
 * `emu._zzt_key(charCode, scanCode)` followed by `emu._zzt_keyup(scanCode)`.
 * `charCode` is the ASCII code ZZT's `ReadKey` returns (0 for extended keys
 * such as arrows), `scanCode` the PC XT scan code (see keys.ts).
 */
export interface KeyStroke {
  readonly charCode: number
  readonly scanCode: number
}

/** Everything the page needs to boot one playtest run. */
export interface PlaytestStartPayload {
  /** The complete temporary world file (built by core/playtest per 05 B.3.5). */
  readonly worldBytes: Uint8Array
  /**
   * DOS file stem of the world, without extension. The page stores the world
   * as `${stem}.ZZT` and runs `ZZT.EXE ${stem}.ZZT`. Must equal the world
   * header's Name (see {@link startPayloadProblems}).
   */
  readonly stem: string
  /** The ZZT.CFG file, e.g. `*ZGCTEST\r\nREGISTERED\r\n` (05 B.2.2). */
  readonly cfgBytes: Uint8Array
  /** Inject P automatically once the title screen is up. */
  readonly autoPlay: boolean
  /** Minimum delay after the engine booted before P is injected. */
  readonly pDelayMs: number
  /**
   * Initial audio volume, 0..1 (Zeta `audio.volume`). The vendored zeta.min.js
   * defaults to 0.05 (`e.volume || .05`, so 0 also means 0.05 there; the page
   * re-applies the value with `setVolume` after boot).
   */
  readonly volume?: number
  /**
   * Zeta `render.blink_cycle_duration` in seconds: 0.534 = Zeta's default
   * (authentic blinking), 0 = no blinking (low colours), -1 = no blinking with
   * high-intensity backgrounds (not authentic; preview only, 05 C.1).
   */
  readonly blink?: number
}

// ---------------------------------------------------------------------------
// Host -> page messages
// ---------------------------------------------------------------------------

export interface ZgcStartMessage extends PlaytestStartPayload {
  readonly type: 'zgc:start'
}

/** Read a file from the emulator's RAM file system (e.g. SAVED.SAV, ZGCTEST.HI). */
export interface ZgcGetFileMessage {
  readonly type: 'zgc:getFile'
  readonly requestId: number
  readonly name: string
}

/** List the files in the emulator's RAM file system. */
export interface ZgcListFilesMessage {
  readonly type: 'zgc:listFiles'
  readonly requestId: number
}

/**
 * Inject one key press. The page queues keys and feeds them one at a time.
 * With a `requestId` the page answers `zgc:keyDone` once the key has been
 * delivered (pressed, released, and the gap before the next key has passed).
 */
export interface ZgcKeyMessage extends KeyStroke {
  readonly type: 'zgc:key'
  readonly requestId?: number
}

export interface ZgcSetVolumeMessage {
  readonly type: 'zgc:setVolume'
  readonly volume: number
}

/** Ask the page to give keyboard focus to the game canvas. */
export interface ZgcFocusMessage {
  readonly type: 'zgc:focus'
}

export type ZgcHostToPageMessage =
  | ZgcStartMessage
  | ZgcGetFileMessage
  | ZgcListFilesMessage
  | ZgcKeyMessage
  | ZgcSetVolumeMessage
  | ZgcFocusMessage

// ---------------------------------------------------------------------------
// Page -> host messages
// ---------------------------------------------------------------------------

/** The page script has loaded and is listening; the host may now send `zgc:start`. */
export interface ZgcHelloMessage {
  readonly type: 'zgc:hello'
}

/**
 * Zeta booted ZZT.EXE (K, C, Enter already sent by Zeta's `skip_kc`).
 * `canInjectKeys`: the pinned Zeta exposes `emu._zzt_key` / `_zzt_keyup`
 * (an internal API, 05 B.4.1); when false the UI must ask the player to type.
 * `canReadScreen`: the page can read the emulated text screen, so auto-play
 * can confirm that play started.
 */
export interface ZgcReadyMessage {
  readonly type: 'zgc:ready'
  readonly canInjectKeys: boolean
  readonly canReadScreen: boolean
}

/**
 * P was injected (autoPlay only). `confirmed` is true when the page saw ZZT's
 * "Pausing..." sidebar text on the emulated screen, i.e. play really started
 * on the header's CurrentBoard; false when it could not confirm that (for
 * example because the header Name did not match the file and the reload failed).
 */
export interface ZgcStartedMessage {
  readonly type: 'zgc:started'
  readonly confirmed: boolean
}

/**
 * What ZZT is doing, as the playtest page reads it from the emulated screen
 * (bb-4, r3-3; public/playtest/playtest.js › readGameState):
 * - 'playing': unpaused play with no prompt or window open. The player's
 *   sidebar is up (" Health:" at (64, 7), GAME.PAS › GameDrawSidebar), sidebar
 *   row 5 is clear (SidebarClearLine(5): the unpause branch of GamePlayLoop
 *   and every sidebar prompt leave it so) and no PromptString arrow is on
 *   row 4. Only now does ELEMENTS.PAS › ElementPlayerTick read typed keys
 *   (the '?' cheat prompt included).
 * - 'paused': "Pausing..." at (64, 5) (GamePlayLoop, GamePaused branch). Play
 *   always starts paused; P during play, passages and the zap restart pause again.
 * - 'title': "Pick a command:" at (62, 5): the title screen, also after a game ends.
 * - 'busy': anything else. A sidebar prompt ("End this game?", the save-game
 *   name, the '?' prompt; SidebarPromptYesNo / SidebarPromptString /
 *   GameDebugPrompt), "Loading....." / "Saving...", an open text window
 *   (scroll, object message, help, high scores) or the high-score name prompt
 *   (PopupPromptString). Keys typed now answer the prompt or window.
 */
export type PlaytestGameState = 'playing' | 'paused' | 'title' | 'busy'

export const PLAYTEST_GAME_STATES: readonly PlaytestGameState[] = ['playing', 'paused', 'title', 'busy']

/**
 * ZZT's game state changed (see {@link PlaytestGameState}). Sent only when the
 * screen can be read, on each change, never before play has first been seen
 * paused (play always starts paused) and, with auto play, never before
 * `zgc:started`. Unpaused play is reported once it has lasted 200 ms of
 * emulated time (the player's sidebar shows a clear row 5 for a moment before
 * play starts paused and after a game ends); every other state at once.
 */
export interface ZgcPausedMessage {
  readonly type: 'zgc:paused'
  /** True unless `state` is 'playing': keys typed for the game (cheats) would not reach play now. */
  readonly paused: boolean
  readonly state: PlaytestGameState
}

export interface ZgcErrorMessage {
  readonly type: 'zgc:error'
  readonly message: string
}

/** Answer to `zgc:getFile`; `data` is null when the file does not exist. */
export interface ZgcFileMessage {
  readonly type: 'zgc:file'
  readonly requestId: number
  readonly data: Uint8Array | null
}

/** Answer to `zgc:listFiles`. */
export interface ZgcFileListMessage {
  readonly type: 'zgc:fileList'
  readonly requestId: number
  readonly names: readonly string[]
}

/** A `zgc:key` with this `requestId` has been delivered to ZZT. */
export interface ZgcKeyDoneMessage {
  readonly type: 'zgc:keyDone'
  readonly requestId: number
}

/**
 * Editor shortcuts typed inside the game (the iframe has the keyboard), caught
 * in the capture phase so they never reach ZZT (UI-SPEC §17.2, §20.4):
 * Ctrl+Enter or Alt+T -> 'return' to the editor, F5 -> 'restart'.
 */
export type PlaytestHotkeyAction = 'return' | 'restart'

export interface ZgcHotkeyMessage {
  readonly type: 'zgc:hotkey'
  readonly action: PlaytestHotkeyAction
}

/** The game canvas lost keyboard focus (keys typed now do not reach ZZT). */
export interface ZgcFocusLostMessage {
  readonly type: 'zgc:focus-lost'
}

/** The game canvas has keyboard focus again. */
export interface ZgcFocusGainedMessage {
  readonly type: 'zgc:focus-gained'
}

export type ZgcPageToHostMessage =
  | ZgcHelloMessage
  | ZgcReadyMessage
  | ZgcStartedMessage
  | ZgcPausedMessage
  | ZgcErrorMessage
  | ZgcFileMessage
  | ZgcFileListMessage
  | ZgcKeyDoneMessage
  | ZgcHotkeyMessage
  | ZgcFocusLostMessage
  | ZgcFocusGainedMessage

export type ZgcHostToPageType = ZgcHostToPageMessage['type']
export type ZgcPageToHostType = ZgcPageToHostMessage['type']

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * Accepted playtest file stems: 1..8 characters, letters, digits, '_' and '-'.
 * 8 is the DOS 8.3 limit; Zeta's VFS rewrites longer names to `XXXXXX~1`
 * style 8.3 aliases (`use83Names`), which would break the reload by Name.
 */
export const PLAYTEST_STEM_PATTERN = /^[A-Za-z0-9_-]{1,8}$/

/** Upper bound for `pDelayMs`, to catch unit mistakes (seconds vs ms). */
export const MAX_P_DELAY_MS = 60_000

/** World header layout used by the Name check (01 §3.1, 05 B.3.3 header table). */
export const WORLD_HEADER_BYTES = 512
export const WORLD_NAME_LENGTH_OFFSET = 29
export const WORLD_NAME_CAPACITY = 20

// ---------------------------------------------------------------------------
// Guards
// ---------------------------------------------------------------------------

type UnknownRecord = Readonly<Record<string, unknown>>

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null
}

/**
 * Realm-independent Uint8Array check. `instanceof` fails for arrays created in
 * another window (iframe), so compare the built-in tag instead.
 */
export function isUint8Array(value: unknown): value is Uint8Array {
  return Object.prototype.toString.call(value) === '[object Uint8Array]'
}

function isByte(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 255
}

function isRequestId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isVolume(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** True for one of the {@link PLAYTEST_GAME_STATES}. */
export function isPlaytestGameState(value: unknown): value is PlaytestGameState {
  return typeof value === 'string' && (PLAYTEST_GAME_STATES as readonly string[]).includes(value)
}

/** A key stroke Zeta can deliver: both codes are bytes and at least one is non-zero. */
export function isKeyStroke(value: unknown): value is KeyStroke {
  return (
    isRecord(value) &&
    isByte(value.charCode) &&
    isByte(value.scanCode) &&
    (value.charCode !== 0 || value.scanCode !== 0)
  )
}

function isStartMessageShape(m: UnknownRecord): boolean {
  return (
    isUint8Array(m.worldBytes) &&
    typeof m.stem === 'string' &&
    PLAYTEST_STEM_PATTERN.test(m.stem) &&
    isUint8Array(m.cfgBytes) &&
    typeof m.autoPlay === 'boolean' &&
    isFiniteNumber(m.pDelayMs) &&
    m.pDelayMs >= 0 &&
    m.pDelayMs <= MAX_P_DELAY_MS &&
    (m.volume === undefined || isVolume(m.volume)) &&
    (m.blink === undefined || isFiniteNumber(m.blink))
  )
}

/** True when `value` is a well-formed host -> page message. */
export function isHostToPageMessage(value: unknown): value is ZgcHostToPageMessage {
  if (!isRecord(value)) return false
  switch (value.type) {
    case 'zgc:start':
      return isStartMessageShape(value)
    case 'zgc:getFile':
      return isRequestId(value.requestId) && typeof value.name === 'string' && value.name.length > 0
    case 'zgc:listFiles':
      return isRequestId(value.requestId)
    case 'zgc:key':
      return isKeyStroke(value) && (value.requestId === undefined || isRequestId(value.requestId))
    case 'zgc:setVolume':
      return isVolume(value.volume)
    case 'zgc:focus':
      return true
    default:
      return false
  }
}

/** True when `value` is a well-formed page -> host message. */
export function isPageToHostMessage(value: unknown): value is ZgcPageToHostMessage {
  if (!isRecord(value)) return false
  switch (value.type) {
    case 'zgc:hello':
    case 'zgc:focus-lost':
    case 'zgc:focus-gained':
      return true
    case 'zgc:ready':
      return typeof value.canInjectKeys === 'boolean' && typeof value.canReadScreen === 'boolean'
    case 'zgc:keyDone':
      return isRequestId(value.requestId)
    case 'zgc:hotkey':
      return value.action === 'return' || value.action === 'restart'
    case 'zgc:started':
      return typeof value.confirmed === 'boolean'
    case 'zgc:paused':
      return isPlaytestGameState(value.state) && value.paused === (value.state !== 'playing')
    case 'zgc:error':
      return typeof value.message === 'string'
    case 'zgc:file':
      return isRequestId(value.requestId) && (value.data === null || isUint8Array(value.data))
    case 'zgc:fileList':
      return (
        isRequestId(value.requestId) &&
        Array.isArray(value.names) &&
        value.names.every((n: unknown) => typeof n === 'string')
      )
    default:
      return false
  }
}

// ---------------------------------------------------------------------------
// Payload checks
// ---------------------------------------------------------------------------

/**
 * Reads the world header Name (`World.Info.Name`, a Pascal string[20] whose
 * length byte is at file offset 29 and characters at 30..49; 01 §3.1,
 * 05 B.3.3). Returns the bytes as a ByteString-style string (one char per
 * byte), or null when the header is too short or the length byte exceeds 20.
 */
export function readWorldName(worldBytes: Uint8Array): string | null {
  if (worldBytes.length < WORLD_HEADER_BYTES) return null
  const len = worldBytes[WORLD_NAME_LENGTH_OFFSET] ?? 0
  if (len > WORLD_NAME_CAPACITY) return null
  let name = ''
  for (let i = 0; i < len; i++) name += String.fromCharCode(worldBytes[WORLD_NAME_LENGTH_OFFSET + 1 + i] ?? 0)
  return name
}

/** GAMEVARS.PAS: `MAX_BOARD = 100` (BoardData: array[0 .. MAX_BOARD]). */
const MAX_BOARD_ID = 100
/** int16 offsets in the 512-byte header: format marker, BoardCount, Info.CurrentBoard (01 §3.1). */
const WORLD_MARKER_OFFSET = 0
const WORLD_BOARD_COUNT_OFFSET = 2
const WORLD_CURRENT_BOARD_OFFSET = 17

function readI16(bytes: Uint8Array, at: number): number {
  const v = (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8)
  return v >= 0x8000 ? v - 0x10000 : v
}

/**
 * Header checks the reload by Name depends on (GAME.PAS › WorldLoad):
 * - the first int16 must be the ZZT 3.2 marker -1. A value >= 0 is the older
 *   layout where Info (and so Name) starts 2 bytes earlier, and any other
 *   negative value stops the load with "You need a newer version of ZZT!".
 * - BoardCount (signed) must be 0..MAX_BOARD, since WorldLoad reads boards
 *   0..BoardCount into `BoardData: array[0 .. MAX_BOARD]`.
 * - Info.CurrentBoard (signed) must be 0..BoardCount: after the reload
 *   GameTitleLoop calls BoardChange(World.Info.CurrentBoard), and BoardOpen
 *   only falls back for ids above BoardCount by using CurrentBoard itself, so
 *   an out-of-range id opens an unloaded board pointer.
 */
function worldHeaderProblems(worldBytes: Uint8Array): string[] {
  const marker = readI16(worldBytes, WORLD_MARKER_OFFSET)
  if (marker !== -1) {
    return [`world header starts with ${marker}, not the ZZT 3.2 format marker -1 (GAME.PAS WorldLoad)`]
  }
  const boardCount = readI16(worldBytes, WORLD_BOARD_COUNT_OFFSET)
  if (boardCount < 0 || boardCount > MAX_BOARD_ID) {
    return [`world header BoardCount is ${boardCount}; ZZT needs 0 to ${MAX_BOARD_ID} (GAME.PAS WorldLoad)`]
  }
  const currentBoard = readI16(worldBytes, WORLD_CURRENT_BOARD_OFFSET)
  if (currentBoard < 0 || currentBoard > boardCount) {
    return [
      `world header CurrentBoard is ${currentBoard}, but the world has boards 0 to ${boardCount}: ` +
        'P starts play on CurrentBoard (GAME.PAS GameTitleLoop, BoardOpen)',
    ]
  }
  return []
}

/** Upper-cases ASCII a-z only (DOS file names; never Unicode case mapping). */
function asciiUpper(s: string): string {
  return s.replace(/[a-z]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 32))
}

/**
 * Lists everything wrong with a start payload (empty when it is usable).
 *
 * Engine rule checked here: on the title screen, P reloads the world by the
 * header's Name, not by the file that was opened (GAME.PAS › GameTitleLoop
 * 'P': `WorldLoad(World.Info.Name, '.ZZT', false)`, because the start-up
 * title-only load forces IsSave; 05 B.3.3, 01 §3.3). The page stores the
 * world as `${stem}.ZZT` (and ZZT.PAS › ParseArguments strips the `.ZZT` from
 * the argument), so the Name must equal the stem or P fails to load the
 * world. Zeta's VFS matches file names case-insensitively (`ignoreCase:
 * "upper"`), so the comparison ignores ASCII case. The header must also be a
 * ZZT 3.2 header whose BoardCount and CurrentBoard are in range (see
 * worldHeaderProblems), or the Name offset and the start board are wrong.
 */
export function startPayloadProblems(payload: PlaytestStartPayload): string[] {
  const problems: string[] = []
  if (!isUint8Array(payload.worldBytes)) {
    problems.push('worldBytes must be a Uint8Array')
  } else if (payload.worldBytes.length < WORLD_HEADER_BYTES) {
    problems.push(`worldBytes is ${payload.worldBytes.length} bytes; a world file is at least ${WORLD_HEADER_BYTES}`)
  }
  if (typeof payload.stem !== 'string' || !PLAYTEST_STEM_PATTERN.test(payload.stem)) {
    problems.push(`stem ${JSON.stringify(payload.stem)} must be 1-8 characters of A-Z, 0-9, '_' or '-'`)
  }
  if (!isUint8Array(payload.cfgBytes)) problems.push('cfgBytes must be a Uint8Array')
  if (typeof payload.autoPlay !== 'boolean') problems.push('autoPlay must be a boolean')
  if (!isFiniteNumber(payload.pDelayMs) || payload.pDelayMs < 0 || payload.pDelayMs > MAX_P_DELAY_MS) {
    problems.push(`pDelayMs must be a number of milliseconds between 0 and ${MAX_P_DELAY_MS}`)
  }
  if (payload.volume !== undefined && !isVolume(payload.volume)) problems.push('volume must be between 0 and 1')
  if (payload.blink !== undefined && !isFiniteNumber(payload.blink)) problems.push('blink must be a finite number')

  if (problems.length === 0) {
    problems.push(...worldHeaderProblems(payload.worldBytes))
  }
  if (problems.length === 0) {
    const lengthByte = payload.worldBytes[WORLD_NAME_LENGTH_OFFSET] ?? 0
    const name = readWorldName(payload.worldBytes)
    if (name === null) {
      problems.push(`world header Name length byte is ${lengthByte} (more than ${WORLD_NAME_CAPACITY})`)
    } else if (asciiUpper(name) !== asciiUpper(payload.stem)) {
      problems.push(
        `world header Name ${JSON.stringify(name)} must equal the stem ${JSON.stringify(payload.stem)}: ` +
          'ZZT reloads the world by its Name when P is pressed (GAME.PAS GameTitleLoop)',
      )
    }
  }
  return problems
}
