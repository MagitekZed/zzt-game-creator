/**
 * Hidden lint findings, shared by the Code panel and the diagnostics feed so
 * that hiding a finding in either place hides it everywhere (UI-SPEC §11.5,
 * §14.3):
 *
 * - "Ignore on this line" (Code panel) stores `oop:<board>:<owner>:<rule>:<lineHash>`
 *   keys in doc.meta.suppressions (never in the program bytes). The analyser
 *   passes them to core `lintStat`, so the finding leaves Problems, the
 *   ProblemsPill counts and board summaries too.
 * - "Ignore" (Problems) stores the finding's ID (`o|RULE|board|stat|x,y|hash`)
 *   in doc.meta.ignoredDiagnostics; the Code panel turns those IDs back into
 *   line suppressions for its own lint.
 *
 * Core never suppresses ERRORs (lint `applySuppressions`). Pure.
 */

import type { ByteString, World } from '../../core/model'
import { bstrToUnicode } from '../../core/cp437'
import type { OopSuppression } from '../../core/oop'
import { hashString } from './ids'

/** FNV-1a hash of a line's editor text (base 36), so suppressions follow the line when lines move. */
export function lineHash(lineText: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < lineText.length; i++) {
    h ^= lineText.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36)
}

/** The meta key of a suppression: board + code-owner stat + rule + line hash (of the editor text line). */
export function suppressionKey(boardIndex: number, ownerStat: number, rule: string, lineText: string): string {
  return `oop:${boardIndex}:${ownerStat}:${rule}:${lineHash(lineText)}`
}

/** The suppression keys of one board, as a cache key ('' when none). */
export function boardSuppressionKey(keys: readonly string[], boardIndex: number): string {
  const prefix = `oop:${boardIndex}:`
  return keys.filter((k) => k.startsWith(prefix)).join('\u0000')
}

/** The suppressions of a program for lintCode, from the meta keys; `text` is the editor text (lines split at '\n'). */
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

/** The editor text of stored program bytes (CP437 glyphs, CR as a line break, the final CR hidden). */
export function programEditorText(code: ByteString): string {
  if (code === '') return ''
  return bstrToUnicode(code.endsWith('\r') ? code.slice(0, -1) : code, { crAsNewline: true })
}

/** `suppressionsFor` on stored program bytes (the analyser's view of the same program). */
export function codeSuppressions(code: ByteString, keys: readonly string[], boardIndex: number, ownerStat: number): OopSuppression[] {
  const prefix = `oop:${boardIndex}:${ownerStat}:`
  if (!keys.some((k) => k.startsWith(prefix))) return []
  return suppressionsFor(programEditorText(code), keys, boardIndex, ownerStat)
}

/** A lint finding ID taken apart (`o|RULE|board|stat|x,y|hash[#n]`); null for other IDs. */
export function parseLintId(id: string): { rule: string; board: number; stat: number; x: number; y: number; hash: string } | null {
  if (!id.startsWith('o|')) return null
  const parts = id.split('|')
  if (parts.length !== 6) return null
  const [, rule, board, stat, xy, hashN] = parts as [string, string, string, string, string, string]
  const comma = xy.indexOf(',')
  const hash = hashN.includes('#') ? hashN.slice(0, hashN.indexOf('#')) : hashN
  const b = Number(board)
  const s = Number(stat)
  const x = Number(xy.slice(0, comma))
  const y = Number(xy.slice(comma + 1))
  if (!rule || comma < 0 || !Number.isInteger(b) || !Number.isInteger(s) || !Number.isInteger(x) || !Number.isInteger(y)) return null
  return { rule, board: b, stat: s, x, y, hash }
}

/**
 * Lint findings of one program hidden from Problems (doc.meta.ignoredDiagnostics),
 * as line suppressions for the Code panel's lint. `code` is the program bytes
 * (lines end at CR); `x`, `y` the owner stat's position (part of the ID).
 */
export function ignoredLintSuppressions(
  code: ByteString,
  ignored: readonly string[],
  boardIndex: number,
  ownerStat: number,
  x: number,
  y: number,
): OopSuppression[] {
  const wanted = new Map<string, Set<string>>()
  for (const id of ignored) {
    const p = parseLintId(id)
    if (!p || p.board !== boardIndex || p.stat !== ownerStat || p.x !== x || p.y !== y) continue
    const rules = wanted.get(p.hash) ?? new Set<string>()
    rules.add(p.rule)
    wanted.set(p.hash, rules)
  }
  if (wanted.size === 0) return []
  const out: OopSuppression[] = []
  code.split('\r').forEach((bytes, line) => {
    for (const rule of wanted.get(hashString(bytes)) ?? []) out.push({ rule, line })
  })
  return out
}

/**
 * The Problems IDs (in doc.meta.ignoredDiagnostics) that hide findings on
 * one line of a program: what the Code panel removes with the line's
 * suppressions.
 */
export function ignoredIdsOnLine(ignored: readonly string[], boardIndex: number, ownerStat: number, lineBytes: ByteString): string[] {
  const hash = hashString(lineBytes)
  return ignored.filter((id) => {
    const p = parseLintId(id)
    return p !== null && p.board === boardIndex && p.stat === ownerStat && p.hash === hash
  })
}

/**
 * The base of a lint finding ID: the ID without its batch suffix ('#2'), so
 * the findings of one rule on identical lines of a program share it; null
 * for IDs that are not lint IDs.
 */
export function lintBaseId(id: string): string | null {
  if (!id.startsWith('o|')) return null
  const hash = id.lastIndexOf('#')
  return hash > id.lastIndexOf('|') ? id.slice(0, hash) : id
}

/**
 * The "Ignore on this line" keys (doc.meta.suppressions) that hide the lint
 * finding `id` (`o|RULE|board|stat|x,y|hash`): its program's keys for that
 * rule on the lines whose bytes have the ID's hash. Unignore in Problems
 * removes them.
 */
export function suppressionKeysForLintId(world: World, keys: readonly string[], id: string): string[] {
  const p = parseLintId(id)
  if (!p) return []
  const prefix = `oop:${p.board}:${p.stat}:${p.rule}:`
  const mine = keys.filter((k) => k.startsWith(prefix))
  if (mine.length === 0) return []
  const code = world.boards[p.board]?.stats[p.stat]?.code ?? ''
  const editorLines = programEditorText(code).split('\n')
  const hashes = new Set<string>()
  code.split('\r').forEach((bytes, line) => {
    const text = editorLines[line]
    if (text !== undefined && hashString(bytes) === p.hash) hashes.add(lineHash(text))
  })
  return mine.filter((k) => hashes.has(k.slice(prefix.length)))
}
