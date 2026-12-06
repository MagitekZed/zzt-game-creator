/**
 * Locate a finding (UI-SPEC §14.3): board/tile problems switch board, move
 * the cursor, inspect and play the locate flash; code problems open the
 * program at the line; world problems open World settings at the field.
 */

import type { World } from '../../core/model'
import { BOARD_HEIGHT, BOARD_WIDTH, inBoard } from '../../core/model'
import type { RootState } from '../store'
import type { LocateTarget, Rect, UiDiagnostic } from '../types'
import { worldSettingsFocusFor } from './fixes'

const EDGE_RECTS: Readonly<Record<string, Rect>> = {
  north: { x: 1, y: 1, w: BOARD_WIDTH, h: 1 },
  south: { x: 1, y: BOARD_HEIGHT, w: BOARD_WIDTH, h: 1 },
  west: { x: 1, y: 1, w: 1, h: BOARD_HEIGHT },
  east: { x: BOARD_WIDTH, y: 1, w: 1, h: BOARD_HEIGHT },
}

const FIX_DIR: Readonly<Record<string, string>> = { n: 'north', s: 'south', w: 'west', e: 'east' }

/** The board edge an exit finding is about. */
export function exitEdge(d: UiDiagnostic): Rect | null {
  if (!d.rule.startsWith('P-EXIT')) return null
  const fromFix = d.fixId?.match(/^exit-(?:clear|reciprocal)-([nswe])$/)
  const dir = fromFix ? FIX_DIR[fromFix[1]] : /\b(north|south|west|east)\b/.exec(d.message)?.[1]
  return dir ? (EDGE_RECTS[dir] ?? null) : null
}

/** Where Locate goes for a board finding; null for world-level findings and missing boards. */
export function locateTargetFor(d: UiDiagnostic, world: World): LocateTarget | null {
  const bi = d.location.board
  if (bi === undefined || bi < 0 || bi >= world.boards.length) return null
  const { x, y, stat } = d.location
  const onBoard = x !== undefined && y !== undefined && inBoard(x, y)
  const base: LocateTarget = onBoard ? { boardIndex: bi, x, y, ...(stat !== undefined ? { statIndex: stat } : {}) } : { boardIndex: bi }
  if (d.codeRef) {
    // codeRef.col is a 0-based offset in the line; LocateTarget.code (→ CodeReveal) is 1-based, as in the status line.
    return { ...base, code: { statIndex: d.codeRef.stat, line: d.codeRef.line, col: d.codeRef.col + 1 } }
  }
  if (onBoard) return base
  const edge = exitEdge(d)
  return edge ? { boardIndex: bi, rect: edge } : { boardIndex: bi, rect: { x: 1, y: 1, w: BOARD_WIDTH, h: BOARD_HEIGHT } }
}

/** True when Locate has somewhere to go for `d` (a "no longer in the world" row needs a board it was last seen on). */
export function canLocate(d: UiDiagnostic): boolean {
  return !d.parked || d.location.board !== undefined
}

export function locateDiagnostic(get: () => RootState, d: UiDiagnostic): void {
  const s = get()
  const target = locateTargetFor(d, s.doc.world)
  if (target) {
    s.view.locate(target)
    return
  }
  // A parked row without a board (unknown, or deleted since: c1-3) is no world finding: nothing to open.
  if (d.location.board === undefined && !d.parked) {
    s.view.openDialog({ kind: 'worldSettings', props: { focus: worldSettingsFocusFor(d.rule), rule: d.rule } })
  }
}
