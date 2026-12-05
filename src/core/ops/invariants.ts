/**
 * Structural invariants that every board produced by the ops package from a
 * sound board keeps. Used by the property tests; also handy as a debug
 * assertion. These are not the validator's rules (core/validate implements
 * 04 §12 with severities); they are the subset the editing operations
 * guarantee (04 S-CNT, S-PLR-1..3, S-PAIR, S-ORPHAN-1, S-STACK-1, S-POS-1,
 * S-CENT-1, S-CODE-2, S-UNDER-2).
 */

import { BOARD_TILES, BOARD_WIDTH, MAX_STATS_INCLUDING_PLAYER, inBoard, tileIndex } from '../model'
import type { Board, Stat } from '../model'
import { E, elementUsesStat } from '../elements'

export type InvariantRule =
  | 'tiles-size'
  | 'stat-count'
  | 'stat-position'
  | 'player-tile'
  | 'stat-on-statless-tile'
  | 'statted-tile-without-stat'
  | 'stat-stack'
  | 'bind-range'
  | 'bound-with-code'
  | 'link-range'
  | 'under-statted'

export interface InvariantViolation {
  readonly rule: InvariantRule
  readonly message: string
  readonly stat?: number
  readonly x?: number
  readonly y?: number
}

/** Every violation of the ops invariants on `board` (empty when all hold). */
export function checkInvariants(board: Board): InvariantViolation[] {
  const out: InvariantViolation[] = []
  const add = (v: InvariantViolation): void => {
    out.push(v)
  }
  if (board.elements.length !== BOARD_TILES || board.colors.length !== BOARD_TILES) {
    add({ rule: 'tiles-size', message: `tile arrays must have ${BOARD_TILES} cells` })
    return out
  }
  const n = board.stats.length
  if (n < 1 || n > MAX_STATS_INCLUDING_PLAYER) {
    add({ rule: 'stat-count', message: `the board has ${n} stats; 1..${MAX_STATS_INCLUDING_PLAYER} are allowed` })
  }
  const occupied = new Map<number, number>()
  board.stats.forEach((s: Stat, i) => {
    const at = { stat: i, x: s.x, y: s.y }
    if (!inBoard(s.x, s.y)) {
      add({ rule: 'stat-position', message: `stat ${i} is at (${s.x},${s.y}), outside the board`, ...at })
      return
    }
    const ti = tileIndex(s.x, s.y)
    const element = board.elements[ti] as number
    if (i === 0 && element !== E.PLAYER) {
      add({ rule: 'player-tile', message: `stat 0 stands on element ${element}, not a Player tile`, ...at })
    }
    if (i > 0 && !elementUsesStat(element)) {
      add({ rule: 'stat-on-statless-tile', message: `stat ${i} stands on element ${element}, which has no stat`, ...at })
    }
    const other = occupied.get(ti)
    if (other !== undefined) add({ rule: 'stat-stack', message: `stats ${other} and ${i} share (${s.x},${s.y})`, ...at })
    else occupied.set(ti, i)
    if (s.bindIndex !== 0 && !(s.bindIndex >= 1 && s.bindIndex < i)) {
      add({ rule: 'bind-range', message: `stat ${i} is bound to ${s.bindIndex}; binds need 1 <= k < ${i}`, ...at })
    }
    if (s.bindIndex > 0 && s.code !== '') {
      add({ rule: 'bound-with-code', message: `stat ${i} is bound but also holds code of its own`, ...at })
    }
    // Stat 0's Leader/Follower are not checked: BoardCreate leaves them as stale
    // memory (every DEMO.ZZT board has Follower 315), RemoveStat never updates
    // them (its loop starts at 1), and nothing reads them unless another link is
    // already 0 (04 S-PLR-5, S-CENT-1).
    for (const [name, v] of [
      ['leader', s.leader],
      ['follower', s.follower],
    ] as const) {
      if (i > 0 && v >= 0 && (v === 0 || v === i || v >= n)) {
        add({ rule: 'link-range', message: `stat ${i}'s ${name} is ${v}; links are negative or another stat 1..${n - 1}`, ...at })
      }
    }
    if (elementUsesStat(s.underElement)) {
      add({ rule: 'under-statted', message: `stat ${i}'s Under is element ${s.underElement}, which needs a stat`, ...at })
    }
  })
  for (let ti = 0; ti < BOARD_TILES; ti++) {
    const element = board.elements[ti] as number
    if (elementUsesStat(element) && !occupied.has(ti)) {
      const x = (ti % BOARD_WIDTH) + 1
      const y = Math.floor(ti / BOARD_WIDTH) + 1
      add({ rule: 'statted-tile-without-stat', message: `(${x},${y}) holds element ${element} but no stat`, x, y })
    }
  }
  return out
}
