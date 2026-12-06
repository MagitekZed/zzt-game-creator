import { beforeEach, describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { EXIT_EAST, EXIT_NORTH, EXIT_WEST } from '../../core/model'
import { appStore } from '../../state/store'
import { tileAt, worldWithBoards } from '../../state/testUtils'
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

  it('"+ New board here" adds a titled board after this one, linked both ways, with a doorway (§10.3), and follows it', () => {
    appStore.getState().editor.switchBoard(1, { via: 'load' })
    addLinkedBoard(1, EXIT_EAST)
    const w = appStore.getState().doc.world
    expect(w.boards).toHaveLength(4)
    expect(w.boards[2].title).toBe('East of Board 1')
    expect(w.boards[3].title).toBe('Board 2') // the old board 2 moved up
    expect(w.boards[1].info.exits[EXIT_EAST]).toBe(2)
    expect(w.boards[2].info.exits[EXIT_WEST]).toBe(1)
    // "Open doorway for new linked boards" (default on): 3 cells in both border walls.
    for (const y of [12, 13, 14]) {
      expect(tileAt(w, 1, 60, y).element).toBe(E.EMPTY)
      expect(tileAt(w, 2, 1, y).element).toBe(E.EMPTY)
    }
    expect(tileAt(w, 1, 60, 11).element).toBe(E.NORMAL)
    expect(appStore.getState().editor.boardIndex).toBe(2)
    expect(appStore.getState().view.hud?.text).toBe('Board 2 added to the east')
    expect(appStore.getState().history.past).toHaveLength(1)
  })

  it('"+ New board here" leaves the walls closed when the doorway setting is off', () => {
    const prefs = appStore.getState().prefs
    prefs.set('openDoorway', false)
    try {
      addLinkedBoard(1, EXIT_NORTH)
      const w = appStore.getState().doc.world
      expect(w.boards[1].info.exits[EXIT_NORTH]).toBe(2)
      expect(tileAt(w, 1, 30, 1).element).toBe(E.NORMAL)
      expect(tileAt(w, 2, 30, 25).element).toBe(E.NORMAL)
    } finally {
      appStore.getState().prefs.set('openDoorway', true)
    }
  })

  it('"+ New board here" on an edge that has an exit (missing, or Alt+click) replaces that exit; undo restores it (r5-5)', () => {
    const start = appStore.getState().doc.world
    const boards = start.boards.slice()
    boards[1] = { ...boards[1], info: { ...boards[1].info, exits: [0, 0, 0, 9] } }
    appStore.getState().doc.loadWorld({ ...start, boards }, undefined, { fileName: null, mode: 'clean' })
    appStore.getState().editor.switchBoard(1, { via: 'load' })
    const before = appStore.getState().doc.world
    expect(exitChip(before, 1, EXIT_EAST).state).toBe('missing')
    addLinkedBoard(1, EXIT_EAST)
    const w = appStore.getState().doc.world
    expect(w.boards).toHaveLength(4)
    expect(w.boards[1].info.exits[EXIT_EAST]).toBe(2)
    expect(w.boards[2].info.exits[EXIT_WEST]).toBe(1)
    expect(w.boards[2].title).toBe('East of Board 1')
    expect(appStore.getState().editor.boardIndex).toBe(2)
    expect(appStore.getState().view.hud).toMatchObject({ kind: 'info', text: 'Board 2 added to the east' })
    // One undo step (boardOps replaceExisting), not 'Remove exit' + 'Add board'.
    expect(appStore.getState().history.past).toHaveLength(1)
    appStore.getState().history.undo()
    expect(appStore.getState().doc.world).toBe(before)
    expect(appStore.getState().doc.world.boards[1].info.exits[EXIT_EAST]).toBe(9)
  })

  it('"+ New board here" leaves an existing exit alone when the add is refused (a full world)', () => {
    let w = worldWithBoards(3)
    const boards = w.boards.slice()
    boards[1] = { ...boards[1], info: { ...boards[1].info, exits: [0, 0, 0, 2] } }
    while (boards.length < 101) boards.push(boards[2])
    w = { ...w, boards }
    appStore.getState().doc.loadWorld(w, undefined, { fileName: null, mode: 'clean' })
    addLinkedBoard(1, EXIT_EAST)
    expect(appStore.getState().doc.world).toBe(w)
    expect(appStore.getState().history.past).toHaveLength(0)
    expect(appStore.getState().view.hud?.kind).toBe('refusal')
  })

  it('"+ New board here" refuses the title screen (no exit can lead back to board 0)', () => {
    addLinkedBoard(0, EXIT_EAST)
    expect(appStore.getState().doc.world.boards).toHaveLength(3)
    expect(appStore.getState().view.hud?.kind).toBe('refusal')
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
