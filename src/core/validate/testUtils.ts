/**
 * Test helpers for the validator (used only by *.test.ts files).
 */

import { readFileSync } from 'node:fs'
import { expect } from 'vitest'
import { tileIndex } from '../model'
import type { Board, Stat, World } from '../model'
import { createBoard, createWorld } from '../create'
import { getElement } from '../elements'
import { parseWorld } from '../format'
import { applyFix, validateWorld } from './index'
import type { Diagnostic, Severity, ValidateOptions } from './index'

export const DEMO_BYTES = new Uint8Array(readFileSync(new URL('../__fixtures__/DEMO.ZZT', import.meta.url)))

export function loadDemo(): World {
  return parseWorld(DEMO_BYTES).world
}

/**
 * A world with no diagnostics at all: Name TEST, starting board 1, three
 * BoardCreate boards titled "Title screen", "Board 1", "Board 2".
 */
export function baseWorld(): World {
  const w = createWorld()
  return {
    ...w,
    info: { ...w.info, name: 'TEST', currentBoard: 1 },
    boards: [w.boards[0] as Board, createBoard('Board 1'), createBoard('Board 2')],
  }
}

export function mapBoard(world: World, index: number, f: (b: Board) => Board): World {
  const boards = world.boards.slice()
  boards[index] = f(boards[index] as Board)
  return { ...world, boards }
}

export function withTile(board: Board, x: number, y: number, element: number, color: number): Board {
  const elements = board.elements.slice()
  const colors = board.colors.slice()
  const i = tileIndex(x, y)
  elements[i] = element
  colors[i] = color
  return { ...board, elements, colors }
}

/** A stat like StatTemplateDefault (links -1), cycle = the element's default. */
export function stat(x: number, y: number, element: number, fields: Partial<Stat> = {}): Stat {
  const cycle = element >= 0 && element <= 53 ? Math.max(getElement(element).cycle, 0) : 0
  return {
    x,
    y,
    stepX: 0,
    stepY: 0,
    cycle,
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

/** Puts a tile and appends a stat for it (no engine rules). */
export function withStat(board: Board, x: number, y: number, element: number, color: number, fields: Partial<Stat> = {}): Board {
  const b = withTile(board, x, y, element, color)
  return { ...b, stats: [...b.stats, stat(x, y, element, fields)] }
}

export function patchStat(board: Board, i: number, fields: Partial<Stat>): Board {
  const stats = board.stats.slice()
  stats[i] = { ...(stats[i] as Stat), ...fields }
  return { ...board, stats }
}

export function patchInfo(board: Board, fields: Partial<Board['info']>): Board {
  return { ...board, info: { ...board.info, ...fields } }
}

function summary(ds: readonly Diagnostic[]): string {
  return ds.map((d) => `${d.rule}/${d.severity}@${JSON.stringify(d.location)}`).join(', ')
}

/** Asserts that `rule` is reported with `severity` and returns the first such diagnostic. */
export function expectRule(world: World, rule: string, severity: Severity, opts: ValidateOptions = {}): Diagnostic {
  const all = validateWorld(world, opts)
  const found = all.filter((d) => d.rule === rule && d.severity === severity)
  expect(found.length, `expected ${rule}/${severity}; got [${summary(all)}]`).toBeGreaterThan(0)
  const d = found[0] as Diagnostic
  expect(d.message.length).toBeGreaterThan(0)
  expect(d.explanation.length).toBeGreaterThan(20)
  if (severity === 'autofix') expect(d.fixId, `${rule} autofix needs a fixId`).toBeDefined()
  return d
}

export function expectNoRule(world: World, rule: string, opts: ValidateOptions = {}): void {
  const all = validateWorld(world, opts)
  const found = all.filter((d) => d.rule === rule)
  expect(found, `unexpected ${rule}: [${summary(all)}]`).toEqual([])
}

/** Applies the diagnostic's fix and asserts that the same finding (rule, severity, board, position) is gone. */
export function expectFixed(world: World, d: Diagnostic, opts: ValidateOptions = {}): World {
  expect(d.fixId, `${d.rule} has no fix`).toBeDefined()
  const fixed = applyFix(world, d, opts)
  expect(fixed, `${d.fixId} changed nothing`).not.toBe(world)
  const again = validateWorld(fixed, opts).filter(
    (x) =>
      x.rule === d.rule &&
      x.severity === d.severity &&
      x.location.board === d.location.board &&
      x.location.x === d.location.x &&
      x.location.y === d.location.y,
  )
  expect(again, `${d.fixId} did not fix ${d.rule}: [${summary(again)}]`).toEqual([])
  return fixed
}
