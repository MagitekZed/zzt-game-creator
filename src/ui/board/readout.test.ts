import { describe, expect, it } from 'vitest'
import type { Board, World } from '../../core/model'
import { tileIndex } from '../../core/model'
import { E } from '../../core/elements'
import { placeElement, setStatCode, updateStat } from '../../core/ops'
import { worldWithBoards, withTile } from '../../state/testUtils'
import { announceCell, colourName, describeCell, formatReadout, readoutParts } from './readout'

function withBoard(world: World, i: number, fn: (b: Board) => Board): World {
  const boards = world.boards.slice()
  boards[i] = fn(boards[i])
  return { ...world, boards }
}

describe('colour names (§3.2, §5.4)', () => {
  it('names fg on bg and blink', () => {
    expect(colourName(0x0c)).toBe('Red on black')
    expect(colourName(0x1f)).toBe('White on dark blue')
    expect(colourName(0x8e)).toBe('Yellow on black blink')
  })
})

describe('describeCell / formatReadout (§5.4)', () => {
  it('reads a Lion with its stat, params and Under', () => {
    let w = worldWithBoards(2)
    w = withBoard(w, 1, (b) => placeElement(b, 12, 7, E.LION, 0x0c, { exactColor: true }).board)
    const info = describeCell(w, 1, 12, 7)
    expect(info?.elementName).toBe('Lion')
    expect(info?.stat?.index).toBe(1)
    expect(info?.stat?.cycle).toBe(2)
    const text = formatReadout(info!, { expert: true })
    expect(text).toBe('12,7  Lion  $0C Red on black  Stat 1 · Cyc 2 · Int 4  Under Empty $00')
    // Basic hides hex but keeps the meaning.
    expect(formatReadout(info!)).toBe('12,7  Lion  Red on black  Stat 1 · Cyc 2 · Int 4  Under Empty')
    expect(readoutParts(info!).find((p) => p.key === 'under')?.drop).toBe(3)
  })

  it('reads text tiles as text with their character', () => {
    const w = withTile(worldWithBoards(2), 1, 3, 3, E.TEXT_BLUE, 65)
    const info = describeCell(w, 1, 3, 3)!
    expect(info.isText).toBe(true)
    expect(formatReadout(info)).toBe("3,3  Text white on dark blue · 'A' (65)")
  })

  it('shows the hidden colour of an Empty', () => {
    const w = withTile(worldWithBoards(2), 1, 5, 5, E.EMPTY, 0x1e)
    expect(formatReadout(describeCell(w, 1, 5, 5)!, { expert: true })).toBe('5,5  Empty · hidden colour $1E')
    expect(describeCell(w, 1, 6, 5)!.hiddenColour).toBe(false)
  })

  it('names objects by @name with their program size, and passages by destination', () => {
    let w = worldWithBoards(3)
    w = withBoard(w, 1, (b) => {
      let nb = placeElement(b, 10, 10, E.OBJECT, 0x0f, { exactColor: true }).board
      nb = setStatCode(nb, 1, '@guard\r#end\r')
      nb = placeElement(nb, 20, 10, E.PASSAGE, 0x1f, { exactColor: true }).board
      return updateStat(nb, 2, { p3: 2 })
    })
    const obj = describeCell(w, 1, 10, 10)!
    expect(obj.stat?.name).toBe('guard')
    expect(formatReadout(obj)).toContain('@guard · 12 B')
    const pas = describeCell(w, 1, 20, 10)!
    expect(pas.passage).toEqual({ dest: 2, destTitle: 'Board 2', missing: false })
    expect(formatReadout(pas)).toContain('→ 2 Board 2')
  })

  it('flags invalid content', () => {
    const w = withTile(worldWithBoards(2), 1, 4, 4, 60, 0x0f)
    expect(describeCell(w, 1, 4, 4)!.invalid).toMatch(/doesn't exist/)
    const w2 = withTile(worldWithBoards(2), 1, 4, 4, E.LION, 0x0c)
    expect(describeCell(w2, 1, 4, 4)!.invalid).toBe('Lion without its stat')
  })

  it('returns null outside the board', () => {
    expect(describeCell(worldWithBoards(1), 0, 61, 1)).toBeNull()
    expect(describeCell(worldWithBoards(1), 5, 1, 1)).toBeNull()
  })
})

describe('announceCell (§23)', () => {
  it('reads position, element, colour and the active tile', () => {
    let w = worldWithBoards(2)
    w = withBoard(w, 1, (b) => placeElement(b, 12, 7, E.LION, 0x0c, { exactColor: true }).board)
    expect(announceCell(describeCell(w, 1, 12, 7)!)).toBe('12, 7. Lion, red on black. Active tile 1.')
    expect(announceCell(describeCell(w, 1, 2, 2)!)).toBe('2, 2. Empty.')
    expect(tileIndex(12, 7)).toBeGreaterThan(0)
  })
})
