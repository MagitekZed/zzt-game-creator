// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Board } from '../../core/model'
import { E } from '../../core/elements'
import { appStore } from '../../state/store'
import { withTile, worldWithBoards } from '../../state/testUtils'
import { THUMBNAIL_IDLE_MS, thumbnailService, useThumbnail } from './thumbnails'
import { addNewBoard, deleteBoardAt } from './boardOps'

/** A fake surface per board (jsdom has no canvas): the hook's image says which board it shows. */
const surfaces = new WeakMap<Board, HTMLCanvasElement>()
function surface(b: Board): HTMLCanvasElement {
  let s = surfaces.get(b)
  if (!s) {
    s = { board: b } as unknown as HTMLCanvasElement
    surfaces.set(b, s)
  }
  return s
}
const shows = (image: CanvasImageSource | null): Board | undefined => (image as unknown as { board?: Board } | null)?.board

beforeEach(() => {
  vi.useFakeTimers()
  // Nothing is cached (as when the Boards tab never drew these boards).
  vi.spyOn(thumbnailService, 'peek').mockReturnValue(undefined)
  vi.spyOn(thumbnailService, 'get').mockImplementation((b: Board) => surface(b))
  act(() => appStore.getState().doc.loadWorld(worldWithBoards(4), undefined, { fileName: null, mode: 'clean' }))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const boards = () => appStore.getState().doc.world.boards

describe('useThumbnail (r5-12)', () => {
  it('another board index shows its own thumbnail at once (PgUp / PgDn, the inspector "This board")', () => {
    const { result, rerender } = renderHook(({ i }) => useThumbnail(i, 1), { initialProps: { i: 1 } })
    expect(shows(result.current)).toBe(boards()[1])
    rerender({ i: 2 })
    expect(shows(result.current)).toBe(boards()[2])
  })

  it('a board operation that puts another board at this index shows it at once', () => {
    const { result } = renderHook(() => useThumbnail(2, 1))
    const third = boards()[3]
    act(() => {
      deleteBoardAt(appStore.getState, 2)
    })
    expect(boards()[2]).toBe(third)
    expect(shows(result.current)).toBe(third)
    act(() => {
      addNewBoard(appStore.getState, { after: 1 })
    })
    expect(shows(result.current)).toBe(boards()[2])
  })

  it('an edit of the board shown still waits for idle', () => {
    const { result } = renderHook(() => useThumbnail(1, 1))
    const before = boards()[1]
    act(() => {
      appStore.getState().doc.apply('Paint', (w) => withTile(w, 1, 5, 5, E.SOLID, 0x0e))
    })
    expect(boards()[1]).not.toBe(before)
    expect(shows(result.current)).toBe(before)
    act(() => {
      vi.advanceTimersByTime(THUMBNAIL_IDLE_MS)
    })
    expect(shows(result.current)).toBe(boards()[1])
  })
})
