import { describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { createDefaultMeta } from './doc'
import { mapDiagnosticBoard, mapSuppressionBoard, mergeMeta } from './historyMeta'
import type { EditorMeta } from '../types'

const meta = (patch: Partial<EditorMeta>): EditorMeta => ({ ...createDefaultMeta(), ...patch })

/** Live → entry numbering of "Insert a board at 2" seen from undo: live board 2 is the new one (gone), 3+ move down. */
const UNDO_INSERT_AT_2 = [0, 1, null, 2, 3]

describe('mergeMeta (ba-2)', () => {
  it('returns the snapshot itself when nothing changed since the entry (origin stays live)', () => {
    const snap = meta({ ignoredDiagnostics: ['v|A|warn|2|1|1,1'] })
    const other = meta({ ignoredDiagnostics: ['v|A|warn|3|1|1,1'] })
    expect(mergeMeta(snap, other, other, UNDO_INSERT_AT_2)).toBe(snap)
    const moved = { ...other, origin: { fileName: 'NEW.ZZT', mode: 'preserve' as const } }
    const r = mergeMeta(snap, moved, moved, UNDO_INSERT_AT_2)
    expect(r.ignoredDiagnostics).toBe(snap.ignoredDiagnostics)
    expect(r.origin).toBe(moved.origin)
  })

  it('adds and removes the later list edits, renumbered; entries of a board that is gone there are dropped', () => {
    const snap = meta({ ignoredDiagnostics: ['v|A|warn|2|1|1,1', 'v|W-HDR-2|warn|w|-|-,-'], suppressions: ['oop:2:1:L65:x'] })
    const other = meta({ ignoredDiagnostics: ['v|A|warn|3|1|1,1', 'v|W-HDR-2|warn|w|-|-,-'], suppressions: ['oop:3:1:L65:x'] })
    const live = meta({
      ignoredDiagnostics: ['v|W-HDR-2|warn|w|-|-,-', 'o|L65|4|2|3,3|h', 'v|N|warn|2|1|9,9'],
      suppressions: ['oop:3:1:L65:x', 'oop:4:@5,5:L65:y', 'oop:2:1:L65:z'],
    })
    const r = mergeMeta(snap, other, live, UNDO_INSERT_AT_2)
    // v|A on old board 3 (now 2) was unignored; the new board's finding has no board to go to.
    expect(r.ignoredDiagnostics).toEqual(['v|W-HDR-2|warn|w|-|-,-', 'o|L65|3|2|3,3|h'])
    expect(r.suppressions).toEqual(['oop:2:1:L65:x', 'oop:3:@5,5:L65:y'])
  })

  it('sets and deletes the record keys that changed since, renumbered; unchanged values (by content) keep the snapshot', () => {
    const snap = meta({ atlasPositions: { 2: { x: 1, y: 1 } }, cursorByBoard: { 1: { x: 5, y: 5 }, 2: { x: 6, y: 6 } } })
    const other = meta({ atlasPositions: { 3: { x: 1, y: 1 } }, cursorByBoard: { 1: { x: 5, y: 5 }, 3: { x: 6, y: 6 } } })
    const live = meta({ atlasPositions: { 2: { x: 9, y: 9 }, 4: { x: 7, y: 7 } }, cursorByBoard: { 1: { x: 5, y: 5 }, 3: { x: 6, y: 6 }, 4: { x: 8, y: 8 } } })
    const r = mergeMeta(snap, other, live, UNDO_INSERT_AT_2)
    expect(r.atlasPositions).toEqual({ 3: { x: 7, y: 7 } })
    expect(r.cursorByBoard).toEqual({ 1: { x: 5, y: 5 }, 2: { x: 6, y: 6 }, 3: { x: 8, y: 8 } })
  })

  it('takes the live value of a field the entry did not change (favourites order, templates, playtest options)', () => {
    const snap = meta({ favourites: [E.LION, E.GEM] })
    const other = snap
    const live = meta({ favourites: [E.GEM, E.LION], elementTemplates: { [E.LION]: { cycle: 1, p1: 2, p2: 0, p3: 0, stepX: 0, stepY: 0 } }, recentElements: [E.WATER] })
    const r = mergeMeta(snap, other, live)
    expect(r.favourites).toBe(live.favourites)
    expect(r.elementTemplates).toBe(live.elementTemplates)
    expect(r.recentElements).toBe(live.recentElements)
  })

  it('merges a field both the entry and a later edit changed', () => {
    const snap = meta({ favourites: [] })
    const other = meta({ favourites: [E.LION] })
    const live = meta({ favourites: [E.LION, E.GEM] })
    expect(mergeMeta(snap, other, live).favourites).toEqual([E.GEM])
  })

  it('renumbers only the board field of IDs and keys', () => {
    const map = (b: number): number | null => (b === 2 ? null : b > 2 ? b - 1 : b)
    expect(mapDiagnosticBoard('v|R|warn|3|1|2,2#2', map)).toBe('v|R|warn|2|1|2,2#2')
    expect(mapDiagnosticBoard('o|L65|2|1|2,2|h', map)).toBeNull()
    expect(mapDiagnosticBoard('v|R|warn|w|-|-,-|s', map)).toBe('v|R|warn|w|-|-,-|s')
    expect(mapSuppressionBoard('oop:5:@1,1:L65:h', map)).toBe('oop:4:@1,1:L65:h')
    expect(mapSuppressionBoard('oop:1:3:L65:h', map)).toBe('oop:1:3:L65:h')
  })
})
