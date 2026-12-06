import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { World } from '../../core/model'
import { E } from '../../core/elements'
import { parseWorld } from '../../core/format'
import { validateBoard } from '../../core/validate'
import { storeWith, withStat, withTile, worldWithBoards } from '../testUtils'
import type { AppStore } from '../store'
import type { UiDiagnostic } from '../types'
import {
  boardBytes,
  boardBytesBreakdown,
  buildProblemsModel,
  checkBlockers,
  coreDiagnosticBaseId,
  DEFAULT_PROBLEMS_FILTER,
  dedupeIds,
  findInWorld,
  guardPlaytest,
  levelOfCore,
  levelOfOop,
  locateTargetFor,
  mapOopDiagnostics,
  passExportGate,
  preflightStore,
  selectBoardMarkers,
  selectBoardSummaries,
  selectCellDiagnostics,
  selectEditGuards,
  stepProblem,
  validateOptionsFor,
  analyseBoardLint,
  AnalysisCache,
  flagsKeyOf,
  suppressionKey,
  programOwner,
  parseLintId,
  ignoredLintSuppressions,
  ignoredIdsOnLine,
  programEditorText,
  inspectorRequestStore,
  takeInspectorFieldRequest,
  isDirectFix,
  lineSuppressedDiagnostics,
  suppressionKeysForLintId,
} from './index'
import { HUD_EDIT_LOCKED } from '../slices/docLock'

const DEMO = new Uint8Array(readFileSync(new URL('../../core/__fixtures__/DEMO.ZZT', import.meta.url)))

function all(store: AppStore): UiDiagnostic[] {
  const v = store.getState().validation
  return [...v.world, ...Object.values(v.byBoard).flat(), ...Object.values(v.oop).flat()]
}

function withExit(world: World, board: number, dir: number, to: number): World {
  const b = world.boards[board]
  const exits = b.info.exits.slice()
  exits[dir] = to
  const boards = world.boards.slice()
  boards[board] = { ...b, info: { ...b.info, exits } }
  return { ...world, boards }
}

function withObject(world: World, board: number, x: number, y: number, code: string): World {
  return withStat(withTile(world, board, x, y, E.OBJECT, 0x0f), board, { x, y, p1: 2, cycle: 3, code })
}

/** A world whose board 1 has a one-way east exit to board 2, start board 1. */
function oneWayWorld(): World {
  const w = worldWithBoards(3)
  return withExit({ ...w, info: { ...w.info, currentBoard: 1, name: 'TEST' } }, 1, 3, 2)
}

afterEach(() => {
  vi.useRealTimers()
  preflightStore.getState().close()
})

describe('levels and IDs', () => {
  it('maps core and lint severities to UI levels', () => {
    expect(levelOfCore('block')).toBe('blocker')
    expect(levelOfCore('autofix')).toBe('tidy')
    expect(levelOfCore('warn')).toBe('warning')
    expect(levelOfCore('info')).toBe('info')
    expect(levelOfOop('error')).toBe('error')
    expect(levelOfOop('style')).toBe('style')
  })

  it('keeps a size finding’s ID while the byte count changes, and separates two exits', () => {
    const a = coreDiagnosticBaseId({ rule: 'B-SIZE-1', severity: 'block', message: "The board is 21,304 bytes; ZZT's limit is 20,000.", explanation: '', location: { board: 3 } })
    const b = coreDiagnosticBaseId({ rule: 'B-SIZE-1', severity: 'block', message: "The board is 22,010 bytes; ZZT's limit is 20,000.", explanation: '', location: { board: 3 } })
    expect(a).toBe(b)
    const n = coreDiagnosticBaseId({ rule: 'P-EXIT-2', severity: 'warn', message: 'The north exit leads to board 5, but…', explanation: '', location: { board: 1 } })
    const e = coreDiagnosticBaseId({ rule: 'P-EXIT-2', severity: 'warn', message: 'The east exit leads to board 5, but…', explanation: '', location: { board: 1 } })
    expect(n).not.toBe(e)
    expect(dedupeIds(['a', 'b', 'a', 'a'])).toEqual(['a', 'b', 'a#2', 'a#3'])
  })

  it('maps lint findings with 1-based lines and IDs that survive inserted lines', () => {
    let w = withObject(worldWithBoards(2), 1, 10, 10, '@guard\r#fly\r')
    const diag = { rule: 'L30', severity: 'error' as const, from: 7, to: 11, line: 1, message: 'Bad command', explanation: 'x' }
    const [d] = mapOopDiagnostics([diag], w, 1, 1, w.boards[1].stats[1].code)
    expect(d.codeRef).toEqual({ board: 1, stat: 1, line: 2, col: 0 })
    expect(d.level).toBe('error')
    expect(d.location).toEqual({ board: 1, stat: 1, x: 10, y: 10 })
    w = withObject(worldWithBoards(2), 1, 10, 10, '@guard\r\'note\r#fly\r')
    const [d2] = mapOopDiagnostics([{ ...diag, from: 13, to: 17, line: 2 }], w, 1, 1, w.boards[1].stats[1].code)
    expect(d2.id).toBe(d.id)
    expect(d2.codeRef?.line).toBe(3)
  })
})

describe('the analyser', () => {
  it('publishes validator and lint findings, meters and a complete state', async () => {
    const w = withObject(oneWayWorld(), 1, 10, 10, '@guard\r#fly\r')
    const store = storeWith(w)
    await store.getState().validation.validateNow()
    const v = store.getState().validation
    expect(v.stale).toBe(false)
    expect(v.rev).toBe(store.getState().doc.rev)
    const exit = v.byBoard[1].find((d) => d.rule === 'P-EXIT-2')
    expect(exit?.title).toBe("Exit east to 'Board 2' is one-way: Board 2 doesn't lead back.")
    expect(exit?.fixes[0]).toEqual({ id: 'exit-reciprocal-e', label: 'Make two-way' })
    expect(v.oop['1:1']?.some((d) => d.rule === 'L30' && d.level === 'error')).toBe(true)
    expect(v.meters.boards.value).toBe(3)
  })

  it('runs on its own after edits (debounced) and drops findings of removed programs and boards', async () => {
    vi.useFakeTimers()
    const store = storeWith(withObject(oneWayWorld(), 1, 10, 10, '#fly\r'))
    await vi.advanceTimersByTimeAsync(600)
    expect(store.getState().validation.oop['1:1']).toBeDefined()
    // Remove the object's code: its lint entry disappears.
    store.getState().doc.apply('code', (w) => {
      const b = w.boards[1]
      const stats = b.stats.slice()
      stats[1] = { ...stats[1], code: '' }
      const boards = w.boards.slice()
      boards[1] = { ...b, stats }
      return { ...w, boards }
    })
    expect(store.getState().validation.stale).toBe(false) // microtask not yet run
    await vi.advanceTimersByTimeAsync(0)
    expect(store.getState().validation.stale).toBe(true)
    await vi.advanceTimersByTimeAsync(200)
    expect(store.getState().validation.oop['1:1']).toBeUndefined()
    // Remove board 2: its entries go.
    store.getState().doc.apply('drop', (w) => ({ ...w, boards: w.boards.slice(0, 2) }))
    await vi.advanceTimersByTimeAsync(600)
    expect(store.getState().validation.byBoard[2]).toBeUndefined()
    expect(store.getState().validation.stale).toBe(false)
  })

  it('resets when another world is loaded', async () => {
    const store = storeWith(oneWayWorld())
    await store.getState().validation.validateNow()
    expect(all(store).some((d) => d.rule === 'P-EXIT-2')).toBe(true)
    store.getState().doc.loadWorld(worldWithBoards(2), undefined, { fileName: null, mode: 'clean' })
    await store.getState().validation.validateNow()
    expect(all(store).some((d) => d.rule === 'P-EXIT-2')).toBe(false)
  })

  it('keeps result arrays when nothing changed (rows do not re-render)', async () => {
    const store = storeWith(oneWayWorld())
    await store.getState().validation.validateNow()
    const before = store.getState().validation.byBoard[1]
    store.getState().editor.setCursor(5, 5)
    store.getState().doc.apply('other board', (w) => {
      const boards = w.boards.slice()
      boards[2] = { ...w.boards[2], title: 'Renamed' }
      return { ...w, boards }
    })
    await store.getState().validation.validateNow()
    // Board 1's P-EXIT-2 mentions board 2's title, so it changes; board 0 stays identical.
    expect(store.getState().validation.byBoard[1]).not.toBe(before)
    const zero = store.getState().validation.byBoard[0]
    store.getState().doc.apply('again', (w) => {
      const boards = w.boards.slice()
      boards[2] = { ...w.boards[2], title: 'Renamed again' }
      return { ...w, boards }
    })
    await store.getState().validation.validateNow()
    expect(store.getState().validation.byBoard[0]).toBe(zero)
  })

  it('toasts once when an edit pushes a board over 20,000 bytes', async () => {
    vi.useFakeTimers()
    const big = 'Hello there!\r'.repeat(1500) // 19,500 bytes of code
    const store = storeWith(withObject(worldWithBoards(2), 1, 10, 10, big))
    store.getState().editor.switchBoard(1)
    await vi.advanceTimersByTimeAsync(600)
    expect(store.getState().view.toasts).toHaveLength(0)
    const grow = (extra: string) =>
      store.getState().doc.apply('grow', (w) => {
        const b = w.boards[1]
        const stats = b.stats.slice()
        stats[1] = { ...stats[1], code: stats[1].code + extra }
        const boards = w.boards.slice()
        boards[1] = { ...b, stats }
        return { ...w, boards }
      })
    grow('More text!\r'.repeat(80))
    await vi.advanceTimersByTimeAsync(600)
    expect(boardBytes(store.getState().doc.world.boards[1])).toBeGreaterThan(20000)
    expect(store.getState().view.toasts).toHaveLength(1)
    expect(store.getState().view.toasts[0].message).toMatch(/over ZZT's 20,000-byte limit/)
    grow('x\r')
    await vi.advanceTimersByTimeAsync(600)
    expect(store.getState().view.toasts).toHaveLength(1)
    expect(store.getState().validation.meters.bytes.level).toBe('over')
  })
})

describe('hidden lint findings (shared with the Code panel)', () => {
  const CODE = '@guard\r#end\r:touch\r#send nowhere\r'

  it("'Ignore on this line' keys hide a lint finding from the feed; removing them brings it back", async () => {
    vi.useFakeTimers()
    const store = storeWith(withObject(oneWayWorld(), 1, 10, 10, CODE))
    await vi.advanceTimersByTimeAsync(600)
    expect(store.getState().validation.oop['1:1']?.map((d) => d.rule)).toEqual(['L65'])
    const owner = programOwner(store.getState().doc.world, 1, 1)
    expect(owner.key).toMatch(/^p[0-9a-z]+\.[0-9a-z]+$/)
    store.getState().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey(owner.key, 'L65', '#send nowhere')] }))
    await vi.advanceTimersByTimeAsync(600)
    expect(store.getState().validation.oop['1:1']).toBeUndefined()
    // A key of another program leaves this one alone.
    store.getState().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey('pzzzzzzzz.1', 'L65', '#send nowhere')] }))
    await vi.advanceTimersByTimeAsync(600)
    expect(store.getState().validation.oop['1:1']?.map((d) => d.rule)).toEqual(['L65'])
  })

  it('never hides lint errors', () => {
    const w = withObject(worldWithBoards(2), 1, 10, 10, '@guard\r#fly\r')
    const lint = analyseBoardLint(w, 1, flagsKeyOf(w), new AnalysisCache(), [suppressionKey(programOwner(w, 1, 1).key, 'L30', '#fly')])
    expect(lint['1:1']?.some((d) => d.rule === 'L30')).toBe(true)
  })

  it('turns Problems IDs back into line suppressions for the Code panel', async () => {
    const store = storeWith(withObject(oneWayWorld(), 1, 10, 10, CODE))
    await store.getState().validation.validateNow()
    const d = store.getState().validation.oop['1:1']![0]
    const owner = programOwner(store.getState().doc.world, 1, 1)
    // The ID names the program's identity, not its board, index or cell.
    expect(d.id).toMatch(/^o\|L65\|p[0-9a-z.]+\|[0-9a-z]+$/)
    expect(parseLintId(d.id)).toMatchObject({ rule: 'L65', owner: owner.id })
    expect(ignoredLintSuppressions(CODE, [d.id], owner.id)).toEqual([{ rule: 'L65', line: 3 }])
    // Another program: not this program's.
    expect(ignoredLintSuppressions(CODE, [d.id], 'pzzzzzzzz.1')).toEqual([])
    expect(ignoredLintSuppressions(CODE, [d.id], '1|1|10,10')).toEqual([])
    expect(ignoredIdsOnLine([d.id, 'v|X|warn|1|-|-,-'], owner.id, '#send nowhere')).toEqual([d.id])
    expect(programEditorText(CODE)).toBe('@guard\n#end\n:touch\n#send nowhere')
  })
})

describe('fixes', () => {
  it('Make two-way fixes a one-way exit in one undoable step', async () => {
    const store = storeWith(oneWayWorld())
    await store.getState().validation.validateNow()
    const d = store.getState().validation.byBoard[1].find((x) => x.rule === 'P-EXIT-2')!
    expect(store.getState().validation.applyFix(d.id)).toBe(true)
    expect(store.getState().doc.world.boards[2].info.exits[2]).toBe(1)
    expect(all(store).some((x) => x.rule === 'P-EXIT-2')).toBe(false)
    expect(store.getState().history.past.at(-1)?.label).toBe('Fix: Make two-way')
    store.getState().history.undo()
    expect(store.getState().doc.world.boards[2].info.exits[2]).toBe(0)
  })

  it('P-PASS-2 offers Choose destination (opens the Leads to picker) and Lead to this board', async () => {
    let w = worldWithBoards(6)
    w = { ...w, info: { ...w.info, currentBoard: 1, name: 'TEST' } }
    w = withStat(withTile(w, 1, 29, 10, E.PASSAGE, 0x1e), 1, { x: 29, y: 10, p3: 50, cycle: 0 })
    const store = storeWith(w)
    await store.getState().validation.validateNow()
    const d = store.getState().validation.byBoard[1].find((x) => x.rule === 'P-PASS-2')!
    expect(d.fixes).toEqual([
      { id: 'ui.choosePassageDestination', label: 'Choose destination…' },
      { id: 'ui.passageToThisBoard', label: 'Lead to this board' },
    ])
    // Choose destination: inspects the passage and asks the Inspector to open its Leads to picker; nothing changes yet.
    store.getState().editor.switchBoard(2)
    store.getState().view.setLayout({ rightTab: 'stats' })
    const rev = store.getState().doc.rev
    expect(store.getState().validation.applyFix(d.id, 'ui.choosePassageDestination')).toBe(true)
    expect(store.getState().doc.rev).toBe(rev)
    expect(store.getState().editor.boardIndex).toBe(1)
    expect(store.getState().editor.cursor).toEqual({ x: 29, y: 10 })
    expect(store.getState().editor.inspected).toMatchObject({ boardIndex: 1, x: 29, y: 10, statIndex: 1 })
    expect(store.getState().view.layout.rightTab).toBe('tile')
    expect(inspectorRequestStore.getState().request).toMatchObject({ boardIndex: 1, statIndex: 1, field: 'p3' })
    expect(takeInspectorFieldRequest(1, 1, 'p3')).toBe(true)
    expect(takeInspectorFieldRequest(1, 1, 'p3')).toBe(false)
    // Lead to this board: what ZZT does now (it re-opens the current board), one undoable step.
    expect(store.getState().validation.applyFix(d.id, 'ui.passageToThisBoard')).toBe(true)
    expect(store.getState().doc.world.boards[1].stats[1].p3).toBe(1)
    expect(store.getState().history.past.at(-1)?.label).toBe('Passage leads to board 1')
    await store.getState().validation.validateNow()
    expect(all(store).some((x) => x.rule === 'P-PASS-2')).toBe(false)
    expect(isDirectFix('ui.passageToThisBoard')).toBe(true)
    expect(isDirectFix('ui.choosePassageDestination')).toBe(false)
  })

  it('Add matching passage places a same-colour passage leading back', async () => {
    let w = worldWithBoards(3)
    w = { ...w, info: { ...w.info, currentBoard: 1, name: 'TEST' } }
    w = withStat(withTile(w, 1, 20, 10, E.PASSAGE, 0x1e), 1, { x: 20, y: 10, p3: 2, cycle: 0 })
    const store = storeWith(w)
    await store.getState().validation.validateNow()
    const d = store.getState().validation.byBoard[1].find((x) => x.rule === 'P-PASS-4')!
    expect(d.title).toBe("No matching passage on 'Board 2'.")
    expect(d.fixes.map((f) => f.id)).toContain('ui.addMatchingPassage')
    expect(store.getState().validation.applyFix(d.id, 'ui.addMatchingPassage')).toBe(true)
    const b2 = store.getState().doc.world.boards[2]
    const i = (10 - 1) * 60 + (20 - 1)
    expect(b2.elements[i]).toBe(E.PASSAGE)
    expect(b2.colors[i]).toBe(0x1e)
    expect(b2.stats.find((s) => s.x === 20 && s.y === 10)?.p3).toBe(1)
    expect(all(store).some((x) => x.rule === 'P-PASS-4' && x.location.board === 1)).toBe(false)
  })

  it('applies all tidy-ups at once', async () => {
    const w = oneWayWorld()
    const store = storeWith({ ...w, info: { ...w.info, boardTimeSec: 5 } })
    await store.getState().validation.validateNow()
    const tidy = all(store).filter((d) => d.level === 'tidy')
    expect(tidy.length).toBeGreaterThan(0)
    expect(store.getState().validation.applyAllTidyUps()).toBe(tidy.length)
    expect(all(store).filter((d) => d.level === 'tidy')).toHaveLength(0)
    expect(store.getState().view.toasts.at(-1)?.message).toMatch(/^Applied \d+ tidy-up/)
  })
})

describe('Problems model, ignore and F8', () => {
  it('groups by board, counts levels, filters, searches and hides ignored rows', async () => {
    const store = storeWith(withObject(oneWayWorld(), 1, 10, 10, '#fly\r'))
    await store.getState().validation.validateNow()
    const s = store.getState()
    const o = { boardIndex: 1, expert: false, ignored: s.doc.meta.ignoredDiagnostics, world: s.doc.world }
    const m = buildProblemsModel(s.validation, DEFAULT_PROBLEMS_FILTER, o)
    expect(m.groups.map((g) => g.key)).toContain('board:1')
    expect(m.counts.error).toBe(1)
    expect(m.counts.warning).toBeGreaterThan(0)
    const onlyErrors = buildProblemsModel(s.validation, { ...DEFAULT_PROBLEMS_FILTER, levels: { ...DEFAULT_PROBLEMS_FILTER.levels, warning: false, tidy: false, info: false } }, o)
    expect(onlyErrors.flat.every((d) => d.level === 'error' || d.level === 'blocker')).toBe(true)
    const search = buildProblemsModel(s.validation, { ...DEFAULT_PROBLEMS_FILTER, query: 'one-way' }, o)
    expect(search.flat.map((d) => d.rule)).toEqual(['P-EXIT-2'])
    const exit = search.flat[0]
    s.validation.ignore(exit.id)
    const s2 = store.getState()
    const after = buildProblemsModel(s2.validation, DEFAULT_PROBLEMS_FILTER, { ...o, ignored: s2.doc.meta.ignoredDiagnostics })
    expect(after.flat.some((d) => d.id === exit.id)).toBe(false)
    expect(after.ignored.map((d) => d.id)).toContain(exit.id)
    s2.validation.unignore(exit.id)
    expect(store.getState().doc.meta.ignoredDiagnostics).toEqual([])
  })

  it('F8 walks visible problems and locates them (switching board, moving the cursor)', async () => {
    const store = storeWith(withObject(oneWayWorld(), 1, 10, 10, '#fly\r'))
    await store.getState().validation.validateNow()
    store.getState().validation.setFilter({ levels: { blocker: true, error: true, warning: false, tidy: false, info: false, style: false } })
    const d = store.getState().validation.step(1)
    expect(d?.rule).toBe('L30')
    expect(store.getState().editor.boardIndex).toBe(1)
    expect(store.getState().editor.cursor).toEqual({ x: 10, y: 10 })
    expect(store.getState().validation.focus?.id).toBe(d?.id)
    // L30 flags 'fly' (offset 1): the caret lands on its first character, 1-based column 2.
    expect(store.getState().code.reveal).toEqual({ line: 1, col: 2 })
    expect(stepProblem([d!], d!.id, 1)).toBe(d)
  })

  it('locates exit findings on their edge and world findings in World settings', async () => {
    const store = storeWith(oneWayWorld())
    await store.getState().validation.validateNow()
    const s = store.getState()
    const exit = s.validation.byBoard[1].find((d) => d.rule === 'P-EXIT-2')!
    expect(locateTargetFor(exit, s.doc.world)).toEqual({ boardIndex: 1, rect: { x: 60, y: 1, w: 1, h: 25 } })
  })

  it('locates a code finding at its 1-based line and column (the first character of the token)', async () => {
    const store = storeWith(withObject(oneWayWorld(), 1, 10, 10, '@guard\r#end\r:touch\r#send nowhere\r'))
    await store.getState().validation.validateNow()
    const s = store.getState()
    const d = s.validation.oop['1:1']!.find((x) => x.rule === 'L65')!
    // '#send nowhere': the label starts at offset 6 of line 4.
    expect(d.codeRef).toEqual({ board: 1, stat: 1, line: 4, col: 6 })
    expect(locateTargetFor(d, s.doc.world)?.code).toEqual({ statIndex: 1, line: 4, col: 7 })
  })
})

describe('guards, markers and summaries', () => {
  it('derives markers, board summaries, cell findings and edit guards', async () => {
    const store = storeWith(withObject(oneWayWorld(), 1, 10, 10, '#fly\r'))
    await store.getState().validation.validateNow()
    const s = store.getState()
    const markers = selectBoardMarkers(s, 1)
    expect(markers.find((m) => m.x === 10 && m.y === 10)?.level).toBe('error')
    expect(selectBoardMarkers(s, 1)).toBe(markers) // memoized
    expect(selectBoardSummaries(s)[1]?.level).toBe('error')
    expect(selectCellDiagnostics(s, 1, 10, 10).length).toBeGreaterThan(0)
    const g = selectEditGuards(s)
    expect(g.statsUsed).toBe(1) // the object on board 1 (the start board)
    expect(g.canAddBoard).toBe(true)
  })

  it('breaks the board size down exactly', () => {
    const w = withObject(worldWithBoards(2), 1, 10, 10, 'Hello\r'.repeat(50))
    const b = boardBytesBreakdown(w.boards[1])
    expect(b.base + b.runBytes + b.statBytes + b.codeBytes).toBe(b.total)
    expect(b.codeBytes).toBe(300)
    expect(b.topPrograms[0]).toMatchObject({ statIndex: 1, bytes: 300 })
  })
})

describe('export gate and pre-flight', () => {
  it('passes a clean world and gates one with blockers', () => {
    const ok = storeWith(oneWayWorld())
    expect(passExportGate(ok.getState)).toBe(true)
    const w = oneWayWorld()
    const bad = storeWith({ ...w, info: { ...w.info, currentBoard: 7 } })
    expect(passExportGate(bad.getState, { action: 'save', fileName: 'TEST.ZZT' })).toBe(false)
    const dlg = bad.getState().view.dialogs.at(-1)
    expect(dlg?.kind).toBe('exportGate')
    expect(dlg?.props?.fileName).toBe('TEST.ZZT')
    const check = checkBlockers(bad.getState().doc.world, validateOptionsFor(bad.getState()))
    expect(check.blockers.map((d) => d.rule)).toEqual(['W-HDR-2'])
    expect(check.fixable).toBe(true)
    expect(check.overridable).toBe(false)
  })

  it('knows which blockers an expert may export anyway', () => {
    let w = oneWayWorld()
    w = withStat(withTile(w, 1, 5, 5, E.DUPLICATOR, 0x0f), 1, { x: 5, y: 5, p2: 9, cycle: 2 })
    const check = checkBlockers(w, {})
    expect(check.blockers.length).toBeGreaterThan(0)
    expect(check.overridable).toBe(true)
  })

  it('pre-flight: plays at once when clean, else asks (sheet or toast fallback)', () => {
    const ok = storeWith(oneWayWorld())
    const onPlay = vi.fn()
    expect(guardPlaytest(ok.getState, { kind: 'board', onPlay })).toBe(true)
    const w = oneWayWorld()
    const bad = storeWith({ ...w, info: { ...w.info, currentBoard: 9 } })
    // No sheet mounted: a toast offers the same choices.
    expect(guardPlaytest(bad.getState, { kind: 'board', onPlay })).toBe(false)
    const toast = bad.getState().view.toasts.at(-1)!
    expect(toast.message).toMatch(/^ZZT may crash during this test/)
    toast.actions?.find((a) => a.label === 'Play anyway')?.run?.()
    expect(onPlay).toHaveBeenCalledTimes(1)
    // With a sheet mounted, the request waits for it.
    const unmount = preflightStore.getState().mount()
    expect(guardPlaytest(bad.getState, { kind: 'world', onPlay })).toBe(false)
    expect(preflightStore.getState().request?.blockers[0].rule).toBe('W-HDR-2')
    preflightStore.getState().playAnyway()
    expect(onPlay).toHaveBeenCalledTimes(2)
    unmount()
  })
})

describe('find in world', () => {
  const world = (() => {
    let w = withObject(oneWayWorld(), 1, 10, 10, '@Guard\r#set doorOpen\r:touch\rHello traveller\r\'zapped\r')
    w = withObject(w, 2, 5, 5, '#if dooropen say hi\r')
    w = withTile(w, 2, 30, 3, E.LION, 0x0c)
    return withStat(w, 2, { x: 30, y: 3, cycle: 2 })
  })()

  it('finds code text, @names, labels, flags and elements', () => {
    const q = (text: string, scope: 'board' | 'all' = 'all') => findInWorld(world, { text, scope, boardIndex: 1 })
    expect(q('traveller').results).toMatchObject([{ kind: 'text', boardIndex: 1, line: 4, statIndex: 1 }])
    expect(q('@guard').results).toMatchObject([{ kind: 'name', boardIndex: 1, x: 10, y: 10 }])
    expect(q(':touch').results).toMatchObject([{ kind: 'label', line: 3, detail: 'label' }])
    expect(q('zapped').results.some((r) => r.kind === 'label' && r.detail === 'zapped label')).toBe(true)
    const flags = q('dooropen').results.filter((r) => r.kind === 'flag')
    expect(flags.map((r) => [r.boardIndex, r.detail])).toEqual([
      [1, '#set'],
      [2, '#if'],
    ])
    expect(q('dooropen', 'board').results.every((r) => r.boardIndex === 1)).toBe(true)
    const lions = q('lion').results.filter((r) => r.kind === 'element')
    expect(lions).toMatchObject([{ boardIndex: 2, x: 30, y: 3, preview: 'Lion' }])
    expect(lions[0].glyph?.attr).toBe(0x0c)
    expect(q('').results).toEqual([])
  })

  it('caps results', () => {
    const r = findInWorld(world, { text: 'normal', scope: 'all', boardIndex: 0, limit: 10 })
    expect(r.results).toHaveLength(10)
    expect(r.truncated).toBe(true)
  })
})

describe('budget', () => {
  it('validateBoard stays under 5 ms per board after an edit (DEMO.ZZT)', () => {
    const { world } = parseWorld(DEMO)
    for (let i = 0; i < world.boards.length; i++) validateBoard(world, i) // warm up the code paths
    const times: number[] = []
    for (let i = 0; i < world.boards.length; i++) {
      const b = world.boards[i]
      const edited = { ...b, elements: b.elements.slice() } // a new board object: no cache hit
      const boards = world.boards.slice()
      boards[i] = edited
      const t = performance.now()
      validateBoard({ ...world, boards }, i)
      times.push(performance.now() - t)
    }
    times.sort((a, b) => a - b)
    expect(times[Math.floor(times.length / 2)]).toBeLessThan(5)
  })
})

describe('Stage 5: one finding per issue, one ignore store, read-only tabs', () => {
  /** Puts the store in a read-only tab (another tab holds the stored world's lock). */
  function lock(store: AppStore): void {
    store.setState((s) => ({ files: { ...s.files, lock: 'readonly', currentKey: 'k1' } }))
  }

  it('board summaries count blockers, errors and warnings only: tidy-ups never make a dot (bb-8)', async () => {
    const parsed = parseWorld(DEMO)
    const store = storeWith(parsed.world)
    await store.getState().validation.validateNow()
    const s = store.getState()
    // Board 0 of DEMO has only tidy-ups (B-INFO-7, S-PLR-5).
    expect(s.validation.byBoard[0]?.every((d) => d.level === 'tidy')).toBe(true)
    expect(selectBoardSummaries(s)[0]).toBeUndefined()
    for (const sum of Object.values(selectBoardSummaries(s))) expect(['blocker', 'error', 'warning']).toContain(sum.level)
  })

  it("an '@' line after the first is one finding (lint L10, not also O-NAME-1), and 'Ignore on this line' hides it everywhere (r2-5)", async () => {
    let w = withObject(worldWithBoards(2), 1, 10, 10, '@guard\r#end\r@other\r')
    // A non-program stat with stray code keeps the validator's O-NAME-1 (lint does not cover it).
    w = withStat(withTile(w, 1, 20, 10, E.LION, 0x0c), 1, { x: 20, y: 10, p1: 2, cycle: 2, code: '#end\r@x\r' })
    const store = storeWith(w)
    await store.getState().validation.validateNow()
    const rules = (): string[] => all(store).filter((d) => d.location.board === 1 && (d.rule === 'O-NAME-1' || d.rule === 'L10')).map((d) => `${d.rule}@${d.location.stat}`)
    expect(rules().sort()).toEqual(['L10@1', 'O-NAME-1@2'])
    store.getState().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey(programOwner(store.getState().doc.world, 1, 1).key, 'L10', '@other')] }))
    await store.getState().validation.validateNow()
    expect(rules()).toEqual(['O-NAME-1@2'])
  })

  it('ignoring one of two identical lines in Problems hides both, as the Code panel does; unignoring brings both back (r2-4)', async () => {
    const CODE = '@guard\r#if energize a\r#end\r:x\r#if energize a\r#end\r'
    const store = storeWith(withObject(worldWithBoards(2), 1, 10, 5, CODE))
    await store.getState().validation.validateNow()
    const l46 = (): string[] => (store.getState().validation.oop['1:1'] ?? []).filter((d) => d.rule === 'L46').map((d) => d.id)
    const ids = l46()
    expect(ids).toHaveLength(2)
    expect(ids[1]).toBe(`${ids[0]}#2`)
    store.getState().validation.ignore(ids[0])
    expect([...store.getState().doc.meta.ignoredDiagnostics].sort()).toEqual([...ids].sort())
    // The Code panel hides exactly what Problems hides: both lines.
    const owner = programOwner(store.getState().doc.world, 1, 1)
    expect(ignoredLintSuppressions(CODE, store.getState().doc.meta.ignoredDiagnostics, owner.id).filter((x) => x.rule === 'L46').map((x) => x.line)).toEqual([1, 4])
    const s = store.getState()
    const model = buildProblemsModel(s.validation, { ...DEFAULT_PROBLEMS_FILTER, scope: 'all' }, { boardIndex: 1, expert: false, ignored: s.doc.meta.ignoredDiagnostics, world: s.doc.world })
    expect(model.flat.some((d) => d.rule === 'L46')).toBe(false)
    expect(model.ignored.filter((d) => d.rule === 'L46')).toHaveLength(2)
    store.getState().validation.unignore(ids[1])
    expect(store.getState().doc.meta.ignoredDiagnostics).toEqual([])
  })

  it("Problems lists findings hidden by 'Ignore on this line' under Ignored, and Unignore there removes the line's key (r2-1, bb-2)", async () => {
    const CODE = '@guard\r#if energize thing\r#end\r'
    const store = storeWith(withObject(worldWithBoards(2), 1, 10, 5, CODE))
    await store.getState().validation.validateNow()
    const id = store.getState().validation.oop['1:1']?.find((d) => d.rule === 'L46')?.id ?? ''
    const key = suppressionKey(programOwner(store.getState().doc.world, 1, 1).key, 'L46', '#if energize thing')
    store.getState().doc.setMeta((m) => ({ ...m, suppressions: [key] }))
    await store.getState().validation.validateNow()
    const s = store.getState()
    expect(s.validation.oop['1:1']?.some((d) => d.rule === 'L46')).toBe(false)
    const hidden = lineSuppressedDiagnostics(s.doc.world, s.doc.meta.suppressions)
    expect(hidden.map((d) => d.id)).toEqual([id])
    const model = buildProblemsModel(s.validation, { ...DEFAULT_PROBLEMS_FILTER, scope: 'all' }, { boardIndex: 1, expert: false, ignored: [], world: s.doc.world, hidden })
    expect(model.ignored.map((d) => d.id)).toEqual([id])
    // Hidden findings are listed, never counted.
    expect(model.counts).toEqual(buildProblemsModel(s.validation, { ...DEFAULT_PROBLEMS_FILTER, scope: 'all' }, { boardIndex: 1, expert: false, ignored: [], world: s.doc.world }).counts)
    expect(suppressionKeysForLintId(s.doc.world, s.doc.meta.suppressions, id)).toEqual([key])
    store.getState().validation.unignore(id)
    expect(store.getState().doc.meta.suppressions).toEqual([])
    await store.getState().validation.validateNow()
    expect(store.getState().validation.oop['1:1']?.some((d) => d.rule === 'L46')).toBe(true)
  })

  it('a read-only tab refuses Ignore and Unignore with the lock HUD (r2-3)', async () => {
    const store = storeWith(withObject(worldWithBoards(2), 1, 10, 5, '@guard\r#send nowhere\r'))
    await store.getState().validation.validateNow()
    const id = store.getState().validation.oop['1:1']?.[0]?.id ?? ''
    store.getState().validation.ignore(id)
    expect(store.getState().doc.meta.ignoredDiagnostics).toEqual([id])
    lock(store)
    const meta = store.getState().doc.meta
    store.getState().validation.unignore(id)
    expect(store.getState().doc.meta).toBe(meta)
    expect(store.getState().view.hud).toMatchObject({ kind: 'refusal', text: HUD_EDIT_LOCKED })
    store.getState().view.showHud({ text: 'x' })
    store.getState().validation.ignore('o|L65|1|1|10,5|other')
    expect(store.getState().doc.meta).toBe(meta)
    expect(store.getState().view.hud?.text).toBe(HUD_EDIT_LOCKED)
  })

  it('a fix refused by the read-only tab says only that, not "no free cell" (r1-4)', async () => {
    let w = worldWithBoards(3)
    w = { ...w, info: { ...w.info, currentBoard: 1, name: 'TEST' } }
    w = withStat(withTile(w, 1, 20, 10, E.PASSAGE, 0x1e), 1, { x: 20, y: 10, p3: 2, cycle: 0 })
    const store = storeWith(w)
    await store.getState().validation.validateNow()
    const d = store.getState().validation.byBoard[1].find((x) => x.rule === 'P-PASS-4')!
    lock(store)
    const toasts = store.getState().view.toasts.length
    expect(store.getState().validation.applyFix(d.id, 'ui.addMatchingPassage')).toBe(false)
    expect(store.getState().view.toasts).toHaveLength(toasts)
    expect(store.getState().view.hud?.text).toBe(HUD_EDIT_LOCKED)
  })
})
