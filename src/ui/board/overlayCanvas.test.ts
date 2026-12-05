import { describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { storeWith, withStat, withTile, worldWithBoards } from '../../state/testUtils'
import type { UiDiagnostic } from '../../state/types'
import { inspectedHere, overlayInputFor } from './OverlayCanvas'
import { problemMarkers } from './overlayModel'

const VIEW = { scale: 2, dpr: 1, margin: 32, cells: null, float: null, reducedMotion: false }

function diag(id: string, level: UiDiagnostic['level'], location: UiDiagnostic['location']): UiDiagnostic {
  return { id, rule: id, severity: 'error', level, title: id, message: id, explanation: '', location, fixes: [] } as unknown as UiDiagnostic
}

describe('OverlayCanvas input (§5.3 `O M`, §10.2)', () => {
  it('problem markers include code lint and world findings located on the board, not just byBoard', () => {
    let w = worldWithBoards(3)
    w = withTile(w, 1, 12, 7, E.OBJECT, 0x0f)
    w = withStat(w, 1, { x: 12, y: 7, code: '#end\r#foo\r' })
    const store = storeWith(w)
    store.getState().editor.switchBoard(1)
    const lint = diag('L30:1:1', 'error', { board: 1, stat: 1, x: 12, y: 7 })
    const world = diag('W-1', 'warning', { board: 1, x: 3, y: 3 })
    const elsewhere = diag('W-2', 'warning', { board: 2, x: 4, y: 4 })
    store.setState((s) => ({ validation: { ...s.validation, byBoard: { 1: [] }, oop: { '1:1': [lint] }, world: [world, elsewhere] } }))
    const input = overlayInputFor(store.getState(), VIEW)
    expect(input?.diagnostics.map((d) => d.id).sort()).toEqual(['L30:1:1', 'W-1'])
    const markers = problemMarkers(input!.diagnostics, input!.board, input!.ignored)
    expect(markers).toContainEqual({ x: 12, y: 7, level: 'error' })
    expect(markers).toContainEqual({ x: 3, y: 3, level: 'warning' })
  })

  it('passes the inspected cell only when it is on the shown board', () => {
    const store = storeWith(worldWithBoards(3))
    store.getState().editor.switchBoard(1)
    store.getState().editor.inspect({ boardIndex: 1, x: 5, y: 6 })
    expect(inspectedHere(store.getState())).toEqual({ x: 5, y: 6 })
    expect(overlayInputFor(store.getState(), VIEW)?.inspected).toEqual({ x: 5, y: 6 })
    store.getState().editor.inspect({ boardIndex: 2, x: 5, y: 6 })
    expect(inspectedHere(store.getState())).toBeNull()
  })
})
