/**
 * Stat tracking by identity (BUILD-PLAN §7.3): every failure case reported in
 * Stage 4 and Stage 5 (S4:*, S5:*), reproduced on the real store and the real
 * operations (core ops through doc.apply, the editor's floats with both the
 * state slice's CORE_FLOAT_OPS and the app's TOOL_FLOAT_OPS, the clipboard
 * service, board operations, the code session), plus copy / paste, Duplicate
 * board, cross-board Cut + Paste, bind owners, Inspector X/Y, Move over other
 * stats, board renumbering with open code tabs and history jumps.
 *
 * Each test also runs with a repair listener that fails on any identity the
 * safety net had to repair (a duplicate or a member's program identity): the
 * operations themselves must keep identities right.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Board, World } from '../../core/model'
import { EXIT_EAST, EXIT_WEST, tileIndex } from '../../core/model'
import { E } from '../../core/elements'
import { bindStats, eraseTile, moveStat, placeElement, reorderStat, setExit, setStatCode, statAt, unbindStat, updateStat } from '../../core/ops'
import { codeOwner } from '../../core/ops/binds'
import { withStat, withTile, worldWithBoards } from '../testUtils'
import type { AppStore, RootState } from '../store'
import { rectSelection } from '../slices/editor'
import { NO_BOARD, clipIdentityTokens, identityCounters, lastSeen, locateProgram, programIdAt, resetIdentityCounters, setIdentityRepairListener } from '../identity'
import { historyTimeline } from '../slices/history'
import { programRefAt } from '../slices/code'
import { selectInspectedStat, selectInspectedTile } from '../selectors'
import type { UiDiagnostic } from '../types'
import {
  DEFAULT_PROBLEMS_FILTER,
  boardTitle,
  buildProblemsModel,
  canLocate,
  codeSuppressions,
  ignoredLintSuppressions,
  lineSuppressedDiagnostics,
  locateDiagnostic,
  locateTargetFor,
  locationCaption,
  objectName,
  parkedIgnoreDiagnostics,
  programOwner,
  suppressionKey,
} from './index'
import { setup, demoWorld, resetToolGlobals } from '../../ui/tools/__tests__/helpers'
import type { TestEnv } from '../../ui/tools/__tests__/helpers'
import { storeWith } from '../testUtils'
import { clipboardClip, clipHtml, copyToClipboard, handleCopyEvent, handlePasteEvent, pasteClipAsFloat } from '../../ui/tools/clipboardService'
import type { ClipboardEventLike } from '../../ui/tools/clipboardService'
import { addLinkedBoard, addNewBoard, deleteBoardAt, duplicateBoardAt, moveBoardTo, useAsTitleScreen } from '../../ui/boards/boardOps'
import { CodeSession, programCode } from '../../ui/code/session'
import { commitFloatWithoutStats } from '../../ui/tools/selectionService'
import { floatWithoutStats } from '../../ui/tools/floatOps'
import { inspectCell } from '../../ui/tools/tools/common'

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

type Get = () => RootState

let env: TestEnv | null = null
let plain: AppStore | null = null

beforeEach(() => {
  resetIdentityCounters()
  setIdentityRepairListener((kind, detail) => {
    throw new Error(`identity repair (${kind}): ${detail}`)
  })
})

afterEach(() => {
  setIdentityRepairListener(null)
  env?.dispose()
  env = null
  plain = null
  resetToolGlobals()
})

/** The app's float ops (TOOL_FLOAT_OPS: a Move keeps stat indices) on a store holding `world`, or the slice's CORE_FLOAT_OPS (a Move appends). */
function open(world: World, ops: 'tool' | 'core' = 'tool', boardIndex = 1): Get {
  if (ops === 'tool') {
    env = setup({ world, boardIndex })
    return env.get
  }
  plain = storeWith(world)
  plain.getState().editor.switchBoard(boardIndex)
  return plain.getState
}

function object(w: World, b: number, x: number, y: number, code: string): World {
  return withStat(withTile(w, b, x, y, E.OBJECT, 0x0f), b, { x, y, code, cycle: 3 })
}

function mapBoard(w: World, b: number, f: (board: Board) => Board): World {
  const boards = w.boards.slice()
  boards[b] = f(boards[b] as Board)
  return { ...w, boards }
}

function edit(get: Get, label: string, b: number, f: (board: Board) => Board): void {
  expect(get().doc.apply(label, (w) => mapBoard(w, b, f))).toBe(true)
}

const ALL_LEVELS = { blocker: true, error: true, warning: true, tidy: true, info: true, style: true } as const

function label(world: World, d: UiDiagnostic): string {
  if (d.parked) return `${d.rule} parked`
  if (d.codeRef) return `${d.rule} @${objectName(world, d.codeRef.board, d.codeRef.stat) ?? `#${d.codeRef.stat}`}`
  return `${d.rule} B${d.location.board}(${d.location.x},${d.location.y})`
}

/** What Problems shows (scope: all boards, every level), what it lists as Ignored, and its "no longer in the world" rows. */
async function problems(get: Get, rules?: readonly string[]): Promise<{ shown: string[]; ignored: string[]; parked: string[] }> {
  await get().validation.validateNow()
  const s = get()
  const floating = clipIdentityTokens(s.editor.float?.clip as Parameters<typeof clipIdentityTokens>[0])
  const hidden = [...lineSuppressedDiagnostics(s.doc.world, s.doc.meta.suppressions), ...parkedIgnoreDiagnostics(s.doc.world, s.doc.meta.ignoredDiagnostics, s.doc.meta.suppressions, { floating })]
  const model = buildProblemsModel(s.validation, { ...DEFAULT_PROBLEMS_FILTER, scope: 'all', levels: ALL_LEVELS }, { boardIndex: s.editor.boardIndex, expert: true, ignored: s.doc.meta.ignoredDiagnostics, world: s.doc.world, hidden })
  const keep = (d: UiDiagnostic): boolean => rules === undefined || rules.includes(d.rule)
  return {
    shown: model.flat.filter(keep).map((d) => label(s.doc.world, d)).sort(),
    ignored: model.ignored.filter((d) => keep(d) && !d.parked).map((d) => label(s.doc.world, d)).sort(),
    parked: model.ignored.filter((d) => keep(d) && d.parked).map((d) => d.id).sort(),
  }
}

/** The lint finding of program @name (rule) in the feed. */
async function lintId(get: Get, name: string, rule: string, nth = 0): Promise<string> {
  await get().validation.validateNow()
  const s = get()
  const ids = Object.values(s.validation.oop)
    .flat()
    .filter((d) => d.rule === rule && d.codeRef && objectName(s.doc.world, d.codeRef.board, d.codeRef.stat) === name.toLowerCase())
    .map((d) => d.id)
  const id = ids[nth]
  if (id === undefined) throw new Error(`no ${rule} finding of @${name}`)
  return id
}

/** The stat index on board `b` whose program is @name. */
function statOf(get: Get, b: number, name: string): number {
  const board = get().doc.world.boards[b] as Board
  const i = board.stats.findIndex((s, k) => k > 0 && s.bindIndex === 0 && s.code.toLowerCase().startsWith(`@${name.toLowerCase()}\r`))
  if (i < 1) throw new Error(`@${name} is not on board ${b}`)
  return i
}

/** "Ignore on this line" in the Code panel of the program stat `stat` runs (controller.ignore). */
function ignoreLine(get: Get, b: number, stat: number, rule: string, lineText: string): void {
  const w = get().doc.world
  const owner = codeOwner((w.boards[b] as Board).stats, stat)
  const key = suppressionKey(programOwner(w, b, owner).key, rule, lineText)
  get().doc.setMeta((m) => ({ ...m, suppressions: [...m.suppressions, key] }))
}

/** The lines (rule:line, 1-based) the Code panel hides for the program stat `stat` runs: its own keys and its Problems ignores. */
function panelHidden(get: Get, b: number, stat: number): string[] {
  const w = get().doc.world
  const board = w.boards[b] as Board
  const owner = codeOwner(board.stats, stat)
  const o = programOwner(w, b, owner)
  const code = (board.stats[owner] as { code: string }).code
  const m = get().doc.meta
  return [...codeSuppressions(code, m.suppressions, o.key), ...ignoredLintSuppressions(code, m.ignoredDiagnostics, o.id)].map((x) => `${x.rule}:${(x.line ?? -1) + 1}`).sort()
}

/** Move the cells (x1,y1)-(x2,y2) of the current board by (dx,dy) with the editor's float (lift, move, stamp). */
function moveCells(get: Get, x1: number, y1: number, x2: number, y2: number, dx: number, dy: number): void {
  get().editor.setSelection(rectSelection({ x: x1, y: y1 }, { x: x2, y: y2 }))
  expect(get().editor.liftFloat()).toBe(true)
  get().editor.moveFloat(dx, dy)
  expect(get().editor.commitFloat()).toBe(true)
}

function place(get: Get, b: number, x: number, y: number, code: string): number {
  let at = -1
  edit(get, 'Place object', b, (board) => {
    const r = placeElement(board, x, y, E.OBJECT, 0x0f)
    at = statAt(r.board, x, y)
    return setStatCode(r.board, at, code)
  })
  return at
}

function fakeEvent(data: Record<string, string> = {}): ClipboardEventLike & { written: Record<string, string> } {
  const written: Record<string, string> = {}
  return {
    written,
    clipboardData: { getData: (t: string) => data[t] ?? '', setData: (t: string, v: string) => void (written[t] = v) },
    target: null,
    preventDefault() {},
  }
}

const SEND = '#send nowhere'

/** Problems › Ignored's "no longer in the world" rows as ProblemsView builds them. */
function parkedRows(get: Get): UiDiagnostic[] {
  const s = get()
  return parkedIgnoreDiagnostics(s.doc.world, s.doc.meta.ignoredDiagnostics, s.doc.meta.suppressions, { lastSeen: (f) => lastSeen(s.history, f, s.doc.world) })
}

/**
 * Version history › Restore here, as files.restoreSnapshot(id, 'here') makes
 * it: the stored version (a structured clone, as IndexedDB returns it)
 * replaces the world in one undoable change whose board numbering is unknown.
 */
function restoreVersion(get: Get, version: World): void {
  expect(get().doc.apply('Restore version from 10:00', () => structuredClone(version), { replacesWorld: true })).toBe(true)
}

// ---------------------------------------------------------------------------
// Stage 4
// ---------------------------------------------------------------------------

describe('Stage 4 scenarios', () => {
  it('S4:st-13 ignores stay with their board through insert, move, title swap and duplicate; Delete board drops its positional ones and parks the others (vb0-3); Undo restores them', async () => {
    let w = object(worldWithBoards(4), 2, 10, 10, `@a\r${SEND}\r`)
    // A one-way exit: a positional (board) finding.
    const r = setExit(w, 2, EXIT_EAST, 3)
    if (!r.ok) throw new Error(r.error)
    w = r.world
    const get = open(w, 'tool', 2)
    await get().validation.validateNow()
    const exit = get().validation.byBoard[2]?.find((d) => d.rule === 'P-EXIT-2')?.id ?? ''
    expect(exit).toMatch(/^v\|P-EXIT-2\|warn\|2\|/) // a board finding: positional
    get().validation.ignore(await lintId(get, 'a', 'L65'))
    get().validation.ignore(exit)
    const lintEntry = get().doc.meta.ignoredDiagnostics[0] as string
    expect(lintEntry).toMatch(/^o\|L65\|p[0-9a-z.]+\|/) // a program finding: by identity
    const boardOfA = (): number => get().doc.world.boards.findIndex((b) => b.stats.some((s) => s.code.startsWith('@a\r')))
    const hiddenAll = async (): Promise<void> => {
      const p = await problems(get, ['L65', 'P-EXIT-2'])
      expect(p.shown).toEqual([])
      expect(p.ignored).toHaveLength(2)
    }
    await hiddenAll()
    expect(addNewBoard(get, { after: 0 }).ok).toBe(true)
    expect(boardOfA()).toBe(3)
    await hiddenAll()
    expect(moveBoardTo(get, 3, 1).ok).toBe(true)
    expect(boardOfA()).toBe(1)
    await hiddenAll()
    expect(useAsTitleScreen(get, 2).ok).toBe(true)
    expect(boardOfA()).toBe(2)
    await hiddenAll()
    expect(get().doc.meta.ignoredDiagnostics).toContain(lintEntry)
    // Duplicate: the copy's objects are new programs; their findings show, the original's stay hidden.
    expect(duplicateBoardAt(get, 2).ok).toBe(true)
    expect((await problems(get, ['L65'])).shown).toEqual(['L65 @a'])
    expect(get().view.toasts.some((t) => /Copy 1 ignore/.test(t.actions?.[0]?.label ?? ''))).toBe(true)
    // Deleting the copy leaves the original's entries alone.
    const before = get().doc.meta.ignoredDiagnostics
    expect(deleteBoardAt(get, 3).ok).toBe(true)
    expect(get().doc.meta.ignoredDiagnostics).toEqual(before)
    // Deleting the original: its positional entries go with it (st-13); the ones about its programs park (vb0-3),
    // so any path that brings that program back (Undo, a version restore) attaches them again.
    expect(deleteBoardAt(get, 2).ok).toBe(true)
    expect(get().doc.meta.ignoredDiagnostics).toEqual([lintEntry])
    expect((await problems(get, ['L65', 'P-EXIT-2'])).parked).toEqual([lintEntry])
    get().history.undo()
    expect(get().doc.meta.ignoredDiagnostics).toEqual(before)
    expect(boardOfA()).toBe(2)
    await hiddenAll()
    expect(identityCounters.duplicates).toBe(0)
  })

  it('S4:ux-9 / xp-23 / ba-3 Expert reorder is one undoable change that renumbers links and binds; ignores and suppressions follow (rg-5)', async () => {
    let w = object(worldWithBoards(2), 1, 10, 5, '@a\r#if energize a\r')
    w = object(w, 1, 12, 5, '@b\r#if energize a\r')
    w = object(w, 1, 14, 5, '@c\r')
    const get = open(w)
    ignoreLine(get, 1, 1, 'L46', '#if energize a')
    const meta = get().doc.meta
    edit(get, 'Move stat #2 up', 1, (b) => reorderStat(b, 2, 1).board)
    expect(get().history.past).toHaveLength(1)
    expect(get().doc.world.boards[1]?.stats.slice(1).map((s) => s.x)).toEqual([12, 10, 14])
    // @a keeps its line suppression at its new index; @b (now stat 1, same line) does not get it.
    expect((await problems(get, ['L46'])).shown).toEqual(['L46 @b'])
    expect(get().doc.meta.ignoredDiagnostics).toBe(meta.ignoredDiagnostics)
    expect(get().doc.meta.suppressions).toBe(meta.suppressions)
  })

  it('S4:rg-5 reorder or erase of a lower stat keeps validator and lint ignores (undo / redo too)', async () => {
    let w = withStat(withTile(worldWithBoards(2), 1, 10, 5, E.TRANSPORTER, 0x0f), 1, { x: 10, y: 5, stepX: 2, cycle: 2 })
    w = object(w, 1, 12, 5, '@obj\r#if energize a\r')
    const get = open(w)
    await get().validation.validateNow()
    const step = get().validation.byBoard[1]?.find((d) => d.rule === 'S-STEP-1')
    expect(step?.id).toMatch(/^v\|S-STEP-1\|warn\|s[0-9a-z.]+$/)
    get().validation.ignore(step?.id ?? '')
    get().validation.ignore(await lintId(get, 'obj', 'L46'))
    const meta = get().doc.meta
    const quiet = async (): Promise<void> => expect((await problems(get, ['S-STEP-1', 'L46'])).shown).toEqual([])
    await quiet()
    edit(get, 'Move stat #2 up', 1, (b) => reorderStat(b, 2, 1).board)
    await quiet()
    get().history.undo()
    await quiet()
    get().history.redo()
    await quiet()
    // Erase the object (now the lower stat): the transporter becomes stat 1 and stays ignored.
    edit(get, 'Erase', 1, (b) => eraseTile(b, 12, 5).board)
    expect(get().doc.world.boards[1]?.stats[1]?.x).toBe(10)
    await quiet()
    expect(get().doc.meta.ignoredDiagnostics).toBe(meta.ignoredDiagnostics)
    expect(get().doc.meta.suppressions).toBe(meta.suppressions)
  })
})

// ---------------------------------------------------------------------------
// Stage 5
// ---------------------------------------------------------------------------

describe('Stage 5 scenarios', () => {
  it('S5:r2-4 ignoring one of two identical lines hides both in Problems and the Code panel; unignoring the other brings both back', async () => {
    const CODE = '@guard\r#if energize a\r#end\r:x\r#if energize a\r#end\r'
    const get = open(object(worldWithBoards(2), 1, 10, 5, CODE))
    const first = await lintId(get, 'guard', 'L46')
    const second = await lintId(get, 'guard', 'L46', 1)
    expect(second).toBe(`${first}#2`)
    get().validation.ignore(first)
    expect((await problems(get, ['L46'])).shown).toEqual([])
    expect(panelHidden(get, 1, 1)).toEqual(['L46:2', 'L46:5'])
    get().validation.unignore(second)
    expect((await problems(get, ['L46'])).shown).toEqual(['L46 @guard', 'L46 @guard'])
    expect(panelHidden(get, 1, 1)).toEqual([])
  })

  it('S5:r1-6 a reorder that hands a bind group to another member keeps its line suppression with the program (undo / redo)', async () => {
    let w = object(worldWithBoards(2), 1, 10, 5, '@a\r#if energize x\r')
    w = withStat(withTile(w, 1, 12, 5, E.OBJECT, 0x0f), 1, { x: 12, y: 5, bindIndex: 1, code: '' })
    const get = open(w)
    ignoreLine(get, 1, 1, 'L46', '#if energize x')
    const meta = get().doc.meta
    expect((await problems(get, ['L46'])).shown).toEqual([])
    edit(get, 'Move stat #2 up', 1, (b) => reorderStat(b, 2, 1).board)
    const b1 = get().doc.world.boards[1] as Board
    expect(b1.stats[1]).toMatchObject({ x: 12, bindIndex: 0, code: '@a\r#if energize x\r' })
    expect(b1.stats[2]).toMatchObject({ x: 10, bindIndex: 1 })
    expect(panelHidden(get, 1, 1)).toEqual(['L46:2'])
    expect((await problems(get, ['L46'])).shown).toEqual([])
    get().history.undo()
    expect(panelHidden(get, 1, 1)).toEqual(['L46:2'])
    get().history.redo()
    expect((await problems(get, ['L46'])).shown).toEqual([])
    expect(get().doc.meta.ignoredDiagnostics).toBe(meta.ignoredDiagnostics)
    expect(get().doc.meta.suppressions).toBe(meta.suppressions)
  })

  for (const ops of ['core', 'tool'] as const) {
    it(`S5:r1-7 Move keeps 'Ignore on this line' with its program; a new object on the old cell does not inherit it (${ops} float ops)`, async () => {
      let w = object(worldWithBoards(2), 1, 10, 5, '@a\r#if energize aaa\r')
      w = object(w, 1, 12, 5, '@b\r#if energize bbb\r')
      w = object(w, 1, 14, 5, '@c\r')
      const get = open(w, ops)
      ignoreLine(get, 1, 1, 'L46', '#if energize aaa')
      ignoreLine(get, 1, 2, 'L46', '#if energize bbb')
      const meta = get().doc.meta
      moveCells(get, 10, 5, 10, 5, 10, 5)
      const a = statOf(get, 1, 'a')
      expect(get().doc.world.boards[1]?.stats[a]).toMatchObject({ x: 20, y: 10 })
      if (ops === 'tool') expect(a).toBe(1) // the app's Move keeps stat indices
      expect(panelHidden(get, 1, a)).toEqual(['L46:2'])
      expect(await problems(get, ['L46'])).toMatchObject({ shown: [], parked: [] })
      expect(get().doc.meta.ignoredDiagnostics).toBe(meta.ignoredDiagnostics)
    expect(get().doc.meta.suppressions).toBe(meta.suppressions)
      place(get, 1, 10, 5, '@new\r#if energize aaa\r')
      expect((await problems(get, ['L46'])).shown).toEqual(['L46 @new'])
    })
  }

  it('S5:r3-1 an open code tab follows its program through a title-screen swap and a board move, and their undo / redo; typing edits that program', () => {
    const names = ['TitleObj', 'Board1Obj', 'Board2Obj', 'Board3Obj']
    let w = worldWithBoards(4)
    names.forEach((n, b) => (w = object(w, b, 10, 10, `@${n}\r`)))
    const r = setExit(w, 1, EXIT_EAST, 2, { reciprocal: true })
    if (!r.ok) throw new Error(r.error)
    const get = open(r.world)
    const shown = (): string[] => get().code.buffers.map((b) => programCode(get().doc.world, b))
    get().code.openCode({ boardIndex: 1, statIndex: 1 })
    expect(useAsTitleScreen(get, 2).ok).toBe(true)
    expect(shown()).toEqual(['@Board1Obj\r'])
    const session = new CodeSession(get)
    expect(session.push(get().code.buffers[0]!, '@Board1Obj\r\'edited\r')).toBe('ok')
    session.seal()
    expect(get().doc.world.boards.map((b) => b.stats[1]?.code)).toContain('@Board1Obj\r\'edited\r')
    expect(get().doc.world.boards.filter((b) => b.stats[1]?.code.includes('edited'))).toHaveLength(1)
    get().history.undo() // the edit
    get().history.undo() // the swap
    expect(get().code.buffers[0]).toMatchObject({ boardIndex: 1, statIndex: 1 })
    expect(shown()).toEqual(['@Board1Obj\r'])
    get().history.redo()
    expect(shown()).toEqual(['@Board1Obj\r'])
    expect(moveBoardTo(get, 2, 3).ok).toBe(true)
    expect(shown()).toEqual(['@Board1Obj\r'])
    get().history.undo()
    expect(shown()).toEqual(['@Board1Obj\r'])
  })

  it('S5:ba-2 undoing a board add keeps ignores and map positions made afterwards (identity entries need no renumbering)', async () => {
    let w = worldWithBoards(2)
    w = withStat(withTile(w, 1, 20, 10, E.PASSAGE, 0x1e), 1, { x: 20, y: 10, p3: 0, cycle: 0 })
    const get = open(w)
    expect(addLinkedBoard(get, 1, EXIT_EAST).ok).toBe(true)
    await get().validation.validateNow()
    const pass = get().validation.byBoard[1]?.find((d) => d.rule === 'P-PASS-3')
    expect(pass?.id).toMatch(/^v\|P-PASS-3\|warn\|s/)
    get().validation.ignore(pass?.id ?? '')
    get().doc.setMeta((m) => ({ ...m, atlasPositions: { ...m.atlasPositions, 2: { x: 999, y: 999 } } }))
    get().history.undo()
    expect(get().doc.meta.ignoredDiagnostics).toEqual([pass?.id])
    expect((await problems(get, ['P-PASS-3'])).shown).toEqual([])
    get().history.redo()
    expect(get().doc.meta.ignoredDiagnostics).toEqual([pass?.id])
    expect(get().doc.meta.atlasPositions[2]).toEqual({ x: 999, y: 999 })
    expect((await problems(get, ['P-PASS-3'])).shown).toEqual([])
  })

  it('S5:ba-4 a parked suppression never goes to a different object placed on the same cell; Undo brings it back to its own', async () => {
    let w = object(worldWithBoards(2), 1, 5, 5, '@first\r')
    w = object(w, 1, 25, 12, '@Test\r#if energize thing\r#end\r')
    const get = open(w)
    ignoreLine(get, 1, 2, 'L46', '#if energize thing')
    edit(get, 'Erase', 1, (b) => eraseTile(b, 25, 12).board)
    expect((await problems(get, ['L46'])).parked).toHaveLength(1)
    place(get, 1, 25, 12, '@Other\r#if energize thing\r#end\r')
    expect((await problems(get, ['L46'])).shown).toEqual(['L46 @other'])
    expect((await problems(get, ['L46'])).parked).toHaveLength(1)
    get().history.undo()
    get().history.undo()
    const p = await problems(get, ['L46'])
    expect(p).toMatchObject({ shown: [], parked: [] })
    expect(p.ignored).toEqual(['L46 @test'])
  })

  it('S5:bb-1 (A) a tab on a duplicated board keeps editing the copy after a title-screen swap (DEMO)', () => {
    const get = open(demoWorld(), 'tool', 11)
    expect(duplicateBoardAt(get, 11).ok).toBe(true) // board 12 = 'Objects (copy)'
    const si = statAt(get().doc.world.boards[12] as Board, 19, 13)
    get().code.openCode({ boardIndex: 12, statIndex: si })
    expect(useAsTitleScreen(get, 13).ok).toBe(true) // 'More Creatures' → 0; 'Objects' → 12, the copy → 13
    expect(get().code.buffers[0]).toMatchObject({ boardIndex: 13, statIndex: si })
    const before12 = programCode(get().doc.world, { boardIndex: 12, statIndex: si })
    const session = new CodeSession(get)
    const code = `${programCode(get().doc.world, get().code.buffers[0]!)}'copyedit\r`
    expect(session.push(get().code.buffers[0]!, code)).toBe('ok')
    session.seal()
    expect(programCode(get().doc.world, { boardIndex: 13, statIndex: si })).toBe(code)
    expect(programCode(get().doc.world, { boardIndex: 12, statIndex: si })).toBe(before12)
  })

  it('S5:bb-1 (B, C) tabs are kept and follow their programs when a board becomes the title screen or moves; undo too', () => {
    const get = open(demoWorld(), 'tool', 11)
    for (const si of [5, 6, 7]) get().code.openCode({ boardIndex: 11, statIndex: si })
    const names = (): string[] => get().code.buffers.map((b) => programCode(get().doc.world, b).split('\r')[0] ?? '')
    const before = names()
    expect(useAsTitleScreen(get, 12).ok).toBe(true)
    expect(get().code.buffers).toHaveLength(3)
    expect(names()).toEqual(before)
    expect(get().code.panelOpen).toBe(true)
    get().history.undo()
    expect(names()).toEqual(before)
    // C: a Boards-tab move (Alt+↓) of the tab's board.
    expect(moveBoardTo(get, 11, 12).ok).toBe(true)
    expect(get().code.buffers.every((b) => b.boardIndex === 12)).toBe(true)
    expect(names()).toEqual(before)
    get().history.undo()
    expect(get().code.buffers.every((b) => b.boardIndex === 11)).toBe(true)
  })

  it('S5:bb-7 the inspected stat (the Stats list active row) follows its stat through undo / redo of a reorder', () => {
    let w = worldWithBoards(2)
    w = withStat(withTile(w, 1, 20, 10, E.PASSAGE, 0x1e), 1, { x: 20, y: 10, p3: 1 })
    w = withStat(withTile(w, 1, 25, 10, E.PASSAGE, 0x2e), 1, { x: 25, y: 10, p3: 1 })
    w = object(w, 1, 35, 15, '@obj\r')
    w = withStat(withTile(w, 1, 40, 8, E.PASSAGE, 0x3e), 1, { x: 40, y: 8, p3: 1 })
    const get = open(w)
    get().editor.inspect({ boardIndex: 1, x: 35, y: 15, statIndex: 3 })
    edit(get, 'Move stat #3 up', 1, (b) => reorderStat(b, 3, 2).board)
    expect(get().editor.inspected).toMatchObject({ statIndex: 2, x: 35, y: 15 })
    get().history.undo()
    expect(get().editor.inspected).toMatchObject({ statIndex: 3, x: 35, y: 15 })
    const at = get().editor.inspected?.statIndex ?? -1
    edit(get, `Move stat #${at} up`, 1, (b) => reorderStat(b, at, at - 1).board)
    expect(get().doc.world.boards[1]?.stats[2]).toMatchObject({ x: 35, y: 15 })
    get().history.jumpTo(0)
    expect(get().editor.inspected).toMatchObject({ statIndex: 3, x: 35, y: 15 })
  })

  for (const ops of ['core', 'tool'] as const) {
    it(`S5:rg-3 a Problems ignore of a code finding follows the object through Move and Cut + Paste (${ops} float ops)`, async () => {
      const get = open(demoWorld(), ops, 11)
      edit(get, 'Code', 11, (b) => setStatCode(b, 5, `@idler\r#end\r${SEND}\r${SEND}\r@second\r`))
      get().validation.ignore(await lintId(get, 'idler', 'L65'))
      ignoreLine(get, 11, 5, 'L10', '@second')
      expect(get().doc.meta.ignoredDiagnostics).toHaveLength(2)
      const meta = get().doc.meta
      const quiet = async (): Promise<void> => {
        const p = await problems(get, ['L65', 'L10'])
        expect(p).toMatchObject({ shown: [], parked: [] })
        expect(p.ignored).toEqual(['L10 @idler', 'L65 @idler', 'L65 @idler'])
      }
      await quiet()
      moveCells(get, 50, 21, 50, 21, 2, -2)
      await quiet()
      // Cut + Paste on the same board.
      get().editor.setSelection(rectSelection({ x: 52, y: 19 }, { x: 52, y: 19 }))
      copyToClipboard(get, { cut: true })
      expect((await problems(get, ['L65', 'L10'])).parked).toHaveLength(2)
      expect(pasteClipAsFloat(get, clipboardClip()!, { at: { x: 40, y: 15 } })).toBe(true)
      expect(get().editor.commitFloat()).toBe(true)
      await quiet()
      expect(get().doc.meta.ignoredDiagnostics).toBe(meta.ignoredDiagnostics)
    expect(get().doc.meta.suppressions).toBe(meta.suppressions)
    })
  }

  it('S5:fc1-1 undo of a Move and the Inspector X/Y fields keep lint ignores (TOOL_FLOAT_OPS keeps indices)', async () => {
    const get = open(demoWorld(), 'tool', 11)
    edit(get, 'Code', 11, (b) => setStatCode(b, 5, `@idler\r#end\r${SEND}\r${SEND}\r@second\r`))
    get().validation.ignore(await lintId(get, 'idler', 'L65'))
    ignoreLine(get, 11, 5, 'L10', '@second')
    const quiet = async (): Promise<void> => expect(await problems(get, ['L65', 'L10'])).toMatchObject({ shown: [], parked: [] })
    moveCells(get, 50, 21, 50, 21, 2, -2)
    expect(get().doc.world.boards[11]?.stats[5]).toMatchObject({ x: 52, y: 19 })
    await quiet()
    get().history.undo()
    expect(get().doc.world.boards[11]?.stats[5]).toMatchObject({ x: 50, y: 21 })
    await quiet()
    get().history.redo()
    await quiet()
    // Tile tab › Advanced › X = 51 (core moveStat).
    edit(get, 'Move Object to (51, 19)', 11, (b) => moveStat(b, 5, 51, 19))
    await quiet()
    get().history.jumpTo(0)
    await quiet()
  })

  it('S5:fc1-2 several identical objects moved together keep their own ignores; undo too', async () => {
    let w = object(worldWithBoards(2), 1, 5, 5, '@first\r')
    w = object(w, 1, 40, 15, `@twin\r${SEND}\r`)
    w = object(w, 1, 42, 15, `@twin\r${SEND}\r`)
    const get = open(w)
    await get().validation.validateNow()
    const twins = Object.values(get().validation.oop).flat().filter((d) => d.rule === 'L65')
    expect(twins).toHaveLength(2)
    // Ignore only the right-hand twin: identical bytes, different programs.
    const right = twins.find((d) => d.location.x === 42)
    get().validation.ignore(right?.id ?? '')
    const shown = async (): Promise<string[]> => {
      await get().validation.validateNow()
      const s = get()
      const ignored = new Set(s.doc.meta.ignoredDiagnostics)
      return Object.values(s.validation.oop)
        .flat()
        .filter((d) => d.rule === 'L65' && !ignored.has(d.id))
        .map((d) => `${d.location.x},${d.location.y}`)
    }
    expect(await shown()).toEqual(['40,15'])
    moveCells(get, 40, 15, 42, 15, 0, 3)
    expect(await shown()).toEqual(['40,18'])
    get().history.undo()
    expect(await shown()).toEqual(['40,15'])
    get().history.redo()
    expect(await shown()).toEqual(['40,18'])
  })

  it('S5:fc1-3 Cut on board 11 and Paste on board 12 keep every ignore; undo parks, then restores them on board 11; a second paste is a copy', async () => {
    const get = open(demoWorld(), 'tool', 11)
    edit(get, 'Code', 11, (b) => setStatCode(b, 5, `@idler\r#end\r${SEND}\r${SEND}\r@second\r`))
    get().validation.ignore(await lintId(get, 'idler', 'L65'))
    ignoreLine(get, 11, 5, 'L10', '@second')
    get().editor.setSelection(rectSelection({ x: 50, y: 21 }, { x: 50, y: 21 }))
    copyToClipboard(get, { cut: true })
    get().editor.switchBoard(12)
    expect(pasteClipAsFloat(get, clipboardClip()!, { at: { x: 10, y: 10 } })).toBe(true)
    // While the pasted Cut floats, its ignores are not listed as gone.
    expect((await problems(get, ['L65', 'L10'])).parked).toEqual([])
    expect(get().editor.commitFloat()).toBe(true)
    const here = statAt(get().doc.world.boards[12] as Board, 10, 10)
    expect(here).toBeGreaterThan(0)
    let p = await problems(get, ['L65', 'L10'])
    expect(p).toMatchObject({ shown: [], parked: [] })
    expect(panelHidden(get, 12, here)).toEqual(['L10:5', 'L65:3', 'L65:4'])
    get().history.undo() // the paste
    p = await problems(get, ['L65', 'L10'])
    expect(p.shown).toEqual([])
    expect(p.parked).toHaveLength(2)
    get().history.undo() // the cut
    expect(await problems(get, ['L65', 'L10'])).toMatchObject({ shown: [], parked: [] })
    get().history.redo()
    get().history.redo()
    // A second paste of the same Cut is a copy: its findings show.
    expect(pasteClipAsFloat(get, clipboardClip()!, { at: { x: 20, y: 20 } })).toBe(true)
    expect(get().editor.commitFloat()).toBe(true)
    expect((await problems(get, ['L65', 'L10'])).shown).toEqual(['L10 @idler', 'L65 @idler', 'L65 @idler'])
  })

  it('S5:fc1-3 (keyboard) Ctrl+X then Ctrl+V on another board goes through the system clipboard HTML and keeps the ignores', async () => {
    const get = open(demoWorld(), 'tool', 11)
    edit(get, 'Code', 11, (b) => setStatCode(b, 5, `@idler\r#end\r${SEND}\r`))
    get().validation.ignore(await lintId(get, 'idler', 'L65'))
    get().editor.setSelection(rectSelection({ x: 50, y: 21 }, { x: 50, y: 21 }))
    // The command does the in-memory work and lets the browser fire its native cut event.
    expect(env?.registry.run('edit.cut', { source: 'key' })).toBe(false)
    const cutEv = fakeEvent()
    expect(handleCopyEvent(cutEv, get)).toBe(true)
    const html = cutEv.written['text/html'] ?? ''
    expect(html).toMatch(/data-zgc-clip/)
    get().editor.switchBoard(12)
    get().editor.setCursor(10, 10)
    expect(handlePasteEvent(fakeEvent({ 'text/html': html, 'text/plain': cutEv.written['text/plain'] ?? '' }), get)).toBe(true)
    expect(get().editor.commitFloat()).toBe(true)
    expect(statAt(get().doc.world.boards[12] as Board, 10, 10)).toBeGreaterThan(0)
    expect(await problems(get, ['L65'])).toMatchObject({ shown: [], parked: [] })
  })

  it('S5:fc1-3 a Copy (Ctrl+C) never carries identity, also through the system clipboard', async () => {
    const get = open(demoWorld(), 'tool', 11)
    edit(get, 'Code', 11, (b) => setStatCode(b, 5, `@idler\r#end\r${SEND}\r`))
    get().validation.ignore(await lintId(get, 'idler', 'L65'))
    get().editor.setSelection(rectSelection({ x: 50, y: 21 }, { x: 50, y: 21 }))
    expect(env?.registry.run('edit.copy', { source: 'key' })).toBe(false)
    const ev = fakeEvent()
    expect(handleCopyEvent(ev, get)).toBe(true)
    expect(clipHtml(clipboardClip()!)).toBe(ev.written['text/html'])
    expect(clipboardClip()!.stats.every((s) => s.id === undefined && s.pid === undefined)).toBe(true)
    // Copy, erase the original, then paste: a new program (the original's ignore waits for Undo).
    edit(get, 'Erase', 11, (b) => eraseTile(b, 50, 21).board)
    get().editor.setCursor(10, 10)
    expect(handlePasteEvent(fakeEvent({ 'text/html': ev.written['text/html'] ?? '' }), get)).toBe(true)
    expect(get().editor.commitFloat()).toBe(true)
    const p = await problems(get, ['L65'])
    expect(p.shown).toEqual(['L65 @idler'])
    expect(p.parked).toHaveLength(1)
  })

  it('S5:fc2-1 undo / redo of a Move that overwrote another object never moves an ignore onto a neighbour', async () => {
    let w = object(worldWithBoards(2), 1, 5, 5, '@first\r')
    for (const [name, y] of [['one', 13], ['two', 11], ['three', 9], ['four', 15]] as const) w = object(w, 1, 19, y, `@${name}\r${SEND}\r`)
    const get = open(w)
    get().validation.ignore(await lintId(get, 'one', 'L65'))
    get().validation.ignore(await lintId(get, 'three', 'L65'))
    const visible = async (): Promise<string[]> => (await problems(get, ['L65'])).shown
    expect(await visible()).toEqual(['L65 @four', 'L65 @two'])
    moveCells(get, 19, 9, 19, 13, 0, 2) // @four (19,15) is overwritten
    expect(await visible()).toEqual(['L65 @two'])
    get().history.undo()
    expect(await visible()).toEqual(['L65 @four', 'L65 @two'])
    get().history.redo()
    expect(await visible()).toEqual(['L65 @two'])
    expect((await problems(get, ['L65'])).parked).toEqual([])
  })

  for (const overwrittenIgnored of [false, true]) {
    it(`S5:fc2-2 moving A onto B keeps A's ignore; B's ${overwrittenIgnored ? 'parks (truthfully) and never moves to A' : 'finding goes with B'}`, async () => {
      let w = object(worldWithBoards(2), 1, 10, 5, `@a\r${SEND}\r`)
      w = object(w, 1, 14, 5, `@b\r${SEND}\r`)
      const get = open(w)
      get().validation.ignore(await lintId(get, 'a', 'L65'))
      if (overwrittenIgnored) get().validation.ignore(await lintId(get, 'b', 'L65'))
      moveCells(get, 10, 5, 10, 5, 4, 0)
      const p = await problems(get, ['L65'])
      expect(p.shown).toEqual([])
      expect(p.ignored).toEqual(['L65 @a'])
      expect(p.parked).toHaveLength(overwrittenIgnored ? 1 : 0)
      get().history.undo()
      const q = await problems(get, ['L65'])
      expect(q.shown).toEqual(overwrittenIgnored ? [] : ['L65 @b'])
      expect(q.parked).toEqual([])
    })
  }

  for (const how of ['erase', 'move'] as const) {
    it(`S5:fc2-3 ${how} of a bind owner: the member that inherits the program keeps its ignores (never "no longer on the board")`, async () => {
      let w = object(worldWithBoards(2), 1, 10, 5, `@one\r${SEND}\r`)
      w = object(w, 1, 20, 5, '@two\r')
      const get = open(w)
      edit(get, 'Bind', 1, (b) => bindStats(b, 2, 1))
      get().validation.ignore(await lintId(get, 'one', 'L65'))
      ignoreLine(get, 1, 1, 'L65', SEND)
      const pid = get().doc.world.boards[1]?.stats[1]?.pid ?? ''
      if (how === 'erase') edit(get, 'Erase', 1, (b) => eraseTile(b, 10, 5).board)
      else moveCells(get, 10, 5, 10, 5, 0, 3)
      // The program is with the stat at (20,5) now.
      const at = locateProgram(get().doc.world, pid)
      expect(at).not.toBeNull()
      expect(get().doc.world.boards[1]?.stats[at?.statIndex ?? 0]).toMatchObject({ x: 20, y: 5 })
      expect(await problems(get, ['L65'])).toMatchObject({ shown: [], parked: [] })
      get().history.undo()
      expect(get().doc.world.boards[1]?.stats[1]).toMatchObject({ x: 10, y: 5, pid })
      expect(await problems(get, ['L65'])).toMatchObject({ shown: [], parked: [] })
    })
  }
})

// ---------------------------------------------------------------------------
// More: copies, duplicate board, bind groups, X/Y, Move over stats, history jumps
// ---------------------------------------------------------------------------

describe('copies are new programs; programs follow their stats', () => {
  it('Copy + Paste and Duplicate float never spread ignores; the original keeps them', async () => {
    const get = open(object(worldWithBoards(2), 1, 10, 5, `@a\r${SEND}\r`))
    get().validation.ignore(await lintId(get, 'a', 'L65'))
    get().editor.setSelection(rectSelection({ x: 10, y: 5 }, { x: 10, y: 5 }))
    copyToClipboard(get)
    expect(pasteClipAsFloat(get, clipboardClip()!, { at: { x: 30, y: 5 } })).toBe(true)
    expect(get().editor.commitFloat()).toBe(true)
    get().editor.setSelection(rectSelection({ x: 10, y: 5 }, { x: 10, y: 5 }))
    expect(get().editor.liftFloat({ copy: true })).toBe(true)
    get().editor.moveFloat(0, 5)
    expect(get().editor.commitFloat()).toBe(true)
    const p = await problems(get, ['L65'])
    expect(p.shown).toEqual(['L65 @a', 'L65 @a'])
    expect(p.ignored).toEqual(['L65 @a'])
    // Ctrl+C of an open Move float's clip is a copy too.
    get().editor.setSelection(rectSelection({ x: 10, y: 5 }, { x: 10, y: 5 }))
    expect(get().editor.liftFloat()).toBe(true)
    copyToClipboard(get)
    expect(clipboardClip()!.stats.every((s) => s.id === undefined && s.pid === undefined)).toBe(true)
    expect(get().editor.commitFloat()).toBe(true)
  })

  it("Duplicate board: the copy's findings show; 'Copy N ignores' copies them exactly by stat position", async () => {
    let w = object(worldWithBoards(2), 1, 10, 5, `@a\r${SEND}\r`)
    w = object(w, 1, 12, 5, `@b\r${SEND}\r`)
    const get = open(w)
    get().validation.ignore(await lintId(get, 'b', 'L65'))
    ignoreLine(get, 1, 1, 'L65', SEND)
    expect(duplicateBoardAt(get, 1).ok).toBe(true)
    expect((await problems(get, ['L65'])).shown).toEqual(['L65 @a', 'L65 @b'])
    const toast = get().view.toasts.find((t) => /Copy 2 ignores/.test(t.actions?.[0]?.label ?? ''))
    expect(toast).toBeDefined()
    toast?.actions?.[0]?.run?.()
    expect((await problems(get, ['L65'])).shown).toEqual([])
    expect(get().doc.meta.ignoredDiagnostics).toHaveLength(2)
    expect(get().doc.meta.suppressions).toHaveLength(2)
    // Undo of the duplicate: the copied entries wait (parked), the originals stay attached.
    get().history.undo()
    expect((await problems(get, ['L65'])).parked).toHaveLength(2)
  })

  it('bind groups: unbind gives the detached stat a new program; reorder and erase pass the program on', async () => {
    let w = object(worldWithBoards(2), 1, 10, 5, `@one\r${SEND}\r`)
    w = object(w, 1, 20, 5, '@two\r')
    w = object(w, 1, 30, 5, '@three\r')
    const get = open(w)
    edit(get, 'Bind', 1, (b) => bindStats(bindStats(b, 2, 1), 3, 1))
    get().validation.ignore(await lintId(get, 'one', 'L65'))
    // "Unbind this one" on the owner: the group keeps the program (and its ignore); the owner runs a copy.
    get().code.openCode({ boardIndex: 1, statIndex: 1 })
    const pid = get().doc.world.boards[1]?.stats[1]?.pid
    edit(get, 'Unbind program', 1, (b) => unbindStat(b, 1))
    const b1 = get().doc.world.boards[1] as Board
    expect(b1.stats[2]).toMatchObject({ x: 20, bindIndex: 0, pid })
    expect(b1.stats[1]?.pid).not.toBe(pid)
    const p = await problems(get, ['L65'])
    expect(p.shown).toEqual(['L65 @one'])
    expect(p.ignored).toEqual(['L65 @one'])
    // The open tab followed the program to the group's new owner (stat 2 at 20,5).
    expect(get().code.buffers[0]).toMatchObject({ boardIndex: 1, statIndex: 2, pid })
    get().history.undo()
    expect((await problems(get, ['L65'])).shown).toEqual([])
    // Back to one group: the tab stays on a member that runs the same program.
    expect(programCode(get().doc.world, get().code.buffers[0]!)).toBe(`@one\r${SEND}\r`)
    // Reorder the owner below its members: the program moves to the lowest member, the ignore with it.
    edit(get, 'Move stat #1 down', 1, (b) => reorderStat(b, 1, 3).board)
    expect(get().doc.world.boards[1]?.stats[1]).toMatchObject({ x: 20, bindIndex: 0, pid })
    expect((await problems(get, ['L65'])).shown).toEqual([])
    // Erase the new owner: the next member inherits it.
    edit(get, 'Erase', 1, (b) => eraseTile(b, 20, 5).board)
    expect(locateProgram(get().doc.world, pid ?? '')).not.toBeNull()
    expect(await problems(get, ['L65'])).toMatchObject({ shown: [], parked: [] })
  })

  it('Inspector X/Y and a Move onto other stats keep each ignore with its own stat; a history jump across all of it is exact', async () => {
    let w = object(worldWithBoards(2), 1, 10, 5, `@a\r${SEND}\r`)
    w = object(w, 1, 12, 5, `@b\r${SEND}\r`)
    w = object(w, 1, 14, 5, `@c\r${SEND}\r`)
    w = withStat(withTile(w, 1, 16, 5, E.TRANSPORTER, 0x0f), 1, { x: 16, y: 5, stepX: 2, cycle: 2 })
    const get = open(w)
    await get().validation.validateNow()
    get().validation.ignore(await lintId(get, 'a', 'L65'))
    get().validation.ignore(await lintId(get, 'c', 'L65'))
    get().validation.ignore(get().validation.byBoard[1]?.find((d) => d.rule === 'S-STEP-1')?.id ?? '')
    const state = async (): Promise<{ shown: string[]; ignored: string[]; parked: number }> => {
      const p = await problems(get, ['L65', 'S-STEP-1'])
      return { shown: p.shown, ignored: p.ignored.map((x) => x.replace(/\(\d+,\d+\)$/, '')), parked: p.parked.length }
    }
    const start = { shown: ['L65 @b'], ignored: ['L65 @a', 'L65 @c', 'S-STEP-1 B1'], parked: 0 }
    expect(await state()).toEqual(start)
    edit(get, 'X', 1, (b) => moveStat(b, 4, 16, 9)) // Tile tab › Advanced X/Y: the transporter
    edit(get, 'X', 1, (b) => moveStat(b, 1, 10, 9)) // and @a
    expect(await state()).toEqual(start)
    moveCells(get, 12, 5, 14, 5, 0, 4) // @b and @c to row 9
    expect(await state()).toEqual(start)
    moveCells(get, 12, 9, 12, 9, -2, 0) // @b onto @a: @a is overwritten; its ignore waits, @b never gets it
    const end = { shown: ['L65 @b'], ignored: ['L65 @c', 'S-STEP-1 B1'], parked: 1 }
    expect(await state()).toEqual(end)
    get().history.jumpTo(0)
    expect(await state()).toEqual(start)
    get().history.jumpTo(4)
    expect(await state()).toEqual(end)
    get().history.jumpTo(2)
    expect(await state()).toEqual(start)
    expect(identityCounters.duplicates + identityCounters.strips).toBe(0)
  })

  it('board insert / delete / move / title swap with open code tabs and their undo (r3-1, bb-1): no tab ever shows another program', () => {
    const names = ['T', 'B1', 'B2', 'B3', 'B4']
    let w = worldWithBoards(5)
    names.forEach((n, b) => (w = object(w, b, 10, 10, `@${n}\r`)))
    const r = setExit(w, 2, EXIT_WEST, 1, { reciprocal: true })
    if (!r.ok) throw new Error(r.error)
    const get = open(r.world)
    for (const b of [1, 2, 3]) get().code.openCode({ boardIndex: b, statIndex: 1 })
    const shown = (): string[] => get().code.buffers.map((b) => (b.parked ? 'parked' : programCode(get().doc.world, b)))
    const expected = ['@B1\r', '@B2\r', '@B3\r']
    const steps: Array<() => boolean> = [
      () => addNewBoard(get, { after: 1 }).ok,
      () => moveBoardTo(get, 1, 4).ok,
      () => useAsTitleScreen(get, 3).ok,
      () => duplicateBoardAt(get, 2).ok,
    ]
    for (const step of steps) {
      expect(step()).toBe(true)
      expect(shown()).toEqual(expected)
    }
    for (let i = 0; i < steps.length; i++) {
      get().history.undo()
      expect(shown()).toEqual(expected)
    }
    get().history.jumpTo(steps.length)
    expect(shown()).toEqual(expected)
  })
})

// ---------------------------------------------------------------------------
// Checker round 1 (vp0-*, vf0-*, vb0-*)
// ---------------------------------------------------------------------------

describe('checker round 1: exact tracking', () => {
  const twoObjects = (): World => object(object(worldWithBoards(2), 1, 10, 5, `@a\r${SEND}\r`), 1, 30, 5, `@b\r${SEND}\r`)
  const cutAt = (get: Get, x: number, y: number): void => {
    get().editor.setSelection(rectSelection({ x, y }, { x, y }))
    expect(copyToClipboard(get, { cut: true })).not.toBeNull()
  }
  const pasteAt = (get: Get, x: number, y: number): void => {
    expect(pasteClipAsFloat(get, clipboardClip()!, { at: { x, y } })).toBe(true)
    expect(get().editor.commitFloat()).toBe(true)
  }

  it('vp0-1 / vf0-1 (a) a second paste of a Cut is a copy, also once the first paste has left the world again', async () => {
    const get = open(twoObjects())
    get().validation.ignore(await lintId(get, 'a', 'L65'))
    cutAt(get, 10, 5)
    pasteAt(get, 20, 10)
    expect(await problems(get, ['L65'])).toMatchObject({ shown: ['L65 @b'], parked: [] })
    edit(get, 'Erase', 1, (b) => eraseTile(b, 20, 10).board)
    pasteAt(get, 40, 12)
    const p = await problems(get, ['L65'])
    expect(p.shown).toEqual(['L65 @a', 'L65 @b'])
    expect(p.parked).toHaveLength(1)
    // Undo the second paste and the erase: the first paste's @a has its ignore again.
    get().history.undo()
    get().history.undo()
    expect(await problems(get, ['L65'])).toMatchObject({ shown: ['L65 @b'], parked: [] })
  })

  it('vp0-1 / vf0-1 (b) a paste after undoing the Cut is a copy, even once the original has left the world again', async () => {
    const get = open(twoObjects())
    get().validation.ignore(await lintId(get, 'a', 'L65'))
    cutAt(get, 10, 5)
    get().history.undo()
    edit(get, 'Erase', 1, (b) => eraseTile(b, 10, 5).board)
    pasteAt(get, 20, 10)
    const p = await problems(get, ['L65'])
    expect(p.shown).toEqual(['L65 @a', 'L65 @b'])
    expect(p.parked).toHaveLength(1)
  })

  it('vp0-1 a Cut is in effect again after Undo + Redo of it, and its first paste can be undone and made again', async () => {
    const get = open(twoObjects())
    get().validation.ignore(await lintId(get, 'a', 'L65'))
    cutAt(get, 10, 5)
    get().history.undo()
    get().history.redo()
    pasteAt(get, 20, 10)
    expect(await problems(get, ['L65'])).toMatchObject({ shown: ['L65 @b'], parked: [] })
    get().history.undo() // the paste
    expect((await problems(get, ['L65'])).parked).toHaveLength(1)
    pasteAt(get, 25, 12)
    expect(statAt(get().doc.world.boards[1] as Board, 25, 12)).toBeGreaterThan(0)
    expect(await problems(get, ['L65'])).toMatchObject({ shown: ['L65 @b'], parked: [] })
  })

  it('vf0-1 (c) a parked code tab comes back with the first paste of the Cut only', () => {
    const get = open(twoObjects())
    get().code.openCode({ boardIndex: 1, statIndex: 1 })
    cutAt(get, 10, 5)
    expect(get().code.buffers[0]?.parked).toBe(true)
    pasteAt(get, 20, 10)
    expect(get().code.buffers[0]?.parked).toBeUndefined()
    expect(get().code.buffers[0]).toMatchObject({ boardIndex: 1, statIndex: statAt(get().doc.world.boards[1] as Board, 20, 10) })
    edit(get, 'Erase', 1, (b) => eraseTile(b, 20, 10).board)
    expect(get().code.buffers[0]?.parked).toBe(true)
    pasteAt(get, 40, 12)
    expect(get().code.buffers[0]?.parked).toBe(true)
  })

  for (const ops of ['tool', 'core'] as const) {
    for (const which of ['owner onto member', 'member onto owner'] as const) {
      it(`vf0-2 a Move of a bind ${which} keeps the program: ignores, suppressions and the code tab stay (${ops} float ops; undo / redo)`, async () => {
        let w = object(worldWithBoards(2), 1, 10, 5, `@a\r${SEND}\r`)
        w = withStat(withTile(w, 1, 12, 5, E.OBJECT, 0x0f), 1, { x: 12, y: 5, bindIndex: 1, code: '' })
        const get = open(w, ops)
        get().validation.ignore(await lintId(get, 'a', 'L65'))
        ignoreLine(get, 1, 1, 'L65', SEND)
        get().code.openCode({ boardIndex: 1, statIndex: 1 })
        const pid = get().doc.world.boards[1]?.stats[1]?.pid ?? ''
        const kept = async (): Promise<void> => {
          expect(await problems(get, ['L65'])).toMatchObject({ shown: [], parked: [] })
          const at = locateProgram(get().doc.world, pid)
          expect(at).not.toBeNull()
          expect(new Set(panelHidden(get, 1, at?.statIndex ?? -1))).toEqual(new Set(['L65:2']))
          // The tab shows the program, on whichever stat of it runs it (it stays on the member it was last on).
          const buf = get().code.buffers[0]
          expect(buf?.parked).toBeUndefined()
          expect(buf).toMatchObject({ boardIndex: 1, pid })
          expect(programIdAt(get().doc.world.boards[1], buf?.statIndex ?? -1)).toBe(pid)
        }
        await kept()
        if (which === 'owner onto member') moveCells(get, 10, 5, 10, 5, 2, 0)
        else moveCells(get, 12, 5, 12, 5, -2, 0)
        const b1 = get().doc.world.boards[1] as Board
        expect(b1.stats).toHaveLength(2)
        expect(b1.stats[1]).toMatchObject({ x: which === 'owner onto member' ? 12 : 10, y: 5, code: `@a\r${SEND}\r`, bindIndex: 0, pid })
        await kept()
        get().history.undo()
        expect(get().doc.world.boards[1]?.stats[1]).toMatchObject({ x: 10, y: 5, pid })
        await kept()
        get().history.redo()
        await kept()
      })
    }
  }

  it('vf0-2 moving a bind owner onto one of two members: the other member inherits the program (TOOL: the moved owner rejoins it)', async () => {
    for (const ops of ['tool', 'core'] as const) {
      let w = object(worldWithBoards(2), 1, 10, 5, `@a\r${SEND}\r`)
      w = withStat(withTile(w, 1, 12, 5, E.OBJECT, 0x0f), 1, { x: 12, y: 5, bindIndex: 1, code: '' })
      w = withStat(withTile(w, 1, 14, 5, E.OBJECT, 0x0f), 1, { x: 14, y: 5, bindIndex: 1, code: '' })
      const get = open(w, ops)
      get().validation.ignore(await lintId(get, 'a', 'L65'))
      const pid = get().doc.world.boards[1]?.stats[1]?.pid ?? ''
      moveCells(get, 10, 5, 10, 5, 2, 0)
      const at = locateProgram(get().doc.world, pid)
      expect(get().doc.world.boards[1]?.stats[at?.statIndex ?? 0]).toMatchObject({ x: 14, y: 5 })
      const p = await problems(get, ['L65'])
      expect(p.parked).toEqual([])
      // TOOL shares identical code on the same board (the moved owner binds to the heir); CORE gives it its own copy: a new program.
      expect(p.shown).toEqual(ops === 'tool' ? [] : ['L65 @a'])
      env?.dispose()
      env = null
    }
  })

  it('vp0-2 an ignored E-SPEC finding of a placed bullet survives a reorder and the removal of a lower stat (undo too)', async () => {
    let w = object(worldWithBoards(2), 1, 10, 5, '@a\r')
    w = withStat(withTile(w, 1, 20, 10, E.BULLET, 0x0f), 1, { x: 20, y: 10, stepX: 1, cycle: 1 })
    w = object(w, 1, 30, 5, '@c\r')
    const get = open(w)
    await get().validation.validateNow()
    const spec = get().validation.byBoard[1]?.find((d) => d.rule === 'E-SPEC')
    expect(spec?.id).toMatch(/^v\|E-SPEC\|warn\|s[0-9a-z.]+$/)
    get().validation.ignore(spec?.id ?? '')
    const quiet = async (): Promise<void> => expect(await problems(get, ['E-SPEC'])).toMatchObject({ shown: [], parked: [] })
    await quiet()
    edit(get, 'Move stat #3 up', 1, (b) => reorderStat(b, 3, 2).board)
    expect(get().doc.world.boards[1]?.stats[3]).toMatchObject({ x: 20, y: 10 })
    await quiet()
    edit(get, 'Erase', 1, (b) => eraseTile(b, 10, 5).board)
    expect(get().doc.world.boards[1]?.stats[2]).toMatchObject({ x: 20, y: 10 })
    await quiet()
    get().history.undo()
    get().history.undo()
    await quiet()
  })

  it('vp0-3 a code tab on an object with an invalid bind follows its stat through edits and the first push (which clears the bind)', () => {
    let w = object(worldWithBoards(2), 1, 10, 10, '@a\r')
    w = withStat(withTile(w, 1, 12, 10, E.OBJECT, 0x0f), 1, { x: 12, y: 10, bindIndex: 3, code: '' })
    w = object(w, 1, 14, 10, '@c\r')
    const get = open(w)
    get().code.openCode({ boardIndex: 1, statIndex: 2 })
    expect(get().code.buffers[0]?.pid).toBeUndefined()
    const sid = get().code.buffers[0]?.sid
    expect(sid).toBe(get().doc.world.boards[1]?.stats[2]?.id)
    // An Inspector edit of that stat (a new Stat object at that index).
    edit(get, 'Cycle', 1, (b) => updateStat(b, 2, { cycle: 5 }))
    expect(get().code.buffers).toEqual([expect.objectContaining({ boardIndex: 1, statIndex: 2, sid })])
    expect(get().code.panelOpen).toBe(true)
    // Erasing a lower stat renumbers it (its bind stays invalid): the tab follows.
    edit(get, 'Erase', 1, (b) => eraseTile(b, 10, 10).board)
    expect(get().code.buffers).toEqual([expect.objectContaining({ boardIndex: 1, statIndex: 1, sid })])
    // The Code panel's first push clears the invalid bind: the stat starts a program of its own, which the tab follows.
    const session = new CodeSession(get)
    expect(session.push(get().code.buffers[0]!, '@b\r')).toBe('ok')
    session.seal()
    expect(get().code.panelOpen).toBe(true)
    expect(get().code.buffers).toHaveLength(1)
    expect(get().code.buffers[0]).toMatchObject({ boardIndex: 1, statIndex: 1, sid, pid: get().doc.world.boards[1]?.stats[1]?.pid })
    expect(programCode(get().doc.world, get().code.buffers[0]!)).toBe('@b\r')
  })

  it('vp0-4 the inspected stat follows a Move (lift + stamp), its undo and cancel, and a Cut + Paste onto another board', () => {
    const get = open(demoWorld(), 'tool', 11)
    expect(get().doc.world.boards[11]?.stats[5]).toMatchObject({ x: 50, y: 21 })
    get().editor.inspect({ boardIndex: 11, x: 50, y: 21, statIndex: 5 })
    get().editor.setSelection(rectSelection({ x: 50, y: 21 }, { x: 50, y: 21 }))
    expect(get().editor.liftFloat()).toBe(true)
    // While it floats the stat is out of the world: no stat index, the cell stays.
    expect(get().editor.inspected?.statIndex).toBeUndefined()
    expect(get().editor.inspected).toMatchObject({ boardIndex: 11, x: 50, y: 21 })
    get().editor.moveFloat(2, -2)
    expect(get().editor.commitFloat()).toBe(true)
    expect(get().editor.inspected).toEqual({ boardIndex: 11, x: 52, y: 19, statIndex: 5 })
    get().history.undo()
    expect(get().editor.inspected).toEqual({ boardIndex: 11, x: 50, y: 21, statIndex: 5 })
    get().editor.setSelection(rectSelection({ x: 50, y: 21 }, { x: 50, y: 21 }))
    expect(get().editor.liftFloat()).toBe(true)
    get().editor.moveFloat(1, 1)
    expect(get().editor.cancelFloat()).toBe(true)
    expect(get().editor.inspected).toEqual({ boardIndex: 11, x: 50, y: 21, statIndex: 5 })
    cutAt(get, 50, 21)
    expect(get().editor.inspected?.statIndex).toBeUndefined()
    get().editor.switchBoard(12)
    pasteAt(get, 10, 10)
    const at = statAt(get().doc.world.boards[12] as Board, 10, 10)
    expect(at).toBeGreaterThan(0)
    expect(get().editor.inspected).toEqual({ boardIndex: 12, x: 10, y: 10, statIndex: at })
  })

  it('vp0-5 opening another member of a bind group moves the program’s chip to it (and "Follow selection" back)', () => {
    let w = object(worldWithBoards(2), 1, 10, 5, '@a\r')
    w = withStat(withTile(w, 1, 12, 5, E.OBJECT, 0x0f), 1, { x: 12, y: 5, bindIndex: 1, code: '' })
    const get = open(w)
    const b1 = get().doc.world.boards[1] as Board
    get().code.openCode({ boardIndex: 1, statIndex: 1 })
    get().code.openCode({ boardIndex: 1, statIndex: 2 })
    expect(get().code.buffers).toHaveLength(1)
    expect(get().code.buffers[0]).toMatchObject({ boardIndex: 1, statIndex: 2, sid: b1.stats[2]?.id, pid: b1.stats[1]?.pid })
    get().code.retarget({ boardIndex: 1, statIndex: 1 })
    expect(get().code.buffers).toHaveLength(1)
    expect(get().code.buffers[0]).toMatchObject({ boardIndex: 1, statIndex: 1, sid: b1.stats[1]?.id, pid: b1.stats[1]?.pid })
  })

  it("vp0-6 'Copy N ignores' after Duplicate board was undone adds nothing (no phantom 'no longer in the world' rows)", async () => {
    const get = open(object(worldWithBoards(2), 1, 10, 5, `@a\r${SEND}\r`))
    get().validation.ignore(await lintId(get, 'a', 'L65'))
    const before = get().doc.meta.ignoredDiagnostics
    expect(duplicateBoardAt(get, 1).ok).toBe(true)
    const toast = get().view.toasts.find((t) => /Copy 1 ignore/.test(t.actions?.[0]?.label ?? ''))
    expect(toast).toBeDefined()
    get().history.undo()
    toast?.actions?.[0]?.run?.()
    expect(get().doc.meta.ignoredDiagnostics).toBe(before)
    expect((await problems(get, ['L65'])).parked).toEqual([])
  })

  it('vb0-2 Problems lists an ignore once while the (stale) feed still has the finding the live world parks', async () => {
    const get = open(twoObjects())
    const id = await lintId(get, 'a', 'L65')
    get().validation.ignore(id)
    await get().validation.validateNow()
    cutAt(get, 10, 5)
    const s = get()
    // The feed has not caught up with the Cut yet.
    expect(Object.values(s.validation.oop).flat().some((d) => d.id === id)).toBe(true)
    const hidden = parkedIgnoreDiagnostics(s.doc.world, s.doc.meta.ignoredDiagnostics, s.doc.meta.suppressions)
    expect(hidden.map((d) => d.id)).toEqual([id])
    const model = buildProblemsModel(s.validation, { ...DEFAULT_PROBLEMS_FILTER, scope: 'all', levels: ALL_LEVELS }, { boardIndex: 1, expert: true, ignored: s.doc.meta.ignoredDiagnostics, world: s.doc.world, hidden })
    expect(model.ignored.filter((d) => d.id === id)).toHaveLength(1)
    expect(new Set(model.ignored.map((d) => d.id)).size).toBe(model.ignored.length)
    // Two boards' results holding the same program's finding for a moment (Cut + Paste onto another board): once.
    const finding = Object.values(s.validation.oop).flat().find((d) => d.id === id)!
    const doubled = { ...s.validation, oop: { ...s.validation.oop, '2:1': [{ ...finding, location: { ...finding.location, board: 2 } }] } }
    const m2 = buildProblemsModel(doubled, { ...DEFAULT_PROBLEMS_FILTER, scope: 'all', levels: ALL_LEVELS }, { boardIndex: 1, expert: true, ignored: s.doc.meta.ignoredDiagnostics, world: s.doc.world, hidden })
    expect(m2.ignored.filter((d) => d.id === id)).toHaveLength(1)
  })

  it('vb0-3 Delete board parks the entries about its programs; a world that brings the board back (a version restore) attaches them', async () => {
    let w = object(worldWithBoards(3), 2, 10, 10, `@a\r${SEND}\r`)
    w = object(w, 1, 5, 5, `@b\r${SEND}\r`)
    const get = open(w)
    get().validation.ignore(await lintId(get, 'a', 'L65'))
    const snapshot = structuredClone(get().doc.world) // what the version history stores
    const entry = get().doc.meta.ignoredDiagnostics[0]
    expect(deleteBoardAt(get, 2).ok).toBe(true)
    expect(get().doc.meta.ignoredDiagnostics).toEqual([entry])
    expect((await problems(get, ['L65'])).parked).toEqual([entry])
    // Version history › Restore here.
    restoreVersion(get, snapshot)
    expect(await problems(get, ['L65'])).toMatchObject({ shown: ['L65 @b'], parked: [] })
  })
})

describe('checker round 2: Cut + Paste, parked rows and the inspected stat across board deletes', () => {
  const twoObjects = (): World => object(object(worldWithBoards(2), 1, 10, 5, `@a\r${SEND}\r`), 1, 30, 5, `@b\r${SEND}\r`)
  const cutAt = (get: Get, x1: number, y1: number, x2 = x1, y2 = y1): void => {
    get().editor.setSelection(rectSelection({ x: x1, y: y1 }, { x: x2, y: y2 }))
    expect(copyToClipboard(get, { cut: true })).not.toBeNull()
  }
  const float = (get: Get, x: number, y: number): void => {
    expect(pasteClipAsFloat(get, clipboardClip()!, { at: { x, y } })).toBe(true)
  }
  const pasteAt = (get: Get, x: number, y: number): void => {
    float(get, x, y)
    expect(get().editor.commitFloat()).toBe(true)
  }
  /** @a's ignore, suppression and code tab are back with it (on board `b` at (x,y)). */
  const aIsBack = async (get: Get, b: number, x: number, y: number): Promise<void> => {
    expect(await problems(get, ['L65'])).toMatchObject({ shown: ['L65 @b'], parked: [] })
    const at = statAt(get().doc.world.boards[b] as Board, x, y)
    expect(at).toBeGreaterThan(0)
    // Its own "Ignore on this line" key and its Problems ignore.
    expect(panelHidden(get, b, at)).toEqual(['L65:2', 'L65:2'])
    expect(get().code.buffers[0]?.parked).toBeUndefined()
    expect(get().code.buffers[0]).toMatchObject({ boardIndex: b, statIndex: at })
  }
  const setUpA = async (get: Get): Promise<void> => {
    get().validation.ignore(await lintId(get, 'a', 'L65'))
    ignoreLine(get, 1, statOf(get, 1, 'a'), 'L65', SEND)
    get().code.openCode({ boardIndex: 1, statIndex: statOf(get, 1, 'a') })
  }

  it('c1-1 the first paste of a Cut keeps its program while the Code panel’s edit of another program is still open; that edit is its own undo step', async () => {
    const get = open(twoObjects())
    await setUpA(get)
    cutAt(get, 10, 5)
    expect(get().code.buffers[0]?.parked).toBe(true)
    // The Code panel's idle push / blur: its transaction stays open (up to 2 s after leaving the editor).
    const session = new CodeSession(get)
    expect(session.push({ boardIndex: 1, statIndex: statOf(get, 1, 'b') }, `@b\r${SEND}\r'fixed\r`)).toBe('ok')
    expect(get().doc.txn).not.toBeNull()
    pasteAt(get, 20, 10)
    await aIsBack(get, 1, 20, 10)
    const labels = historyTimeline(get).labels
    expect(labels).toHaveLength(3)
    expect(labels[0]).toBe('Cut 1×1')
    expect(labels[2]).toMatch(/^Paste 1×1/)
    // Undo the paste, then the code edit: the Cut stays (the ignore and the suppression are parked).
    get().history.undo()
    expect((await problems(get, ['L65'])).parked).toHaveLength(2)
    get().history.undo()
    expect(statAt(get().doc.world.boards[1] as Board, 10, 5)).toBe(-1)
    expect(programCode(get().doc.world, { boardIndex: 1, statIndex: statOf(get, 1, 'b') })).toBe(`@b\r${SEND}\r`)
    // Redo both: the paste puts @a back again.
    get().history.redo()
    get().history.redo()
    await aIsBack(get, 1, 20, 10)
  })

  it("c1-2 a paste of a Cut that places none of its stats (the player's cell) leaves the Cut pastable", async () => {
    const get = open(twoObjects())
    await setUpA(get)
    cutAt(get, 10, 5)
    const p = get().doc.world.boards[1]?.stats[0] as { x: number; y: number }
    pasteAt(get, p.x, p.y)
    expect(get().doc.world.boards[1]?.stats).toHaveLength(2)
    expect((await problems(get, ['L65'])).parked).toHaveLength(2)
    pasteAt(get, 20, 10)
    await aIsBack(get, 1, 20, 10)
    // That paste is the one that put @a back: a further paste is a copy.
    pasteAt(get, 40, 15)
    expect((await problems(get, ['L65'])).shown).toEqual(['L65 @a', 'L65 @b'])
  })

  it("c1-2 'Paste only tiles without stats' of a Cut leaves the Cut pastable", async () => {
    const get = open(withTile(twoObjects(), 1, 11, 5, E.NORMAL, 0x0e))
    await setUpA(get)
    cutAt(get, 10, 5, 11, 5)
    float(get, 40, 15)
    // A float without stats is no paste of the Cut.
    expect((get().editor.float?.clip as { cut?: unknown }).cut).toBeDefined()
    expect((floatWithoutStats(get().editor.float!)?.clip as { cut?: unknown }).cut).toBeUndefined()
    expect(commitFloatWithoutStats(get)).toBe(true)
    // The wall was pasted (an undo step of its own); the object was not.
    expect(get().doc.world.boards[1]?.elements[tileIndex(41, 15)]).toBe(E.NORMAL)
    expect(statAt(get().doc.world.boards[1] as Board, 40, 15)).toBe(-1)
    expect((await problems(get, ['L65'])).parked).toHaveLength(2)
    pasteAt(get, 20, 10)
    await aIsBack(get, 1, 20, 10)
  })

  it("c1-3 a parked row names its last board in the live numbering (undo and redo stacks); a deleted board is said so and has no Locate", async () => {
    // [Title, Board 1, Board 2, Board 3, Board 4]: @a on Board 3.
    let w = object(worldWithBoards(5), 3, 10, 5, `@a\r${SEND}\r`)
    w = object(w, 4, 40, 20, '@c\r')
    const get = open(w, 'tool', 3)
    get().validation.ignore(await lintId(get, 'a', 'L65'))
    edit(get, 'Erase', 3, (b) => eraseTile(b, 10, 5).board)
    expect(deleteBoardAt(get, 1).ok).toBe(true)
    // Board 3 is now B2.
    expect(boardTitle(get().doc.world, 2)).toBe('Board 3')
    let rows = parkedRows(get)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.location).toEqual({ board: 2, x: 10, y: 5 })
    expect(locationCaption(rows[0]!, get().doc.world)).toBe('Last on B2 (10,5) @a:2')
    expect(locateTargetFor(rows[0]!, get().doc.world)).toEqual({ boardIndex: 2, x: 10, y: 5 })
    // Its board deleted too: no location on another board, no Locate, the caption says so.
    expect(deleteBoardAt(get, 2).ok).toBe(true)
    rows = parkedRows(get)
    expect(rows[0]?.location).toEqual({})
    expect(rows[0]?.parkedDeletedBoard).toBe('Board 3')
    expect(locationCaption(rows[0]!, get().doc.world)).toBe('Last on a deleted board (Board 3) @a:2')
    expect(locateTargetFor(rows[0]!, get().doc.world)).toBeNull()
    const dialogs: unknown[] = []
    const s = get()
    const view = { ...s.view, openDialog: (d: unknown) => void dialogs.push(d), locate: (t: unknown) => void dialogs.push(t) }
    locateDiagnostic(() => ({ ...s, view }) as unknown as RootState, rows[0]!)
    expect(dialogs).toEqual([])
    // Undo both deletes: B3 again.
    get().history.undo()
    get().history.undo()
    rows = parkedRows(get)
    expect(rows[0]?.location).toEqual({ board: 3, x: 10, y: 5 })
  })

  it('c1-3 a parked row found on the redo stack across a board insert is in the live numbering', async () => {
    const get = open(worldWithBoards(3), 'tool', 2)
    expect(addNewBoard(get, { after: 0 }).ok).toBe(true) // [Title, new, Board 1, Board 2]
    const at = place(get, 3, 10, 5, `@a\r${SEND}\r`)
    expect(at).toBe(1)
    get().validation.ignore(await lintId(get, 'a', 'L65'))
    get().history.undo() // the placement
    get().history.undo() // the insert: Board 2 is B2 again
    expect(boardTitle(get().doc.world, 2)).toBe('Board 2')
    const rows = parkedRows(get)
    expect(rows[0]?.location).toEqual({ board: 2, x: 10, y: 5 })
  })

  it('c1-4 the inspected stat of a deleted board comes back with Undo, Redo, a jump and a version restore', () => {
    let w = object(worldWithBoards(3), 2, 10, 5, '@x\r')
    w = object(w, 2, 20, 5, '@y\r')
    const get = open(w, 'tool', 2)
    const snapshot = structuredClone(get().doc.world)
    get().editor.inspect({ boardIndex: 2, x: 20, y: 5, statIndex: 2 })
    const named = { boardIndex: 2, x: 20, y: 5, statIndex: 2 }
    const away = (): void => {
      // Nothing else is shown in its place (no cell of another board).
      expect(get().editor.inspected?.statIndex).toBeUndefined()
      expect(selectInspectedStat(get())).toBeNull()
      expect(selectInspectedTile(get())).toBeNull()
    }
    expect(deleteBoardAt(get, 2).ok).toBe(true)
    away()
    get().history.undo()
    expect(get().editor.inspected).toEqual(named)
    get().history.redo()
    away()
    // A board insert while it is away, then a jump back to the start.
    expect(addNewBoard(get, { after: 0 }).ok).toBe(true)
    away()
    get().history.jumpTo(0)
    expect(get().editor.inspected).toEqual(named)
    get().history.jumpTo(2)
    away()
    // Version history › Restore here: the stat is back.
    restoreVersion(get, snapshot)
    expect(get().editor.inspected).toEqual(named)
  })
})

describe('checker round 3: a version restore replaces the world (its board numbering is unknown)', () => {
  const cutAt = (get: Get, x: number, y: number): void => {
    get().editor.setSelection(rectSelection({ x, y }, { x, y }))
    expect(copyToClipboard(get, { cut: true })).not.toBeNull()
  }
  type Row = { location: UiDiagnostic['location']; deleted?: string; caption: string; locate: unknown; canLocate: boolean }
  /** The parked rows by program name: their location, caption and Locate. */
  const rowsByName = (get: Get): Record<string, Row> => {
    const w = get().doc.world
    const out: Record<string, Row> = {}
    for (const d of parkedRows(get)) {
      out[d.parkedName ?? d.id] = {
        location: d.location,
        ...(d.parkedDeletedBoard !== undefined ? { deleted: d.parkedDeletedBoard } : {}),
        caption: locationCaption(d, w),
        locate: locateTargetFor(d, w),
        canLocate: canLocate(d),
      }
    }
    return out
  }
  /** A row last seen across a restore: no board, no Locate; its program and line (br-6). */
  const unknown = (name: string) => ({ location: {}, caption: `No longer in the world · ${name}:2`, locate: null, canLocate: false })
  /** Locate on a row without a board does nothing (no board, no World settings). */
  const locateDoesNothing = (get: Get): void => {
    const s = get()
    const calls: unknown[] = []
    const view = { ...s.view, openDialog: (d: unknown) => void calls.push(d), locate: (t: unknown) => void calls.push(t) }
    for (const d of parkedRows(get)) locateDiagnostic(() => ({ ...s, view }) as unknown as RootState, d)
    expect(calls).toEqual([])
  }

  it('c2-1 after Restore version a parked row names no board (never one of the old numbering, never "deleted"); undo / redo / jumps across the restore too', async () => {
    // The stored version: [Title, Board 1, Board 2].
    const get = open(worldWithBoards(3), 'tool', 1)
    const version = structuredClone(get().doc.world)
    expect(addNewBoard(get, { after: 0 }).ok).toBe(true) // [Title, Untitled 1, Board 1, Board 2]
    expect(boardTitle(get().doc.world, 2)).toBe('Board 1')
    place(get, 2, 10, 5, `@a\r${SEND}\r`) // on 'Board 1' (B2 now, B1 in the version)
    place(get, 3, 30, 5, `@b\r${SEND}\r`) // on 'Board 2' (B3 now, B2 in the version)
    get().validation.ignore(await lintId(get, 'a', 'L65'))
    get().validation.ignore(await lintId(get, 'b', 'L65'))
    edit(get, 'Erase', 2, (b) => eraseTile(b, 10, 5).board)
    edit(get, 'Erase', 3, (b) => eraseTile(b, 30, 5).board)
    const known = {
      '@a': { location: { board: 2, x: 10, y: 5 }, caption: 'Last on B2 (10,5) @a:2', locate: { boardIndex: 2, x: 10, y: 5 }, canLocate: true },
      '@b': { location: { board: 3, x: 30, y: 5 }, caption: 'Last on B3 (30,5) @b:2', locate: { boardIndex: 3, x: 30, y: 5 }, canLocate: true },
    }
    expect(rowsByName(get)).toEqual(known)
    // Timeline: add board (1), place @a (2), place @b (3), erase @a (4), erase @b (5), restore (6).
    restoreVersion(get, version)
    expect(get().doc.world.boards.map((_, i) => boardTitle(get().doc.world, i))).toEqual(['Title screen', 'Board 1', 'Board 2'])
    expect(rowsByName(get)).toEqual({ '@a': unknown('@a'), '@b': unknown('@b') })
    locateDoesNothing(get)
    // Undo of the restore: the numbering @a and @b were last seen in is live again.
    get().history.undo()
    expect(rowsByName(get)).toEqual(known)
    // Redo of the restore (the undo stack holds it again).
    get().history.redo()
    expect(rowsByName(get)).toEqual({ '@a': unknown('@a'), '@b': unknown('@b') })
    // Jumps across the restore, one step and several at once.
    get().history.jumpTo(5)
    expect(rowsByName(get)).toEqual(known)
    get().history.jumpTo(6)
    expect(rowsByName(get)).toEqual({ '@a': unknown('@a'), '@b': unknown('@b') })
    get().history.jumpTo(3)
    expect(rowsByName(get)).toEqual({})
    get().history.jumpTo(6)
    expect(rowsByName(get)).toEqual({ '@a': unknown('@a'), '@b': unknown('@b') })
    // Back before the board insert (the redo stack holds the restore, farther from the live world than where they were
    // last seen): their boards are known, in the numbering of the world before the insert.
    get().history.jumpTo(0)
    expect(rowsByName(get)).toEqual({
      '@a': { location: { board: 1, x: 10, y: 5 }, caption: 'Last on B1 (10,5) @a:2', locate: { boardIndex: 1, x: 10, y: 5 }, canLocate: true },
      '@b': { location: { board: 2, x: 30, y: 5 }, caption: 'Last on B2 (30,5) @b:2', locate: { boardIndex: 2, x: 30, y: 5 }, canLocate: true },
    })
  })

  it('c2-1 a row last seen behind a restore on the redo stack names no board; a board deleted before a restore is not called deleted', async () => {
    // The stored version: [Title, Board 1, Board 2] with @v on 'Board 2' (B2).
    const get = open(object(worldWithBoards(3), 2, 10, 5, `@v\r${SEND}\r`), 'tool', 1)
    const version = structuredClone(get().doc.world)
    place(get, 1, 30, 5, `@d\r${SEND}\r`)
    get().validation.ignore(await lintId(get, 'd', 'L65'))
    edit(get, 'Erase', 2, (b) => eraseTile(b, 10, 5).board)
    get().history.clear() // nothing in history has @v now
    expect(addNewBoard(get, { after: 0 }).ok).toBe(true)
    expect(addNewBoard(get, { after: 0 }).ok).toBe(true) // [Title, Untitled, Untitled, Board 1, Board 2]
    // @d erased, then its board deleted: a board operation removed it.
    edit(get, 'Erase', 3, (b) => eraseTile(b, 30, 5).board)
    expect(deleteBoardAt(get, 3).ok).toBe(true) // [Title, Untitled, Untitled, Board 2]
    const deleted = { location: {}, deleted: 'Board 1', caption: 'Last on a deleted board (Board 1) @d:2', locate: null, canLocate: false }
    expect(rowsByName(get)).toEqual({ '@d': deleted })
    // The restore brings 'Board 1' back (B1 of the version): not "deleted" any more, and no board named either.
    restoreVersion(get, version)
    expect(boardTitle(get().doc.world, 1)).toBe('Board 1')
    get().validation.ignore(await lintId(get, 'v', 'L65'))
    expect(rowsByName(get)).toEqual({ '@d': unknown('@d') })
    // Undo the restore: @v was last seen in the restored world (on the redo stack), not in the live numbering
    // (B2 is an Untitled board now, 'Board 2' is B3).
    get().history.undo()
    expect(boardTitle(get().doc.world, 3)).toBe('Board 2')
    expect(rowsByName(get)).toEqual({ '@d': deleted, '@v': unknown('@v') })
    locateDoesNothing(get)
    // Redo: @v is back; @d is behind the restore again.
    get().history.redo()
    expect(rowsByName(get)).toEqual({ '@d': unknown('@d') })
  })

  for (const ops of ['tool', 'core'] as const) {
    it(`c2-2 an away inspected stat stays on no board when a restore leaves fewer boards; Undo, Redo, jumps and a restore bring it back (${ops} float ops)`, () => {
      // The stored version: [Title, Board 1, Board 2].
      const get = open(worldWithBoards(3), ops, 1)
      const version = structuredClone(get().doc.world)
      expect(addNewBoard(get, { after: 2 }).ok).toBe(true) // board 3
      get().editor.switchBoard(3)
      expect(place(get, 3, 10, 5, '@x\r')).toBe(1)
      const withX = structuredClone(get().doc.world) // a later version that has @x
      const named = { boardIndex: 3, x: 10, y: 5, statIndex: 1 }
      get().editor.inspect(named)
      const sid = get().doc.world.boards[3]?.stats[1]?.id
      expect(sid).toBeDefined()
      const away = (boardIndex: number): void => {
        expect(get().editor.inspected).toEqual({ boardIndex, x: 10, y: 5, sid })
        if (boardIndex < 0) {
          // Nothing else is shown in its place (no cell of another board).
          expect(selectInspectedStat(get())).toBeNull()
          expect(selectInspectedTile(get())).toBeNull()
        }
      }
      // Timeline: add board (1), place @x (2), cut @x (3), restore (4).
      cutAt(get, 10, 5)
      away(3)
      restoreVersion(get, version)
      expect(get().doc.world.boards).toHaveLength(3)
      away(-1)
      get().history.undo() // the restore
      away(-1)
      get().history.undo() // the Cut
      expect(get().editor.inspected).toEqual(named)
      get().history.redo() // the Cut
      away(3)
      get().history.redo() // the restore
      away(-1)
      // A jump across the Cut and the restore at once, and back.
      get().history.jumpTo(2)
      expect(get().editor.inspected).toEqual(named)
      get().history.jumpTo(4)
      away(-1)
      get().history.jumpTo(2)
      expect(get().editor.inspected).toEqual(named)
      // Erase instead of Cut, then a restore with fewer boards and a jump back across both.
      edit(get, 'Erase', 3, (b) => eraseTile(b, 10, 5).board)
      away(3)
      restoreVersion(get, version)
      away(-1)
      get().history.jumpTo(2)
      expect(get().editor.inspected).toEqual(named)
      get().history.jumpTo(4)
      away(-1)
      // A restore of a version that has @x brings it back.
      restoreVersion(get, withX)
      expect(get().editor.inspected).toEqual(named)
    })
  }
})

describe('checker round 4: a world replacement takes an away inspected stat off the board numbering', () => {
  const cutAt = (get: Get, x: number, y: number): void => {
    get().editor.setSelection(rectSelection({ x, y }, { x, y }))
    expect(copyToClipboard(get, { cut: true })).not.toBeNull()
  }
  /** What the Tile tab shows and what Ctrl+E ("Open or close code (inspected object)") opens. */
  const shown = (get: Get): { stat: unknown; tile: unknown; program: unknown } => {
    const s = get()
    const ins = s.editor.inspected
    return { stat: selectInspectedStat(s), tile: selectInspectedTile(s), program: ins ? programRefAt(s.doc.world, ins.boardIndex, ins.x, ins.y, ins.statIndex) : null }
  }
  const nothing = { stat: null, tile: null, program: null }
  /**
   * The stored version: [Title screen, Board 1, Board 2] with @w on 'Board 2' (B2) at (10,5). A board inserted
   * after the title moves 'Board 1' to B2, where @x is placed at the same cell and inspected: in the version, B2 is
   * @w's board.
   */
  const setUp = (ops: 'tool' | 'core') => {
    const get = open(object(worldWithBoards(3), 2, 10, 5, '@w\r'), ops, 1)
    const version = structuredClone(get().doc.world)
    const wSid = get().doc.world.boards[2]?.stats[1]?.id as string
    expect(addNewBoard(get, { after: 0 }).ok).toBe(true) // [Title, Untitled 1, Board 1, Board 2]
    get().editor.switchBoard(2)
    expect(boardTitle(get().doc.world, 2)).toBe('Board 1')
    expect(place(get, 2, 10, 5, '@x\r')).toBe(1)
    const named = { boardIndex: 2, x: 10, y: 5, statIndex: 1 }
    get().editor.inspect(named)
    const sid = get().doc.world.boards[2]?.stats[1]?.id as string
    expect(sid).toBeDefined()
    expect(wSid).toBeDefined()
    return { get, version, named, sid, wSid, offBoard: { boardIndex: NO_BOARD, x: 10, y: 5, sid } }
  }

  for (const ops of ['tool', 'core'] as const) {
    it(`k1-1 a restore that does not hold the cut inspected stat puts it on no board (never the cell of another board); undo, redo, jumps and the Cut's paste bring it back (${ops} float ops)`, () => {
      const { get, version, named, sid, offBoard } = setUp(ops)
      // Timeline: add board (1), place @x (2), cut @x (3), restore (4).
      cutAt(get, 10, 5)
      const cut = { boardIndex: 2, x: 10, y: 5, sid }
      expect(get().editor.inspected).toEqual(cut)
      expect(shown(get)).toEqual({ stat: null, tile: { element: 0, colour: 0 }, program: null })
      restoreVersion(get, version)
      // B2 is 'Board 2' again, with @w at (10,5): the Tile tab and Ctrl+E must not take it for @x's cell.
      expect(boardTitle(get().doc.world, 2)).toBe('Board 2')
      expect(programRefAt(get().doc.world, 2, 10, 5)).toEqual({ boardIndex: 2, statIndex: 1 })
      expect(get().editor.inspected).toEqual(offBoard)
      expect(shown(get)).toEqual(nothing)
      get().history.undo() // the restore: @x is still cut there
      expect(get().editor.inspected).toEqual(offBoard)
      expect(shown(get)).toEqual(nothing)
      get().history.undo() // the Cut
      expect(get().editor.inspected).toEqual(named)
      get().history.redo() // the Cut
      expect(get().editor.inspected).toEqual(cut)
      get().history.redo() // the restore
      expect(get().editor.inspected).toEqual(offBoard)
      expect(shown(get)).toEqual(nothing)
      // Jumps across the restore: one step, then across the Cut too, and back across both.
      get().history.jumpTo(3)
      expect(get().editor.inspected).toEqual(offBoard)
      get().history.jumpTo(2)
      expect(get().editor.inspected).toEqual(named)
      get().history.jumpTo(4)
      expect(get().editor.inspected).toEqual(offBoard)
      expect(shown(get)).toEqual(nothing)
      // The Cut is on the undo stack (in effect): its paste brings @x back, on the board it is pasted on.
      get().editor.switchBoard(1)
      expect(pasteClipAsFloat(get, clipboardClip()!, { at: { x: 30, y: 7 } })).toBe(true)
      expect(get().editor.commitFloat()).toBe(true)
      const at = statAt(get().doc.world.boards[1] as Board, 30, 7)
      expect(get().doc.world.boards[1]?.stats[at]?.id).toBe(sid)
      expect(get().editor.inspected).toEqual({ boardIndex: 1, x: 30, y: 7, statIndex: at })
      get().history.undo() // the paste: away again, on the board it was pasted on
      expect(get().editor.inspected).toEqual({ boardIndex: 1, x: 30, y: 7, sid })
    })

    it(`k1-1 a restore that does not hold the inspected stat puts it on no board; one that holds it under another number names it there; undo / redo / jumps across both (${ops} float ops)`, () => {
      const { get, version, named, sid, wSid, offBoard } = setUp(ops)
      // A version with @x on 'Board 1' as B1 (the inserted board deleted).
      expect(deleteBoardAt(get, 1).ok).toBe(true)
      expect(get().editor.inspected).toEqual({ ...named, boardIndex: 1 })
      const withX = structuredClone(get().doc.world)
      get().history.undo()
      expect(get().editor.inspected).toEqual(named)
      // Timeline: add board (1), place @x (2), restore the version (3).
      restoreVersion(get, version)
      expect(boardTitle(get().doc.world, 2)).toBe('Board 2')
      expect(get().editor.inspected).toEqual(offBoard)
      expect(shown(get)).toEqual(nothing)
      get().history.undo()
      expect(get().editor.inspected).toEqual(named)
      get().history.redo()
      expect(get().editor.inspected).toEqual(offBoard)
      // Back before @x was placed (away on its own board, 'Board 1'), and forward across the restore again.
      get().history.jumpTo(1)
      expect(get().editor.inspected).toEqual({ boardIndex: 2, x: 10, y: 5, sid })
      expect(boardTitle(get().doc.world, 2)).toBe('Board 1')
      get().history.jumpTo(3)
      expect(get().editor.inspected).toEqual(offBoard)
      // Restore the version that has @x (4): named on its board there (B1).
      restoreVersion(get, withX)
      expect(get().editor.inspected).toEqual({ ...named, boardIndex: 1 })
      get().history.undo()
      expect(get().editor.inspected).toEqual(offBoard)
      get().history.redo()
      expect(get().editor.inspected).toEqual({ ...named, boardIndex: 1 })
      get().history.jumpTo(2)
      expect(get().editor.inspected).toEqual(named)
      // @w ('Board 2': B3 here, B2 in both versions) follows its identity across the restores.
      get().editor.inspect({ boardIndex: 3, x: 10, y: 5, statIndex: 1 })
      expect(get().doc.world.boards[3]?.stats[1]?.id).toBe(wSid)
      get().history.jumpTo(3)
      expect(get().editor.inspected).toEqual({ boardIndex: 2, x: 10, y: 5, statIndex: 1 })
      get().history.jumpTo(4)
      expect(get().editor.inspected).toEqual({ boardIndex: 2, x: 10, y: 5, statIndex: 1 })
      get().history.jumpTo(2)
      expect(get().editor.inspected).toEqual({ boardIndex: 3, x: 10, y: 5, statIndex: 1 })
    })
  }
})

describe('checker round 5: an inspected cell across a world replacement; parked rows tell their entries apart', () => {
  /** What the Tile tab shows and what Ctrl+E ("Open or close code (inspected object)") opens. */
  const shown = (get: Get): { stat: unknown; tile: unknown; program: unknown } => {
    const s = get()
    const ins = s.editor.inspected
    return { stat: selectInspectedStat(s), tile: selectInspectedTile(s), program: ins ? programRefAt(s.doc.world, ins.boardIndex, ins.x, ins.y, ins.statIndex) : null }
  }
  const nothing = { stat: null, tile: null, program: null }

  for (const ops of ['tool', 'core'] as const) {
    it(`k2-1 an inspected cell (no stat identity) of a board other than the shown one names no board after a restore, so the Tile tab and Ctrl+E never take another board's object; undo / redo / jumps too; on the shown board it keeps its number with the view (${ops} float ops)`, () => {
      // The stored version: [Title, Board 1, Board 2] with @w on 'Board 2' (B2) at (10,5).
      const get = open(object(worldWithBoards(3), 2, 10, 5, '@w\r'), ops, 1)
      const version = structuredClone(get().doc.world)
      expect(addNewBoard(get, { after: 0 }).ok).toBe(true) // [Title, Untitled 1, Board 1, Board 2]
      get().editor.switchBoard(2)
      expect(boardTitle(get().doc.world, 2)).toBe('Board 1')
      expect(place(get, 2, 10, 5, '@x\r')).toBe(1)
      /** Ctrl+click (ui/tools/tools/common.ts inspectCell) at (10,5) of board `b`: a cell, no stat index. */
      const ctrlClick = (b: number): void => {
        get().editor.switchBoard(b)
        inspectCell(get, 10, 5, { reveal: true })
        expect(get().editor.inspected).toEqual({ boardIndex: b, x: 10, y: 5 })
      }
      ctrlClick(2)
      expect(shown(get)).toMatchObject({ stat: { stat: { code: '@x\r' } }, program: { boardIndex: 2, statIndex: 1 } })
      get().editor.switchBoard(1)
      // Timeline: add board (1), place @x (2), restore (3).
      restoreVersion(get, version)
      // B2 is 'Board 2' now, with @w at (10,5); the view (B1) is 'Board 1', the board the user clicked on.
      expect(boardTitle(get().doc.world, 2)).toBe('Board 2')
      expect(boardTitle(get().doc.world, 1)).toBe('Board 1')
      expect(programRefAt(get().doc.world, 2, 10, 5)).toEqual({ boardIndex: 2, statIndex: 1 })
      expect(get().editor.inspected).toBeNull()
      expect(shown(get)).toEqual(nothing)
      // Undo of the restore while @w ('Board 2', B2 here, B3 there) is inspected from B1.
      ctrlClick(2)
      expect(shown(get)).toMatchObject({ stat: { stat: { code: '@w\r' } } })
      get().editor.switchBoard(1)
      get().history.undo()
      expect(get().editor.inspected).toBeNull()
      expect(shown(get)).toEqual(nothing)
      // Redo of the restore while @w (B3 here, B2 there) is inspected from B1.
      ctrlClick(3)
      get().editor.switchBoard(1)
      get().history.redo()
      expect(get().editor.inspected).toBeNull()
      expect(shown(get)).toEqual(nothing)
      // Jumps across the restore (and the placement), inspected by the keyboard cursor (cursor-follow, editor.ts).
      get().editor.switchBoard(2)
      get().editor.setCursor(11, 5)
      get().editor.moveCursor(-1, 0)
      expect(get().editor.inspected).toEqual({ boardIndex: 2, x: 10, y: 5 })
      get().editor.switchBoard(1)
      get().history.jumpTo(1)
      expect(get().editor.inspected).toBeNull()
      ctrlClick(2)
      get().editor.switchBoard(1)
      get().history.jumpTo(3)
      expect(get().editor.inspected).toBeNull()
      expect(shown(get)).toEqual(nothing)
      // On the shown board a cell keeps its number together with the view: what the user looks at is that board.
      get().history.jumpTo(2)
      ctrlClick(2)
      restoreVersion(get, version)
      expect(get().editor.boardIndex).toBe(2)
      expect(get().editor.inspected).toEqual({ boardIndex: 2, x: 10, y: 5 })
      expect(shown(get)).toMatchObject({ stat: { stat: { code: '@w\r' } } })
    })

    it(`k2-1 the inspected player (stat 0 has no identity) of a board other than the shown one names no board after a restore; undo / redo too (${ops} float ops)`, () => {
      const get = open(worldWithBoards(3), ops, 1)
      const version = structuredClone(get().doc.world)
      expect(addNewBoard(get, { after: 0 }).ok).toBe(true) // [Title, Untitled 1, Board 1, Board 2]
      get().editor.switchBoard(2)
      const p = get().doc.world.boards[2]?.stats[0] as { x: number; y: number }
      const player = { boardIndex: 2, x: p.x, y: p.y, statIndex: 0 }
      get().editor.inspect(player)
      get().editor.switchBoard(1)
      // Timeline: add board (1), restore (2).
      restoreVersion(get, version)
      expect(get().editor.inspected).toBeNull()
      get().editor.inspect(player)
      get().history.undo()
      expect(get().editor.inspected).toBeNull()
      get().editor.switchBoard(1)
      get().editor.inspect(player)
      get().history.redo()
      expect(get().editor.inspected).toBeNull()
      // Redo shows the restore's board (B1): the player inspected on B2 would be another board's there (f1-1).
      get().history.undo()
      get().editor.switchBoard(2)
      get().editor.inspect(player)
      get().history.redo()
      expect(get().editor.boardIndex).toBe(1)
      expect(get().editor.inspected).toBeNull()
      // The shown board's player stays (its number goes with the view, which Undo and Redo keep on B1).
      get().history.undo()
      expect(get().editor.boardIndex).toBe(1)
      const p1 = get().doc.world.boards[1]?.stats[0] as { x: number; y: number }
      const shownPlayer = { boardIndex: 1, x: p1.x, y: p1.y, statIndex: 0 }
      get().editor.inspect(shownPlayer)
      get().history.redo()
      expect(get().editor.boardIndex).toBe(1)
      expect(get().editor.inspected).toEqual(shownPlayer)
      get().history.undo()
      expect(get().editor.inspected).toEqual(shownPlayer)
      // Undo shows the restore's board (B1) too: a player inspected on the board shown before it (B2) is cleared.
      get().history.redo()
      get().editor.switchBoard(2)
      const p2 = get().doc.world.boards[2]?.stats[0] as { x: number; y: number }
      get().editor.inspect({ boardIndex: 2, x: p2.x, y: p2.y, statIndex: 0 })
      get().history.undo()
      expect(get().editor.boardIndex).toBe(1)
      expect(get().editor.inspected).toBeNull()
    })

    /** Ctrl+click (ui/tools/tools/common.ts inspectCell) at (10,5) of board `b`: a cell, no stat index. */
    const ctrlClickOn = (get: Get, b: number): void => {
      get().editor.switchBoard(b)
      inspectCell(get, 10, 5, { reveal: true })
      expect(get().editor.boardIndex).toBe(b)
      expect(get().editor.inspected).toEqual({ boardIndex: b, x: 10, y: 5 })
    }

    it(`f1-1 Undo, Redo and jumps across a restore move the view to the change's board: an inspected cell kept with the view it had is cleared when that view is left, so the Tile tab and Ctrl+E never take another board's object (${ops} float ops)`, () => {
      // The stored version: [Title, Board 1, Board 2] with @w on 'Board 2' (B2) at (10,5).
      const get = open(object(worldWithBoards(3), 2, 10, 5, '@w\r'), ops, 1)
      const version = structuredClone(get().doc.world)
      const title = (b: number): string => boardTitle(get().doc.world, b)
      expect(addNewBoard(get, { after: 0 }).ok).toBe(true) // [Title, Untitled 1, Board 1, Board 2]
      get().editor.switchBoard(2)
      expect(title(2)).toBe('Board 1')
      expect(place(get, 2, 10, 5, '@x\r')).toBe(1)
      // Timeline: add board (1), place @x (2), restore made on B1 (3): Undo and Redo of it show B1.
      get().editor.switchBoard(1)
      restoreVersion(get, version)
      expect(get().history.past.at(-1)?.boardIndex).toBe(1)
      // Undo while @w's cell ('Board 2', B2 here) is inspected on the board shown: B2 is 'Board 1' (@x) there.
      ctrlClickOn(get, 2)
      expect(title(2)).toBe('Board 2')
      expect(shown(get)).toMatchObject({ stat: { stat: { code: '@w\r' } }, program: { boardIndex: 2, statIndex: 1 } })
      get().history.undo()
      expect(get().editor.boardIndex).toBe(1)
      expect(title(1)).toBe('Untitled 1')
      expect(get().editor.inspected).toBeNull()
      expect(shown(get)).toEqual(nothing)
      // Redo while @x's cell ('Board 1', B2 here) is inspected on the board shown: the view goes to B1, which is
      // 'Board 1' there, and B2 is 'Board 2' (@w).
      ctrlClickOn(get, 2)
      expect(title(2)).toBe('Board 1')
      expect(shown(get)).toMatchObject({ stat: { stat: { code: '@x\r' } }, program: { boardIndex: 2, statIndex: 1 } })
      get().history.redo()
      expect(get().editor.boardIndex).toBe(1)
      expect(title(1)).toBe('Board 1')
      expect(get().editor.inspected).toBeNull()
      expect(shown(get)).toEqual(nothing)
      // A jump forward across the placement and the restore ends on B1 too.
      get().history.jumpTo(1)
      ctrlClickOn(get, 2)
      get().history.jumpTo(3)
      expect(get().editor.boardIndex).toBe(1)
      expect(get().editor.inspected).toBeNull()
      expect(shown(get)).toEqual(nothing)
      // A jump back across the restore and the placement ends on the placement's board (B2): the cell kept with
      // the view is on the board shown, so it stays (its number goes with the view).
      ctrlClickOn(get, 2)
      get().history.jumpTo(1)
      expect(get().editor.boardIndex).toBe(2)
      expect(get().editor.inspected).toEqual({ boardIndex: 2, x: 10, y: 5 })
      // Undo / Redo that show the board the cell is on keep it, both ways.
      get().history.jumpTo(2)
      ctrlClickOn(get, 1)
      get().history.redo()
      expect(get().editor.boardIndex).toBe(1)
      expect(get().editor.inspected).toEqual({ boardIndex: 1, x: 10, y: 5 })
      get().history.undo()
      expect(get().editor.boardIndex).toBe(1)
      expect(get().editor.inspected).toEqual({ boardIndex: 1, x: 10, y: 5 })
    })

    it(`f1-1 a view that falls back onto the inspected cell's board during a jump across a restore, and is then moved away, clears the cell (${ops} float ops)`, () => {
      const get = open(object(worldWithBoards(3), 2, 10, 5, '@w\r'), ops, 1)
      const version = structuredClone(get().doc.world)
      const title = (b: number): string => boardTitle(get().doc.world, b)
      expect(addNewBoard(get, { after: 0 }).ok).toBe(true) // (1) [Title, Untitled 1, Board 1, Board 2]
      get().editor.switchBoard(3)
      restoreVersion(get, version) // (2) made on B3: undoing it shows B3
      expect(get().history.past.at(-1)?.boardIndex).toBe(3)
      // 'Board 1' (B1) is inspected, then a board is added after it and shown (3).
      ctrlClickOn(get, 1)
      expect(title(1)).toBe('Board 1')
      expect(addNewBoard(get, { after: 1 }).ok).toBe(true)
      expect(get().editor.boardIndex).toBe(2)
      expect(get().editor.inspected).toEqual({ boardIndex: 1, x: 10, y: 5 })
      // Jump back across both: undoing the add shows B1 (the board before it), where the cell is, until the
      // restore's undo moves the view to B3. B1 is 'Untitled 1' there.
      get().history.jumpTo(1)
      expect(get().editor.boardIndex).toBe(3)
      expect(title(1)).toBe('Untitled 1')
      expect(get().editor.inspected).toBeNull()
      expect(shown(get)).toEqual(nothing)
    })
  }

  it("br-6 a program's 'no longer in the world' rows name the line each entry is about, and an 'Ignore on this line' key says so; across a restore and a board delete too", async () => {
    // The stored version: [Title, Board 1, Board 2] without @g.
    const get = open(worldWithBoards(3), 'tool', 1)
    const version = structuredClone(get().doc.world)
    const at = place(get, 1, 10, 5, `@g\r${SEND}\r#send elsewhere\r`)
    // Line 2's finding ignored in Problems; line 3's hidden with "Ignore on this line".
    await get().validation.validateNow()
    const line2 = Object.values(get().validation.oop)
      .flat()
      .find((d) => d.rule === 'L65' && d.codeRef?.stat === at && d.codeRef.line === 2)
    expect(line2).toBeDefined()
    get().validation.ignore(line2!.id)
    ignoreLine(get, 1, at, 'L65', '#send elsewhere')
    expect(panelHidden(get, 1, at)).toEqual(['L65:2', 'L65:3'])
    const rows = (): string[] => {
      const w = get().doc.world
      const out = parkedRows(get)
      // One title for both (the rule's): the caption tells them apart.
      expect(new Set(out.map((d) => d.title)).size).toBeLessThanOrEqual(1)
      return out.map((d) => locationCaption(d, w)).sort()
    }
    // Timeline: place @g (1), erase @g (2), restore (3).
    edit(get, 'Erase', 1, (b) => eraseTile(b, 10, 5).board)
    expect(rows()).toEqual(['Last on B1 (10,5) @g:2', 'Last on B1 (10,5) @g:3 · Ignore on this line'])
    // Across a version restore: no board, but still the program and the line.
    restoreVersion(get, version)
    expect(rows()).toEqual(['No longer in the world · @g:2', 'No longer in the world · @g:3 · Ignore on this line'])
    get().history.undo()
    expect(rows()).toEqual(['Last on B1 (10,5) @g:2', 'Last on B1 (10,5) @g:3 · Ignore on this line'])
    // Its board deleted since.
    expect(deleteBoardAt(get, 1).ok).toBe(true)
    expect(rows()).toEqual(['Last on a deleted board (Board 1) @g:2', 'Last on a deleted board (Board 1) @g:3 · Ignore on this line'])
    // Nothing in history any more (e.g. after a reload): the line is unknown, the kind of entry is not.
    get().history.clear()
    expect(rows()).toEqual(['No longer in the world', 'No longer in the world · Ignore on this line'])
    // The user can tell which one to Unignore: the "Ignore on this line" key goes, the Problems ignore stays.
    const key = parkedRows(get).find((d) => d.parkedLineIgnore)
    get().validation.unignore(key!.id)
    expect(rows()).toEqual(['No longer in the world'])
    expect(get().doc.meta.suppressions).toEqual([])
    expect(get().doc.meta.ignoredDiagnostics).toEqual([line2!.id])
  })
})
