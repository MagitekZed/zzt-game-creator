import { describe, expect, it } from 'vitest'
import { storeWith, worldWithBoards } from '../../state/testUtils'
import type { UiDiagnostic, UiLevel } from '../../state/types'
import { LEVEL_NAMES, problemSummary, problemText, selectBoardProblemMap, selectBoardProblems } from './problems'

const diag = (id: string, level: UiLevel, board: number): UiDiagnostic => ({
  id,
  rule: 'X',
  severity: 'warn',
  message: 'x',
  explanation: 'x',
  location: { board, x: 5, y: 5 },
  level,
  title: 'x',
  fixes: [],
})

describe('board problem dots (r3-2)', () => {
  it('count blockers, errors and warnings only; tidy-ups, info and style never make a dot', () => {
    expect(problemSummary([diag('a', 'tidy', 1), diag('b', 'info', 1), diag('c', 'style', 1)], [])).toBeNull()
    expect(problemSummary([diag('a', 'tidy', 1), diag('b', 'warning', 1), diag('c', 'tidy', 1)], [])).toEqual({ level: 'warning', count: 1 })
    expect(problemSummary([diag('a', 'warning', 1), diag('b', 'blocker', 1)], ['b'])).toEqual({ level: 'warning', count: 1 })
  })

  it('never reads "worst: undefined", whatever level it is given', () => {
    for (const level of Object.keys(LEVEL_NAMES) as UiLevel[]) expect(problemText({ level, count: 2 })).not.toMatch(/undefined/)
    expect(problemText({ level: 'error', count: 1 })).toBe('1 problem (worst: error)')
  })

  it('selectors skip tidy-only boards and are stable until the findings change', () => {
    const store = storeWith(worldWithBoards(3))
    store.setState((s) => ({
      validation: {
        ...s.validation,
        byBoard: { 1: [diag('t1', 'tidy', 1)], 2: [diag('w2', 'warning', 2), diag('t2', 'tidy', 2)] },
        oop: {},
      },
    }))
    const s = store.getState()
    expect(selectBoardProblems(s, 1)).toBeNull()
    expect(selectBoardProblems(s, 2)).toEqual({ level: 'warning', count: 1 })
    expect(selectBoardProblems(s, 2)).toBe(selectBoardProblems(store.getState(), 2))
    const map = selectBoardProblemMap(s)
    expect(map).toEqual({ 2: { level: 'warning', count: 1 } })
    expect(selectBoardProblemMap(store.getState())).toBe(map)
  })
})
