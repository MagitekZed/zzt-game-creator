/**
 * ZZT 3.2 keyboard reference for the playtest UI (cheat sheet, "press P"
 * buttons) and the key strokes Zeta's web build would produce for them.
 *
 * Engine behaviour comes from the Reconstruction of ZZT (cited per entry);
 * the scan codes come from Zeta 1.2.0's web keymap (public/playtest/zeta/
 * zeta.min.js, built from web/src/keymap.js; 05 B.4.1).
 */

import type { KeyStroke } from './protocol'

// ---------------------------------------------------------------------------
// Zeta's keymap (KeyboardEvent.key -> PC XT scan code), ported verbatim
// ---------------------------------------------------------------------------

function buildZetaKeymap(): ReadonlyMap<string, number> {
  const map = new Map<string, number>([
    ['ArrowUp', 72],
    ['ArrowLeft', 75],
    ['ArrowRight', 77],
    ['ArrowDown', 80],
    ['Home', 71],
    ['End', 79],
    ['Insert', 82],
    ['Delete', 83],
    ['PageUp', 73],
    ['PageDown', 81],
    ['Enter', 28],
    ['Escape', 1],
    ['Backspace', 14],
    ['Tab', 15],
    ['-', 12],
    ['_', 12],
    ['=', 13],
    ['+', 13],
    ['`', 41],
    ['~', 41],
    ['\\', 43],
    ['|', 43],
    ['*', 55],
    [' ', 57],
  ])
  const run = (chars: string, first: number): void => {
    for (let i = 0; i < chars.length; i++) map.set(chars.charAt(i), first + i)
  }
  run('1234567890', 2)
  run('QWERTYUIOP{}', 16)
  run('qwertyuiop[]', 16)
  run("asdfghjkl;'", 30)
  run('ASDFGHJKL:"', 30)
  run('zxcvbnm,./', 44)
  run('ZXCVBNM<>?', 44)
  for (let f = 1; f <= 10; f++) map.set(`F${f}`, 58 + f)
  return map
}

const ZETA_KEYMAP = buildZetaKeymap()

/** Zeta's `keyCode -> charCode` table for named keys (8, 9, 13, 27). */
const ZETA_NAMED_CHAR = new Map<string, number>([
  ['Backspace', 8],
  ['Tab', 9],
  ['Enter', 13],
  ['Escape', 27],
])

/** Scan code Zeta sends for a `KeyboardEvent.key` value, or 0 when it has none. */
export function zetaScanCode(key: string): number {
  return ZETA_KEYMAP.get(key) ?? 0
}

/**
 * The (charCode, scanCode) pair Zeta's keydown handler would send for a
 * `KeyboardEvent.key` without Ctrl: single printable ASCII characters send
 * their code, named keys use Zeta's keyCode table, and scan codes 70..83
 * (cursor/keypad keys) always send charCode 0 so ZZT sees an extended key.
 * Returns null when Zeta would send nothing.
 */
export function zetaKeyStroke(key: string): KeyStroke | null {
  let charCode = 0
  if (key.length === 1) {
    const code = key.charCodeAt(0)
    if (code < 32 || code > 126) return null
    charCode = code
  } else {
    charCode = ZETA_NAMED_CHAR.get(key) ?? 0
  }
  const scanCode = zetaScanCode(key)
  if (scanCode >= 70 && scanCode <= 83) charCode = 0
  if (charCode === 0 && scanCode === 0) return null
  return { charCode, scanCode }
}

/** Scan codes for the keys the playtest UI injects (Zeta keymap; e.g. P = 25 = 0x19, 05 B.4.1). */
export const SCAN = {
  ESC: 0x01,
  BACKSPACE: 0x0e,
  TAB: 0x0f,
  Q: 0x10,
  W: 0x11,
  E: 0x12,
  R: 0x13,
  T: 0x14,
  Y: 0x15,
  P: 0x19,
  ENTER: 0x1c,
  A: 0x1e,
  S: 0x1f,
  F: 0x21,
  H: 0x23,
  K: 0x25,
  PIPE: 0x2b,
  C: 0x2e,
  B: 0x30,
  N: 0x31,
  QUESTION: 0x35,
  SPACE: 0x39,
  UP: 0x48,
  LEFT: 0x4b,
  RIGHT: 0x4d,
  DOWN: 0x50,
} as const

const letter = (lower: string, scanCode: number): KeyStroke => ({ charCode: lower.charCodeAt(0), scanCode })

/**
 * Ready-made strokes. Letters use the lower-case character, as an unshifted
 * key press does; ZZT upper-cases what it reads (`UpCase(InputKeyPressed)`).
 * Arrows are extended keys: charCode 0, and ZZT's InputUpdate stores them as
 * `Chr(scan or $80)` (INPUT.PAS › InputUpdate; KEY_UP = #200).
 */
export const KEYS = {
  P: letter('p', SCAN.P),
  Y: letter('y', SCAN.Y),
  N: letter('n', SCAN.N),
  Q: letter('q', SCAN.Q),
  W: letter('w', SCAN.W),
  R: letter('r', SCAN.R),
  A: letter('a', SCAN.A),
  S: letter('s', SCAN.S),
  H: letter('h', SCAN.H),
  T: letter('t', SCAN.T),
  B: letter('b', SCAN.B),
  F: letter('f', SCAN.F),
  ESC: { charCode: 27, scanCode: SCAN.ESC },
  ENTER: { charCode: 13, scanCode: SCAN.ENTER },
  BACKSPACE: { charCode: 8, scanCode: SCAN.BACKSPACE },
  SPACE: { charCode: 32, scanCode: SCAN.SPACE },
  QUESTION: { charCode: 63, scanCode: SCAN.QUESTION },
  PIPE: { charCode: 124, scanCode: SCAN.PIPE },
  UP: { charCode: 0, scanCode: SCAN.UP },
  DOWN: { charCode: 0, scanCode: SCAN.DOWN },
  LEFT: { charCode: 0, scanCode: SCAN.LEFT },
  RIGHT: { charCode: 0, scanCode: SCAN.RIGHT },
} as const satisfies Record<string, KeyStroke>

/** The stroke for one printable ASCII character (32..126), or null. */
export function keyStrokeForChar(ch: string): KeyStroke | null {
  if (ch.length !== 1) return null
  return zetaKeyStroke(ch)
}

/** Strokes that type `text`; throws RangeError for characters outside printable ASCII. */
export function keyStrokesForText(text: string): KeyStroke[] {
  const strokes: KeyStroke[] = []
  for (const ch of text) {
    const stroke = keyStrokeForChar(ch)
    if (stroke === null) throw new RangeError(`Cannot type ${JSON.stringify(ch)}: only printable ASCII is supported`)
    strokes.push(stroke)
  }
  return strokes
}

// ---------------------------------------------------------------------------
// Debug ("cheat") prompt
// ---------------------------------------------------------------------------

/** GAME.PAS › GameDebugPrompt: `PromptString(63, 5, $1E, $0F, 11, PROMPT_ANY, input)`. */
export const DEBUG_PROMPT_WIDTH = 11

/**
 * Keys that open the in-game debug prompt with '?', type `command` and press
 * Enter. Only valid while playing and NOT paused: '?' is handled by
 * ELEMENTS.PAS › ElementPlayerTick, which does not run while GamePaused (the
 * paused branch of GAME.PAS › GamePlayLoop only handles Esc and directions).
 * PromptString accepts characters #32..#127 and at most 11 of them; Zeta can
 * only type 32..126. Throws RangeError for longer or untypable commands.
 */
export function debugCommandKeys(command: string): KeyStroke[] {
  if (command.length === 0 || command.length > DEBUG_PROMPT_WIDTH) {
    throw new RangeError(`Debug commands are 1-${DEBUG_PROMPT_WIDTH} characters (GameDebugPrompt prompt width)`)
  }
  return [KEYS.QUESTION, ...keyStrokesForText(command), KEYS.ENTER]
}

export interface ZztDebugCommandHelp {
  /** What to type at the '?' prompt (the prompt upper-cases it). */
  readonly command: string
  readonly effect: string
  readonly note?: string
  readonly source: string
}

const DEBUG_SRC = 'GAME.PAS › GameDebugPrompt'

/** The '?' prompt commands of ZZT 3.2 (05 B.3.4). */
export const ZZT_DEBUG_COMMANDS: readonly ZztDebugCommandHelp[] = [
  { command: 'HEALTH', effect: 'Health +50', source: DEBUG_SRC },
  { command: 'AMMO', effect: 'Ammo +5', source: DEBUG_SRC },
  { command: 'KEYS', effect: 'Gives all seven keys', source: DEBUG_SRC },
  { command: 'TORCHES', effect: 'Torches +3', source: DEBUG_SRC },
  {
    command: 'TIME',
    effect: '30 more seconds on a timed board',
    note: 'Subtracts 30 from the time spent on the board (BoardTimeSec).',
    source: DEBUG_SRC,
  },
  { command: 'GEMS', effect: 'Gems +5', source: DEBUG_SRC },
  {
    command: 'DARK',
    effect: 'Makes the board dark',
    note: 'Not a toggle. +DARK does the same and also sets flag DARK.',
    source: DEBUG_SRC,
  },
  { command: '-DARK', effect: 'Makes the board lit and clears flag DARK', source: DEBUG_SRC },
  {
    command: 'ZAP',
    effect: 'Destroys the four tiles next to the player',
    note:
      'Each neighbour is damaged first (BoardDamageTile), then emptied. Next to the edge of the board it also ' +
      'deletes the edge tile, so the player can walk off the board and break the game: do not use it there.',
    source: DEBUG_SRC,
  },
  {
    command: '+FLAG',
    effect: 'Sets flag FLAG',
    note:
      'The rest of the input is then also run as a command (+AMMO sets flag AMMO and adds ammo). ' +
      'With all 10 flag slots used, the 10th is overwritten (OOP.PAS › WorldSetFlag).',
    source: `${DEBUG_SRC}; OOP.PAS › WorldSetFlag`,
  },
  {
    command: '-FLAG',
    effect: 'Clears flag FLAG',
    note: 'The rest of the input is also run as a command; only DARK reads the sign.',
    source: `${DEBUG_SRC}; OOP.PAS › WorldClearFlag`,
  },
  {
    command: '+DEBUG',
    effect: 'Debug mode: free memory is shown in the sidebar',
    note:
      'Debug mode is "flag DEBUG is set". On the title screen it makes P skip the reload and play the ' +
      'title-only copy of the world (board 0 only), so only use it during play.',
    source: `${DEBUG_SRC}; GAME.PAS › GameUpdateSidebar, GameTitleLoop`,
  },
  { command: '-DEBUG', effect: 'Leaves debug mode', source: DEBUG_SRC },
]

// ---------------------------------------------------------------------------
// In-game keys
// ---------------------------------------------------------------------------

/**
 * Where a key applies: the title screen, play while paused (play always
 * starts paused, 05 B.3.3), normal play, or a yes/no sidebar prompt.
 */
export type ZztKeyContext = 'title' | 'paused' | 'play' | 'prompt'

export interface ZztKeyHelp {
  readonly context: ZztKeyContext
  /** Label for the cheat sheet, e.g. 'Shift + Arrows'. */
  readonly keys: string
  readonly action: string
  readonly note?: string
  /** The single injected key that performs the action, when there is one. */
  readonly stroke?: KeyStroke
  readonly source: string
}

const TITLE_SRC = 'GAME.PAS › GameTitleLoop; ELEMENTS.PAS › ElementMonitorTick'
const PAUSED_SRC = 'GAME.PAS › GamePlayLoop (GamePaused branch)'
const PLAY_SRC = 'ELEMENTS.PAS › ElementPlayerTick'
const PROMPT_SRC = 'GAME.PAS › SidebarPromptYesNo'

export const ZZT_KEY_HELP: readonly ZztKeyHelp[] = [
  // Title screen
  {
    context: 'title',
    keys: 'P',
    action: 'Play',
    note:
      'Reloads the world named in the header (the start-up load reads the title board only) and starts ' +
      'on the header CurrentBoard, paused.',
    stroke: KEYS.P,
    source: TITLE_SRC,
  },
  { context: 'title', keys: 'W', action: 'Choose a world (*.ZZT)', stroke: KEYS.W, source: TITLE_SRC },
  {
    context: 'title',
    keys: 'R',
    action: 'Restore a saved game (*.SAV)',
    note: 'Starts on the saved board without BoardEnter.',
    stroke: KEYS.R,
    source: TITLE_SRC,
  },
  { context: 'title', keys: 'S', action: 'Game speed', stroke: KEYS.S, source: TITLE_SRC },
  { context: 'title', keys: 'A', action: 'About ZZT', stroke: KEYS.A, source: TITLE_SRC },
  { context: 'title', keys: 'H', action: 'High scores', stroke: KEYS.H, source: TITLE_SRC },
  {
    context: 'title',
    keys: 'E',
    action: 'Board editor',
    note: "Hidden in playtests: ZZT.CFG line 1 starts with '*' (ZZT.PAS › GameConfigure).",
    source: `${TITLE_SRC}; ZZT.PAS › GameConfigure`,
  },
  {
    context: 'title',
    keys: '|',
    action: 'Debug prompt',
    note: 'Changes made here are lost when P reloads the world; +DEBUG here breaks P (see +DEBUG).',
    stroke: KEYS.PIPE,
    source: TITLE_SRC,
  },
  {
    context: 'title',
    keys: 'Q / Esc',
    action: 'Quit ZZT',
    note: 'Answering Y ends ZZT and stops the emulator; restart the playtest to continue.',
    stroke: KEYS.Q,
    source: TITLE_SRC,
  },
  // Paused (play starts paused)
  {
    context: 'paused',
    keys: 'Arrows (or 8 4 6 2)',
    action: 'Resume play',
    note:
      'Touches the tile in that direction; if it is walkable the player steps onto it and play resumes, ' +
      'so unpausing always costs one step. All other keys except Esc are ignored while paused.',
    source: `${PAUSED_SRC}; INPUT.PAS › InputUpdate`,
  },
  { context: 'paused', keys: 'Esc', action: 'End this game?', stroke: KEYS.ESC, source: PAUSED_SRC },
  // Playing
  {
    context: 'play',
    keys: 'Arrows (or 8 4 6 2)',
    action: 'Move',
    note: 'Touches the tile first; moves only onto walkable tiles.',
    source: `${PLAY_SRC}; INPUT.PAS › InputUpdate`,
  },
  {
    context: 'play',
    keys: 'Shift + Arrows',
    action: 'Shoot in that direction',
    note: "Needs ammo; the board's MaxShots limits player bullets (0 = can't shoot).",
    source: PLAY_SRC,
  },
  { context: 'play', keys: 'Space', action: 'Shoot in the last direction moved', stroke: KEYS.SPACE, source: PLAY_SRC },
  {
    context: 'play',
    keys: 'T',
    action: 'Light a torch',
    note: 'Only on dark boards and when no torch is burning.',
    stroke: KEYS.T,
    source: PLAY_SRC,
  },
  { context: 'play', keys: 'B', action: 'Sound on/off ("Be quiet" / "Be noisy")', stroke: KEYS.B, source: PLAY_SRC },
  { context: 'play', keys: 'H', action: 'Help (GAME.HLP)', stroke: KEYS.H, source: PLAY_SRC },
  {
    context: 'play',
    keys: 'F',
    action: 'Order form (ORDER.HLP)',
    note: "Shows nothing: ORDER.HLP is not in the Reconstruction's ZZT.DAT (05 B.1).",
    stroke: KEYS.F,
    source: PLAY_SRC,
  },
  {
    context: 'play',
    keys: 'S',
    action: 'Save game (.SAV)',
    note: 'Asks for a file name (default SAVED). Saves are kept only until this playtest ends.',
    stroke: KEYS.S,
    source: `${PLAY_SRC}; ZZT.PAS (SavedGameFileName)`,
  },
  { context: 'play', keys: 'P', action: 'Pause', stroke: KEYS.P, source: PLAY_SRC },
  { context: 'play', keys: 'Q / Esc', action: 'End this game?', stroke: KEYS.ESC, source: `${PLAY_SRC}; GamePromptEndPlay` },
  {
    context: 'play',
    keys: '?',
    action: 'Debug prompt (cheats)',
    note: 'Not available while paused. See the debug commands.',
    stroke: KEYS.QUESTION,
    source: `${PLAY_SRC}; ${DEBUG_SRC}`,
  },
  // Yes/no prompts ("End this game?", "Quit ZZT?")
  { context: 'prompt', keys: 'Y', action: 'Yes', stroke: KEYS.Y, source: PROMPT_SRC },
  {
    context: 'prompt',
    keys: 'N / Esc',
    action: 'No',
    note: 'All other keys are ignored until Y, N or Esc.',
    stroke: KEYS.N,
    source: `${PROMPT_SRC}; ELEMENTS.PAS › GamePromptEndPlay`,
  },
]
