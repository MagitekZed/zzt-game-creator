/**
 * Rename a label or an @name across the board (UI-SPEC §11.6, F2), as one
 * undoable change.
 *
 * - Label: every `:label` and zapped `'label` line in the program, and every
 *   send, jump, #zap, #restore and hyperlink on the board that reaches that
 *   program's label. Broadcasts (`all:` / `others:`) that also reach other
 *   objects are left alone (renaming them would break the others) and counted.
 * - @name: the first line of every object with that name, and every target
 *   (`name:label`, hyperlinks) and `#bind name` on the board.
 */

import type { ByteString, World } from '../../core/model'
import { setStatCode } from '../../core/ops'
import { bstrToUnicode } from '../../core/cp437'
import { boardPrograms, codeOwner } from '../../core/oop/context'
import { findReferences } from '../../core/oop/references'
import { COMMANDS, SPECIAL_TARGETS } from '../../core/oop/vocab'
import { programDisplayName } from './session'

export interface RenameRequest {
  readonly kind: 'label' | 'name'
  readonly boardIndex: number
  /** The program the label belongs to (labels only). */
  readonly statIndex?: number
  /** The current word, upper case. */
  readonly word: string
}

export interface RenameChange {
  /** 0-based line. */
  readonly line: number
  readonly before: string
  readonly after: string
}

export interface RenameObjectPlan {
  readonly boardIndex: number
  /** Code owner whose code changes. */
  readonly statIndex: number
  readonly title: string
  readonly changes: readonly RenameChange[]
  readonly code: ByteString
}

export interface RenamePlan {
  /** Blocking problem with the new name, or null. */
  readonly error: string | null
  /** Things worth knowing (still allowed). */
  readonly warnings: readonly string[]
  readonly objects: readonly RenameObjectPlan[]
  /** Number of occurrences changed. */
  readonly count: number
  /** Broadcast sends left unchanged. */
  readonly skipped: number
}

interface Span {
  readonly from: number
  readonly to: number
  /** Replacement when it differs from the new name (hyperlink targets must be upper case, L82). */
  readonly insert?: string
}

const WORD_RE = /^[A-Za-z_][A-Za-z0-9_]*$/

function validate(req: RenameRequest, next: string): { error: string | null; warnings: string[] } {
  const warnings: string[] = []
  if (next === '') return { error: 'Type a new name.', warnings }
  if (!/^[A-Za-z0-9_]+$/.test(next)) return { error: 'Use only letters, digits and _ (ZZT ends a name at any other character).', warnings }
  const up = next.toUpperCase()
  if (up === req.word) return { error: 'That is the current name.', warnings }
  if (!WORD_RE.test(next)) {
    if (req.kind === 'name') return { error: 'An object name must start with a letter or _, or nothing can address it.', warnings }
    warnings.push('A label that starts with a digit cannot be reached by #send (only by a hyperlink with exactly this text).')
  }
  if (next.length > 20) warnings.push('ZZT reads only the first 20 characters of a send word, so a longer name may not be reachable.')
  if (req.kind === 'name' && SPECIAL_TARGETS.has(up)) return { error: `${up} is a special target (all, others, self), not a name.`, warnings }
  if (req.kind === 'label') {
    if (up === 'RESTART') return { error: 'RESTART always jumps to the first line; a :restart label is never reached.', warnings }
    if (COMMANDS.has(up)) warnings.push(`#${next.toLowerCase()} runs the command instead of jumping; sends written as #send ${next.toLowerCase()} still work.`)
  }
  return { error: null, warnings }
}

function applySpans(code: ByteString, spans: readonly Span[], insert: string): ByteString {
  let out = code
  for (const s of [...spans].sort((a, b) => b.from - a.from)) out = out.slice(0, s.from) + (s.insert ?? insert) + out.slice(s.to)
  return out
}

function lineText(code: ByteString, at: number): { line: number; start: number; end: number } {
  const start = code.lastIndexOf('\r', Math.max(0, at - 1)) + 1
  const endRaw = code.indexOf('\r', at)
  let line = 0
  for (let i = 0; i < start; i++) if (code.charCodeAt(i) === 13) line++
  return { line, start, end: endRaw < 0 ? code.length : endRaw }
}

/** Plans a rename (nothing changes until `applyRename`). */
export function planRename(world: World, req: RenameRequest, nextName: string): RenamePlan {
  const next = nextName.trim()
  const { error, warnings } = validate(req, next)
  const board = world.boards[req.boardIndex]
  if (!board || board.parseError !== undefined) return { error: error ?? 'This board cannot be edited.', warnings, objects: [], count: 0, skipped: 0 }
  const refs = findReferences(world, req.boardIndex)
  const spans = new Map<number, Map<number, Span>>() // code owner -> from -> span
  const add = (stat: number, from: number, to: number, insert?: string): void => {
    if (!board.stats[stat] || to <= from) return
    const owner = codeOwner(board, stat)
    const m = spans.get(owner) ?? new Map<number, Span>()
    m.set(from, insert === undefined ? { from, to } : { from, to, insert })
    spans.set(owner, m)
  }
  let skipped = 0
  if (req.kind === 'label') {
    const me = req.statIndex !== undefined && board.stats[req.statIndex] ? codeOwner(board, req.statIndex) : -1
    for (const [stat, labels] of [...refs.labels, ...refs.zappedLabels]) {
      if (codeOwner(board, stat) !== me) continue
      for (const l of labels) if (l.name === req.word) add(stat, l.from + 1, l.nameTo)
    }
    const counted = new Set<string>()
    for (const s of refs.sites) {
      if (s.kind === 'bind' || s.label.toUpperCase() !== req.word) continue
      const owners = new Set(s.recipients.map((r) => codeOwner(board, r.statIndex)))
      if (!owners.has(me)) continue
      if (owners.size > 1) {
        const key = `${s.codeOwner}:${s.from}`
        if (!counted.has(key)) {
          counted.add(key)
          skipped++
        }
        continue
      }
      const labelFrom = s.target !== null ? s.from + s.target.length + 1 : s.from
      add(s.statIndex, labelFrom, s.to)
    }
  } else {
    for (const p of boardPrograms(board)) {
      if (p.statIndex === 0 || p.name !== req.word) continue
      const program = p.program
      if (program.name) add(p.statIndex, program.name.wordFrom, program.name.wordTo)
    }
    for (const s of refs.sites) {
      if (s.kind === 'bind') {
        if (s.word.toUpperCase() === req.word) add(s.statIndex, s.from, s.to)
      } else if (s.target !== null && s.target.toUpperCase() === req.word) {
        // Hyperlinks are not upper-cased by ZZT: their targets must be written in capitals (L82).
        add(s.statIndex, s.from, s.from + s.target.length, s.kind === 'hyperlink' ? next.toUpperCase() : undefined)
      }
    }
  }
  const objects: RenameObjectPlan[] = []
  let count = 0
  for (const [owner, m] of [...spans.entries()].sort((a, b) => a[0] - b[0])) {
    const code = board.stats[owner]?.code ?? ''
    const list = [...m.values()]
    const changes: RenameChange[] = []
    const byLine = new Map<number, { start: number; end: number; spans: Span[] }>()
    for (const s of list) {
      const lt = lineText(code, s.from)
      const e = byLine.get(lt.line) ?? { start: lt.start, end: lt.end, spans: [] }
      e.spans.push({ ...s, from: s.from - lt.start, to: s.to - lt.start })
      byLine.set(lt.line, e)
    }
    for (const [line, e] of [...byLine.entries()].sort((a, b) => a[0] - b[0])) {
      const before = code.slice(e.start, e.end)
      changes.push({ line, before: bstrToUnicode(before), after: bstrToUnicode(applySpans(before, e.spans, next)) })
    }
    count += list.length
    objects.push({ boardIndex: req.boardIndex, statIndex: owner, title: programDisplayName(board, owner), changes, code: applySpans(code, list, next) })
  }
  if (!error && req.kind === 'label' && req.statIndex !== undefined) {
    const mine = refs.labels.get(req.statIndex) ?? []
    if (mine.some((l) => l.name === next.toUpperCase())) warnings.push(`This program already has :${next.toLowerCase()}; sends reach the first copy.`)
  }
  return { error, warnings, objects, count, skipped }
}

/** The world after a planned rename (one doc.apply). */
export function applyRename(world: World, plan: RenamePlan): World {
  if (plan.error || plan.objects.length === 0) return world
  const boards = world.boards.slice()
  for (const o of plan.objects) {
    const b = boards[o.boardIndex]
    if (b && b.stats[o.statIndex]) boards[o.boardIndex] = setStatCode(b, o.statIndex, o.code)
  }
  return { ...world, boards }
}

/** "Change 6 occurrences in 3 objects". */
export function renameSummary(plan: RenamePlan): string {
  const occ = `${plan.count} occurrence${plan.count === 1 ? '' : 's'}`
  const obj = `${plan.objects.length} object${plan.objects.length === 1 ? '' : 's'}`
  return `Change ${occ} in ${obj}`
}
