import { describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import type { World } from '../../core/model'
import { removeStat, reorderStat } from '../../core/ops'
import { storeWith, withStat, withTile, worldWithBoards } from '../testUtils'
import type { AppStore } from '../store'
import type { UiDiagnostic } from '../types'
import { createDefaultMeta } from '../slices/doc'
import { remapStatMeta, statIndexMap } from './statRemap'
import { suppressionKey } from './suppressions'

const SEND = '#send nowhere'

function withObject(world: World, board: number, x: number, y: number, code: string): World {
  return withStat(withTile(world, board, x, y, E.OBJECT, 0x0f), board, { x, y, p1: 2, cycle: 3, code })
}

/** Board 1: 0 player, 1 transporter (10,5) with step 2,0 (S-STEP-1), 2 object (12,5) with an L65 warning. */
function world(): World {
  let w = worldWithBoards(2)
  w = withTile(w, 1, 10, 5, E.TRANSPORTER, 0x0f)
  w = withStat(w, 1, { x: 10, y: 5, cycle: 2, stepX: 2, stepY: 0 })
  return withObject(w, 1, 12, 5, `@guard\r${SEND}\r`)
}

function live(store: AppStore): UiDiagnostic[] {
  const v = store.getState().validation
  return [...v.world, ...Object.values(v.byBoard).flat(), ...Object.values(v.oop).flat()]
}

/** The findings of these rules that are shown (not ignored). */
async function shown(store: AppStore, rules: readonly string[]): Promise<string[]> {
  await store.getState().validation.validateNow()
  const ignored = new Set(store.getState().doc.meta.ignoredDiagnostics)
  return live(store)
    .filter((d) => rules.includes(d.rule) && !ignored.has(d.id))
    .map((d) => `${d.rule}@${d.id.split('|')[d.id.startsWith('v|') ? 4 : 3]}`)
}

function editBoard(store: AppStore, label: string, fn: (b: World['boards'][number]) => World['boards'][number]): void {
  store.getState().doc.apply(label, (w) => {
    const boards = w.boards.slice()
    boards[1] = fn(boards[1])
    return { ...w, boards }
  })
}

describe('stat renumbering keeps ignored findings ignored (rg-5)', () => {
  it('the map follows identity, then the cell, then the index', () => {
    const b = world().boards[1]
    expect(statIndexMap(b, b)).toBeNull()
    expect(statIndexMap(b, reorderStat(b, 2, 1).board)).toEqual([0, 2, 1])
    expect(statIndexMap(b, removeStat(b, 1).board)).toEqual([0, null, 1])
    expect(statIndexMap(removeStat(b, 1).board, b)).toEqual([0, 2])
  })

  it('Expert "Move stat up" (reorder), undo and redo: both ignored warnings stay hidden', async () => {
    const store = storeWith(world())
    const rules = ['S-STEP-1', 'L65']
    expect(await shown(store, rules)).toEqual(['S-STEP-1@1', 'L65@2'])
    for (const d of live(store).filter((x) => rules.includes(x.rule))) store.getState().validation.ignore(d.id)
    expect(await shown(store, rules)).toEqual([])
    editBoard(store, 'Move stat #2 up', (b) => reorderStat(b, 2, 1).board)
    expect(store.getState().doc.meta.ignoredDiagnostics).toEqual([expect.stringMatching(/^v\|S-STEP-1\|warn\|1\|2\|10,5/), expect.stringMatching(/^o\|L65\|1\|1\|12,5\|/)])
    expect(await shown(store, rules)).toEqual([])
    store.getState().history.undo()
    expect(await shown(store, rules)).toEqual([])
    store.getState().history.redo()
    expect(await shown(store, rules)).toEqual([])
  })

  it('erasing a lower stat keeps the higher one ignored (also through undo / redo)', async () => {
    let w = world()
    // Stat 3: another transporter, the one we ignore; stat 1 is erased.
    w = withTile(w, 1, 20, 5, E.TRANSPORTER, 0x0f)
    w = withStat(w, 1, { x: 20, y: 5, cycle: 2, stepX: 2, stepY: 0 })
    const store = storeWith(w)
    await store.getState().validation.validateNow()
    const target = live(store).find((d) => d.rule === 'S-STEP-1' && d.id.includes('|20,5'))
    expect(target).toBeDefined()
    store.getState().validation.ignore(target?.id ?? '')
    const visible = async (): Promise<string[]> => (await shown(store, ['S-STEP-1'])).sort()
    expect(await visible()).toEqual(['S-STEP-1@1'])
    editBoard(store, 'Erase transporter', (b) => removeStat(b, 1).board)
    // The (10,5) transporter is gone; the ignored one at (20,5) is stat 2 now and still hidden.
    expect(await visible()).toEqual([])
    store.getState().history.undo()
    expect(await visible()).toEqual(['S-STEP-1@1'])
    store.getState().history.redo()
    expect(await visible()).toEqual([])
    store.getState().history.undo()
    // A stroke (an open transaction, as the Eraser makes): live updates, commit, undo.
    expect(store.getState().doc.begin('Erase 1 tile')).toBe(true)
    store.getState().doc.update((x) => ({ ...x, boards: x.boards.map((b, i) => (i === 1 ? removeStat(b, 1).board : b)) }))
    store.getState().doc.commit()
    expect(await visible()).toEqual([])
    store.getState().history.undo()
    expect(await visible()).toEqual(['S-STEP-1@1'])
  })

  it('"Ignore on this line" follows its program; it never moves to another object with the same line', async () => {
    let w = worldWithBoards(2)
    w = withObject(w, 1, 10, 5, `@a\r${SEND}\r`)
    w = withObject(w, 1, 12, 5, `@b\r${SEND}\r`)
    const store = storeWith(w)
    const l65 = async (): Promise<string[]> => (await shown(store, ['L65'])).sort()
    expect(await l65()).toEqual(['L65@1', 'L65@2'])
    // Suppress @b's line (stat 2).
    store.getState().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey(1, 2, 'L65', SEND)] }))
    expect(await l65()).toEqual(['L65@1'])
    // Move @b up: its suppression follows it to stat 1; @a (now stat 2) still shows its warning.
    editBoard(store, 'Move stat #2 up', (b) => reorderStat(b, 2, 1).board)
    expect(store.getState().doc.meta.suppressions).toEqual([suppressionKey(1, 1, 'L65', SEND)])
    expect(await l65()).toEqual(['L65@2'])
    store.getState().history.undo()
    expect(await l65()).toEqual(['L65@1'])
    // Erase @b itself (stat 2): its key is parked on its cell, not handed to anyone.
    editBoard(store, 'Erase @b', (b) => removeStat(b, 2).board)
    expect(store.getState().doc.meta.suppressions).toEqual(['oop:1:@12,5:L65:' + suppressionKey(1, 2, 'L65', SEND).split(':')[4]])
    expect(await l65()).toEqual(['L65@1'])
    // Undo brings @b back with its suppression.
    store.getState().history.undo()
    expect(store.getState().doc.meta.suppressions).toEqual([suppressionKey(1, 2, 'L65', SEND)])
    expect(await l65()).toEqual(['L65@1'])
  })

  it('erasing a suppressed object does not hand its key to the object that takes its number', async () => {
    let w = worldWithBoards(2)
    w = withObject(w, 1, 10, 5, `@a\r${SEND}\r`)
    w = withObject(w, 1, 12, 5, `@b\r${SEND}\r`)
    const store = storeWith(w)
    store.getState().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey(1, 1, 'L65', SEND)] }))
    expect(await shown(store, ['L65'])).toEqual(['L65@2'])
    editBoard(store, 'Erase @a', (b) => removeStat(b, 1).board)
    // @b is stat 1 now, with the same line text: its warning stays visible.
    expect(await shown(store, ['L65'])).toEqual(['L65@1'])
  })

  it('leaves meta alone when nothing was renumbered, and stale IDs of removed stats in place', () => {
    const w = world()
    const meta = { ...createDefaultMeta(), ignoredDiagnostics: ['v|S-STEP-1|warn|1|1|10,5', 'v|X|warn|1|1|30,7', 'w-level'] }
    expect(remapStatMeta(meta, w, w)).toBe(meta)
    const moved = { ...w, boards: w.boards.map((b, i) => (i === 1 ? { ...b, stats: b.stats.slice() } : b)) }
    expect(remapStatMeta(meta, w, moved)).toBe(meta)
    const reordered = { ...w, boards: w.boards.map((b, i) => (i === 1 ? reorderStat(b, 2, 1).board : b)) }
    // The ID of the stat at (10,5) follows it; an ID whose cell is not stat 1's (stale) stays.
    expect(remapStatMeta(meta, w, reordered).ignoredDiagnostics).toEqual(['v|S-STEP-1|warn|1|2|10,5', 'v|X|warn|1|1|30,7', 'w-level'])
  })
})
