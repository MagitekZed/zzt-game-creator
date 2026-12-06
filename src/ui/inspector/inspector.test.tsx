// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { World } from '../../core/model'
import { EXIT_EAST, EXIT_NORTH, EXIT_SOUTH, EXIT_WEST, resolveCode, tileIndex } from '../../core/model'
import { E } from '../../core/elements'
import { bindStats, eraseTile, placeElement, setStatCode, setTileRaw } from '../../core/ops'
import { appStore } from '../../state/store'
import type { UiDiagnostic } from '../../state/types'
import { ParamSlider } from './widgets/ParamSlider'
import { DirectionPad } from './widgets/DirectionPad'
import { BoardList } from './widgets/BoardPicker'
import { ColourField } from './widgets/ColourField'
import { ExitCompass } from './board/ExitCompass'
import { TileInspector } from './tile/TileInspector'
import { BoardInfoPanel } from './board/BoardInfoPanel'
import { StatsList } from './stats/StatsList'
import { RightDock } from './RightDock'
import { PassageDestinationPopover } from './prompt/PassageDestinationPopover'
import { mapBoard } from './logic/worldEdit'
import { textToCode } from '../code/codeText'
import { CODE_TEMPLATES } from '../code/templates'
import { makeWorld, place, resetStore } from './testUtils'
import { HUD_EDIT_LOCKED } from '../../state/selectors'
import shared from './Inspector.module.css'

// RightDock renders the Code panel through its lazy chunk wrapper (q-2).
vi.mock('../code/LazyCodePanel', () => ({
  LazyCodePanel: () => <div data-testid="CodePanel">code</div>,
  preloadCodePanel: () => Promise.resolve(),
}))
vi.mock('../palette', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  CP437Picker: (p: { onPick: (c: number) => void }) => (
    <button type="button" onClick={() => p.onPick(65)}>
      pick A
    </button>
  ),
}))

const get = () => appStore.getState()

beforeEach(() => resetStore())
afterEach(cleanup)

function inspect(boardIndex: number, x: number, y: number, statIndex?: number): void {
  act(() => {
    if (get().editor.boardIndex !== boardIndex) get().editor.switchBoard(boardIndex)
    get().editor.inspect({ boardIndex, x, y, ...(statIndex !== undefined ? { statIndex } : {}) })
  })
}

describe('ParamSlider (UI-SPEC §10.2)', () => {
  it('stores 0–8 labelled 1–9 with ZZT keys', () => {
    const onChange = vi.fn()
    const { rerender } = render(<ParamSlider label="Intelligence" value={4} onChange={onChange} ends={['Slow', 'Fast']} />)
    const s = screen.getByRole('slider', { name: 'Intelligence' })
    expect(s.getAttribute('aria-valuenow')).toBe('5')
    expect(screen.getByText('5 / 9')).toBeTruthy()
    fireEvent.keyDown(s, { key: '7', code: 'Digit7' })
    expect(onChange).toHaveBeenLastCalledWith(6)
    fireEvent.keyDown(s, { key: 'ArrowRight' })
    expect(onChange).toHaveBeenLastCalledWith(5)
    fireEvent.keyDown(s, { key: 'Home' })
    expect(onChange).toHaveBeenLastCalledWith(0)
    fireEvent.keyDown(s, { key: 'End' })
    expect(onChange).toHaveBeenLastCalledWith(8)
    rerender(<ParamSlider label="Intelligence" value={12} onChange={onChange} warning="Bear sensitivity ≥ 9: never moves" />)
    expect(screen.getByText('Custom: 12')).toBeTruthy()
    expect(screen.getByText('Bear sensitivity ≥ 9: never moves')).toBeTruthy()
  })
})

describe('DirectionPad', () => {
  it('chooses directions with the arrow keys; idle only when allowed', () => {
    const onChange = vi.fn()
    const { rerender } = render(<DirectionPad label="Pushes" stepX={1} stepY={0} onChange={onChange} meaning="Pushes east." />)
    expect(screen.getByRole('radio', { name: 'East' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.queryByRole('radio', { name: 'Idle' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('radio', { name: 'East' }), { key: 'ArrowUp' })
    expect(onChange).toHaveBeenLastCalledWith({ stepX: 0, stepY: -1 })
    rerender(<DirectionPad label="Walk" stepX={0} stepY={0} allowIdle onChange={onChange} />)
    expect(screen.getByRole('radio', { name: 'Idle' }).getAttribute('aria-checked')).toBe('true')
  })
})

describe('BoardList', () => {
  it('matches indices first when typing digits; Enter picks; Esc never clears', () => {
    resetStore(makeWorld(12))
    const onPick = vi.fn()
    const onCancel = vi.fn()
    render(<BoardList value={3} mode="passage" onPick={onPick} onCancel={onCancel} />)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: '1' } })
    const opts = screen.getAllByRole('option')
    expect(opts[0].textContent).toContain('1 · Board 1')
    expect(opts[1].textContent).toContain('10 · Board 10')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onPick).toHaveBeenCalledWith(10)
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onPick).toHaveBeenCalledTimes(1)
  })

  it('exit lists start with None; passages list the title screen with a warning', () => {
    const onPick = vi.fn()
    const { unmount } = render(<BoardList value={0} mode="exit" onPick={onPick} />)
    const first = screen.getAllByRole('option')[0]
    expect(first.textContent).toContain('None')
    fireEvent.click(first)
    expect(onPick).toHaveBeenCalledWith(0)
    unmount()
    render(<BoardList value={1} mode="passage" onPick={onPick} />)
    expect(screen.getAllByRole('option')[0].textContent).toContain('0 · Title screen')
    expect(screen.getByLabelText('Warning: the title screen')).toBeTruthy()
  })
})

describe('TileInspector (§10.1)', () => {
  it('shows the empty state', () => {
    render(<TileInspector />)
    expect(screen.getByText(/Ctrl\+click a tile, or press Enter at the cursor/)).toBeTruthy()
  })

  it('edits a Lion through doc.apply and remembers the template', () => {
    const { world, stat } = place(makeWorld(2), 1, 5, 5, E.LION, 0x0c, { p1: 4 })
    resetStore(world)
    inspect(1, 5, 5)
    render(<TileInspector />)
    expect(screen.getByRole('heading', { name: 'Lion' })).toBeTruthy()
    const slider = screen.getByRole('slider', { name: 'Intelligence' })
    fireEvent.keyDown(slider, { key: '9', code: 'Digit9' })
    expect(get().doc.world.boards[1].stats[stat].p1).toBe(8)
    expect(get().doc.meta.elementTemplates[E.LION]?.p1).toBe(8)
    fireEvent.keyDown(slider, { key: 'ArrowLeft' })
    expect(get().doc.world.boards[1].stats[stat].p1).toBe(7)
    // Consecutive slider changes coalesce into one history entry.
    expect(get().history.past.length).toBe(1)
    act(() => get().history.undo())
    expect(get().doc.world.boards[1].stats[stat].p1).toBe(4)
  })

  it('shows problems from the validator with a Fix', () => {
    const { world, stat } = place(makeWorld(2), 1, 5, 5, E.TRANSPORTER, 0x0f, { cycle: 0 })
    resetStore(world)
    inspect(1, 5, 5)
    render(<TileInspector />)
    const strip = screen.getByRole('list', { name: 'Problems with this tile' })
    expect(within(strip).getByText(/has cycle 0/)).toBeTruthy()
    fireEvent.click(within(strip).getByRole('button', { name: 'Use default speed' }))
    expect(get().doc.world.boards[1].stats[stat].cycle).toBe(2)
  })

  it('changes a statless tile in place and adds a missing stat', () => {
    let world: World = place(makeWorld(2), 1, 5, 5, E.SOLID, 0x0e).world
    world = mapBoard(world, 1, (b) => setTileRaw(b, 7, 7, E.LION, 0x0c))
    resetStore(world)
    inspect(1, 5, 5)
    const { unmount } = render(<TileInspector />)
    const select = screen.getByRole('combobox', { name: 'Element' })
    fireEvent.change(select, { target: { value: String(E.WATER) } })
    expect(get().doc.world.boards[1].elements[tileIndex(5, 5)]).toBe(E.WATER)
    unmount()
    inspect(1, 7, 7)
    render(<TileInspector />)
    expect(screen.getByText(/This Lion has no data/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add default stat' }))
    expect(get().doc.world.boards[1].stats.some((s) => s.x === 7 && s.y === 7)).toBe(true)
  })

  it('passages: destination, arrival and matching passage', () => {
    const { world, stat } = place(makeWorld(3), 1, 10, 5, E.PASSAGE, 0x5f, { p3: 2 })
    resetStore(world)
    inspect(1, 10, 5)
    render(<TileInspector />)
    expect(screen.getByRole('button', { name: /Leads to: board 2/ })).toBeTruthy()
    expect(screen.getByText(/No matching passage/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add matching passage' }))
    expect(get().doc.world.boards[2].elements[tileIndex(10, 5)]).toBe(E.PASSAGE)
    expect(screen.getByText(/Player arrives at the purple passage at \(10, 5\)/)).toBeTruthy()
    expect(get().view.toasts.at(-1)?.message).toMatch(/Added a matching passage on board 2/)
    expect(stat).toBeGreaterThan(0)
  })

  it('objects: character, program summary and Edit program', () => {
    let { world, stat } = place(makeWorld(2), 1, 6, 6, E.OBJECT, 0x0f, { p1: 2 })
    world = mapBoard(world, 1, (b) => setStatCode(b, stat, '@my door\r:touch\r"Hello\r'))
    resetStore(world)
    inspect(1, 6, 6)
    render(<TileInspector />)
    expect(screen.getByText('@my')).toBeTruthy()
    expect(screen.getByText(/ZZT reads “MY”/)).toBeTruthy()
    expect(screen.getByText(/3 lines/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Character: Char 2/ }))
    fireEvent.click(screen.getByRole('button', { name: 'pick A' }))
    expect(get().doc.world.boards[1].stats[stat].p1).toBe(65)
    fireEvent.click(screen.getByRole('button', { name: /Edit program/ }))
    expect(get().code.panelOpen).toBe(true)
    expect(get().code.buffers[0]).toMatchObject({ boardIndex: 1, statIndex: stat })
  })

  it('player: speed locked at 1 and Move player… arms the one-shot pointer', () => {
    act(() => get().editor.switchBoard(1))
    inspect(1, 30, 12)
    render(<TileInspector />)
    expect(screen.getByText("The player's speed is always 1.")).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Move player…' }))
    expect(get().editor.brush.element).toBe(E.PLAYER)
    expect(get().editor.tool).toBe('pencil')
  })

  it('summarises a multi-cell selection', async () => {
    let world = place(makeWorld(2), 1, 5, 5, E.LION, 0x0c, { p1: 4 }).world
    world = place(world, 1, 6, 5, E.LION, 0x0c, { p1: 6 }).world
    resetStore(world)
    const { rectSelection } = await import('../../state/slices/editor')
    act(() => {
      get().editor.switchBoard(1)
      get().editor.setSelection(rectSelection({ x: 4, y: 4 }, { x: 7, y: 6 }))
    })
    render(<TileInspector />)
    expect(screen.getByText(/2 stats \(2 Lion\)/)).toBeTruthy()
    const shared = screen.getByRole('slider', { name: 'Intelligence' })
    expect(shared.getAttribute('aria-valuetext')).toBe('Mixed values')
    fireEvent.keyDown(shared, { key: '9', code: 'Digit9' })
    expect(get().doc.world.boards[1].stats.slice(1).map((s) => s.p1)).toEqual([8, 8])
    expect(get().history.past.length).toBe(1)
  })
})

describe('Placement prompts (§10.4)', () => {
  function startPrompt(element: number, x = 5, y = 5): void {
    act(() => {
      const s = get()
      s.editor.switchBoard(1)
      s.doc.begin(`Place ${element}`)
      s.doc.update((w) => mapBoard(w, 1, (b) => placeElement(b, x, y, element, 0x0c, { exactColor: true }).board))
      s.editor.startPrompt({ boardIndex: 1, x, y })
    })
  }

  it('Always mode: banner, focused field, Enter walks the fields and commits once', () => {
    act(() => get().prefs.set('placementPrompts', 'always'))
    render(<TileInspector />)
    startPrompt(E.TIGER)
    expect(screen.getByText(/Placing Tiger/)).toBeTruthy()
    const intel = screen.getByRole('slider', { name: 'Intelligence' })
    expect(document.activeElement).toBe(intel)
    fireEvent.keyDown(intel, { key: '3', code: 'Digit3' })
    fireEvent.keyDown(intel, { key: 'Enter' })
    expect(get().editor.placementPrompt?.step).toBe(1)
    const rate = screen.getByRole('slider', { name: 'Firing rate' })
    expect(document.activeElement).toBe(rate)
    fireEvent.keyDown(rate, { key: 'Enter' })
    fireEvent.keyDown(document.activeElement as Element, { key: 'Enter' })
    expect(get().editor.placementPrompt).toBeNull()
    const stats = get().doc.world.boards[1].stats
    expect(stats[stats.length - 1].p1).toBe(2)
    expect(get().history.past.length).toBe(1)
  })

  it('Esc (cancelPrompt) removes the placed stat without history', () => {
    act(() => get().prefs.set('placementPrompts', 'always'))
    render(<TileInspector />)
    startPrompt(E.LION)
    act(() => get().editor.cancelPrompt())
    expect(get().doc.world.boards[1].elements[tileIndex(5, 5)]).toBe(E.EMPTY)
    expect(get().history.past.length).toBe(0)
  })

  it('Essentials: the passage popover sets the destination and adds a matching passage', () => {
    resetStore(makeWorld(3))
    render(<PassageDestinationPopover />)
    startPrompt(E.PASSAGE, 12, 8)
    const dialog = screen.getByRole('dialog', { name: 'Where does this passage lead?' })
    const option = within(dialog)
      .getAllByRole('option')
      .find((o) => o.textContent?.includes('2 · Board 2'))
    expect(option).toBeTruthy()
    fireEvent.click(option as Element)
    expect(get().editor.placementPrompt).toBeNull()
    const b1 = get().doc.world.boards[1]
    expect(b1.stats.find((s) => s.x === 12 && s.y === 8)?.p3).toBe(2)
    expect(get().doc.world.boards[2].elements[tileIndex(12, 8)]).toBe(E.PASSAGE)
    expect(get().history.past.length).toBe(1)
  })
})

describe('BoardInfoPanel (§10.3)', () => {
  it('edits darkness, time limit and adds a linked board with a doorway', () => {
    act(() => get().editor.switchBoard(1))
    render(<BoardInfoPanel />)
    fireEvent.click(screen.getByRole('switch', { name: 'Dark room' }))
    expect(get().doc.world.boards[1].info.isDark).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: 'New board to the east' }))
    const w = get().doc.world
    expect(w.boards.length).toBe(4)
    expect(w.boards[1].info.exits[EXIT_EAST]).toBe(3)
    expect(w.boards[3].info.exits[EXIT_WEST]).toBe(1)
    expect(w.boards[1].elements[tileIndex(60, 13)]).toBe(E.EMPTY)
    const time = screen.getByRole('spinbutton', { name: 'Time limit' })
    fireEvent.change(time, { target: { value: '90' } })
    fireEvent.keyDown(time, { key: 'Enter' })
    expect(get().doc.world.boards[1].info.timeLimitSec).toBe(90)
    expect(screen.getByText(/At 10 s left ZZT warns/)).toBeTruthy()
  })

  it('edits the title with a counter', () => {
    act(() => get().editor.switchBoard(1))
    render(<BoardInfoPanel />)
    const title = screen.getByRole('textbox', { name: 'Title' })
    fireEvent.change(title, { target: { value: 'Dungeon entrance' } })
    expect(get().doc.world.boards[1].title).toBe('Dungeon entrance')
    expect(screen.getByText('16 / 50')).toBeTruthy()
  })

  it("the Size caption follows the engine: ZZT loads a big board and overruns IoTmpBuf later (r4-13, ba-6)", () => {
    act(() => get().editor.switchBoard(1))
    render(<BoardInfoPanel />)
    // WorldLoad (GAME.PAS) reads any BoardLen; BoardClose writes into the 20,000-byte IoTmpBuf.
    expect(screen.queryByText(/refuses to load/)).toBeNull()
    expect(screen.getByText(/ZZT loads a bigger one, but overruns its 20,000-byte buffer the first time it leaves or saves that board/)).toBeTruthy()
  })
})

describe('StatsList (§10.5)', () => {
  it('lists stats, filters, inspects on click and deletes with Del', () => {
    let world = place(makeWorld(2), 1, 5, 5, E.LION, 0x0c).world
    world = place(world, 1, 9, 3, E.BEAR, 0x06).world
    resetStore(world)
    act(() => get().editor.switchBoard(1))
    render(<StatsList />)
    const grid = screen.getByRole('grid')
    expect(within(grid).getAllByRole('row')).toHaveLength(4) // header + player + 2
    fireEvent.change(screen.getByRole('textbox', { name: 'Filter stats' }), { target: { value: 'bear' } })
    expect(within(grid).getAllByRole('row')).toHaveLength(2)
    fireEvent.change(screen.getByRole('textbox', { name: 'Filter stats' }), { target: { value: '' } })
    const lionRow = within(grid).getByText('Lion').closest('[role="row"]') as HTMLElement
    fireEvent.click(lionRow)
    expect(get().editor.inspected).toMatchObject({ boardIndex: 1, x: 5, y: 5, statIndex: 1 })
    fireEvent.keyDown(grid, { key: 'Delete' })
    expect(get().doc.world.boards[1].stats.length).toBe(2)
    expect(get().doc.world.boards[1].elements[tileIndex(5, 5)]).toBe(E.EMPTY)
  })

  it('Expert Alt+↑/↓ moves a stat in the real stat order (one undo step, never stat 0); Basic ignores it (ux-9, ba-3)', () => {
    let world = place(makeWorld(2), 1, 5, 5, E.LION, 0x0c).world
    world = place(world, 1, 9, 3, E.BEAR, 0x06).world
    resetStore(world)
    act(() => get().editor.switchBoard(1))
    render(<StatsList />)
    const grid = screen.getByRole('grid')
    const order = () => get().doc.world.boards[1].stats.map((s) => `${s.x},${s.y}`)
    const bearRow = within(grid).getByText('Bear').closest('[role="row"]') as HTMLElement
    fireEvent.click(bearRow)
    // Basic: nothing moves.
    fireEvent.keyDown(grid, { key: 'ArrowUp', altKey: true })
    expect(order().slice(1)).toEqual(['5,5', '9,3'])
    act(() => get().prefs.set('experience', 'expert'))
    fireEvent.click(within(grid).getByText('Bear').closest('[role="row"]') as HTMLElement)
    fireEvent.keyDown(grid, { key: 'ArrowUp', altKey: true })
    expect(order().slice(1)).toEqual(['9,3', '5,5'])
    expect(get().editor.inspected).toMatchObject({ boardIndex: 1, x: 9, y: 3, statIndex: 1 })
    expect(get().history.past.at(-1)?.label).toBe('Move stat #2 up')
    // Stat 1 can't move above the player (stat 0).
    fireEvent.keyDown(grid, { key: 'ArrowUp', altKey: true })
    expect(order().slice(1)).toEqual(['9,3', '5,5'])
    act(() => {
      get().history.undo()
    })
    expect(order().slice(1)).toEqual(['5,5', '9,3'])
  })

  it("the Tile tab's ⋯ stat-order items name no Alt+↑/↓ keys: those work only in the Stats list (r4-12)", () => {
    let world = place(makeWorld(2), 1, 5, 5, E.LION, 0x0c).world
    world = place(world, 1, 9, 3, E.BEAR, 0x06).world
    resetStore(world)
    act(() => get().prefs.set('experience', 'expert'))
    inspect(1, 9, 3, 2)
    render(<TileInspector />)
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    for (const name of ['Move up in stat order', 'Move down in stat order']) {
      const item = screen.getByRole('menuitem', { name: new RegExp(`^${name}`) })
      expect(item.textContent).not.toMatch(/Alt/)
      expect(item.getAttribute('aria-keyshortcuts')).toBeNull()
    }
    fireEvent.click(screen.getByRole('menuitem', { name: /^Move up in stat order/ }))
    expect(get().doc.world.boards[1].stats.map((s) => `${s.x},${s.y}`).slice(1)).toEqual(['9,3', '5,5'])
  })

  it('undo/redo of a stat move keeps the active row and the inspection on the moved stat (bb-7)', () => {
    let world = place(makeWorld(2), 1, 5, 5, E.LION, 0x0c).world
    world = place(world, 1, 9, 3, E.BEAR, 0x06).world
    world = place(world, 1, 12, 4, E.TIGER, 0x0b).world
    resetStore(world)
    act(() => {
      get().prefs.set('experience', 'expert')
      get().editor.switchBoard(1)
    })
    render(<StatsList />)
    const grid = screen.getByRole('grid')
    const order = () => get().doc.world.boards[1].stats.map((s) => `${s.x},${s.y}`).slice(1)
    const activeName = () => {
      const id = grid.getAttribute('aria-activedescendant')
      const row = id ? document.getElementById(id) : grid.querySelector('[data-active="true"]')
      return row?.textContent ?? ''
    }
    fireEvent.click(within(grid).getByText('Tiger').closest('[role="row"]') as HTMLElement)
    fireEvent.keyDown(grid, { key: 'ArrowUp', altKey: true })
    expect(order()).toEqual(['5,5', '12,4', '9,3'])
    expect(activeName()).toContain('Tiger')
    // Undo: the tiger is stat 3 again; the active row and editor.inspected follow it (not stat 2, now the bear).
    act(() => {
      get().history.undo()
    })
    expect(order()).toEqual(['5,5', '9,3', '12,4'])
    expect(activeName()).toContain('Tiger')
    expect(get().editor.inspected).toMatchObject({ boardIndex: 1, x: 12, y: 4, statIndex: 3 })
    // Alt+↑ moves the stat the Inspector shows.
    fireEvent.keyDown(grid, { key: 'ArrowUp', altKey: true })
    expect(get().history.past.at(-1)?.label).toBe('Move stat #3 up')
    expect(order()).toEqual(['5,5', '12,4', '9,3'])
    act(() => {
      get().history.undo()
    })
    act(() => {
      get().history.redo()
    })
    expect(order()).toEqual(['5,5', '12,4', '9,3'])
    expect(activeName()).toContain('Tiger')
    expect(get().editor.inspected).toMatchObject({ boardIndex: 1, x: 12, y: 4, statIndex: 2 })
  })

  it('no row is active while the inspected stat is out of the world (erased or cut); the row keys act on nothing; Undo brings its row back (br-1)', () => {
    let world = place(makeWorld(2), 1, 5, 5, E.LION, 0x0c).world
    world = place(world, 1, 9, 3, E.BEAR, 0x06).world
    resetStore(world)
    act(() => {
      get().prefs.set('experience', 'expert')
      get().editor.switchBoard(1)
    })
    render(<StatsList />)
    const grid = screen.getByRole('grid')
    const selected = () => within(grid).queryAllByRole('row').filter((r) => r.getAttribute('aria-selected') === 'true')
    fireEvent.click(within(grid).getByText('Lion').closest('[role="row"]') as HTMLElement)
    expect(selected().map((r) => r.textContent)).toEqual([expect.stringContaining('Lion')])
    // The lion leaves the world (an erase, as Ctrl+X leaves it): the bear moves into its index (1).
    act(() => {
      get().doc.apply('Erase', (w) => mapBoard(w, 1, (b) => eraseTile(b, 5, 5).board))
    })
    expect(get().editor.inspected).toMatchObject({ boardIndex: 1, x: 5, y: 5 })
    expect(get().editor.inspected?.statIndex).toBeUndefined()
    expect(get().doc.world.boards[1].stats.map((s) => `${s.x},${s.y}`).slice(1)).toEqual(['9,3'])
    // No active row (not the bear, which holds index 1 now).
    expect(selected()).toEqual([])
    expect(grid.getAttribute('aria-activedescendant')).toBeNull()
    const before = { world: get().doc.world, past: get().history.past.length, inspected: get().editor.inspected, code: get().code.buffers.length }
    // Delete, Alt+↑/↓, Enter and Ctrl+E act on nothing.
    for (const key of [{ key: 'Delete' }, { key: 'Backspace' }, { key: 'ArrowUp', altKey: true }, { key: 'ArrowDown', altKey: true }, { key: 'Enter' }, { key: 'e', ctrlKey: true }]) {
      fireEvent.keyDown(grid, key)
    }
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(get().doc.world).toBe(before.world)
    expect(get().history.past).toHaveLength(before.past)
    expect(get().editor.inspected).toBe(before.inspected)
    expect(get().code.buffers).toHaveLength(before.code)
    // Undo brings the lion back, and its row.
    act(() => {
      get().history.undo()
    })
    expect(get().editor.inspected).toEqual({ boardIndex: 1, x: 5, y: 5, statIndex: 1 })
    expect(selected().map((r) => r.textContent)).toEqual([expect.stringContaining('Lion')])
    // ↓ from no active row starts at the first row.
    act(() => {
      get().doc.apply('Erase', (w) => mapBoard(w, 1, (b) => eraseTile(b, 5, 5).board))
    })
    expect(selected()).toEqual([])
    fireEvent.keyDown(grid, { key: 'ArrowDown' })
    expect(selected()).toHaveLength(1)
    expect(get().editor.inspected).toMatchObject({ boardIndex: 1, statIndex: 0 })
  })

  it('a deleted board takes the inspected stat away (no cell of another board is shown); Undo brings it and its row back (c1-4)', () => {
    let world = place(makeWorld(3), 2, 5, 5, E.LION, 0x0c).world
    world = place(world, 2, 12, 4, E.TIGER, 0x0b).world
    world = place(world, 1, 12, 4, E.BEAR, 0x06).world
    resetStore(world)
    act(() => get().editor.switchBoard(2))
    render(
      <>
        <TileInspector />
        <StatsList />
      </>,
    )
    const grid = screen.getByRole('grid')
    fireEvent.click(within(grid).getByText('Tiger').closest('[role="row"]') as HTMLElement)
    expect(get().editor.inspected).toMatchObject({ boardIndex: 2, x: 12, y: 4, statIndex: 2 })
    // Delete board 2 (the renumbering change boards.deleteBoardAt makes): the editor shows board 1, which has a bear at (12,4).
    act(() => {
      get().doc.apply('Delete board 2', (w) => ({ ...w, boards: w.boards.slice(0, 2) }), { boardMap: (i) => (i < 2 ? i : null) })
    })
    expect(get().editor.boardIndex).toBe(1)
    // The Tile tab shows the empty state, not the bear at (12,4) of board 1.
    expect(screen.getByText('No longer in the world')).toBeTruthy()
    act(() => {
      get().history.undo()
    })
    expect(get().editor.boardIndex).toBe(2)
    expect(get().editor.inspected).toEqual({ boardIndex: 2, x: 12, y: 4, statIndex: 2 })
    expect(screen.queryByText('No longer in the world')).toBeNull()
    const id = grid.getAttribute('aria-activedescendant')
    const row = id ? document.getElementById(id) : grid.querySelector('[data-active="true"]')
    expect(row?.textContent ?? '').toContain('Tiger')
  })

  it('a version restore without the inspected stat shows nothing of the board that has its number now; Undo brings it back (k1-1)', () => {
    // The stored version has a bear at (12,4) on board 2; the live board 2 has a tiger there, which is inspected.
    const version = structuredClone(place(makeWorld(3), 2, 12, 4, E.BEAR, 0x06).world)
    resetStore(place(makeWorld(3), 2, 12, 4, E.TIGER, 0x0b).world)
    inspect(2, 12, 4, 1)
    render(<TileInspector />)
    expect(screen.getByText('Tiger')).toBeTruthy()
    // Version history › Restore here (files.restoreSnapshot): the world is replaced, its numbering unknown.
    act(() => {
      get().doc.apply('Restore version from 10:00', () => structuredClone(version), { replacesWorld: true })
    })
    expect(get().editor.inspected).toMatchObject({ boardIndex: -1, x: 12, y: 4 })
    expect(screen.getByText('No longer in the world')).toBeTruthy()
    expect(screen.queryByText('Bear')).toBeNull()
    act(() => {
      get().history.undo()
    })
    expect(get().editor.inspected).toEqual({ boardIndex: 2, x: 12, y: 4, statIndex: 1 })
    expect(screen.queryByText('No longer in the world')).toBeNull()
    expect(screen.getByText('Tiger')).toBeTruthy()
  })

  it('when Undo itself took the inspected stat away (the undo of a restore), the empty state does not promise that Undo brings it back: Redo does (k2-2)', () => {
    // The stored version has a bear at (12,4) on board 2, a stat this history never had; the live board 2 has a tiger there.
    const version = structuredClone(place(makeWorld(3), 2, 12, 4, E.BEAR, 0x06).world)
    resetStore(place(makeWorld(3), 2, 12, 4, E.TIGER, 0x0b).world)
    act(() => get().editor.switchBoard(2))
    render(<TileInspector />)
    act(() => {
      get().doc.apply('Restore version from 10:00', () => structuredClone(version), { replacesWorld: true })
    })
    inspect(2, 12, 4, 1)
    expect(screen.getByText('Bear')).toBeTruthy()
    const hint = 'The inspected stat went with a deleted board or a version restore. Undo or Redo brings it back. Ctrl+click a tile, or press Enter at the cursor, to inspect another.'
    // Undo of the restore: the bear is away, and only Redo can bring it back (nothing is left to undo).
    act(() => {
      get().history.undo()
    })
    expect(get().editor.inspected).toMatchObject({ boardIndex: -1, x: 12, y: 4 })
    expect(get().history.past).toHaveLength(0)
    expect(screen.getByText('No longer in the world')).toBeTruthy()
    expect(screen.getByText(hint)).toBeTruthy()
    expect(screen.queryByText(/(^|\. )Undo brings it back/)).toBeNull()
    act(() => {
      get().history.redo()
    })
    expect(get().editor.inspected).toEqual({ boardIndex: 2, x: 12, y: 4, statIndex: 1 })
    expect(screen.getByText('Bear')).toBeTruthy()
    // A deleted board (Undo brings it back) shows the same words.
    act(() => {
      get().doc.apply('Delete board 2', (w) => ({ ...w, boards: w.boards.slice(0, 2) }), { boardMap: (i) => (i < 2 ? i : null) })
    })
    expect(screen.getByText(hint)).toBeTruthy()
  })
})

describe('RightDock', () => {
  it('switches tabs and swaps to the Code panel', () => {
    act(() => get().editor.switchBoard(1))
    render(<RightDock />)
    expect(screen.getByRole('tab', { name: /Tile/ }).getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('tab', { name: /Board/ }))
    expect(get().view.layout.rightTab).toBe('board')
    expect(screen.getByRole('switch', { name: 'Dark room' })).toBeTruthy()
    act(() => get().code.openCode({ boardIndex: 1, statIndex: 0 }))
    expect(screen.getByTestId('CodePanel')).toBeTruthy()
    expect(screen.queryByRole('tablist')).toBeNull()
    act(() => get().code.closePanel())
    fireEvent.click(screen.getByRole('button', { name: 'Collapse the inspector' }))
    expect(screen.getByRole('button', { name: 'Show the inspector' })).toBeTruthy()
  })
})

describe('focus after closing (§4.3 return focus)', () => {
  it('the colour picker returns focus to its field button on Esc', () => {
    render(<ColourField value={0x0e} onChange={() => undefined} />)
    const trigger = screen.getByRole('button', { name: /^Colour: / })
    act(() => trigger.focus())
    fireEvent.click(trigger)
    const checked = screen.getByRole('radio', { name: /^Foreground 14/ })
    expect(document.activeElement).toBe(checked)
    fireEvent.keyDown(checked, { key: 'Escape' })
    expect(document.activeElement).toBe(trigger)
  })

  it("answering the reverse-exit question puts focus back on that side's exit picker", () => {
    act(() => get().editor.switchBoard(1))
    render(<ExitCompass boardIndex={1} />)
    fireEvent.click(screen.getByRole('button', { name: 'North exit: none' }))
    const search = screen.getByRole('combobox', { name: 'North exit: search' })
    fireEvent.change(search, { target: { value: '2' } })
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(get().doc.world.boards[1].info.exits[EXIT_NORTH]).toBe(2)
    const yes = within(screen.getByRole('group', { name: 'Reverse exit' })).getByRole('button', { name: 'Yes' })
    act(() => yes.focus())
    fireEvent.click(yes)
    expect(get().doc.world.boards[2].info.exits[EXIT_SOUTH]).toBe(1)
    expect(screen.queryByRole('group', { name: 'Reverse exit' })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^North exit: board 2/ }))
  })
})

describe('Program templates (§10.1 [Templates ▾])', () => {
  it('fills an empty program, opens it, and replaces a non-empty one with an Undo toast', () => {
    const { world, stat } = place(makeWorld(2), 1, 6, 6, E.OBJECT, 0x0f, { p1: 2 })
    resetStore(world)
    inspect(1, 6, 6)
    render(<TileInspector />)
    const talker = CODE_TEMPLATES.find((t) => t.id === 'talker')!
    const walker = CODE_TEMPLATES.find((t) => t.id === 'walker')!
    fireEvent.click(screen.getByRole('button', { name: /^Templates/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Talker' }))
    expect(resolveCode(get().doc.world.boards[1], stat)).toBe(textToCode(talker.text).code)
    expect(get().history.past.at(-1)?.label).toBe('Program from template: Talker')
    expect(get().code.panelOpen).toBe(true)
    expect(get().code.buffers[0]).toMatchObject({ boardIndex: 1, statIndex: stat })
    act(() => get().code.closePanel())

    fireEvent.click(screen.getByRole('button', { name: /^Templates/ }))
    expect(screen.getByText('Replaces the current program')).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Walker' }))
    expect(resolveCode(get().doc.world.boards[1], stat)).toBe(textToCode(walker.text).code)
    expect(get().history.past.at(-1)?.label).toBe('Replace program with template: Walker')
    expect(get().view.toasts.at(-1)?.actions?.[0]).toMatchObject({ label: 'Undo', commandId: 'edit.undo' })
    act(() => get().history.undo())
    expect(resolveCode(get().doc.world.boards[1], stat)).toBe(textToCode(talker.text).code)
  })

  it('the Program actions row wraps so [Templates ▾] stays inside a narrow dock (bb-11)', () => {
    const { world } = place(makeWorld(2), 1, 6, 6, E.OBJECT, 0x0f, { p1: 2 })
    resetStore(world)
    inspect(1, 6, 6)
    render(<TileInspector />)
    const row = screen.getByTestId('ProgramActions')
    expect(row.contains(screen.getByRole('button', { name: /^Templates/ }))).toBe(true)
    expect(row.classList.contains(shared.wrap)).toBe(true)
  })

  it("the program's warning count leaves out ignored findings, and a bound member shows its group's count", () => {
    const first = place(makeWorld(2), 1, 6, 6, E.OBJECT, 0x0f)
    const a = first.stat
    const second = place(first.world, 1, 8, 6, E.OBJECT, 0x0f)
    const world = mapBoard(second.world, 1, (b) => bindStats(setStatCode(b, a, '@a\r#send nowhere\r#send elsewhere\r'), second.stat, a))
    resetStore(world)
    const warn = (id: string) =>
      ({ id, rule: 'L65', severity: 'warn', level: 'warning', title: 'No such label', message: '', explanation: '', location: { board: 1 }, fixes: [] }) as unknown as UiDiagnostic
    // Lint keeps a program's findings under its code owner.
    act(() => appStore.setState((st) => ({ validation: { ...st.validation, oop: { [`1:${a}`]: [warn('w1'), warn('w2')] } } })))
    inspect(1, 6, 6)
    const view = render(<TileInspector />)
    expect(screen.getByText(/· 2 warnings$/)).toBeTruthy()
    act(() => get().validation.ignore('w1'))
    expect(screen.getByText(/· 1 warning$/)).toBeTruthy()
    view.unmount()
    // The bound member shows the program it runs, with the same count.
    inspect(1, 8, 6)
    render(<TileInspector />)
    expect(screen.getByText(/· 1 warning$/)).toBeTruthy()
    // Every finding ignored: no count at all.
    act(() => get().validation.ignore('w2'))
    expect(screen.getByText(/^3 lines · /).textContent).not.toContain('warning')
  })

  it("the count adds the validator's findings about the program's code (on the owner's stat), without tidy-ups", () => {
    const first = place(makeWorld(2), 1, 6, 6, E.OBJECT, 0x0f)
    const a = first.stat
    const second = place(first.world, 1, 8, 6, E.OBJECT, 0x0f)
    const world = mapBoard(second.world, 1, (b) => bindStats(setStatCode(b, a, 'Hi\r#end'), second.stat, a))
    resetStore(world)
    const diag = (id: string, rule: string, level: string) =>
      ({ id, rule, severity: 'warn', level, title: rule, message: '', explanation: '', location: { board: 1, stat: a, x: 6, y: 6 }, fixes: [] }) as unknown as UiDiagnostic
    act(() =>
      appStore.setState((st) => ({
        validation: {
          ...st.validation,
          byBoard: { 1: [diag('v1', 'O-CODE-4', 'blocker'), diag('v2', 'O-CODE-2', 'tidy')] },
          oop: { [`1:${a}`]: [diag('l1', 'L65', 'warning'), diag('l2', 'L91', 'style')] },
        },
      })),
    )
    const caption = () => screen.getByText(/^2 lines · /).textContent
    // The owner: one lint warning and the validator's blocker; the tidy-up and the style note are not warnings.
    inspect(1, 6, 6)
    const view = render(<TileInspector />)
    expect(caption()).toMatch(/· 2 warnings$/)
    view.unmount()
    // The bound member: the same program, the same count.
    inspect(1, 8, 6)
    render(<TileInspector />)
    expect(caption()).toMatch(/· 2 warnings$/)
    act(() => get().validation.ignore('v1'))
    expect(caption()).toMatch(/· 1 warning$/)
  })

  it("a read-only tab names the lock, not a parse error, on the disabled Templates button (r4-14)", () => {
    const files = get().files
    vi.useFakeTimers()
    try {
      const { world } = place(makeWorld(2), 1, 6, 6, E.OBJECT, 0x0f, { p1: 2 })
      resetStore(world)
      // Another tab holds the world's lock (§15.3): the board decoded fine.
      act(() => appStore.setState((st) => ({ files: { ...st.files, lock: 'readonly', currentKey: 'world-1' } })))
      inspect(1, 6, 6)
      render(<TileInspector />)
      const button = screen.getByRole('button', { name: /^Templates/ })
      expect(button.getAttribute('aria-disabled')).toBe('true')
      fireEvent.pointerOver(button)
      act(() => {
        vi.advanceTimersByTime(1000)
      })
      const tip = screen.getByRole('tooltip')
      expect(tip.textContent).toBe(HUD_EDIT_LOCKED)
      expect(tip.textContent).not.toMatch(/couldn't be read/)
    } finally {
      act(() => appStore.setState({ files }))
      vi.useRealTimers()
    }
  })

  it('a read-only tab still opens the program and reads the stat; only the edit controls are disabled (rg-2)', () => {
    const files = get().files
    try {
      let { world, stat } = place(makeWorld(2), 1, 6, 6, E.OBJECT, 0x0f, { p1: 2 })
      world = mapBoard(world, 1, (b) => setStatCode(b, stat, '@guard\r:touch\r"Hello\r'))
      resetStore(world)
      act(() => appStore.setState((st) => ({ files: { ...st.files, lock: 'readonly', currentKey: 'world-1' } })))
      inspect(1, 6, 6)
      render(<TileInspector />)
      // Reading: Edit program is not disabled (no disabled fieldset around it) and opens the Code panel, as Ctrl+E does.
      const edit = screen.getByRole('button', { name: /Edit program/ })
      expect(edit.closest('fieldset[disabled]')).toBeNull()
      expect(edit.getAttribute('aria-disabled')).toBeNull()
      fireEvent.click(edit)
      expect(get().code.panelOpen).toBe(true)
      expect(get().code.buffers[0]).toMatchObject({ boardIndex: 1, statIndex: stat })
      // Advanced still opens to show the raw values.
      const advanced = screen.getByRole('button', { name: 'Advanced' })
      fireEvent.click(advanced)
      expect(advanced.getAttribute('aria-expanded')).toBe('true')
      // Editing stays off: Templates, Character, Speed and the raw fields.
      expect(screen.getByRole('button', { name: /^Templates/ }).getAttribute('aria-disabled')).toBe('true')
      expect(screen.getByRole('button', { name: /Character: Char 2/ }).getAttribute('aria-disabled')).toBe('true')
      expect((screen.getByRole('spinbutton', { name: 'Speed (cycle)' }) as HTMLInputElement).disabled).toBe(true)
      expect((screen.getByRole('spinbutton', { name: 'P1' }) as HTMLInputElement).disabled).toBe(true)
      const before = get().doc.world
      fireEvent.click(screen.getByRole('button', { name: /Character: Char 2/ }))
      expect(screen.queryByRole('button', { name: 'pick A' })).toBeNull()
      expect(get().doc.world).toBe(before)
    } finally {
      act(() => appStore.setState({ files }))
    }
  })

  it('an undecodable board still disables Edit program with everything else', () => {
    const { world } = place(makeWorld(2), 1, 6, 6, E.OBJECT, 0x0f, { p1: 2 })
    const opaque: World = { ...world, boards: world.boards.map((b, i) => (i === 1 ? { ...b, parseError: 'bad board' } : b)) }
    resetStore(opaque)
    inspect(1, 6, 6)
    render(<TileInspector />)
    const edit = screen.getByRole('button', { name: /Edit program/ })
    expect(edit.closest('fieldset')?.disabled).toBe(true)
  })

  it('scrolls have no Templates menu', () => {
    const { world } = place(makeWorld(2), 1, 6, 6, E.SCROLL, 0x0f)
    resetStore(world)
    inspect(1, 6, 6)
    render(<TileInspector />)
    expect(screen.getAllByRole('button', { name: /Edit text/ }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /^Templates/ })).toBeNull()
  })
})
