/**
 * CodeMirror 6 extensions of the ZZT-OOP editor (UI-SPEC §11.2–§11.8):
 *
 * - program analysis shared by the gutter and decorations (analysisField);
 * - the marker gutter: lint icons, ▶ on #play lines (■ while playing),
 *   ▸ on labels (• for built-in events), ≡ on $ lines, ⊘ on ignored lines;
 * - LF / NUL / tab bytes as atomic chips that keep the exact bytes (§11.2);
 * - conversion of typed or pasted LF, NUL, tab and control characters;
 * - text-window line-length marks (amber past 42 / 37 / 43, none for a message-bar line, red past 50);
 * - an EGA swatch before colour words, a "zapped" tag on zapped labels;
 * - live lint with quick fixes and plain-language cards (§11.5);
 * - hover docs (§11.4), the #play note highlight (§11.8), the 1200 ms
 *   reveal flash and the theme.
 *
 * Syntax colours come from src/editor (zztOopHighlighting, `--zzt-syntax-*`
 * variables mapped to the `--syn-*` tokens by the panel's CSS).
 */

import { RangeSetBuilder, StateEffect, StateField, Transaction, EditorState } from '@codemirror/state'
import type { Extension, Text } from '@codemirror/state'
import { Decoration, EditorView, GutterMarker, MatchDecorator, ViewPlugin, WidgetType, gutter, hoverTooltip } from '@codemirror/view'
import type { DecorationSet, Tooltip, ViewUpdate } from '@codemirror/view'
import { linter, forEachDiagnostic, setDiagnosticsEffect } from '@codemirror/lint'
import type { Diagnostic } from '@codemirror/lint'
import type { OopLintOptions } from '../../core/oop/lint'
import { messageBarLineNumbers } from '../../core/oop/lint'
import { analyzeCode } from '../../core/oop/analyze'
import type { Program } from '../../core/oop/analyze'
import { BUILTIN_LABELS, COLOUR_WORDS, COMMANDS } from '../../core/oop/vocab'
import { oopStringToWord } from '../../core/oop/lexer'
import { zztOopCompletionSource, zztOopHoverInfo } from '../../editor/zztOop'
import { autocompletion } from '@codemirror/autocomplete'
import type { CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import { findReferences } from '../../core/oop/references'
import type { ZztOopContextGetter } from '../../editor/zztOop'
import { CONVERTIBLE_INPUT, LF_GLYPH, NUL_GLYPH, TAB_GLYPH, convertInput } from './codeText'
import type { InputNotice } from './codeText'
import { analysisCode, problemsFor } from './problems'
import type { CodeFix, CodeProblem, ProblemSeverity } from './problems'
import { playLines } from './music'

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

export interface ProgramInfo {
  readonly program: Program
  readonly playLines: ReadonlySet<number>
}

function analyse(doc: Text): ProgramInfo {
  const program = analyzeCode(analysisCode(doc.toString()))
  return { program, playLines: playLines(program) }
}

/** analyzeCode of the document (as it will be stored), recomputed on every change. */
export const analysisField = StateField.define<ProgramInfo>({
  create: (state) => analyse(state.doc),
  update: (v, tr) => (tr.docChanged ? analyse(tr.state.doc) : v),
})

// ---------------------------------------------------------------------------
// Music, flash and suppression state
// ---------------------------------------------------------------------------

export interface MusicView {
  readonly lines: readonly number[]
  readonly note: { readonly from: number; readonly to: number } | null
  readonly dropped: readonly { readonly from: number; readonly to: number }[]
}

export const setMusicEffect = StateEffect.define<MusicView | null>()

const NO_MUSIC: MusicView = { lines: [], note: null, dropped: [] }

const musicMark = Decoration.mark({ class: 'cm-zgc-playing-note' })
const droppedMark = Decoration.mark({ class: 'cm-zgc-dropped', attributes: { title: 'ZZT drops this #play line: the sound queue already holds too many notes this turn (L103).' } })

export const musicField = StateField.define<MusicView>({
  create: () => NO_MUSIC,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setMusicEffect)) return e.value ?? NO_MUSIC
    return tr.docChanged && v !== NO_MUSIC ? NO_MUSIC : v
  },
  provide: (f) =>
    EditorView.decorations.from(f, (m) => {
      const ranges: { from: number; to: number; deco: Decoration }[] = []
      if (m.note && m.note.to > m.note.from) ranges.push({ ...m.note, deco: musicMark })
      for (const d of m.dropped) if (d.to > d.from) ranges.push({ ...d, deco: droppedMark })
      ranges.sort((a, b) => a.from - b.from || a.to - b.to)
      const b = new RangeSetBuilder<Decoration>()
      for (const r of ranges) b.add(r.from, r.to, r.deco)
      return b.finish()
    }),
})

/** Highlight a 0-based line (reference/problem reveal), or clear with null. */
export const flashLineEffect = StateEffect.define<number | null>()
const flashDeco = Decoration.line({ class: 'cm-zgc-flash' })

export const flashField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(v, tr) {
    let out = v.map(tr.changes)
    for (const e of tr.effects) {
      if (!e.is(flashLineEffect)) continue
      if (e.value === null || e.value >= tr.state.doc.lines) out = Decoration.none
      else out = Decoration.set([flashDeco.range(tr.state.doc.line(e.value + 1).from)])
    }
    return out
  },
  provide: (f) => EditorView.decorations.from(f),
})

/** 0-based lines with an "Ignore on this line" suppression (gutter ⊘). */
export const setSuppressedEffect = StateEffect.define<ReadonlySet<number>>()
export const suppressedField = StateField.define<ReadonlySet<number>>({
  create: () => new Set(),
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setSuppressedEffect)) return e.value
    return v
  },
})

// ---------------------------------------------------------------------------
// LF / NUL / tab chips (atomic; the bytes stay until fixed)
// ---------------------------------------------------------------------------

class ChipWidget extends WidgetType {
  constructor(
    readonly kind: 'lf' | 'nul' | 'tab',
    readonly label: string,
    readonly title: string,
  ) {
    super()
  }
  override eq(other: WidgetType): boolean {
    return other instanceof ChipWidget && other.kind === this.kind
  }
  toDOM(): HTMLElement {
    const s = document.createElement('span')
    s.className = `cm-zgc-chip cm-zgc-chip-${this.kind}`
    s.textContent = this.label
    s.title = this.title
    s.setAttribute('aria-label', this.title)
    return s
  }
  override ignoreEvent(): boolean {
    return false
  }
}

const CHIPS: Readonly<Record<string, Decoration>> = {
  [LF_GLYPH]: Decoration.replace({ widget: new ChipWidget('lf', '␊', 'LF byte (10): not a line break in ZZT. Quick fix: Ctrl+.') }),
  [NUL_GLYPH]: Decoration.replace({ widget: new ChipWidget('nul', '␀', 'NUL byte (0): ends the program here. Quick fix: Ctrl+.') }),
  [TAB_GLYPH]: Decoration.replace({ widget: new ChipWidget('tab', '→', 'Tab byte (9): shows as ○ in a text window, and is not a word separator.') }),
}

const chipMatcher = new MatchDecorator({
  regexp: new RegExp(`[${LF_GLYPH}${NUL_GLYPH}${TAB_GLYPH}]`, 'g'),
  decoration: (m) => CHIPS[m[0]] ?? null,
})

export const byteChips: Extension = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = chipMatcher.createDeco(view)
    }
    update(u: ViewUpdate): void {
      this.decorations = chipMatcher.updateDeco(u, this.decorations)
    }
  },
  {
    decorations: (v) => v.decorations,
    provide: (p) => EditorView.atomicRanges.of((view) => view.plugin(p)?.decorations ?? Decoration.none),
  },
)

// ---------------------------------------------------------------------------
// Input conversion
// ---------------------------------------------------------------------------

export const inputNoticeEffect = StateEffect.define<readonly InputNotice[]>()

/** Typed or pasted LF / NUL / tab / control characters are converted (§11.2); an effect reports what changed. */
export const convertInputFilter: Extension = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !(tr.isUserEvent('input') || tr.isUserEvent('paste') || tr.isUserEvent('drop'))) return tr
  let needed = false
  tr.changes.iterChanges((_fa, _ta, _fb, _tb, ins) => {
    if (!needed && CONVERTIBLE_INPUT.test(ins.toString())) needed = true
  })
  if (!needed) return tr
  const notices = new Set<InputNotice>()
  const specs: { from: number; to: number; insert: string }[] = []
  tr.changes.iterChanges((fromA, toA, _fb, _tb, ins) => {
    const r = convertInput(ins.toString())
    r.notices.forEach((n) => notices.add(n))
    specs.push({ from: fromA, to: toA, insert: r.text })
  })
  const changes = tr.startState.changes(specs)
  const event = tr.annotation(Transaction.userEvent)
  return {
    changes,
    selection: { anchor: changes.mapPos(tr.startState.selection.main.head, 1) },
    scrollIntoView: true,
    effects: inputNoticeEffect.of([...notices]),
    ...(event ? { annotations: Transaction.userEvent.of(event) } : {}),
  }
})

// ---------------------------------------------------------------------------
// Line-length marks (§11.2 guides)
// ---------------------------------------------------------------------------

const overWarn = (title: string): Decoration => Decoration.mark({ class: 'cm-zgc-over-warn', attributes: { title } })
const OVER_PLAIN = overWarn('Text windows show 42 characters cleanly; these overwrite the window frame.')
const OVER_LINK = overWarn('Hyperlink text fits 37 characters; these overwrite the window frame.')
const OVER_CENTRED = overWarn('Centred text fits 43 characters; these overwrite the window frame.')
const OVER_CUT = Decoration.mark({ class: 'cm-zgc-over-block', attributes: { title: 'Lines are cut at 50 characters: ZZT never shows these.' } })
const NOT_TEXT = new Set(['@', '#', ':', "'", '/', '?'])

/**
 * [from, to) of the amber and red parts of a line (offsets within the line), or null for non-text lines.
 * `messageBar`: a plain line that is the only line of its turn shows in the message bar, which has
 * room for all 50 characters (L80, messageBarLineNumbers), so it gets no amber part.
 */
export function overflowRanges(
  text: string,
  firstLine: boolean,
  messageBar = false,
): { warn: [number, number] | null; cut: [number, number] | null; kind: 'plain' | 'link' | 'centred' } | null {
  if (text === '') return null
  const c = text[0] ?? ''
  if (NOT_TEXT.has(c) && !(c === '@' && !firstLine)) return null
  if (c === '@') return null
  let start = 0
  let limit = messageBar ? 50 : 42
  let kind: 'plain' | 'link' | 'centred' = 'plain'
  if (c === '!') {
    const semi = text.indexOf(';')
    start = semi < 0 ? 0 : semi + 1
    limit = 37
    kind = 'link'
  } else if (c === '$') {
    start = 1
    limit = 43
    kind = 'centred'
  }
  const warnFrom = start + limit
  const warn: [number, number] | null = text.length > warnFrom && warnFrom < 50 ? [warnFrom, Math.min(50, text.length)] : null
  const cut: [number, number] | null = text.length > 50 ? [50, text.length] : null
  return warn || cut ? { warn, cut, kind } : null
}

function overflowDecorations(doc: Text): DecorationSet {
  const b = new RangeSetBuilder<Decoration>()
  let bar: ReadonlySet<number> | null = null
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n)
    if (line.length <= 37) continue
    let r = overflowRanges(line.text, n === 1)
    if (r?.kind === 'plain' && r.warn) {
      // Only now is the turn analysis worth running (doc line n is program line n - 1).
      bar ??= messageBarLineNumbers(analysisCode(doc.toString()))
      if (bar.has(n - 1)) r = overflowRanges(line.text, n === 1, true)
    }
    if (!r) continue
    if (r.warn) b.add(line.from + r.warn[0], line.from + r.warn[1], r.kind === 'link' ? OVER_LINK : r.kind === 'centred' ? OVER_CENTRED : OVER_PLAIN)
    if (r.cut) b.add(line.from + r.cut[0], line.from + r.cut[1], OVER_CUT)
  }
  return b.finish()
}

export const lineLengthMarks = StateField.define<DecorationSet>({
  create: (s) => overflowDecorations(s.doc),
  update: (v, tr) => (tr.docChanged ? overflowDecorations(tr.state.doc) : v),
  provide: (f) => EditorView.decorations.from(f),
})

// ---------------------------------------------------------------------------
// Colour swatches and zapped tags
// ---------------------------------------------------------------------------

class SwatchWidget extends WidgetType {
  constructor(readonly colour: number) {
    super()
  }
  override eq(o: WidgetType): boolean {
    return o instanceof SwatchWidget && o.colour === this.colour
  }
  toDOM(): HTMLElement {
    const s = document.createElement('span')
    s.className = 'cm-zgc-swatch'
    s.style.background = `var(--ega-${this.colour})`
    s.setAttribute('aria-hidden', 'true')
    return s
  }
}

class TagWidget extends WidgetType {
  constructor(readonly text: string) {
    super()
  }
  override eq(o: WidgetType): boolean {
    return o instanceof TagWidget && o.text === this.text
  }
  toDOM(): HTMLElement {
    const s = document.createElement('span')
    s.className = 'cm-zgc-tag'
    s.textContent = this.text
    s.title = "A zapped label: #zap turned ':' into \"'\". #restore turns it back into a label."
    return s
  }
}

const ZAPPED_TAG = Decoration.widget({ widget: new TagWidget('zapped'), side: 1 })
const ZAPPED_MARK = Decoration.mark({ class: 'cm-zgc-zapped' })

function tokenDecorations(state: EditorState): DecorationSet {
  const { program } = state.field(analysisField)
  const items: { pos: number; to: number; deco: Decoration }[] = []
  const doc = state.doc
  for (const t of program.tokens) {
    if (t.kind !== 'colour' || t.to > doc.length) continue
    const value = COLOUR_WORDS.get(oopStringToWord(doc.sliceString(t.from, t.to)))
    if (value !== undefined) items.push({ pos: t.from, to: t.from, deco: Decoration.widget({ widget: new SwatchWidget(value & 15), side: -1 }) })
  }
  for (const c of program.comments) {
    if (!c.looksLikeLabel || c.name === '' || c.nameTo > doc.length) continue
    items.push({ pos: c.from, to: c.nameTo, deco: ZAPPED_MARK })
    items.push({ pos: c.nameTo, to: c.nameTo, deco: ZAPPED_TAG })
  }
  items.sort((a, b) => a.pos - b.pos || a.to - b.to)
  const b = new RangeSetBuilder<Decoration>()
  for (const i of items) b.add(i.pos, i.to, i.deco)
  return b.finish()
}

export const tokenWidgets = StateField.define<DecorationSet>({
  create: (s) => tokenDecorations(s),
  update: (v, tr) => (tr.docChanged ? tokenDecorations(tr.state) : v),
  provide: (f) => EditorView.decorations.from(f),
})

// ---------------------------------------------------------------------------
// Lint (§11.5)
// ---------------------------------------------------------------------------

/** What the lint extension needs from its host. */
export interface LintHost {
  /** World / board / stat of the program (+ suppressions for this text). */
  context(text: string): OopLintOptions
  isExpert(): boolean
  applyFix(view: EditorView, problem: CodeProblem, fix: CodeFix): void
  why(rule: string): void
}

/** The CodeProblem behind each CodeMirror diagnostic (positions are the diagnostic's, mapped). */
export const problemOf = new WeakMap<Diagnostic, CodeProblem>()

const CM_SEVERITY: Readonly<Record<ProblemSeverity, Diagnostic['severity']>> = { error: 'error', warning: 'warning', style: 'info' }

function lintCard(p: CodeProblem, host: LintHost): HTMLElement {
  const el = document.createElement('div')
  el.className = 'cm-zgc-lint-card'
  const title = document.createElement('div')
  title.className = 'cm-zgc-lint-title'
  title.textContent = p.message
  const label = document.createElement('div')
  label.className = 'cm-zgc-lint-label'
  label.textContent = 'What ZZT does'
  const body = document.createElement('div')
  body.className = 'cm-zgc-lint-body'
  body.textContent = p.explanation
  el.append(title, label, body)
  const foot = document.createElement('div')
  foot.className = 'cm-zgc-lint-foot'
  if (host.isExpert()) {
    const chip = document.createElement('span')
    chip.className = 'cm-zgc-lint-rule'
    chip.textContent = p.rule
    foot.append(chip)
  }
  const why = document.createElement('button')
  why.type = 'button'
  why.className = 'cm-zgc-lint-why'
  why.textContent = 'Why?'
  why.addEventListener('mousedown', (e) => e.preventDefault())
  why.addEventListener('click', () => host.why(p.rule))
  foot.append(why)
  if (p.fixes.length > 0) {
    const hint = document.createElement('span')
    hint.className = 'cm-zgc-lint-hint'
    hint.textContent = 'Ctrl+. quick fix'
    foot.append(hint)
  }
  el.append(foot)
  return el
}

/**
 * Re-lint without a text change: the lint also depends on the world and on the
 * suppressions in doc.meta ("Ignore on this line", Problems' Ignore). The lint
 * plugin only re-runs when a transaction marks it dirty (docChanged or
 * needsRefresh); forceLinting alone is a no-op when nothing is pending, so the
 * host dispatches this effect first.
 */
export const relintEffect = StateEffect.define<null>()

function wantsRelint(u: ViewUpdate): boolean {
  return u.transactions.some((tr) => tr.effects.some((e) => e.is(relintEffect)))
}

/** Live lint, 250 ms after typing (§11.5). */
export function zgcLinter(host: LintHost, delay = 250): Extension {
  return linter(
    (view) => {
      const text = view.state.doc.toString()
      return problemsFor(text, host.context(text)).map((p) => {
        const d: Diagnostic = {
          from: p.from,
          to: p.to,
          severity: CM_SEVERITY[p.severity],
          source: p.rule,
          markClass: `cm-zgc-lint-${p.severity}`,
          message: `${p.message} ${p.explanation}`,
          renderMessage: () => lintCard(p, host),
          actions: p.fixes.map((fix) => ({ name: fix.label, apply: (v: EditorView) => host.applyFix(v, p, fix) })),
        }
        problemOf.set(d, p)
        return d
      })
    },
    { delay, needsRefresh: wantsRelint },
  )
}

/** The current problems with their mapped positions. */
export function currentProblems(state: EditorState): CodeProblem[] {
  const out: CodeProblem[] = []
  forEachDiagnostic(state, (d, from, to) => {
    const p = problemOf.get(d)
    if (p) out.push({ ...p, from, to, line: state.doc.lineAt(Math.min(from, state.doc.length)).number - 1 })
  })
  return out.sort((a, b) => a.from - b.from)
}

export function diagnosticsChanged(u: ViewUpdate): boolean {
  return u.transactions.some((tr) => tr.effects.some((e) => e.is(setDiagnosticsEffect)))
}

// ---------------------------------------------------------------------------
// Marker gutter
// ---------------------------------------------------------------------------

class Marker extends GutterMarker {
  constructor(
    readonly kind: string,
    readonly text: string,
    readonly title: string,
  ) {
    super()
  }
  override eq(o: GutterMarker): boolean {
    return o instanceof Marker && o.kind === this.kind && o.text === this.text && o.title === this.title
  }
  override toDOM(): Node {
    const s = document.createElement('span')
    s.className = `cm-zgc-mark cm-zgc-mark-${this.kind}`
    s.textContent = this.text
    if (this.title) s.title = this.title
    return s
  }
}

const SEVERITY_RANK: Readonly<Record<ProblemSeverity, number>> = { error: 3, warning: 2, style: 1 }
const LINT_MARKERS: Readonly<Record<ProblemSeverity, Marker>> = {
  error: new Marker('error', '✕', 'Error: ZZT will not do what this says. Hover the underline for details.'),
  warning: new Marker('warning', '▲', 'Warning: probably not what you meant.'),
  style: new Marker('style', '◦', 'Style note.'),
}
const PLAY = new Marker('play', '▶', 'Play this #play line (Alt+P)')
const STOP = new Marker('stop', '■', 'Stop the music (Alt+P or Esc)')
const LABEL = new Marker('label', '▸', 'Label')
const EVENT = new Marker('event', '•', 'Built-in event label: ZZT sends it when something happens (touch, shot, bombed, thud, energize).')
const CENTRED = new Marker('centred', '≡', 'Centred text line')
const SUPPRESSED = new Marker('suppressed', '⊘', 'A warning on this line is ignored (Ctrl+. to manage).')

export interface GutterHost {
  playLine(view: EditorView, line: number): void
}

function lintSeverityByLine(state: EditorState): Map<number, ProblemSeverity> {
  const out = new Map<number, ProblemSeverity>()
  forEachDiagnostic(state, (d, from) => {
    const p = problemOf.get(d)
    if (!p) return
    const line = state.doc.lineAt(Math.min(from, state.doc.length)).number - 1
    const cur = out.get(line)
    if (!cur || SEVERITY_RANK[p.severity] > SEVERITY_RANK[cur]) out.set(line, p.severity)
  })
  return out
}

const lintLinesField = StateField.define<Map<number, ProblemSeverity>>({
  create: () => new Map(),
  update(v, tr) {
    if (tr.effects.some((e) => e.is(setDiagnosticsEffect))) return lintSeverityByLine(tr.state)
    return tr.docChanged ? lintSeverityByLine(tr.state) : v
  },
})

export function markerGutter(host: GutterHost): Extension {
  return [
    lintLinesField,
    gutter({
      class: 'cm-zgc-markers',
      lineMarker(view, block) {
        const line = view.state.doc.lineAt(block.from)
        const i = line.number - 1
        const lint = view.state.field(lintLinesField).get(i)
        if (lint) return LINT_MARKERS[lint]
        const info = view.state.field(analysisField)
        if (info.playLines.has(i)) return view.state.field(musicField).lines.includes(i) ? STOP : PLAY
        if (view.state.field(suppressedField).has(i)) return SUPPRESSED
        const first = line.text[0]
        if (first === ':') {
          const name = info.program.labels.find((l) => l.line === i)?.name ?? ''
          return BUILTIN_LABELS.has(name) ? EVENT : LABEL
        }
        if (first === '$') return CENTRED
        return null
      },
      lineMarkerChange: (u) =>
        u.docChanged ||
        u.transactions.some((tr) => tr.effects.some((e) => e.is(setDiagnosticsEffect) || e.is(setMusicEffect) || e.is(setSuppressedEffect))),
      initialSpacer: () => PLAY,
      domEventHandlers: {
        mousedown(view, block, event) {
          const line = view.state.doc.lineAt(block.from).number - 1
          if (!view.state.field(analysisField).playLines.has(line)) return false
          event.preventDefault()
          host.playLine(view, line)
          return true
        },
      },
    }),
  ]
}

// ---------------------------------------------------------------------------
// Hover docs (§11.4)
// ---------------------------------------------------------------------------

const END_TURN_TEXT: Readonly<Record<'always' | 'maybe' | 'never', string>> = { always: 'Ends turn: yes', maybe: 'Ends turn: sometimes', never: 'Ends turn: no' }

export function hoverDocs(getContext: ZztOopContextGetter): Extension {
  return hoverTooltip(
    (view, pos, side): Tooltip | null => {
      const p = side < 0 && pos > 0 ? pos - 1 : pos
      const info = zztOopHoverInfo(view.state, p, getContext)
      if (!info) return null
      const tok = view.state.field(analysisField).program.tokens.find((t) => t.from <= p && p < t.to)
      const word = tok?.kind === 'command' ? view.state.doc.sliceString(tok.from, tok.to).toUpperCase() : ''
      const cmd = COMMANDS.get(word)
      return {
        pos: info.from,
        end: info.to,
        above: true,
        create: () => {
          const dom = document.createElement('div')
          dom.className = 'cm-zgc-hover'
          const title = document.createElement('div')
          title.className = 'cm-zgc-hover-title'
          title.textContent = info.title
          const body = document.createElement('div')
          body.className = 'cm-zgc-hover-body'
          body.textContent = info.doc
          dom.append(title, body)
          if (cmd) {
            const meta = document.createElement('div')
            meta.className = 'cm-zgc-hover-meta'
            meta.textContent = `${END_TURN_TEXT[cmd.endsTurn]} · F1: help on #${cmd.word}`
            dom.append(meta)
          }
          return { dom }
        },
      }
    },
    { hoverTime: 400 },
  )
}

// ---------------------------------------------------------------------------
// Completion with reference counts (§11.4)
// ---------------------------------------------------------------------------

/** How many sends / hyperlinks / #zap … on the board use a label, and how many target an object name. */
function referenceCounts(ctx: OopLintOptions | null | undefined): { labels: Map<string, number>; names: Map<string, number> } {
  const labels = new Map<string, number>()
  const names = new Map<string, number>()
  if (!ctx?.world || ctx.boardIndex === undefined || !ctx.world.boards[ctx.boardIndex]) return { labels, names }
  const refs = findReferences(ctx.world, ctx.boardIndex)
  const seen = new Set<string>()
  for (const s of refs.sites) {
    const key = `${s.codeOwner}:${s.from}`
    if (seen.has(key)) continue
    seen.add(key)
    if (s.kind === 'bind') names.set(s.word.toUpperCase(), (names.get(s.word.toUpperCase()) ?? 0) + 1)
    else {
      const l = s.label.toUpperCase()
      labels.set(l, (labels.get(l) ?? 0) + 1)
      if (s.target !== null) names.set(s.target.toUpperCase(), (names.get(s.target.toUpperCase()) ?? 0) + 1)
    }
  }
  return { labels, names }
}

/** ZZT-OOP completion (src/editor) whose label and target items show how often they are referenced on the board. */
export function zgcCompletionSource(getContext: ZztOopContextGetter): (context: CompletionContext) => Promise<CompletionResult | null> {
  const base = zztOopCompletionSource(getContext)
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    const r = await base(context)
    if (!r) return null
    if (!r.options.some((o) => o.type === 'function' || o.type === 'namespace')) return r
    const counts = referenceCounts(getContext())
    return {
      ...r,
      options: r.options.map((o) => {
        const word = o.label.replace(/^[:@!#]/, '').split(':').pop()?.toUpperCase() ?? ''
        const n = o.type === 'function' ? counts.labels.get(word) : o.type === 'namespace' ? counts.names.get(word) : undefined
        return n ? { ...o, detail: `${o.detail ?? ''} · ×${n}` } : o
      }),
    }
  }
}

export function zgcCompletion(getContext: ZztOopContextGetter): Extension {
  return autocompletion({ override: [zgcCompletionSource(getContext)], activateOnTyping: true })
}

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------

export const zgcTheme: Extension = EditorView.theme(
  {
    '&': { height: '100%', backgroundColor: 'var(--bg-code)', color: 'var(--syn-text)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: 'inherit', fontSize: 'inherit', lineHeight: 'inherit', overflow: 'auto' },
    '.cm-content': {
      caretColor: 'var(--code-caret)',
      padding: '4px 0 24px',
      // Text-window guides: dashed amber after column 42, solid red after column 50 (§11.2).
      backgroundImage:
        'repeating-linear-gradient(to bottom, var(--code-guide-warn) 0 4px, transparent 4px 8px), linear-gradient(var(--code-guide-block), var(--code-guide-block))',
      backgroundSize: '1px 8px, 1px 100%',
      backgroundRepeat: 'repeat-y, repeat-y',
      backgroundPosition: 'calc(6px + 42ch) 0, calc(6px + 50ch) 0',
    },
    '.cm-line': { padding: '0 6px' },
    '.cm-cursor, .cm-dropCursor': { borderLeft: '2px solid var(--code-caret)' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--code-selection)' },
    '.cm-activeLine': { backgroundColor: 'var(--code-active-line)' },
    '.cm-gutters': { backgroundColor: 'var(--bg-code)', color: 'var(--text-3)', border: 'none', borderRight: '1px solid var(--border-subtle)' },
    '.cm-lineNumbers .cm-gutterElement': { font: 'var(--t-caption)', fontWeight: '400', fontSize: '11px', minWidth: '32px', padding: '0 4px 0 2px', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', fontVariantNumeric: 'tabular-nums' },
    '.cm-activeLineGutter': { backgroundColor: 'var(--code-active-line)', color: 'var(--text-2)' },
    '.cm-zgc-markers .cm-gutterElement': { width: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center', font: '400 11px/1 var(--font-ui)', cursor: 'default' },
    '.cm-zgc-mark-error': { color: 'var(--error)' },
    '.cm-zgc-mark-warning': { color: 'var(--warn)' },
    '.cm-zgc-mark-style': { color: 'var(--style)' },
    '.cm-zgc-mark-play, .cm-zgc-mark-stop': { color: 'var(--syn-kind)', cursor: 'pointer' },
    '.cm-zgc-mark-label': { color: 'var(--syn-label)' },
    '.cm-zgc-mark-event': { color: 'var(--syn-label)', fontSize: '14px' },
    '.cm-zgc-mark-centred': { color: 'var(--text-3)' },
    '.cm-zgc-mark-suppressed': { color: 'var(--text-disabled)' },
    '.cm-zgc-chip': {
      display: 'inline-block',
      padding: '0 1px',
      borderRadius: 'var(--radius-xs)',
      font: '600 11px/16px var(--font-ui)',
      verticalAlign: 'top',
      margin: '2px 0',
    },
    '.cm-zgc-chip-lf, .cm-zgc-chip-nul': { color: 'var(--block)', backgroundColor: 'var(--block-bg)', boxShadow: 'inset 0 0 0 1px var(--block)' },
    '.cm-zgc-chip-tab': { color: 'var(--text-3)' },
    '.cm-zgc-over-warn': { backgroundColor: 'var(--code-overflow-warn-bg)' },
    '.cm-zgc-over-block': { backgroundColor: 'var(--code-overflow-block-bg)', textDecoration: 'line-through' },
    '.cm-zgc-swatch': { display: 'inline-block', width: '8px', height: '8px', marginRight: '2px', verticalAlign: 'middle', boxShadow: '0 0 0 1px var(--border-strong)' },
    '.cm-zgc-zapped': { textDecoration: 'underline dotted color-mix(in srgb, var(--syn-label) 40%, transparent)' },
    '.cm-zgc-tag': { font: '600 9px/12px var(--font-ui)', color: 'var(--text-3)', marginLeft: '4px', textTransform: 'uppercase', letterSpacing: 'var(--tracking-caps)', verticalAlign: 'top' },
    '.cm-zgc-playing-note': { backgroundColor: 'var(--accent-subtle)' },
    '.cm-zgc-dropped': { textDecoration: 'line-through', opacity: '0.6' },
    '.cm-zgc-flash': { backgroundColor: 'var(--accent-subtle)', transition: 'background-color var(--dur-4) var(--ease-out)' },
    '.cm-zgc-lint-error': { textDecoration: 'underline wavy var(--error) 1px', textUnderlineOffset: '3px', textDecorationThickness: '2px' },
    '.cm-zgc-lint-warning': { textDecoration: 'underline wavy var(--warn) 1px', textUnderlineOffset: '3px' },
    '.cm-zgc-lint-style': { textDecoration: 'underline dotted var(--style) 1px', textUnderlineOffset: '3px' },
    '.cm-lintRange-error, .cm-lintRange-warning, .cm-lintRange-info': { backgroundImage: 'none' },
    '.cm-tooltip': { backgroundColor: 'var(--bg-raised)', color: 'var(--text-1)', border: 'none', borderRadius: 'var(--radius-md)', boxShadow: 'var(--e2)', font: 'var(--t-body)' },
    '.cm-tooltip-lint': { maxWidth: '360px', padding: '0' },
    '.cm-diagnostic': { padding: '8px 12px', borderLeft: '3px solid var(--border-strong)' },
    '.cm-diagnostic-error': { borderLeftColor: 'var(--error)' },
    '.cm-diagnostic-warning': { borderLeftColor: 'var(--warn)' },
    '.cm-diagnostic-info': { borderLeftColor: 'var(--style)' },
    '.cm-diagnosticAction': { font: 'var(--t-label)', backgroundColor: 'var(--bg-hover)', color: 'var(--text-1)', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius-xs)', padding: '2px 8px', marginTop: '6px', marginRight: '6px', cursor: 'pointer' },
    '.cm-diagnosticSource': { display: 'none' },
    '.cm-zgc-lint-title': { font: 'var(--t-strong)', marginBottom: '6px' },
    '.cm-zgc-lint-label': { font: 'var(--t-overline)', textTransform: 'uppercase', letterSpacing: 'var(--tracking-caps)', color: 'var(--text-3)' },
    '.cm-zgc-lint-body': { color: 'var(--text-2)', marginBottom: '6px' },
    '.cm-zgc-lint-foot': { display: 'flex', alignItems: 'center', gap: '8px' },
    '.cm-zgc-lint-rule': { font: 'var(--t-mono)', fontSize: '11px', color: 'var(--text-3)', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius-pill)', padding: '0 6px' },
    '.cm-zgc-lint-why': { font: 'var(--t-label)', color: 'var(--accent)', background: 'none', border: 'none', padding: '0', cursor: 'pointer', textDecoration: 'underline' },
    '.cm-zgc-lint-hint': { font: 'var(--t-caption)', color: 'var(--text-3)', marginLeft: 'auto' },
    '.cm-zgc-hover': { maxWidth: '320px', padding: '8px 12px' },
    '.cm-zgc-hover-title': { font: 'var(--t-mono)', color: 'var(--text-1)', fontWeight: '600', marginBottom: '4px' },
    '.cm-zgc-hover-body': { color: 'var(--text-2)' },
    '.cm-zgc-hover-meta': { color: 'var(--text-3)', font: 'var(--t-caption)', marginTop: '6px' },
    '.cm-tooltip-autocomplete': { width: '280px' },
    '.cm-tooltip-autocomplete > ul': { maxHeight: '192px', fontFamily: 'var(--font-dos)' },
    '.cm-tooltip-autocomplete > ul > li': { lineHeight: '24px', padding: '0 8px' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--bg-active)', color: 'var(--text-1)' },
    '.cm-completionDetail': { font: 'var(--t-caption)', color: 'var(--text-3)', fontStyle: 'normal', marginLeft: '8px', float: 'right' },
    '.cm-completionInfo': { backgroundColor: 'var(--bg-raised)', color: 'var(--text-2)', font: 'var(--t-caption)', maxWidth: '280px', padding: '6px 8px' },
    '.cm-panels': { backgroundColor: 'var(--bg-raised)', color: 'var(--text-1)', borderColor: 'var(--border-subtle)' },
    '.cm-panel.cm-search': { font: 'var(--t-label)', padding: '6px 8px' },
    '.cm-panel.cm-search input, .cm-panel.cm-search button': { font: 'var(--t-label)' },
    '.cm-textfield': { backgroundColor: 'var(--bg-input)', color: 'var(--text-1)', border: '1px solid var(--border-input)', borderRadius: 'var(--radius-sm)' },
    '.cm-button': { backgroundImage: 'none', backgroundColor: 'var(--bg-hover)', color: 'var(--text-1)', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius-sm)' },
    '.cm-searchMatch': { backgroundColor: 'rgba(245, 184, 61, 0.25)' },
    '.cm-searchMatch-selected': { backgroundColor: 'rgba(245, 184, 61, 0.45)' },
    '.cm-placeholder': { color: 'var(--text-disabled)', whiteSpace: 'pre', fontStyle: 'normal' },
    // Syntax: weights per §11.3 (the src/editor base theme sets colours from --zzt-syntax-*).
    '.cm-zzt-command, .cm-zzt-keyword': { fontWeight: '400' },
    '.cm-zzt-object-name, .cm-zzt-label, .cm-zzt-centered-text': { fontWeight: '600' },
    '.cm-zzt-hyperlink-label': { textDecoration: 'underline' },
    '.cm-zzt-error': { textDecoration: 'none' },
  },
  { dark: true },
)
