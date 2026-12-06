// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { World } from '../../core/model'
import { removeStat } from '../../core/ops'
import { E } from '../../core/elements'
import { CommandRegistry, CommandRegistryContext } from '../../state/commands'
import { appStore } from '../../state/store'
import { withStat, withTile, worldWithBoards } from '../../state/testUtils'
import { DEFAULT_PROBLEMS_FILTER, findInWorld, programOwner, suppressionKey, guardPlaytest, playableAnyway, preflightStore, readExportGateProps } from '../../state/validation'
import { parseTopic } from '../help/topics'
import { ruleHelpTopic } from './actions'
import { registerCommands } from './commands'
import { ExportGateDialog } from './ExportGateDialog'
import { FindView, locateFindResult } from './FindView'
import { PreflightSheet } from './PreflightSheet'
import { ProblemsView } from './ProblemsView'

const get = appStore.getState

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

function problemWorld(): World {
  const w = worldWithBoards(3)
  return withObject(withExit({ ...w, info: { ...w.info, currentBoard: 1, name: 'TEST' } }, 1, 3, 2), 1, 10, 10, '@guard\r#fly\r')
}

async function load(world: World): Promise<void> {
  await act(async () => {
    get().doc.loadWorld(world, undefined, { fileName: null, mode: 'clean' })
    get().validation.setFilter(DEFAULT_PROBLEMS_FILTER)
    get().prefs.set('experience', 'basic')
    await get().validation.validateNow()
  })
}

beforeEach(() => {
  for (const d of get().view.dialogs) get().view.closeDialog(d.id)
  for (const t of get().view.toasts) get().view.dismissToast(t.id)
  preflightStore.getState().close()
})
afterEach(cleanup)

describe('ProblemsView', () => {
  it('groups problems by board with counts, and locates a row on click', async () => {
    await load(problemWorld())
    render(<ProblemsView />)
    const tree = screen.getByRole('tree', { name: 'Problems' })
    expect(within(tree).getByRole('treeitem', { name: /^1 · Board 1, \d+ problems?$/ })).toBeTruthy()
    const row = within(tree).getByText("Exit east to 'Board 2' is one-way: Board 2 doesn't lead back.")
    expect(screen.getByRole('button', { name: /Errors\s*1/ })).toBeTruthy()
    fireEvent.click(row)
    expect(get().validation.focus?.id).toMatch(/^v\|P-EXIT-2/)
    expect(get().view.flash?.rect).toEqual({ x: 60, y: 1, w: 1, h: 25 })
  })

  it('fixes from the row and the problem disappears', async () => {
    await load(problemWorld())
    render(<ProblemsView />)
    const title = screen.getByText("Exit east to 'Board 2' is one-way: Board 2 doesn't lead back.")
    const row = title.closest('[role="treeitem"]') as HTMLElement
    await act(async () => {
      fireEvent.click(within(row).getByRole('button', { name: 'Fix' }))
    })
    expect(get().doc.world.boards[2].info.exits[2]).toBe(1)
    expect(screen.queryByText("Exit east to 'Board 2' is one-way: Board 2 doesn't lead back.")).toBeNull()
    expect(get().view.toasts.at(-1)?.message).toBe('Fixed: Make two-way.')
  })

  it('filters by level chip and search, ignores and unignores', async () => {
    await load(problemWorld())
    render(<ProblemsView />)
    fireEvent.click(screen.getByRole('button', { name: /Warnings/ }))
    expect(screen.queryByText(/one-way/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Warnings/ }))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter problems' }), { target: { value: 'one-way' } })
    const row = screen.getByText(/one-way/).closest('[role="treeitem"]') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: 'Ignore' }))
    expect(get().doc.meta.ignoredDiagnostics).toHaveLength(1)
    const ignoredGroup = screen.getByRole('treeitem', { name: /^Ignored, 1 problem$/ })
    expect(ignoredGroup.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(ignoredGroup)
    const ignoredRow = screen.getByText(/one-way/).closest('[role="treeitem"]') as HTMLElement
    fireEvent.click(within(ignoredRow).getByRole('button', { name: 'Unignore' }))
    expect(get().doc.meta.ignoredDiagnostics).toHaveLength(0)
  })

  it("lists findings hidden by the Code panel's 'Ignore on this line' under Ignored; Unignore brings them back (r2-1, bb-2)", async () => {
    await load(withObject(worldWithBoards(2), 1, 10, 10, '@guard\r#if energize thing\r#end\r'))
    await act(async () => {
      get().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey(programOwner(get().doc.world, 1, 1).key, 'L46', '#if energize thing')] }))
      await get().validation.validateNow()
    })
    render(<ProblemsView />)
    const ignoredGroup = screen.getByRole('treeitem', { name: /^Ignored, 1 problem$/ })
    fireEvent.click(ignoredGroup)
    const row = screen.getAllByRole('treeitem').find((el) => el.getAttribute('aria-level') === '2' && /energize/i.test(el.textContent ?? '')) as HTMLElement
    expect(row).toBeTruthy()
    fireEvent.click(within(row).getByRole('button', { name: 'Unignore' }))
    expect(get().doc.meta.suppressions).toEqual([])
  })

  it('lists ignores whose program left the board (erased or cut) under Ignored, where Unignore forgets them (fc1-3)', async () => {
    await load(withObject(worldWithBoards(2), 1, 10, 10, '@guard\r#if energize thing\r#if energize other\r#end\r'))
    await act(async () => {
      const l46 = Object.values(get().validation.oop)
        .flat()
        .filter((d) => d.rule === 'L46')
      expect(l46).toHaveLength(2)
      get().validation.ignore(l46[0]?.id ?? '')
      get().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey(programOwner(get().doc.world, 1, 1).key, 'L46', '#if energize other')] }))
      // Erase the object: both ignores are parked (nothing in meta changes) until its program comes back.
      get().editor.switchBoard(1)
      get().doc.apply('Erase', (w) => ({ ...w, boards: w.boards.map((b, i) => (i === 1 ? removeStat(b, 1).board : b)) }))
      await get().validation.validateNow()
    })
    expect(get().doc.meta.ignoredDiagnostics).toEqual([expect.stringMatching(/^o\|L46\|p[0-9a-z.]+\|/)])
    expect(get().doc.meta.suppressions).toEqual([expect.stringMatching(/^oop:p[0-9a-z.]+:L46:/)])
    render(<ProblemsView />)
    fireEvent.click(screen.getByRole('treeitem', { name: /^Ignored, 2 problems$/ }))
    const rows = screen.getAllByRole('treeitem').filter((el) => el.getAttribute('aria-level') === '2' && /no longer in the world/.test(el.textContent ?? ''))
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row.textContent).toContain('Misspelt condition (no longer in the world)')
      // Where this session's history last had it.
      expect(row.textContent).toContain('Last on B1 (10,10) @guard')
    }
    fireEvent.click(within(rows[0] as HTMLElement).getByRole('button', { name: 'Unignore' }))
    fireEvent.click(within(rows[1] as HTMLElement).getByRole('button', { name: 'Unignore' }))
    expect(get().doc.meta.ignoredDiagnostics).toEqual([])
    expect(get().doc.meta.suppressions).toEqual([])
    expect(screen.queryByRole('treeitem', { name: /^Ignored/ })).toBeNull()
  })

  it('a parked row whose board was deleted says so, offers no Locate, and never opens World settings (c1-3)', async () => {
    // [Title, Board 1, Board 2]: @guard on Board 2.
    await load(withObject(worldWithBoards(3), 2, 10, 10, '@guard\r#if energize thing\r#end\r'))
    await act(async () => {
      const l46 = Object.values(get().validation.oop)
        .flat()
        .find((d) => d.rule === 'L46')
      get().validation.ignore(l46?.id ?? '')
      get().editor.switchBoard(2)
      // Delete board 2 (a renumbering change, as boards.deleteBoardAt makes it).
      get().doc.apply('Delete board 2', (w) => ({ ...w, boards: w.boards.slice(0, 2) }), { boardMap: (i) => (i < 2 ? i : null) })
      await get().validation.validateNow()
    })
    render(<ProblemsView />)
    fireEvent.click(screen.getByRole('treeitem', { name: /^Ignored, 1 problem$/ }))
    const row = screen.getAllByRole('treeitem').find((el) => el.getAttribute('aria-level') === '2' && /no longer in the world/.test(el.textContent ?? '')) as HTMLElement
    expect(row.textContent).toContain('Last on a deleted board (Board 2) @guard')
    expect(within(row).queryByRole('button', { name: 'Locate' })).toBeNull()
    const boardBefore = get().editor.boardIndex
    fireEvent.click(row)
    expect(get().view.dialogs).toEqual([])
    expect(get().editor.boardIndex).toBe(boardBefore)
  })

  it("'Forget ignores no longer in the world' drops every parked ignore at once; Undo of the erase is then a plain undo", async () => {
    await load(withObject(worldWithBoards(2), 1, 10, 10, '@guard\r#if energize thing\r#if energize other\r#end\r'))
    await act(async () => {
      const l46 = Object.values(get().validation.oop)
        .flat()
        .filter((d) => d.rule === 'L46')
      get().validation.ignore(l46[0]?.id ?? '')
      get().doc.setMeta((m) => ({ ...m, suppressions: [suppressionKey(programOwner(get().doc.world, 1, 1).key, 'L46', '#if energize other')] }))
      get().editor.switchBoard(1)
      get().doc.apply('Erase', (w) => ({ ...w, boards: w.boards.map((b, i) => (i === 1 ? removeStat(b, 1).board : b)) }))
      await get().validation.validateNow()
    })
    render(<ProblemsView />)
    const forget = screen.getByRole('button', { name: /Forget ignores no longer in the world \(2\)/ })
    fireEvent.click(forget)
    expect(get().doc.meta.ignoredDiagnostics).toEqual([])
    expect(get().doc.meta.suppressions).toEqual([])
    expect(screen.queryByRole('button', { name: /Forget ignores/ })).toBeNull()
    expect(screen.queryByRole('treeitem', { name: /^Ignored/ })).toBeNull()
  })

  it('disables Ignore and Unignore in a read-only tab (r2-3)', async () => {
    await load(problemWorld())
    act(() => appStore.setState((st) => ({ files: { ...st.files, lock: 'readonly', currentKey: 'k1' } })))
    try {
      render(<ProblemsView />)
      const row = screen.getByText(/one-way/).closest('[role="treeitem"]') as HTMLElement
      const ignore = within(row).getByRole('button', { name: 'Ignore' })
      expect(ignore.getAttribute('aria-disabled')).toBe('true')
      fireEvent.click(ignore)
      expect(get().doc.meta.ignoredDiagnostics).toEqual([])
      // Del on the row is refused with the read-only HUD.
      fireEvent.focus(row)
      fireEvent.keyDown(row, { key: 'Delete' })
      expect(get().doc.meta.ignoredDiagnostics).toEqual([])
      expect(get().view.hud?.kind).toBe('refusal')
    } finally {
      act(() => appStore.setState((st) => ({ files: { ...st.files, lock: 'owner', currentKey: null } })))
    }
  })

  it('is keyboard operable: arrows move, Space explains, Enter locates', async () => {
    await load(problemWorld())
    render(<ProblemsView />)
    const items = screen.getAllByRole('treeitem')
    act(() => items[0].focus())
    fireEvent.keyDown(items[0], { key: 'ArrowDown' })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    const focused = document.activeElement as HTMLElement
    expect(focused.getAttribute('aria-level')).toBe('2')
    fireEvent.keyDown(focused, { key: ' ' })
    expect(screen.getByText('What happens in ZZT:')).toBeTruthy()
    fireEvent.keyDown(focused, { key: 'Enter' })
    expect(get().validation.focus).not.toBeNull()
  })

  it('shows the empty state for a world without problems', async () => {
    const w = worldWithBoards(2)
    await load({ ...w, info: { ...w.info, currentBoard: 1, name: 'TEST' } })
    render(<ProblemsView />)
    expect(screen.getByText('No problems. ZZT will load this world.')).toBeTruthy()
  })
})

describe('ExportGateDialog', () => {
  it('lists blockers, fixes them automatically and continues the save', async () => {
    const w = problemWorld()
    await load({ ...w, info: { ...w.info, currentBoard: 9 } })
    const proceed = vi.fn()
    const onClose = vi.fn()
    render(<ExportGateDialog dialog={{ id: 'g', kind: 'exportGate', modal: true, props: { fileName: 'TEST.ZZT', proceed } }} onClose={onClose} />)
    expect(screen.getByRole('alertdialog', { name: "Can't save TEST.ZZT yet" })).toBeTruthy()
    expect(screen.getByText(/1 problem would make ZZT crash or fail to load/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Export anyway' })).toBeNull()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Fix automatically (1)' }))
    })
    expect(get().doc.world.info.currentBoard).toBe(1)
    expect(onClose).toHaveBeenCalled()
    expect(proceed).toHaveBeenCalledTimes(1)
  })

  it('offers Export anyway only to experts with risky exports allowed, behind a checkbox', async () => {
    let w = problemWorld()
    w = withStat(withTile(w, 1, 5, 5, E.DUPLICATOR, 0x0f), 1, { x: 5, y: 5, p2: 9, cycle: 2 })
    await load(w)
    act(() => {
      get().prefs.set('experience', 'expert')
      get().prefs.set('allowRiskyExports', true)
    })
    const proceed = vi.fn()
    render(<ExportGateDialog dialog={{ id: 'g', kind: 'exportGate', modal: true, props: { proceed } }} onClose={() => {}} />)
    const anyway = screen.getByRole('button', { name: 'Export anyway' })
    // rg-7: the checkbox sits with its button on a row of its own inside the dialog, not in the crowded footer.
    const checkbox = screen.getByRole('checkbox', { name: 'I understand ZZT may crash' })
    const group = screen.getByRole('group', { name: 'Export anyway' })
    expect(group.contains(checkbox) && group.contains(anyway)).toBe(true)
    expect(group.closest('[data-dialog-footer]')).toBeNull()
    expect(group.closest('[role="alertdialog"]')).not.toBeNull()
    fireEvent.click(anyway)
    expect(proceed).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('checkbox', { name: 'I understand ZZT may crash' }))
    fireEvent.click(screen.getByRole('button', { name: 'Export anyway' }))
    expect(proceed).toHaveBeenCalledTimes(1)
    act(() => {
      get().prefs.set('experience', 'basic')
      get().prefs.set('allowRiskyExports', false)
    })
  })
})

describe('ExportGateDialog with the files slice props (retry / exportAnyway)', () => {
  it('keeps retry and exportAnyway when reading the props', () => {
    const retry = (): void => {}
    const exportAnyway = (): void => {}
    const p = readExportGateProps({ action: 'save', fileName: 'X.ZZT', worldName: 'X', mode: 'clean', blockers: [], retry, exportAnyway })
    expect(p).toEqual({ action: 'save', fileName: 'X.ZZT', retry, exportAnyway })
  })

  it('retries the save after Fix automatically clears every blocker', async () => {
    const w = problemWorld()
    await load({ ...w, info: { ...w.info, currentBoard: 9 } })
    const retry = vi.fn()
    const exportAnyway = vi.fn()
    const onClose = vi.fn()
    render(
      <ExportGateDialog
        dialog={{ id: 'g', kind: 'exportGate', modal: true, props: { action: 'save', fileName: 'TEST.ZZT', worldName: 'TEST', mode: 'clean', blockers: [], retry, exportAnyway } }}
        onClose={onClose}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Fix automatically (1)' }))
    })
    expect(onClose).toHaveBeenCalled()
    expect(retry).toHaveBeenCalledTimes(1)
    expect(exportAnyway).not.toHaveBeenCalled()
  })

  it('shows a Save button that retries when nothing blocks any more', async () => {
    await load(problemWorld())
    const retry = vi.fn()
    render(<ExportGateDialog dialog={{ id: 'g', kind: 'exportGate', modal: true, props: { action: 'save', fileName: 'TEST.ZZT', retry } }} onClose={() => {}} />)
    expect(screen.getByRole('alertdialog', { name: 'Ready to save TEST.ZZT' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save TEST.ZZT' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('Export anyway calls exportAnyway (not retry) for experts', async () => {
    let w = problemWorld()
    w = withStat(withTile(w, 1, 5, 5, E.DUPLICATOR, 0x0f), 1, { x: 5, y: 5, p2: 9, cycle: 2 })
    await load(w)
    act(() => {
      get().prefs.set('experience', 'expert')
      get().prefs.set('allowRiskyExports', true)
    })
    const retry = vi.fn()
    const exportAnyway = vi.fn()
    render(<ExportGateDialog dialog={{ id: 'g', kind: 'exportGate', modal: true, props: { action: 'save', retry, exportAnyway } }} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'I understand ZZT may crash' }))
    fireEvent.click(screen.getByRole('button', { name: 'Export anyway' }))
    expect(exportAnyway).toHaveBeenCalledTimes(1)
    expect(retry).not.toHaveBeenCalled()
    act(() => {
      get().prefs.set('experience', 'basic')
      get().prefs.set('allowRiskyExports', false)
    })
  })
})

describe('PreflightSheet', () => {
  it('shows guardPlaytest requests and plays anyway or fixes first', async () => {
    const w = problemWorld()
    await load({ ...w, info: { ...w.info, currentBoard: 9 } })
    render(
      <>
        <button data-play-button>Play</button>
        <PreflightSheet />
      </>,
    )
    const onPlay = vi.fn()
    let ok = true
    act(() => {
      ok = guardPlaytest(get, { kind: 'board', onPlay })
    })
    expect(ok).toBe(false)
    expect(screen.getByRole('dialog', { name: 'ZZT may crash during this test' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Play anyway' }))
    expect(onPlay).toHaveBeenCalledTimes(1)
    act(() => {
      guardPlaytest(get, { kind: 'board', onPlay })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Fix first' }))
    expect(onPlay).toHaveBeenCalledTimes(1)
    expect(get().view.layout.drawer).toMatchObject({ open: true, tab: 'problems' })
    expect(get().validation.focus?.id).toMatch(/W-HDR-2/)
  })
})

describe('PreflightSheet when ZZT cannot start the test', () => {
  it('offers only Fix first for W-HDR-2 when the whole world plays', async () => {
    const w = problemWorld()
    await load({ ...w, info: { ...w.info, currentBoard: 9 } })
    render(
      <>
        <button data-play-button>Play</button>
        <PreflightSheet />
      </>,
    )
    const onPlay = vi.fn()
    act(() => {
      guardPlaytest(get, { kind: 'world', onPlay })
    })
    expect(screen.getByRole('dialog', { name: "ZZT can't start this test" })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Play anyway' })).toBeNull()
    // rg-6: ZZT itself loads such a world (WorldLoad checks neither); the note says what ZZT would do.
    expect(screen.getByText(/^The test of the world can't run with this problem: ZZT would open a starting board that doesn't exist and run garbage or crash\. Fix it first\.$/)).toBeTruthy()
    expect(screen.queryByText(/refuses to load/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Fix first' }))
    expect(onPlay).not.toHaveBeenCalled()
  })

  it('follows the caller: canPlayAnyway from a forced build wins over the rule', async () => {
    const w = problemWorld()
    await load({ ...w, info: { ...w.info, currentBoard: 9 } })
    render(
      <>
        <button data-play-button>Play</button>
        <PreflightSheet />
      </>,
    )
    act(() => {
      guardPlaytest(get, { kind: 'board', onPlay: () => {}, canPlayAnyway: () => false })
    })
    expect(screen.queryByRole('button', { name: 'Play anyway' })).toBeNull()
    act(() => preflightStore.getState().close())
    act(() => {
      guardPlaytest(get, { kind: 'world', onPlay: () => {}, canPlayAnyway: true })
    })
    expect(screen.getByRole('button', { name: 'Play anyway' })).toBeTruthy()
  })

  it('decides by rule without a caller answer', () => {
    const d = (rule: string) => ({ rule }) as unknown as Parameters<typeof playableAnyway>[0][number]
    expect(playableAnyway([d('W-HDR-2')], 'board')).toBe(true)
    expect(playableAnyway([d('W-HDR-2')], 'cursor')).toBe(true)
    expect(playableAnyway([d('W-HDR-2')], 'world')).toBe(false)
    expect(playableAnyway([d('W-BC-1')], 'board')).toBe(false)
    expect(playableAnyway([d('B-SIZE-1')], 'world')).toBe(true)
  })

  it('the toast fallback leaves out Play anyway too', async () => {
    const w = problemWorld()
    await load({ ...w, info: { ...w.info, currentBoard: 9 } })
    act(() => {
      guardPlaytest(get, { kind: 'world', onPlay: () => {} })
    })
    const toast = get().view.toasts.at(-1)
    expect(toast?.message).toMatch(/^ZZT can't start this test until it's fixed/)
    expect(toast?.actions?.map((a) => a.label)).toEqual(['Fix first'])
  })
})

describe('Problems Learn more', () => {
  it('opens Engine rules at the rule', () => {
    expect(ruleHelpTopic('B-SIZE-1')).toBe('rule:B-SIZE-1')
    expect(parseTopic(ruleHelpTopic('B-SIZE-1'))).toEqual({ kind: 'page', page: 'rules', anchor: 'B-SIZE-1' })
  })
})

describe('FindView', () => {
  it('searches the world and locates results', async () => {
    await load(problemWorld())
    render(<FindView />)
    const input = screen.getByRole('searchbox', { name: 'Find in world' })
    fireEvent.change(input, { target: { value: '@guard' } })
    const list = await screen.findByRole('listbox', { name: 'Find results' })
    expect(within(list).getAllByRole('option')).toHaveLength(1)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(get().editor.boardIndex).toBe(1)
    expect(get().editor.cursor).toEqual({ x: 10, y: 10 })
    fireEvent.change(input, { target: { value: 'zzzz-nothing' } })
    expect(await screen.findByText('Nothing matches in this world.')).toBeTruthy()
  })

  it('opens a text or flag result with the caret on the first character of the match (r2-2)', async () => {
    await load(withObject(worldWithBoards(2), 1, 10, 10, '@guard\r#set door\rHello there\r#end\r'))
    const world = get().doc.world
    const at = (text: string, kind: string): { line: number; col: number } => {
      const r = findInWorld(world, { text, scope: 'all', boardIndex: 1 }).results.find((x) => x.kind === kind)
      expect(r).toBeDefined()
      if (!r) throw new Error(kind)
      act(() => locateFindResult(r))
      const reveal = get().code.reveal
      return { line: reveal?.line ?? -1, col: reveal?.col ?? -1 }
    }
    // '#set door': 'door' starts at 0-based offset 5, i.e. column 6.
    expect(at('door', 'flag')).toEqual({ line: 2, col: 6 })
    expect(at('door', 'text')).toEqual({ line: 2, col: 6 })
    // 'Hello there': 'there' starts at column 7.
    expect(at('there', 'text')).toEqual({ line: 3, col: 7 })
  })
})

describe('commands', () => {
  const registry = new CommandRegistry({ getState: appStore.getState, platform: 'other' })
  registerCommands(registry)

  it('registers the WP9 catalogue with keys in every preset', () => {
    for (const id of ['world.validate', 'problems.open', 'problems.next', 'problems.prev', 'problems.fixAllTidy', 'edit.findInWorld']) {
      expect(registry.has(id)).toBe(true)
    }
    for (const preset of ['modern', 'zzt', 'kevedit'] as const) {
      expect(registry.keysFor('problems.next', preset)).toEqual([{ key: 'F8' }])
      expect(registry.keysFor('problems.prev', preset)).toEqual([{ key: 'F8', shift: true }])
      expect(registry.keysFor('edit.findInWorld', preset)).toEqual([{ key: 'f', ctrl: true, shift: true }])
    }
  })

  it('F8 locates the next problem and says what it is', async () => {
    await load(problemWorld())
    act(() => get().validation.setFilter({ levels: { blocker: true, error: true, warning: false, tidy: false, info: false, style: false } }))
    act(() => {
      registry.run('problems.next', { source: 'key', scope: 'board' })
    })
    expect(get().view.hud?.text).toMatch(/fly|command/i)
    expect(get().editor.cursor).toEqual({ x: 10, y: 10 })
    // Inside code, F8 belongs to the editor.
    expect(registry.run('problems.next', { source: 'key', scope: 'code' })).toBe(false)
  })

  it('opens the drawers', () => {
    render(
      <CommandRegistryContext.Provider value={registry}>
        <span />
      </CommandRegistryContext.Provider>,
    )
    act(() => {
      registry.run('edit.findInWorld')
    })
    expect(get().view.layout.drawer).toMatchObject({ open: true, tab: 'find' })
    act(() => {
      registry.run('problems.open')
    })
    expect(get().view.layout.drawer).toMatchObject({ open: true, tab: 'problems' })
  })
})
