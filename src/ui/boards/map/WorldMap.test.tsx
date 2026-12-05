// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EXIT_EAST, EXIT_SOUTH, EXIT_WEST } from '../../../core/model'
import type { World } from '../../../core/model'
import { setExit } from '../../../core/ops'
import { appStore } from '../../../state/store'
import { worldWithBoards } from '../../../state/testUtils'
import { WorldMap, describeNode } from './WorldMap'

function load(world: World): void {
  const s = appStore.getState()
  for (const d of s.view.dialogs) s.view.closeDialog(d.id)
  s.doc.loadWorld(world, undefined, { fileName: null, mode: 'clean' })
  s.view.setCenterMode('map')
}

const get = () => appStore.getState()

function linked(): World {
  let w = worldWithBoards(4)
  for (const [from, dir, to] of [
    [1, EXIT_EAST, 2],
    [1, EXIT_SOUTH, 3],
  ] as const) {
    const r = setExit(w, from, dir, to, { reciprocal: true })
    if (r.ok) w = r.world
  }
  return { ...w, info: { ...w.info, currentBoard: 1 } }
}

function canvas(): HTMLElement {
  return screen.getByRole('application', { name: /World map/ })
}

function key(k: string, opts: Partial<KeyboardEventInit> = {}) {
  fireEvent.keyDown(canvas(), { key: k, ...opts })
}

beforeEach(() => {
  load(linked())
  get().editor.switchBoard(1)
})
afterEach(cleanup)

describe('WorldMap', () => {
  it('renders a node per board with badges and the atlas focus scope', () => {
    render(<WorldMap />)
    const c = canvas()
    expect(c.getAttribute('data-scope')).toBe('atlas')
    expect(within(c).getByRole('button', { name: '1 · Board 1' }).getAttribute('aria-pressed')).toBe('true')
    expect(within(c).getAllByRole('button', { name: /^\d · / })).toHaveLength(4)
    expect(within(c).getByText('START')).toBeTruthy()
    expect(within(c).getByText('TITLE')).toBeTruthy()
  })

  it('moves the selection spatially with arrows and opens with Enter', () => {
    render(<WorldMap />)
    act(() => canvas().focus())
    key('ArrowRight')
    expect(get().editor.boardIndex).toBe(2)
    expect(get().view.layout.rightTab).toBe('board')
    key('ArrowLeft')
    expect(get().editor.boardIndex).toBe(1)
    key('ArrowDown')
    expect(get().editor.boardIndex).toBe(3)
    key('Enter')
    expect(get().view.centerMode).toBe('board')
  })

  it('creates exits with E + arrow: links a neighbour or makes a new board', () => {
    render(<WorldMap />)
    act(() => canvas().focus())
    key('ArrowRight') // board 2 (east of 1)
    key('e')
    expect(screen.getByText(/New exit: press an arrow key/)).toBeTruthy()
    key('ArrowDown') // nothing south of 2 → new board linked both ways
    const w = get().doc.world
    expect(w.boards).toHaveLength(5)
    expect(w.boards[2].info.exits[EXIT_SOUTH]).toBe(3)
    expect(get().editor.boardIndex).toBe(3)
    // Board 3 (new) now sits next to old board 3 (now 4) to its west: E + Left links them.
    key('e')
    key('ArrowLeft')
    expect(get().doc.world.boards[3].info.exits[EXIT_WEST]).toBe(4)
    expect(get().doc.world.boards[4].info.exits[EXIT_EAST]).toBe(3)
  })

  it('zooms with + / − and returns to the board view with Esc', () => {
    render(<WorldMap />)
    act(() => canvas().focus())
    key('+')
    expect(screen.getByText('125%')).toBeTruthy()
    key('-')
    key('-')
    expect(screen.getByText('80%')).toBeTruthy()
    key('Escape')
    expect(get().view.centerMode).toBe('board')
  })

  it('toggles layers and re-layout', () => {
    render(<WorldMap />)
    const exits = screen.getByRole('button', { name: 'Exits' })
    expect(exits.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(exits)
    expect(exits.getAttribute('aria-pressed')).toBe('false')
    act(() => get().doc.setMeta((m) => ({ ...m, atlasPositions: { 2: { x: 900, y: 900 } } })))
    fireEvent.click(screen.getByRole('button', { name: 'Re-layout' }))
    expect(get().doc.meta.atlasPositions).toEqual({})
  })

  it('shows the empty state for a single play board', () => {
    load(worldWithBoards(2))
    render(<WorldMap />)
    expect(screen.getByText(/Connect boards with exits/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add board' }))
    expect(get().doc.world.boards).toHaveLength(3)
  })

  it('a handle drag that is cancelled, or outlives the map, never links or creates boards (q-7)', () => {
    const handle = (board: number) => document.getElementById(`map-node-${board}`)!.querySelector<HTMLElement>('[title^="Drag to link east"]')!
    const up = () => window.dispatchEvent(new MouseEvent('pointerup', { clientX: 900, clientY: 700 }))
    // Board 3 has no east exit: dropping its east handle on empty space would make a new linked board.
    const first = render(<WorldMap />)
    fireEvent.pointerDown(handle(3), { button: 0, clientX: 10, clientY: 10 })
    act(() => {
      window.dispatchEvent(new Event('pointercancel'))
    })
    act(() => up())
    expect(get().doc.world.boards).toHaveLength(4)
    // Unmounted mid-drag (Shift+M back to the board): a later release elsewhere does nothing.
    fireEvent.pointerDown(handle(3), { button: 0, clientX: 10, clientY: 10 })
    first.unmount()
    act(() => up())
    expect(get().doc.world.boards).toHaveLength(4)
    // A real drag still works.
    render(<WorldMap />)
    fireEvent.pointerDown(handle(3), { button: 0, clientX: 10, clientY: 10 })
    act(() => up())
    expect(get().doc.world.boards).toHaveLength(5)
  })

  it('board 0 menu offers "Use another board as title screen…" (§13.1)', () => {
    render(<WorldMap />)
    fireEvent.contextMenu(document.getElementById('map-node-0')!)
    fireEvent.click(screen.getByRole('menuitem', { name: /Use another board as title screen/ }))
    const dialog = screen.getByRole('dialog', { name: 'Use another board as title screen' })
    expect(within(dialog).getByText(/Exits can never lead to board 0/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make it the title screen' }))
    expect(get().doc.world.boards[0].title).not.toBe(linked().boards[0].title)
    expect(get().view.toasts.at(-1)?.message).toMatch(/is now the title screen \(board 0\)/)
  })

  it('describes nodes for screen readers', () => {
    expect(describeNode(linked(), 1)).toBe('Board 1, Board 1. starting board. exits south to 3, east to 2. 0 of 150 stats')
  })
})
