// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { E } from '../../core/elements'
import type { Stat, World } from '../../core/model'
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
/** DOOR as the editor shows it (LF lines, no final CR). */
const DOOR_TEXT = '@door\n#end\n:open\n#die'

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
  it("a tab whose program leaves the world is parked (greyed chip, notice), and comes back with it (Undo)", () => {
    act(() => {
      s().editor.switchBoard(1, { via: 'api' })
      s().code.openCode(guard)
      s().code.openCode(door)
    })
    render(<CodePanel />)
    act(() => {
      s().doc.apply('Erase door', (w) => ({ ...w, boards: w.boards.map((b, i) => (i === 1 ? { ...b, stats: b.stats.filter((_, k) => k !== 2) } : b)) }))
    })
    const tabs = () => within(screen.getByRole('tablist', { name: 'Open programs' })).getAllByRole('tab')
    expect(tabs()).toHaveLength(2)
    expect(tabs()[1]?.closest('[data-parked]')).not.toBeNull()
    expect(tabs()[1]?.getAttribute('title')).toBe('@door (no longer in the world)')
    expect(screen.getByTestId('CodeParked').textContent).toContain('@door is no longer in the world')
    expect(s().code.buffers[1]).toMatchObject({ parked: true, boardIndex: -1, statIndex: -1 })
    act(() => {
      s().history.undo()
    })
    expect(tabs()[1]?.closest('[data-parked]')).toBeNull()
    expect(screen.queryByTestId('CodeParked')).toBeNull()
    expect(getActiveCodeEditor()?.controller.text()).toBe('@door\n#end\n:open\n#die')
  })

  it('a tab coming back from parked keeps its editor and does not take keyboard focus (vb0-1)', () => {
    act(() => {
      s().editor.switchBoard(1, { via: 'api' })
      s().code.openCode(guard)
      s().code.openCode(door)
    })
    render(<CodePanel />)
    const ctl = getActiveCodeEditor()?.controller
    expect(ctl).toBeDefined()
    // The user goes back to the board (focus outside the editor).
    const outside = document.createElement('button')
    document.body.appendChild(outside)
    onTestFinished(() => outside.remove())
    outside.focus()
    act(() => {
      s().doc.apply('Erase door', (w) => ({ ...w, boards: w.boards.map((b, i) => (i === 1 ? { ...b, stats: b.stats.filter((_, k) => k !== 2) } : b)) }))
    })
    // Parked: the notice is shown over the same editor, read-only, with the text it had.
    expect(screen.getByTestId('CodeParked')).toBeTruthy()
    expect(getActiveCodeEditor()?.controller).toBe(ctl)
    expect(ctl?.readOnly).toBe(true)
    expect(ctl?.text()).toBe(DOOR_TEXT)
    act(() => {
      s().history.undo()
    })
    expect(screen.queryByTestId('CodeParked')).toBeNull()
    expect(getActiveCodeEditor()?.controller).toBe(ctl)
    expect(document.activeElement).toBe(outside)
    // Choosing a tab on purpose still focuses the editor.
    act(() => {
      s().code.setActive(0)
    })
    expect(document.activeElement).not.toBe(outside)
  })

  it("a tab parked while the panel was closed shows its program's last text, read-only, never the empty-program starter (br-2)", () => {
    act(() => {
      s().editor.switchBoard(1, { via: 'api' })
      s().code.openCode(guard)
      s().code.openCode(door)
    })
    const first = render(<CodePanel />)
    expect(getActiveCodeEditor()?.controller.text()).toBe(DOOR_TEXT)
    // Close the panel (its ✕): the buffers stay, the editor unmounts.
    act(() => s().code.closePanel())
    first.unmount()
    // @door leaves the world while the panel is closed (here: an erase; also a Bind, a Cut, a Move's lift).
    act(() => {
      s().doc.apply('Erase door', (w) => ({ ...w, boards: w.boards.map((b, i) => (i === 1 ? { ...b, stats: b.stats.filter((_, k) => k !== 2) } : b)) }))
    })
    expect(s().code.buffers[1]).toMatchObject({ parked: true, label: '@door' })
    const ghost = () => document.querySelector('.cm-zgc-ghost')
    // Reopened on the other program (Ctrl+E on an object), then the greyed chip is chosen.
    act(() => s().code.openCode(guard))
    render(<CodePanel />)
    expect(getActiveCodeEditor()?.controller.text().startsWith('@guard')).toBe(true)
    act(() => s().code.setActive(1))
    expect(screen.getByTestId('CodeParked').textContent).toContain('@door is no longer in the world')
    const ctl = getActiveCodeEditor()?.controller
    expect(ctl?.readOnly).toBe(true)
    expect(ctl?.text()).toBe(DOOR_TEXT)
    expect(ghost()).toBeNull()
    // Tab inserts nothing (and nothing can be typed).
    act(() => {
      fireEvent.keyDown(ctl?.view.contentDOM as HTMLElement, { key: 'Tab', code: 'Tab', keyCode: 9 })
    })
    expect(ctl?.text()).toBe(DOOR_TEXT)
    // Undo brings @door back: the same tab, with its program.
    act(() => {
      s().history.undo()
    })
    expect(screen.queryByTestId('CodeParked')).toBeNull()
    expect(getActiveCodeEditor()?.controller.text()).toBe(DOOR_TEXT)
    expect(getActiveCodeEditor()?.controller.readOnly).toBe(false)
  })

  it('a parked tab opened as the panel mounts shows its last text; an empty program parked shows no starter either (br-2)', () => {
    act(() => {
      s().editor.switchBoard(1, { via: 'api' })
      s().doc.apply('Clear', (w) => withProgramCode(w, guard, ''))
      s().code.openCode(guard)
      s().code.openCode(door)
    })
    // Both leave the world with the panel closed, @door's tab active.
    act(() => {
      s().doc.apply('Erase both', (w) => ({ ...w, boards: w.boards.map((b, i) => (i === 1 ? { ...b, stats: b.stats.slice(0, 1) } : b)) }))
    })
    expect(s().code.buffers.map((b) => b.parked)).toEqual([true, true])
    render(<CodePanel />)
    expect(getActiveCodeEditor()?.controller.text()).toBe(DOOR_TEXT)
    expect(getActiveCodeEditor()?.controller.readOnly).toBe(true)
    // The cleared program parked: empty, read-only, without the starter ghost or the [Insert starter] offer.
    act(() => s().code.setActive(0))
    expect(getActiveCodeEditor()?.controller.text()).toBe('')
    expect(document.querySelector('.cm-zgc-ghost')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Insert starter' })).toBeNull()
  })

  const eraseDoor = (w: World): World => ({ ...w, boards: w.boards.map((b, i) => (i === 1 ? { ...b, stats: b.stats.filter((_, k) => k !== 2) } : b)) })

  it("a tab that parks while another tab is shown shows its program's last text when chosen, never the text its editor was left with (br-2, f1-2)", () => {
    act(() => {
      s().editor.switchBoard(1, { via: 'api' })
      s().code.openCode(guard)
      s().code.openCode(door)
    })
    render(<CodePanel />)
    const ctl = getActiveCodeEditor()?.controller
    // Typing in @door, pushed and sealed: its own undo step.
    act(() => {
      ctl?.setText(`${DOOR_TEXT}\n'typed`)
      ctl?.flush()
      ctl?.seal()
    })
    expect(programCode(s().doc.world, door)).toBe(`${DOOR}'typed\r`)
    // @guard's tab is shown: @door's editor (with the typing) waits for its tab.
    act(() => s().code.setActive(0))
    expect(getActiveCodeEditor()?.controller.text().startsWith('@guard')).toBe(true)
    // Undo takes the typing back; then @door is erased: it leaves the world with its original program.
    act(() => {
      s().history.undo()
    })
    expect(programCode(s().doc.world, door)).toBe(DOOR)
    act(() => {
      s().doc.apply('Erase door', eraseDoor)
    })
    expect(s().code.buffers[1]).toMatchObject({ parked: true, label: '@door', lastCode: DOOR })
    act(() => s().code.setActive(1))
    expect(screen.getByTestId('CodeParked').textContent).toContain('@door is no longer in the world')
    expect(getActiveCodeEditor()?.controller.readOnly).toBe(true)
    expect(getActiveCodeEditor()?.controller.text()).toBe(DOOR_TEXT)
    // Undo brings @door back with that program: the same text, editable.
    act(() => {
      s().history.undo()
    })
    expect(screen.queryByTestId('CodeParked')).toBeNull()
    expect(getActiveCodeEditor()?.controller.text()).toBe(DOOR_TEXT)
    expect(getActiveCodeEditor()?.controller.readOnly).toBe(false)
  })

  it("a tab that parks after another change rewrote its program while another tab was shown shows that program's last text (br-2, f1-2)", () => {
    act(() => {
      s().editor.switchBoard(1, { via: 'api' })
      s().code.openCode(guard)
      s().code.openCode(door)
    })
    render(<CodePanel />)
    expect(getActiveCodeEditor()?.controller.text()).toBe(DOOR_TEXT)
    act(() => s().code.setActive(0))
    // Another change rewrites @door (the Inspector, a rename from another program, a quick fix), then it is erased.
    act(() => {
      s().doc.apply('Replace', (w) => withProgramCode(w, door, '@door\r#end\r:changed\r'))
    })
    act(() => {
      s().doc.apply('Erase door', eraseDoor)
    })
    expect(s().code.buffers[1]).toMatchObject({ parked: true, lastCode: '@door\r#end\r:changed\r' })
    act(() => s().code.setActive(1))
    expect(getActiveCodeEditor()?.controller.readOnly).toBe(true)
    expect(getActiveCodeEditor()?.controller.text()).toBe('@door\n#end\n:changed')
    // Undo, Redo: the tab follows its program back and away; its text stays that program's.
    act(() => {
      s().history.undo()
    })
    expect(getActiveCodeEditor()?.controller.text()).toBe('@door\n#end\n:changed')
    expect(getActiveCodeEditor()?.controller.readOnly).toBe(false)
    act(() => {
      s().history.redo()
    })
    expect(getActiveCodeEditor()?.controller.readOnly).toBe(true)
    expect(getActiveCodeEditor()?.controller.text()).toBe('@door\n#end\n:changed')
  })

  it("a shown tab whose program one History jump changes and then removes shows the program's last bytes, the same before and after a tab switch (f2-1, undo direction)", () => {
    act(() => {
      s().editor.switchBoard(1, { via: 'api' })
      s().code.openCode(guard)
    })
    render(<CodePanel />)
    act(() => {
      s().doc.apply('Place neo', (w) => withStat(withTile(w, 1, 20, 5, E.OBJECT, 0x0f), 1, { x: 20, y: 5, code: '@neo\r#end\r' }))
    })
    const neo = { boardIndex: 1, statIndex: 3 }
    act(() => s().code.openCode(neo))
    const ctl = getActiveCodeEditor()?.controller
    expect(ctl?.text()).toBe('@neo\n#end')
    act(() => {
      ctl?.setText("@neo\n#end\n'typed")
      ctl?.flush()
      ctl?.seal()
    })
    expect(programCode(s().doc.world, neo)).toBe("@neo\r#end\r'typed\r")
    // One jump undoes the typing and the placement: the program leaves with its bytes before the typing.
    act(() => s().history.jumpTo(0))
    expect(s().code.buffers[1]).toMatchObject({ parked: true, lastCode: '@neo\r#end\r' })
    expect(getActiveCodeEditor()?.controller.readOnly).toBe(true)
    expect(getActiveCodeEditor()?.controller.text()).toBe('@neo\n#end')
    act(() => s().code.setActive(0))
    act(() => s().code.setActive(1))
    expect(getActiveCodeEditor()?.controller.text()).toBe('@neo\n#end')
  })

  it("a shown tab whose program a History jump changes and then removes shows the program's last bytes (f2-1, redo direction)", () => {
    act(() => {
      s().editor.switchBoard(1, { via: 'api' })
      s().code.openCode(guard)
      s().code.openCode(door)
    })
    render(<CodePanel />)
    act(() => {
      s().doc.apply('Replace', (w) => withProgramCode(w, door, '@door\r#end\r:changed\r'))
    })
    act(() => {
      s().doc.apply('Erase door', eraseDoor)
    })
    act(() => s().history.jumpTo(0))
    expect(getActiveCodeEditor()?.controller.text()).toBe(DOOR_TEXT)
    // One jump redoes the rewrite and the erase.
    act(() => s().history.jumpTo(2))
    expect(s().code.buffers[1]).toMatchObject({ parked: true, lastCode: '@door\r#end\r:changed\r' })
    expect(getActiveCodeEditor()?.controller.readOnly).toBe(true)
    expect(getActiveCodeEditor()?.controller.text()).toBe('@door\n#end\n:changed')
    act(() => s().code.setActive(0))
    act(() => s().code.setActive(1))
    expect(getActiveCodeEditor()?.controller.text()).toBe('@door\n#end\n:changed')
  })

  it('a tab that parks while shown with unpushed typing keeps that typing (it waits; f2-1 reloads only an editor without it)', () => {
    act(() => {
      s().editor.switchBoard(1, { via: 'api' })
      s().code.openCode(guard)
      s().code.openCode(door)
    })
    render(<CodePanel />)
    const ctl = getActiveCodeEditor()?.controller
    act(() => {
      ctl?.setText(`${DOOR_TEXT}\n'pending`)
    })
    act(() => {
      s().doc.apply('Erase door', eraseDoor)
    })
    // The typing was never pushed: the program left with its bytes before it.
    expect(s().code.buffers[1]).toMatchObject({ parked: true, lastCode: DOOR })
    expect(ctl?.readOnly).toBe(true)
    expect(ctl?.text()).toBe(`${DOOR_TEXT}\n'pending`)
  })

  describe('waiting typing of a parked tab survives a tab switch (f2-1 check)', () => {
    const CHANGED = '@door\r#end\r:changed\r'
    const CHANGED_TEXT = '@door\n#end\n:changed'
    const setup = () => {
      act(() => {
        s().editor.switchBoard(1, { via: 'api' })
        s().code.openCode(guard)
        s().code.openCode(door)
      })
      render(<CodePanel />)
    }
    const active = () => getActiveCodeEditor()?.controller
    const switchAwayAndBack = () => {
      act(() => s().code.setActive(0))
      act(() => s().code.setActive(1))
    }

    it('it is still pushed when Undo brings the program back (D2)', () => {
      setup()
      act(() => {
        active()?.setText(`${DOOR_TEXT}\n'pending`)
      })
      act(() => {
        s().doc.apply('Erase door', eraseDoor)
      })
      switchAwayAndBack()
      expect(active()?.text()).toBe(`${DOOR_TEXT}\n'pending`)
      act(() => {
        s().history.undo()
      })
      expect(active()?.readOnly).toBe(false)
      act(() => {
        active()?.flush()
      })
      expect(programCode(s().doc.world, door)).toBe(`${DOOR}'pending\r`)
    })

    it('the text is the same before and after the switch when the program left with other bytes (D3)', () => {
      setup()
      act(() => {
        s().doc.apply('Replace', (w) => withProgramCode(w, door, CHANGED))
      })
      act(() => {
        s().doc.apply('Erase door', eraseDoor)
      })
      act(() => s().history.jumpTo(0))
      expect(active()?.text()).toBe(DOOR_TEXT)
      act(() => {
        active()?.setText(`${DOOR_TEXT}\n'pending`)
      })
      act(() => s().history.jumpTo(2))
      expect(s().code.buffers[1]).toMatchObject({ parked: true, lastCode: CHANGED })
      expect(active()?.text()).toBe(`${DOOR_TEXT}\n'pending`)
      switchAwayAndBack()
      expect(active()?.text()).toBe(`${DOOR_TEXT}\n'pending`)
    })

    it('not when the program came back, changed and left again while the tab was not shown: it shows those last bytes (R3)', () => {
      setup()
      act(() => {
        active()?.setText(`${DOOR_TEXT}\n'pending`)
      })
      act(() => {
        s().doc.apply('Erase door', eraseDoor)
      })
      act(() => s().code.setActive(0))
      act(() => {
        s().history.undo()
      })
      act(() => {
        s().doc.apply('Replace', (w) => withProgramCode(w, door, CHANGED))
      })
      act(() => {
        s().doc.apply('Erase door', eraseDoor)
      })
      expect(s().code.buffers[1]).toMatchObject({ parked: true, lastCode: CHANGED })
      act(() => s().code.setActive(1))
      expect(active()?.text()).toBe(CHANGED_TEXT)
    })

    it('a refused push does not bring old text back over a program changed while its tab was not shown (R5)', () => {
      setup()
      const long = `${DOOR_TEXT}\n'${'x'.repeat(33000)}`
      act(() => {
        active()?.setText(long)
        active()?.flush()
      })
      expect(programCode(s().doc.world, door)).toBe(DOOR)
      act(() => s().code.setActive(0))
      act(() => {
        s().doc.apply('Replace', (w) => withProgramCode(w, door, CHANGED))
      })
      act(() => {
        s().doc.apply('Erase door', eraseDoor)
      })
      act(() => s().code.setActive(1))
      expect(active()?.text()).toBe(CHANGED_TEXT)
    })

    it('a later jump that keeps the program away does not reload it away (D1)', () => {
      setup()
      const doorStat = s().doc.world.boards[1]?.stats[2] as Stat
      const putBack = (w: World): World => ({ ...w, boards: w.boards.map((b, i) => (i === 1 ? { ...b, stats: [...b.stats.slice(0, 2), doorStat, ...b.stats.slice(2)] } : b)) })
      act(() => {
        s().doc.apply('Cut door', eraseDoor)
      })
      act(() => {
        s().doc.apply('Paste door', putBack)
      })
      act(() => {
        s().doc.apply('Replace', (w) => withProgramCode(w, door, CHANGED))
      })
      act(() => {
        active()?.setText(`${CHANGED_TEXT}\n'pending`)
      })
      act(() => {
        s().doc.apply('Erase door', eraseDoor)
      })
      expect(s().code.buffers[1]).toMatchObject({ parked: true, lastCode: CHANGED })
      switchAwayAndBack()
      act(() => s().history.jumpTo(1))
      expect(s().code.buffers[1]).toMatchObject({ parked: true, lastCode: DOOR })
      expect(active()?.text()).toBe(`${CHANGED_TEXT}\n'pending`)
    })
  })

  it('a tab that parked while shown keeps its text and caret when another tab is shown and it is chosen again (br-2)', () => {
    act(() => {
      s().editor.switchBoard(1, { via: 'api' })
      s().code.openCode(guard)
      s().code.openCode(door)
    })
    render(<CodePanel />)
    const ctl = getActiveCodeEditor()?.controller
    act(() => ctl?.reveal({ line: 3, flash: false }))
    expect(ctl?.caretLine()).toBe(2)
    act(() => {
      s().doc.apply('Erase door', eraseDoor)
    })
    expect(ctl?.readOnly).toBe(true)
    act(() => s().code.setActive(0))
    act(() => s().code.setActive(1))
    expect(getActiveCodeEditor()?.controller.readOnly).toBe(true)
    expect(getActiveCodeEditor()?.controller.text()).toBe(DOOR_TEXT)
    expect(getActiveCodeEditor()?.controller.caretLine()).toBe(2)
  })

  it('the parked notice says the object is still there when only its program left (a bind), and offers its current program (vb0-4)', () => {
    act(() => {
      s().editor.switchBoard(1, { via: 'api' })
      s().code.openCode(door)
    })
    render(<CodePanel />)
    // Bind @door to @guard: its own program is discarded; the object stays and runs @guard's.
    act(() => {
      s().doc.apply('Bind', (w) => ({ ...w, boards: w.boards.map((b, i) => (i === 1 ? bindStats(b, 2, 1) : b)) }))
    })
    const notice = screen.getByTestId('CodeParked')
    expect(notice.textContent).toContain('is still there')
    expect(notice.textContent).not.toContain('erased, cut or lifted')
    fireEvent.click(within(notice).getByRole('button', { name: 'Show its current program' }))
    expect(s().code.buffers[s().code.active]).toMatchObject({ boardIndex: 1, statIndex: 2, pid: s().doc.world.boards[1]?.stats[1]?.pid })
    expect(getActiveCodeEditor()?.controller.text().startsWith('@guard')).toBe(true)
    // Erased: the plain notice.
    act(() => {
      s().code.setActive(0)
      s().doc.apply('Erase door', (w) => ({ ...w, boards: w.boards.map((b, i) => (i === 1 ? { ...b, stats: b.stats.filter((_, k) => k !== 2) } : b)) }))
    })
    expect(screen.getByTestId('CodeParked').textContent).toContain('erased, cut or lifted')
  })

  it("'Unbind this one' unbinds the member the user opened, not the group's owner (vp0-5)", () => {
    act(() => {
      s().doc.loadWorld(world(true))
      s().editor.switchBoard(1, { via: 'api' })
      s().code.openCode(door)
      s().code.openCode({ boardIndex: 1, statIndex: 3 })
    })
    render(<CodePanel />)
    expect(s().code.buffers).toHaveLength(1)
    expect(screen.getByTestId('CodeHeader').textContent).toContain('(14,5)')
    const pid = s().doc.world.boards[1]?.stats[2]?.pid
    fireEvent.click(screen.getByRole('button', { name: 'Unbind this one' }))
    const b1 = s().doc.world.boards[1]
    // The owner (@door, stat 2) keeps its program; stat 3 got its own copy.
    expect(b1?.stats[2]).toMatchObject({ bindIndex: 0, code: DOOR, pid })
    expect(b1?.stats[3]).toMatchObject({ bindIndex: 0, code: DOOR })
    expect(b1?.stats[3]?.pid).not.toBe(pid)
  })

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
    expect(s().code.buffers[s().code.active]).toMatchObject(door)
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
