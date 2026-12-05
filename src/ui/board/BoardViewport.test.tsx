// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { E } from '../../core/elements'
import { EXIT_EAST, EXIT_NORTH } from '../../core/model'
import { placeElement, setExit, setStatCode } from '../../core/ops'
import { rectSelection } from '../../state/slices/editor'
import { appStore } from '../../state/store'
import { tileAt, worldWithBoards } from '../../state/testUtils'
import { InputDispatcher, clearKeyLayers } from '../input'
import { paletteStore } from '../palette/paletteStore'
import { boardUiStore, openElementMenu, openFindOnBoard } from './boardUiStore'
import { BoardViewport } from './BoardViewport'
import { hoverCardPosition } from './HoverCard'
import { toolPreviewStore } from '../tools/types'
import { FILL_PREVIEW_DELAY_MS } from '../tools/tools/fill'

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
  boardUiStore.setState({ elementMenu: null, findOpen: false, contextMenu: null, dropConfirm: null, zoomAnchor: null })
  appStore.getState().view.clearHud()
  appStore.getState().prefs.set('experience', 'basic')
})

const GEOMETRY = { dpr: 1, step: 1, boardClientX: 0, boardClientY: 0, cellW: 8, cellH: 14, well: { x: 0, y: 0, width: 800, height: 600 } }

/** Drop a palette row (ELEMENT_DRAG_MIME) on board cell (x, y). */
function dropRow(element: number, x: number, y: number): void {
  boardUiStore.getState().setGeometry(GEOMETRY)
  const types = ['application/x-zgc-element']
  const dataTransfer = { types, getData: (t: string) => (t === types[0] ? String(element) : ''), dropEffect: 'none' }
  const surface = screen.getByTestId('CanvasInputController')
  // jsdom has no DragEvent: a MouseEvent named "drop" carries clientX/Y, plus a dataTransfer stand-in.
  const ev = new MouseEvent('drop', { bubbles: true, cancelable: true, clientX: (x - 1) * 8 + 4, clientY: (y - 1) * 14 + 7 })
  Object.defineProperty(ev, 'dataTransfer', { value: dataTransfer })
  act(() => {
    surface.dispatchEvent(ev)
  })
}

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

  it('honours an explicit Animate blink under reduced motion (§22: Still is only the default)', () => {
    document.documentElement.dataset.motion = 'reduced'
    try {
      appStore.getState().view.setOverlays({ blink: 'animate' })
      mount()
      expect(screen.getByTestId('BoardCanvas').getAttribute('data-blink')).toBe('animate')
      act(() => appStore.getState().view.setOverlays({ blink: 'still' }))
      expect(screen.getByTestId('BoardCanvas').getAttribute('data-blink')).toBe('still')
    } finally {
      delete document.documentElement.dataset.motion
      appStore.getState().view.setOverlays({ blink: 'animate' })
    }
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

  it('F-menu footer "More…" opens the palette on the menu\'s own category (§9.2)', () => {
    paletteStore.getState().setCategory('favourites')
    paletteStore.getState().setQuery('gem')
    appStore.getState().view.setLayout({ leftTab: 'boards', leftCollapsed: true })
    mount()
    act(() => openElementMenu(2))
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /More…/ }))
    })
    expect(boardUiStore.getState().elementMenu).toBeNull()
    expect(paletteStore.getState().category).toBe('creatures')
    expect(paletteStore.getState().query).toBe('')
    expect(appStore.getState().view.layout).toMatchObject({ leftTab: 'elements', leftCollapsed: false })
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

describe('palette drops on the canvas (§4.6, §9.1)', () => {
  it('places an ordinary element at the drop cell and makes it the brush', () => {
    mount()
    dropRow(E.GEM, 20, 8)
    expect(tileAt(appStore.getState().doc.world, 1, 20, 8).element).toBe(E.GEM)
    expect(appStore.getState().editor.brush).toMatchObject({ element: E.GEM, source: 'drop' })
    expect(appStore.getState().editor.cursor).toEqual({ x: 20, y: 8 })
  })

  it('refuses an Unsafe element outside Expert mode (HUD), leaving board and brush alone', () => {
    mount()
    const brush = appStore.getState().editor.brush
    dropRow(E.MONITOR, 20, 8)
    expect(tileAt(appStore.getState().doc.world, 1, 20, 8).element).toBe(E.EMPTY)
    expect(appStore.getState().history.past).toHaveLength(0)
    expect(appStore.getState().editor.brush).toBe(brush)
    expect(appStore.getState().view.hud).toMatchObject({ kind: 'refusal', text: 'Monitor can only be placed in Expert mode.' })
    expect(boardUiStore.getState().dropConfirm).toBeNull()
  })

  it('asks "Place anyway?" in Expert mode; Cancel places nothing, Place anyway places it', () => {
    appStore.getState().prefs.set('experience', 'expert')
    mount()
    dropRow(E.MESSAGE_TIMER, 20, 8)
    expect(screen.getByText('Message timer at a playfield position can corrupt ZZT. Place anyway?')).toBeTruthy()
    expect(tileAt(appStore.getState().doc.world, 1, 20, 8).element).toBe(E.EMPTY)
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    })
    expect(boardUiStore.getState().dropConfirm).toBeNull()
    expect(appStore.getState().history.past).toHaveLength(0)
    expect(appStore.getState().editor.brush.element).not.toBe(E.MESSAGE_TIMER)

    dropRow(E.MESSAGE_TIMER, 21, 8)
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Place anyway' }))
    })
    expect(tileAt(appStore.getState().doc.world, 1, 21, 8).element).toBe(E.MESSAGE_TIMER)
    expect(appStore.getState().editor.brush.element).toBe(E.MESSAGE_TIMER)
  })
})

describe('empty-board hint (§18.4)', () => {
  it('shows on an empty new board in the first sessions (whatever its exits), not under a populated board', () => {
    load(true) // board 1 holds an object; board 2 is a fresh board whose south exit leads back to 1
    mount()
    expect(screen.queryByTestId('EmptyBoardHint')).toBeNull()
    act(() => appStore.getState().editor.switchBoard(2, { via: 'list' }))
    expect(appStore.getState().doc.world.boards[2].info.exits[1]).toBe(1)
    expect(screen.getByTestId('EmptyBoardHint')).toBeTruthy()
  })

  it('fades out after the first paint, then unmounts', async () => {
    mount()
    act(() => appStore.getState().editor.switchBoard(2, { via: 'list' }))
    expect(screen.getByTestId('EmptyBoardHint').getAttribute('data-leaving')).toBeNull()
    act(() => {
      appStore.getState().editor.setCursor(5, 5)
      appStore.getState().editor.setElement(E.GEM, 'palette')
    })
    dropRow(E.GEM, 5, 5)
    expect(screen.getByTestId('EmptyBoardHint').getAttribute('data-leaving')).toBe('true')
    await waitFor(() => expect(screen.queryByTestId('EmptyBoardHint')).toBeNull())
  })
})

describe('tool hover preview follows the board shown (rg-8)', () => {
  it('a resting Fill preview is recomputed on a board switch, an edit and a brush change, without moving the mouse', () => {
    vi.useFakeTimers()
    try {
      mount()
      boardUiStore.getState().setGeometry(GEOMETRY)
      const s = appStore.getState()
      s.editor.setTool('fill')
      s.editor.setElement(E.SOLID)
      s.editor.setModality('mouse')
      const surface = screen.getByTestId('CanvasInputController')
      const label = (): string | undefined => toolPreviewStore.getState().preview?.label
      act(() => {
        fireEvent.pointerMove(surface, { clientX: 20 * 8 + 4, clientY: 12 * 14 + 7, buttons: 0, pointerType: 'mouse' })
        vi.advanceTimersByTime(FILL_PREVIEW_DELAY_MS + 10)
      })
      const onBoard1 = label()
      expect(onBoard1).toMatch(/tiles/)
      // Board 2 has no object: one tile more in the region.
      act(() => {
        appStore.getState().editor.switchBoard(2, { via: 'switcher' })
        vi.advanceTimersByTime(FILL_PREVIEW_DELAY_MS + 10)
      })
      const onBoard2 = label()
      expect(onBoard2).toMatch(/tiles/)
      expect(onBoard2).not.toBe(onBoard1)
      // An edit on the shown board (no pointer move): the region changes again.
      act(() => {
        appStore.getState().doc.apply('Place', (w) => {
          const boards = w.boards.slice()
          boards[2] = placeElement(boards[2], 30, 20, E.SOLID, 0x0e, { exactColor: true }).board
          return { ...w, boards }
        })
        vi.advanceTimersByTime(FILL_PREVIEW_DELAY_MS + 10)
      })
      expect(label()).not.toBe(onBoard2)
      // Back on board 1 with a stat brush: board 1's region, counted for the new brush.
      act(() => {
        appStore.getState().editor.switchBoard(1, { via: 'switcher' })
        appStore.getState().editor.setElement(E.LION)
        vi.advanceTimersByTime(FILL_PREVIEW_DELAY_MS + 10)
      })
      expect(label()).toMatch(/stats/)
      expect(label()?.startsWith(onBoard1 ?? '?')).toBe(true)
    } finally {
      act(() => {
        appStore.getState().editor.setTool('pencil')
        appStore.getState().editor.setModality('keyboard')
      })
      vi.useRealTimers()
    }
  })
})

describe('hover card placement (§5.5)', () => {
  it('offsets +16/+20 and flips at the window edges', () => {
    expect(hoverCardPosition(100, 100, 260, 180, 1920, 1080)).toEqual({ left: 116, top: 120 })
    expect(hoverCardPosition(1800, 1000, 260, 180, 1920, 1080)).toEqual({ left: 1800 - 16 - 260, top: 1000 - 20 - 180 })
  })
})
