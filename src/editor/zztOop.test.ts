import { describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { CompletionContext } from '@codemirror/autocomplete'
import type { CompletionResult } from '@codemirror/autocomplete'
import {
  fromByteString,
  toByteString,
  toCmDiagnostic,
  zztOop,
  zztOopCompletionSource,
  zztOopDiagnostics,
  zztOopHighlightField,
  zztOopHighlighting,
  zztOopHoverInfo,
  ZZT_OOP_TOKEN_CLASSES,
} from './zztOop'
import type { ZztOopContextGetter } from './zztOop'
import { demoWorld, boardWith, prog, worldWith } from '../core/oop/testWorld'
import { CP437_TO_UNICODE } from '../core/cp437'

function decorations(state: EditorState): Array<{ from: number; to: number; cls: string }> {
  const out: Array<{ from: number; to: number; cls: string }> = []
  state.field(zztOopHighlightField).between(0, state.doc.length, (from, to, value) => {
    out.push({ from, to, cls: String(value.spec.class) })
  })
  return out
}

function complete(doc: string, pos: number, explicit: boolean, getContext?: ZztOopContextGetter): CompletionResult | null {
  const state = EditorState.create({ doc })
  const result = zztOopCompletionSource(getContext)(new CompletionContext(state, pos, explicit))
  if (result instanceof Promise) throw new Error('unexpected async completion')
  return result
}

describe('text <-> ByteString (CP437, CR as line break)', () => {
  it('round-trips every byte except CR through the editor text, one code unit per byte', () => {
    let bytes = ''
    for (let b = 0; b < 256; b++) if (b !== 0x0d) bytes += String.fromCharCode(b)
    bytes += '\r'
    const text = fromByteString(bytes)
    expect(text.length).toBe(bytes.length)
    expect(text.endsWith('\n')).toBe(true)
    expect(toByteString(text)).toEqual({ code: bytes, unmappable: [] })
  })
  it('round-trips every DEMO.ZZT program', () => {
    for (const board of demoWorld().boards) for (const s of board.stats) expect(toByteString(fromByteString(s.code)).code).toBe(s.code)
  })
  it('shows CP437 glyphs', () => {
    expect(fromByteString('\x02 \xdb\r')).toBe(`${CP437_TO_UNICODE[2]} ${CP437_TO_UNICODE[0xdb]}\n`)
  })
  it('reports characters with no CP437 byte and keeps offsets 1:1', () => {
    const r = toByteString('a\tb😀c♪d')
    expect(r.code).toBe('a?b??c?d')
    expect(r.unmappable).toEqual([
      { char: '\t', from: 1, to: 2 },
      { char: '😀', from: 3, to: 5 },
      { char: '♪', from: 6, to: 7 },
    ])
  })
  it('accepts the cp437 input aliases', () => {
    expect(toByteString('β').code).toBe('\xe1')
  })
})

describe('highlighting (state field)', () => {
  it('decorates tokens with cm-zzt-* classes at document offsets', () => {
    const doc = fromByteString(prog('@obj', '#go n', ':touch', 'Hi'))
    const state = EditorState.create({ doc, extensions: [zztOopHighlighting()] })
    expect(decorations(state)).toEqual([
      { from: 0, to: 4, cls: 'cm-zzt-object-name' },
      { from: 5, to: 6, cls: 'cm-zzt-punctuation' },
      { from: 6, to: 8, cls: 'cm-zzt-command' },
      { from: 9, to: 10, cls: 'cm-zzt-direction' },
      { from: 11, to: 17, cls: 'cm-zzt-label' },
      { from: 18, to: 20, cls: 'cm-zzt-text' },
    ])
  })
  it('updates on document changes', () => {
    const state = EditorState.create({ doc: '#end\n', extensions: [zztOopHighlighting()] })
    const next = state.update({ changes: { from: 0, to: 4, insert: '/n' } }).state
    expect(decorations(next).map((d) => d.cls)).toEqual(['cm-zzt-punctuation', 'cm-zzt-direction'])
  })
  it('has a class for every token kind', () => {
    for (const cls of Object.values(ZZT_OOP_TOKEN_CLASSES)) expect(cls).toMatch(/^cm-zzt-[a-z-]+$/)
  })
})

describe('linting', () => {
  it('maps core diagnostics and severities (style -> info)', () => {
    const state = EditorState.create({ doc: fromByteString(prog('#end', '#foo', ':touch', 'Hello', '')) })
    const diags = zztOopDiagnostics(state)
    expect(diags.find((d) => d.source === 'ZZT-OOP L30')).toMatchObject({ from: 6, to: 9, severity: 'error' })
    expect(diags.find((d) => d.source === 'ZZT-OOP L89')?.severity).toBe('info')
    expect(toCmDiagnostic({ rule: 'L21', severity: 'warning', from: 1, to: 2, line: 0, message: 'm', explanation: 'e' })).toMatchObject({
      severity: 'warning',
      message: 'm\ne',
      markClass: 'cm-zzt-lint-warning',
    })
  })
  it('reports unmappable characters as errors', () => {
    const state = EditorState.create({ doc: 'Hello\tworld\n' })
    expect(zztOopDiagnostics(state)).toEqual([expect.objectContaining({ from: 5, to: 6, severity: 'error', source: 'CP437' })])
  })
  it('uses the board and world context from getContext', () => {
    const code = prog('@me', '#bind nobody')
    const world = worldWith([boardWith([{ code }])])
    const state = EditorState.create({ doc: fromByteString(code) })
    expect(zztOopDiagnostics(state).map((d) => d.source)).not.toContain('ZZT-OOP L62')
    expect(zztOopDiagnostics(state, () => ({ world, boardIndex: 1, statIndex: 1 })).map((d) => d.source)).toContain('ZZT-OOP L62')
  })
  it('honours suppressions passed through the context', () => {
    const state = EditorState.create({ doc: '/n hello\n' })
    expect(zztOopDiagnostics(state).map((d) => d.source)).toContain('ZZT-OOP L21')
    expect(zztOopDiagnostics(state, () => ({ suppressions: [{ rule: 'L21', line: 0 }] }))).toEqual([])
  })
})

describe('completion source', () => {
  it('offers commands after # (explicit and on typing #)', () => {
    const doc = '#\n'
    for (const explicit of [true, false]) {
      const r = complete(doc, 1, explicit)
      expect(r?.from).toBe(1)
      expect(r?.options.map((o) => o.label)).toEqual(expect.arrayContaining(['go', 'send', 'if']))
      expect(r?.options.find((o) => o.label === 'go')).toMatchObject({ type: 'keyword', detail: '#go <direction>' })
    }
  })
  it('replaces the whole word under the cursor', () => {
    const r = complete('#gi gems 1\n', 2, false)
    expect(r).toMatchObject({ from: 1, to: 3 })
  })
  it('offers directions, kinds and counters in their slots', () => {
    expect(complete('#go \n', 4, false)?.options.map((o) => o.label)).toContain('seek')
    expect(complete('#put n \n', 7, true)?.options.map((o) => o.label)).toContain('blinkwall')
    expect(complete('#take \n', 6, false)?.options.map((o) => o.label)).toContain('gems')
  })
  it('stays quiet while typing text or music unless asked', () => {
    expect(complete('Hello\n', 3, false)).toBeNull()
    expect(complete('#play cd\n', 8, false)).toBeNull()
    expect(complete('#play cd\n', 8, true)?.options.map((o) => o.label)).toContain('q')
  })
  it('completes board names and their labels from the context', () => {
    const board = boardWith([{ code: prog('@me', '#end') }, { code: prog('@bob', '#end', ':wave') }])
    const getContext = () => ({ world: worldWith([board]), boardIndex: 1, statIndex: 1 })
    const doc = '@me\n#send bob:\n'
    expect(complete(doc, 13, false, getContext)?.options.map((o) => o.label)).toContain('bob:wave')
    expect(complete('@me\n#bind \n', 10, true, getContext)?.options.map((o) => o.label)).toEqual(['me', 'bob'])
  })
})

describe('hover', () => {
  it('returns help for the token at a document position', () => {
    const state = EditorState.create({ doc: '#walk seek\n' })
    expect(zztOopHoverInfo(state, 2)).toMatchObject({ from: 1, to: 5, title: '#walk <direction>' })
    expect(zztOopHoverInfo(state, 7)?.title).toBe('toward the player')
    expect(zztOopHoverInfo(state, 5)).toBeNull()
  })
})

describe('bundle', () => {
  it('builds an editor state with every extension', () => {
    const state = EditorState.create({ doc: fromByteString(prog('@x', '#go n')), extensions: zztOop({ getContext: () => null }) })
    expect(decorations(state).length).toBeGreaterThan(0)
    expect(zztOop({ lint: false, completion: false, hover: false, highlighting: false })).toEqual([])
  })
})
