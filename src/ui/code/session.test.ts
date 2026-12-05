import { describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { bindStats } from '../../core/ops'
import type { World } from '../../core/model'
import { storeWith, withStat, withTile, worldWithBoards } from '../../state/testUtils'
import { CodeSession, programCode, programDisplayName, sessionLabel, withProgramCode } from './session'
import { codeByteLength, codeToText, convertInput, hasFinalCr, noticeText, textToCode } from './codeText'

function world(): World {
  let w = worldWithBoards(2)
  w = withTile(w, 1, 10, 5, E.OBJECT, 0x0f)
  w = withStat(w, 1, { x: 10, y: 5, code: '@guard\r#end\r' })
  w = withTile(w, 1, 12, 5, E.OBJECT, 0x0f)
  w = withStat(w, 1, { x: 12, y: 5, code: '' })
  w = withTile(w, 1, 14, 5, E.SCROLL, 0x0f)
  w = withStat(w, 1, { x: 14, y: 5, code: 'Hi\r' })
  return w
}
const guard = { boardIndex: 1, statIndex: 1 }

describe('codeText: bytes ↔ editor text', () => {
  it('hides the final CR and adds it back', () => {
    expect(codeToText('@a\r#end\r')).toBe('@a\n#end')
    expect(textToCode('@a\n#end').code).toBe('@a\r#end\r')
    expect(textToCode('').code).toBe('')
    expect(codeToText('')).toBe('')
    expect(codeToText('a\r\r')).toBe('a\n')
    expect(textToCode('a\n').code).toBe('a\r\r')
    expect(codeToText('no final cr')).toBe('no final cr')
    expect(hasFinalCr('x')).toBe(false)
    expect(hasFinalCr('x\r')).toBe(true)
  })

  it('round-trips every byte with offsets 1:1', () => {
    let code = ''
    for (let b = 0; b < 256; b++) if (b !== 13) code += String.fromCharCode(b)
    code += '\r'
    const text = codeToText(code)
    expect(text.length).toBe(code.length - 1)
    expect(textToCode(text).code).toBe(code)
    expect(codeByteLength(text)).toBe(code.length)
  })

  it('converts typed or pasted LF, NUL, tab and control characters', () => {
    expect(convertInput('a\tb')).toEqual({ text: 'a b', notices: ['tab'] })
    expect(convertInput('a◙b')).toEqual({ text: 'a\nb', notices: ['lf'] })
    expect(convertInput('a\u0000b␀c')).toEqual({ text: 'abc', notices: ['nul'] })
    expect(convertInput('\u0001')).toEqual({ text: '☺', notices: ['control'] })
    expect(convertInput('plain\ntext')).toEqual({ text: 'plain\ntext', notices: [] })
    expect(noticeText(['tab'])).toMatch(/^Tabs became spaces/)
  })
})

describe('session: editor changes become one undoable transaction (§11.11)', () => {
  it('pushes into one open transaction and seals to one history entry', () => {
    const store = storeWith(world())
    const session = new CodeSession(store.getState)
    expect(session.push(guard, '@guard\r#end\r:touch\r')).toBe('ok')
    expect(session.open).toBe(true)
    expect(session.push(guard, '@guard\r#end\r:touch\rHi\r')).toBe('ok')
    expect(store.getState().history.past).toHaveLength(0)
    expect(programCode(store.getState().doc.world, guard)).toBe('@guard\r#end\r:touch\rHi\r')
    session.seal()
    expect(session.open).toBe(false)
    const past = store.getState().history.past
    expect(past).toHaveLength(1)
    expect(past[0]?.label).toBe('Edit program: @guard')
    // Undo reverts the whole session.
    store.getState().history.undo()
    expect(programCode(store.getState().doc.world, guard)).toBe('@guard\r#end\r')
  })

  it('another document change seals the session; the next push starts a new one', () => {
    const store = storeWith(world())
    const session = new CodeSession(store.getState)
    session.push(guard, '@guard\r')
    store.getState().doc.apply('Other', (w) => withTile(w, 1, 1, 1, E.SOLID, 0x0e))
    expect(session.open).toBe(false)
    session.push(guard, '@guard\rX\r')
    expect(session.open).toBe(true)
    session.seal()
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Edit program: @guard', 'Other', 'Edit program: @guard'])
  })

  it('refuses programs over 32,767 bytes and missing stats; unchanged code is a no-op', () => {
    const store = storeWith(world())
    const session = new CodeSession(store.getState)
    expect(session.push(guard, 'x'.repeat(40000))).toBe('too-long')
    expect(session.push({ boardIndex: 1, statIndex: 9 }, 'x')).toBe('missing')
    expect(session.push(guard, '@guard\r#end\r')).toBe('unchanged')
    expect(store.getState().doc.txn).toBeNull()
  })

  it('bound stats edit the shared code', () => {
    const w0 = world()
    const boards = w0.boards.slice()
    boards[1] = bindStats(boards[1], 2, 1)
    const store = storeWith({ ...w0, boards })
    const session = new CodeSession(store.getState)
    session.push({ boardIndex: 1, statIndex: 2 }, '@guard\rshared\r')
    session.seal()
    const w = store.getState().doc.world
    expect(programCode(w, guard)).toBe('@guard\rshared\r')
    expect(programCode(w, { boardIndex: 1, statIndex: 2 })).toBe('@guard\rshared\r')
  })

  it('folds into an open placement prompt instead of sealing it', () => {
    const store = storeWith(world())
    store.getState().doc.begin('Place object')
    store.getState().doc.update((w) => w)
    store.setState((s) => ({ editor: { ...s.editor, placementPrompt: { ref: { boardIndex: 1, x: 12, y: 5 }, element: E.OBJECT, fields: ['code'], step: 0 } } }))
    const txn = store.getState().doc.txn
    const session = new CodeSession(store.getState)
    session.push({ boardIndex: 1, statIndex: 2 }, '@new\r')
    expect(store.getState().doc.txn).toBe(txn)
    expect(programCode(store.getState().doc.world, { boardIndex: 1, statIndex: 2 })).toBe('@new\r')
  })

  it('names programs', () => {
    const w = world()
    expect(programDisplayName(w.boards[1], 1)).toBe('@guard')
    expect(programDisplayName(w.boards[1], 2)).toBe('Object at (12, 5)')
    expect(programDisplayName(w.boards[1], 3)).toBe('Scroll at (14, 5)')
    expect(sessionLabel(w, { boardIndex: 1, statIndex: 3 })).toBe('Edit program: Scroll at (14, 5)')
    expect(withProgramCode(w, guard, '@guard\r#end\r')).toBe(w)
  })
})
