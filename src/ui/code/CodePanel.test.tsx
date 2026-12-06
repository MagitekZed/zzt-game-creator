// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { E } from '../../core/elements'
import type { World } from '../../core/model'
import { bindStats } from '../../core/ops'
import { appStore } from '../../state/store'
import { withStat, withTile, worldWithBoards } from '../../state/testUtils'
import { CodePanel, ReferencesView, TextWindowPreview } from './index'
import { getActiveCodeEditor } from './editorBridge'
import { FLUSH_MS } from './controller'
import { programCode, withProgramCode } from './session'
import { CommandRegistry } from '../../state/commands'
import { InputDispatcher } from '../input'
import { registerCommands } from './commands'
import { parseTopic } from '../help/topics'

const GUARD = '@guard\r#end\r:touch\r#send door:open\rHello there\r#end\r'
const DOOR = '@door\r#end\r:open\r#die\r'

function world(bound = false): World {
  let w = worldWithBoards(2)
  w = withTile(w, 1, 10, 5, E.OBJECT, 0x0f)
  w = withStat(w, 1, { x: 10, y: 5, code: GUARD, cycle: 3 })
  w = withTile(w, 1, 12, 5, E.OBJECT, 0x0e)
  w = withStat(w, 1, { x: 12, y: 5, code: DOOR, p2: 1 })
  if (bound) {
    w = withTile(w, 1, 14, 5, E.OBJECT, 0x0e)
    w = withStat(w, 1, { x: 14, y: 5, code: '' })
    const boards = w.boards.slice()
    boards[1] = bindStats(boards[1], 3, 2)
    w = { ...w, boards }
  }
  return w
}

const guard = { boardIndex: 1, statIndex: 1 }
const door = { boardIndex: 1, statIndex: 2 }
const s = () => appStore.getState()

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  s().doc.loadWorld(world())
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('CodePanel', () => {
  it('shows chips, header, problems and status for the active program', () => {
    act(() => {
      s().editor.switchBoard(1, { via: 'api' })
      s().code.openCode(guard)
      s().code.openCode(door)
      s().code.setActive(0)
    })
    render(<CodePanel />)
    const panel = screen.getByTestId('CodePanel')
    expect(panel.getAttribute('data-scope')).toBe('code')
    expect(panel.getAttribute('data-region')).toBe('code')
    const tabs = within(screen.getByRole('tablist', { name: 'Open programs' })).getAllByRole('tab')
    expect(tabs.map((t) => t.textContent)).toEqual(['#1@guard', '#2@door'])
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('CodeHeader').textContent).toContain('@guard')
    expect(screen.getByTestId('CodeHeader').textContent).toContain('(10,5)')
    expect((screen.getByLabelText('Speed (cycle)') as HTMLInputElement).value).toBe('3')
    expect(screen.getByTestId('CodeStatusLine').textContent).toMatch(/Ln 1, Col 1/)
    expect(screen.getByTestId('CodeStatusLine').textContent).toMatch(/Board [\d,]+ \/ 20,000 B/)
    expect(screen.getByTestId('CodeStatusLine').textContent).toContain('CR ✓')
    expect(getActiveCodeEditor()?.controller.text()).toBe('@guard\n#end\n:touch\n#send door:open\nHello there\n#end')
    // The text-width counter shows only on lines a text window shows.
    expect(screen.getByTestId('CodeStatusLine').textContent).not.toMatch(/line \d/)
    act(() => {
      getActiveCodeEditor()?.controller.reveal({ line: 5, col: 3, flash: false })
    })
    expect(screen.getByTestId('CodeStatusLine').textContent).toMatch(/Ln 5, Col 3·line 11\/42/)
  })

  it('switches buffers from the chips and shows the Locked chip for P2 ≠ 0', () => {
    act(() => {
      s().code.openCode(guard)
      s().code.openCode(door)
    })
    render(<CodePanel />)
    expect(screen.getByText('Locked')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: /@guard/ }))
    expect(getActiveCodeEditor()?.controller.text().startsWith('@guard')).toBe(true)
  })

  it('pushes typing to the document and reloads on external changes', () => {
    act(() => s().code.openCode(guard))
    render(<CodePanel />)
    const ctl = getActiveCodeEditor()?.controller
    expect(ctl).toBeDefined()
    act(() => {
      ctl?.view.dispatch({ changes: { from: 0, to: 6, insert: '@sentry' }, userEvent: 'input.type' })
      vi.advanceTimersByTime(FLUSH_MS + 10)
    })
    expect(programCode(s().doc.world, guard).startsWith('@sentry\r')).toBe(true)
    act(() => {
      s().doc.apply('Replace', (w) => withProgramCode(w, guard, '@other\r'))
    })
    expect(ctl?.text()).toBe('@other')
    // The session was sealed by the other change: two history entries.
    expect(s().history.past.map((e) => e.label)).toEqual(['Edit program: @guard', 'Replace'])
  })

  it('shows the bind banner and unbinds', () => {
    act(() => {
      s().doc.loadWorld(world(true))
      s().code.openCode({ boardIndex: 1, statIndex: 3 })
    })
    render(<CodePanel />)
    expect(screen.getByTestId('BindBanner').textContent).toContain('Shared by 2 objects')
    fireEvent.click(screen.getByRole('button', { name: 'Unbind this one' }))
    expect(screen.queryByTestId('BindBanner')).toBeNull()
    expect(programCode(s().doc.world, { boardIndex: 1, statIndex: 3 })).toBe(DOOR)
  })

  it('renames a label across the board with one undo step', () => {
    act(() => s().code.openCode(door))
    render(<CodePanel />)
    const api = getActiveCodeEditor()
    act(() => {
      api?.controller.reveal({ line: 3, col: 3, flash: false })
    })
    act(() => {
      api?.rename()
    })
    const dialog = screen.getByRole('dialog', { name: 'Rename :open' })
    const input = within(dialog).getByLabelText('New name') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'unlock' } })
    expect(within(dialog).getByRole('status').textContent).toBe('Change 2 occurrences in 2 objects')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }))
    expect(programCode(s().doc.world, door)).toContain(':unlock\r')
    expect(programCode(s().doc.world, guard)).toContain('#send door:unlock\r')
    expect(api?.controller.text()).toContain(':unlock')
    act(() => {
      s().history.undo()
    })
    expect(programCode(s().doc.world, guard)).toBe(GUARD)
  })

  it('Find all references fills the References view; a row opens the program at the line', () => {
    act(() => s().code.openCode(guard))
    render(
      <>
        <CodePanel />
        <ReferencesView />
      </>,
    )
    const api = getActiveCodeEditor()
    act(() => {
      api?.controller.reveal({ line: 4, col: 13, flash: false })
    })
    act(() => {
      api?.findReferences()
    })
    expect(s().view.layout.drawer).toMatchObject({ open: true, tab: 'references' })
    const view = screen.getByTestId('ReferencesView')
    expect(view.textContent).toContain('2 references to :open')
    const defRow = within(view).getByRole('button', { name: /@door, line 3, definition/ })
    act(() => {
      fireEvent.click(defRow)
    })
    expect(s().code.buffers[s().code.active]).toEqual(door)
    expect(s().editor.cursor).toEqual({ x: 12, y: 5 })
  })

  it('F1 (help on the command at the caret) opens Commands A–Z at that command', () => {
    act(() => s().code.openCode(guard))
    render(<CodePanel />)
    const api = getActiveCodeEditor()
    act(() => {
      api?.controller.reveal({ line: 4, col: 3, flash: false })
    })
    act(() => {
      api?.helpOnToken()
    })
    expect(s().view.layout.helpTopic).toBe('oop:command:send')
    expect(parseTopic(s().view.layout.helpTopic)).toEqual({ kind: 'page', page: 'oop:commands', anchor: 'send' })
    // Not on a command: the ZZT-OOP pages.
    act(() => {
      api?.controller.reveal({ line: 5, col: 2, flash: false })
    })
    act(() => {
      api?.helpOnToken()
    })
    expect(s().view.layout.helpTopic).toBe('zzt-oop')
  })

  it('maximises over the canvas column with a live board', () => {
    act(() => s().code.openCode(guard))
    render(<CodePanel />)
    act(() => s().code.toggle('maximized'))
    expect(screen.getByRole('img', { name: /Board 1 \(live preview\)/ })).toBeTruthy()
  })

  it('shows the empty-program starter and inserts it', () => {
    act(() => {
      s().doc.apply('Clear', (w) => withProgramCode(w, guard, ''))
      s().code.openCode(guard)
    })
    render(<CodePanel />)
    fireEvent.click(screen.getByRole('button', { name: 'Insert starter' }))
    expect(getActiveCodeEditor()?.controller.text()).toBe('@Guide\n#end\n:touch\nHello! Welcome to my world.')
  })
})

describe('Ctrl+. on an ignored line (r2-1, bb-2)', () => {
  it("offers 'Stop ignoring on this line', which brings the hidden finding back", () => {
    // jsdom has no Range layout; the quick-fix menu asks CodeMirror for the caret's coordinates.
    const proto = Range.prototype as unknown as Record<string, unknown>
    const saved = { rects: proto.getClientRects, box: proto.getBoundingClientRect }
    proto.getClientRects = () => []
    proto.getBoundingClientRect = () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 })
    onTestFinished(() => {
      proto.getClientRects = saved.rects
      proto.getBoundingClientRect = saved.box
    })
    act(() => {
      s().editor.switchBoard(1, { via: 'api' })
      s().code.openCode(guard)
    })
    render(<CodePanel />)
    const api = getActiveCodeEditor()
    const ctl = api?.controller
    if (!api || !ctl) throw new Error('no editor')
    // Line 4 (0-based 3): '#send door:open' is fine; hide something on it anyway, as "Ignore on this line" does.
    act(() => ctl.ignore('L65', 3))
    expect(s().doc.meta.suppressions).toHaveLength(1)
    expect(ctl.isLineIgnored(3)).toBe(true)
    act(() => ctl.reveal({ line: 4, col: 2, flash: false }))
    act(() => api.quickFix())
    const item = screen.getByRole('menuitem', { name: 'Stop ignoring on this line' })
    act(() => fireEvent.click(item))
    expect(s().doc.meta.suppressions).toEqual([])
    expect(ctl.isLineIgnored(3)).toBe(false)
    // A line with nothing to fix and nothing ignored: the HUD says so.
    act(() => ctl.reveal({ line: 1, flash: false }))
    act(() => api.quickFix())
    expect(s().view.hud?.text).toBe('No quick fixes here')
  })
})

describe('keyboard: Code-scope commands reach the editor through the dispatcher', () => {
  it('F2 in the editor opens Rename; Alt+V toggles the preview; Ctrl+E closes the panel', () => {
    act(() => s().code.openCode(door))
    const registry = new CommandRegistry({ getState: s, platform: 'other' })
    registerCommands(registry)
    render(
      <>
        <InputDispatcher registry={registry} />
        <CodePanel />
      </>,
    )
    const ctl = getActiveCodeEditor()?.controller
    act(() => ctl?.reveal({ line: 3, col: 3, flash: false }))
    const content = ctl?.view.contentDOM as HTMLElement
    act(() => {
      fireEvent.keyDown(content, { key: 'F2', code: 'F2' })
    })
    expect(screen.getByRole('dialog', { name: 'Rename :open' })).toBeTruthy()
    act(() => {
      fireEvent.keyDown(screen.getByLabelText('New name'), { key: 'Escape', code: 'Escape' })
    })
    expect(s().code.previewOpen).toBe(false)
    act(() => {
      fireEvent.keyDown(content, { key: 'v', code: 'KeyV', altKey: true })
    })
    expect(s().code.previewOpen).toBe(true)
    act(() => {
      fireEvent.keyDown(content, { key: 'e', code: 'KeyE', ctrlKey: true })
    })
    expect(s().code.panelOpen).toBe(false)
  })
})

describe('TextWindowPreview', () => {
  it('renders the turn at the caret as a window, with an accessible line list', () => {
    render(<TextWindowPreview text={'@guide\n#end\n:touch\n$Hi!\n\n!yes;Yes please'} caretLine={4} kind="object" />)
    const preview = screen.getByTestId('TextWindowPreview')
    expect(preview.querySelector('canvas')?.getAttribute('data-rows')).toBe('19')
    expect(within(preview).getByRole('group').getAttribute('aria-label')).toMatch(/Text window "guide", 3 lines/)
    expect(within(preview).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['$Hi!', '(blank)', '!yes;Yes please'])
  })

  it('a one-line turn is the message bar', () => {
    render(<TextWindowPreview text={'@guide\n#end\n:touch\nHello'} caretLine={3} kind="object" />)
    expect(screen.getByRole('group').getAttribute('aria-label')).toBe('Message bar: Hello')
  })

  it('Enter on a hyperlink reports its link', () => {
    const onHyperlink = vi.fn()
    render(<TextWindowPreview text={'@g\n#end\n:touch\n!yes;Yes\n!no;No'} caretLine={3} kind="object" onHyperlink={onHyperlink} />)
    const group = screen.getByRole('group')
    fireEvent.keyDown(group, { key: 'ArrowDown' })
    fireEvent.keyDown(group, { key: 'Enter' })
    expect(onHyperlink).toHaveBeenCalledWith('no')
  })
})
