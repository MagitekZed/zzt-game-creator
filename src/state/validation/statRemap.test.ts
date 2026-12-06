import { afterEach, describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import type { World } from '../../core/model'
import { moveStat, removeStat, reorderStat } from '../../core/ops'
// The app's tool services: TOOL_FLOAT_OPS (a Move keeps stat indices) and the clipboard.
import { installToolServices } from '../../ui/tools/services'
import { copyToClipboard, pasteClipAsFloat } from '../../ui/tools/clipboardService'
import { storeWith, withStat, withTile, worldWithBoards } from '../testUtils'
import type { AppStore } from '../store'
import type { UiDiagnostic } from '../types'
import { createDefaultMeta } from '../slices/doc'
import { rectSelection } from '../slices/editor'
import { hashString } from './ids'
import { remapStatMeta, statIndexMap } from './statRemap'
import { suppressionKey, suppressionsFor, programEditorText } from './suppressions'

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
    // Erase @b itself (stat 2): its key is parked on its cell with its program's hash, not handed to anyone.
    editBoard(store, 'Erase @b', (b) => removeStat(b, 2).board)
    expect(store.getState().doc.meta.suppressions).toEqual([`oop:1:@12,5~${hashString(`@b\r${SEND}\r`)}~2:L65:` + suppressionKey(1, 2, 'L65', SEND).split(':')[4]])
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

describe('parked suppressions return only to their own program (Stage 5: ba-4, r1-7, r1-6)', () => {
  const sup = (store: AppStore): readonly string[] => store.getState().doc.meta.suppressions

  it('a different object placed later on the vacated cell does not inherit the parked key (ba-4)', async () => {
    let w = worldWithBoards(2)
    w = withObject(w, 1, 10, 5, `@a\r${SEND}\r`)
    w = withObject(w, 1, 25, 12, `@test\r${SEND}\r`)
    const store = storeWith(w)
    const l65 = async (): Promise<string[]> => (await shown(store, ['L65'])).sort()
    store.getState().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey(1, 2, 'L65', SEND)] }))
    expect(await l65()).toEqual(['L65@1'])
    editBoard(store, 'Erase @test', (b) => removeStat(b, 2).board)
    expect(sup(store)[0]).toMatch(/^oop:1:@25,12~/)
    // A brand-new object with other code (but the same line) on the same cell.
    store.getState().doc.apply('Place @other', (x) => withObject(x, 1, 25, 12, `@other\r${SEND}\r`))
    expect(sup(store)[0]).toMatch(/^oop:1:@25,12~/)
    expect(await l65()).toEqual(['L65@1', 'L65@2'])
    // Undo the placement and the erase: @test comes back with its suppression.
    store.getState().history.undo()
    store.getState().history.undo()
    expect(sup(store)).toEqual([suppressionKey(1, 2, 'L65', SEND)])
    expect(await l65()).toEqual(['L65@1'])
  })

  it('Move (lift and stamp) keeps the moved object\'s suppression on it, also through undo and redo (r1-7)', async () => {
    let w = worldWithBoards(2)
    w = withObject(w, 1, 10, 5, `@a\r${SEND}\r`)
    w = withObject(w, 1, 12, 5, `@b\r${SEND}\r`)
    w = withObject(w, 1, 14, 5, `@c\r${SEND}\r`)
    const store = storeWith(w)
    const l65 = async (): Promise<string[]> => (await shown(store, ['L65'])).sort()
    store.getState().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey(1, 1, 'L65', SEND), suppressionKey(1, 2, 'L65', SEND)] }))
    expect(await l65()).toEqual(['L65@3'])
    store.getState().editor.switchBoard(1)
    store.getState().editor.setSelection(rectSelection({ x: 10, y: 5 }, { x: 10, y: 5 }))
    expect(store.getState().editor.liftFloat()).toBe(true)
    store.getState().editor.moveFloat(10, 5)
    expect(store.getState().editor.commitFloat()).toBe(true)
    const stats = (): string[] => store.getState().doc.world.boards[1].stats.slice(1).map((s) => `${s.x},${s.y}:${s.code.slice(0, 2)}`)
    expect(stats()).toEqual(['12,5:@b', '14,5:@c', '20,10:@a'])
    // @a is stat 3 now and keeps its suppression; @b (stat 1) keeps its own; @c (stat 2) still warns.
    expect([...sup(store)].sort()).toEqual([suppressionKey(1, 1, 'L65', SEND), suppressionKey(1, 3, 'L65', SEND)].sort())
    expect(await l65()).toEqual(['L65@2'])
    store.getState().history.undo()
    expect([...sup(store)].sort()).toEqual([suppressionKey(1, 1, 'L65', SEND), suppressionKey(1, 2, 'L65', SEND)].sort())
    expect(await l65()).toEqual(['L65@3'])
    store.getState().history.redo()
    expect([...sup(store)].sort()).toEqual([suppressionKey(1, 1, 'L65', SEND), suppressionKey(1, 3, 'L65', SEND)].sort())
    expect(await l65()).toEqual(['L65@2'])
  })

  it('a parked key stays parked while two programs with its bytes appear elsewhere (unless one is at its old stat index)', () => {
    const A = `@a\r${SEND}\r`
    let w = worldWithBoards(2)
    w = withObject(w, 1, 10, 5, A)
    const key = suppressionKey(1, 1, 'L65', SEND)
    const meta = { ...createDefaultMeta(), suppressions: [key] }
    const gone = { ...w, boards: w.boards.map((b, i) => (i === 1 ? removeStat(b, 1).board : b)) }
    const parked = remapStatMeta(meta, w, gone)
    expect(parked.suppressions).toEqual([`oop:1:@10,5~${hashString(A)}~1:L65:${key.split(':')[4]}`])
    // Two with its bytes: the one at its old stat index takes it (the app's Move keeps stat indices) …
    const two = withObject(withObject(gone, 1, 30, 7, A), 1, 31, 7, A)
    expect(remapStatMeta(parked, gone, two).suppressions).toEqual([key])
    // … with neither there (or a key parked without its index), it stays parked.
    const twoElsewhere = withObject(withObject(withObject(gone, 1, 5, 5, '@x\r'), 1, 30, 7, A), 1, 31, 7, A)
    expect(remapStatMeta(parked, gone, twoElsewhere).suppressions).toEqual(parked.suppressions)
    const legacy = { ...parked, suppressions: parked.suppressions.map((k) => k.replace(/~1:/, ':')) }
    expect(remapStatMeta(legacy, gone, two).suppressions).toEqual(legacy.suppressions)
    const one = withObject(gone, 1, 30, 7, A)
    expect(remapStatMeta(parked, gone, one).suppressions).toEqual([key])
    expect(remapStatMeta(legacy, gone, one).suppressions).toEqual([key])
  })

  it('a reorder that hands a bind group\'s code to another member keeps its suppression and ignored ID on the program (r1-6)', async () => {
    let w = worldWithBoards(2)
    const code = `@a\r${SEND}\r#if energize x\r:x\r`
    w = withObject(w, 1, 10, 5, code)
    w = withStat(withTile(w, 1, 12, 5, E.OBJECT, 0x0f), 1, { x: 12, y: 5, p1: 2, cycle: 3, code: '', bindIndex: 1 })
    const store = storeWith(w)
    const rules = ['L65', 'L46']
    expect(await shown(store, rules)).toEqual(['L65@1', 'L46@1'])
    store.getState().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey(1, 1, 'L65', SEND)] }))
    const l46 = live(store).find((d) => d.rule === 'L46')
    store.getState().validation.ignore(l46?.id ?? '')
    expect(await shown(store, rules)).toEqual([])
    editBoard(store, 'Move stat #2 up', (b) => reorderStat(b, 2, 1).board)
    const b1 = store.getState().doc.world.boards[1]
    expect([b1.stats[1].x, b1.stats[1].bindIndex, b1.stats[2].x, b1.stats[2].bindIndex]).toEqual([12, 0, 10, 1])
    // The program is stat 1's (at 12,5) now: the key still names stat 1, the ID names stat 1 at 12,5.
    expect(sup(store)).toEqual([suppressionKey(1, 1, 'L65', SEND)])
    expect(store.getState().doc.meta.ignoredDiagnostics).toEqual([expect.stringMatching(/^o\|L46\|1\|1\|12,5\|/)])
    expect(suppressionsFor(programEditorText(b1.stats[1].code), sup(store), 1, 1)).toHaveLength(1)
    expect(await shown(store, rules)).toEqual([])
    store.getState().history.undo()
    expect(store.getState().doc.meta.ignoredDiagnostics).toEqual([expect.stringMatching(/^o\|L46\|1\|1\|10,5\|/)])
    expect(await shown(store, rules)).toEqual([])
    store.getState().history.redo()
    expect(await shown(store, rules)).toEqual([])
  })

  it('a reorder that moves the owner above its member: the key follows the program to the member that now owns it', () => {
    let w = worldWithBoards(2)
    w = withObject(w, 1, 10, 5, `@a\r${SEND}\r`)
    w = withStat(withTile(w, 1, 12, 5, E.OBJECT, 0x0f), 1, { x: 12, y: 5, p1: 2, cycle: 3, code: '', bindIndex: 1 })
    w = withObject(w, 1, 14, 5, `@c\r${SEND}\r`)
    const meta = { ...createDefaultMeta(), suppressions: [suppressionKey(1, 1, 'L65', SEND)] }
    // Owner (stat 1) moves to 3: stat 1 is the old member and now holds the code.
    const after = { ...w, boards: w.boards.map((b, i) => (i === 1 ? reorderStat(b, 1, 3).board : b)) }
    const nb = after.boards[1]
    expect(nb.stats.slice(1).map((s) => `${s.x}:${s.bindIndex}:${s.code === '' ? '-' : 'code'}`)).toEqual(['12:0:code', '14:0:code', '10:1:-'])
    expect(remapStatMeta(meta, w, after).suppressions).toEqual([suppressionKey(1, 1, 'L65', SEND)])
  })
})

describe('a code finding ignored in Problems follows its program like "Ignore on this line" (rg-3)', () => {
  const ids = (store: AppStore): readonly string[] => store.getState().doc.meta.ignoredDiagnostics
  /** The ignored L65 IDs of the program at `cell`, stat `stat` (both identical lines: `…|hash` and `…|hash#2`). */
  const at = (stat: number, cell: string): RegExp => new RegExp(`^o\|L65\|1\|${stat}\|${cell}\|[0-9a-z]+(#2)?$`)

  it('Move (lift and stamp): the ignored findings stay hidden on the moved object, also through undo and redo', async () => {
    let w = worldWithBoards(2)
    w = withObject(w, 1, 10, 5, `@a\r${SEND}\r${SEND}\r`)
    w = withObject(w, 1, 14, 5, `@c\r${SEND}\r`)
    const store = storeWith(w)
    const l65 = async (): Promise<string[]> => (await shown(store, ['L65'])).sort()
    expect(await l65()).toEqual(['L65@1', 'L65@1', 'L65@2'])
    const mine = live(store).filter((d) => d.rule === 'L65' && d.id.includes('|1|10,5|'))
    expect(mine).toHaveLength(2)
    store.getState().validation.ignore(mine[0]?.id ?? '')
    expect(ids(store)).toHaveLength(2)
    expect(await l65()).toEqual(['L65@2'])

    store.getState().editor.switchBoard(1)
    store.getState().editor.setSelection(rectSelection({ x: 10, y: 5 }, { x: 10, y: 5 }))
    expect(store.getState().editor.liftFloat()).toBe(true)
    store.getState().editor.moveFloat(10, 5)
    expect(store.getState().editor.commitFloat()).toBe(true)
    const stats = (): string[] => store.getState().doc.world.boards[1].stats.slice(1).map((s) => `${s.x},${s.y}:${s.code.slice(0, 2)}`)
    expect(stats()).toEqual(['14,5:@c', '20,10:@a'])
    // @a is stat 2 at (20,10): both IDs name it there now, so its findings stay ignored; @c (stat 1) still warns.
    expect(ids(store)).toEqual([expect.stringMatching(at(2, '20,10')), expect.stringMatching(at(2, '20,10'))])
    expect(ids(store)[1]).toBe(`${ids(store)[0]}#2`)
    expect(await l65()).toEqual(['L65@1'])
    store.getState().history.undo()
    expect(ids(store)).toEqual(mine.map((d) => d.id))
    expect(await l65()).toEqual(['L65@2'])
    store.getState().history.redo()
    expect(ids(store)).toEqual([expect.stringMatching(at(2, '20,10')), expect.stringMatching(at(2, '20,10'))])
    expect(await l65()).toEqual(['L65@1'])
  })

  it('a cancelled Move leaves the IDs as they were', async () => {
    let w = worldWithBoards(2)
    w = withObject(w, 1, 10, 5, `@a\r${SEND}\r`)
    w = withObject(w, 1, 14, 5, `@c\r${SEND}\r`)
    const store = storeWith(w)
    await store.getState().validation.validateNow()
    const mine = live(store).find((d) => d.rule === 'L65' && d.id.includes('|1|10,5|'))
    store.getState().validation.ignore(mine?.id ?? '')
    store.getState().editor.switchBoard(1)
    store.getState().editor.setSelection(rectSelection({ x: 10, y: 5 }, { x: 10, y: 5 }))
    expect(store.getState().editor.liftFloat()).toBe(true)
    // Lifted: the program is off the board, its ID parked with the program's hash and stat index.
    expect(ids(store)).toEqual([expect.stringMatching(/^o\|L65\|1\|@10,5~[0-9a-z]+~1\|10,5\|[0-9a-z]+$/)])
    expect(store.getState().editor.cancelFloat()).toBe(true)
    expect(ids(store)).toEqual([mine?.id])
    expect(await shown(store, ['L65'])).toEqual(['L65@2'])
  })

  it('Cut, then Paste elsewhere (two changes): parked in between, then back on the program; never on another object', async () => {
    let w = worldWithBoards(2)
    w = withObject(w, 1, 10, 5, `@a\r${SEND}\r`)
    w = withObject(w, 1, 12, 5, `@b\r${SEND}\r`)
    const store = storeWith(w)
    const l65 = async (): Promise<string[]> => (await shown(store, ['L65'])).sort()
    await store.getState().validation.validateNow()
    const mine = live(store).find((d) => d.rule === 'L65' && d.id.includes('|1|10,5|'))
    store.getState().validation.ignore(mine?.id ?? '')
    expect(await l65()).toEqual(['L65@2'])
    editBoard(store, 'Cut 1×1', (b) => removeStat(b, 1).board)
    expect(ids(store)).toEqual([expect.stringMatching(/^o\|L65\|1\|@10,5~[0-9a-z]+~1\|10,5\|[0-9a-z]+$/)])
    // @b is stat 1 now with the same line: its finding is not the ignored one.
    expect(await l65()).toEqual(['L65@1'])
    // Another program (other bytes) on the vacated cell does not take the ignore.
    store.getState().doc.apply('Place @other', (x) => withObject(x, 1, 10, 5, `@other\r${SEND}\r`))
    expect(ids(store)[0]).toMatch(/^o\|L65\|1\|@10,5~/)
    expect(await l65()).toEqual(['L65@1', 'L65@2'])
    // Paste @a at (30,7): stat 3, and its finding is hidden again.
    store.getState().doc.apply('Paste 1×1', (x) => withObject(x, 1, 30, 7, `@a\r${SEND}\r`))
    expect(ids(store)).toEqual([expect.stringMatching(/^o\|L65\|1\|3\|30,7\|[0-9a-z]+$/)])
    expect(await l65()).toEqual(['L65@1', 'L65@2'])
    // Undo the paste: parked again (on the cell it left); undo the placement and the cut: back where it was.
    store.getState().history.undo()
    expect(ids(store)[0]).toMatch(/^o\|L65\|1\|@30,7~/)
    store.getState().history.undo()
    store.getState().history.undo()
    expect(ids(store)).toEqual([mine?.id])
    expect(await l65()).toEqual(['L65@2'])
  })

  it('a parked ID stays parked while two programs with its bytes appear elsewhere (unless one is at its old stat index)', () => {
    const A = `@a\r${SEND}\r`
    let w = worldWithBoards(2)
    w = withObject(w, 1, 10, 5, A)
    const id = `o|L65|1|1|10,5|${hashString(SEND)}`
    const meta = { ...createDefaultMeta(), ignoredDiagnostics: [id, `${id}#2`] }
    const gone = { ...w, boards: w.boards.map((b, i) => (i === 1 ? removeStat(b, 1).board : b)) }
    const parked = remapStatMeta(meta, w, gone)
    expect(parked.ignoredDiagnostics).toEqual([`o|L65|1|@10,5~${hashString(A)}~1|10,5|${hashString(SEND)}`, `o|L65|1|@10,5~${hashString(A)}~1|10,5|${hashString(SEND)}#2`])
    const two = withObject(withObject(gone, 1, 30, 7, A), 1, 31, 7, A)
    expect(remapStatMeta(parked, gone, two).ignoredDiagnostics).toEqual([`o|L65|1|1|30,7|${hashString(SEND)}`, `o|L65|1|1|30,7|${hashString(SEND)}#2`])
    const twoElsewhere = withObject(withObject(withObject(gone, 1, 5, 5, '@x\r'), 1, 30, 7, A), 1, 31, 7, A)
    expect(remapStatMeta(parked, gone, twoElsewhere).ignoredDiagnostics).toEqual(parked.ignoredDiagnostics)
    const one = withObject(gone, 1, 30, 7, A)
    expect(remapStatMeta(parked, gone, one).ignoredDiagnostics).toEqual([`o|L65|1|1|30,7|${hashString(SEND)}`, `o|L65|1|1|30,7|${hashString(SEND)}#2`])
  })
})

/**
 * The app's Move keeps stat indices (ui/tools floatOps restoreMoveOrder), so
 * undo / redo of a Move and the Inspector's X/Y fields move a stat without
 * renumbering it; Cut on one board and Paste on another moves its program
 * between boards (Stage 5 final fixes fc1-1, fc1-2, fc1-3).
 */
describe('ignores follow programs moved by the app (fc1-1, fc1-2, fc1-3)', () => {
  const ids = (store: AppStore): readonly string[] => store.getState().doc.meta.ignoredDiagnostics
  const sup = (store: AppStore): readonly string[] => store.getState().doc.meta.suppressions
  const l65 = async (store: AppStore): Promise<string[]> => (await shown(store, ['L65'])).sort()
  /** Lint IDs of `id` with its stat and cell swapped (`#n` kept). */
  const at = (id: string, stat: number, cell: string, board = 1): string => {
    const p = id.split('|')
    p[2] = String(board)
    p[3] = String(stat)
    p[4] = cell
    return p.join('|')
  }
  let uninstall: (() => void) | null = null
  afterEach(() => {
    uninstall?.()
    uninstall = null
  })
  /** The store with the app's tool services (TOOL_FLOAT_OPS, clipboard) installed. */
  function appStore(w: World): AppStore {
    const store = storeWith(w)
    uninstall = installToolServices(store.getState, { clipboardTarget: null })
    return store
  }
  function move(store: AppStore, from: { x: number; y: number }, to: { x: number; y: number }, dx: number, dy: number): void {
    store.getState().editor.switchBoard(1)
    store.getState().editor.setSelection(rectSelection(from, to))
    expect(store.getState().editor.liftFloat()).toBe(true)
    store.getState().editor.moveFloat(dx, dy)
    expect(store.getState().editor.commitFloat()).toBe(true)
  }
  async function ignoreL65Of(store: AppStore, stat: number): Promise<string[]> {
    await store.getState().validation.validateNow()
    const mine = live(store).filter((d) => d.rule === 'L65' && d.location.board === 1 && d.location.stat === stat)
    expect(mine.length).toBeGreaterThan(0)
    store.getState().validation.ignore(mine[0]?.id ?? '')
    return mine.map((d) => d.id)
  }
  const cells = (store: AppStore, board = 1): string[] => store.getState().doc.world.boards[board].stats.slice(1).map((s) => `${s.x},${s.y}:${s.code.slice(0, 3)}`)

  it('undo / redo of a Move (stat indices kept): the IDs follow the stat back and forth (fc1-1)', async () => {
    let w = worldWithBoards(2)
    w = withObject(w, 1, 10, 5, `@a\r${SEND}\r${SEND}\r`)
    w = withObject(w, 1, 14, 5, `@c\r${SEND}\r`)
    const store = appStore(w)
    const mine = await ignoreL65Of(store, 1)
    store.getState().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey(1, 1, 'L10', 'x')] }))
    expect(await l65(store)).toEqual(['L65@2'])
    move(store, { x: 10, y: 5 }, { x: 10, y: 5 }, 10, 5)
    expect(store.getState().history.past.at(-1)?.label).toBe('Move 1×1 (1 stat)')
    expect(cells(store)).toEqual(['20,10:@a\r', '14,5:@c\r'])
    expect(ids(store)).toEqual(mine.map((id) => at(id, 1, '20,10')))
    expect(await l65(store)).toEqual(['L65@2'])
    store.getState().history.undo()
    expect(cells(store)).toEqual(['10,5:@a\r', '14,5:@c\r'])
    expect(ids(store)).toEqual(mine)
    expect(await l65(store)).toEqual(['L65@2'])
    store.getState().history.redo()
    expect(ids(store)).toEqual(mine.map((id) => at(id, 1, '20,10')))
    expect(await l65(store)).toEqual(['L65@2'])
    // Through all of it the line key kept naming stat 1.
    expect(sup(store)).toEqual([suppressionKey(1, 1, 'L10', 'x')])
  })

  it("the Inspector's X / Y fields (core moveStat) move the IDs with the stat, also through undo (fc1-1)", async () => {
    let w = worldWithBoards(2)
    w = withObject(w, 1, 10, 5, `@a\r${SEND}\r`)
    w = withObject(w, 1, 14, 5, `@c\r${SEND}\r`)
    const store = appStore(w)
    const mine = await ignoreL65Of(store, 1)
    editBoard(store, 'Move Object to (11, 5)', (b) => moveStat(b, 1, 11, 5))
    expect(ids(store)).toEqual(mine.map((id) => at(id, 1, '11,5')))
    expect(await l65(store)).toEqual(['L65@2'])
    store.getState().history.undo()
    expect(ids(store)).toEqual(mine)
    expect(await l65(store)).toEqual(['L65@2'])
  })

  it('a row of objects moved one cell over its own cells keeps each ignore on its object, through undo and redo', async () => {
    let w = worldWithBoards(2)
    w = withObject(w, 1, 10, 5, `@a\r${SEND}\r`)
    w = withObject(w, 1, 11, 5, `@b\r${SEND}\r`)
    w = withObject(w, 1, 12, 5, `@c\r${SEND}\r`)
    const store = appStore(w)
    const a = await ignoreL65Of(store, 1)
    const b = await ignoreL65Of(store, 2)
    store.getState().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey(1, 1, 'L10', 'x')] }))
    expect(await l65(store)).toEqual(['L65@3'])
    move(store, { x: 10, y: 5 }, { x: 12, y: 5 }, 1, 0)
    expect(cells(store)).toEqual(['11,5:@a\r', '12,5:@b\r', '13,5:@c\r'])
    const moved = [...a.map((id) => at(id, 1, '11,5')), ...b.map((id) => at(id, 2, '12,5'))]
    expect([...ids(store)].sort()).toEqual([...moved].sort())
    expect(await l65(store)).toEqual(['L65@3'])
    for (let k = 0; k < 2; k++) {
      store.getState().history.undo()
      expect(cells(store)).toEqual(['10,5:@a\r', '11,5:@b\r', '12,5:@c\r'])
      expect([...ids(store)].sort()).toEqual([...a, ...b].sort())
      expect(await l65(store)).toEqual(['L65@3'])
      expect(sup(store)).toEqual([suppressionKey(1, 1, 'L10', 'x')])
      store.getState().history.redo()
      expect([...ids(store)].sort()).toEqual([...moved].sort())
      expect(await l65(store)).toEqual(['L65@3'])
      expect(sup(store)).toEqual([suppressionKey(1, 1, 'L10', 'x')])
    }
  })

  it('moving two objects with identical programs: each keeps its own ignores, through undo and redo (fc1-2)', async () => {
    const TWIN = `@twin\r${SEND}\r`
    let w = worldWithBoards(2)
    w = withObject(w, 1, 40, 15, TWIN)
    w = withObject(w, 1, 42, 15, TWIN)
    w = withObject(w, 1, 30, 7, `@c\r${SEND}\r`)
    const store = appStore(w)
    const t1 = await ignoreL65Of(store, 1)
    const t2 = await ignoreL65Of(store, 2)
    store.getState().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey(1, 2, 'L10', 'x')] }))
    expect(await l65(store)).toEqual(['L65@3'])
    move(store, { x: 40, y: 15 }, { x: 42, y: 15 }, 0, 3)
    expect(store.getState().history.past.at(-1)?.label).toBe('Move 3×1 (2 stats)')
    expect(cells(store)).toEqual(['40,18:@tw', '42,18:@tw', '30,7:@c\r'])
    const moved = [...t1.map((id) => at(id, 1, '40,18')), ...t2.map((id) => at(id, 2, '42,18'))]
    expect([...ids(store)].sort()).toEqual([...moved].sort())
    expect(sup(store)).toEqual([suppressionKey(1, 2, 'L10', 'x')])
    expect(await l65(store)).toEqual(['L65@3'])
    store.getState().history.undo()
    expect([...ids(store)].sort()).toEqual([...t1, ...t2].sort())
    expect(sup(store)).toEqual([suppressionKey(1, 2, 'L10', 'x')])
    expect(await l65(store)).toEqual(['L65@3'])
    store.getState().history.redo()
    expect([...ids(store)].sort()).toEqual([...moved].sort())
    expect(await l65(store)).toEqual(['L65@3'])
  })

  it('twins moved onto each other\'s cells: only the ignored twin stays ignored, through undo and redo (fc1-2)', async () => {
    const TWIN = `@twin\r${SEND}\r`
    let w = worldWithBoards(2)
    w = withObject(w, 1, 40, 15, TWIN)
    w = withObject(w, 1, 42, 15, TWIN)
    const store = appStore(w)
    const t1 = await ignoreL65Of(store, 1)
    store.getState().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey(1, 1, 'L10', 'x')] }))
    expect(await l65(store)).toEqual(['L65@2'])
    move(store, { x: 40, y: 15 }, { x: 42, y: 15 }, 2, 0)
    expect(cells(store)).toEqual(['42,15:@tw', '44,15:@tw'])
    expect(ids(store)).toEqual(t1.map((id) => at(id, 1, '42,15')))
    expect(sup(store)).toEqual([suppressionKey(1, 1, 'L10', 'x')])
    expect(await l65(store)).toEqual(['L65@2'])
    store.getState().history.undo()
    expect(ids(store)).toEqual(t1)
    expect(sup(store)).toEqual([suppressionKey(1, 1, 'L10', 'x')])
    expect(await l65(store)).toEqual(['L65@2'])
    store.getState().history.redo()
    expect(ids(store)).toEqual(t1.map((id) => at(id, 1, '42,15')))
    expect(await l65(store)).toEqual(['L65@2'])
  })

  it('a parked entry comes back to a kept stat that returns to its cell with its program (fc1-2)', () => {
    const code = `@a\r${SEND}\r`
    let w = worldWithBoards(2)
    w = withObject(w, 1, 12, 5, code)
    const lh = hashString(SEND)
    const parkedId = `o|L65|1|@10,5~${hashString(code)}|10,5|${lh}`
    const parkedKey = `oop:1:@10,5~${hashString(code)}:L10:abc`
    const meta = { ...createDefaultMeta(), ignoredDiagnostics: [parkedId, `${parkedId}#2`], suppressions: [parkedKey] }
    const back = { ...w, boards: w.boards.map((b, i) => (i === 1 ? moveStat(b, 1, 10, 5) : b)) }
    const out = remapStatMeta(meta, w, back)
    expect(out.ignoredDiagnostics).toEqual([`o|L65|1|1|10,5|${lh}`, `o|L65|1|1|10,5|${lh}#2`])
    expect(out.suppressions).toEqual(['oop:1:1:L10:abc'])
    // Another program on that cell does not take it.
    const other = { ...w, boards: w.boards.map((b, i) => (i === 1 ? moveStat({ ...b, stats: b.stats.map((s, j) => (j === 1 ? { ...s, code: `@b\r${SEND}\r` } : s)) }, 1, 10, 5) : b)) }
    expect(remapStatMeta(meta, w, other)).toBe(meta)
  })

  it('Cut on one board and Paste on another: the ignores follow the program, and Undo brings them back (fc1-3)', async () => {
    let w = worldWithBoards(3)
    w = withObject(w, 1, 10, 5, `@a\r${SEND}\r`)
    w = withObject(w, 1, 14, 5, `@c\r${SEND}\r`)
    const store = appStore(w)
    const mine = await ignoreL65Of(store, 1)
    const key = suppressionKey(1, 1, 'L10', 'x')
    store.getState().doc.setMeta((m) => ({ ...m, suppressions: [key] }))
    store.getState().editor.switchBoard(1)
    store.getState().editor.setSelection(rectSelection({ x: 10, y: 5 }, { x: 10, y: 5 }))
    const clip = copyToClipboard(store.getState, { cut: true })
    expect(clip).not.toBeNull()
    expect(store.getState().history.past.at(-1)?.label).toBe('Cut 1×1')
    expect(ids(store)[0]).toMatch(/^o\|L65\|1\|@10,5~/)
    expect(sup(store)[0]).toMatch(/^oop:1:@10,5~/)
    store.getState().editor.switchBoard(2)
    expect(pasteClipAsFloat(store.getState, clip as NonNullable<typeof clip>, { at: { x: 30, y: 7 } })).toBe(true)
    expect(store.getState().editor.commitFloat()).toBe(true)
    expect(cells(store, 2)).toEqual(['30,7:@a\r'])
    expect(ids(store)).toEqual(mine.map((id) => at(id, 1, '30,7', 2)))
    expect(sup(store)).toEqual([suppressionKey(2, 1, 'L10', 'x')])
    expect(await l65(store)).toEqual(['L65@1'])
    // Undo the paste (parked on board 2), then the cut: back on board 1 where they were.
    store.getState().history.undo()
    expect(ids(store)[0]).toMatch(/^o\|L65\|2\|@30,7~/)
    store.getState().history.undo()
    expect(ids(store)).toEqual(mine)
    expect(sup(store)).toEqual([key])
    expect(await l65(store)).toEqual(['L65@2'])
    store.getState().history.redo()
    store.getState().history.redo()
    expect(ids(store)).toEqual(mine.map((id) => at(id, 1, '30,7', 2)))
    expect(sup(store)).toEqual([suppressionKey(2, 1, 'L10', 'x')])
  })

  it('Cut and Paste of two identical objects (new stat indices): each ignore lands on its own copy, along the paste offset (fc1-2)', async () => {
    const TWIN = `@twin\r${SEND}\r@late\r`
    let w = worldWithBoards(2)
    w = withObject(w, 1, 40, 15, TWIN)
    w = withObject(w, 1, 42, 15, TWIN)
    w = withObject(w, 1, 30, 7, `@c\r${SEND}\r`)
    const store = appStore(w)
    // Twin 1 hides its L65 finding in Problems; twin 2 hides its L10 line in the Code panel.
    const t1 = await ignoreL65Of(store, 1)
    store.getState().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey(1, 2, 'L10', '@late')] }))
    store.getState().editor.switchBoard(1)
    store.getState().editor.setSelection(rectSelection({ x: 40, y: 15 }, { x: 42, y: 15 }))
    const clip = copyToClipboard(store.getState, { cut: true })
    expect(cells(store)).toEqual(['30,7:@c\r'])
    expect(pasteClipAsFloat(store.getState, clip as NonNullable<typeof clip>, { at: { x: 40, y: 18 } })).toBe(true)
    expect(store.getState().editor.commitFloat()).toBe(true)
    // The copies are stats 2 and 3 now (appended): the offset (0,3), not the old indices, says which is which.
    expect(cells(store)).toEqual(['30,7:@c\r', '40,18:@tw', '42,18:@tw'])
    expect(ids(store)).toEqual(t1.map((id) => at(id, 2, '40,18')))
    expect(sup(store)).toEqual([suppressionKey(1, 3, 'L10', '@late')])
    store.getState().history.undo()
    store.getState().history.undo()
    expect(ids(store)).toEqual(t1)
    expect(sup(store)).toEqual([suppressionKey(1, 2, 'L10', '@late')])
  })
})
