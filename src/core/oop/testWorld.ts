/**
 * Test helpers for the ZZT-OOP package: small boards and worlds built with
 * createBoard/createWorld (GAME.PAS BoardCreate/WorldCreate). Not used by
 * production code.
 */

import type { Board, ByteString, Stat, World } from '../model'
import { tileIndex } from '../model'
import { createBoard, createPlayerStat, createWorld } from '../create'
import { E } from '../elements'
import { readFileSync } from 'node:fs'
import { parseWorld } from '../format/index'

/** Joins lines with CR and terminates the last one, as ZZT's editor writes code. */
export function prog(...lines: string[]): ByteString {
  return lines.map((l) => `${l}\r`).join('')
}

export interface TestStat {
  readonly code?: ByteString
  readonly x?: number
  readonly y?: number
  /** Element under the stat (default Object). */
  readonly element?: number
  readonly color?: number
  readonly cycle?: number
  readonly p2?: number
  readonly bindIndex?: number
}

/** A board with stats 1..n placed left to right on row 5 (x = 10, 11, …) unless given. */
export function boardWith(stats: readonly TestStat[], extra: { filler?: number } = {}): Board {
  const board = createBoard('test')
  const elements = new Uint8Array(board.elements)
  const colors = new Uint8Array(board.colors)
  const out: Stat[] = [createPlayerStat()]
  stats.forEach((s, i) => {
    const x = s.x ?? 10 + i
    const y = s.y ?? 5
    const t = tileIndex(x, y)
    elements[t] = s.element ?? E.OBJECT
    colors[t] = s.color ?? 0x0f
    out.push({
      ...createPlayerStat(x, y),
      cycle: s.cycle ?? 3,
      p1: 2,
      p2: s.p2 ?? 0,
      code: s.bindIndex ? '' : (s.code ?? ''),
      bindIndex: s.bindIndex ?? 0,
    })
  })
  for (let i = 0; i < (extra.filler ?? 0); i++) {
    const x = 2 + (i % 58)
    const y = 10 + Math.floor(i / 58)
    const t = tileIndex(x, y)
    elements[t] = E.BOULDER
    colors[t] = 0x0e
    out.push({ ...createPlayerStat(x, y), cycle: 0 })
  }
  return { ...board, elements, colors, stats: out }
}

/** A world whose boards are the title screen plus `boards` (board 1, 2, …), with optional preset flags. */
export function worldWith(boards: readonly Board[], flags: readonly string[] = []): World {
  const w = createWorld()
  const allFlags = Array.from({ length: 10 }, (_, i) => flags[i] ?? '')
  return { ...w, info: { ...w.info, flags: allFlags }, boards: [...w.boards, ...boards] }
}

let demo: World | undefined

/** The official demo world (src/core/__fixtures__/DEMO.ZZT). */
export function demoWorld(): World {
  demo ??= parseWorld(new Uint8Array(readFileSync(new URL('../__fixtures__/DEMO.ZZT', import.meta.url)))).world
  return demo
}
