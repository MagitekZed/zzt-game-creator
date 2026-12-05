/**
 * The playtest copy (DESIGN §3.11; docs/research/05-ecosystem-and-playtest.md
 * B.3.3–B.3.5): a temporary, clean-written .ZZT and a ZZT.CFG that the Zeta
 * host (src/playtest, docs/PLAYTEST.md) runs as `ZZT.EXE <STEM>.ZZT`.
 *
 * The input world is never modified (05 B.3.5 step 1): every change is made
 * on new objects (autoFixAll, ops.movePlayer and object spreads all return
 * new values and leave their inputs alone).
 */

import { MAX_FLAG, inBoard, tileIndex } from '../model'
import type { Board, ByteString, World, WorldInfo } from '../model'
import { bstrToBytes } from '../bytes'
import { E, getElement } from '../elements'
import { FormatError, serializeWorld } from '../format'
import { movePlayer, setFlags } from '../ops'
import { autoFixAll, validateWorld } from '../validate'
import type { Diagnostic, ValidateOptions } from '../validate'

/** The stem the editor uses for every playtest copy (05 B.3.5 step 2; UI-SPEC §17). */
export const DEFAULT_PLAYTEST_STEM = 'ZGCTEST'

/**
 * Line 2 of ZZT.CFG. ZZT.PAS › GameConfigure reads it into
 * ConfigRegistration; any non-empty value shows "Version 3.2" instead of
 * "Shareware version 3.2" and skips the order screen on exit (cosmetic only, 05 B.2.2).
 */
export const PLAYTEST_CFG_REGISTRATION = 'REGISTERED'

/**
 * Header counters a test may override. Besides the inventory of the spec
 * (DESIGN §3.11) it takes `torchTicks` / `energizerTicks`: they are zeroed
 * unless given here, for a test that deliberately starts with a lit torch or
 * an active energizer (05 B.3.5 step 4).
 */
export type PlaytestInventory = Partial<
  Pick<WorldInfo, 'ammo' | 'gems' | 'health' | 'torches' | 'score' | 'keys' | 'torchTicks' | 'energizerTicks'>
>

export interface PlaytestOptions {
  /** Board where play starts (header CurrentBoard). Default: the world's own starting board. */
  readonly startBoard?: number
  /**
   * Moves the player to (x, y) on the start board first, exactly like ZZT's
   * editor does with F1-Z (ops.movePlayer). A refused target leaves the
   * player where it was and is explained in `notes`.
   */
  readonly startAt?: { readonly x: number; readonly y: number }
  /** Header inventory overrides; omitted fields keep the world's values. */
  readonly inventory?: PlaytestInventory
  /**
   * The preset flags of the test, replacing the world's own (UI-SPEC §17.4:
   * the dialog lists the world's flags plus free entries). Upper-cased and
   * validated like ops.setFlags; '' entries are ignored; at most 10.
   */
  readonly flags?: readonly string[]
  /** DOS file stem of the copy (default ZGCTEST). Upper-cased; 1–8 of A–Z 0–9 _ -. */
  readonly stem?: string
  /**
   * Start ZZT.CFG line 1 with '*', which hides ZZT's built-in editor
   * (ZZT.PAS › GameConfigure: `EditorEnabled := false`). Default true (UI-SPEC §17.4).
   */
  readonly hideEditor?: boolean
  /** Validator expert mode (ValidateOptions.expert): some BLOCK rules become warnings. */
  readonly expert?: boolean
  /**
   * "Play anyway" (UI-SPEC §17.1 soft gate): write the copy even though BLOCK
   * diagnostics remain; each is then listed in `notes`. Never overrides
   * option errors, an unwritable world, or the rules that keep ZZT from
   * starting the copy at all (W-BC-1, W-HDR-2).
   */
  readonly allowBlocked?: boolean
}

export interface PlaytestBuild {
  /** The validated, upper-case stem: the world is `${stem}.ZZT` and its header Name equals it. */
  stem: string
  /** The clean-written world file. Empty when the build was refused (see `blocked`). */
  worldBytes: Uint8Array
  /** ZZT.CFG: `*<STEM>\r\nREGISTERED\r\n` (no '*' with hideEditor: false). Empty when refused. */
  cfgBytes: Uint8Array
  /** Plain-language notes for the person testing: anything about this run that may surprise them. */
  notes: string[]
  /**
   * Present only when the build was refused: the BLOCK diagnostics of the
   * playtest copy (board indices are the input world's; stat indices are the
   * copy's and differ after `startAt` removed a stat) or the option errors
   * (rules 'PT-…'). worldBytes and cfgBytes are then empty.
   */
  blocked?: Diagnostic[]
}

/**
 * BLOCK rules that "Play anyway" cannot override because ZZT cannot even
 * start the copy: W-BC-1 (no boards or more than 101: GAME.PAS › WorldLoad
 * reads BoardCount + 1 boards with no check) and W-HDR-2 (CurrentBoard
 * outside the world: GameTitleLoop 'P' → BoardChange → BoardOpen reads an
 * unloaded board pointer). The playtest host rejects both as well
 * (src/playtest/protocol.ts worldHeaderProblems).
 */
const UNPLAYABLE_RULES: ReadonlySet<string> = new Set(['W-BC-1', 'W-HDR-2'])

/** int16 header fields (GAMEVARS.PAS TWorldInfo: `integer`; 01 §3.1). */
const INT16_MIN = -0x8000
const INT16_MAX = 0x7fff
const KEY_COUNT = 7

/**
 * MS-DOS reserved device names: DOS opens the device for any extension, so
 * `CON.ZZT` would not be a file at all.
 */
const DOS_DEVICE_NAMES: ReadonlySet<string> = new Set([
  'CON', 'PRN', 'AUX', 'NUL', 'COM1', 'COM2', 'COM3', 'COM4', 'LPT1', 'LPT2', 'LPT3',
])

/**
 * What the playtest host accepts (src/playtest/protocol.ts
 * PLAYTEST_STEM_PATTERN) in upper case: a DOS 8.3 base name. Longer names
 * would be aliased by Zeta's VFS and break the reload by Name (05 B.3.3).
 */
const STEM_PATTERN = /^[A-Z0-9_-]{1,8}$/

/**
 * GAME.PAS › GameTitleLoop 'P' starts play with `GamePaused := true`; the
 * paused branch of GamePlayLoop resumes only when the arrow key points at a
 * tile that is Walkable after its TouchProc ran, and then moves the player
 * one step onto it (05 B.3.3 step 5). Always the first note of a successful build.
 */
export const PAUSED_NOTE =
  'Play starts paused. The first arrow key that can move the player unpauses the game and also moves the player one tile in that direction.'

const INVENTORY_FIELDS = ['ammo', 'gems', 'health', 'torches', 'score', 'torchTicks', 'energizerTicks'] as const

/** Plain names of the header counters for messages (GAMEVARS.PAS TWorldInfo). */
const INVENTORY_LABELS: Readonly<Record<(typeof INVENTORY_FIELDS)[number], string>> = {
  ammo: 'ammo',
  gems: 'gems',
  health: 'health',
  torches: 'torches',
  score: 'score',
  torchTicks: 'torch time',
  energizerTicks: 'energizer time',
}

/** Upper-cases ASCII a–z only, like Turbo Pascal UpCase and DOS file names. */
function upcaseAscii(s: string): string {
  return s.replace(/[a-z]/g, (c) => c.toUpperCase())
}

function blockDiagnostic(rule: string, message: string, explanation: string, location: Diagnostic['location'] = {}): Diagnostic {
  return { rule, severity: 'block', message, explanation, location }
}

function at(x: number, y: number): string {
  return `(${x}, ${y})`
}

function elementName(element: number): string {
  return getElement(element).displayName
}

function setBoard(world: World, index: number, board: Board): World {
  if (world.boards[index] === board) return world
  const boards = world.boards.slice()
  boards[index] = board
  return { ...world, boards }
}

function refused(stem: string, notes: string[], blocked: Diagnostic[]): PlaytestBuild {
  return { stem, worldBytes: new Uint8Array(0), cfgBytes: new Uint8Array(0), notes, blocked }
}

/** ZZT.CFG for the copy (ZZT.PAS › GameConfigure: line 1 = startup world, '*' prefix hides the editor; line 2 = registration). */
function playtestCfg(stem: string, hideEditor: boolean): Uint8Array {
  return bstrToBytes(`${hideEditor ? '*' : ''}${stem}\r\n${PLAYTEST_CFG_REGISTRATION}\r\n`)
}

interface CheckedOptions {
  readonly problems: Diagnostic[]
  /** The 10 header flag slots when `opts.flags` is given and valid. */
  readonly flagSlots?: ByteString[]
  readonly flagWarnings: readonly string[]
}

function checkOptions(world: World, stem: string, opts: PlaytestOptions): CheckedOptions {
  const problems: Diagnostic[] = []

  // The header Name must equal the file stem: P reloads the world by Name (GAME.PAS › GameTitleLoop 'P'; 05 B.3.3).
  if (!STEM_PATTERN.test(stem)) {
    problems.push(
      blockDiagnostic(
        'PT-STEM',
        `The test file name "${stem}" is not a DOS file name of 1–8 characters (A–Z, 0–9, "_", "-").`,
        'The test copy is stored as <name>.ZZT and its header Name is set to the same name, because ZZT reloads the world by that Name when P is pressed. Longer or unusual names do not survive the emulator\'s DOS file system.',
      ),
    )
  } else if (DOS_DEVICE_NAMES.has(stem)) {
    problems.push(
      blockDiagnostic(
        'PT-STEM',
        `"${stem}" is a DOS device name and cannot be used as the test file name.`,
        `DOS treats ${stem} as a device whatever the extension, so ${stem}.ZZT would not be a file.`,
      ),
    )
  }

  const n = world.boards.length
  const sb = opts.startBoard
  if (sb !== undefined && (!Number.isInteger(sb) || sb < 0 || sb >= n)) {
    problems.push(
      blockDiagnostic(
        'PT-START-BOARD',
        n === 0 ? `Board ${sb} does not exist (the world has no boards).` : `Board ${sb} does not exist (the world has boards 0..${n - 1}).`,
        'Play starts on the header\'s starting board (CurrentBoard); ZZT opens it without checking that it exists.',
      ),
    )
  }

  if (opts.startAt !== undefined && (!Number.isInteger(opts.startAt.x) || !Number.isInteger(opts.startAt.y))) {
    problems.push(
      blockDiagnostic(
        'PT-START-AT',
        `The start position (${opts.startAt.x}, ${opts.startAt.y}) is not a pair of whole numbers.`,
        'Board positions are whole numbers: columns 1–60 and rows 1–25.',
      ),
    )
  }

  const inv = opts.inventory ?? {}
  for (const field of INVENTORY_FIELDS) {
    const v = inv[field]
    if (v !== undefined && (!Number.isInteger(v) || v < INT16_MIN || v > INT16_MAX)) {
      problems.push(
        blockDiagnostic(
          'PT-INVENTORY',
          `Starting ${INVENTORY_LABELS[field]} ${v} is not a whole number from ${INT16_MIN} to ${INT16_MAX}.`,
          'The world header stores each counter as a 16-bit signed number (Turbo Pascal integer).',
        ),
      )
    }
  }
  if (inv.keys !== undefined && (inv.keys.length !== KEY_COUNT || !inv.keys.every((k) => Number.isInteger(k) && k >= 0 && k <= 255))) {
    problems.push(
      blockDiagnostic(
        'PT-INVENTORY',
        `Starting keys must list ${KEY_COUNT} values (blue, green, cyan, red, purple, yellow, white), each 0 (no) or 1 (yes).`,
        'The world header has one yes/no byte per key colour, Keys[1..7]. Values 2–255 are read as yes and written as 1.',
      ),
    )
  }

  // Flags: ops.setFlags implements O-FLAG-2/3, W-HDR-8 and the 10 slots (01 §3.5, 04 O-FLAG).
  let flagSlots: ByteString[] | undefined
  let flagWarnings: readonly string[] = []
  if (opts.flags !== undefined) {
    const wanted = opts.flags.filter((f) => f !== '')
    if (wanted.length > MAX_FLAG) {
      problems.push(
        blockDiagnostic(
          'PT-FLAGS',
          `${wanted.length} flags were given; a world has ${MAX_FLAG} flag slots.`,
          `ZZT keeps at most ${MAX_FLAG} flags (World.Info.Flags[1..${MAX_FLAG}]); #set fails silently when all slots are used.`,
        ),
      )
    } else {
      const r = setFlags(world, wanted)
      if (r.ok) {
        flagSlots = r.world.info.flags.slice()
        flagWarnings = r.warnings
      } else {
        for (const e of r.errors) {
          problems.push(
            blockDiagnostic(
              'PT-FLAGS',
              e,
              'Flags are compared exactly and ZZT-OOP reads flag names as upper-case words of A–Z, 0–9, ":" and "_", so any other flag could never be tested or cleared by a program.',
            ),
          )
        }
      }
    }
  }
  return flagSlots === undefined ? { problems, flagWarnings } : { problems, flagSlots, flagWarnings }
}

/** Header fields of the copy (05 B.3.5 steps 2–4), with notes for anything that differs from what the author might expect. */
function playtestInfo(info: WorldInfo, stem: string, startBoard: number, opts: PlaytestOptions, flagSlots: ByteString[] | undefined, notes: string[]): WorldInfo {
  const inv = opts.inventory ?? {}

  // Health <= 0 ends the game on the player's first tick (ELEMENTS.PAS › ElementPlayerTick: `if World.Info.Health <= 0`; 05 B.3.3 header table).
  let health = inv.health ?? info.health
  if (health < 1) {
    notes.push(
      `Starting health ${health} would end the game at once (ZZT shows "Game over" when health is 0 or less), so this test starts with 1.`,
    )
    health = 1
  }

  // TorchTicks / EnergizerTicks are the remaining time of a lit torch and an energizer; both count as
  // active only while > 0 (ELEMENTS.PAS › ElementPlayerTick `if World.Info.TorchTicks > 0`,
  // `if World.Info.EnergizerTicks > 0`). 05 B.3.5 step 4 zeroes them. A negative value is inactive,
  // so resetting it changes nothing the tester could notice: no note.
  if (inv.torchTicks === undefined && info.torchTicks > 0) {
    notes.push(`The world header has a lit torch (${info.torchTicks} ticks left); this test starts without it.`)
  }
  if (inv.energizerTicks === undefined && info.energizerTicks > 0) {
    notes.push(`The world header has an active energizer (${info.energizerTicks} ticks left); this test starts without it.`)
  }

  return {
    ...info,
    ammo: inv.ammo ?? info.ammo,
    gems: inv.gems ?? info.gems,
    // Keys[1..7] are booleans; ZZT itself writes only 0 or 1 (04 W-HDR-5).
    keys: inv.keys !== undefined ? inv.keys.map((k) => (k !== 0 ? 1 : 0)) : info.keys,
    health,
    torches: inv.torches ?? info.torches,
    score: inv.score ?? info.score,
    torchTicks: inv.torchTicks ?? 0,
    energizerTicks: inv.energizerTicks ?? 0,
    // P reloads <Name>.ZZT (GAME.PAS › GameTitleLoop 'P'), and play starts on CurrentBoard (WorldLoad → BoardChange(ReturnBoardId)).
    name: stem,
    currentBoard: startBoard,
    // A .ZZT has IsSave = 0 (05 B.3.5 step 3; 04 W-HDR-3).
    isSave: 0,
    flags: flagSlots ?? info.flags,
  }
}

/**
 * F1-Z on the copy's start board (05 B.3.4 "Move stat 0"): ops.movePlayer
 * runs BoardPrepareTileForPlacement + MoveStat(0, x, y), including RemoveStat's
 * re-indexing of later stats, Leader/Follower and #bind (04 S-CODE-7).
 */
function moveStartPlayer(world: World, boardIndex: number, x: number, y: number, notes: string[]): World {
  const board = world.boards[boardIndex]
  if (board === undefined) return world // W-HDR-2 refuses the build
  const player = board.stats[0]
  if (board.parseError !== undefined) {
    notes.push(`Board ${boardIndex} is damaged and read-only, so the player cannot be moved to ${at(x, y)}.`)
    return world
  }
  const targetElement = inBoard(x, y) ? (board.elements[tileIndex(x, y)] as number) : E.EMPTY
  const { board: moved, report } = movePlayer(board, x, y)
  for (const r of report.refused) {
    if (r.reason === 'player') continue // already there: nothing to do
    const from = player !== undefined ? ` The test starts from the player's position ${at(player.x, player.y)} instead.` : ''
    notes.push(`The player cannot start at ${at(x, y)}: ${r.message}${from}`)
  }
  for (const r of report.removedStats) {
    notes.push(`The ${elementName(r.element)} at ${at(r.stat.x, r.stat.y)} is removed for this test only, to make room for the player.`)
  }
  if (report.linksCut.length > 0) {
    notes.push('Removing it splits a centipede: the segments next to it are no longer linked.')
  }
  // GetStatIdAt returns only the first stat at (x, y), so BoardPrepareTileForPlacement removes only
  // that one (GAME.PAS). Any other stat stacked there stays under the player; its tile now shows the
  // Player, so ZZT runs the player's tick for it (GamePlayLoop: TickProc of the tile's element) and
  // it stops behaving as before.
  if (report.removedStats.length > 0) {
    const left = moved.stats.filter((s, i) => i > 0 && s.x === x && s.y === y).length
    if (left > 0) {
      notes.push(
        `${left === 1 ? 'Another stat' : `${left} more stats`} also stood at ${at(x, y)}. Like ZZT's own editor, only the first is removed; ` +
          'the rest stay hidden under the player and will not behave as they did before.',
      )
    }
  }
  // BoardPrepareTileForPlacement empties a tile that is not PlaceableOnTop (GAME.PAS; ops/draft.ts prepareTileForPlacement).
  if (report.removedStats.length === 0 && report.refused.length === 0 && targetElement !== E.EMPTY && !getElement(targetElement).placeableOnTop) {
    notes.push(`The ${elementName(targetElement)} at ${at(x, y)} is replaced by the player for this test only.`)
  }
  return setBoard(world, boardIndex, moved)
}

/**
 * While paused, an arrow key resumes play only when the tile it points at is
 * Walkable after its TouchProc ran (GAME.PAS › GamePlayLoop `if GamePaused`;
 * 05 B.3.3 step 5). Only Empty and Fake are Walkable (ELEMENTS.PAS ›
 * InitElementDefs), so a player with none of them next to it may be stuck.
 */
function boxedInNote(board: Board | undefined): string | undefined {
  const p = board?.stats[0]
  if (board === undefined || board.parseError !== undefined || p === undefined || !inBoard(p.x, p.y)) return undefined
  const neighbours: Array<[number, number]> = [
    [p.x, p.y - 1],
    [p.x, p.y + 1],
    [p.x - 1, p.y],
    [p.x + 1, p.y],
  ]
  // Off-board neighbours are Board edges (not Walkable; BoardCreate surrounds the playfield with them).
  const open = neighbours.some(([nx, ny]) => inBoard(nx, ny) && getElement(board.elements[tileIndex(nx, ny)] as number).walkable)
  if (open) return undefined
  return (
    `The player at ${at(p.x, p.y)} has no empty tile next to it, so you may not be able to start: ` +
    'the game unpauses only when an arrow key steps the player onto an empty (or fake wall) tile. Touching an item, a door or a boulder may clear the way.'
  )
}

/**
 * Builds the temporary playtest world and ZZT.CFG (05 B.3.5):
 * 1. checks the options (problems refuse the build with 'PT-…' diagnostics);
 * 2. clones the world through autoFixAll with the stem as file name (every
 *    AUTO-FIX rule, as for a clean export; 04 §12);
 * 3. header: Name = stem, IsSave = 0, CurrentBoard = startBoard (default
 *    the world's), inventory/key/flag overrides, TorchTicks and
 *    EnergizerTicks 0 unless overridden, Health >= 1;
 * 4. optional movePlayer on the start board (F1-Z semantics);
 * 5. auto-fixes again and refuses the build while BLOCK diagnostics remain
 *    (unless `allowBlocked`);
 * 6. serializes in clean mode (01 §10).
 * The input world is never modified.
 */
export function buildPlaytest(world: World, opts: PlaytestOptions = {}): PlaytestBuild {
  const stem = upcaseAscii(opts.stem ?? DEFAULT_PLAYTEST_STEM)
  const notes: string[] = []

  const checked = checkOptions(world, stem, opts)
  if (checked.problems.length > 0) return refused(stem, notes, checked.problems)
  notes.push(...checked.flagWarnings)

  const vopts: ValidateOptions = { fileStem: stem, expert: opts.expert ?? false }
  let copy = autoFixAll(world, vopts)
  const startBoard = opts.startBoard ?? copy.info.currentBoard
  copy = { ...copy, info: playtestInfo(copy.info, stem, startBoard, opts, checked.flagSlots, notes) }
  if (startBoard === 0 && copy.boards.length > 0) {
    notes.push('Play starts on board 0, the title screen.')
  }
  if (opts.startAt !== undefined) {
    copy = moveStartPlayer(copy, startBoard, opts.startAt.x, opts.startAt.y, notes)
  }
  // Second pass: e.g. B-INFO-7 sets the board's stored start position to the moved player.
  copy = autoFixAll(copy, vopts)

  const blockers = validateWorld(copy, vopts).filter((d) => d.severity === 'block')
  if (blockers.length > 0) {
    if (opts.allowBlocked !== true || blockers.some((d) => UNPLAYABLE_RULES.has(d.rule))) {
      return refused(stem, notes, blockers)
    }
    for (const d of blockers) notes.push(`ZZT may crash or misbehave in this test: ${d.message}`)
  }

  let worldBytes: Uint8Array
  try {
    worldBytes = serializeWorld(copy, { mode: 'clean' })
  } catch (e) {
    if (!(e instanceof FormatError)) throw e
    return refused(stem, notes, [
      blockDiagnostic('PT-WRITE', `The test copy cannot be written: ${e.message}`, 'The world contains a value the ZZT file format cannot store.'),
    ])
  }

  const boxed = boxedInNote(copy.boards[startBoard])
  if (boxed !== undefined) notes.push(boxed)

  return { stem, worldBytes, cfgBytes: playtestCfg(stem, opts.hideEditor ?? true), notes: [PAUSED_NOTE, ...notes] }
}
