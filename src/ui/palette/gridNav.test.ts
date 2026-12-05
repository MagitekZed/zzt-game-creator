import { describe, expect, it } from 'vitest'
import { gridStep } from './gridNav'

describe('grid view arrow keys (§9.1, 6 columns per group)', () => {
  // Items: 11 entries (rows 0–5, 6–10), Conveyors: 2 entries.
  const lens = [11, 2]

  it('moves a row down inside a group, to the shorter last row, then into the next group', () => {
    expect(gridStep(lens, 0, 1)).toBe(6)
    expect(gridStep(lens, 4, 1)).toBe(10)
    expect(gridStep(lens, 5, 1)).toBe(10) // no tile below column 5 in the shorter last row: that row's last tile
    expect(gridStep(lens, 6, 1)).toBe(11) // last row → next group, same column
    expect(gridStep(lens, 9, 1)).toBe(12) // column 3 clamps to the next group's last tile
    expect(gridStep(lens, 12, 1)).toBe(12) // bottom stays
  })

  it('moves a row up, into the previous group at the same column, and leaves the top', () => {
    expect(gridStep(lens, 7, -1)).toBe(1)
    expect(gridStep(lens, 11, -1)).toBe(6)
    expect(gridStep(lens, 12, -1)).toBe(7)
    expect(gridStep(lens, 3, -1)).toBe('top')
  })
})
