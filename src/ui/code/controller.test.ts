// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { E } from '../../core/elements'
import { moveBoard, removeStat } from '../../core/ops'
import type { World } from '../../core/model'
import { storeWith, withStat, withTile, worldWithBoards } from '../../state/testUtils'
import type { AppStore } from '../../state/store'
import { CodeEditorController, FLUSH_MS, HUD_OPAQUE_PROGRAM, SEAL_AFTER_BLUR_MS } from './controller'
import { HUD_EDIT_LOCKED } from '../../state/slices/docLock'
import type { CaretInfo, ControllerHooks } from './controller'
import { CodeSession, programCode, withProgramCode } from './session'
import type { CodeProblem } from './problems'
import { LF_GLYPH, textToCode } from './codeText'
import { problemsFor } from './problems'
import { suppressedField } from './cmExtensions'
import { hashString } from '../../state/validation/ids'
import { ignoredLintSuppressions, programOwner } from '../../state/validation/suppressions'

function world(): World {
  let w = worldWithBoards(2)
  w = withTile(w, 1, 10, 5, E.OBJECT, 0x0f)
  w = withStat(w, 1, { x: 10, y: 5, code: '@guard\r#end\r:touch\rHello\r' })
  w = withTile(w, 1, 12, 5, E.OBJECT, 0x0f)
  w = withStat(w, 1, { x: 12, y: 5, code: '@door\r#end\r' })
  return w
}
const guard = { boardIndex: 1, statIndex: 1 }
const door = { boardIndex: 1, statIndex: 2 }

describe('CodeEditorController (§11.11 undo integration)', () => {
  let store: AppStore
  let ctl: CodeEditorController
  let caret: CaretInfo | null
  let notices: string[]
  let problems: CodeProblem[]
  let parent: HTMLElement

  beforeEach(() => {
    vi.useFakeTimers()
    store = storeWith(world())
    caret = null
    notices = []
    problems = []
    parent = document.createElement('div')
    document.body.append(parent)
    const hooks: ControllerHooks = {
      getState: store.getState,
      subscribe: (l) => store.subscribe(l),
      session: new CodeSession(store.getState),
      onCaret: (c) => (caret = c),
      onProblems: (p) => (problems = p),
      onNotice: (t) => notices.push(t),
      onGoTo: () => undefined,
      onPushRefused: () => undefined,
      onWhy: () => undefined,
      onQuickFix: () => undefined,
    }
    ctl = new CodeEditorController(parent, hooks)
    ctl.setBuffer(guard, programCode(store.getState().doc.world, guard), false, 'Program of @guard')
  })

  afterEach(() => {
    ctl.destroy()
    parent.remove()
    vi.useRealTimers()
  })

  it('shows the program without its final CR', () => {
    expect(ctl.text()).toBe('@guard\n#end\n:touch\nHello')
    expect(caret?.lines).toBe(4)
    expect(caret?.bytes).toBe(25)
  })

  it('pushes pending typing synchronously when the editor DOM loses focus (before a board stroke begins)', () => {
    const end = ctl.view.state.doc.length
    ctl.view.dispatch({ changes: { from: end, insert: '!' }, userEvent: 'input.type' })
    expect(programCode(store.getState().doc.world, guard)).toBe('@guard\r#end\r:touch\rHello\r')
    ctl.view.contentDOM.dispatchEvent(new FocusEvent('blur'))
    expect(programCode(store.getState().doc.world, guard)).toBe('@guard\r#end\r:touch\rHello!\r')
    // The stroke that follows seals the program edit as its own entry.
    store.getState().doc.begin('Draw 1 tile', undefined, { boardIndex: 1 })
    store.getState().doc.update((w) => withTile(w, 1, 1, 1, E.SOLID, 0x0e))
    store.getState().doc.commit()
    expect(store.getState().history.past.map((h) => h.label)).toEqual(['Edit program: @guard', 'Draw 1 tile'])
  })

  it('pushes typing after 300 ms into one transaction, sealed after 2 s idle after blur', () => {
    const end = ctl.view.state.doc.length
    ctl.view.dispatch({ changes: { from: end, insert: '!' }, userEvent: 'input.type' })
    expect(programCode(store.getState().doc.world, guard)).toBe('@guard\r#end\r:touch\rHello\r')
    vi.advanceTimersByTime(FLUSH_MS)
    expect(programCode(store.getState().doc.world, guard)).toBe('@guard\r#end\r:touch\rHello!\r')
    ctl.view.dispatch({ changes: { from: end + 1, insert: '!' }, userEvent: 'input.type' })
    vi.advanceTimersByTime(FLUSH_MS)
    expect(store.getState().doc.txn?.label).toBe('Edit program: @guard')
    expect(store.getState().history.past).toHaveLength(0)
    ctl.seal()
    expect(store.getState().history.past.map((h) => h.label)).toEqual(['Edit program: @guard'])
    expect(SEAL_AFTER_BLUR_MS).toBe(2000)
  })

  it('reloads on external changes (global undo reverts the session and resets the editor)', () => {
    const end = ctl.view.state.doc.length
    ctl.view.dispatch({ changes: { from: end, insert: ' there' }, userEvent: 'input.type' })
    ctl.flush()
    ctl.seal()
    store.getState().history.undo()
    ctl.syncExternal(programCode(store.getState().doc.world, guard))
    expect(ctl.text()).toBe('@guard\n#end\n:touch\nHello')
    store.getState().doc.apply('Rename', (w) => withProgramCode(w, guard, '@guard\r#end\r:touch\rBye\r'))
    ctl.syncExternal(programCode(store.getState().doc.world, guard))
    expect(ctl.text()).toBe('@guard\n#end\n:touch\nBye')
  })

  it('switching buffers pushes, seals and restores each buffer', () => {
    ctl.view.dispatch({ changes: { from: 0, insert: "'" }, userEvent: 'input.type' })
    ctl.setBuffer(door, programCode(store.getState().doc.world, door), false, 'Program of @door')
    expect(programCode(store.getState().doc.world, guard).startsWith("'@guard")).toBe(true)
    expect(store.getState().doc.txn).toBeNull()
    expect(ctl.text()).toBe('@door\n#end')
    ctl.setBuffer(guard, programCode(store.getState().doc.world, guard), false, 'Program of @guard')
    expect(ctl.text().startsWith("'@guard")).toBe(true)
  })

  it('converts pasted tabs and LF characters and reports it', () => {
    ctl.view.dispatch({ changes: { from: 0, insert: `a\tb${LF_GLYPH}c` }, userEvent: 'input.paste' })
    expect(ctl.text().startsWith('a b\nc')).toBe(true)
    expect(notices[0]).toMatch(/LF line breaks/)
  })

  it('Tab inserts the starter into an empty program; reveal moves the caret', () => {
    ctl.setText('')
    expect(caret?.empty).toBe(true)
    ctl.reveal({ line: 2 })
    ctl.view.contentDOM.focus()
    ctl.setText('@a\n#end\n:touch\nHi')
    ctl.reveal({ line: 3, col: 2 })
    expect(caret?.line).toBe(3)
    expect(caret?.col).toBe(2)
  })

  it('measures text-window width only on text lines (empty lines included)', () => {
    ctl.setText('@guard\n#end\n\nHello')
    ctl.reveal({ line: 1 })
    expect(caret?.limit).toBeNull()
    ctl.reveal({ line: 2 })
    expect(caret?.limit).toBeNull()
    ctl.reveal({ line: 3 })
    expect(caret).toMatchObject({ measured: 0, limit: 42 })
    ctl.reveal({ line: 4 })
    expect(caret).toMatchObject({ measured: 5, limit: 42 })
  })

  it('read-only programs (opaque boards) are not editable', () => {
    ctl.setBuffer(door, programCode(store.getState().doc.world, door), true, 'Program of @door')
    expect(ctl.readOnly).toBe(true)
    ctl.insertText('x')
    expect(ctl.text()).toBe('@door\n#end')
    expect(problems).toEqual([])
  })

  it('ignore on this line stores a suppression in editor metadata', () => {
    ctl.setText('@guard\n#end\n:touch\n#go i')
    ctl.ignore('L50', 3)
    expect(store.getState().doc.meta.suppressions).toHaveLength(1)
    ctl.unignoreLine(3)
    expect(store.getState().doc.meta.suppressions).toHaveLength(0)
  })

  it("a lint finding ignored in Problems is hidden in the editor; un-ignoring the line brings it back", () => {
    ctl.setText('@guard\n#end\n:touch\n#send nowhere')
    ctl.flush()
    const owner = programOwner(store.getState().doc.world, 1, 1)
    const id = `o|L65|${owner.id}|${hashString('#send nowhere')}`
    const text = ctl.text()
    expect(problemsFor(text, { world: store.getState().doc.world, boardIndex: 1, statIndex: 1 }).some((p) => p.rule === 'L65')).toBe(true)
    store.getState().doc.setMeta((m) => ({ ...m, ignoredDiagnostics: [id] }))
    expect([...ctl.view.state.field(suppressedField)]).toEqual([3])
    const sup = ignoredLintSuppressions(textToCode(text).code, store.getState().doc.meta.ignoredDiagnostics, owner.id)
    expect(problemsFor(text, { world: store.getState().doc.world, boardIndex: 1, statIndex: 1, suppressions: sup }).some((p) => p.rule === 'L65')).toBe(false)
    ctl.unignoreLine(3)
    expect(store.getState().doc.meta.ignoredDiagnostics).toEqual([])
    expect([...ctl.view.state.field(suppressedField)]).toEqual([])
  })

  it('re-lints at once (no keystroke) when a finding is ignored or unignored, here or in Problems (rg-1)', async () => {
    // jsdom has no Range layout; CodeMirror measures on the (faked) animation frame.
    const proto = Range.prototype as unknown as Record<string, unknown>
    const saved = { rects: proto.getClientRects, box: proto.getBoundingClientRect }
    proto.getClientRects = () => []
    proto.getBoundingClientRect = () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 })
    onTestFinished(() => {
      proto.getClientRects = saved.rects
      proto.getBoundingClientRect = saved.box
    })
    ctl.setText('@guard\n#end\n:touch\n#send nowhere')
    ctl.flush()
    await vi.advanceTimersByTimeAsync(1000)
    const hasL65 = (): boolean => problems.some((p) => p.rule === 'L65')
    expect(hasL65()).toBe(true)
    // Problems' Ignore.
    const id = `o|L65|${programOwner(store.getState().doc.world, 1, 1).id}|${hashString('#send nowhere')}`
    store.getState().doc.setMeta((m) => ({ ...m, ignoredDiagnostics: [id] }))
    await vi.advanceTimersByTimeAsync(50)
    expect(hasL65()).toBe(false)
    // Unignore from the store (validation.unignore).
    store.getState().doc.setMeta((m) => ({ ...m, ignoredDiagnostics: [] }))
    await vi.advanceTimersByTimeAsync(50)
    expect(hasL65()).toBe(true)
    // "Ignore on this line" from the Code panel.
    ctl.ignore('L65', 3)
    await vi.advanceTimersByTimeAsync(50)
    expect(hasL65()).toBe(false)
    ctl.unignoreLine(3)
    await vi.advanceTimersByTimeAsync(50)
    expect(hasL65()).toBe(true)
  })

  it('follows its stat when a lower stat is removed, so pending typing lands in the right program', () => {
    ctl.setBuffer(door, programCode(store.getState().doc.world, door), false, 'Program of @door')
    ctl.view.dispatch({ changes: { from: ctl.view.state.doc.length, insert: '\n:x' }, userEvent: 'input.type' })
    store.getState().doc.apply('Erase guard', (w) => {
      const boards = w.boards.slice()
      boards[1] = removeStat(boards[1], 1).board
      return { ...w, boards }
    })
    expect(ctl.buffer).toMatchObject({ boardIndex: 1, statIndex: 1 })
    ctl.flush()
    expect(programCode(store.getState().doc.world, { boardIndex: 1, statIndex: 1 })).toBe('@door\r#end\r:x\r')
  })

  it('follows its board when boards are renumbered with the same count (Boards-tab move), and back on undo (bb-1)', () => {
    store.getState().doc.apply('Add board', (w) => ({ ...w, boards: [...w.boards, { ...w.boards[0], title: 'Third', stats: w.boards[0].stats.slice(0, 1) }] }))
    ctl.view.dispatch({ changes: { from: ctl.view.state.doc.length, insert: '!' }, userEvent: 'input.type' })
    const map = (i: number): number => (i === 1 ? 2 : i === 2 ? 1 : i)
    const ok = store.getState().doc.apply('Move board', (w) => {
      const r = moveBoard(w, 1, 2)
      if (!r.ok) throw new Error(r.error)
      return r.world
    }, { boardMap: map })
    expect(ok).toBe(true)
    expect(ctl.buffer).toMatchObject({ boardIndex: 2, statIndex: 1 })
    ctl.flush()
    // The pending typing lands in @guard (now on board 2), not in board 1's program.
    expect(programCode(store.getState().doc.world, { boardIndex: 2, statIndex: 1 })).toBe('@guard\r#end\r:touch\rHello!\r')
    expect(store.getState().doc.world.boards[1].title).toBe('Third')
    ctl.seal()
    store.getState().history.undo()
    store.getState().history.undo()
    expect(ctl.buffer).toMatchObject({ boardIndex: 1, statIndex: 1 })
  })

  it('"Stop ignoring on this line" knows the ⊘ lines; Ignore and Stop ignoring are refused in a read-only tab (r2-1, r2-3)', () => {
    ctl.setText('@guard\n#end\n:touch\n#send nowhere')
    ctl.flush()
    expect(ctl.isLineIgnored(3)).toBe(false)
    ctl.ignore('L65', 3)
    expect(ctl.isLineIgnored(3)).toBe(true)
    store.setState((st) => ({ files: { ...st.files, lock: 'readonly', currentKey: 'k1' } }))
    const meta = store.getState().doc.meta
    ctl.unignoreLine(3)
    expect(store.getState().doc.meta).toBe(meta)
    expect(store.getState().view.hud).toMatchObject({ kind: 'refusal', text: HUD_EDIT_LOCKED })
    ctl.ignore('L65', 2)
    expect(store.getState().doc.meta).toBe(meta)
    store.setState((st) => ({ files: { ...st.files, lock: 'owner' } }))
    ctl.unignoreLine(3)
    expect(ctl.isLineIgnored(3)).toBe(false)
  })

  it('read-only programs stay focusable; an edit attempt is refused with a HUD (bb-4)', () => {
    store.setState((st) => ({ files: { ...st.files, lock: 'readonly', currentKey: 'k1' } }))
    ctl.setBuffer(door, programCode(store.getState().doc.world, door), true, 'Program of @door')
    expect(ctl.view.contentDOM.getAttribute('contenteditable')).toBe('true')
    expect(ctl.view.contentDOM.getAttribute('aria-readonly')).toBe('true')
    const ev = new InputEvent('beforeinput', { inputType: 'insertText', data: 'z', bubbles: true, cancelable: true })
    ctl.view.contentDOM.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
    expect(store.getState().view.hud).toMatchObject({ kind: 'refusal', text: HUD_EDIT_LOCKED })
    expect(ctl.text()).toBe('@door\n#end')
    // An opaque board (not locked): its own message.
    store.setState((st) => ({ files: { ...st.files, lock: 'owner' } }))
    ctl.insertText('x')
    expect(store.getState().view.hud?.text).toBe(HUD_OPAQUE_PROGRAM)
    expect(ctl.text()).toBe('@door\n#end')
  })

  it('goes to a label in this program (Alt+G)', () => {
    ctl.setText('@guard\n#end\n:touch\n#send open\n#end\n:open\nHi')
    expect(ctl.goToDefinition(ctl.text().indexOf('send open') + 6)).toBe(true)
    expect(caret?.line).toBe(6)
  })

  /** Erase the object at (x, y) of board 1 (one undoable change). */
  const eraseAt = (x: number, y: number): void => {
    expect(
      store.getState().doc.apply('Erase', (w) => {
        const boards = w.boards.slice()
        boards[1] = removeStat(boards[1], boards[1].stats.findIndex((s, i) => i > 0 && s.x === x && s.y === y)).board
        return { ...w, boards }
      }),
    ).toBe(true)
  }

  it('Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z in a parked (read-only) program reach the app history: Undo brings the program back (br-3)', () => {
    // keyCode too: CodeMirror reads Ctrl+Shift+Z ('Z') through the key code's base key, as browsers report it.
    const key = (init: KeyboardEventInit & { keyCode: number }): KeyboardEvent => {
      const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
      ctl.view.contentDOM.dispatchEvent(ev)
      return ev
    }
    const h = () => ({ past: store.getState().history.past.length, future: store.getState().history.future.length })
    // Timeline: erase @guard (1), erase @door (2); then undo the second: @guard's tab is parked, @door is back.
    eraseAt(10, 5)
    eraseAt(12, 5)
    store.getState().history.undo()
    expect(ctl.buffer?.parked).toBe(true)
    expect(ctl.readOnly).toBe(true)
    expect(h()).toEqual({ past: 1, future: 1 })
    expect(key({ key: 'y', keyCode: 89, ctrlKey: true }).defaultPrevented).toBe(true)
    expect(h()).toEqual({ past: 2, future: 0 })
    expect(store.getState().view.hud?.text).toBe('Redid: Erase')
    key({ key: 'z', keyCode: 90, ctrlKey: true })
    expect(h()).toEqual({ past: 1, future: 1 })
    expect(store.getState().view.hud?.text).toBe('Undid: Erase')
    key({ key: 'Z', keyCode: 90, ctrlKey: true, shiftKey: true })
    expect(h()).toEqual({ past: 2, future: 0 })
    key({ key: 'z', keyCode: 90, ctrlKey: true })
    key({ key: 'z', keyCode: 90, ctrlKey: true })
    // @guard is back: the tab with it, editable again; the text is the editor's own.
    expect(h()).toEqual({ past: 0, future: 2 })
    expect(ctl.buffer?.parked).toBeUndefined()
    expect(ctl.readOnly).toBe(false)
    expect(ctl.text()).toBe('@guard\n#end\n:touch\nHello')
    // In an editable program Ctrl+Z is the editor's own undo, never the app's.
    ctl.view.dispatch({ changes: { from: ctl.view.state.doc.length, insert: '!' }, userEvent: 'input.type' })
    key({ key: 'z', keyCode: 90, ctrlKey: true })
    expect(ctl.text()).toBe('@guard\n#end\n:touch\nHello')
    expect(h()).toEqual({ past: 0, future: 2 })
  })

  it('a parked program keeps its ignored and "Ignore on this line" lines hidden (⊘), never shown as warnings (br-5)', async () => {
    // jsdom has no Range layout; CodeMirror measures on the (faked) animation frame.
    const proto = Range.prototype as unknown as Record<string, unknown>
    const saved = { rects: proto.getClientRects, box: proto.getBoundingClientRect }
    proto.getClientRects = () => []
    proto.getBoundingClientRect = () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 })
    onTestFinished(() => {
      proto.getClientRects = saved.rects
      proto.getBoundingClientRect = saved.box
    })
    ctl.setText('@guard\n#send nowhere\n#send elsewhere\n#send away\n#end')
    ctl.flush()
    ctl.seal()
    await vi.advanceTimersByTimeAsync(1000)
    const l65 = (): number[] => problems.filter((p) => p.rule === 'L65').map((p) => p.line)
    const hidden = (): number[] => [...ctl.view.state.field(suppressedField)].sort()
    expect(l65()).toEqual([1, 2, 3])
    // Line 2 ignored in Problems, line 3 with "Ignore on this line"; line 4 stays a warning.
    const owner = programOwner(store.getState().doc.world, 1, 1)
    store.getState().doc.setMeta((m) => ({ ...m, ignoredDiagnostics: [`o|L65|${owner.id}|${hashString('#send nowhere')}`] }))
    ctl.ignore('L65', 2)
    await vi.advanceTimersByTimeAsync(50)
    expect(l65()).toEqual([3])
    expect(hidden()).toEqual([1, 2])
    // @guard leaves the world: the tab parks; its ignores are only parked, so the lines stay ⊘.
    eraseAt(10, 5)
    expect(ctl.buffer?.parked).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(l65()).toEqual([3])
    expect(hidden()).toEqual([1, 2])
    // Unignore the parked line suppression (Problems › Ignored › Unignore): its finding shows again.
    store.getState().doc.setMeta((m) => ({ ...m, suppressions: [] }))
    await vi.advanceTimersByTimeAsync(50)
    expect(l65()).toEqual([2, 3])
    expect(hidden()).toEqual([1])
    // Undo brings @guard back with its Problems ignore.
    store.getState().history.undo()
    await vi.advanceTimersByTimeAsync(1000)
    expect(ctl.buffer?.parked).toBeUndefined()
    expect(l65()).toEqual([2, 3])
    expect(hidden()).toEqual([1])
  })
})
