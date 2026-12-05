/**
 * Find all references (UI-SPEC §11.6): label definitions and every send,
 * jump, #zap, #restore and hyperlink that reaches them; objects named @x and
 * everything that targets them; world-wide flag uses. Grouped by object (and
 * board). Delivery comes from core/oop findReferences (engine-exact).
 */

import type { ByteString, World } from '../../core/model'
import { bstrToUnicode } from '../../core/cp437'
import { boardPrograms, codeOwner } from '../../core/oop/context'
import { findReferences, worldFlagRefs } from '../../core/oop/references'
import type { ReferenceQuery } from '../../state/slices/code'
import { programDisplayName } from './session'

export type ReferenceRowKind = 'definition' | 'send' | 'jump' | 'zap' | 'restore' | 'bind' | 'hyperlink' | 'set' | 'clear' | 'test'

export interface ReferenceRow {
  readonly kind: ReferenceRowKind
  /** 0-based line in the program. */
  readonly line: number
  /** Match within the line text (columns, `to` exclusive). */
  readonly col: number
  readonly colTo: number
  /** The line, as Unicode for display. */
  readonly text: string
}

export interface ReferenceGroup {
  readonly boardIndex: number
  /** The stat whose buffer opens (the code owner of a bind group). */
  readonly statIndex: number
  readonly title: string
  readonly x: number
  readonly y: number
  readonly rows: readonly ReferenceRow[]
}

export interface ReferenceResult {
  readonly groups: readonly ReferenceGroup[]
  readonly count: number
  /** "label :OPEN", "object @DOOR", "flag HASKEY". */
  readonly what: string
}

class Collector {
  private readonly groups = new Map<string, { boardIndex: number; statIndex: number; rows: Map<string, ReferenceRow> }>()
  constructor(private readonly world: World) {}

  add(boardIndex: number, statIndex: number, from: number, to: number, kind: ReferenceRowKind): void {
    const board = this.world.boards[boardIndex]
    if (!board || !board.stats[statIndex]) return
    const owner = codeOwner(board, statIndex)
    const code: ByteString = board.stats[owner]?.code ?? ''
    const key = `${boardIndex}:${owner}`
    let g = this.groups.get(key)
    if (!g) {
      g = { boardIndex, statIndex: owner, rows: new Map() }
      this.groups.set(key, g)
    }
    const lineStart = code.lastIndexOf('\r', Math.max(0, from - 1)) + 1
    const lineEndRaw = code.indexOf('\r', from)
    const lineEnd = lineEndRaw < 0 ? code.length : lineEndRaw
    let line = 0
    for (let i = 0; i < lineStart; i++) if (code.charCodeAt(i) === 13) line++
    const rowKey = `${from}:${kind}`
    if (!g.rows.has(rowKey)) {
      g.rows.set(rowKey, {
        kind,
        line,
        col: from - lineStart,
        colTo: Math.max(from - lineStart, Math.min(to, lineEnd) - lineStart),
        text: bstrToUnicode(code.slice(lineStart, lineEnd)),
      })
    }
  }

  result(what: string): ReferenceResult {
    const groups: ReferenceGroup[] = []
    for (const g of this.groups.values()) {
      const board = this.world.boards[g.boardIndex]
      const s = board?.stats[g.statIndex]
      if (!board || !s) continue
      const rows = [...g.rows.values()].sort((a, b) => a.line - b.line || a.col - b.col)
      groups.push({ boardIndex: g.boardIndex, statIndex: g.statIndex, title: programDisplayName(board, g.statIndex), x: s.x, y: s.y, rows })
    }
    groups.sort((a, b) => a.boardIndex - b.boardIndex || a.statIndex - b.statIndex)
    return { groups, count: groups.reduce((n, g) => n + g.rows.length, 0), what }
  }
}

function boardsFor(world: World, q: ReferenceQuery): number[] {
  if (q.scope === 'world') return world.boards.map((_, i) => i)
  return world.boards[q.boardIndex] ? [q.boardIndex] : []
}

/** Runs a references query against the world. */
export function runReferences(world: World, q: ReferenceQuery): ReferenceResult {
  const c = new Collector(world)
  const word = q.word.toUpperCase()
  if (q.kind === 'flag') {
    const refs = worldFlagRefs(world).get(word)
    for (const s of refs?.sites ?? []) c.add(s.boardIndex, s.statIndex, s.from, s.to, s.use)
    return c.result(`flag ${word}`)
  }
  for (const bi of boardsFor(world, q)) {
    const board = world.boards[bi]
    if (!board || board.parseError !== undefined) continue
    const refs = findReferences(world, bi)
    const exact = q.kind === 'label' && q.scope === 'board' && q.statIndex !== undefined && bi === q.boardIndex && board.stats[q.statIndex] !== undefined
    const target = exact ? codeOwner(board, q.statIndex as number) : -1
    if (q.kind === 'label') {
      for (const [stat, labels] of refs.labels) {
        if (exact && codeOwner(board, stat) !== target) continue
        for (const l of labels) if (l.name === word) c.add(bi, stat, l.from, l.nameTo, 'definition')
      }
      for (const [stat, labels] of refs.zappedLabels) {
        if (exact && codeOwner(board, stat) !== target) continue
        for (const l of labels) if (l.name === word) c.add(bi, stat, l.from, l.nameTo, 'definition')
      }
      for (const s of refs.sites) {
        if (s.kind === 'bind' || s.label.toUpperCase() !== word) continue
        if (exact && !s.recipients.some((r) => codeOwner(board, r.statIndex) === target)) continue
        const labelFrom = s.target !== null ? s.from + s.target.length + 1 : s.from
        c.add(bi, s.statIndex, labelFrom, s.to, s.kind)
      }
    } else {
      for (const p of boardPrograms(board)) {
        if (p.statIndex === 0 || p.name !== word) continue
        const nameTo = p.code.indexOf('\r') < 0 ? p.code.length : p.code.indexOf('\r')
        c.add(bi, p.statIndex, 0, nameTo, 'definition')
      }
      for (const s of refs.sites) {
        if (s.kind === 'bind') {
          if (s.word.toUpperCase() === word) c.add(bi, s.statIndex, s.from, s.to, 'bind')
        } else if (s.target !== null && s.target.toUpperCase() === word) {
          c.add(bi, s.statIndex, s.from, s.from + s.target.length, s.kind)
        }
      }
    }
  }
  return c.result(q.kind === 'label' ? `label :${word}` : `object @${word}`)
}

/** Plain-language label for a row kind. */
export const ROW_KIND_LABEL: Readonly<Record<ReferenceRowKind, string>> = {
  definition: 'definition',
  send: '#send',
  jump: 'jump',
  zap: '#zap',
  restore: '#restore',
  bind: '#bind',
  hyperlink: 'hyperlink',
  set: '#set',
  clear: '#clear',
  test: '#if',
}
