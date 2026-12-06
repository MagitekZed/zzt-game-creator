import { afterEach, describe, expect, it } from 'vitest'
import type { Board, Stat, World } from '../core/model'
import { E } from '../core/elements'
import { copyRegion, moveBoard } from '../core/ops'
import { withStat, withTile, worldWithBoards } from './testUtils'
import {
  IDENTITY_TOKEN,
  NO_BOARD,
  clipIdentityTokens,
  clipWithoutIdentity,
  cutIsPastable,
  ensureIdentity,
  followStatRef,
  identifyRef,
  identityCounters,
  lastSeen,
  locateProgram,
  locateStat,
  mintId,
  noteCutPasted,
  prepareClipForPaste,
  registerCut,
  programIdAt,
  resetIdentityCounters,
  resolveProgramRef,
  setIdentityRepairListener,
  settleStampedIdentity,
  stampPutBackIdentity,
  withoutIdentity,
} from './identity'
import type { IdentifiedRef } from './identity'

function obj(w: World, b: number, x: number, y: number, extra: Partial<Stat> = {}): World {
  return withStat(withTile(w, b, x, y, E.OBJECT, 0x0f), b, { x, y, code: `@o${x}\r`, ...extra })
}

function base(): World {
  let w = worldWithBoards(3)
  w = obj(w, 1, 10, 5)
  w = obj(w, 1, 12, 5, { code: '', bindIndex: 1 })
  w = obj(w, 2, 20, 5)
  return w
}

const setBoard = (w: World, i: number, b: Board): World => ({ ...w, boards: w.boards.map((x, k) => (k === i ? b : x)) })

afterEach(() => {
  setIdentityRepairListener(null)
  resetIdentityCounters()
})

describe('identity tokens', () => {
  it('are unique, never all digits, and pass board-number parsers untouched', () => {
    const a = mintId()
    const b = mintId()
    expect(a).not.toBe(b)
    expect(a).toMatch(IDENTITY_TOKEN)
    expect(/^\d+$/.test(a)).toBe(false)
    expect(/^[0-9a-z.]+$/.test(a)).toBe(true)
  })
})

describe('ensureIdentity', () => {
  it('mints I1 / I2 on load; a bound member has no program identity; the player none at all', () => {
    const w = ensureIdentity(null, base())
    const b1 = w.boards[1] as Board
    expect(b1.stats[0]?.id).toBeUndefined()
    expect(b1.stats[1]?.id).toMatch(IDENTITY_TOKEN)
    expect(b1.stats[1]?.pid).toBe(b1.stats[1]?.id) // minted together: the same token
    expect(b1.stats[2]?.id).toMatch(IDENTITY_TOKEN)
    expect(b1.stats[2]?.pid).toBeUndefined()
    expect(programIdAt(b1, 2)).toBe(b1.stats[1]?.pid)
    // Already complete: the same object, and O(1) afterwards.
    expect(ensureIdentity(null, w)).toBe(w)
    expect(ensureIdentity(base(), w)).toBe(w)
  })

  it('returns `next` itself when nothing changed on its stats; untouched boards keep their identity', () => {
    const w = ensureIdentity(null, base())
    const b2 = w.boards[2] as Board
    const tiles = setBoard(w, 2, { ...b2, title: 'x' })
    expect(ensureIdentity(w, tiles)).toBe(tiles)
    const added = withStat(w, 1, { x: 30, y: 9 })
    const out = ensureIdentity(w, added)
    expect(out).not.toBe(added)
    expect(out.boards[2]).toBe(added.boards[2])
    expect(out.boards[1]?.stats[3]?.id).toMatch(IDENTITY_TOKEN)
    expect(out.boards[1]?.stats[1]).toBe(added.boards[1]?.stats[1])
  })

  it('repairs duplicates: within a board the index that held the id keeps it, across boards the occurrence that existed before', () => {
    const repairs: string[] = []
    setIdentityRepairListener((k) => repairs.push(k))
    const w = ensureIdentity(null, base())
    const b1 = w.boards[1] as Board
    const s1 = b1.stats[1] as Stat
    // A clone of stat 1 appended to board 1 (a missed copy path): stat 1 keeps its identity.
    const cloned = setBoard(w, 1, { ...b1, stats: [...b1.stats, { ...s1, x: 40 }] })
    const out = ensureIdentity(w, cloned)
    expect(out.boards[1]?.stats[1]?.id).toBe(s1.id)
    expect(out.boards[1]?.stats[3]?.id).not.toBe(s1.id)
    expect(out.boards[1]?.stats[3]?.pid).not.toBe(s1.pid)
    // A clone of stat 2 put at index 1: the index that held the id before (2) keeps it, not the lowest.
    const s2 = b1.stats[2] as Stat
    const below = setBoard(w, 1, { ...b1, stats: [b1.stats[0]!, { ...s2, x: 41 }, s2] })
    const out2 = ensureIdentity(w, below)
    expect(out2.boards[1]?.stats[2]?.id).toBe(s2.id)
    expect(out2.boards[1]?.stats[1]?.id).not.toBe(s2.id)
    // The same stat pasted on another board: the board it was on keeps it.
    const b2 = w.boards[2] as Board
    const other = setBoard(w, 2, { ...b2, stats: [...b2.stats, { ...s1, x: 3 }] })
    const out3 = ensureIdentity(w, other)
    expect(out3.boards[1]?.stats[1]?.id).toBe(s1.id)
    expect(out3.boards[2]?.stats[2]?.id).not.toBe(s1.id)
    expect(repairs.filter((k) => k === 'duplicate').length).toBeGreaterThanOrEqual(3)
    expect(identityCounters.duplicates).toBeGreaterThanOrEqual(3)
  })

  it('follows a board renumbering (boards moved are not "new"); strips a program identity from a bound member (I2)', () => {
    const w = ensureIdentity(null, base())
    const r = moveBoard(w, 1, 2)
    if (!r.ok) throw new Error(r.error)
    resetIdentityCounters()
    const out = ensureIdentity(w, r.world, [0, 2, 1])
    expect(identityCounters.duplicates).toBe(0)
    expect(out.boards[2]?.stats[1]?.id).toBe(w.boards[1]?.stats[1]?.id)
    const b1 = w.boards[1] as Board
    const bad = setBoard(w, 1, { ...b1, stats: b1.stats.map((s, i) => (i === 2 ? { ...s, pid: 'zz.1' } : s)) })
    const fixed = ensureIdentity(w, bad)
    expect(fixed.boards[1]?.stats[2]?.pid).toBeUndefined()
    expect(identityCounters.strips).toBe(1)
  })

  it('withoutIdentity strips every stat (a copy is new stats); the same board when none had any', () => {
    const w = ensureIdentity(null, base())
    const stripped = withoutIdentity(w.boards[1] as Board)
    expect(stripped.stats.every((s) => s.id === undefined && s.pid === undefined)).toBe(true)
    expect(withoutIdentity(stripped)).toBe(stripped)
  })
})

describe('clips', () => {
  it('a paste keeps identities only for the first paste of a Cut that is still in effect (vp0-1 / vf0-1)', () => {
    const w = ensureIdentity(null, base())
    const clip = copyRegion(w.boards[1] as Board, { x: 10, y: 5, w: 3, h: 1 })
    expect(clip.stats.map((s) => s.id)).toEqual([w.boards[1]?.stats[1]?.id, w.boards[1]?.stats[2]?.id])
    expect(clipIdentityTokens(clip).size).toBe(3)
    expect(clipWithoutIdentity(clip).stats.every((s) => s.id === undefined && s.pid === undefined)).toBe(true)
    const stripped = (c: typeof clip): boolean => c.stats.every((s) => s.id === undefined && s.pid === undefined)
    // The Cut produced `cutWorld` (history: w → cutWorld).
    const cutWorld = setBoard(w, 1, { ...(w.boards[1] as Board), stats: (w.boards[1] as Board).stats.slice(0, 1) })
    const token = mintId()
    const cut = { ...clip, cut: { token } }
    // Not registered (another page, an earlier session, a refused Cut): a copy.
    expect(stripped(prepareClipForPaste(cut, { world: cutWorld, past: [{ world: w }] }))).toBe(true)
    registerCut(token, cutWorld)
    // In effect (live, or on the undo stack under later changes): the identities are kept.
    expect(prepareClipForPaste(cut, { world: cutWorld, past: [{ world: w }] }).stats.map((s) => s.id)).toEqual(clip.stats.map((s) => s.id))
    const later = setBoard(cutWorld, 2, { ...(cutWorld.boards[2] as Board), title: 'later' })
    expect(cutIsPastable(cut.cut, { world: later, past: [{ world: w }, { world: cutWorld }] })).toBe(true)
    // Undone (the Cut's world is neither live nor on the undo stack), even when the stats left again: a copy.
    const erasedAfterUndo = setBoard(w, 1, { ...(w.boards[1] as Board), stats: (w.boards[1] as Board).stats.slice(0, 1) })
    expect(cutIsPastable(cut.cut, { world: erasedAfterUndo, past: [{ world: w }] })).toBe(false)
    // A clip without a Cut mark: a copy.
    expect(stripped(prepareClipForPaste(clip, { world: cutWorld, past: [{ world: w }] }))).toBe(true)
    // After the first paste put the stats back, later pastes are copies while that paste stands; undoing it re-enables one.
    const pastedWorld = setBoard(cutWorld, 2, { ...(cutWorld.boards[2] as Board), title: 'pasted' })
    noteCutPasted(token, pastedWorld)
    expect(cutIsPastable(cut.cut, { world: pastedWorld, past: [{ world: w }, { world: cutWorld }] })).toBe(false)
    const erasedPaste = setBoard(pastedWorld, 2, { ...(pastedWorld.boards[2] as Board), title: 'erased' })
    expect(cutIsPastable(cut.cut, { world: erasedPaste, past: [{ world: w }, { world: cutWorld }, { world: pastedWorld }] })).toBe(false)
    expect(cutIsPastable(cut.cut, { world: cutWorld, past: [{ world: w }] })).toBe(true)
  })

  it("an open transaction's base is part of a Cut's lineage (c1-1: the Code panel's edit after a Cut)", () => {
    const w = ensureIdentity(null, base())
    const cutWorld = setBoard(w, 1, { ...(w.boards[1] as Board), stats: (w.boards[1] as Board).stats.slice(0, 1) })
    const token = mintId()
    registerCut(token, cutWorld)
    // A transaction started on the Cut's world and changed it: the Cut's world is neither live nor on the undo stack yet.
    const edited = setBoard(cutWorld, 2, { ...(cutWorld.boards[2] as Board), title: 'edited' })
    expect(cutIsPastable({ token }, { world: edited, past: [{ world: w }] })).toBe(false)
    expect(cutIsPastable({ token }, { world: edited, past: [{ world: w }], base: cutWorld })).toBe(true)
  })

  it('stampPutBackIdentity: true only when the stamp put a clip stat back with its identity (c1-2)', () => {
    const w = ensureIdentity(null, base())
    const b1 = w.boards[1] as Board
    const s1 = b1.stats[1] as Stat
    const clip = copyRegion(b1, { x: 10, y: 5, w: 1, h: 1 })
    const lifted: Board = { ...b1, stats: [b1.stats[0]!, b1.stats[2]!] }
    // Placed at (30,9) with its identity.
    expect(stampPutBackIdentity({ ...lifted, stats: [...lifted.stats, { ...s1, x: 30, y: 9 }] }, clip, 30, 9)).toBe(true)
    // Not placed (the player's cell, tiles only): nothing of the clip on the board.
    expect(stampPutBackIdentity(lifted, clip, 30, 9)).toBe(false)
    // Placed as a copy (no identity), or a stat with its identity somewhere else than where the clip landed.
    expect(stampPutBackIdentity({ ...lifted, stats: [...lifted.stats, { ...s1, id: undefined, pid: undefined, x: 30, y: 9 }] }, clip, 30, 9)).toBe(false)
    expect(stampPutBackIdentity({ ...lifted, stats: [...lifted.stats, { ...s1, x: 31, y: 9 }] }, clip, 30, 9)).toBe(false)
  })

  it('settleStampedIdentity keeps a program identity the stamp took from its last holder, and drops one the world still holds elsewhere (vf0-2)', () => {
    const w = ensureIdentity(null, base())
    const b1 = w.boards[1] as Board
    const s1 = b1.stats[1] as Stat
    // A one-stat clip of stat 1 (owner, program P) pasted at (30,9).
    const clip = copyRegion(b1, { x: 10, y: 5, w: 1, h: 1 })
    expect(clip.stats[0]).toMatchObject({ id: s1.id, pid: s1.pid })
    const pastedStat: Stat = { ...s1, x: 30, y: 9 }
    // The heir (stat 2) still holds P on the board: the pasted stat loses P (a new program), keeps its own id.
    const withHeir: Board = { ...b1, stats: [b1.stats[0]!, { ...(b1.stats[2] as Stat), bindIndex: 0, pid: s1.pid, code: s1.code }, pastedStat] }
    const settled = settleStampedIdentity(w, 1, withHeir, clip, 30, 9)
    expect(settled.stats[2]).toMatchObject({ id: s1.id })
    expect(settled.stats[2]?.pid).toBeUndefined()
    expect(settled.stats[1]?.pid).toBe(s1.pid)
    // The stamp removed the last holder (the Move landed on the heir): the pasted stat keeps P.
    const alone: Board = { ...b1, stats: [b1.stats[0]!, pastedStat] }
    expect(settleStampedIdentity(w, 1, alone, clip, 30, 9)).toBe(alone)
    // Another board holds P (here the board the clip came from no longer does): dropped.
    const b2 = w.boards[2] as Board
    const elsewhere = setBoard(setBoard(w, 1, { ...b1, stats: [b1.stats[0]!] }), 2, { ...b2, stats: [...b2.stats, { ...s1, id: 'zz.9', x: 3 }] })
    expect(settleStampedIdentity(elsewhere, 1, alone, clip, 30, 9).stats[1]?.pid).toBeUndefined()
    // A member's clip head records the program its group runs (the owner stayed outside the clip).
    const member = copyRegion(b1, { x: 12, y: 5, w: 1, h: 1 })
    expect(member.stats[0]).toMatchObject({ id: b1.stats[2]?.id, pid: s1.pid, bindTo: -1, sharedOutside: true })
  })
})

describe('references that follow their stat or program', () => {
  it('followStatRef: the inspected stat follows its identity; a stat out of the world keeps the cell and its sid, and is named again when it is back (vp0-4)', () => {
    const w = ensureIdentity(null, base())
    const b1 = w.boards[1] as Board
    const sid = b1.stats[2]?.id
    const ref = { boardIndex: 1, x: 12, y: 5, statIndex: 2 }
    const swapped = { ...b1, stats: [b1.stats[0]!, b1.stats[2]!, b1.stats[1]!] }
    expect(followStatRef(ref, b1, setBoard(w, 1, swapped))).toEqual({ ...ref, statIndex: 1 })
    const moved = { ...b1, stats: b1.stats.map((s, i) => (i === 2 ? { ...s, x: 30 } : s)) }
    expect(followStatRef(ref, b1, setBoard(w, 1, moved))).toEqual({ ...ref, x: 30 })
    const removed = { ...b1, stats: b1.stats.slice(0, 2) }
    const away = followStatRef(ref, b1, setBoard(w, 1, removed))
    expect(away).toEqual({ boardIndex: 1, x: 12, y: 5, sid })
    expect(followStatRef(ref, b1, w)).toBe(ref)
    // While away nothing changes; when it is back (here on board 2) the reference names it again.
    expect(followStatRef(away, removed, setBoard(w, 1, removed))).toBe(away)
    const b2 = w.boards[2] as Board
    const back = setBoard(setBoard(w, 1, removed), 2, { ...b2, stats: [...b2.stats, { ...(b1.stats[2] as Stat), x: 40, y: 7 }] })
    expect(followStatRef(away, removed, back)).toEqual({ boardIndex: 2, x: 40, y: 7, statIndex: 2 })
  })

  it('followStatRef: a stat whose board is gone is away on no board, and is named again when it is back (c1-4)', () => {
    const w = ensureIdentity(null, base())
    const b1 = w.boards[1] as Board
    const sid = b1.stats[2]?.id
    const deleted: World = { ...w, boards: [w.boards[0]!, w.boards[2]!] }
    // The reference's board was deleted (history.remapEditorBoards put it on NO_BOARD).
    const away = followStatRef({ boardIndex: NO_BOARD, x: 12, y: 5, statIndex: 2 }, b1, deleted)
    expect(away).toEqual({ boardIndex: NO_BOARD, x: 12, y: 5, sid })
    // The board is out of range (a restore with fewer boards): the same.
    expect(followStatRef({ boardIndex: 2, x: 20, y: 5, statIndex: 1 }, w.boards[2], { ...w, boards: w.boards.slice(0, 2) })).toEqual({
      boardIndex: NO_BOARD,
      x: 20,
      y: 5,
      sid: w.boards[2]?.stats[1]?.id,
    })
    expect(followStatRef(away, undefined, deleted)).toBe(away)
    expect(followStatRef(away, undefined, w)).toEqual({ boardIndex: 1, x: 12, y: 5, statIndex: 2 })
    // Already away (cut, erased) on a board that a restore with fewer boards leaves out: on no board, with its sid (c2-2).
    const sid2 = w.boards[2]?.stats[1]?.id
    const erased = setBoard(w, 2, { ...(w.boards[2] as Board), stats: (w.boards[2] as Board).stats.slice(0, 1) })
    const cut = { boardIndex: 2, x: 20, y: 5, sid: sid2 }
    expect(followStatRef(cut, erased.boards[2], erased)).toBe(cut)
    const fewer: World = { ...erased, boards: erased.boards.slice(0, 2) }
    const onNoBoard = followStatRef(cut, erased.boards[2], fewer)
    expect(onNoBoard).toEqual({ boardIndex: NO_BOARD, x: 20, y: 5, sid: sid2 })
    expect(followStatRef(onNoBoard, undefined, erased)).toBe(onNoBoard)
    expect(followStatRef(onNoBoard, undefined, w)).toEqual({ boardIndex: 2, x: 20, y: 5, statIndex: 1 })
  })

  it('followStatRef across a world replacement: a stat the new world does not hold goes on no board, never onto the cell of the board with its number now (k1-1)', () => {
    const w = ensureIdentity(null, base())
    const b1 = w.boards[1] as Board
    const sid = b1.stats[2]?.id
    // A restored version without board 1: board 2 (with its own object at (20,5)) is numbered 1 there.
    const restored: World = { ...w, boards: [w.boards[0]!, w.boards[2]!] }
    const ref = { boardIndex: 1, x: 12, y: 5, statIndex: 2 }
    const offBoard = { boardIndex: NO_BOARD, x: 12, y: 5, sid }
    // Without the flag board 1 is taken to be the same board (a change that kept the numbering).
    expect(followStatRef(ref, b1, restored)).toEqual({ boardIndex: 1, x: 12, y: 5, sid })
    expect(followStatRef(ref, b1, restored, true)).toEqual(offBoard)
    // Already away (cut, erased): the same.
    const cut = { boardIndex: 1, x: 12, y: 5, sid }
    expect(followStatRef(cut, b1, restored)).toBe(cut)
    expect(followStatRef(cut, b1, restored, true)).toEqual(offBoard)
    expect(followStatRef(offBoard, undefined, restored, true)).toBe(offBoard)
    // A stat the new world holds is named where it is, under its number there (or kept when nothing moved).
    const b2 = w.boards[2] as Board
    const other = { boardIndex: 2, x: 20, y: 5, statIndex: 1 }
    expect(followStatRef(other, b2, restored, true)).toEqual({ ...other, boardIndex: 1 })
    expect(followStatRef(other, b2, { ...w }, true)).toBe(other)
    expect(followStatRef(offBoard, undefined, w, true)).toEqual(ref)
    // A cell, and the player (no identity), keep their number, like the view.
    const cell = { boardIndex: 1, x: 3, y: 3 }
    expect(followStatRef(cell, b1, restored, true)).toBe(cell)
    const player = { boardIndex: 1, x: b1.stats[0]!.x, y: b1.stats[0]!.y, statIndex: 0 }
    expect(followStatRef(player, b1, restored, true)).toBe(player)
  })

  it('resolveProgramRef: on its stat while it runs the program, else the owner, else null (parked); without identity only the same stat object', () => {
    const w = ensureIdentity(null, base())
    const r = identifyRef<IdentifiedRef>(w, { boardIndex: 1, statIndex: 2 })
    expect(r.pid).toBe(w.boards[1]?.stats[1]?.pid)
    expect(resolveProgramRef(w, r)).toBe(r)
    expect(locateStat(w, r.sid ?? '')).toEqual({ boardIndex: 1, statIndex: 2 })
    expect(locateProgram(w, r.pid ?? '')).toEqual({ boardIndex: 1, statIndex: 1 })
    const b1 = w.boards[1] as Board
    const noMember = setBoard(w, 1, { ...b1, stats: b1.stats.slice(0, 2) })
    expect(resolveProgramRef(noMember, r)).toMatchObject({ boardIndex: 1, statIndex: 1 })
    const none = setBoard(w, 1, { ...b1, stats: b1.stats.slice(0, 1) })
    expect(resolveProgramRef(none, r)).toBeNull()
    expect(resolveProgramRef(none, { boardIndex: 1, statIndex: 1 }, w)).toBeNull()
    expect(resolveProgramRef(w, { boardIndex: 1, statIndex: 1 }, w)).toEqual({ boardIndex: 1, statIndex: 1 })
    // Without a program identity (an invalid bind) the reference follows its stat (vp0-3).
    const sid = w.boards[1]?.stats[2]?.id ?? ''
    const statOnly = { boardIndex: 1, statIndex: 2, sid }
    const edited = setBoard(w, 1, { ...b1, stats: b1.stats.map((s, i) => (i === 2 ? { ...s, cycle: 9 } : s)) })
    expect(resolveProgramRef(edited, statOnly)).toBe(statOnly)
    const reordered = setBoard(w, 1, { ...b1, stats: [b1.stats[0]!, b1.stats[2]!, b1.stats[1]!] })
    expect(resolveProgramRef(reordered, statOnly)).toEqual({ boardIndex: 1, statIndex: 1, sid })
    expect(resolveProgramRef(noMember, statOnly)).toBeNull()
  })

  it('lastSeen finds where history last had an identity', () => {
    const w = ensureIdentity(null, base())
    const pid = w.boards[2]?.stats[1]?.pid ?? ''
    const later = setBoard(w, 2, { ...(w.boards[2] as Board), stats: (w.boards[2] as Board).stats.slice(0, 1) })
    const history = { past: [{ world: w }], future: [] }
    expect(lastSeen(history, `p${pid}`)).toMatchObject({ board: 2, x: 20, y: 5, label: '@o20' })
    expect(lastSeen({ past: [{ world: later }], future: [] }, `p${pid}`)).toBeNull()
  })

  it("lastSeen gives the board in the live numbering, through the board renumberings since (undo and redo stacks), and 'deleted' for a deleted board (c1-3)", () => {
    const w = ensureIdentity(null, base())
    const pid = w.boards[2]?.stats[1]?.pid ?? ''
    const erased = setBoard(w, 2, { ...(w.boards[2] as Board), stats: (w.boards[2] as Board).stats.slice(0, 1) })
    // Undo stack: erase (w → erased), then delete board 1 (erased → live; boardMap: live index → index in `erased`).
    const afterDelete: World = { ...erased, boards: [erased.boards[0]!, erased.boards[2]!] }
    const past = [{ world: w }, { world: erased, boardMap: [0, 2] }]
    expect(lastSeen({ past, future: [] }, `p${pid}`, afterDelete)).toMatchObject({ board: 1, boardTitle: 'Board 2', x: 20, y: 5 })
    // Then its own board deleted too: no live board.
    const none: World = { ...afterDelete, boards: [afterDelete.boards[0]!] }
    const past2 = [...past, { world: afterDelete, boardMap: [0] }]
    expect(lastSeen({ past: past2, future: [] }, `p${pid}`, none)).toMatchObject({ board: 'deleted', boardTitle: 'Board 2', label: '@o20' })
    // Redo stack: the world that has it is behind an insert of a board before it (future[0] is the farthest from live).
    const inserted: World = { ...erased, boards: [erased.boards[0]!, erased.boards[1]!, erased.boards[1]!, erased.boards[2]!] }
    const withIt = setBoard(inserted, 3, w.boards[2] as Board)
    // future[1] (next redo) re-inserts the board: its boardMap maps the live index to its world's index.
    const future = [{ world: withIt }, { world: inserted, boardMap: [0, 1, 3] }]
    expect(lastSeen({ past: [], future }, `p${pid}`, erased)).toMatchObject({ board: 2, x: 20, y: 5 })
    // Boards that kept their numbers, and the live world has no such board (the undo of an append): deleted.
    expect(lastSeen({ past: [{ world: w }], future: [] }, `p${pid}`, { ...w, boards: w.boards.slice(0, 2) })).toMatchObject({ board: 'deleted' })
  })

  it("lastSeen: across a change that replaced the world (a version restore) the live board is 'unknown', on both stacks, also after a delete (c2-1)", () => {
    const w = ensureIdentity(null, base())
    const pid = w.boards[2]?.stats[1]?.pid ?? ''
    const erased = setBoard(w, 2, { ...(w.boards[2] as Board), stats: (w.boards[2] as Board).stats.slice(0, 1) })
    // A version with the same number of boards: board 2 there may be any board.
    const version = ensureIdentity(null, worldWithBoards(3))
    // Undo stack: erase (w → erased), restore (erased → version).
    expect(lastSeen({ past: [{ world: w }, { world: erased, replacesWorld: true }], future: [] }, `p${pid}`, version)).toMatchObject({ board: 'unknown', boardTitle: 'Board 2', x: 20, y: 5, label: '@o20' })
    // A version with fewer boards: not 'deleted' either.
    const small: World = { ...version, boards: version.boards.slice(0, 2) }
    expect(lastSeen({ past: [{ world: w }, { world: erased, replacesWorld: true }], future: [] }, `p${pid}`, small)).toMatchObject({ board: 'unknown' })
    // Its board deleted, then a restore: the version may have that board again.
    const afterDelete: World = { ...erased, boards: [erased.boards[0]!, erased.boards[1]!] }
    const past = [{ world: w }, { world: erased, boardMap: [0, 1] }, { world: afterDelete, replacesWorld: true }]
    expect(lastSeen({ past, future: [] }, `p${pid}`, version)).toMatchObject({ board: 'unknown' })
    // Redo stack: found in the world on the far side of the restore's counter entry.
    expect(lastSeen({ past: [], future: [{ world: w, replacesWorld: true }] }, `p${pid}`, version)).toMatchObject({ board: 'unknown' })
    // A restore farther from the live world than where it was last seen is not crossed.
    expect(lastSeen({ past: [{ world: version, replacesWorld: true }, { world: w }], future: [] }, `p${pid}`, erased)).toMatchObject({ board: 2, x: 20, y: 5 })
    expect(lastSeen({ past: [], future: [{ world: version, replacesWorld: true }, { world: w }] }, `p${pid}`, erased)).toMatchObject({ board: 2, x: 20, y: 5 })
  })
})
