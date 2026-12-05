/**
 * Live lint for the code editor (UI-SPEC §11.5): core/oop `lintCode` on the
 * program as it will be stored, plus the byte-level rules core/validate owns
 * for whole worlds (LF and NUL bytes, characters CP437 cannot store), with
 * quick fixes (Ctrl+.) and per-line "Ignore" suppressions.
 *
 * Pure: offsets are editor-text offsets (equal to program byte offsets).
 */

import type { ByteString } from '../../core/model'
import { lintCode } from '../../core/oop/lint'
import type { OopLintOptions, OopSuppression } from '../../core/oop/lint'
import { OOP_RULES } from '../../core/oop/rules'
import { analyzeCode, resolveLabel } from '../../core/oop/analyze'
import type { OopOp, Program } from '../../core/oop/analyze'
import { COMMANDS, CONDITION_NEAR_MISSES } from '../../core/oop/vocab'
import { toByteString } from '../../editor/zztOop'
import { LF_GLYPH, NUL_GLYPH } from './codeText'

export type ProblemSeverity = 'error' | 'warning' | 'style'

export interface TextEdit {
  readonly from: number
  readonly to: number
  readonly insert: string
}

export interface CodeFix {
  /** Stable id within one problem ('lf', 'near:OPEN', 'ignore', …). */
  readonly id: string
  readonly label: string
  /** Text edits (in the text the problem was computed for). */
  readonly edits?: readonly TextEdit[]
  /** "Ignore on this line": a suppression for `rule` on the problem's line (stored in editor metadata). */
  readonly ignore?: { readonly rule: string }
}

export interface CodeProblem {
  readonly from: number
  readonly to: number
  /** 0-based line. */
  readonly line: number
  readonly severity: ProblemSeverity
  readonly rule: string
  /** Rule title ("Bad command"). */
  readonly title: string
  /** What is wrong here, in plain words. */
  readonly message: string
  /** What ZZT does and why it matters. */
  readonly explanation: string
  readonly fixes: readonly CodeFix[]
}

/** The bytes analysis runs on: the text as it will be stored (with the implied final CR). */
export function analysisCode(text: string): ByteString {
  return text === '' ? '' : `${toByteString(text).code}\r`
}

function lineStarts(text: string): number[] {
  const starts = [0]
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1)
  return starts
}

function lineOf(starts: readonly number[], pos: number): number {
  let lo = 0
  let hi = starts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if ((starts[mid] ?? 0) <= pos) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** Edit distance with adjacent transpositions (optimal string alignment); small words only. */
export function editDistance(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (Math.abs(m - n) > 3) return Math.abs(m - n)
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)))
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      const row = d[i] as number[]
      const up = d[i - 1] as number[]
      let v = Math.min((up[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (up[j - 1] ?? 0) + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, ((d[i - 2] as number[])[j - 2] ?? 0) + 1)
      row[j] = v
    }
  }
  return (d[m] as number[])[n] ?? 0
}

function matchCase(original: string, replacement: string): string {
  return original === original.toLowerCase() ? replacement.toLowerCase() : replacement.toUpperCase()
}

function labelStub(text: string, label: string): TextEdit {
  const sep = text === '' || text.endsWith('\n') ? '' : '\n'
  return { from: text.length, to: text.length, insert: `${sep}:${label}\n#end` }
}

function nearLabelFixes(program: Program, word: string, from: number, to: number): CodeFix[] {
  const w = word.toUpperCase()
  const seen = new Set<string>()
  const out: CodeFix[] = []
  for (const l of program.labels) {
    if (l.name === '' || l.name === w || seen.has(l.name)) continue
    if (editDistance(l.name, w) <= 2) {
      seen.add(l.name)
      const repl = matchCase(word, l.name)
      out.push({ id: `near:${l.name}`, label: `Change to ${repl} (label :${l.name.toLowerCase()})`, edits: [{ from, to, insert: repl }] })
    }
  }
  return out.slice(0, 3)
}

function nearCommandFixes(word: string, from: number, to: number): CodeFix[] {
  const w = word.toUpperCase()
  const out: CodeFix[] = []
  for (const name of COMMANDS.keys()) {
    if (name !== w && editDistance(name, w) <= (w.length <= 3 ? 1 : 2)) {
      const repl = matchCase(word, name)
      out.push({ id: `cmd:${name}`, label: `Change to #${repl}`, edits: [{ from, to, insert: repl }] })
    }
  }
  return out.slice(0, 2)
}

function fixesFor(rule: string, text: string, program: Program, from: number, to: number): CodeFix[] {
  const word = text.slice(from, to)
  switch (rule) {
    case 'L30': {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(word)) return []
      return [
        ...nearCommandFixes(word, from, to),
        ...nearLabelFixes(program, word, from, to),
        { id: 'stub', label: `Create label :${word.toLowerCase()}`, edits: [labelStub(text, word.toLowerCase())] },
      ]
    }
    case 'L65':
    case 'L84': {
      if (word === '' || /[\s;]/.test(word)) return []
      const targeted = from > 0 && text[from - 1] === ':' && !/self:$/i.test(text.slice(Math.max(0, from - 5), from))
      const out = nearLabelFixes(program, word, from, to)
      if (!targeted) out.push({ id: 'stub', label: `Create label :${rule === 'L84' ? word : word.toLowerCase()}`, edits: [labelStub(text, rule === 'L84' ? word : word.toLowerCase())] })
      return out
    }
    case 'L82':
      return word === word.toUpperCase() ? [] : [{ id: 'upper', label: `Write ${word.toUpperCase()} in upper case`, edits: [{ from, to, insert: word.toUpperCase() }] }]
    case 'L46': {
      const meant = CONDITION_NEAR_MISSES.get(word.toUpperCase())
      return meant ? [{ id: 'condition', label: `Change to ${matchCase(word, meant)} (ZZT's spelling)`, edits: [{ from, to, insert: matchCase(word, meant) }] }] : []
    }
    default:
      return []
  }
}

/** Edits that turn every LF byte into a line break (CR LF → CR, lone LF → CR), like the O-CODE-1 fix. */
function lfEdits(text: string, only?: number): TextEdit[] {
  const out: TextEdit[] = []
  for (let i = text.indexOf(LF_GLYPH); i >= 0; i = text.indexOf(LF_GLYPH, i + 1)) {
    if (only !== undefined && i !== only) continue
    out.push(i > 0 && text[i - 1] === '\n' ? { from: i, to: i + 1, insert: '' } : { from: i, to: i + 1, insert: '\n' })
  }
  return out
}

function charEdits(text: string, ch: string): TextEdit[] {
  const out: TextEdit[] = []
  for (let i = text.indexOf(ch); i >= 0; i = text.indexOf(ch, i + 1)) out.push({ from: i, to: i + 1, insert: '' })
  return out
}

/** Every problem in the editor text, sorted by position. */
export function problemsFor(text: string, ctx: OopLintOptions = {}): CodeProblem[] {
  const code = analysisCode(text)
  const program = analyzeCode(code)
  const starts = lineStarts(text)
  const clamp = (p: number): number => Math.max(0, Math.min(p, text.length))
  const out: CodeProblem[] = []
  for (const d of lintCode(code, ctx)) {
    const from = clamp(d.from)
    const to = Math.max(from, clamp(d.to))
    const rule = OOP_RULES.get(d.rule)
    const fixes = fixesFor(d.rule, text, program, from, to)
    const all = d.severity === 'error' ? fixes : [...fixes, { id: 'ignore', label: 'Ignore on this line', ignore: { rule: d.rule } }]
    out.push({ from, to, line: d.line, severity: d.severity, rule: d.rule, title: rule?.title ?? d.rule, message: d.message, explanation: d.explanation, fixes: all })
  }
  // Byte-level rules (core/validate O-CODE-1/4, 03 L01/L02).
  const lfCount = text.split(LF_GLYPH).length - 1
  const nulCount = text.split(NUL_GLYPH).length - 1
  for (let i = text.indexOf(LF_GLYPH); i >= 0; i = text.indexOf(LF_GLYPH, i + 1)) {
    const fixes: CodeFix[] = [{ id: 'lf', label: 'Convert to a ZZT line break (CR)', edits: lfEdits(text, i) }]
    if (lfCount > 1) fixes.push({ id: 'lf-all', label: `Convert all ${lfCount} LF bytes`, edits: lfEdits(text) })
    out.push({
      from: i,
      to: i + 1,
      line: lineOf(starts, i),
      severity: 'warning',
      rule: 'L01',
      title: 'LF byte',
      message: 'This is an LF byte (character 10). ZZT does not treat it as a line break: it shows as ◙.',
      explanation: 'ZZT ends lines with CR only. An LF at the start of a line hides the label, command or name that follows it (labels are found as CR + ":"). Usually it comes from text pasted with Windows or Unix line endings.',
      fixes,
    })
  }
  for (let i = text.indexOf(NUL_GLYPH); i >= 0; i = text.indexOf(NUL_GLYPH, i + 1)) {
    const fixes: CodeFix[] = [{ id: 'nul', label: 'Remove this NUL byte', edits: [{ from: i, to: i + 1, insert: '' }] }]
    if (nulCount > 1) fixes.push({ id: 'nul-all', label: `Remove all ${nulCount} NUL bytes`, edits: charEdits(text, NUL_GLYPH) })
    out.push({
      from: i,
      to: i + 1,
      line: lineOf(starts, i),
      severity: 'error',
      rule: 'L02',
      title: 'NUL byte',
      message: 'This NUL byte (character 0) ends the program here.',
      explanation: 'ZZT cannot tell a 0 byte from the end of the program: reaching it halts the object like #end and ends a text line, so everything after it runs only through label jumps. The world cannot be exported while it is there.',
      fixes,
    })
  }
  for (const u of toByteString(text).unmappable) {
    const shown = u.char === '\t' ? 'A tab' : u.char === '♪' ? "'♪' (the symbol of ZZT's line-break byte)" : `'${u.char}'`
    out.push({
      from: u.from,
      to: u.to,
      line: lineOf(starts, u.from),
      severity: 'error',
      rule: 'CP437',
      title: 'Character not in CP437',
      message: `${shown} has no CP437 byte, so it cannot be stored in a ZZT world.`,
      explanation: "ZZT stores one byte per character from the IBM PC's CP437 set. This character would be saved as '?'. Use Alt+A to insert CP437 symbols.",
      fixes: [{ id: 'remove', label: 'Remove it', edits: [{ from: u.from, to: u.to, insert: '' }] }],
    })
  }
  return out.sort((a, b) => a.from - b.from || a.to - b.to)
}

function endsOrJumps(program: Program, op: OopOp): boolean {
  if (op.conditional) return false
  if (op.type === 'move' || op.type === 'end') return true
  if (op.type !== 'command') return false
  if (op.failed) return true
  const c = op.command
  if (c === 'END' || c === 'DIE' || c === 'BECOME' || c === 'IDLE' || c === 'GO' || c === 'SHOOT' || c === 'THROWSTAR' || c === 'RESTART') return true
  if (op.send && (op.command === 'SEND' || op.command === null) && (op.send.target === null || op.send.target === 'SELF')) {
    return op.send.label === 'RESTART' || resolveLabel(program, op.send.label) !== undefined
  }
  return false
}

/**
 * "Add #end before this label": offered on a label line that the code above
 * runs into (labels do not stop execution, so the text after the label would
 * also be shown).
 */
export function fallThroughFix(text: string, line: number): CodeFix | null {
  const program = analyzeCode(analysisCode(text))
  const l = program.lines[line]
  if (!l || l.kind !== 'label' || line < 1) return null
  for (let i = line - 1; i >= 0; i--) {
    const prev = program.lines[i]
    if (!prev) return null
    if (prev.kind === 'label' || prev.kind === 'name') return null
    if (prev.kind === 'comment' || prev.ops.length === 0 || prev.ops.every((op) => op.type === 'blank')) continue
    const last = prev.ops[prev.ops.length - 1]
    if (!last || endsOrJumps(program, last)) return null
    return { id: 'add-end', label: 'Add #end before this label (stop running into it)', edits: [{ from: l.from, to: l.from, insert: '#end\n' }] }
  }
  return null
}

/** Quick fixes at a text position (Ctrl+.): fixes of problems there, then code actions. */
export function codeActionsAt(text: string, pos: number, problems: readonly CodeProblem[]): Array<{ problem: CodeProblem | null; fix: CodeFix }> {
  const starts = lineStarts(text)
  const line = lineOf(starts, pos)
  let here = problems.filter((p) => p.from <= pos && pos <= p.to)
  if (here.length === 0) here = problems.filter((p) => p.line === line)
  const out: Array<{ problem: CodeProblem | null; fix: CodeFix }> = []
  for (const p of here) for (const fix of p.fixes) out.push({ problem: p, fix })
  const ft = fallThroughFix(text, line)
  if (ft) out.push({ problem: null, fix: ft })
  return out
}

// ---------------------------------------------------------------------------
// "Ignore on this line" suppressions (doc.meta.suppressions, never in the program bytes)
// ---------------------------------------------------------------------------

/** FNV-1a hash of a line's text (base 36), so suppressions follow the line when lines move. */
export function lineHash(lineText: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < lineText.length; i++) {
    h ^= lineText.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36)
}

/** The meta key of a suppression: board + code-owner stat + rule + line hash. */
export function suppressionKey(boardIndex: number, ownerStat: number, rule: string, lineText: string): string {
  return `oop:${boardIndex}:${ownerStat}:${rule}:${lineHash(lineText)}`
}

/** The suppressions of a program for lintCode, from the meta keys. */
export function suppressionsFor(text: string, keys: readonly string[], boardIndex: number, ownerStat: number): OopSuppression[] {
  const prefix = `oop:${boardIndex}:${ownerStat}:`
  const mine = keys.filter((k) => k.startsWith(prefix))
  if (mine.length === 0) return []
  const wanted = new Map<string, string[]>()
  for (const k of mine) {
    const rest = k.slice(prefix.length)
    const colon = rest.lastIndexOf(':')
    const rule = rest.slice(0, colon)
    const hash = rest.slice(colon + 1)
    wanted.set(hash, [...(wanted.get(hash) ?? []), rule])
  }
  const out: OopSuppression[] = []
  text.split('\n').forEach((lineText, line) => {
    for (const rule of wanted.get(lineHash(lineText)) ?? []) out.push({ rule, line })
  })
  return out
}

/** Lines of the text that carry a suppression (the faint ⊘ gutter mark). */
export function suppressedLines(text: string, keys: readonly string[], boardIndex: number, ownerStat: number): Set<number> {
  const out = new Set<number>()
  for (const s of suppressionsFor(text, keys, boardIndex, ownerStat)) if (s.line !== undefined) out.add(s.line)
  return out
}
