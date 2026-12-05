import { describe, expect, it } from 'vitest'
import { EXIT_EAST, EXIT_NORTH, EXIT_SOUTH, EXIT_WEST, tileIndex } from '../../../core/model'
import type { World } from '../../../core/model'
import { E, getElement } from '../../../core/elements'
import { bindStats, setExit, setStatCode } from '../../../core/ops'
import { validateBoard } from '../../../core/validate'
import { makeWorld, place } from '../testUtils'
import { colourName, cycleHelp, directionOf, hex2, isNonStandard, passageColourWord, swatchLabel } from './format'
import { SLIDER_MAX, duplicatorRateHelp, paramSpecs, promptLabel, sliderEnds, sliderStored, sliderWrite } from './params'
import { elementDescription } from './descriptions'
import type { SliderSpec } from './params'
import { addMatchingPassage, nearestEmptyCell, passageArrival } from './passage'
import { BOARD_TITLE_MAX, addLinkedBoard, doorwayCells, exitStatus, makeBoardExitsTwoWay, mapBoard, setBoardInfo, setBoardTitle } from './worldEdit'
import { buildStatRows, parseStatFilter, rowName, selectionStatCounts, sortRows, statsAtCell, bindTargets } from './statsQuery'
import { boardLevelProblems, fieldOfProblem, fromCore, levelOf, problemsForStat, worstLevel } from './diagnostics'

describe('format', () => {
  it('names colours like UI-SPEC §3.2', () => {
    expect(hex2(0x0c)).toBe('$0C')
    expect(colourName(0x0c)).toBe('Red on black')
    expect(colourName(0x1f)).toBe('White on dark blue')
    expect(colourName(0x8e)).toBe('Yellow on black (blinking)')
    expect(swatchLabel('Foreground', 12)).toBe('Foreground 12, Red (OOP: RED)')
    expect(swatchLabel('Background', 1)).toBe('Background 1, Dark blue')
    expect(passageColourWord(0x5f)).toBe('purple')
  })

  it('explains speeds in ticks', () => {
    expect(cycleHelp(3)).toBe('Acts once every 3 ticks (≈ 0.33 s at normal speed). 1 is fastest.')
    expect(cycleHelp(1)).toMatch(/^Acts every tick/)
    expect(cycleHelp(0)).toMatch(/Never acts/)
  })

  it('maps steps to directions', () => {
    expect(directionOf(0, -1)).toBe('north')
    expect(directionOf(1, 0)).toBe('east')
    expect(directionOf(0, 0)).toBe('idle')
    expect(directionOf(1, 1)).toBeNull()
    expect(directionOf(2, 0)).toBeNull()
  })

  it('marks non-standard elements (not in ZZT menus)', () => {
    expect(isNonStandard(E.STAR)).toBe(true)
    expect(isNonStandard(E.BULLET)).toBe(true)
    expect(isNonStandard(E.LION)).toBe(false)
    expect(isNonStandard(E.LINE)).toBe(false)
    expect(isNonStandard(E.EMPTY)).toBe(false)
    expect(isNonStandard(E.TEXT_RED)).toBe(false)
  })
})

describe('params (UI-SPEC §10.2)', () => {
  it('reads slider ends from the ZZT prompt suffix', () => {
    expect(sliderEnds('Duplication rate?;SF')).toEqual(['Slow', 'Fast'])
    expect(sliderEnds('Movement speed?;FS')).toEqual(['Fast', 'Slow'])
    expect(sliderEnds('Intelligence?')).toEqual(['1', '9'])
    expect(promptLabel('Duplication rate?;SF')).toBe('Duplication rate')
  })

  it('gives every element of the §10.2 table its controls, prompts from core', () => {
    const kinds = (e: number) => paramSpecs(e).map((s) => (s.kind === 'slider' ? `${s.field}` : s.kind))
    expect(kinds(E.LION)).toEqual(['p1'])
    expect(kinds(E.TIGER)).toEqual(['p1', 'p2', 'bulletType'])
    expect(kinds(E.SPINNING_GUN)).toEqual(['p1', 'p2', 'bulletType'])
    expect(kinds(E.RUFFIAN)).toEqual(['p1', 'p2'])
    expect(kinds(E.BEAR)).toEqual(['p1'])
    expect(kinds(E.SLIME)).toEqual(['p2'])
    expect(kinds(E.SHARK)).toEqual(['p1'])
    expect(kinds(E.CENTIPEDE_HEAD)).toEqual(['p1', 'p2'])
    expect(kinds(E.DUPLICATOR)).toEqual(['p2', 'direction'])
    expect(kinds(E.BLINK_WALL)).toEqual(['p1', 'p2', 'direction'])
    expect(kinds(E.TRANSPORTER)).toEqual(['direction'])
    expect(kinds(E.PUSHER)).toEqual(['direction'])
    for (const spec of paramSpecs(E.TIGER)) {
      if (spec.kind === 'slider') expect(spec.prompt).toBe(spec.field === 'p1' ? getElement(E.TIGER).param1Name : getElement(E.TIGER).param2Name)
    }
    const slime = paramSpecs(E.SLIME)[0] as SliderSpec
    expect(slime.ends).toEqual(['Fast', 'Slow'])
    const dup = paramSpecs(E.DUPLICATOR)[0] as SliderSpec
    expect(dup.ends).toEqual(['Slow', 'Fast'])
  })

  it('keeps the bullet-type bit when writing the firing rate', () => {
    const rate = paramSpecs(E.TIGER)[1] as SliderSpec
    expect(sliderStored(rate, 0x83)).toBe(3)
    expect(sliderWrite(rate, 0x83, 7)).toBe(0x87)
    expect(sliderWrite(rate, 0x03, 7)).toBe(0x07)
    const intel = paramSpecs(E.LION)[0] as SliderSpec
    expect(sliderWrite(intel, 4, SLIDER_MAX)).toBe(8)
  })

  it('explains values with the engine rule (bear sensitivity)', () => {
    const bear = paramSpecs(E.BEAR)[0] as SliderSpec
    expect(bear.help(8)).toBe("Moves toward you when you're within 0 rows or columns.")
    expect(bear.help(4)).toBe("Moves toward you when you're within 4 rows or columns.")
    expect(bear.help(12)).toMatch(/never moves/)
    const dir = paramSpecs(E.DUPLICATOR)[1]
    expect(dir.kind === 'direction' && dir.meaning('north')).toBe('Copies the tile to the north and places the copy to the south.')
  })

  it('times the duplicator like ElementDuplicatorTick: six turns of (9 − rate) × 3 ticks per copy', () => {
    const rate = paramSpecs(E.DUPLICATOR)[0] as SliderSpec
    expect(rate.help(4)).toMatch(/^Copies about once every 90 ticks/) // default rate: 6 × 15
    expect(rate.help(0)).toMatch(/every 162 ticks/)
    expect(rate.help(8)).toMatch(/every 18 ticks/)
    expect(duplicatorRateHelp(9)).toMatch(/speed to \(9 − 9\) × 3 = 0.*never copies/)
    expect(duplicatorRateHelp(10)).toMatch(/= -3\. A negative speed still acts every 3 ticks, so it copies about once every 18 ticks/)
  })

  it('tiger intelligence is the lion chase; spinning gun intelligence is aiming', () => {
    expect((paramSpecs(E.TIGER)[0] as SliderSpec).help(4)).toBe('5 of 9. Higher = chases you more.')
    expect((paramSpecs(E.SPINNING_GUN)[0] as SliderSpec).help(4)).toBe('5 of 9. Higher = aims at you more often.')
  })

  it('describes element 46 as the harmless nameless wall it is', () => {
    expect(elementDescription(46)).toMatch(/^An invisible solid tile with no name/)
    expect(elementDescription(46)).not.toMatch(/crash/)
    expect(elementDescription(E.MESSAGE_TIMER)).toMatch(/inert invisible wall/)
    expect(elementDescription(60)).toMatch(/may crash/)
  })
})

/** A world with a purple passage on board 1 leading to board 2. */
function passageWorld(): { world: World; stat: number } {
  return place(makeWorld(3), 1, 10, 5, E.PASSAGE, 0x5f, { p3: 2 })
}

describe('passages', () => {
  it('reports no match and offers a matching passage', () => {
    const { world, stat } = passageWorld()
    const a = passageArrival(world, 1, stat)
    expect(a).toMatchObject({ kind: 'noMatch', dest: 2, x: 30, y: 12, colour: 0x5f })
    const r = addMatchingPassage(world, 1, stat)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r).toMatchObject({ dest: 2, x: 10, y: 5 })
    const b2 = r.world.boards[2]
    expect(b2.elements[tileIndex(10, 5)]).toBe(E.PASSAGE)
    expect(b2.colors[tileIndex(10, 5)]).toBe(0x5f)
    const back = b2.stats.findIndex((s) => s.x === 10 && s.y === 5)
    expect(b2.stats[back].p3).toBe(1)
    expect(passageArrival(r.world, 1, stat)).toMatchObject({ kind: 'match', dest: 2, x: 10, y: 5 })
  })

  it('uses the last match in ZZT column-major order', () => {
    let { world, stat } = passageWorld()
    world = place(world, 2, 40, 3, E.PASSAGE, 0x5f).world
    world = place(world, 2, 40, 20, E.PASSAGE, 0x5f).world
    world = place(world, 2, 12, 22, E.PASSAGE, 0x5f).world
    world = place(world, 2, 50, 2, E.PASSAGE, 0x1f).world // other colour
    expect(passageArrival(world, 1, stat)).toMatchObject({ kind: 'match', x: 40, y: 20, count: 3 })
  })

  it('places the matching passage on the nearest empty cell when the spot is taken', () => {
    let { world, stat } = passageWorld()
    world = place(world, 2, 10, 5, E.SOLID, 0x0e).world
    const r = addMatchingPassage(world, 1, stat)
    expect(r.ok && Math.max(Math.abs(r.x - 10), Math.abs(r.y - 5))).toBe(1)
    expect(nearestEmptyCell(world.boards[2], 10, 5)).not.toEqual({ x: 10, y: 5 })
  })

  it('a destination past the last board re-opens this board', () => {
    const { world, stat } = place(makeWorld(2), 1, 10, 5, E.PASSAGE, 0x5f, { p3: 9 })
    expect(passageArrival(world, 1, stat)).toMatchObject({ kind: 'match', dest: 1, x: 10, y: 5, reopens: true })
    expect(addMatchingPassage(world, 1, stat).ok).toBe(false)
  })
})

describe('board edits', () => {
  it('sets board info and titles immutably', () => {
    const w = makeWorld(2)
    const b = w.boards[1]
    expect(setBoardInfo(b, { isDark: 0 })).toBe(b)
    const d = setBoardInfo(b, { isDark: 1, timeLimitSec: 90 })
    expect(d.info.isDark).toBe(1)
    expect(d.info.timeLimitSec).toBe(90)
    expect(b.info.isDark).toBe(0)
    expect(setBoardTitle(b, 'x'.repeat(60)).title.length).toBe(BOARD_TITLE_MAX)
    expect(() => setBoardInfo({ ...b, parseError: 'bad' }, { isDark: 1 })).toThrow()
  })

  it('classifies exits', () => {
    let w = makeWorld(4)
    const r1 = setExit(w, 1, EXIT_EAST, 2, { reciprocal: true })
    if (!r1.ok) throw new Error(r1.error)
    w = r1.world
    const r2 = setExit(w, 1, EXIT_NORTH, 3)
    if (!r2.ok) throw new Error(r2.error)
    w = r2.world
    w = mapBoard(w, 1, (b) => setBoardInfo(b, { exits: [3, 9, 1, 2] }))
    expect(exitStatus(w, 1, EXIT_EAST)).toMatchObject({ kind: 'twoWay', target: 2 })
    expect(exitStatus(w, 1, EXIT_NORTH)).toMatchObject({ kind: 'oneWay', target: 3, reverse: 0, canMakeTwoWay: true })
    expect(exitStatus(w, 1, EXIT_SOUTH)).toMatchObject({ kind: 'missing', target: 9 })
    expect(exitStatus(w, 1, EXIT_WEST)).toMatchObject({ kind: 'self' })
    const two = makeBoardExitsTwoWay(w, 1)
    expect(two.made).toBe(1)
    expect(two.world.boards[3].info.exits[EXIT_SOUTH]).toBe(1)
  })

  it('adds a linked board with a doorway in both walls', () => {
    const w = makeWorld(2)
    const r = addLinkedBoard(w, 1, EXIT_EAST, { title: 'East', doorway: true })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.index).toBe(2)
    expect(r.twoWay).toBe(true)
    expect(r.world.boards[1].info.exits[EXIT_EAST]).toBe(2)
    expect(r.world.boards[2].info.exits[EXIT_WEST]).toBe(1)
    for (const c of doorwayCells(EXIT_EAST)) expect(r.world.boards[1].elements[tileIndex(c.x, c.y)]).toBe(E.EMPTY)
    for (const c of doorwayCells(EXIT_WEST)) expect(r.world.boards[2].elements[tileIndex(c.x, c.y)]).toBe(E.EMPTY)
    // Without a doorway the border stays.
    const r2 = addLinkedBoard(w, 1, EXIT_NORTH, { title: 'N', doorway: false })
    if (!r2.ok) throw new Error(r2.error)
    expect(r2.world.boards[1].elements[tileIndex(30, 1)]).toBe(E.NORMAL)
    // From the title screen the link is one-way.
    const r3 = addLinkedBoard(w, 0, EXIT_SOUTH, { title: 'S', doorway: false })
    expect(r3.ok && r3.twoWay).toBe(false)
  })
})

describe('stats list', () => {
  function statsWorld(): World {
    let w = makeWorld(2)
    w = place(w, 1, 5, 5, E.LION, 0x0c, { p1: 4 }).world
    w = place(w, 1, 6, 5, E.OBJECT, 0x0f, { p2: 1 }).world
    w = mapBoard(w, 1, (b) => setStatCode(b, 2, '@guard\r#end\r'))
    w = place(w, 1, 7, 5, E.OBJECT, 0x0f).world
    w = mapBoard(w, 1, (b) => bindStats(b, 3, 2))
    w = place(w, 1, 8, 5, E.PASSAGE, 0x1f, { p3: 0 }).world
    return w
  }

  it('builds rows with names, flags and code sizes', () => {
    const rows = buildStatRows(statsWorld().boards[1])
    expect(rows.map(rowName)).toEqual(['Player', 'Lion', '@guard', '@guard', 'Passage → 0'])
    expect(rows[2]).toMatchObject({ locked: true, shared: 2, codeBytes: '@guard\r#end\r'.length })
    expect(rows[3]).toMatchObject({ shared: 2, locked: false })
  })

  it('filters with the §10.5 grammar', () => {
    const rows = buildStatRows(statsWorld().boards[1])
    const names = (q: string) => rows.filter(parseStatFilter(q)).map((r) => r.index)
    expect(names('lion')).toEqual([1])
    expect(names('@guard')).toEqual([2, 3])
    expect(names('code>5')).toEqual([2, 3])
    expect(names('x:7')).toEqual([3])
    expect(names('cyc:3 @guard')).toEqual([2, 3])
    expect(names('#4')).toEqual([4])
    expect(names('p1>3')).toEqual([1])
    expect(names('')).toEqual([0, 1, 2, 3, 4])
  })

  it('sorts the view only', () => {
    const rows = buildStatRows(statsWorld().boards[1])
    expect(sortRows(rows, 'name', 1).map((r) => r.index)).toEqual([2, 3, 1, 4, 0])
    expect(sortRows(rows, 'pos', -1)[0].index).toBe(0)
    expect(rows.map((r) => r.index)).toEqual([0, 1, 2, 3, 4])
  })

  it('counts stats in a selection and finds stacks and bind targets', () => {
    const board = statsWorld().boards[1]
    const mask = new Uint8Array(1500)
    mask[tileIndex(5, 5)] = 1
    mask[tileIndex(6, 5)] = 1
    mask[tileIndex(7, 5)] = 1
    const c = selectionStatCounts(board, mask)
    expect(c.total).toBe(3)
    expect(c.byElement[0]).toMatchObject({ name: 'Object', count: 2 })
    expect(statsAtCell(board, 5, 5)).toEqual([1])
    expect(bindTargets(board, 3).map((t) => t.index)).toEqual([2])
  })
})

describe('diagnostics', () => {
  it('maps core diagnostics to inspector fields', () => {
    let { world, stat } = place(makeWorld(2), 1, 5, 5, E.TRANSPORTER, 0x0f, { cycle: 0 })
    world = place(world, 1, 9, 9, E.BEAR, 0x06, { p1: 10 }).world
    const list = validateBoard(world, 1).map(fromCore)
    const mine = problemsForStat(list, stat, 5, 5)
    const cyc = mine.find((p) => p.rule === 'S-CYC-3')
    expect(cyc?.level).toBe('blocker')
    expect(cyc && fieldOfProblem(cyc)).toBe('cycle')
    const bear = list.find((p) => p.rule === 'S-PARAM')
    expect(bear && fieldOfProblem(bear)).toBe('p1')
    expect(worstLevel(mine)).toBe('blocker')
    expect(levelOf('autofix')).toBe('tidy')
    expect(boardLevelProblems(list).every((p) => p.location.stat === undefined && p.location.x === undefined)).toBe(true)
  })
})
