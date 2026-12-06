/**
 * Hidden lint findings, shared by the Code panel and the diagnostics feed so
 * that hiding a finding in either place hides it everywhere (UI-SPEC §11.5,
 * §14.3):
 *
 * - "Ignore on this line" (Code panel) stores `oop:p<pid>:<rule>:<lineHash>`
 *   keys in doc.meta.suppressions (never in the program bytes): the
 *   program's identity (state/identity.ts), the rule and a hash of the line's
 *   text. The analyser passes them to core `lintStat`, so the finding leaves
 *   Problems, the ProblemsPill counts and board summaries too.
 * - "Ignore" (Problems) stores the finding's ID (`o|RULE|p<pid>|hash`) in
 *   doc.meta.ignoredDiagnostics; the Code panel turns those IDs back into
 *   line suppressions for its own lint.
 *
 * Both name the program, so they follow it wherever its code goes (reorder,
 * Move, Cut + Paste, another board, a bind group's new owner) and never
 * attach to another program. A program without identity (pure calls on
 * id-less worlds) is named by position instead: `oop:board:stat:…` and
 * `o|RULE|board|stat|x,y|hash`.
 *
 * Core never suppresses ERRORs (lint `applySuppressions`). Pure.
 */

import type { Board, ByteString, World } from '../../core/model'
import { bstrToUnicode } from '../../core/cp437'
import type { OopSuppression } from '../../core/oop'
import { boardIdentity, locateProgram, programIdAt } from '../identity'
import { hashString, lintOwnerField } from './ids'
import { parseIdentityField, programField } from './identityKeys'

/** FNV-1a hash of a line's editor text (base 36), so suppressions follow the line when lines move. */
export function lineHash(lineText: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < lineText.length; i++) {
    h ^= lineText.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36)
}

/**
 * How the keys and IDs of one program name it: `key` is the owner field of
 * its "Ignore on this line" keys (`p<pid>`, or `board:stat` without
 * identity), `id` the owner field of its lint finding IDs (`p<pid>`, or
 * `board|stat|x,y`). `ownerStat` is the program's code owner.
 */
export interface ProgramOwner {
  readonly key: string
  readonly id: string
}

export function programOwner(world: World, boardIndex: number, ownerStat: number): ProgramOwner {
  const pid = programIdAt(world.boards[boardIndex], ownerStat)
  if (pid !== undefined) {
    const f = programField(pid)
    return { key: f, id: f }
  }
  return { key: `${boardIndex}:${ownerStat}`, id: lintOwnerField(world, boardIndex, ownerStat) }
}

/** The meta key of a suppression: the program (ProgramOwner.key) + rule + line hash (of the editor text line). */
export function suppressionKey(owner: string, rule: string, lineText: string): string {
  return `oop:${owner}:${rule}:${lineHash(lineText)}`
}

/** The owner field of a suppression key, or null for other strings. */
function keyOwner(key: string): string | null {
  if (!key.startsWith('oop:')) return null
  const parts = key.split(':')
  if (parts.length === 4) return parseIdentityField(parts[1]) ? (parts[1] as string) : null
  if (parts.length === 5 && /^\d+$/.test(parts[1] as string) && /^\d+$/.test(parts[2] as string)) return `${parts[1]}:${parts[2]}`
  return null
}

/** The suppression keys the lint of one board depends on (its programs' keys), as a cache key ('' when none). */
export function boardSuppressionKey(keys: readonly string[], board: Board | undefined, boardIndex: number): string {
  if (keys.length === 0) return ''
  const pids = board ? boardIdentity(board).pids : null
  const positional = `${boardIndex}:`
  return keys
    .filter((k) => {
      const o = keyOwner(k)
      if (o === null) return false
      const p = parseIdentityField(o)
      return p ? p.kind === 'p' && pids !== null && pids.has(p.id) : o.startsWith(positional)
    })
    .join('\u0000')
}

/** The suppressions of a program for lintCode, from the meta keys; `text` is the editor text (lines split at '\n'); `owner` ProgramOwner.key. */
export function suppressionsFor(text: string, keys: readonly string[], owner: string): OopSuppression[] {
  const prefix = `oop:${owner}:`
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
export function codeSuppressions(code: ByteString, keys: readonly string[], owner: string): OopSuppression[] {
  const prefix = `oop:${owner}:`
  if (!keys.some((k) => k.startsWith(prefix))) return []
  return suppressionsFor(programEditorText(code), keys, owner)
}

/** A lint finding ID taken apart (`o|RULE|<owner>|hash[#n]`, owner = ProgramOwner.id); null for other IDs. */
export function parseLintId(id: string): { readonly rule: string; readonly owner: string; readonly hash: string } | null {
  if (!id.startsWith('o|')) return null
  const parts = id.split('|')
  const rule = parts[1] ?? ''
  let owner: string
  if (parts.length === 4 && parseIdentityField(parts[2])) owner = parts[2] as string
  else if (parts.length === 6 && /^\d+$/.test(parts[2] as string) && /^\d+$/.test(parts[3] as string)) owner = parts.slice(2, 5).join('|')
  else return null
  const last = parts[parts.length - 1] as string
  const hash = last.includes('#') ? last.slice(0, last.indexOf('#')) : last
  return rule && hash ? { rule, owner, hash } : null
}

/**
 * Lint findings of one program hidden from Problems (doc.meta.ignoredDiagnostics),
 * as line suppressions for the Code panel's lint. `code` is the program bytes
 * (lines end at CR); `owner` its ProgramOwner.id.
 */
export function ignoredLintSuppressions(code: ByteString, ignored: readonly string[], owner: string): OopSuppression[] {
  const wanted = new Map<string, Set<string>>()
  for (const id of ignored) {
    const p = parseLintId(id)
    if (!p || p.owner !== owner) continue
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
 * one line of a program (`owner`: ProgramOwner.id): what the Code panel
 * removes with the line's suppressions.
 */
export function ignoredIdsOnLine(ignored: readonly string[], owner: string, lineBytes: ByteString): string[] {
  const hash = hashString(lineBytes)
  return ignored.filter((id) => {
    const p = parseLintId(id)
    return p !== null && p.owner === owner && p.hash === hash
  })
}

/**
 * The base of a finding ID: the ID without its batch suffix ('#2'), so the
 * findings of one rule on identical lines of a program share it; null for
 * IDs that are not lint IDs.
 */
export function lintBaseId(id: string): string | null {
  if (!id.startsWith('o|')) return null
  const hash = id.lastIndexOf('#')
  return hash > id.lastIndexOf('|') ? id.slice(0, hash) : id
}

/** Any ignore entry without its batch suffix ('#2'): lint and validator IDs; other keys as they are. */
export function entryBaseId(id: string): string {
  if (!id.startsWith('o|') && !id.startsWith('v|')) return id
  const hash = id.lastIndexOf('#')
  return hash > id.lastIndexOf('|') ? id.slice(0, hash) : id
}

/**
 * The "Ignore on this line" keys (doc.meta.suppressions) that hide the lint
 * finding `id`: its program's keys for that rule on the lines whose bytes
 * have the ID's hash. Unignore in Problems removes them.
 */
export function suppressionKeysForLintId(world: World, keys: readonly string[], id: string): string[] {
  const p = parseLintId(id)
  if (!p) return []
  let keyOwnerField: string
  let code: ByteString
  const ident = parseIdentityField(p.owner)
  if (ident) {
    keyOwnerField = p.owner
    const at = locateProgram(world, ident.id)
    code = at ? (world.boards[at.boardIndex]?.stats[at.statIndex]?.code ?? '') : ''
  } else {
    const [b, s] = p.owner.split('|')
    keyOwnerField = `${b}:${s}`
    code = world.boards[Number(b)]?.stats[Number(s)]?.code ?? ''
  }
  const prefix = `oop:${keyOwnerField}:${p.rule}:`
  const mine = keys.filter((k) => k.startsWith(prefix))
  if (mine.length === 0) return []
  const editorLines = programEditorText(code).split('\n')
  const hashes = new Set<string>()
  code.split('\r').forEach((bytes, line) => {
    const text = editorLines[line]
    if (text !== undefined && hashString(bytes) === p.hash) hashes.add(lineHash(text))
  })
  return mine.filter((k) => hashes.has(k.slice(prefix.length)))
}

/** The programs "Ignore on this line" keys name, located in `world`: board → code owners (keys of absent programs skipped). */
export function suppressedPrograms(world: World, keys: readonly string[]): Map<number, Set<number>> {
  const out = new Map<number, Set<number>>()
  const add = (b: number, s: number): void => {
    const set = out.get(b) ?? new Set<number>()
    set.add(s)
    out.set(b, set)
  }
  for (const k of keys) {
    const o = keyOwner(k)
    if (o === null) continue
    const ident = parseIdentityField(o)
    if (ident) {
      if (ident.kind !== 'p') continue
      const at = locateProgram(world, ident.id)
      if (at) add(at.boardIndex, at.statIndex)
    } else {
      const [b, s] = o.split(':')
      add(Number(b), Number(s))
    }
  }
  return out
}
