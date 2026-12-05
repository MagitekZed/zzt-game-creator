/**
 * applyFix / autoFixAll (DESIGN §3.9). Fixes reuse the ops package's engine
 * routines (placeElement, removeStat, eraseTile, unbindStat, setStatCode,
 * makeReciprocalExit, …) instead of re-implementing engine semantics.
 *
 * Every fix re-checks that its diagnostic still applies (the stat is still at
 * the diagnostic's position, the tile still needs it, …) and returns the
 * world unchanged otherwise, so applying a stale diagnostic is harmless.
 */

import {
  BOARD_INFO_SIZE,
  BOARD_MESSAGE_CAPACITY,
  BOARD_TITLE_CAPACITY,
  FLAG_CAPACITY,
  MAX_FLAG,
  WORLD_HEADER_SIZE,
  WORLD_NAME_CAPACITY,
  inBoard,
  tileIndex,
} from '../model'
import type { Board, Stat, World } from '../model'
import { E, getElement } from '../elements'
import {
  eraseTile,
  makeReciprocalExit,
  placeElement,
  removeStat,
  setStatCode,
  setTileRaw,
  unbindStat,
  updateStat,
} from '../ops'
import type { StatPatch } from '../ops'
import { normalizeLineEndings } from './code'
import { elementUsesStatSafe, statElement, statHasPointerJunk, withZeroPointers } from './util'
import { WORLD_INFO_LAYOUT, preservedHeader, upcaseAscii } from './world'
import { validateWorld } from './validate'
import type { Diagnostic, FixId, ValidateOptions } from './types'

function setBoard(world: World, index: number, board: Board): World {
  if (world.boards[index] === board) return world
  const boards = world.boards.slice()
  boards[index] = board
  return { ...world, boards }
}

/** Copy of a raw string[N] field with its length byte capped at N (the decoded value is unchanged). */
function capRawLength(raw: Uint8Array, offset: number, capacity: number): Uint8Array {
  if ((raw[offset] as number) <= capacity) return raw
  const copy = raw.slice()
  copy[offset] = capacity
  return copy
}

const EXIT_DIR: Partial<Record<FixId, number>> = {
  'exit-clear-n': 0,
  'exit-clear-s': 1,
  'exit-clear-w': 2,
  'exit-clear-e': 3,
  'exit-reciprocal-n': 0,
  'exit-reciprocal-s': 1,
  'exit-reciprocal-w': 2,
  'exit-reciprocal-e': 3,
}

const PARAM_FIXES: Partial<Record<FixId, { element: number; patch: StatPatch }>> = {
  'duplicator-rate-max': { element: E.DUPLICATOR, patch: { p2: 8 } },
  'duplicator-phase-zero': { element: E.DUPLICATOR, patch: { p1: 0 } },
  'bomb-unlit': { element: E.BOMB, patch: { p1: 0 } },
  'object-unlock': { element: E.OBJECT, patch: { p2: 0 } },
  'ruffian-rest-max': { element: E.RUFFIAN, patch: { p2: 8 } },
  'bear-sensitivity-max': { element: E.BEAR, patch: { p1: 8 } },
  // BoardShoot gives thrown stars P2 = 100 (GAME.PAS L1257).
  'star-lifetime': { element: E.STAR, patch: { p2: 100 } },
  'blink-wall-counter-zero': { element: E.BLINK_WALL, patch: { p3: 0 } },
}

/**
 * Applies the repair named by `diagnostic.fixId` and returns the new world
 * (the same world when the diagnostic has no fix or no longer applies).
 * `opts.fileStem` is needed for 'world-name-from-file'.
 */
export function applyFix(world: World, diagnostic: Diagnostic, opts: ValidateOptions = {}): World {
  const fix = diagnostic.fixId
  if (fix === undefined) return world
  const worldFixed = applyWorldFix(world, fix, opts)
  if (worldFixed !== undefined) return worldFixed

  const bi = diagnostic.location.board
  if (bi === undefined) return world
  const board = world.boards[bi]
  if (board === undefined) return world
  if (board.parseError !== undefined) {
    if (fix !== 'board-use-decoded') return world
    const { raw: _raw, parseError: _err, ...decoded } = board
    void _raw
    void _err
    return setBoard(world, bi, decoded)
  }

  const exitDir = EXIT_DIR[fix]
  if (exitDir !== undefined) {
    if (fix.startsWith('exit-clear-')) {
      if ((board.info.exits[exitDir] ?? 0) < world.boards.length) return world
      const exits = board.info.exits.slice()
      exits[exitDir] = 0
      return setBoard(world, bi, { ...board, info: { ...board.info, exits } })
    }
    const r = makeReciprocalExit(world, bi, exitDir)
    return r.ok ? r.world : world
  }

  const boardFixed = applyBoardFix(board, fix, diagnostic)
  return boardFixed === undefined ? world : setBoard(world, bi, boardFixed)
}

function applyWorldFix(world: World, fix: FixId, opts: ValidateOptions): World | undefined {
  const info = world.info
  switch (fix) {
    case 'world-header-zzt32':
      return world.headerFormat === 'zzt32' ? world : { ...world, headerFormat: 'zzt32' }
    case 'world-start-board': {
      const target = world.boards.length > 1 ? 1 : 0
      return info.currentBoard === target ? world : { ...world, info: { ...info, currentBoard: target } }
    }
    case 'world-is-save-zero':
      return info.isSave === 0 ? world : { ...world, info: { ...info, isSave: 0 } }
    case 'world-keys-boolean':
      return { ...world, info: { ...info, keys: info.keys.map((k) => (k !== 0 ? 1 : 0)) } }
    case 'world-ticks-zero':
      return { ...world, info: { ...info, torchTicks: 0, energizerTicks: 0 } }
    case 'world-board-time-zero':
      return { ...world, info: { ...info, boardTimeSec: 0, boardTimeHsec: 0 } }
    case 'world-unused-zero': {
      // WorldSave: FillChar(IoTmpBuf^, 512, 0) before writing World.Info (GAME.PAS L780).
      const h = preservedHeader(world)
      let rawHeader = world.rawHeader
      if (h !== undefined) {
        rawHeader = h.raw.slice()
        rawHeader.fill(0, h.info + WORLD_INFO_LAYOUT.unkPad, WORLD_HEADER_SIZE)
      }
      const out: World = { ...world, info: { ...info, unk1: 0 } }
      if (rawHeader !== undefined) out.rawHeader = rawHeader
      return out
    }
    case 'world-name-from-file': {
      if (opts.fileStem === undefined) return world
      const name = upcaseAscii(opts.fileStem)
      return name === info.name ? world : { ...world, info: { ...info, name } }
    }
    case 'world-name-field': {
      const h = preservedHeader(world)
      const out: World = { ...world, info: { ...info, name: info.name.slice(0, WORLD_NAME_CAPACITY) } }
      if (h !== undefined) out.rawHeader = capRawLength(h.raw, h.info + WORLD_INFO_LAYOUT.name, WORLD_NAME_CAPACITY)
      return out
    }
    case 'flags-upper-case':
      return { ...world, info: { ...info, flags: info.flags.map(upcaseAscii) } }
    case 'flags-truncate': {
      const h = preservedHeader(world)
      const out: World = { ...world, info: { ...info, flags: info.flags.map((f) => f.slice(0, FLAG_CAPACITY)) } }
      if (h !== undefined) {
        let raw = h.raw
        for (let i = 0; i < MAX_FLAG; i++) raw = capRawLength(raw, h.info + WORLD_INFO_LAYOUT.flags + i * (FLAG_CAPACITY + 1), FLAG_CAPACITY)
        out.rawHeader = raw
      }
      return out
    }
    default:
      return undefined
  }
}

/** The stat a diagnostic points at, if it still exists at the reported position. */
function locatedStat(board: Board, d: Diagnostic): { i: number; s: Stat } | undefined {
  const i = d.location.stat
  if (i === undefined) return undefined
  const s = board.stats[i]
  if (s === undefined) return undefined
  if (d.location.x !== undefined && s.x !== d.location.x) return undefined
  if (d.location.y !== undefined && s.y !== d.location.y) return undefined
  return { i, s }
}

function applyBoardFix(board: Board, fix: FixId, d: Diagnostic): Board | undefined {
  const info = board.info
  switch (fix) {
    case 'board-rle-recode':
      // An empty original RLE is never re-used by the preserve writer (format/board.ts originalRleIfUnchanged).
      return board.raw === undefined ? board : { ...board, raw: { ...board.raw, rle: new Uint8Array(0) } }
    case 'board-title-truncate': {
      const out: Board = { ...board, title: board.title.slice(0, BOARD_TITLE_CAPACITY) }
      if (board.raw !== undefined) out.raw = { ...board.raw, title: capRawLength(board.raw.title, 0, BOARD_TITLE_CAPACITY) }
      return out
    }
    case 'board-booleans':
      return {
        ...board,
        info: { ...info, isDark: info.isDark !== 0 ? 1 : 0, reenterWhenZapped: info.reenterWhenZapped !== 0 ? 1 : 0 },
      }
    case 'board-message-clear': {
      const out: Board = { ...board, info: { ...info, message: '' } }
      if (board.raw !== undefined && board.raw.info.length >= BOARD_INFO_SIZE) {
        out.raw = { ...board.raw, info: capRawLength(board.raw.info, 7, BOARD_MESSAGE_CAPACITY) }
      }
      return out
    }
    case 'board-start-position': {
      const p = board.stats[0]
      if (p === undefined || !inBoard(p.x, p.y)) return board
      return { ...board, info: { ...info, startPlayerX: p.x, startPlayerY: p.y } }
    }
    case 'board-unused-zero': {
      if (board.raw === undefined || board.raw.info.length < BOARD_INFO_SIZE) return board
      const rawInfo = board.raw.info.slice()
      rawInfo.fill(0, 70, BOARD_INFO_SIZE)
      return { ...board, raw: { ...board.raw, info: rawInfo } }
    }
    case 'board-stat-pointers-zero':
      return { ...board, stats: board.stats.map((s) => (statHasPointerJunk(s) ? withZeroPointers(s) : s)) }
    case 'tile-erase': {
      const { x, y } = d.location
      if (x === undefined || y === undefined || !inBoard(x, y)) return board
      return eraseTile(board, x, y).board
    }
    case 'stat-add': {
      // 04 §5.4 auto-fix: add a stat exactly as ZZT's editor would (EDITOR.PAS L861–884), keeping the tile's colour.
      const { x, y } = d.location
      if (x === undefined || y === undefined || !inBoard(x, y)) return board
      const ti = tileIndex(x, y)
      const element = board.elements[ti] as number
      if (!elementUsesStatSafe(element) || element === E.PLAYER || board.stats.some((s) => s.x === x && s.y === y)) return board
      return placeElement(board, x, y, element, board.colors[ti] as number, { exactColor: true }).board
    }
    default:
      break
  }

  const located = locatedStat(board, d)
  if (located === undefined) return board
  const { i, s } = located
  const param = PARAM_FIXES[fix]
  if (param !== undefined) {
    return statElement(board, i) === param.element ? updateStat(board, i, param.patch) : board
  }
  switch (fix) {
    case 'player-tile':
      return i === 0 && inBoard(s.x, s.y) ? setTileRaw(board, s.x, s.y, E.PLAYER, getElement(E.PLAYER).color) : board
    case 'player-cycle':
      return i === 0 ? updateStat(board, 0, { cycle: 1 }) : board
    case 'player-canonical': {
      if (i !== 0) return board
      // 01 §4.7 "Our writer": step 0/0, P1–P3 0, follower/leader -1, DataPos 0, DataLen 0, pointers 0.
      const stats = board.stats.slice()
      stats[0] = withZeroPointers({ ...s, stepX: 0, stepY: 0, p1: 0, p2: 0, p3: 0, follower: -1, leader: -1, dataPos: 0, code: '', bindIndex: 0 })
      return { ...board, stats }
    }
    case 'stat-remove':
      return i > 0 ? removeStat(board, i).board : board
    case 'stat-remove-message-timer': {
      if (i === 0 || s.x !== 0 || s.y !== 0) return board
      const removed = removeStat(board, i).board
      return { ...removed, info: { ...removed.info, message: '' } }
    }
    case 'stat-cycle-default': {
      const e = statElement(board, i)
      const def = e >= 0 && e <= 53 ? getElement(e).cycle : -1
      return updateStat(board, i, { cycle: def >= 0 ? def : 1 })
    }
    case 'stat-step-zero':
      return updateStat(board, i, { stepX: 0, stepY: 0 })
    case 'stat-step-clamp':
      return updateStat(board, i, { stepX: Math.sign(s.stepX), stepY: Math.sign(s.stepY) })
    case 'stat-under-empty':
      return updateStat(board, i, { underElement: E.EMPTY, underColor: 0 })
    case 'stat-links-clear':
      return updateStat(board, i, { follower: -1, leader: -1 })
    case 'centipede-unlink': {
      const stats = board.stats.map((t, j) => {
        if (j === i) return t.follower === -1 && t.leader === -1 ? t : { ...t, follower: -1, leader: -1 }
        if (j === 0 || (t.follower !== i && t.leader !== i)) return t
        return { ...t, follower: t.follower === i ? -1 : t.follower, leader: t.leader === i ? -1 : t.leader }
      })
      return { ...board, stats }
    }
    case 'stat-unbind':
      return unbindStat(board, i)
    case 'stat-datapos-zero':
      return updateStat(board, i, { dataPos: 0 })
    case 'code-line-endings':
      return s.bindIndex > 0 ? board : setStatCode(board, i, normalizeLineEndings(s.code))
    case 'code-trailing-cr':
      return s.bindIndex > 0 || s.code === '' || normalizeLineEndings(s.code).endsWith('\r') ? board : setStatCode(board, i, `${s.code}\r`)
    case 'code-strip-nul':
      return s.bindIndex > 0 ? board : setStatCode(board, i, s.code.replace(/\0/g, ''))
    case 'code-lf-to-cr':
      return s.bindIndex > 0 ? board : setStatCode(board, i, s.code.replace(/\r\n/g, '\r').replace(/\n/g, '\r'))
    default:
      return undefined
  }
}

/** Sort key: world-level first, then by board; within a board, board-level fixes, then stats from the highest index down (a removal never shifts a stat still to be fixed). */
function fixOrder(a: Diagnostic, b: Diagnostic): number {
  const ba = a.location.board ?? -1
  const bb = b.location.board ?? -1
  if (ba !== bb) return ba - bb
  const sa = a.location.stat ?? Number.POSITIVE_INFINITY
  const sb = b.location.stat ?? Number.POSITIVE_INFINITY
  return sb - sa || 0
}

/**
 * Applies every AUTO-FIX diagnostic (04 §12 severity F): what clean export
 * and playtest copies get (01 §10.1 item 3). BLOCK, WARN and INFO
 * diagnostics are left alone. Pass `opts.fileStem` so the world Name is set
 * to the file name (04 W-NAME-1). Returns the input world when nothing needed fixing.
 */
export function autoFixAll(world: World, opts: ValidateOptions = {}): World {
  let w = world
  for (let pass = 0; pass < 4; pass++) {
    const todo = validateWorld(w, opts)
      .filter((d) => d.severity === 'autofix' && d.fixId !== undefined)
      .sort(fixOrder)
    if (todo.length === 0) break
    const before = w
    for (const d of todo) w = applyFix(w, d, opts)
    if (w === before) break
  }
  return w
}
