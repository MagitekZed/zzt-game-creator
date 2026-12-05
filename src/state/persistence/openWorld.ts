/**
 * Reading a dropped / picked file into a world, with every outcome of
 * UI-SPEC §15.3 and §19 in plain language. Parsing is core `parseWorld` /
 * `parseBrd`; this module only classifies the result.
 */

import { WORLD_HEADER_SIZE } from '../../core/model'
import type { World } from '../../core/model'
import { readU16 } from '../../core/bytes'
import { FormatError, ISSUE, parseWorld, serializeBoard } from '../../core/format'
import type { FormatIssue } from '../../core/format'
import { bstrToUnicode } from '../../core/cp437'
import { fileKind, firstBytesHex } from './naming'
import type { FileKind } from './naming'

export type OpenAnalysis =
  | {
      readonly kind: 'world'
      readonly world: World
      readonly issues: readonly FormatIssue[]
      /** Boards cut short (opaque, read-only): ask before opening (§19). */
      readonly truncated: readonly TruncatedBoard[]
    }
  | { readonly kind: 'sav'; readonly world: World; readonly issues: readonly FormatIssue[] }
  | { readonly kind: 'brd' }
  | { readonly kind: 'error'; readonly title: string; readonly message: string; readonly detail?: string }

export interface TruncatedBoard {
  readonly index: number
  readonly title: string
  /** Bytes the board's length prefix announces, and bytes the file still has (null when the prefix is intact). */
  readonly expected: number | null
  readonly found: number | null
  /** The reader's explanation. */
  readonly message: string
}

/** Each board block's announced and available length, walking the length prefixes after the 512-byte header (01 §2). */
function blockLengths(bytes: Uint8Array, count: number): { declared: number; avail: number }[] {
  const out: { declared: number; avail: number }[] = []
  let pos = WORLD_HEADER_SIZE
  for (let i = 0; i < count && bytes.length - pos >= 2; i++) {
    const declared = readU16(bytes, pos)
    pos += 2
    const avail = Math.min(declared, bytes.length - pos)
    out.push({ declared, avail })
    pos += avail
  }
  return out
}

function truncatedBoards(world: World, issues: readonly FormatIssue[], bytes: Uint8Array): TruncatedBoard[] {
  const lengths = blockLengths(bytes, world.boards.length)
  return issues
    .filter((i) => i.code === ISSUE.BOARD_TRUNCATED && i.board !== undefined)
    .map((i) => {
      const index = i.board as number
      const len = lengths[index]
      const cut = len !== undefined && len.avail < len.declared
      return {
        index,
        title: bstrToUnicode(world.boards[index]?.title ?? ''),
        expected: cut ? len.declared : null,
        found: cut ? len.avail : null,
        message: i.message,
      }
    })
}

/**
 * Classifies a file by extension and content. `.brd` is left to the board
 * import flow; `.sav` parses like a world but is opened as a copy (SavDialog);
 * anything else is parsed as a world (an unknown extension still gets a try).
 */
export function analyzeOpen(fileName: string, bytes: Uint8Array): OpenAnalysis {
  const kind: FileKind | null = fileKind(fileName)
  if (kind === 'brd') return { kind: 'brd' }
  if (kind === null) {
    return {
      kind: 'error',
      title: 'Not a ZZT file',
      message: `${fileName} isn't a ZZT file. ZZT worlds end in .ZZT; boards end in .BRD and saved games in .SAV.`,
    }
  }
  let parsed: { world: World; issues: FormatIssue[] }
  try {
    parsed = parseWorld(bytes)
  } catch (e) {
    if (e instanceof FormatError) {
      if (e.code === 'super-zzt') {
        return {
          kind: 'error',
          title: 'Made for Super ZZT',
          message: `${fileName} is a Super ZZT world, which this editor doesn't support. ZZT 3.2 can't load it either.`,
        }
      }
      const hex = bytes.length >= 2 ? firstBytesHex(bytes) : bytes.length === 1 ? firstBytesHex(bytes, 1) : 'none (the file is empty)'
      return {
        kind: 'error',
        title: "This doesn't look like a ZZT world",
        message:
          bytes.length < 512
            ? `${fileName} is only ${bytes.length.toLocaleString('en-US')} bytes long; every ZZT world starts with a 512-byte header.`
            : `${fileName} doesn't start the way ZZT worlds do, so ZZT 3.2 would refuse to load it.`,
        detail: `First bytes ${hex} (ZZT 3.2 worlds start with FF FF).`,
      }
    }
    throw e
  }
  if (kind === 'sav') return { kind: 'sav', world: parsed.world, issues: parsed.issues }
  return { kind: 'world', world: parsed.world, issues: parsed.issues, truncated: truncatedBoards(parsed.world, parsed.issues, bytes) }
}

/** Issues worth a "problems ZZT may trip on" banner: errors and warnings (info-level bytes are harmless). */
export function seriousIssues(issues: readonly FormatIssue[]): FormatIssue[] {
  return issues.filter((i) => i.severity === 'error' || i.severity === 'warning')
}

export function hasLegacyHeader(issues: readonly FormatIssue[]): boolean {
  return issues.some((i) => i.code === ISSUE.LEGACY_HEADER)
}

/** IsSave set in a .ZZT, or the SECRET flag: protected from ZZT's own editor (§15.3). */
export function isProtectedWorld(world: World): boolean {
  return world.info.isSave !== 0 || world.info.flags.some((f) => f.toUpperCase() === 'SECRET')
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/**
 * How many boards a preserve-mode save rewrites (their bytes differ from
 * the file they came from): boards created here, and edited boards.
 */
export function boardsRewritten(world: World): number {
  let n = 0
  for (const b of world.boards) {
    if (!b.raw) {
      n++
      continue
    }
    if (b.parseError !== undefined) continue
    try {
      if (!sameBytes(serializeBoard(b, 'preserve'), b.raw.block)) n++
    } catch {
      n++
    }
  }
  return n
}
