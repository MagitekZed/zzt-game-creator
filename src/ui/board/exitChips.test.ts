import { beforeEach, describe, expect, it } from 'vitest'
import { EXIT_EAST, EXIT_NORTH, EXIT_WEST } from '../../core/model'
import { appStore } from '../../state/store'
import { worldWithBoards } from '../../state/testUtils'
import { addLinkedBoard, chipDescription, chipText, chooseExit } from './ExitChips'
import { exitChip } from './exits'
import { frameBadges, titleBytes } from './FrameLabel'

beforeEach(() => {
  appStore.getState().doc.loadWorld(worldWithBoards(3), undefined, { fileName: null, mode: 'clean' })
})

describe('exit editing from the chips (§5.2)', () => {
  it('sets an exit two-way when the destination edge is free, one undo step', () => {
    chooseExit(1, EXIT_EAST, 2)
    const w = appStore.getState().doc.world
    expect(w.boards[1].info.exits[EXIT_EAST]).toBe(2)
    expect(w.boards[2].info.exits[EXIT_WEST]).toBe(1)
    appStore.getState().history.undo()
    expect(appStore.getState().doc.world.boards[1].info.exits[EXIT_EAST]).toBe(0)
  })

  it('does not overwrite a destination exit that leads elsewhere', () => {
    appStore.getState().doc.loadWorld(worldWithBoards(4), undefined, { fileName: null, mode: 'clean' })
    chooseExit(2, EXIT_WEST, 3) // board 2's west edge already leads to board 3
    chooseExit(1, EXIT_EAST, 2)
    const w = appStore.getState().doc.world
    expect(w.boards[1].info.exits[EXIT_EAST]).toBe(2)
    expect(w.boards[2].info.exits[EXIT_WEST]).toBe(3)
    expect(exitChip(w, 1, EXIT_EAST)).toMatchObject({ state: 'oneWay', back: 3, canMakeTwoWay: false })
  })

  it('"+ New board here" adds a titled board linked both ways', () => {
    addLinkedBoard(1, EXIT_EAST)
    const w = appStore.getState().doc.world
    expect(w.boards).toHaveLength(4)
    expect(w.boards[3].title).toBe('East of Board 1')
    expect(w.boards[1].info.exits[EXIT_EAST]).toBe(3)
    expect(w.boards[3].info.exits[EXIT_WEST]).toBe(1)
    expect(appStore.getState().view.hud?.text).toBe('Board 3 added to the east')
  })

  it('writes chip text and plain-language descriptions', () => {
    chooseExit(1, EXIT_NORTH, 2)
    const w = appStore.getState().doc.world
    const n = exitChip(w, 1, EXIT_NORTH)
    expect(chipText(n)).toBe('↑ 2 · Board 2')
    expect(chipText({ ...n, dir: EXIT_WEST })).toBe('← 2')
    expect(chipText({ ...n, dir: EXIT_EAST })).toBe('2 →')
    expect(chipText({ ...n, state: 'missing', target: 87 })).toBe('↑ #87 (missing)')
    expect(chipDescription({ ...n, state: 'oneWay', back: 0, canMakeTwoWay: true }, 1)).toMatch(/doesn't lead back · click ⇄ to make two-way/)
  })
})

describe('frame label (§5.2)', () => {
  it('lists the board badges', () => {
    const w = appStore.getState().doc.world
    const b = { ...w.boards[1], info: { ...w.boards[1].info, isDark: 1, timeLimitSec: 120, maxShots: 3 } }
    expect(frameBadges(b, 1, 1).map((x) => x.text)).toEqual(['START', 'DARK', '⏱ 120 s', 'SHOTS 3'])
    expect(frameBadges({ ...b, info: { ...b.info, maxShots: 0 } }, 0, 1).map((x) => x.text)).toContain("CAN'T SHOOT")
    expect(frameBadges(w.boards[0], 0, 1).map((x) => x.text)).toEqual(['TITLE SCREEN'])
  })

  it('caps titles at 50 CP437 bytes', () => {
    expect(titleBytes('x'.repeat(80))).toHaveLength(50)
    expect(titleBytes('Café')).toBe('Caf\x82')
  })
})
