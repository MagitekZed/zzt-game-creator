/**
 * Core carries the editor's stat and program identities (Stat.id / Stat.pid)
 * without interpreting them (model.ts; state/identity.ts mints them):
 * spreads keep them, every code-ownership transition moves `pid` with the
 * code or drops it, copyRegion records them and pasteClip writes them back.
 * The audit below covers every exported operation that changes who owns a
 * program.
 */

import { describe, expect, it } from 'vitest'
import type { Board, Stat } from '../model'
import { E } from '../elements'
import { createBoard } from '../create'
import { addStat, bindStats, copyRegion, deleteRegion, eraseTile, moveStat, pasteClip, removeStat, reorderStat, setStatCode, unbindStat, updateStat } from './index'
import { codeOwner, detachFromGroup, dropProgram, takeProgram } from './binds'

/** A board with objects at (10,5), (12,5), … each with an identity `s<k>` and, when it owns code, a program `p<k>`. */
function board(specs: ReadonlyArray<{ readonly bind?: number; readonly code?: string }>): Board {
  let b = createBoard('t')
  specs.forEach((sp, k) => {
    b = addStat(b, 10 + 2 * k, 5, E.OBJECT, 0x0f, 3, { stepX: 0, stepY: 0, p1: 2, p2: 0, p3: 0, code: sp.code ?? `@o${k + 1}\r` }).board
  })
  const stats = b.stats.map((s, i): Stat => {
    if (i === 0) return s
    const sp = specs[i - 1] as { bind?: number }
    const bind = sp.bind ?? 0
    return bind > 0 ? { ...s, code: '', bindIndex: bind, id: `s${i}` } : { ...s, id: `s${i}`, pid: `p${i}` }
  })
  return { ...b, stats }
}

/** `id:pid` per stat (1..n), '-' when absent. */
const ids = (b: Board): string[] => b.stats.slice(1).map((s) => `${s.id ?? '-'}:${s.pid ?? '-'}`)

/** I2: owners have a program identity, bound members never. */
function i2(b: Board): void {
  b.stats.forEach((s, i) => {
    if (i === 0) return
    if (s.bindIndex > 0) expect(s.pid, `stat ${i} is bound`).toBeUndefined()
  })
}

describe('core carries identities (pid audit)', () => {
  it('takeProgram / dropProgram', () => {
    const a = { ...board([{}]).stats[1]!, pid: 'pA' }
    const from = { ...a, pid: 'pB' }
    expect(takeProgram(a, from, '@x\r')).toMatchObject({ code: '@x\r', bindIndex: 0, pid: 'pB', id: 's1' })
    expect(takeProgram(a, { ...from, pid: undefined }, '@x\r').pid).toBeUndefined()
    expect(dropProgram(a)).not.toHaveProperty('pid')
    const none = dropProgram(a)
    expect(dropProgram(none)).toBe(none)
  })

  it('removeStat: the heir of a removed owner takes its program; a forward bind cleared to 0 starts a new one', () => {
    const b = board([{}, { bind: 1 }, { bind: 1 }])
    const r = removeStat(b, 1).board
    expect(ids(r)).toEqual(['s2:p1', 's3:-'])
    expect(r.stats[1]?.code).toBe('@o1\r')
    i2(r)
    // A forward bind to the removed stat (invalid; ZZT reads stale memory) is cleared: no program identity carried.
    const f = board([{ bind: 2 }, {}])
    const g = removeStat(f, 2).board
    expect(g.stats[1]).toMatchObject({ bindIndex: 0 })
    expect(g.stats[1]?.pid).toBeUndefined()
  })

  it('detachFromGroup: the heir takes the program', () => {
    const b = board([{}, { bind: 1 }, { bind: 1 }])
    const stats = b.stats.slice()
    expect(detachFromGroup(stats, 1)).toMatchObject({ heir: 2 })
    expect(stats[2]).toMatchObject({ pid: 'p1', bindIndex: 0 })
    expect(stats[3]).toMatchObject({ bindIndex: 2 })
    expect(stats[3]?.pid).toBeUndefined()
  })

  it('unbindStat: the group keeps the program, the detached stat starts a new one (owner or member)', () => {
    const b = board([{}, { bind: 1 }, { bind: 1 }])
    const owner = unbindStat(b, 1)
    expect(ids(owner)).toEqual(['s1:-', 's2:p1', 's3:-'])
    i2(owner)
    const member = unbindStat(b, 3)
    expect(ids(member)).toEqual(['s1:p1', 's2:-', 's3:-'])
    expect(member.stats[3]).toMatchObject({ bindIndex: 0, code: '@o1\r' })
  })

  it("bindStats: the group's owner takes the program of b's group; a's own program is discarded (its old group keeps its own)", () => {
    const b = board([{}, {}, { bind: 2 }])
    // Stat 2 owns p2 with member 3. Bind 2 to 1: 2's group passes p2 to 3; 2 joins p1.
    const r = bindStats(b, 2, 1)
    expect(ids(r)).toEqual(['s1:p1', 's2:-', 's3:p2'])
    i2(r)
    // Bind the lowest stat to a higher one: the program of b's group moves to the new lowest owner.
    const c = board([{}, {}])
    const s = bindStats(c, 1, 2)
    expect(ids(s)).toEqual(['s1:p2', 's2:-'])
    expect(s.stats[1]?.code).toBe('@o2\r')
    i2(s)
  })

  it('reorderStat: normalisation gives the program to the new lowest member; links renumbered by spread keep identities', () => {
    const b = board([{}, { bind: 1 }, {}])
    const r = reorderStat(b, 2, 1).board
    expect(ids(r)).toEqual(['s2:p1', 's1:-', 's3:p3'])
    expect(r.stats[1]).toMatchObject({ bindIndex: 0, code: '@o1\r' })
    i2(r)
    const back = reorderStat(r, 1, 2).board
    expect(ids(back)).toEqual(['s1:p1', 's2:-', 's3:p3'])
  })

  it('setStatCode: an owner keeps its program; an invalid (forward) bind starts a new one', () => {
    const b = board([{}, {}])
    expect(ids(setStatCode(b, 1, '@x\r'))).toEqual(['s1:p1', 's2:p2'])
    const f = board([{ bind: 2 }, {}])
    const r = setStatCode(f, 1, '@own\r')
    expect(r.stats[1]).toMatchObject({ code: '@own\r', bindIndex: 0, id: 's1' })
    expect(r.stats[1]?.pid).toBeUndefined()
  })

  it('field edits and moves keep identities and raw', () => {
    const raw = new Uint8Array(33).fill(7)
    const b0 = board([{}])
    const b = { ...b0, stats: b0.stats.map((s, i) => (i === 1 ? { ...s, raw } : s)) }
    const u = updateStat(b, 1, { p2: 1 })
    expect(u.stats[1]).toMatchObject({ id: 's1', pid: 'p1' })
    expect(u.stats[1]?.raw).toBe(raw)
    const m = moveStat(b, 1, 30, 20)
    expect(m.stats[1]).toMatchObject({ id: 's1', pid: 'p1', x: 30, y: 20 })
  })

  it('id-less input gives id-less output (core never invents identities)', () => {
    let b = createBoard('t')
    b = addStat(b, 10, 5, E.OBJECT, 0x0f, 3, { stepX: 0, stepY: 0, p1: 2, p2: 0, p3: 0, code: '@a\r' }).board
    b = addStat(b, 12, 5, E.OBJECT, 0x0f, 3, { stepX: 0, stepY: 0, p1: 2, p2: 0, p3: 0, code: '@b\r' }).board
    const all = [removeStat(b, 1).board, reorderStat(b, 2, 1).board, bindStats(b, 2, 1), unbindStat(bindStats(b, 2, 1), 1), eraseTile(b, 10, 5).board]
    for (const r of all) for (const s of r.stats) expect(s.id === undefined && s.pid === undefined).toBe(true)
  })
})

describe('copyRegion / pasteClip carry identities', () => {
  it("records id, and on each clip group head the pid of the program its group runs in the clip's source", () => {
    const b = board([{}, { bind: 1 }, {}])
    // The member (12,5) heads its clip group: it records its group's program (owner outside the clip, vf0-2).
    const clip = copyRegion(b, { x: 12, y: 5, w: 5, h: 1 })
    expect(clip.stats.map((s) => `${s.id}:${s.pid ?? '-'}`)).toEqual(['s2:p1', 's3:p3'])
    // With its owner in the clip, the owner heads the group: the member records nothing.
    const all = copyRegion(b, { x: 10, y: 5, w: 5, h: 1 })
    expect(all.stats.map((s) => `${s.id}:${s.pid ?? '-'}`)).toEqual(['s1:p1', 's2:-', 's3:p3'])
  })

  it('pasteClip writes them back; a pasted group owner gets its head’s program; a share-identical member never does', () => {
    const b = board([{}, { bind: 1 }])
    const clip = copyRegion(b, { x: 10, y: 5, w: 3, h: 1 })
    const lifted = deleteRegion(b, { x: 10, y: 5, w: 3, h: 1 }).board
    expect(lifted.stats).toHaveLength(1)
    const back = pasteClip(lifted, clip, 10, 8).board
    expect(ids(back)).toEqual(['s1:p1', 's2:-'])
    expect(back.stats[2]?.bindIndex).toBe(1)
    // Lift only the owner: removeStat passes p1 to its member; the stamped owner binds to it (share-identical).
    const own = copyRegion(b, { x: 10, y: 5, w: 1, h: 1 })
    const ownLifted = deleteRegion(b, { x: 10, y: 5, w: 1, h: 1 }).board
    expect(ids(ownLifted)).toEqual(['s2:p1'])
    const stamped = pasteClip(ownLifted, { ...own, stats: own.stats.map(({ pid: _p, ...s }) => s) }, 10, 8, { outsideBinds: 'share-identical' }).board
    expect(ids(stamped)).toEqual(['s2:p1', 's1:-'])
    expect(stamped.stats[2]?.bindIndex).toBe(1)
    // When the head of a clip group is not placed, the first placed member owns the group's program.
    const g = copyRegion(b, { x: 10, y: 5, w: 3, h: 1 })
    const player = { ...lifted.stats[0]!, x: 10, y: 8 }
    const blocked = pasteClip({ ...lifted, stats: [player] }, g, 10, 8).board
    expect(ids(blocked)).toEqual(['s2:p1'])
    expect(codeOwner(blocked.stats, 1)).toBe(1)
  })
})
