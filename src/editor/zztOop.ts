/**
 * CodeMirror 6 support for ZZT-OOP (docs/DESIGN.md §3.10, §3.12).
 *
 * The editor document is the program decoded with
 * `bstrToUnicode(code, { crAsNewline: true })`: every CP437 byte becomes one
 * UTF-16 code unit and each CR becomes '\n', so document offsets and program
 * byte offsets are identical. All analysis is done by src/core/oop on the
 * re-encoded bytes; this module only maps results to CodeMirror.
 *
 * Styling uses CSS classes (`cm-zzt-<token>`) whose default colours read CSS
 * custom properties (`--zzt-syntax-<token>`), so the UI can theme them.
 */

import { RangeSetBuilder, StateField } from '@codemirror/state'
import type { EditorState, Extension } from '@codemirror/state'
import { Decoration, EditorView, hoverTooltip } from '@codemirror/view'
import type { DecorationSet, Tooltip } from '@codemirror/view'
import { linter } from '@codemirror/lint'
import type { Diagnostic, LintSource } from '@codemirror/lint'
import { autocompletion } from '@codemirror/autocomplete'
import type { Completion, CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete'
import type { ByteString } from '../core/model'
import { bstrToUnicode, unicodeCharToCp437 } from '../core/cp437'
import { analyzeCode } from '../core/oop/analyze'
import type { OopTokenKind } from '../core/oop/analyze'
import { lintCode } from '../core/oop/lint'
import type { OopDiagnostic, OopLintOptions } from '../core/oop/lint'
import { completeAt } from '../core/oop/complete'
import type { OopCompletionItem } from '../core/oop/complete'
import { hoverAt } from '../core/oop/hover'
import type { OopHover } from '../core/oop/hover'

// ---------------------------------------------------------------------------
// Text <-> ByteString
// ---------------------------------------------------------------------------

/** A character of the editor text that has no CP437 byte. */
export interface UnmappableChar {
  /** The character (a surrogate pair counts as one character). */
  readonly char: string
  /** Offsets in the text (UTF-16 code units). */
  readonly from: number
  readonly to: number
}

export interface ToByteStringResult {
  /** The program bytes. Unmappable characters are stored as '?' (one per UTF-16 code unit). */
  readonly code: ByteString
  readonly unmappable: readonly UnmappableChar[]
}

/** The editor text for a program: CP437 glyphs, CR shown as a line break (offsets map 1:1). */
export function fromByteString(code: ByteString): string {
  return bstrToUnicode(code, { crAsNewline: true })
}

/**
 * Encodes editor text back to program bytes: '\n' (and a lone '\r') become
 * CR, every other character its CP437 byte (graphic table plus the input
 * aliases of cp437.ts). The mapping is one byte per UTF-16 code unit, so
 * offsets in the result equal offsets in the text; characters with no byte
 * (tab, control characters, '♪' which is CR's glyph, characters outside
 * CP437) are reported and stored as '?'. CodeMirror documents never contain
 * '\r'; for other text, normalise line breaks first.
 */
export function toByteString(text: string): ToByteStringResult {
  const unmappable: UnmappableChar[] = []
  let code = ''
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i)
    if (unit === 0x0a || unit === 0x0d) {
      code += '\r'
      continue
    }
    const isHigh = unit >= 0xd800 && unit <= 0xdbff && i + 1 < text.length
    const ch = isHigh ? text.slice(i, i + 2) : text[i] ?? ''
    const b = ch === '♪' ? undefined : unicodeCharToCp437(ch)
    if (b === undefined) {
      unmappable.push({ char: ch, from: i, to: i + ch.length })
      code += '?'.repeat(ch.length)
      i += ch.length - 1
      continue
    }
    code += String.fromCharCode(b)
  }
  return { code, unmappable }
}

// ---------------------------------------------------------------------------
// Highlighting
// ---------------------------------------------------------------------------

/** CSS class for each token kind (`cm-zzt-…`). */
export const ZZT_OOP_TOKEN_CLASSES: Readonly<Record<OopTokenKind, string>> = {
  command: 'cm-zzt-command',
  keyword: 'cm-zzt-keyword',
  label: 'cm-zzt-label',
  zappedLabel: 'cm-zzt-zapped-label',
  comment: 'cm-zzt-comment',
  objectName: 'cm-zzt-object-name',
  direction: 'cm-zzt-direction',
  condition: 'cm-zzt-condition',
  kind: 'cm-zzt-kind',
  colour: 'cm-zzt-colour',
  counter: 'cm-zzt-counter',
  number: 'cm-zzt-number',
  flag: 'cm-zzt-flag',
  target: 'cm-zzt-target',
  labelRef: 'cm-zzt-label-ref',
  text: 'cm-zzt-text',
  centeredText: 'cm-zzt-centered-text',
  hyperlink: 'cm-zzt-hyperlink',
  hyperlinkLabel: 'cm-zzt-hyperlink-label',
  hyperlinkText: 'cm-zzt-hyperlink-text',
  musicNote: 'cm-zzt-music-note',
  musicRest: 'cm-zzt-music-rest',
  musicDrum: 'cm-zzt-music-drum',
  musicDuration: 'cm-zzt-music-duration',
  musicOctave: 'cm-zzt-music-octave',
  musicIgnored: 'cm-zzt-music-ignored',
  punctuation: 'cm-zzt-punctuation',
  ignored: 'cm-zzt-ignored',
  error: 'cm-zzt-error',
}

const MARKS: Readonly<Record<OopTokenKind, Decoration>> = Object.fromEntries(
  Object.entries(ZZT_OOP_TOKEN_CLASSES).map(([kind, cls]) => [kind, Decoration.mark({ class: cls })]),
) as Record<OopTokenKind, Decoration>

/** Syntax decorations for a document text. */
export function zztOopDecorations(text: string): DecorationSet {
  const { code } = toByteString(text)
  const builder = new RangeSetBuilder<Decoration>()
  for (const t of analyzeCode(code).tokens) builder.add(t.from, t.to, MARKS[t.kind])
  return builder.finish()
}

/** The token decorations as a state field (state-level, so it is testable without a view). */
export const zztOopHighlightField = StateField.define<DecorationSet>({
  create: (state) => zztOopDecorations(state.doc.toString()),
  update: (deco, tr) => (tr.docChanged ? zztOopDecorations(tr.state.doc.toString()) : deco),
  provide: (field) => EditorView.decorations.from(field),
})

/** Highlighting from analyzeCode (classes `cm-zzt-*`). */
export function zztOopHighlighting(): Extension {
  return zztOopHighlightField
}

const syntax = (name: string, fallback: string, extra: Record<string, string> = {}): Record<string, string> => ({
  color: `var(--zzt-syntax-${name}, ${fallback})`,
  ...extra,
})

/**
 * Default colours (EGA-flavoured) for the token classes. Every colour is a
 * CSS custom property with a fallback, e.g. `--zzt-syntax-command`.
 */
export const zztOopTheme: Extension = EditorView.baseTheme({
  '.cm-zzt-command': syntax('command', '#55ffff', { fontWeight: 'bold' }),
  '.cm-zzt-keyword': syntax('keyword', '#55ffff'),
  '.cm-zzt-label': syntax('label', '#ffff55', { fontWeight: 'bold' }),
  '.cm-zzt-zapped-label': syntax('zapped-label', '#aa5500', { fontStyle: 'italic' }),
  '.cm-zzt-comment': syntax('comment', '#808080', { fontStyle: 'italic' }),
  '.cm-zzt-object-name': syntax('object-name', '#ff55ff', { fontWeight: 'bold' }),
  '.cm-zzt-direction': syntax('direction', '#55ff55'),
  '.cm-zzt-condition': syntax('condition', '#55ffff'),
  '.cm-zzt-kind': syntax('kind', '#ff5555'),
  '.cm-zzt-colour': syntax('colour', '#ff55ff'),
  '.cm-zzt-counter': syntax('counter', '#ffff55'),
  '.cm-zzt-number': syntax('number', '#ffaa55'),
  '.cm-zzt-flag': syntax('flag', '#55aaff'),
  '.cm-zzt-target': syntax('target', '#ff55ff'),
  '.cm-zzt-label-ref': syntax('label-ref', '#ffff55'),
  '.cm-zzt-text': syntax('text', 'inherit'),
  '.cm-zzt-centered-text': syntax('centered-text', '#ffffff', { fontWeight: 'bold' }),
  '.cm-zzt-hyperlink': syntax('hyperlink', '#ff55ff'),
  '.cm-zzt-hyperlink-label': syntax('hyperlink-label', '#ffff55'),
  '.cm-zzt-hyperlink-text': syntax('hyperlink-text', '#ffffff'),
  '.cm-zzt-music-note': syntax('music-note', '#55ff55'),
  '.cm-zzt-music-rest': syntax('music-rest', '#aaaaaa'),
  '.cm-zzt-music-drum': syntax('music-drum', '#ffaa55'),
  '.cm-zzt-music-duration': syntax('music-duration', '#55ffff'),
  '.cm-zzt-music-octave': syntax('music-octave', '#ff55ff'),
  '.cm-zzt-music-ignored': syntax('music-ignored', '#808080'),
  '.cm-zzt-punctuation': syntax('punctuation', '#aaaaaa'),
  '.cm-zzt-ignored': syntax('ignored', '#808080', { textDecoration: 'line-through' }),
  '.cm-zzt-error': syntax('error', '#ff5555', { textDecoration: 'underline wavy' }),
  '.cm-zzt-hover': { maxWidth: '28rem', padding: '4px 8px' },
  '.cm-zzt-hover-title': { fontFamily: 'monospace', fontWeight: 'bold', marginBottom: '2px' },
})

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

/** Supplies the world/board/stat of the program being edited (and lint suppressions). Called on demand. */
export type ZztOopContextGetter = () => OopLintOptions | null | undefined

function contextOf(getContext: ZztOopContextGetter | undefined): OopLintOptions {
  return getContext?.() ?? {}
}

// ---------------------------------------------------------------------------
// Linting
// ---------------------------------------------------------------------------

const SEVERITY: Readonly<Record<OopDiagnostic['severity'], Diagnostic['severity']>> = {
  error: 'error',
  warning: 'warning',
  style: 'info',
}

/** A ZZT-OOP diagnostic as a CodeMirror diagnostic (style -> 'info'). */
export function toCmDiagnostic(d: OopDiagnostic): Diagnostic {
  return {
    from: d.from,
    to: d.to,
    severity: SEVERITY[d.severity],
    source: `ZZT-OOP ${d.rule}`,
    message: `${d.message}\n${d.explanation}`,
    markClass: `cm-zzt-lint-${d.severity}`,
  }
}

/** All diagnostics for the current document: lint rules plus characters that CP437 cannot store. */
export function zztOopDiagnostics(state: EditorState, getContext?: ZztOopContextGetter): Diagnostic[] {
  const { code, unmappable } = toByteString(state.doc.toString())
  const out = lintCode(code, contextOf(getContext)).map(toCmDiagnostic)
  for (const u of unmappable) {
    const shown = u.char === '\t' ? 'tab' : u.char === '♪' ? '♪ (the glyph of the line-break byte)' : `'${u.char}' (U+${(u.char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')})`
    out.push({ from: u.from, to: u.to, severity: 'error', source: 'CP437', message: `${shown} has no CP437 byte and cannot be stored in a ZZT world; it would be saved as '?'.` })
  }
  return out.sort((a, b) => a.from - b.from || a.to - b.to)
}

/** The lint source used by zztOopLinter. */
export function zztOopLintSource(getContext?: ZztOopContextGetter): LintSource {
  return (view) => zztOopDiagnostics(view.state, getContext)
}

/**
 * Linting with @codemirror/lint. Call `forceLinting(view)` after the world
 * context changes (other objects, flags) to refresh board/world rules.
 */
export function zztOopLinter(getContext?: ZztOopContextGetter, config: { delay?: number } = {}): Extension {
  return linter(zztOopLintSource(getContext), { delay: config.delay ?? 250 })
}

// ---------------------------------------------------------------------------
// Completion
// ---------------------------------------------------------------------------

const COMPLETION_TYPE: Readonly<Record<OopCompletionItem['kind'], string>> = {
  command: 'keyword',
  keyword: 'keyword',
  direction: 'enum',
  condition: 'keyword',
  kind: 'type',
  colour: 'constant',
  counter: 'variable',
  flag: 'variable',
  label: 'function',
  target: 'namespace',
  object: 'namespace',
  music: 'text',
}

function toCompletion(item: OopCompletionItem): Completion {
  return {
    label: item.label,
    type: COMPLETION_TYPE[item.kind],
    detail: item.detail,
    info: item.doc,
    ...(item.boost !== undefined ? { boost: item.boost } : {}),
  }
}

/** Characters that open completion immediately when typed (sigils and separators). */
const TRIGGERS = new Set(['#', '/', '?', '!', ':', ' '])

/** The completion source (usable with `autocompletion({ override: [...] })`). */
export function zztOopCompletionSource(getContext?: ZztOopContextGetter): CompletionSource {
  return (context: CompletionContext): CompletionResult | null => {
    const text = context.state.doc.toString()
    const { code } = toByteString(text)
    const r = completeAt(code, context.pos, contextOf(getContext))
    if (!r || r.items.length === 0) return null
    if (!context.explicit) {
      if (r.slot === 'music') return null
      const before = context.pos > 0 ? text[context.pos - 1] ?? '' : ''
      if (r.prefix === '' && !TRIGGERS.has(before)) return null
    }
    return {
      from: r.from,
      to: r.to,
      options: r.items.map(toCompletion),
      ...(r.slot === 'music' ? {} : { validFor: /^[A-Za-z0-9_:]*$/ }),
    }
  }
}

/** Autocompletion with the ZZT-OOP source. */
export function zztOopCompletion(getContext?: ZztOopContextGetter): Extension {
  return autocompletion({ override: [zztOopCompletionSource(getContext)], activateOnTyping: true })
}

// ---------------------------------------------------------------------------
// Hover help
// ---------------------------------------------------------------------------

/** Hover information at a document position (state-level). */
export function zztOopHoverInfo(state: EditorState, pos: number, getContext?: ZztOopContextGetter): OopHover | null {
  const { code } = toByteString(state.doc.toString())
  return hoverAt(code, pos, contextOf(getContext))
}

/** Hover tooltips explaining commands, directions, kinds, labels, targets, flags and notes. */
export function zztOopHover(getContext?: ZztOopContextGetter): Extension {
  return hoverTooltip((view, pos, side): Tooltip | null => {
    const info = zztOopHoverInfo(view.state, side < 0 && pos > 0 ? pos - 1 : pos, getContext)
    if (!info) return null
    return {
      pos: info.from,
      end: info.to,
      above: true,
      create: () => {
        const dom = document.createElement('div')
        dom.className = 'cm-zzt-hover'
        const title = document.createElement('div')
        title.className = 'cm-zzt-hover-title'
        title.textContent = info.title
        const body = document.createElement('div')
        body.textContent = info.doc
        dom.append(title, body)
        return { dom }
      },
    }
  })
}

// ---------------------------------------------------------------------------
// Bundle
// ---------------------------------------------------------------------------

export interface ZztOopOptions {
  readonly getContext?: ZztOopContextGetter
  /** Lint delay in ms (default 250). */
  readonly lintDelay?: number
  readonly highlighting?: boolean
  readonly lint?: boolean
  readonly completion?: boolean
  readonly hover?: boolean
}

/** Everything: highlighting, theme, linter, completion and hover help. */
export function zztOop(options: ZztOopOptions = {}): Extension[] {
  const { getContext } = options
  const ext: Extension[] = []
  if (options.highlighting !== false) ext.push(zztOopHighlighting(), zztOopTheme)
  if (options.lint !== false) ext.push(zztOopLinter(getContext, options.lintDelay !== undefined ? { delay: options.lintDelay } : {}))
  if (options.completion !== false) ext.push(zztOopCompletion(getContext))
  if (options.hover !== false) ext.push(zztOopHover(getContext))
  return ext
}
