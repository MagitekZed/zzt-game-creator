import { describe, expect, it } from 'vitest'
import { createBoard } from '../../core/create'
import { worldWithBoards } from '../../state/testUtils'
import { createDefaultMeta } from '../../state/slices/doc'
import { boardLabel, brdStem, filterFlag, filterWorldName, formatBytes, nextUntitledTitle, titleToBstr } from './names'
import { deleteMap, insertMap, moveMap, remapDiagnosticId, remapMeta, remapRecord, remapSuppressionKey, toTitleMap } from './indexMap'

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

  it('maps a board to the title screen: it becomes 0, the boards before it move down one', () => {
    expect([0, 1, 2, 3, 4].map(toTitleMap(3))).toEqual([1, 2, 3, 0, 4])
  })

  it('ignored findings and lint suppressions follow their board; those of a deleted board are dropped (st-13)', () => {
    // Validator IDs: v|RULE|severity|board|stat|x,y[|shape][#n]; world findings ('w') never move.
    expect(remapDiagnosticId('v|P-EXIT-2|warn|3|-|-,-|abc', deleteMap(1))).toBe('v|P-EXIT-2|warn|2|-|-,-|abc')
    expect(remapDiagnosticId('v|S-POS-1|warn|3|4|10,5#2', insertMap(2))).toBe('v|S-POS-1|warn|4|4|10,5#2')
    expect(remapDiagnosticId('v|W-HDR-2|warn|w|-|-,-|x', deleteMap(1))).toBe('v|W-HDR-2|warn|w|-|-,-|x')
    expect(remapDiagnosticId('v|S-POS-1|warn|2|4|10,5', deleteMap(2))).toBeNull()
    // Lint IDs: o|RULE|board|stat|x,y|lineHash.
    expect(remapDiagnosticId('o|L30|2|1|5,5|zz', moveMap(2, 4))).toBe('o|L30|4|1|5,5|zz')
    expect(remapSuppressionKey('oop:2:1:L30:zz', moveMap(2, 4))).toBe('oop:4:1:L30:zz')
    expect(remapSuppressionKey('oop:2:1:L30:zz', deleteMap(2))).toBeNull()
    const meta = {
      ...createDefaultMeta(),
      ignoredDiagnostics: ['v|S-POS-1|warn|3|4|10,5', 'v|S-POS-1|warn|1|4|10,5', 'v|W-HDR-2|warn|w|-|-,-|x'],
      suppressions: ['oop:3:1:L30:zz', 'oop:1:2:L12:yy'],
    }
    const out = remapMeta(meta, deleteMap(1))
    expect(out.ignoredDiagnostics).toEqual(['v|S-POS-1|warn|2|4|10,5', 'v|W-HDR-2|warn|w|-|-,-|x'])
    expect(out.suppressions).toEqual(['oop:2:1:L30:zz'])
    // Nothing board-indexed changed: the same arrays are kept.
    const same = remapMeta(meta, insertMap(9))
    expect(same.ignoredDiagnostics).toBe(meta.ignoredDiagnostics)
    expect(same.suppressions).toBe(meta.suppressions)
  })
})
