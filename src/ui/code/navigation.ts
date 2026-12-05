/**
 * Code navigation (UI-SPEC §11.6): go to label / definition, what "Find all
 * references" searches for at the caret, and the label outline. Delivery is
 * the engine's (core/oop resolveSend, bindTarget), so a jump goes exactly
 * where ZZT would send the label.
 */

import type { ByteString, World } from '../../core/model'
import { analyzeCode } from '../../core/oop/analyze'
import type { OopLabel, OopMessage, Program } from '../../core/oop/analyze'
import { bindTarget, boardPrograms, codeOwner, namedZapRecipients, resolveSend, statsNamed } from '../../core/oop/context'
import type { BoardProgram } from '../../core/oop/context'
import { findReferences } from '../../core/oop/references'
import { BUILTIN_LABELS, SPECIAL_TARGETS } from '../../core/oop/vocab'
import type { CodeBufferRef, ReferenceQuery } from '../../state/slices/code'
import { analysisCode } from './problems'

/** Where the program being edited lives. */
export interface ProgramContext {
  readonly world: World
  readonly boardIndex: number
  readonly statIndex: number
}

/** A place to jump to: in this program (ref omitted) or another one. Lines are 0-based. */
export interface CodeTarget {
  readonly ref?: CodeBufferRef
  readonly line: number
  readonly col?: number
}

/** 0-based line of a byte offset. */
export function lineOfOffset(code: ByteString, offset: number): number {
  let n = 0
  const end = Math.min(offset, code.length)
  for (let i = 0; i < end; i++) if (code.charCodeAt(i) === 13) n++
  return n
}

/** The board's programs with the live code of the program being edited. */
export function livePrograms(ctx: ProgramContext, code: ByteString): readonly BoardProgram[] | null {
  const board = ctx.world.boards[ctx.boardIndex]
  if (!board || board.parseError !== undefined) return null
  if (!board.stats[ctx.statIndex]) return boardPrograms(board)
  return boardPrograms(board, { statIndex: ctx.statIndex, code })
}

function messageAt(program: Program, pos: number): OopMessage | undefined {
  return program.messages.find((m) => m.from <= pos && pos <= m.to && m.to > m.from)
}

function labelLineAt(program: Program, pos: number): OopLabel | undefined {
  const all = [...program.labels, ...program.comments.filter((c) => c.looksLikeLabel)]
  return all.find((l) => l.from <= pos && pos <= Math.max(l.nameTo, l.from + 1))
}

/** Is `pos` inside the target part ("door" of "door:open") of a message? */
function inTarget(m: OopMessage, pos: number): boolean {
  return m.target !== null && pos <= m.from + m.target.length
}

/**
 * Go to label / definition (Ctrl+click, Alt+G): a send, jump, #zap,
 * #restore or hyperlink goes to the label it reaches (in another object for
 * `target:label`); a target name or #bind goes to that object.
 */
export function definitionAt(text: string, pos: number, ctx: ProgramContext): CodeTarget | null {
  const code = analysisCode(text)
  const program = analyzeCode(code)
  const programs = livePrograms(ctx, code)
  const m = messageAt(program, pos)
  if (!m || !programs) return null
  const executor = ctx.statIndex
  const board = ctx.world.boards[ctx.boardIndex]
  const sameCode = (stat: number): boolean =>
    stat === executor || (board !== undefined && board.stats[stat] !== undefined && board.stats[executor] !== undefined && codeOwner(board, stat) === codeOwner(board, executor))
  const here = (stat: number, line: number): CodeTarget => (sameCode(stat) ? { line } : { ref: { boardIndex: ctx.boardIndex, statIndex: stat }, line })
  if (m.kind === 'bind') {
    const t = bindTarget(programs, executor, m.word)
    return t >= 0 ? here(t, 0) : null
  }
  if (m.target !== null && !SPECIAL_TARGETS.has(m.target.toUpperCase()) && inTarget(m, pos)) {
    const named = statsNamed(programs, m.kind === 'hyperlink' ? m.target : m.target.toUpperCase())
    const first = named[0]
    return first !== undefined ? here(first, 0) : null
  }
  const recipients =
    (m.kind === 'zap' || m.kind === 'restore') && m.target !== null && !SPECIAL_TARGETS.has(m.target)
      ? namedZapRecipients(programs, executor, m.target, m.label, m.kind === 'restore')
      : resolveSend(programs, executor, m.word, m.kind === 'restore').recipients
  // Prefer a label in this program, then the first other recipient.
  const best = recipients.find((r) => r.statIndex === executor) ?? recipients[0]
  if (!best) return null
  const target = programs[best.statIndex]
  if (!target) return null
  const line = best.position === 0 && m.label.toUpperCase() === 'RESTART' ? 0 : lineOfOffset(target.code, best.position + 1)
  return here(best.statIndex, line)
}

/** What Find all references (Shift+F12) looks for at the caret, or null. */
export function referenceQueryAt(text: string, pos: number, ctx: ProgramContext): ReferenceQuery | null {
  const code = analysisCode(text)
  const program = analyzeCode(code)
  const base = { boardIndex: ctx.boardIndex, scope: 'board' as const }
  if (program.name && pos >= program.name.wordFrom && pos <= program.name.wordTo && program.name.word !== '') {
    return { ...base, kind: 'name', word: program.name.word }
  }
  const flag = program.flags.find((f) => f.from <= pos && pos <= f.to)
  if (flag) return { ...base, kind: 'flag', word: flag.flag }
  const label = labelLineAt(program, pos)
  if (label && label.name !== '') return { ...base, kind: 'label', word: label.name, statIndex: ctx.statIndex }
  const m = messageAt(program, pos)
  if (!m) return null
  if (m.kind === 'bind') return { ...base, kind: 'name', word: m.word.toUpperCase() }
  if (m.target !== null && !SPECIAL_TARGETS.has(m.target.toUpperCase()) && inTarget(m, pos)) {
    return { ...base, kind: 'name', word: m.target.toUpperCase() }
  }
  const programs = livePrograms(ctx, code)
  const recipients = programs ? resolveSend(programs, ctx.statIndex, m.word, m.kind === 'restore').recipients : []
  const owner = recipients.find((r) => r.statIndex === ctx.statIndex) ?? recipients[0]
  const word = m.label.toUpperCase()
  if (word === '') return null
  return owner ? { ...base, kind: 'label', word, statIndex: owner.statIndex } : { ...base, kind: 'label', word }
}

// ---------------------------------------------------------------------------
// Outline
// ---------------------------------------------------------------------------

export interface OutlineLabel {
  readonly name: string
  readonly line: number
  /** Sends/hyperlinks on this board that reach this label (from the stored world). */
  readonly incoming: number
  readonly event: boolean
}

export interface OutlineItem {
  readonly text: string
  readonly line: number
}

export interface Outline {
  readonly name: OutlineItem | null
  readonly events: readonly OutlineLabel[]
  readonly labels: readonly OutlineLabel[]
  readonly zapped: readonly OutlineItem[]
  readonly sends: readonly OutlineItem[]
  readonly flags: readonly (OutlineItem & { readonly use: 'set' | 'clear' | 'test' })[]
}

/** The outline of a program (§11.6): name, events, labels with incoming counts, zapped labels, sends out, flags. */
export function outlineOf(text: string, ctx: ProgramContext | null): Outline {
  const code = analysisCode(text)
  const program = analyzeCode(code)
  const incoming = new Map<string, number>()
  if (ctx && ctx.world.boards[ctx.boardIndex]) {
    const refs = findReferences(ctx.world, ctx.boardIndex)
    const board = ctx.world.boards[ctx.boardIndex]
    const me = board ? codeOwner(board, ctx.statIndex) : ctx.statIndex
    const seen = new Set<string>()
    for (const s of refs.sites) {
      if (s.kind === 'zap' || s.kind === 'restore' || s.kind === 'bind') continue
      const key = `${s.codeOwner}:${s.from}`
      if (seen.has(key)) continue
      if (!board || !s.recipients.some((r) => codeOwner(board, r.statIndex) === me)) continue
      seen.add(key)
      const w = s.label.toUpperCase()
      incoming.set(w, (incoming.get(w) ?? 0) + 1)
    }
  }
  const labels: OutlineLabel[] = []
  const events: OutlineLabel[] = []
  for (const l of program.labels) {
    if (l.name === '') continue
    const item: OutlineLabel = { name: l.name, line: l.line, incoming: incoming.get(l.name) ?? 0, event: BUILTIN_LABELS.has(l.name) }
    ;(item.event ? events : labels).push(item)
  }
  const zapped = program.comments.filter((c) => c.looksLikeLabel && c.name !== '').map((c) => ({ text: c.name, line: c.line }))
  const sends: OutlineItem[] = []
  const seenSend = new Set<string>()
  for (const m of program.messages) {
    if (m.kind === 'jump') continue
    const text = m.kind === 'bind' ? `#bind ${m.word}` : m.target !== null ? `${m.target.toUpperCase()}:${m.label.toUpperCase()}` : m.kind === 'hyperlink' ? `!${m.label}` : m.label.toUpperCase()
    const key = `${m.kind}:${text}`
    if (seenSend.has(key) || (m.target === null && m.kind !== 'hyperlink' && m.kind !== 'bind' && m.kind !== 'send')) continue
    seenSend.add(key)
    sends.push({ text: m.kind === 'zap' || m.kind === 'restore' ? `#${m.kind} ${text}` : text, line: m.line })
  }
  const flags = program.flags.map((f) => ({ text: f.flag, line: f.line, use: f.use }))
  const name = program.name && program.name.word !== '' ? { text: program.name.word, line: 0 } : null
  return { name, events, labels, zapped, sends, flags }
}

/** Labels for the Alt+L quick-pick: active labels then zapped ones, in program order. */
export function labelPickItems(text: string): Array<{ name: string; line: number; zapped: boolean; event: boolean }> {
  const program = analyzeCode(analysisCode(text))
  const out = program.labels.filter((l) => l.name !== '').map((l) => ({ name: l.name, line: l.line, zapped: false, event: BUILTIN_LABELS.has(l.name) }))
  for (const c of program.comments) if (c.looksLikeLabel && c.name !== '') out.push({ name: c.name, line: c.line, zapped: true, event: false })
  return out.sort((a, b) => a.line - b.line)
}

/** The label section containing a line (the outline highlight), or null. */
export function labelLineContaining(text: string, line: number): number | null {
  const program = analyzeCode(analysisCode(text))
  let best: number | null = null
  for (const l of program.labels) if (l.line <= line && (best === null || l.line > best)) best = l.line
  return best
}
