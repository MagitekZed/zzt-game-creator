/**
 * Passages (04 §7.1, P-PASS) and board-edge exits (04 §7.2, P-EXIT).
 */

import { tileIndex } from '../model'
import type { Board, Stat } from '../model'
import { E } from '../elements'
import { passageStats } from '../ops'
import type { BoardCheckContext, FixId } from './types'
import { at, hex2, passageTiles } from './util'
import type { AddDiagnostic as Add } from './util'

const EXIT_NAMES = ['north', 'south', 'west', 'east'] as const
const EXIT_CLEAR_FIX: readonly FixId[] = ['exit-clear-n', 'exit-clear-s', 'exit-clear-w', 'exit-clear-e']
const EXIT_RECIPROCAL_FIX: readonly FixId[] = ['exit-reciprocal-n', 'exit-reciprocal-s', 'exit-reciprocal-w', 'exit-reciprocal-e']

export function checkPassages(ctx: BoardCheckContext, board: Board, add: Add): void {
  const bi = ctx.index
  const n = ctx.world.boards.length
  const player = board.stats[0]
  for (const i of passageStats(board)) {
    const s = board.stats[i] as Stat
    const loc = { stat: i, x: s.x, y: s.y }
    const ti = tileIndex(s.x, s.y)
    const color = board.elements[ti] === E.PASSAGE ? (board.colors[ti] as number) : (player?.underColor ?? 0)
    const dest = s.p3
    // GAME.PAS BoardPassageTeleport (L1321–1352): BoardChange(P3); BoardOpen reopens the current board when P3 > BoardCount (L222–223).
    if (dest >= n) {
      add(
        'P-PASS-2',
        'warn',
        `The passage at ${at(s.x, s.y)} leads to board ${dest}, which does not exist.`,
        'ZZT re-opens the current board for a destination past the last board, so the player is teleported within this board to its matching passage (or its stored player position).',
        loc,
      )
    } else if (dest === 0) {
      add(
        'P-PASS-3',
        'warn',
        `The passage at ${at(s.x, s.y)} leads to the title screen (board 0).`,
        'Destination 0 is the title screen board, not "nowhere". ZZT\'s editor cannot select it, but #put and #become create passages with destination 0.',
        loc,
      )
    } else if (dest === bi) {
      add(
        'P-PASS-6',
        'info',
        `The passage at ${at(s.x, s.y)} leads to this same board.`,
        'The player is moved to the matching passage on this board (the right-most matching column, bottom-most within it), after the usual passage pause.',
        loc,
      )
    }
    // On the title screen stat 0 is the Monitor, which never touches a passage (GAME.PAS GameTitleLoop L1610–1645), so
    // where a board-0 passage lands matters only if play can enter board 0 (like checkExits' board-0 exemption).
    if (bi === 0 && !ctx.titleEnterable()) continue
    const targetIndex = dest < n ? dest : bi
    const target = targetIndex === bi ? board : ctx.boardAt(targetIndex)
    if (target === undefined || target.parseError !== undefined) continue
    const matches = passageTiles(target).filter((p) => p.color === color)
    const tp = target.stats[0]
    // A matching passage hidden under the destination's player is not a tile, but the fallback (the stored player position) is that same cell.
    const hiddenMatch = tp !== undefined && tp.underElement === E.PASSAGE && tp.underColor === color
    if (matches.length === 0 && !hiddenMatch) {
      add(
        'P-PASS-4',
        'warn',
        `Board ${targetIndex} has no passage of this passage's colour ($${hex2(color)}).`,
        `ZZT looks for a passage with exactly the same colour byte on the destination. With none, the player appears at board ${targetIndex}'s stored player position instead.`,
        loc,
      )
    } else if (matches.length > 1 && targetIndex !== bi) {
      const used = matches[matches.length - 1] as { x: number; y: number }
      add(
        'P-PASS-5',
        'info',
        `Board ${targetIndex} has ${matches.length} passages of this colour; the player arrives at ${at(used.x, used.y)}.`,
        'ZZT scans the destination column by column (left to right, top to bottom within each column) and uses the last match: the right-most column, bottom-most passage in it.',
        loc,
      )
    }
  }
}

export function checkExits(ctx: BoardCheckContext, board: Board, add: Add): void {
  const bi = ctx.index
  const n = ctx.world.boards.length
  board.info.exits.forEach((v, dir) => {
    if (v === 0) return
    const name = EXIT_NAMES[dir] ?? `exit ${dir}`
    // P-EXIT-1: ElementBoardEdgeTouch → BoardChange; BoardOpen re-opens the current board past BoardCount (GAME.PAS L222–223).
    if (v >= n) {
      add(
        'P-EXIT-1',
        'warn',
        `The ${name} exit leads to board ${v}, which does not exist.`,
        'ZZT re-opens the current board for a destination past the last board, so leaving through this edge wraps the player to the opposite edge of the same board.',
        {},
        EXIT_CLEAR_FIX[dir],
      )
      return
    }
    if (v === bi || bi === 0) return // a self-link is a deliberate wrap; no exit can lead back to board 0
    const target = ctx.boardAt(v)
    if (target === undefined || target.parseError !== undefined) return
    const back = target.info.exits[dir ^ 1] ?? 0
    // P-EXIT-2: exits are one-way (ELEMENTS.PAS ElementBoardEdgeTouch reads only the current board's NeighborBoards).
    if (back !== bi) {
      const opposite = EXIT_NAMES[dir ^ 1] ?? ''
      add(
        'P-EXIT-2',
        'warn',
        `The ${name} exit leads to board ${v}, but board ${v}'s ${opposite} exit ${back === 0 ? 'is not set' : `leads to board ${back}`}.`,
        'Board exits are one-way: walking back through that edge does not return here. Usually a mistake.',
        {},
        back === 0 ? EXIT_RECIPROCAL_FIX[dir] : undefined,
      )
    }
  })
}
