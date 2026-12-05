/**
 * Test helpers for store-level tests (WP0a). Not used by app code.
 */

import type { Board, Stat, World } from '../core/model'
import { tileIndex } from '../core/model'
import { createBoard, createWorld } from '../core/create'
import { createAppStore } from './store'
import type { AppStore } from './store'

/** A world with `n` boards (title screen + n-1 default boards), starting on board 0. */
export function worldWithBoards(n: number): World {
  const w = createWorld()
  const boards: Board[] = [w.boards[0]]
  for (let i = 1; i < n; i++) boards.push(createBoard(`Board ${i}`))
  return { ...w, boards }
}

/** Pure tile write for tests (no stat handling). */
export function withTile(world: World, boardIndex: number, x: number, y: number, element: number, color: number): World {
  const b = world.boards[boardIndex]
  const i = tileIndex(x, y)
  const elements = b.elements.slice()
  const colors = b.colors.slice()
  elements[i] = element
  colors[i] = color
  const boards = world.boards.slice()
  boards[boardIndex] = { ...b, elements, colors }
  return { ...world, boards }
}

/** Pure stat append for tests. */
export function withStat(world: World, boardIndex: number, stat: Partial<Stat> & { x: number; y: number }): World {
  const b = world.boards[boardIndex]
  const full: Stat = {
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
    ...stat,
  }
  const boards = world.boards.slice()
  boards[boardIndex] = { ...b, stats: [...b.stats, full] }
  return { ...world, boards }
}

/** A fresh store holding `world`. */
export function storeWith(world: World = worldWithBoards(3)): AppStore {
  const store = createAppStore()
  store.getState().doc.loadWorld(world, undefined, { fileName: null, mode: 'clean' })
  return store
}

export function tileAt(world: World, boardIndex: number, x: number, y: number): { element: number; color: number } {
  const b = world.boards[boardIndex]
  const i = tileIndex(x, y)
  return { element: b.elements[i], color: b.colors[i] }
}
