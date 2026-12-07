import { describe, expect, it } from 'vitest'
import { createWorld, createBoard } from '../../core/create'
import { E } from '../../core/elements'
import { EXIT_EAST, EXIT_WEST, tileIndex } from '../../core/model'
import type { World } from '../../core/model'
import { parseWorld, serializeWorld, serializeBoard } from '../../core/format'
import { canSave, validateWorld } from '../../core/validate'
import { bstrToUnicode } from '../../core/cp437'
import { MemoryKv, isQuotaError } from './kv'
import {
  checkWorldName,
  dropMessage,
  fileKind,
  filterNameInput,
  firstBytesHex,
  isValidStem,
  sanitizeStem,
  stemOf,
  worldFileName,
} from './naming'
import { buildNewWorld } from './templates'
import { analyzeOpen, boardsRewritten, hasLegacyHeader, isProtectedWorld, seriousIssues } from './openWorld'
import { formatSize, prepareSave, saveBlockers } from './saveFlow'
import { demoBytes, exampleBytes } from './testUtils'
import { SAMPLE_FILES } from './runtime'

describe('MemoryKv', () => {
  it('stores, lists by prefix in key order, deletes and batches', async () => {
    const kv = new MemoryKv()
    await kv.put('snapshots', 'a|2', 2)
    await kv.put('snapshots', 'a|1', 1)
    await kv.put('snapshots', 'b|1', 3)
    expect(await kv.getAll('snapshots', 'a|')).toEqual([1, 2])
    expect(await kv.keys('snapshots')).toEqual(['a|1', 'a|2', 'b|1'])
    await kv.batch([
      { type: 'delete', store: 'snapshots', key: 'a|1' },
      { type: 'put', store: 'worlds', key: 'x', value: 'w' },
    ])
    expect(await kv.keys('snapshots', 'a|')).toEqual(['a|2'])
    expect(await kv.get('worlds', 'x')).toBe('w')
  })

  it('can simulate a full disk', async () => {
    const kv = new MemoryKv()
    kv.failWritesWith = new DOMException('full', 'QuotaExceededError')
    await expect(kv.put('worlds', 'x', 1)).rejects.toSatisfy(isQuotaError)
    expect(isQuotaError(new Error('x'))).toBe(false)
  })
})

describe('naming', () => {
  it('filters typed names like ZZT’s file prompt', () => {
    expect(filterNameInput('castle')).toEqual({ value: 'CASTLE', rejected: false })
    expect(filterNameInput('My Castle!')).toEqual({ value: 'MYCASTLE', rejected: 'char' })
    expect(filterNameInput('ABCDEFGHI')).toEqual({ value: 'ABCDEFGH', rejected: 'length' })
    expect(filterNameInput('cave-2')).toEqual({ value: 'CAVE-2', rejected: false })
  })

  it('checks names with core rules and warns on official names', () => {
    expect(checkWorldName('CASTLE')).toEqual({ ok: true })
    expect(checkWorldName('').ok).toBe(false)
    expect(checkWorldName('MY_WORLD').ok).toBe(false)
    expect(checkWorldName('TOOLONGNAME').ok).toBe(false)
    const town = checkWorldName('town')
    expect(town.ok).toBe(true)
    expect(town.warning).toMatch(/one of ZZT's own worlds/)
  })

  it('derives stems, kinds and file names', () => {
    expect(stemOf('castle.zzt')).toBe('CASTLE')
    expect(stemOf('C:\\games\\My Castle.zzt')).toBe('MY CASTLE')
    expect(isValidStem('MY CASTLE')).toBe(false)
    expect(isValidStem('DUNGEON')).toBe(true)
    expect(fileKind('A.ZZT')).toBe('zzt')
    expect(fileKind('a.sav')).toBe('sav')
    expect(fileKind('a.Brd')).toBe('brd')
    expect(fileKind('a.png')).toBeNull()
    expect(fileKind('README')).toBeNull()
    expect(worldFileName('castle')).toBe('CASTLE.ZZT')
    expect(sanitizeStem('My Cave #2')).toBe('MYCAVE2')
    expect(sanitizeStem('***', 'BOARD3')).toBe('BOARD3')
    expect(firstBytesHex(new Uint8Array([0xfe, 0xff, 1]))).toBe('FE FF')
  })

  it('words the drop veil per file kind', () => {
    expect(dropMessage(null, true).ok).toBe(true)
    expect(dropMessage(['CASTLE.ZZT'], false)).toEqual({ text: 'Drop to open', name: 'CASTLE.ZZT', ok: true })
    expect(dropMessage(['CAVE.BRD'], true).text).toBe('Drop to add as a new board')
    expect(dropMessage(['CAVE.BRD'], false).ok).toBe(false)
    expect(dropMessage(['photo.png'], true)).toEqual({ text: 'Not a ZZT file (.zzt, .brd, .sav)', name: 'photo.png', ok: false })
  })
})

function blockers(w: World): string[] {
  return validateWorld(w)
    .filter((d) => d.severity === 'block')
    .map((d) => `${d.rule}: ${d.message}`)
}

describe('templates (§15.2)', () => {
  it('title screen + first board: named, board 1 starts, name written in blue text on row 8', () => {
    const w = buildNewWorld({ name: 'castle' })
    expect(bstrToUnicode(w.info.name)).toBe('CASTLE')
    expect(w.boards).toHaveLength(2)
    expect(w.info.currentBoard).toBe(1)
    const title = w.boards[0]
    const x = Math.floor((60 - 6) / 2) + 1
    expect(title.elements[tileIndex(x, 8)]).toBe(E.TEXT_BLUE)
    expect(String.fromCharCode(title.colors[tileIndex(x, 8)])).toBe('C')
    expect(blockers(w)).toEqual([])
  })

  it('every template is already tidy (clean export has nothing to normalise)', () => {
    for (const start of ['titleAndBoard', 'starter', 'blank'] as const) {
      const w = buildNewWorld({ name: 'TIDY', start })
      expect(validateWorld(w, { fileStem: 'TIDY' }).filter((d) => d.severity === 'autofix' || d.severity === 'block').map((d) => d.rule)).toEqual([])
    }
  })

  it('can leave the title screen untouched', () => {
    const w = buildNewWorld({ name: 'A', writeNameOnTitle: false })
    expect(w.boards[0].elements).toEqual(createWorld().boards[0].elements)
  })

  it('blank is exactly WorldCreate (named)', () => {
    const w = buildNewWorld({ name: 'B', start: 'blank', writeNameOnTitle: false })
    expect(w.boards).toHaveLength(1)
    expect(w.info.currentBoard).toBe(0)
  })

  it('starter adventure: three linked rooms with doorways, key + matching door, lion, talking object; saves without blockers', () => {
    const w = buildNewWorld({ name: 'STARTER', start: 'starter' })
    expect(w.boards).toHaveLength(4)
    expect(w.info.currentBoard).toBe(1)
    expect(w.boards[1].info.exits[EXIT_EAST]).toBe(2)
    expect(w.boards[2].info.exits[EXIT_WEST]).toBe(1)
    expect(w.boards[2].info.exits[EXIT_EAST]).toBe(3)
    expect(w.boards[3].info.exits[EXIT_WEST]).toBe(2)
    // Doorways: border erased where the rooms meet.
    expect(w.boards[1].elements[tileIndex(60, 12)]).toBe(E.EMPTY)
    expect(w.boards[3].elements[tileIndex(1, 12)]).toBe(E.EMPTY)
    // Key colour mod 8 matches the door's background.
    const key = w.boards[1].colors[tileIndex(44, 18)]
    expect(w.boards[1].elements[tileIndex(44, 18)]).toBe(E.KEY)
    const door = w.boards[2].colors[tileIndex(60, 12)]
    expect(w.boards[2].elements[tileIndex(60, 12)]).toBe(E.DOOR)
    expect(key % 8).toBe((door >> 4) % 8)
    expect(w.boards[2].elements[tileIndex(30, 6)]).toBe(E.LION)
    const obj = w.boards[1].stats.find((s) => s.code.includes(':touch'))
    expect(obj).toBeDefined()
    expect(blockers(w)).toEqual([])
    expect(canSave(w, { fileStem: 'STARTER' }).ok).toBe(true)
    // Writes and reads back.
    const back = parseWorld(serializeWorld(w, { mode: 'clean' })).world
    expect(back.boards).toHaveLength(4)
  })
})

describe('analyzeOpen (§15.3, §19)', () => {
  it('opens the demo world without serious issues', () => {
    const a = analyzeOpen('DEMO.ZZT', demoBytes())
    expect(a.kind).toBe('world')
    if (a.kind !== 'world') return
    expect(a.truncated).toEqual([])
    expect(seriousIssues(a.issues)).toEqual([])
    expect(hasLegacyHeader(a.issues)).toBe(false)
    expect(boardsRewritten(a.world)).toBe(0)
  })

  it('opens the bundled example game as it is: no issues, nothing rewritten, nothing to fix', () => {
    expect(SAMPLE_FILES.example).toBe('INKWELL.ZZT')
    const a = analyzeOpen(SAMPLE_FILES.example, exampleBytes())
    expect(a.kind).toBe('world')
    if (a.kind !== 'world') return
    expect(a.truncated).toEqual([])
    expect(a.issues).toEqual([])
    expect(boardsRewritten(a.world)).toBe(0)
    expect(bstrToUnicode(a.world.info.name)).toBe('INKWELL')
    expect(isProtectedWorld(a.world)).toBe(false)
    expect(validateWorld(a.world, { fileStem: 'INKWELL' }).filter((d) => d.severity !== 'info')).toEqual([])
  })

  it('classifies .SAV and .BRD by extension', () => {
    expect(analyzeOpen('GAME.SAV', demoBytes()).kind).toBe('sav')
    expect(analyzeOpen('CAVE.BRD', new Uint8Array(4)).kind).toBe('brd')
  })

  it('explains files that are not ZZT worlds', () => {
    const short = analyzeOpen('X.ZZT', new Uint8Array([0xfe, 0xff, 0]))
    expect(short).toMatchObject({ kind: 'error', title: "This doesn't look like a ZZT world" })
    if (short.kind === 'error') expect(short.detail).toBe('First bytes FE FF (ZZT 3.2 worlds start with FF FF).')
    const bytes = demoBytes().slice()
    bytes[0] = 0xfe // -2: Super ZZT
    expect(analyzeOpen('SZ.ZZT', bytes)).toMatchObject({ kind: 'error', title: 'Made for Super ZZT' })
    expect(analyzeOpen('photo.png', demoBytes())).toMatchObject({ kind: 'error', title: 'Not a ZZT file' })
  })

  it('reports boards cut short', () => {
    const full = demoBytes()
    const cut = full.slice(0, full.length - 200)
    const a = analyzeOpen('CUT.ZZT', cut)
    expect(a.kind).toBe('world')
    if (a.kind !== 'world') return
    expect(a.truncated.length).toBe(1)
    expect(a.truncated[0].expected).toBeGreaterThan(a.truncated[0].found ?? 0)
  })

  it('counts boards a preserve save rewrites', () => {
    const a = analyzeOpen('DEMO.ZZT', demoBytes())
    if (a.kind !== 'world') throw new Error('expected a world')
    const edited: World = { ...a.world, boards: [...a.world.boards, createBoard('New')] }
    expect(boardsRewritten(edited)).toBe(1)
    // Unchanged boards serialize to their raw bytes.
    expect(serializeBoard(a.world.boards[1], 'preserve')).toEqual(a.world.boards[1].raw?.block)
  })

  it('detects protected worlds', () => {
    const w = createWorld()
    expect(isProtectedWorld(w)).toBe(false)
    expect(isProtectedWorld({ ...w, info: { ...w.info, isSave: 1 } })).toBe(true)
    const flags = w.info.flags.slice()
    flags[3] = 'SECRET'
    expect(isProtectedWorld({ ...w, info: { ...w.info, flags } })).toBe(true)
  })
})

describe('prepareSave (§14.5, §15.4)', () => {
  it('preserve mode writes an opened world back byte for byte', () => {
    const bytes = demoBytes()
    const { world } = parseWorld(bytes)
    const r = prepareSave(world, { mode: 'preserve', stem: 'DEMO' })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.bytes).toEqual(bytes)
    expect(r.rewritten).toBe(0)
  })

  it('clean mode applies tidy-ups to the written copy only', () => {
    const w = buildNewWorld({ name: 'TIDY' })
    const board = w.boards[1]
    const messy: World = { ...w, boards: [w.boards[0], { ...board, info: { ...board.info, message: 'hi' } }] }
    const r = prepareSave(messy, { mode: 'clean', stem: 'TIDY' })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.tidied.length).toBeGreaterThan(0)
    expect(parseWorld(r.bytes).world.boards[1].info.message).toBe('')
    expect(messy.boards[1].info.message).toBe('hi')
  })

  it('refuses worlds with blockers and names them', () => {
    const w = buildNewWorld({ name: 'BAD' })
    const b = w.boards[1]
    // Remove the player's stat: S-CNT / player rules block saving.
    const broken: World = { ...w, boards: [w.boards[0], { ...b, stats: [] }] }
    const r = prepareSave(broken, { mode: 'preserve', stem: 'BAD' })
    expect(r.ok).toBe(false)
    if (r.ok || r.reason !== 'blocked') throw new Error('expected blocked')
    expect(r.blocking.length).toBeGreaterThan(0)
    expect(saveBlockers(broken, 'preserve', 'BAD').length).toBe(r.blocking.length)
  })

  it('renames the written copy when asked', () => {
    const w = buildNewWorld({ name: 'ONE' })
    const r = prepareSave(w, { mode: 'clean', stem: 'TWO', renameCopy: true })
    if (!r.ok) throw new Error('expected ok')
    expect(bstrToUnicode(parseWorld(r.bytes).world.info.name)).toBe('TWO')
    expect(bstrToUnicode(w.info.name)).toBe('ONE')
  })

  it('formats sizes', () => {
    expect(formatSize(912)).toBe('912 bytes')
    expect(formatSize(86_000)).toBe('84 KB')
  })
})
