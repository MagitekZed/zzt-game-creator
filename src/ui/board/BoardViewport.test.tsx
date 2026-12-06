// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { E } from '../../core/elements'
import { EXIT_EAST, EXIT_NORTH, EXIT_SOUTH } from '../../core/model'
import { placeElement, setExit, setStatCode } from '../../core/ops'
import { rectSelection } from '../../state/slices/editor'
import { appStore } from '../../state/store'
import { pointerStore } from '../../state/slices/pointer'
import { tileAt, worldWithBoards } from '../../state/testUtils'
import { InputDispatcher, clearKeyLayers } from '../input'
import { entryFor } from '../palette/catalog'
import { paletteStore } from '../palette/paletteStore'
import { shellStore } from '../shell/shellStore'
import { selectTool } from '../tools/commands'
import { enterTextMode, typeCharCode } from '../tools/textMode'
import { addLinkedBoard } from './ExitChips'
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
  shellStore.getState().setFlyout(null)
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

  it('F-menu "More…" opens the palette as the left flyout when the dock can\'t be laid out (< 1280 px, ux-3, r5-8)', () => {
    expect(window.innerWidth).toBeLessThan(1280) // jsdom's 1024 px window: the shell's flyout layout
    shellStore.getState().setFlyout(null)
    try {
      mount()
      act(() => openElementMenu(1))
      act(() => {
        fireEvent.click(screen.getByRole('button', { name: /More…/ }))
      })
      expect(appStore.getState().view.layout.leftTab).toBe('elements')
      expect(shellStore.getState().flyout).toBe('left')
    } finally {
      shellStore.getState().setFlyout(null)
    }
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

  it('Find on board: Enter on an Element menu item only picks that filter, it does not step to a match (r4-10)', async () => {
    act(() => {
      appStore.getState().doc.apply('Gem', (w) => {
        const boards = w.boards.slice()
        boards[1] = placeElement(boards[1], 30, 15, E.GEM, 0x0b, { exactColor: true }).board
        return { ...w, boards }
      })
      appStore.getState().editor.setCursor(3, 3)
    })
    mount()
    act(() => openFindOnBoard())
    fireEvent.change(screen.getByLabelText('Object name'), { target: { value: 'guard' } })
    await waitFor(() => expect(screen.getByText(/1 match selected/)).toBeTruthy())
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Any element' }))
    })
    const menu = screen.getByRole('menu')
    act(() => {
      fireEvent.keyDown(menu, { key: 'g' }) // typeahead: Gem
    })
    act(() => {
      fireEvent.keyDown(menu, { key: 'Enter' })
    })
    expect(screen.getByRole('button', { name: 'Gem' })).toBeTruthy()
    expect(appStore.getState().editor.cursor).toEqual({ x: 3, y: 3 })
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
    // The palette's own wording (§9.1): the element's catalog note, not a generic (false) corruption warning (r5-4).
    expect(screen.getByText(`${entryFor(E.MESSAGE_TIMER)?.note} Place anyway?`)).toBeTruthy()
    expect(screen.getByText(/inert invisible wall/)).toBeTruthy()
    expect(screen.queryByText(/can corrupt ZZT/)).toBeNull()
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

  it('shows on a board added in this session and on the empty board it links from, until the first paint on each (ba-7)', async () => {
    mount()
    act(() => appStore.getState().editor.switchBoard(2, { via: 'list' }))
    expect(screen.getByTestId('EmptyBoardHint')).toBeTruthy()
    // Board › Add board to the south: an undoable change, a new empty board 3, and board 2 still empty with a south exit.
    act(() => addLinkedBoard(2, EXIT_SOUTH))
    expect(appStore.getState().history.past.length).toBeGreaterThan(0)
    expect(appStore.getState().editor.boardIndex).toBe(3)
    expect(screen.getByTestId('EmptyBoardHint').getAttribute('data-leaving')).toBeNull()
    act(() => appStore.getState().editor.switchBoard(2, { via: 'list' }))
    expect(appStore.getState().doc.world.boards[2].info.exits[EXIT_SOUTH]).toBe(3)
    expect(screen.getByTestId('EmptyBoardHint').getAttribute('data-leaving')).toBeNull()
    // The first paint on board 2 hides it there; undo brings the empty board back, not the hint.
    dropRow(E.GEM, 5, 5)
    await waitFor(() => expect(screen.queryByTestId('EmptyBoardHint')).toBeNull())
    act(() => appStore.getState().history.undo())
    expect(appStore.getState().editor.boardIndex).toBe(2)
    expect(tileAt(appStore.getState().doc.world, 2, 5, 5).element).toBe(E.EMPTY)
    expect(screen.queryByTestId('EmptyBoardHint')).toBeNull()
    // Board 3 was never painted.
    act(() => appStore.getState().editor.switchBoard(3, { via: 'list' }))
    expect(screen.getByTestId('EmptyBoardHint')).toBeTruthy()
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

  /** Fill with `element`, mouse modality, the pointer resting on cell (x, y) and the preview published. */
  function restFill(element: number, x: number, y: number): HTMLElement {
    boardUiStore.getState().setGeometry(GEOMETRY)
    const s = appStore.getState()
    s.editor.setTool('fill')
    s.editor.setElement(element)
    s.editor.setModality('mouse')
    const surface = screen.getByTestId('CanvasInputController')
    act(() => {
      fireEvent.pointerMove(surface, { clientX: (x - 1) * 8 + 4, clientY: (y - 1) * 14 + 7, buttons: 0, pointerType: 'mouse' })
      vi.advanceTimersByTime(FILL_PREVIEW_DELAY_MS + 10)
    })
    return surface
  }

  function settle(): void {
    act(() => {
      appStore.getState().editor.setTool('pencil')
      appStore.getState().editor.setToolOption('fillMode', 'zzt')
      appStore.getState().editor.setModality('keyboard')
      boardUiStore.getState().setGeometry(GEOMETRY)
    })
    vi.useRealTimers()
  }

  const preview = () => toolPreviewStore.getState().preview

  it('G toggling Fill\'s match mode with the pointer at rest recomputes the region and count (r5-2)', () => {
    vi.useFakeTimers()
    try {
      // Row 5: red Normal walls at x 2..10, green ones at x 11..20 (the border is Normal too).
      act(() => {
        appStore.getState().doc.apply('Walls', (w) => {
          const boards = w.boards.slice()
          let b = boards[1]
          for (let x = 2; x <= 10; x++) b = placeElement(b, x, 5, E.NORMAL, 0x0c, { exactColor: true }).board
          for (let x = 11; x <= 20; x++) b = placeElement(b, x, 5, E.NORMAL, 0x0a, { exactColor: true }).board
          boards[1] = b
          return { ...w, boards }
        })
      })
      mount()
      appStore.getState().editor.setToolOption('fillMode', 'zzt')
      restFill(E.SOLID, 5, 5)
      expect(preview()?.label).toBe('9 tiles')
      act(() => {
        selectTool(appStore.getState, 'fill')
        vi.advanceTimersByTime(FILL_PREVIEW_DELAY_MS + 10)
      })
      expect(appStore.getState().editor.toolOptions.fillMode).toBe('sameElement')
      expect(preview()?.label).toMatch(/tiles/)
      expect(preview()?.label).not.toBe('9 tiles')
      expect(preview()?.ghost?.length).toBeGreaterThan(19)
    } finally {
      settle()
    }
  })

  it('after a pan or zoom moves the board under a resting pointer, the hover and its replay use the cell under it now (r5-1)', () => {
    vi.useFakeTimers()
    try {
      mount()
      restFill(E.LION, 21, 13)
      expect(preview()?.labelAt).toEqual({ x: 21, y: 13 })
      // A wheel pan of 10 cells: the board moves left under the pointer, no pointer event.
      act(() => {
        boardUiStore.getState().setGeometry({ ...GEOMETRY, boardClientX: -80 })
        vi.advanceTimersByTime(FILL_PREVIEW_DELAY_MS + 10)
      })
      expect(pointerStore.getState().hover).toEqual({ x: 31, y: 13 })
      expect(preview()?.labelAt).toEqual({ x: 31, y: 13 })
      act(() => {
        appStore.getState().editor.switchBoard(2, { via: 'switcher' })
        vi.advanceTimersByTime(FILL_PREVIEW_DELAY_MS + 10)
      })
      expect(preview()?.labelAt).toEqual({ x: 31, y: 13 })
    } finally {
      settle()
    }
  })

  it('an arrow key (keyboard modality) hides the Fill hover preview; it does not come back stale on a board switch (ba-3)', () => {
    vi.useFakeTimers()
    try {
      mount()
      const vp = screen.getByTestId('BoardViewport')
      act(() => vp.focus())
      const surface = restFill(E.SOLID, 20, 12)
      expect(preview()?.label).toMatch(/tiles/)
      act(() => {
        fireEvent.keyDown(vp, { key: 'ArrowRight', code: 'ArrowRight' })
      })
      expect(appStore.getState().editor.modality).toBe('keyboard')
      expect(preview()?.label).toBeUndefined()
      act(() => {
        appStore.getState().editor.switchBoard(2, { via: 'switcher' })
        vi.advanceTimersByTime(FILL_PREVIEW_DELAY_MS + 10)
      })
      expect(preview()?.label).toBeUndefined()
      // A nudge under 4 px stays in keyboard modality and paints no hover preview either.
      act(() => {
        fireEvent.pointerMove(surface, { clientX: 19 * 8 + 6, clientY: 11 * 14 + 7, buttons: 0, pointerType: 'mouse' })
        fireEvent.pointerMove(surface, { clientX: 19 * 8 + 7, clientY: 11 * 14 + 8, buttons: 0, pointerType: 'mouse' })
        vi.advanceTimersByTime(FILL_PREVIEW_DELAY_MS + 10)
      })
      expect(appStore.getState().editor.modality).toBe('keyboard')
      expect(preview()?.label).toBeUndefined()
    } finally {
      settle()
    }
  })

  it('typing in Text mode with the mouse resting on the board keeps the 200 ms player-skip flash (§7.8, r5-3)', () => {
    vi.useFakeTimers()
    try {
      mount()
      boardUiStore.getState().setGeometry(GEOMETRY)
      const s = appStore.getState()
      s.editor.setTool('text')
      s.editor.setModality('mouse')
      const p = s.doc.world.boards[1].stats[0]
      act(() => {
        fireEvent.pointerMove(screen.getByTestId('CanvasInputController'), { clientX: 4 * 8 + 4, clientY: 4 * 14 + 7, buttons: 0, pointerType: 'mouse' })
      })
      act(() => {
        enterTextMode(appStore.getState, { x: p.x - 1, y: p.y })
      })
      act(() => {
        typeCharCode(appStore.getState, 65) // written left of the player
        typeCharCode(appStore.getState, 66) // the caret reaches the player: flash, skip
      })
      expect(preview()?.outline).toEqual({ x: p.x, y: p.y, w: 1, h: 1 })
      act(() => {
        vi.advanceTimersByTime(50)
        typeCharCode(appStore.getState, 67) // written right of the player
      })
      expect(preview()?.outline).toEqual({ x: p.x, y: p.y, w: 1, h: 1 })
      act(() => {
        vi.advanceTimersByTime(200)
      })
      expect(preview()?.outline).toBeUndefined()
    } finally {
      act(() => {
        if (appStore.getState().editor.mode === 'text') appStore.getState().editor.setMode('normal')
      })
      settle()
    }
  })
})

describe('hover card placement (§5.5)', () => {
  it('offsets +16/+20 and flips at the window edges', () => {
    expect(hoverCardPosition(100, 100, 260, 180, 1920, 1080)).toEqual({ left: 116, top: 120 })
    expect(hoverCardPosition(1800, 1000, 260, 180, 1920, 1080)).toEqual({ left: 1800 - 16 - 260, top: 1000 - 20 - 180 })
  })
})
