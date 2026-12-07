import { describe, expect, it } from 'vitest'
import type { Board } from '../model'
import { E } from '../elements'
import { boardPrograms, openingBindTarget, resolveSend, resolveSendAfterBinds } from './context'
import { boardWith, prog } from './testWorld'
import type { TestStat } from './testWorld'

const RELAY = prog('@relay', '#send others:pulse', '#end', ':pulse', '#end')

function programsOf(stats: readonly TestStat[], edit?: (b: Board) => Board): ReturnType<typeof boardPrograms> {
  const board = boardWith(stats)
  return boardPrograms(edit ? edit(board) : board)
}

describe('openingBindTarget (#bind as the first instruction, OOP.PAS:791-799)', () => {
  it('finds the first stat with the name when #bind is the first instruction before any label', () => {
    for (const code of [prog('#bind relay'), prog('@stub', '#bind relay'), prog("'note", '', 'Text first', '#bind relay')]) {
      expect(openingBindTarget(programsOf([{ code: RELAY }, { code }]), 2), JSON.stringify(code)).toBe(1)
    }
  })
  it('is -1 when the bind may not run first or binds to nothing new', () => {
    const notFirst = [prog('@stub', ':touch', '#bind relay'), prog('#end', '#bind relay'), prog('/n', '#bind relay'), prog('#if x bind relay'), prog('#bind nobody'), prog('@stub', '#end')]
    for (const code of notFirst) expect(openingBindTarget(programsOf([{ code: RELAY }, { code }]), 2), JSON.stringify(code)).toBe(-1)
    // Binding to itself (L61) is not followed.
    expect(openingBindTarget(programsOf([{ code: prog('@relay', '#bind relay') }, { code: RELAY }]), 1)).toBe(-1)
    // Cycle 0 never ticks (GAME.PAS:1572); a scroll is not an object; a halted or advanced DataPos skips the bind.
    expect(openingBindTarget(programsOf([{ code: RELAY }, { code: prog('#bind relay'), cycle: 0 }]), 2)).toBe(-1)
    // Any other Cycle ticks: `mod` keeps the sign of the (non-negative) dividend, so -2 ticks like 2.
    expect(openingBindTarget(programsOf([{ code: RELAY }, { code: prog('#bind relay'), cycle: -2 }]), 2)).toBe(1)
    expect(openingBindTarget(programsOf([{ code: RELAY }, { code: prog('#bind relay'), element: E.SCROLL }]), 2)).toBe(-1)
    for (const dataPos of [-1, 3]) {
      const ps = programsOf([{ code: RELAY }, { code: prog('#bind relay') }], (b) => ({ ...b, stats: b.stats.map((s, i) => (i === 2 ? { ...s, dataPos } : s)) }))
      expect(openingBindTarget(ps, 2), `DataPos ${dataPos}`).toBe(-1)
    }
  })
})

describe('resolveSendAfterBinds', () => {
  it('gives a stat that opens with #bind the bound labels, with positions in the bound code', () => {
    const ps = programsOf([{ code: RELAY }, { code: prog('#bind relay') }])
    expect(resolveSend(ps, 1, 'OTHERS:PULSE').recipients).toEqual([])
    const r = resolveSendAfterBinds(ps, 1, 'OTHERS:PULSE')
    expect(r.visited).toEqual([2])
    expect(r.recipients).toEqual([{ statIndex: 2, position: RELAY.indexOf('\r:pulse'), boundTo: 1 }])
  })
  it('reaches bound labels by name only under the bound code\'s name', () => {
    const ps = programsOf([{ code: prog('@me', '#end') }, { code: RELAY }, { code: prog('@stub', '#bind relay') }])
    expect(resolveSendAfterBinds(ps, 1, 'STUB:PULSE').recipients).toEqual([])
    expect(resolveSendAfterBinds(ps, 1, 'ALL:PULSE').recipients.map((x) => x.statIndex)).toEqual([2, 3])
  })
  it('leaves untargeted sends, RESTART and stats with the label of their own unchanged', () => {
    const ps = programsOf([{ code: RELAY }, { code: prog('#bind relay', ':pulse') }])
    for (const word of ['PULSE', 'OTHERS:RESTART', 'OTHERS:PULSE']) expect(resolveSendAfterBinds(ps, 1, word)).toEqual(resolveSend(ps, 1, word))
  })
})
