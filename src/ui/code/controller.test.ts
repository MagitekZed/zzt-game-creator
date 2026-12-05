// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { E } from '../../core/elements'
import { removeStat } from '../../core/ops'
import type { World } from '../../core/model'
import { storeWith, withStat, withTile, worldWithBoards } from '../../state/testUtils'
import type { AppStore } from '../../state/store'
import { CodeEditorController, FLUSH_MS, SEAL_AFTER_BLUR_MS } from './controller'
import type { CaretInfo, ControllerHooks } from './controller'
import { CodeSession, programCode, withProgramCode } from './session'
import type { CodeProblem } from './problems'
import { LF_GLYPH } from './codeText'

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

  it('follows its stat when a lower stat is removed, so pending typing lands in the right program', () => {
    ctl.setBuffer(door, programCode(store.getState().doc.world, door), false, 'Program of @door')
    ctl.view.dispatch({ changes: { from: ctl.view.state.doc.length, insert: '\n:x' }, userEvent: 'input.type' })
    store.getState().doc.apply('Erase guard', (w) => {
      const boards = w.boards.slice()
      boards[1] = removeStat(boards[1], 1).board
      return { ...w, boards }
    })
    expect(ctl.buffer).toEqual({ boardIndex: 1, statIndex: 1 })
    ctl.flush()
    expect(programCode(store.getState().doc.world, { boardIndex: 1, statIndex: 1 })).toBe('@door\r#end\r:x\r')
  })

  it('goes to a label in this program (Alt+G)', () => {
    ctl.setText('@guard\n#end\n:touch\n#send open\n#end\n:open\nHi')
    expect(ctl.goToDefinition(ctl.text().indexOf('send open') + 6)).toBe(true)
    expect(caret?.line).toBe(6)
  })
})
