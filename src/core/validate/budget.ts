/**
 * Size, stat and memory meters (DESIGN §3.9; 04 B-SIZE-3, S-CNT-4, W-MEM-1,
 * W-MEM-2; thresholds 00-index §5.4).
 */

import { MAX_BOARD_BYTES, MAX_FLAG, WORLD_HEADER_SIZE } from '../model'
import type { Board, World } from '../model'
import { cleanBoardSize } from './util'
import { HEAP_GRANULARITY, IO_TMP_BUF_BYTES, STRONG_WARN_FILE_BYTES, resolveOptions } from './types'
import type { BoardBudget, ValidateOptions, WorldBudget } from './types'

function roundUp(n: number): number {
  return Math.ceil(n / HEAP_GRANULARITY) * HEAP_GRANULARITY
}

/**
 * One board's meter. `bytes` is the BoardLen ZZT's next BoardClose writes
 * (boardByteSize(board, 'clean') = serializeBoard(board, 'clean').length,
 * 04 §4.2: 139 + 3·runs + 33·stats + owned code).
 */
export function boardBudget(board: Board, opts: ValidateOptions = {}): BoardBudget {
  const o = resolveOptions(opts)
  return {
    bytes: cleanBoardSize(board),
    maxBytes: MAX_BOARD_BYTES,
    warnBytes: o.boardSizeWarnBytes,
    stats: board.stats.length,
    maxStats: 151,
    warnStats: o.statCountWarn + 1,
  }
}

/** Size of the clean-exported world file: 512 + Σ(2 + BoardLen) (04 W-MEM-2) = serializeWorld(world, { mode: 'clean' }).length. */
export function worldFileBytes(world: World): number {
  let total = WORLD_HEADER_SIZE
  for (const b of world.boards) total += 2 + cleanBoardSize(b)
  return total
}

/**
 * Estimated peak heap need (04 §3.5, derived from GAME.PAS WorldLoad,
 * BoardOpen, BoardClose and ZZT.PAS): every board's block stays allocated
 * (Σ BoardLen), the open board's programs are allocated again by BoardOpen
 * (the largest per-board total of owned code), plus IoTmpBuf (20,000). Each
 * block is rounded up to 8 bytes (allocator granularity UNVERIFIED). Text
 * windows and fragmentation are not included.
 */
export function estimateMemory(world: World): number {
  let total = IO_TMP_BUF_BYTES
  let maxCode = 0
  for (const b of world.boards) {
    total += roundUp(cleanBoardSize(b))
    let code = 0
    for (const s of b.stats) if (s.bindIndex <= 0 && s.code.length > 0) code += roundUp(s.code.length)
    if (code > maxCode) maxCode = code
  }
  return total + maxCode
}

/** World meters: boards, preset flags, file size and the memory estimate against the target profile. */
export function worldBudget(world: World, opts: ValidateOptions = {}): WorldBudget {
  const o = resolveOptions(opts)
  return {
    boards: world.boards.length,
    maxBoards: 101,
    flags: world.info.flags.filter((f) => f !== '').length,
    maxFlags: MAX_FLAG,
    fileBytes: worldFileBytes(world),
    strongWarnFileBytes: STRONG_WARN_FILE_BYTES,
    estimatedMemory: estimateMemory(world),
    memoryFreeBytes: o.memoryFreeBytes,
    boardBudgets: world.boards.map((b) => boardBudget(b, opts)),
  }
}
