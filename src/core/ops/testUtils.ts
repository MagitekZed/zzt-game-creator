/**
 * Test helpers for the ops package (used only by *.test.ts files).
 */

import { readFileSync } from 'node:fs'
import { tileIndex } from '../model'
import type { Board, Stat, World } from '../model'
import { createBoard, createPlayerStat } from '../create'
import { parseWorld } from '../format'

export interface TileValue {
  element: number
  color: number
}

export function tileAt(board: Board, x: number, y: number): TileValue {
  const i = tileIndex(x, y)
  return { element: board.elements[i] as number, color: board.colors[i] as number }
}

/** A copy of `board` with one tile written directly (test setup, no engine rules). */
export function withTile(board: Board, x: number, y: number, element: number, color: number): Board {
  const elements = board.elements.slice()
  const colors = board.colors.slice()
  const i = tileIndex(x, y)
  elements[i] = element
  colors[i] = color
  return { ...board, elements, colors }
}

/** A stat with every field defaulted like StatTemplateDefault (Follower/Leader -1), at (x, y). */
export function stat(x: number, y: number, fields: Partial<Stat> = {}): Stat {
  return {
    x,
    y,
    stepX: 0,
    stepY: 0,
    cycle: 3,
    p1: 0,
    p2: 0,
    p3: 0,
    follower: -1,
    leader: -1,
    underElement: 0,
    underColor: 0,
    dataPos: 0,
    code: '',
    bindIndex: 0,
    ...fields,
  }
}

/** A copy of `board` with a tile and a stat appended directly (test setup). */
export function withStat(board: Board, x: number, y: number, element: number, color: number, fields: Partial<Stat> = {}): Board {
  const b = withTile(board, x, y, element, color)
  return { ...b, stats: [...b.stats, stat(x, y, fields)] }
}

/**
 * An all-Empty (colour 0) board without the border, with the player at
 * (px, py): easy to reason about in hand-traced tests.
 */
export function openBoard(px = 30, py = 12): Board {
  const base = createBoard()
  const elements = new Uint8Array(base.elements.length)
  const colors = new Uint8Array(base.colors.length)
  const i = tileIndex(px, py)
  elements[i] = 4
  colors[i] = 0x1f
  return { ...base, elements, colors, stats: [createPlayerStat(px, py)] }
}

/** A board with `count` stats in total (player included): objects on row 2.. from x = 1. */
export function boardWithStats(count: number): Board {
  let b = openBoard(60, 25)
  for (let k = 1; k < count; k++) {
    const x = ((k - 1) % 60) + 1
    const y = Math.floor((k - 1) / 60) + 1
    b = withStat(b, x, y, 36, 0x0e)
  }
  return b
}

/** Deep snapshot of everything observable in a board, to prove an operation did not mutate its input. */
export function snapshotBoard(board: Board): unknown {
  return {
    title: board.title,
    elements: Array.from(board.elements),
    colors: Array.from(board.colors),
    info: JSON.parse(JSON.stringify(board.info)) as unknown,
    stats: board.stats.map((s) => ({ ...s, raw: s.raw ? Array.from(s.raw) : undefined })),
    rawBlock: board.raw ? Array.from(board.raw.block) : undefined,
  }
}

export const DEMO_BYTES = new Uint8Array(readFileSync(new URL('../__fixtures__/DEMO.ZZT', import.meta.url)))

export function loadDemo(): World {
  return parseWorld(DEMO_BYTES).world
}
