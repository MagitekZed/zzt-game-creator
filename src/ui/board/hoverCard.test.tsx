// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { E } from '../../core/elements'
import { placeElement } from '../../core/ops'
import { pointerStore } from '../../state/slices/pointer'
import { appStore } from '../../state/store'
import { worldWithBoards } from '../../state/testUtils'
import { HOVER_CARD_DELAY_MS, HoverCard } from './HoverCard'

beforeEach(() => {
  vi.useFakeTimers()
  let w = worldWithBoards(3)
  const boards = w.boards.slice()
  boards[1] = placeElement(boards[1], 12, 24, E.SOLID, 0x0e, { exactColor: true }).board
  boards[2] = placeElement(boards[2], 12, 24, E.WATER, 0x9f, { exactColor: true }).board
  w = { ...w, boards }
  appStore.getState().doc.loadWorld(w, undefined, { fileName: null, mode: 'clean' })
  appStore.getState().editor.switchBoard(1, { via: 'load' })
  appStore.getState().prefs.set('experience', 'basic')
  appStore.getState().prefs.set('hoverCard', 'on')
  appStore.getState().editor.setModality('mouse')
})

afterEach(() => {
  cleanup()
  act(() => {
    pointerStore.getState().setHover(null)
    pointerStore.getState().setDragging(false)
  })
  appStore.getState().prefs.set('hoverCard', 'auto')
  vi.useRealTimers()
})

function rest(x: number, y: number): void {
  act(() => {
    pointerStore.getState().setHover({ x, y })
  })
  act(() => {
    vi.advanceTimersByTime(HOVER_CARD_DELAY_MS + 10)
  })
}

const title = (): string => screen.getByTestId('HoverCard').querySelector('span span')?.textContent ?? ''

describe('HoverCard (§5.5)', () => {
  it('refreshes in place when an erase, undo or board switch changes the tile under the resting pointer', () => {
    render(<HoverCard />)
    rest(12, 24)
    expect(title()).toContain('Solid')

    // Del (erase) while the card is up: the card follows the document, like the StatusBar.
    act(() => {
      appStore.getState().doc.apply('Erase', (w) => {
        const boards = w.boards.slice()
        const b = boards[1]
        const elements = b.elements.slice()
        elements[(24 - 1) * 60 + (12 - 1)] = E.EMPTY
        boards[1] = { ...b, elements }
        return { ...w, boards }
      })
    })
    expect(title()).toContain('Empty')

    act(() => appStore.getState().history.undo())
    expect(title()).toContain('Solid')

    // PgDn to another board: the same cell there.
    act(() => appStore.getState().editor.switchBoard(2, { via: 'list' }))
    expect(title()).toContain('Water')
  })

  it('still hides on pointer movement', () => {
    render(<HoverCard />)
    rest(12, 24)
    expect(screen.queryByTestId('HoverCard')).not.toBeNull()
    act(() => {
      pointerStore.getState().setHover({ x: 13, y: 24 })
    })
    expect(screen.queryByTestId('HoverCard')).toBeNull()
  })
})
