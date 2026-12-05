// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { EXIT_EAST, EXIT_NORTH } from '../../core/model'
import { placeElement, setExit, setStatCode } from '../../core/ops'
import { rectSelection } from '../../state/slices/editor'
import { appStore } from '../../state/store'
import { tileAt, worldWithBoards } from '../../state/testUtils'
import { InputDispatcher, clearKeyLayers } from '../input'
import { boardUiStore, openElementMenu, openFindOnBoard } from './boardUiStore'
import { BoardViewport } from './BoardViewport'
import { hoverCardPosition } from './HoverCard'

function load(exits = false): void {
  let w = worldWithBoards(3)
  if (exits) {
    const a = setExit(w, 1, EXIT_NORTH, 2, { reciprocal: true })
    if (a.ok) w = a.world
    const b = setExit(w, 1, EXIT_EAST, 2)
    if (b.ok) w = b.world
  }
  const boards = w.boards.slice()
  let b1 = placeElement(boards[1], 10, 5, E.OBJECT, 0x0f, { exactColor: true }).board
  b1 = setStatCode(b1, 1, '@guard\r:touch\rHello!\r')
  boards[1] = b1
  w = { ...w, boards, info: { ...w.info, currentBoard: 1 } }
  appStore.getState().doc.loadWorld(w, undefined, { fileName: null, mode: 'clean' })
  appStore.getState().editor.switchBoard(1, { via: 'load' })
}

function mount() {
  return render(
    <>
      <InputDispatcher />
      <BoardViewport />
    </>,
  )
}

beforeEach(() => {
  load()
  appStore.getState().editor.setModality('keyboard')
})

afterEach(() => {
  cleanup()
  clearKeyLayers()
  boardUiStore.setState({ elementMenu: null, findOpen: false, contextMenu: null, zoomAnchor: null })
  appStore.getState().view.clearHud()
})

describe('BoardViewport (jsdom)', () => {
  it('is the board scope and region with the §23 roles', () => {
    mount()
    const vp = screen.getByTestId('BoardViewport')
    expect(vp.getAttribute('data-scope')).toBe('board')
    expect(vp.getAttribute('data-region')).toBe('board')
    expect(vp.getAttribute('role')).toBe('application')
    expect(vp.getAttribute('aria-roledescription')).toBe('ZZT board')
    expect(vp.getAttribute('aria-label')).toBe('Board 1 · Board 1')
    expect(screen.getByText(/Arrow keys move\. Tab toggles drawing\./)).toBeTruthy()
    const canvas = screen.getByTestId('BoardCanvas') as HTMLCanvasElement
    const step = appStore.getState().view.zoomStep
    expect(canvas.width).toBe(480 * step)
    expect(canvas.height).toBe(350 * step)
    expect(screen.getByTestId('OverlayCanvas')).toBeTruthy()
  })

  it('shows the frame label with badges and renames the board inline', () => {
    mount()
    const label = screen.getByTestId('FrameLabel')
    expect(label.textContent).toContain('#1')
    expect(label.textContent).toContain('START')
    const button = screen.getByRole('button', { name: /Board 1, Board 1/ })
    fireEvent.doubleClick(button)
    const input = screen.getByRole('textbox', { name: 'Title of board 1' }) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'Dungeon entrance' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(appStore.getState().doc.world.boards[1].title).toBe('Dungeon entrance')
    // Esc cancels and never clears.
    fireEvent.doubleClick(screen.getByRole('button', { name: /Dungeon entrance/ }))
    const again = screen.getByRole('textbox', { name: 'Title of board 1' }) as HTMLInputElement
    fireEvent.change(again, { target: { value: '' } })
    fireEvent.keyDown(again, { key: 'Escape' })
    expect(appStore.getState().doc.world.boards[1].title).toBe('Dungeon entrance')
    appStore.getState().history.undo()
    expect(appStore.getState().doc.world.boards[1].title).toBe('Board 1')
  })

  it('shows exit chips; click follows, ⇄ makes a one-way exit two-way', () => {
    load(true)
    mount()
    const north = document.querySelector('[data-exit="north"]') as HTMLButtonElement
    expect(north.textContent).toContain('↑ 2 · Board 2')
    expect(north.getAttribute('data-state')).toBe('twoWay')
    const east = document.querySelector('[data-exit="east"]') as HTMLButtonElement
    expect(east.getAttribute('data-state')).toBe('oneWay')
    fireEvent.click(screen.getByRole('button', { name: 'Make exit east two-way' }))
    expect(appStore.getState().doc.world.boards[2].info.exits[2]).toBe(1)
    fireEvent.click(document.querySelector('[data-exit="north"]') as HTMLButtonElement)
    expect(appStore.getState().editor.boardIndex).toBe(2)
    // §5.6 board toast
    expect(screen.getByTestId('BoardToast').textContent).toBe('Board 2 · Board 2')
  })

  it('F-menu: a letter places the element at the cursor in keyboard modality and sets the brush', () => {
    mount()
    const vp = screen.getByTestId('BoardViewport')
    act(() => vp.focus())
    act(() => openElementMenu(2))
    expect(screen.getByRole('listbox', { name: 'Creatures menu' })).toBeTruthy()
    expect(screen.getByText('Lion')).toBeTruthy()
    // An unlisted key keeps the menu open.
    act(() => {
      fireEvent.keyDown(vp, { key: 'q', code: 'KeyQ' })
    })
    expect(boardUiStore.getState().elementMenu).not.toBeNull()
    // F3 switches menus in place.
    act(() => {
      fireEvent.keyDown(vp, { key: 'F3', code: 'F3' })
    })
    expect(screen.getByRole('listbox', { name: 'Terrain menu' })).toBeTruthy()
    act(() => {
      fireEvent.keyDown(vp, { key: 'F2', code: 'F2' })
    })
    appStore.getState().editor.setCursor(20, 20)
    act(() => {
      fireEvent.keyDown(vp, { key: 'l', code: 'KeyL' })
    })
    expect(boardUiStore.getState().elementMenu).toBeNull()
    expect(appStore.getState().editor.brush.element).toBe(E.LION)
    expect(tileAt(appStore.getState().doc.world, 1, 20, 20).element).toBe(E.LION)
  })

  it('F-menu in mouse modality only sets the brush; Esc closes', () => {
    mount()
    const vp = screen.getByTestId('BoardViewport')
    act(() => vp.focus())
    appStore.getState().editor.setModality('mouse')
    act(() => openElementMenu(3))
    act(() => {
      fireEvent.keyDown(vp, { key: 'w', code: 'KeyW' })
    })
    expect(appStore.getState().editor.brush.element).toBe(E.WATER)
    expect(appStore.getState().history.past.length).toBe(0)
    act(() => openElementMenu(1))
    act(() => {
      fireEvent.keyDown(vp, { key: 'Escape', code: 'Escape' })
    })
    expect(boardUiStore.getState().elementMenu).toBeNull()
  })

  it('Find on board selects the matches', async () => {
    mount()
    act(() => openFindOnBoard())
    const name = screen.getByLabelText('Object name') as HTMLInputElement
    fireEvent.change(name, { target: { value: 'guard' } })
    await waitFor(() => expect(appStore.getState().editor.selection?.count).toBe(1))
    expect(screen.getByText(/1 match selected/)).toBeTruthy()
    fireEvent.keyDown(name, { key: 'Enter' })
    expect(appStore.getState().editor.cursor).toEqual({ x: 10, y: 5 })
  })

  it('shows HUD messages at the cursor and the float pill', () => {
    mount()
    act(() => appStore.getState().view.showHud({ text: 'The player stays', kind: 'refusal' }))
    expect(screen.getByTestId('ToolHud').textContent).toContain('The player stays')
    act(() => {
      appStore.getState().editor.setSelection(rectSelection({ x: 2, y: 2 }, { x: 4, y: 3 }))
      appStore.getState().editor.liftFloat({ copy: true })
    })
    expect(screen.getByTestId('FloatHud').textContent).toContain('FLOAT 3×2')
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel floating tiles' }))
    })
    expect(appStore.getState().editor.float).toBeNull()
  })
})

describe('hover card placement (§5.5)', () => {
  it('offsets +16/+20 and flips at the window edges', () => {
    expect(hoverCardPosition(100, 100, 260, 180, 1920, 1080)).toEqual({ left: 116, top: 120 })
    expect(hoverCardPosition(1800, 1000, 260, 180, 1920, 1080)).toEqual({ left: 1800 - 16 - 260, top: 1000 - 20 - 180 })
  })
})
