import { describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { bindStats, removeStat } from '../../core/ops'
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

  it('never seals a stroke in progress: the code is queued and becomes its own entry after the stroke (st-8)', () => {
    const store = storeWith(world())
    let dragging = true
    const session = new CodeSession(store.getState, { subscribe: (l) => store.subscribe(l), gestureActive: () => dragging })
    const doc = () => store.getState().doc
    doc().begin('Erase 0 tiles', undefined, { boardIndex: 1 })
    const stroke = doc().txn
    doc().update((w) => withTile(w, 1, 1, 1, E.SOLID, 0x0e))
    expect(session.push(guard, "@guard\r#end\r'typed\r")).toBe('ok')
    // The stroke's transaction stays open and untouched by the code.
    expect(doc().txn).toBe(stroke)
    expect(session.pending).toBe(true)
    expect(programCode(doc().world, guard)).toBe('@guard\r#end\r')
    doc().update((w) => withTile(w, 1, 2, 1, E.SOLID, 0x0e))
    doc().update((w) => withTile(w, 1, 3, 1, E.SOLID, 0x0e))
    dragging = false
    doc().relabel('Erase 3 tiles')
    doc().commit()
    expect(session.pending).toBe(false)
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Erase 3 tiles', 'Edit program: @guard'])
    expect(programCode(doc().world, guard)).toBe("@guard\r#end\r'typed\r")
    // Undoing the program edit leaves the stroke; undoing again removes the whole stroke.
    store.getState().history.undo()
    expect(programCode(doc().world, guard)).toBe('@guard\r#end\r')
    expect(doc().world.boards[1].elements[2]).toBe(E.SOLID)
    store.getState().history.undo()
    expect(doc().world.boards[1].elements[0]).not.toBe(E.SOLID)
  })

  it('keeps queued code when the stroke is cancelled, and follows a stat index shift', () => {
    let w = world()
    w = withTile(w, 1, 20, 5, E.OBJECT, 0x0f)
    w = withStat(w, 1, { x: 20, y: 5, code: '@last\r' })
    const store = storeWith(w)
    const last = { boardIndex: 1, statIndex: 4 }
    let dragging = true
    const session = new CodeSession(store.getState, { subscribe: (l) => store.subscribe(l), gestureActive: () => dragging })
    const doc = () => store.getState().doc
    doc().begin('Erase', undefined, { boardIndex: 1 })
    session.push(last, '@last\rmoved\r')
    // The stroke erases stat 1: @last becomes stat 3.
    doc().update((x) => {
      const boards = x.boards.slice()
      boards[1] = removeStat(boards[1], 1).board
      return { ...x, boards }
    })
    dragging = false
    doc().commit()
    expect(programCode(doc().world, { boardIndex: 1, statIndex: 3 })).toBe('@last\rmoved\r')
    // A cancelled stroke: the code is still written.
    dragging = true
    doc().begin('Erase', undefined, { boardIndex: 1 })
    doc().update((x) => withTile(x, 1, 1, 1, E.SOLID, 0x0e))
    session.push({ boardIndex: 1, statIndex: 3 }, '@last\ragain\r')
    dragging = false
    doc().cancel()
    expect(programCode(doc().world, { boardIndex: 1, statIndex: 3 })).toBe('@last\ragain\r')
    expect(doc().world.boards[1].elements[0]).not.toBe(E.SOLID)
  })

  it('queued code follows its program by identity: dropped when the stroke erases it, never written into the stat that takes its place', () => {
    let w = world()
    w = withTile(w, 1, 20, 5, E.OBJECT, 0x0f)
    w = withStat(w, 1, { x: 20, y: 5, code: '@last\r' })
    const store = storeWith(w)
    let dragging = true
    const session = new CodeSession(store.getState, { subscribe: (l) => store.subscribe(l), gestureActive: () => dragging })
    const doc = () => store.getState().doc
    doc().begin('Draw', undefined, { boardIndex: 1 })
    session.push({ boardIndex: 1, statIndex: 4 }, '@last\rtyped\r')
    // The stroke erases @last and puts a new object with the same bytes at its index and cell.
    doc().update((x) => {
      const boards = x.boards.slice()
      const b = removeStat(boards[1], 4).board
      boards[1] = { ...b, stats: [...b.stats, { ...b.stats[1]!, id: undefined, pid: undefined, x: 20, y: 5, code: '@last\r' }] }
      return { ...x, boards }
    })
    dragging = false
    doc().commit()
    expect(programCode(doc().world, { boardIndex: 1, statIndex: 4 })).toBe('@last\r')
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Draw'])
  })

  it('without a subscription, queued code is written by the next push or seal; typing undone drops it', () => {
    const store = storeWith(world())
    let dragging = true
    const session = new CodeSession(store.getState, { gestureActive: () => dragging })
    const doc = () => store.getState().doc
    doc().begin('Draw', undefined, { boardIndex: 1 })
    session.push(guard, '@guard\rX\r')
    expect(session.push(guard, '@guard\r#end\r')).toBe('unchanged')
    expect(session.pending).toBe(false)
    session.push(guard, '@guard\rY\r')
    dragging = false
    doc().commit()
    expect(programCode(doc().world, guard)).toBe('@guard\r#end\r')
    session.seal()
    expect(programCode(doc().world, guard)).toBe('@guard\rY\r')
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Edit program: @guard'])
  })

  it('outside a pointer gesture, a push still seals what is open (a float is committed)', () => {
    const store = storeWith(world())
    const session = new CodeSession(store.getState, { gestureActive: () => false })
    store.getState().doc.begin('Move selection')
    store.getState().doc.update((w) => withTile(w, 1, 1, 1, E.SOLID, 0x0e))
    session.push(guard, '@guard\rZ\r')
    expect(session.open).toBe(true)
    session.seal()
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Move selection', 'Edit program: @guard'])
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
