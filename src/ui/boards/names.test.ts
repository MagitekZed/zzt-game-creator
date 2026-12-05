import { describe, expect, it } from 'vitest'
import { createBoard } from '../../core/create'
import { worldWithBoards } from '../../state/testUtils'
import { createDefaultMeta } from '../../state/slices/doc'
import { boardLabel, brdStem, filterFlag, filterWorldName, formatBytes, nextUntitledTitle, titleToBstr } from './names'
import { deleteMap, insertMap, moveMap, remapMeta, remapRecord } from './indexMap'

describe('names', () => {
  it('labels boards and finds the next free Untitled number', () => {
    const w = worldWithBoards(2)
    expect(boardLabel(w.boards[0], 0)).toBe('Title screen')
    expect(boardLabel(createBoard(''), 4)).toBe('Untitled')
    expect(nextUntitledTitle(w)).toBe('Untitled 1')
    const w2 = { ...w, boards: [...w.boards, createBoard('Untitled 1'), createBoard('Untitled 3')] }
    expect(nextUntitledTitle(w2)).toBe('Untitled 2')
  })

  it('converts titles to CP437 and caps them at 50 characters', () => {
    expect(titleToBstr('Café')).toBe('Caf\x82')
    expect(titleToBstr('x'.repeat(60))).toHaveLength(50)
  })

  it('sanitises .BRD stems to 8 characters of A-Z 0-9 -', () => {
    expect(brdStem('Dungeon entrance', 3)).toBe('DUNGEON')
    expect(brdStem('The Cave!', 3)).toBe('THE-CAVE')
    expect(brdStem('a b', 1)).toBe('A-B')
    expect(brdStem('***', 7)).toBe('BOARD7')
  })

  it('filters world-name keystrokes', () => {
    expect(filterWorldName('castle')).toEqual({ value: 'CASTLE', rejected: false })
    expect(filterWorldName('my world')).toEqual({ value: 'MYWORLD', rejected: true })
    expect(filterWorldName('a_b')).toEqual({ value: 'AB', rejected: true })
    expect(filterWorldName('ABCDEFGHI').value).toBe('ABCDEFGH')
  })

  it('filters flag keystrokes (O-FLAG-2)', () => {
    expect(filterFlag('door_open')).toEqual({ value: 'DOOR_OPEN', rejected: false, reason: undefined })
    expect(filterFlag('1key')).toMatchObject({ value: 'KEY', rejected: true, reason: 'digit' })
    expect(filterFlag('a b')).toMatchObject({ value: 'AB', reason: 'chars' })
    expect(filterFlag('x'.repeat(25)).value).toHaveLength(20)
  })

  it('formats sizes', () => {
    expect(formatBytes(812)).toBe('812 B')
    expect(formatBytes(14300)).toBe('14.3 KB')
  })
})

describe('index maps', () => {
  it('maps insert, delete and move like core', () => {
    expect([0, 1, 2, 3].map(insertMap(2))).toEqual([0, 1, 3, 4])
    expect([0, 1, 2, 3].map(deleteMap(2))).toEqual([0, 1, null, 2])
    expect([0, 1, 2, 3, 4].map(moveMap(1, 3))).toEqual([0, 3, 1, 2, 4])
    expect([0, 1, 2, 3, 4].map(moveMap(3, 1))).toEqual([0, 2, 3, 1, 4])
  })

  it('remaps board-indexed records and metadata', () => {
    expect(remapRecord({ 1: 'a', 2: 'b', 3: 'c' }, deleteMap(2))).toEqual({ 1: 'a', 2: 'c' })
    const meta = { ...createDefaultMeta(), atlasPositions: { 4: { x: 1, y: 1 } }, cursorByBoard: { 4: { x: 2, y: 2 } } }
    const out = remapMeta(meta, insertMap(1))
    expect(out.atlasPositions).toEqual({ 5: { x: 1, y: 1 } })
    expect(out.cursorByBoard).toEqual({ 5: { x: 2, y: 2 } })
  })
})
