/**
 * Core findings → the C6 diagnostics feed (UiDiagnostic): stable IDs, UI
 * levels, plain titles and offered fixes. Pure.
 */

import type { ByteString, World } from '../../core/model'
import { resolveCode } from '../../core/model'
import { bstrToUnicode } from '../../core/cp437'
import { boardBudget } from '../../core/validate'
import { programName } from '../../core/oop'
import type { OopDiagnostic } from '../../core/oop'
import type { CoreDiagnostic, UiDiagnostic } from '../types'
import { coreDiagnosticBaseId, dedupeIds, lintOwnerField, oopDiagnosticBaseId } from './ids'
import { coreSeverityOfOop, levelOfCore, levelOfOop } from './levels'
import { fixesFor } from './fixes'

const CR = 0x0d

/** Lint rules that belong to core/validate (03 §16: L01–L03 byte rules, L112 merged into B-SIZE-1). */
const VALIDATOR_OWNED_LINT = new Set(['L01', 'L02', 'L03', 'L112'])

/** Board title as display text ("Untitled" when empty). */
export function boardTitle(world: World, index: number): string {
  const b = world.boards[index]
  if (!b) return `Board ${index}`
  const t = bstrToUnicode(b.title).trim()
  return t === '' ? (index === 0 ? 'Title screen' : 'Untitled') : t
}

function fmt(n: number): string {
  return n.toLocaleString('en-US')
}

const EXIT_RE = /^The (north|south|west|east) exit leads to board (\d+)/
const PASS4_RE = /^Board (\d+) has no passage of this passage's colour/

/** A friendlier title for a few common findings (UI-SPEC §14.3 copy samples); otherwise the core message. */
export function titleFor(d: CoreDiagnostic, world: World): string {
  const bi = d.location.board
  if (bi !== undefined && world.boards[bi]) {
    switch (d.rule) {
      case 'B-SIZE-1':
        return `'${boardTitle(world, bi)}' is too big for ZZT (${fmt(boardBudget(world.boards[bi]).bytes)} of 20,000 bytes).`
      case 'B-SIZE-2':
        if (d.location.stat === undefined) {
          return `'${boardTitle(world, bi)}' is close to ZZT's size limit (${fmt(boardBudget(world.boards[bi]).bytes)} of 20,000 bytes).`
        }
        break
      case 'P-EXIT-2': {
        const m = EXIT_RE.exec(d.message)
        if (m) {
          const target = boardTitle(world, Number(m[2]))
          return `Exit ${m[1]} to '${target}' is one-way: ${target} doesn't lead back.`
        }
        break
      }
      case 'P-PASS-4': {
        const m = PASS4_RE.exec(d.message)
        if (m) return `No matching passage on '${boardTitle(world, Number(m[1]))}'.`
        break
      }
    }
  }
  return d.message
}

/** Maps one batch (one board's findings, or the world-level ones) to UiDiagnostics with unique stable IDs (stat and program rules by identity, ids.ts). */
export function mapCoreDiagnostics(diags: readonly CoreDiagnostic[], world: World): UiDiagnostic[] {
  const ids = dedupeIds(diags.map((d) => coreDiagnosticBaseId(d, world)))
  return diags.map((d, i) => ({
    rule: d.rule,
    severity: d.severity,
    message: d.message,
    explanation: d.explanation,
    location: d.location,
    ...(d.fixId !== undefined ? { fixId: d.fixId } : {}),
    id: ids[i],
    level: levelOfCore(d.severity),
    title: titleFor(d, world),
    fixes: fixesFor(d, world),
  }))
}

/** Start offset of every line (lines end at CR). */
export function lineStarts(code: ByteString): number[] {
  const starts = [0]
  for (let i = 0; i < code.length; i++) if (code.charCodeAt(i) === CR) starts.push(i + 1)
  return starts
}

/** The bytes of a 0-based line (without its CR). */
export function lineText(code: ByteString, starts: readonly number[], line: number): ByteString {
  const from = starts[line] ?? code.length
  const next = starts[line + 1]
  return code.slice(from, next === undefined ? code.length : next - 1)
}

/**
 * Maps the lint findings of one program. `codeRef.line` is 1-based (as
 * CodeMirror's `doc.line(n)`), `codeRef.col` a 0-based offset in that line.
 */
export function mapOopDiagnostics(
  diags: readonly OopDiagnostic[],
  world: World,
  boardIndex: number,
  statIndex: number,
  code: ByteString,
): UiDiagnostic[] {
  const board = world.boards[boardIndex]
  const stat = board?.stats[statIndex]
  if (!stat) return []
  const kept = diags.filter((d) => !VALIDATOR_OWNED_LINT.has(d.rule))
  const starts = lineStarts(code)
  const owner = lintOwnerField(world, boardIndex, statIndex)
  const ids = dedupeIds(kept.map((d) => oopDiagnosticBaseId(d.rule, owner, lineText(code, starts, d.line))))
  return kept.map((d, i) => ({
    rule: d.rule,
    severity: coreSeverityOfOop(d.severity),
    message: d.message,
    explanation: d.explanation,
    location: { board: boardIndex, stat: statIndex, x: stat.x, y: stat.y },
    id: ids[i],
    level: levelOfOop(d.severity),
    title: d.message,
    fixes: [],
    codeRef: { board: boardIndex, stat: statIndex, line: d.line + 1, col: Math.max(0, d.from - (starts[d.line] ?? 0)) },
  }))
}

/** "B3 (12,7) @guard:14" (§14.3 location caption). */
export function locationCaption(d: UiDiagnostic, world: World): string {
  const { board, stat, x, y } = d.location
  if (d.parked) {
    // The program and the line the entry is about, and whether it is an "Ignore on this line" key: two entries of
    // one program read apart (br-6).
    const line = d.parkedLine
    const name = d.parkedName ? ` ${d.parkedName}${line !== undefined ? `:${line}` : ''}` : line !== undefined ? ` line ${line}` : ''
    const how = d.parkedLineIgnore ? ' · Ignore on this line' : ''
    // Its board was deleted: never a number (it may name another board now, c1-3).
    if (d.parkedDeletedBoard !== undefined) return `Last on a deleted board (${d.parkedDeletedBoard})${name}${how}`
    // Last seen across a version restore (or not in this session's history): no board (c2-1).
    if (board === undefined) return `No longer in the world${name !== '' ? ` ·${name}` : ''}${how}`
    return `Last on B${board}${x !== undefined && y !== undefined ? ` (${x},${y})` : ''}${name}${how}`
  }
  if (board === undefined) return 'World'
  const parts = [`B${board}`]
  if (x !== undefined && y !== undefined) parts.push(`(${x},${y})`)
  if (d.codeRef) {
    const name = objectName(world, board, d.codeRef.stat)
    parts.push(`${name ? `@${name}` : `#${d.codeRef.stat}`}:${d.codeRef.line}`)
  } else if (stat !== undefined && (x === undefined || y === undefined)) {
    parts.push(`#${stat}`)
  }
  return parts.join(' ')
}

/** The @name ZZT looks a stat up by (lower-cased for display), or null. */
export function objectName(world: World, boardIndex: number, statIndex: number): string | null {
  const board = world.boards[boardIndex]
  if (!board?.stats[statIndex]) return null
  const name = programName(resolveCode(board, statIndex))
  return name ? bstrToUnicode(name).toLowerCase() : null
}
