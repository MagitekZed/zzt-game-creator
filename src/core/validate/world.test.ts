/**
 * World-level rules (04 §3, §8.4, §12): one minimal failing world per rule.
 */

import { describe, expect, it } from 'vitest'
import type { Board, World } from '../model'
import { createBoard } from '../create'
import { E } from '../elements'
import { parseWorld, serializeWorld } from '../format'
import { DEFAULT_PLAYTEST_STEM } from '../playtest'
import { applyFix, validateWorld } from './index'
import { baseWorld, expectFixed, expectNoRule, expectRule, mapBoard, withStat } from './testUtils'

function withInfo(world: World, fields: Partial<World['info']>): World {
  return { ...world, info: { ...world.info, ...fields } }
}

describe('base world', () => {
  it('has no diagnostics at all', () => {
    expect(validateWorld(baseWorld())).toEqual([])
    expect(validateWorld(baseWorld(), { fileStem: 'test' })).toEqual([])
  })
})

describe('W-BC-1 board count (GAME.PAS WorldLoad: BoardData[0..100], no check)', () => {
  it('blocks a world without boards', () => {
    expectRule({ ...baseWorld(), boards: [] }, 'W-BC-1', 'block')
  })
  it('blocks more than 101 boards', () => {
    const w = baseWorld()
    const extra: Board[] = Array.from({ length: 100 }, () => createBoard('X'))
    expectRule({ ...w, boards: [...w.boards, ...extra] }, 'W-BC-1', 'block')
  })
  it('accepts exactly 101 boards', () => {
    const w = baseWorld()
    const extra: Board[] = Array.from({ length: 98 }, () => createBoard('X'))
    expectNoRule({ ...w, boards: [...w.boards, ...extra] }, 'W-BC-1')
  })
})

describe('W-HDR header fields', () => {
  it('W-HDR-1 auto-fixes the legacy header layout (WorldLoad L720–732)', () => {
    const w: World = { ...baseWorld(), headerFormat: 'legacy' }
    const d = expectRule(w, 'W-HDR-1', 'autofix')
    expect(expectFixed(w, d).headerFormat).toBe('zzt32')
  })
  it('W-HDR-2 blocks a starting board that does not exist (GameTitleLoop, BoardOpen L222–225)', () => {
    expectFixed(withInfo(baseWorld(), { currentBoard: 7 }), expectRule(withInfo(baseWorld(), { currentBoard: 7 }), 'W-HDR-2', 'block'))
    expectRule(withInfo(baseWorld(), { currentBoard: -1 }), 'W-HDR-2', 'block')
  })
  it('W-HDR-2 warns when play starts on the title screen', () => {
    const w = withInfo(baseWorld(), { currentBoard: 0 })
    const d = expectRule(w, 'W-HDR-2', 'warn')
    expect(expectFixed(w, d).info.currentBoard).toBe(1)
  })
  it('W-HDR-3 auto-fixes IsSave', () => {
    const w = withInfo(baseWorld(), { isSave: 1 })
    expect(expectFixed(w, expectRule(w, 'W-HDR-3', 'autofix')).info.isSave).toBe(0)
  })
  it('W-HDR-5 warns on health <= 0 and negative counters, auto-fixes non-boolean keys', () => {
    expectRule(withInfo(baseWorld(), { health: 0 }), 'W-HDR-5', 'warn')
    expectRule(withInfo(baseWorld(), { ammo: -1 }), 'W-HDR-5', 'warn')
    expectRule(withInfo(baseWorld(), { score: -5 }), 'W-HDR-5', 'warn')
    const w = withInfo(baseWorld(), { keys: [0, 2, 0, 0, 0, 0, 255] })
    const fixed = expectFixed(w, expectRule(w, 'W-HDR-5', 'autofix'))
    expect(fixed.info.keys).toEqual([0, 1, 0, 0, 0, 0, 1])
  })
  it('W-HDR-6 warns on a lit torch or energizer at start', () => {
    const w = withInfo(baseWorld(), { torchTicks: 50 })
    expectFixed(w, expectRule(w, 'W-HDR-6', 'warn'))
    expectRule(withInfo(baseWorld(), { energizerTicks: 3 }), 'W-HDR-6', 'warn')
  })
  it('W-HDR-7 auto-fixes the run-time timers', () => {
    const w = withInfo(baseWorld(), { boardTimeSec: 4, boardTimeHsec: 1234 })
    const fixed = expectFixed(w, expectRule(w, 'W-HDR-7', 'autofix'))
    expect([fixed.info.boardTimeSec, fixed.info.boardTimeHsec]).toEqual([0, 0])
  })
  it('W-HDR-8 explains a preset SECRET flag', () => {
    expectRule(withInfo(baseWorld(), { flags: ['SECRET', '', '', '', '', '', '', '', '', ''] }), 'W-HDR-8', 'info')
  })
  it('W-HDR-9 auto-fixes unk1 and non-zero header padding (WorldSave zero-fills, L780)', () => {
    const w = withInfo(baseWorld(), { unk1: 9 })
    expect(expectFixed(w, expectRule(w, 'W-HDR-9', 'autofix')).info.unk1).toBe(0)

    const bytes = serializeWorld(baseWorld(), { mode: 'clean' })
    bytes[0x150] = 0xaa // header padding (0x117..0x1FF)
    bytes[0x10a] = 0x01 // TWorldInfo.unkPad
    const parsed = parseWorld(bytes).world
    const d = expectRule(parsed, 'W-HDR-9', 'autofix')
    const fixed = expectFixed(parsed, d)
    const out = serializeWorld(fixed, { mode: 'preserve' })
    expect(out[0x150]).toBe(0)
    expect(out[0x10a]).toBe(0)
  })
})

describe('W-NAME world name versus file name (GameTitleLoop reloads by Name, L1635–1645)', () => {
  it('W-NAME-1 auto-fixes Name to the file stem', () => {
    const d = expectRule(baseWorld(), 'W-NAME-1', 'autofix', { fileStem: 'quest' })
    const fixed = expectFixed(baseWorld(), d, { fileStem: 'quest' })
    expect(fixed.info.name).toBe('QUEST')
    // Without the stem the fix cannot know the name.
    const w0 = baseWorld()
    expect(applyFix(w0, d)).toBe(w0)
  })
  it('W-NAME-1 warns about an empty Name when no file name is known', () => {
    expectRule(withInfo(baseWorld(), { name: '' }), 'W-NAME-1', 'warn')
  })
  it('W-NAME-2 blocks file names DOS cannot store and warns on characters ZZT cannot type', () => {
    expectRule(baseWorld(), 'W-NAME-2', 'block', { fileStem: 'TOOLONGNAME' })
    expectRule(baseWorld(), 'W-NAME-2', 'block', { fileStem: 'A B' })
    expectRule(baseWorld(), 'W-NAME-2', 'block', { fileStem: '' })
    expectRule(baseWorld(), 'W-NAME-2', 'warn', { fileStem: 'MY_GAME' })
    expectNoRule(baseWorld(), 'W-NAME-2', { fileStem: 'MY-GAME2' })
    expectRule(withInfo(baseWorld(), { name: 'MY WORLD' }), 'W-NAME-2', 'warn')
  })
  it('W-NAME-2 blocks a name field whose length byte exceeds 20 (01 §6.1)', () => {
    const bytes = serializeWorld(baseWorld(), { mode: 'clean' })
    bytes[4 + 25] = 30 // TWorldInfo.Name length byte
    const parsed = parseWorld(bytes).world
    const d = expectRule(parsed, 'W-NAME-2', 'block')
    const fixed = expectFixed(parsed, d)
    expect(serializeWorld(fixed, { mode: 'preserve' })[4 + 25]).toBeLessThanOrEqual(20)
  })
  it('W-NAME-3 only explains (info) an official name the file already has, e.g. the official world opened from TOWN.ZZT', () => {
    const town = withInfo(baseWorld(), { name: 'TOWN' })
    const d = expectRule(town, 'W-NAME-3', 'info', { fileStem: 'town' })
    expectNoRule(town, 'W-NAME-3', { fileStem: 'QUEST' })
    // Same when Name does not match the stem yet (W-NAME-1 rewrites it on save).
    expectRule(baseWorld(), 'W-NAME-3', 'info', { fileStem: 'DEMO' })
    expect(validateWorld(town, { fileStem: 'TOWN' }).some((x) => x.rule === 'W-NAME-3' && x.severity === 'warn')).toBe(false)
    // ZZT's "W" list shows the description instead of the FILE NAME; the .HI file is shared; the playtest copy is ZGCTEST.
    expect(d.explanation).toMatch(/instead of the file name TOWN/)
    expect(d.explanation).not.toMatch(/your title/)
    expect(d.explanation).toMatch(/TOWN\.HI/)
    // The in-browser playtest copy has its own name, so it never shares TOWN.HI (kept in step with core/playtest).
    expect(d.explanation).toContain(`named ${DEFAULT_PLAYTEST_STEM}`)
  })
  it('W-NAME-3 warns when a world without a file name yet has an official Name (saving would use it as the file name)', () => {
    const d = expectRule(withInfo(baseWorld(), { name: 'DEMO' }), 'W-NAME-3', 'warn')
    expect(d.explanation).toMatch(/DEMO\.ZZT/)
    expect(d.explanation).toMatch(/instead of the file name DEMO/)
    expectRule(withInfo(baseWorld(), { name: 'best' }), 'W-NAME-3', 'warn')
    expectNoRule(withInfo(baseWorld(), { name: 'TOWNS' }), 'W-NAME-3')
  })
})

describe('O-FLAG preset flags (OOP.PAS WorldGetFlagPosition, OopReadWord)', () => {
  const flags = (...f: string[]): string[] => [...f, ...Array.from({ length: 10 - f.length }, () => '')]
  it('O-FLAG-2 auto-fixes lower case', () => {
    const w = withInfo(baseWorld(), { flags: flags('door1Open') })
    const fixed = expectFixed(w, expectRule(w, 'O-FLAG-2', 'autofix'))
    expect(fixed.info.flags[0]).toBe('DOOR1OPEN')
  })
  it('O-FLAG-2 blocks flags over 20 characters', () => {
    const w = withInfo(baseWorld(), { flags: flags('ABCDEFGHIJKLMNOPQRSTUVWXYZ') })
    const fixed = expectFixed(w, expectRule(w, 'O-FLAG-2', 'block'))
    expect(fixed.info.flags[0]).toBe('ABCDEFGHIJKLMNOPQRST')
  })
  it('O-FLAG-2 warns on names ZZT-OOP cannot write, digit-first names and duplicates', () => {
    expectRule(withInfo(baseWorld(), { flags: flags('HAS KEY') }), 'O-FLAG-2', 'warn')
    expectRule(withInfo(baseWorld(), { flags: flags('1UP') }), 'O-FLAG-2', 'warn')
    expectRule(withInfo(baseWorld(), { flags: flags('KEY', 'KEY') }), 'O-FLAG-2', 'warn')
    expectNoRule(withInfo(baseWorld(), { flags: flags('HAS_KEY', 'A:B') }), 'O-FLAG-2')
  })
  it('O-FLAG-3 warns on condition words', () => {
    expectRule(withInfo(baseWorld(), { flags: flags('ANY') }), 'O-FLAG-3', 'warn')
    expectRule(withInfo(baseWorld(), { flags: flags('ALLIGNED') }), 'O-FLAG-3', 'warn')
  })
})

describe('W-MEM-1 memory budget (04 §3.5)', () => {
  it('warns when the estimate exceeds the target profile', () => {
    expectRule(baseWorld(), 'W-MEM-1', 'warn', { memoryFreeBytes: 10_000 })
    expectNoRule(baseWorld(), 'W-MEM-1')
  })
  it('warns (strongly) above about 420 KB of file', () => {
    const code = `${'\'filler\r'.repeat(1900)}`
    const heavy = withStat(createBoard('Heavy'), 10, 10, E.OBJECT, 0x0e, { code })
    const w = baseWorld()
    const world: World = { ...w, boards: [...w.boards, ...Array.from({ length: 30 }, () => heavy)] }
    const ds = validateWorld(world, { memoryFreeBytes: 10_000_000 }).filter((d) => d.rule === 'W-MEM-1')
    expect(ds.length).toBe(1)
    expect(ds[0]?.message).toMatch(/420 KB/)
  })
})

describe('fixes are pure', () => {
  it('applyFix never mutates its input', () => {
    const w = mapBoard(withInfo(baseWorld(), { isSave: 1, flags: ['abc', '', '', '', '', '', '', '', '', ''] }), 1, (b) => b)
    const snapshot = JSON.stringify(w.info)
    for (const d of validateWorld(w)) applyFix(w, d)
    expect(JSON.stringify(w.info)).toBe(snapshot)
  })
})
