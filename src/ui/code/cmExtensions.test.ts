import { describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { CompletionContext } from '@codemirror/autocomplete'
import { E } from '../../core/elements'
import { withStat, withTile, worldWithBoards } from '../../state/testUtils'
import { analysisField, convertInputFilter, inputNoticeEffect, lineLengthMarks, overflowRanges, tokenWidgets, zgcCompletionSource } from './cmExtensions'

describe('line-length marks (§11.2 guides)', () => {
  it('marks text past 42 amber and past 50 red; hyperlinks from after ";" at 37; centred at 43', () => {
    expect(overflowRanges('x'.repeat(60), false)).toEqual({ warn: [42, 50], cut: [50, 60], kind: 'plain' })
    expect(overflowRanges('x'.repeat(42), false)).toBeNull()
    expect(overflowRanges(`!a;${'y'.repeat(40)}`, false)).toEqual({ warn: [40, 43], cut: null, kind: 'link' })
    expect(overflowRanges(`$${'c'.repeat(45)}`, false)).toEqual({ warn: [44, 46], cut: null, kind: 'centred' })
    expect(overflowRanges(`#send ${'x'.repeat(60)}`, false)).toBeNull()
    expect(overflowRanges(`@${'x'.repeat(60)}`, true)).toBeNull()
    expect(overflowRanges(`:${'x'.repeat(60)}`, false)).toBeNull()
  })

  const marks = (doc: string): [number, number][] => {
    const state = EditorState.create({ doc, extensions: [lineLengthMarks] })
    const out: [number, number][] = []
    state.field(lineLengthMarks).between(0, state.doc.length, (f, t) => {
      out.push([f, t])
    })
    return out
  }

  it('builds decorations for long text lines only', () => {
    const doc = `@a\n#end\n:touch\nA window line.\n${'t'.repeat(55)}`
    const start = EditorState.create({ doc }).doc.line(5).from
    expect(marks(doc)).toEqual([
      [start + 42, start + 50],
      [start + 50, start + 55],
    ])
  })

  it('gives a line that is the only line of its turn (message bar, 50 characters) no amber part', () => {
    expect(overflowRanges('m'.repeat(48), false, true)).toBeNull()
    expect(marks(`@a\n#end\n:touch\n${'m'.repeat(48)}\n#end`)).toEqual([])
    const long = `@a\n#end\n:touch\n${'m'.repeat(55)}\n#end`
    const start = EditorState.create({ doc: long }).doc.line(4).from
    expect(marks(long)).toEqual([[start + 50, start + 55]])
    // A second line in the same turn makes it a window line again.
    const two = `@a\n#end\n:touch\n${'m'.repeat(48)}\nand more.\n#end`
    const at = EditorState.create({ doc: two }).doc.line(4).from
    expect(marks(two)).toEqual([[at + 42, at + 48]])
  })
})

describe('colour swatches and zapped tags', () => {
  it('adds a widget before colour words and marks zapped labels', () => {
    const state = EditorState.create({ doc: "#put n red lion\n'touch\n#restore touch", extensions: [analysisField, tokenWidgets] })
    const found: number[] = []
    state.field(tokenWidgets).between(0, state.doc.length, (f) => {
      found.push(f)
    })
    expect(found).toContain(7)
    expect(found).toContain(state.doc.line(2).from)
  })
})

describe('typed / pasted input conversion', () => {
  it('converts a pasted tab and reports it', () => {
    const state = EditorState.create({ doc: '', extensions: [convertInputFilter] })
    const tr = state.update({ changes: { from: 0, insert: 'a\tb' }, userEvent: 'input.paste' })
    expect(tr.state.doc.toString()).toBe('a b')
    expect(tr.effects.some((e) => e.is(inputNoticeEffect))).toBe(true)
    const typed = state.update({ changes: { from: 0, insert: 'plain' }, userEvent: 'input.type' })
    expect(typed.state.doc.toString()).toBe('plain')
  })
})

describe('completion shows reference counts (§11.4)', () => {
  it('labels after a send show how often the board sends them', async () => {
    let w = worldWithBoards(2)
    w = withTile(w, 1, 10, 5, E.OBJECT, 0x0f)
    w = withStat(w, 1, { x: 10, y: 5, code: '@guard\r#end\r:open\r#end\r' })
    w = withTile(w, 1, 12, 5, E.OBJECT, 0x0f)
    w = withStat(w, 1, { x: 12, y: 5, code: '@fan\r#send guard:open\r#send guard:open\r' })
    const doc = '@guard\n#end\n:open\n#end\n#send o'
    const state = EditorState.create({ doc })
    const src = zgcCompletionSource(() => ({ world: w, boardIndex: 1, statIndex: 1 }))
    const r = await src(new CompletionContext(state, doc.length, true))
    const open = r?.options.find((o) => o.label.toLowerCase() === 'open')
    expect(open?.detail).toMatch(/×2$/)
  })
})
