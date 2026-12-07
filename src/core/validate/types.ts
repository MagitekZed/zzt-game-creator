/**
 * Validator types (docs/DESIGN.md §3.9) and the project thresholds of
 * docs/research/00-index.md §5.4.
 */

import type { Board, World } from '../model'

/**
 * Severity levels of docs/research/04-limits-and-quirks.md §0.1:
 * - 'block': saving or exporting a .ZZT is refused until fixed (the engine
 *   corrupts memory, crashes, hangs or cannot start the world);
 * - 'autofix': exactly one correct value; applied by autoFixAll (clean export,
 *   playtest), offered as a one-click fix in preserve mode (01 §10.1);
 * - 'warn': legal for the engine but almost always a mistake, or a trick with
 *   side effects;
 * - 'info': behaviour worth explaining; nothing to fix.
 */
export type Severity = 'block' | 'autofix' | 'warn' | 'info'

/** Where a diagnostic points. All coordinates are 1-based board coordinates (x 1..60, y 1..25). */
export interface DiagnosticLocation {
  /** Board index (absent for world-level rules). */
  board?: number
  /** Stat index on that board. */
  stat?: number
  x?: number
  y?: number
}

/**
 * Every fix applyFix knows. A diagnostic carries one when a one-click repair
 * exists; for 'autofix' diagnostics it is always present.
 */
export type FixId =
  // world header (04 §3.2–3.3, §8.4)
  | 'world-header-zzt32'
  | 'world-start-board'
  | 'world-is-save-zero'
  | 'world-keys-boolean'
  | 'world-ticks-zero'
  | 'world-board-time-zero'
  | 'world-unused-zero'
  | 'world-name-from-file'
  | 'world-name-field'
  | 'flags-upper-case'
  | 'flags-truncate'
  // board (04 §3.4, §4)
  | 'board-use-decoded'
  | 'board-rle-recode'
  | 'board-title-truncate'
  | 'board-booleans'
  | 'board-message-clear'
  | 'board-start-position'
  | 'board-unused-zero'
  | 'board-stat-pointers-zero'
  | 'exit-clear-n'
  | 'exit-clear-s'
  | 'exit-clear-w'
  | 'exit-clear-e'
  | 'exit-reciprocal-n'
  | 'exit-reciprocal-s'
  | 'exit-reciprocal-w'
  | 'exit-reciprocal-e'
  | 'tile-erase'
  // stats (04 §5)
  | 'player-tile'
  | 'player-cycle'
  | 'player-canonical'
  | 'stat-add'
  | 'stat-remove'
  | 'stat-remove-message-timer'
  | 'stat-cycle-default'
  | 'stat-step-zero'
  | 'stat-step-clamp'
  | 'stat-under-empty'
  | 'stat-links-clear'
  | 'centipede-unlink'
  | 'stat-unbind'
  | 'stat-datapos-zero'
  | 'duplicator-rate-max'
  | 'duplicator-phase-zero'
  | 'bomb-unlit'
  | 'object-unlock'
  | 'ruffian-rest-max'
  | 'bear-sensitivity-max'
  | 'star-lifetime'
  | 'blink-wall-counter-zero'
  // code bytes (04 §8.1)
  | 'code-line-endings'
  | 'code-trailing-cr'
  | 'code-strip-nul'
  | 'code-lf-to-cr'

/** One finding (DESIGN §3.9). Treat as immutable: cached diagnostics are frozen. */
export interface Diagnostic {
  /** Stable rule ID from 04 (e.g. 'B-SIZE-1'). One ID may appear with two severities (e.g. 'B-INFO-1' block > 50, warn > 42). */
  rule: string
  severity: Severity
  /** One line: what is wrong, with the concrete values. */
  message: string
  /** Plain language: what the real ZZT 3.2 engine does with this, and why it matters. */
  explanation: string
  location: DiagnosticLocation
  /** Present when applyFix can repair it. */
  fixId?: FixId
}

/** The free conventional memory of typical DOS setups, measured with ZZT's debug readout (04 §3.5, [WIKI-SIZE]; secondary data). */
export interface MemoryProfile {
  readonly id: string
  readonly label: string
  /** Bytes of heap free with an empty default world. */
  readonly freeBytes: number
}

export const MEMORY_PROFILES: readonly MemoryProfile[] = Object.freeze([
  Object.freeze({ id: 'freedos', label: 'FreeDOS 1.4', freeBytes: 315_762 }),
  Object.freeze({ id: 'msdos', label: 'MS-DOS 6.22 (plain)', freeBytes: 391_650 }),
  Object.freeze({ id: 'msdos-emm', label: 'MS-DOS 6.22 + HIMEM + EMM386', freeBytes: 432_770 }),
  Object.freeze({ id: 'dosbox', label: 'DOSBox 0.74-3', freeBytes: 448_931 }),
  Object.freeze({ id: 'zeta', label: 'Zeta 1.1.2', freeBytes: 549_906 }),
])

/** Default memory target: "MS-DOS 6.22 plain" (04 W-MEM-1, 00-index §5.4). */
export const DEFAULT_MEMORY_FREE_BYTES = 391_650
/** B-SIZE-2 default: warn above 19,000 bytes (00-index §5.4). */
export const DEFAULT_BOARD_SIZE_WARN_BYTES = 19_000
/** S-CNT-4 default: warn at StatCount >= 140, i.e. 141 stats including the player (04 S-CNT-4). */
export const DEFAULT_STAT_COUNT_WARN = 140
/** W-MEM-1 "strong" warning: total file size above about 420 KB (04 §3.5; [WIKI-SIZE] rule of thumb). */
export const STRONG_WARN_FILE_BYTES = 420 * 1024
/** IoTmpBuf, allocated once at startup (ZZT.PAS `New(IoTmpBuf)`, GAMEVARS.PAS TIoTmpBuf = array[0..19999]). */
export const IO_TMP_BUF_BYTES = 20_000
/** Assumed heap allocation granularity for the W-MEM-1 estimate (04 §3.5: TP 5.5 granularity UNVERIFIED, assume up to 8). */
export const HEAP_GRANULARITY = 8

export interface ValidateOptions {
  /**
   * The output file's base name (no extension), when known. ZZT reloads the
   * world by its Name, so the Name must equal it (04 W-NAME). Without it the
   * Name itself is checked as the would-be file name.
   */
  fileStem?: string
  /** W-MEM-1 target: free heap bytes of the chosen DOS setup (default 391,650, see MEMORY_PROFILES). */
  memoryFreeBytes?: number
  /** B-SIZE-2 threshold in bytes (default 19,000). */
  boardSizeWarnBytes?: number
  /** S-CNT-4 threshold on StatCount = stats − 1 (default 140). */
  statCountWarn?: number
  /**
   * Expert override (00-index §5.4): BLOCK rules marked "expert → WARN" in
   * 04 §12 (S-CNT-3, S-ORPHAN-2, S-CYC-2, S-PAIR for Bear/Ruffian/Lion/Tiger,
   * duplicator rate ≥ 9, message timer in the playfield) become warnings.
   */
  expert?: boolean
}

export interface ResolvedOptions {
  readonly fileStem: string | undefined
  readonly memoryFreeBytes: number
  readonly boardSizeWarnBytes: number
  readonly statCountWarn: number
  readonly expert: boolean
}

export function resolveOptions(opts: ValidateOptions = {}): ResolvedOptions {
  return {
    fileStem: opts.fileStem,
    memoryFreeBytes: opts.memoryFreeBytes ?? DEFAULT_MEMORY_FREE_BYTES,
    boardSizeWarnBytes: opts.boardSizeWarnBytes ?? DEFAULT_BOARD_SIZE_WARN_BYTES,
    statCountWarn: opts.statCountWarn ?? DEFAULT_STAT_COUNT_WARN,
    expert: opts.expert ?? false,
  }
}

/** Live size meter of one board (04 B-SIZE-3, S-CNT-4). */
export interface BoardBudget {
  /** BoardLen ZZT's next BoardClose writes: boardByteSize(board, 'clean'). */
  bytes: number
  maxBytes: 20000
  /** B-SIZE-2 threshold. */
  warnBytes: number
  /** Stats including the player (StatCount + 1). */
  stats: number
  maxStats: 151
  /** Warn when `stats >= warnStats` (StatCount >= the S-CNT-4 threshold, default 141 stats). */
  warnStats: number
}

/** World-level meters (04 W-BC-1, O-FLAG-1, W-MEM-1, W-MEM-2). */
export interface WorldBudget {
  boards: number
  maxBoards: 101
  /** Non-empty preset flags in the header. */
  flags: number
  maxFlags: 10
  /** Size of the clean-exported .ZZT: 512 + Σ(2 + BoardLen) (W-MEM-2). */
  fileBytes: number
  /** W-MEM-1 strong-warning threshold on the file size. */
  strongWarnFileBytes: number
  /** Estimated peak heap need (W-MEM-1, see estimateMemory). */
  estimatedMemory: number
  /** The target profile's free heap. */
  memoryFreeBytes: number
  /** Per-board meters, index = board. */
  boardBudgets: BoardBudget[]
}

/** What a board check may read besides its own board. Cross-board reads go through it so the incremental cache can record them. */
export interface BoardCheckContext {
  readonly world: World
  readonly index: number
  readonly opts: ResolvedOptions
  /** Another board of the world (records a dependency). */
  boardAt(i: number): Board | undefined
  /** World facts used by R-DARK-2 (records a dependency). */
  torchContext(): { readonly startTorches: number; readonly anySource: boolean }
  /**
   * Whether board 0 can be entered in play, so a player can touch its passages (P-PASS-4/5; records a
   * dependency): play starts there (CurrentBoard = 0), or another board has a passage to 0 or a program that
   * can create one. Otherwise board 0 is only the title screen, where stat 0 is the Monitor (GAME.PAS
   * GameTitleLoop L1610–1645).
   */
  titleEnterable(): boolean
}
