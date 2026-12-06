// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EXIT_EAST } from '../../core/model'
import type { World } from '../../core/model'
import { setExit } from '../../core/ops'
import { appStore } from '../../state/store'
import { worldWithBoards } from '../../state/testUtils'
import type { UiDiagnostic } from '../../state/types'
import { BoardsTab, matchesFilter, dropTarget } from './BoardsTab'
import { boardTitleText } from './names'

function load(world: World): void {
  const s = appStore.getState()
  for (const d of s.view.dialogs) s.view.closeDialog(d.id)
  s.doc.loadWorld(world, undefined, { fileName: null, mode: 'clean' })
}

const get = () => appStore.getState()

function grid(): HTMLElement {
  return screen.getByRole('grid', { name: 'Boards' })
}

function key(k: string, opts: Partial<KeyboardEventInit> = {}) {
  fireEvent.keyDown(grid(), { key: k, ...opts })
}

beforeEach(() => load(worldWithBoards(4)))
afterEach(cleanup)

describe('BoardsTab', () => {
  it('lists every board with the title screen pinned and the n / 101 footer', () => {
    render(<BoardsTab />)
    const rows = within(grid()).getAllByRole('row')
    expect(rows).toHaveLength(4)
    expect(screen.getByText('Title screen', { selector: 'div' })).toBeTruthy()
    expect(within(rows[2]).getByText('Board 2')).toBeTruthy()
    expect(screen.getByText('4 / 101 boards')).toBeTruthy()
    expect(within(grid()).getAllByRole('gridcell')[1].getAttribute('aria-label')).toMatch(/^Board 1, Board 1, 0 stats/)
  })

  it('opens a board on click and marks it current', () => {
    render(<BoardsTab />)
    fireEvent.click(within(grid()).getAllByRole('row')[2])
    expect(get().editor.boardIndex).toBe(2)
    expect(within(grid()).getAllByRole('row')[2].getAttribute('aria-selected')).toBe('true')
  })

  it('moves the active row with arrows and opens it with Enter', () => {
    render(<BoardsTab />)
    act(() => grid().focus())
    key('ArrowDown')
    key('ArrowDown')
    expect(grid().getAttribute('aria-activedescendant')).toMatch(/cell-2$/)
    key('Enter')
    expect(get().editor.boardIndex).toBe(2)
    key('Home')
    expect(grid().getAttribute('aria-activedescendant')).toMatch(/cell-0$/)
  })

  it('renames inline with F2 and keeps Esc from clearing the title', () => {
    render(<BoardsTab />)
    act(() => grid().focus())
    key('ArrowDown')
    key('F2')
    const input = screen.getByRole('textbox', { name: 'Board title' })
    fireEvent.change(input, { target: { value: 'Crystal cave' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(boardTitleText(get().doc.world.boards[1])).toBe('Crystal cave')
    key('F2')
    const again = screen.getByRole('textbox', { name: 'Board title' })
    fireEvent.change(again, { target: { value: '' } })
    fireEvent.keyDown(again, { key: 'Escape' })
    expect(boardTitleText(get().doc.world.boards[1])).toBe('Crystal cave')
  })

  it('reorders with Alt+arrows, duplicates with Ctrl+D, inserts with Insert and asks before deleting', () => {
    let w = worldWithBoards(4)
    const r = setExit(w, 1, EXIT_EAST, 3, { reciprocal: true })
    if (r.ok) w = r.world
    load(w)
    render(<BoardsTab />)
    act(() => grid().focus())
    key('ArrowDown')
    key('ArrowDown', { altKey: true })
    expect(boardTitleText(get().doc.world.boards[2])).toBe('Board 1')
    expect(get().doc.world.boards[2].info.exits[EXIT_EAST]).toBe(3)
    key('d', { ctrlKey: true })
    expect(get().doc.world.boards).toHaveLength(5)
    expect(boardTitleText(get().doc.world.boards[3])).toBe('Board 1 (copy)')
    key('Insert')
    expect(get().doc.world.boards).toHaveLength(6)
    // The new board opens its inline rename.
    expect(screen.getByRole('textbox', { name: 'Board title' })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Board title' }), { key: 'Escape' })
    key('Delete')
    expect(get().view.dialogs.at(-1)?.kind).toBe('deleteBoard')
  })

  it('adds a board from the toolbar and filters by title or number', () => {
    render(<BoardsTab />)
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(get().doc.world.boards).toHaveLength(5)
    const input = screen.getByRole('textbox', { name: 'Board title' })
    fireEvent.change(input, { target: { value: 'Lake' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Filter boards' }), { target: { value: 'lake' } })
    expect(within(grid()).getAllByRole('row')).toHaveLength(1)
    fireEvent.change(screen.getByRole('textbox', { name: 'Filter boards' }), { target: { value: 'zzz' } })
    expect(screen.getByText("No board matches 'zzz'.")).toBeTruthy()
  })

  it('opens the board context menu with Shift+F10', () => {
    render(<BoardsTab />)
    act(() => grid().focus())
    key('ArrowDown')
    key('F10', { shiftKey: true })
    expect(screen.getByRole('menu')).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: /Set as starting board/ }))
    expect(get().doc.world.info.currentBoard).toBe(1)
  })
})

describe('BoardsTab problems and gestures', () => {
  const diag = (id: string, level: UiDiagnostic['level'], board: number): UiDiagnostic => ({
    id,
    rule: level === 'error' ? 'L30' : 'P-EXIT-2',
    severity: level === 'error' ? 'block' : 'warn',
    message: 'x',
    explanation: 'x',
    location: { board, stat: 1, x: 5, y: 5 },
    level,
    title: 'x',
    fixes: [],
  })

  it('the row dot counts code lint too: a board with a code error shows the error (xp-19)', () => {
    const prev = get().validation
    act(() =>
      appStore.setState((s) => ({
        validation: { ...s.validation, byBoard: { 1: [diag('v|P-EXIT-2|warn|1|-|-,-', 'warning', 1)] }, oop: { '1:1': [diag('o|L30|1|1|5,5|a', 'error', 1)] } },
      })),
    )
    render(<BoardsTab />)
    const row = within(grid()).getAllByRole('row')[1]
    expect(within(row).getByTitle('2 problems (worst: error)')).toBeTruthy()
    act(() => appStore.setState({ validation: prev }))
  })

  it('tidy-ups never make a dot or a count; a warning with two tidy-ups is "1 problem (worst: warning)" (r3-2)', () => {
    const prev = get().validation
    act(() =>
      appStore.setState((s) => ({
        validation: {
          ...s.validation,
          byBoard: {
            1: [diag('v|B-INFO-7|autofix|1|-|-,-', 'tidy', 1)],
            2: [diag('v|P-EXIT-2|warn|2|-|-,-', 'warning', 2), diag('v|S-PLR-5|autofix|2|-|-,-', 'tidy', 2), diag('v|B-INFO-7|autofix|2|-|-,-', 'tidy', 2)],
          },
          oop: {},
        },
      })),
    )
    render(<BoardsTab />)
    const rows = within(grid()).getAllByRole('row')
    expect(rows[1].textContent).not.toMatch(/undefined/)
    expect(within(rows[1]).queryByTitle(/problem/)).toBeNull()
    expect(within(rows[1]).getAllByRole('gridcell')[0].getAttribute('aria-label')).not.toMatch(/problem|undefined/)
    expect(within(rows[2]).getByTitle('1 problem (worst: warning)')).toBeTruthy()
    act(() => appStore.setState({ validation: prev }))
  })

  it('a row drag the browser cancels (pointercancel) moves nothing, even on a later release (q-7)', () => {
    render(<BoardsTab />)
    const rows = within(grid()).getAllByRole('row')
    fireEvent.pointerDown(rows[1], { button: 0, clientY: 10 })
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientY: 200 }))
      window.dispatchEvent(new Event('pointercancel'))
      window.dispatchEvent(new MouseEvent('pointerup', { clientY: 200 }))
    })
    expect(boardTitleText(get().doc.world.boards[1])).toBe('Board 1')
  })

  it("board 0's menu has 'Use another board as title screen…'; other boards' menus don't (ux-12)", () => {
    render(<BoardsTab />)
    act(() => grid().focus())
    key('F10', { shiftKey: true })
    expect(screen.getByRole('menuitem', { name: /Use another board as title screen/ })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    key('ArrowDown')
    key('F10', { shiftKey: true })
    expect(screen.queryByRole('menuitem', { name: /Use another board as title screen/ })).toBeNull()
  })
})

describe('BoardsTab helpers', () => {
  it('filters and computes drop targets', () => {
    expect(matchesFilter(12, 'Cave', '1')).toBe(true)
    expect(matchesFilter(3, 'Cave', 'cav')).toBe(true)
    expect(matchesFilter(3, 'Cave', 'lake')).toBe(false)
    expect(dropTarget(2, 5)).toBe(4)
    expect(dropTarget(5, 2)).toBe(2)
    expect(dropTarget(3, 0)).toBe(1)
  })
})
