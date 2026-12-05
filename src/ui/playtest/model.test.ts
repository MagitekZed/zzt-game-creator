import { describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { ZZT_KEY_HELP } from '../../playtest/keys'
import { DEFAULT_PLAYTEST_OPTIONS } from '../../state/slices/playtest'
import { storeWith, withStat, withTile, worldWithBoards } from '../../state/testUtils'
import {
  checkFlagName,
  cursorStartInfo,
  describeOverrides,
  deviceScaleFor,
  emulatorCssSize,
  fitDeviceScale,
  keyCaption,
  originText,
  parseCount,
  presetFlags,
  statusChip,
  worldDisplayName,
  worldFlagNames,
  zoomFits,
} from './model'
import { noteDurationMs } from './RunNotes'

describe('emulator scale (§17.2 device-integer)', () => {
  it('1080p beside the 300 px cheat sheet fits 2× = 1280 × 700', () => {
    // 1920 − 300 − 32 padding, 960 − 44 − 32.
    expect(fitDeviceScale(1588, 884, 1)).toBe(2)
    expect(emulatorCssSize(2, 1)).toEqual({ width: 1280, height: 700 })
  })

  it('uses whole device pixels at fractional DPR', () => {
    // DPR 1.5: device scale 3 = 1920 × 1050 device px = 1280 × 700 CSS.
    expect(fitDeviceScale(1300, 720, 1.5)).toBe(3)
    expect(emulatorCssSize(3, 1.5)).toEqual({ width: 1280, height: 700 })
    expect(deviceScaleFor('1x', 1300, 720, 1.5)).toBe(2)
    expect(deviceScaleFor('2x', 1300, 720, 1.5)).toBe(3)
  })

  it('never goes below 1 and caps fixed zooms at Fit', () => {
    expect(fitDeviceScale(100, 100, 1)).toBe(1)
    expect(fitDeviceScale(0, 0, 1)).toBe(1)
    expect(deviceScaleFor('2x', 900, 500, 1)).toBe(1)
    expect(zoomFits('2x', 900, 500, 1)).toBe(false)
    expect(zoomFits('1x', 900, 500, 1)).toBe(true)
    expect(zoomFits('fit', 10, 10, 1)).toBe(true)
  })
})

describe('titles', () => {
  it('names the world by its file, else its header name', () => {
    const w = worldWithBoards(2)
    const store = storeWith({ ...w, info: { ...w.info, name: '' } })
    expect(worldDisplayName(store.getState())).toBe('Untitled')
    store.getState().doc.loadWorld({ ...w, info: { ...w.info, name: 'quest' } }, undefined, { fileName: null, mode: 'clean' })
    expect(worldDisplayName(store.getState())).toBe('QUEST')
    store.getState().doc.loadWorld(store.getState().doc.world, undefined, { fileName: 'castle.zzt', mode: 'preserve' })
    expect(worldDisplayName(store.getState())).toBe('CASTLE')
  })

  it('describes the origin', () => {
    const w = worldWithBoards(3)
    expect(originText(w, { kind: 'board', boardIndex: 1 })).toBe('from 1 Board 1')
    expect(originText(w, { kind: 'cursor', boardIndex: 2, x: 12, y: 7 })).toBe('from 2 Board 2 · (12, 7)')
    expect(originText(w, { kind: 'world', boardIndex: 0 })).toMatch(/^world start · 0 /)
  })

  it('describes overrides in plain words', () => {
    expect(describeOverrides({})).toBe('')
    expect(describeOverrides({ health: 200, keys: [true, false, false, true, false, false, false], flags: [] })).toBe(
      'health 200, keys: Blue, Red, no flags',
    )
  })
})

describe('status chip (§17.2 boot steps)', () => {
  const base = { status: 'booting' as const, confirmed: null, origin: { kind: 'board' as const, boardIndex: 3 }, stopping: false, options: DEFAULT_PLAYTEST_OPTIONS }
  it('walks the boot steps', () => {
    expect(statusChip({ ...base, step: 'build' }).label).toBe('Building test copy…')
    expect(statusChip({ ...base, step: 'start' }).label).toBe('Starting ZZT…')
    const p = statusChip({ ...base, step: 'pressP' })
    expect(p.label).toBe('Pressing P in 1.0 s')
    expect(p.countdownMs).toBe(1000)
    expect(statusChip({ ...base, status: 'running', step: 'playing', confirmed: true })).toEqual({ label: 'Playing · from board 3', tone: 'ok' })
    expect(statusChip({ ...base, status: 'running', step: 'playing', confirmed: false }).tone).toBe('attention')
    expect(statusChip({ ...base, status: 'running', step: 'title' }).label).toBe('Title screen · press P to play')
    expect(statusChip({ ...base, status: 'error', step: 'start' }).tone).toBe('error')
    expect(statusChip({ ...base, stopping: true, step: 'playing' }).label).toBe('Returning to the editor…')
  })
})

describe('cheat sheet key captions', () => {
  it('splits keys.ts labels into keycaps', () => {
    expect(keyCaption('Shift + Arrows')).toEqual({ chords: [['Shift', 'Arrows']] })
    expect(keyCaption('Q / Esc')).toEqual({ chords: [['Q'], ['Esc']] })
    expect(keyCaption('Arrows (or 8 4 6 2)')).toEqual({ chords: [['Arrows']], extra: 'or 8 4 6 2' })
    expect(keyCaption('N / Esc')).toEqual({ chords: [['N'], ['Esc']] })
  })

  it('handles every in-game key label', () => {
    for (const k of ZZT_KEY_HELP) expect(keyCaption(k.keys).chords.length).toBeGreaterThan(0)
  })
})

describe('Play with… form', () => {
  it('parses counters: blank = world value, whole int16 numbers only', () => {
    expect(parseCount('')).toEqual({ ok: true, value: undefined })
    expect(parseCount(' 250 ')).toEqual({ ok: true, value: 250 })
    expect(parseCount('-5')).toEqual({ ok: true, value: -5 })
    expect(parseCount('1.5').ok).toBe(false)
    expect(parseCount('abc').ok).toBe(false)
    expect(parseCount('40000').ok).toBe(false)
  })

  it('lists the flags the world uses and presets; checks new names with core rules', () => {
    let w = worldWithBoards(2)
    w = { ...w, info: { ...w.info, flags: ['DOOR', '', '', '', '', '', '', '', '', ''] } }
    w = withStat(withTile(w, 1, 10, 10, E.OBJECT, 0x0f), 1, { x: 10, y: 10, code: '@guard\r#set SEEN\r#if KEY1 end\r#end\r:end\r#clear DOOR\r' })
    expect(worldFlagNames(w)).toEqual(['DOOR', 'KEY1', 'SEEN'])
    expect(presetFlags(w)).toEqual(['DOOR'])
    expect(checkFlagName(w, 'gate_2')).toEqual({ ok: true, flag: 'GATE_2' })
    expect(checkFlagName(w, '2GATE').ok).toBe(false)
    expect(checkFlagName(w, 'A B').ok).toBe(false)
    expect(checkFlagName(w, '').ok).toBe(false)
  })
})

describe('cursorStartInfo (§17.1)', () => {
  it('is disabled on the player and warns when a stat would be removed', () => {
    const store = storeWith(withStat(withTile(worldWithBoards(2), 1, 20, 10, E.LION, 0x0c), 1, { x: 20, y: 10 }))
    store.getState().editor.switchBoard(1)
    const p = store.getState().doc.world.boards[1].stats[0]
    store.getState().editor.setCursor(p.x, p.y)
    expect(cursorStartInfo(store.getState()).onPlayer).toBe(true)
    store.getState().editor.setCursor(20, 10)
    const info = cursorStartInfo(store.getState())
    expect(info.onPlayer).toBe(false)
    expect(info.warning).toBe('The lion at (20, 10) is removed for this test only.')
    store.getState().editor.setCursor(5, 5)
    expect(cursorStartInfo(store.getState()).warning).toBeNull()
  })
})

describe('run notes', () => {
  it('stay at least 3 s and at most 10 s', () => {
    expect(noteDurationMs([])).toBe(3000)
    expect(noteDurationMs(['x'.repeat(50)])).toBe(5000)
    expect(noteDurationMs(['x'.repeat(1000)])).toBe(10_000)
  })
})
