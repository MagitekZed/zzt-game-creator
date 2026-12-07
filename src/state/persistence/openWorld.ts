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
import { bstrToUnicode, CP437_TO_UNICODE } from '../../core/cp437'
import { fileKind, firstBytesHex, upcase } from './naming'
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

/** Signature of a zip archive's local file header, "PK\x03\x04": the first bytes of any .zip that holds a file (APPNOTE 4.3.7). */
const ZIP_LOCAL_HEADER = 0x04034b50
/** End-of-central-directory record "PK\x05\x06" (APPNOTE 4.3.16): 22 bytes plus a comment of up to 65,535. */
const ZIP_END = 0x06054b50
const ZIP_END_SIZE = 22
/** Central directory file header "PK\x01\x02" (APPNOTE 4.3.12): 46 bytes, then name, extra field, comment. */
const ZIP_CENTRAL = 0x02014b50
const ZIP_CENTRAL_SIZE = 46

function u32le(bytes: Uint8Array, at: number): number {
  return (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0
}

/** True when the bytes start like a zip archive ("PK\x03\x04"), whatever the file is called. */
export function isZipBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && u32le(bytes, 0) === ZIP_LOCAL_HEADER
}

/**
 * The file names a zip archive lists, read from its central directory without
 * unpacking anything: paths are cut to the file name and folders are left out.
 * Null when there is no readable directory (a cut-short download, ZIP64, or
 * not a zip at all).
 */
export function zipEntryNames(bytes: Uint8Array): string[] | null {
  let end = -1
  for (let p = bytes.length - ZIP_END_SIZE, stop = Math.max(0, p - 0xffff); p >= stop; p--) {
    if (u32le(bytes, p) === ZIP_END) {
      end = p
      break
    }
  }
  if (end < 0) return null
  const count = readU16(bytes, end + 10)
  let p = u32le(bytes, end + 16)
  const names: string[] = []
  for (let i = 0; i < count; i++) {
    if (p + ZIP_CENTRAL_SIZE > bytes.length || u32le(bytes, p) !== ZIP_CENTRAL) return null
    const utf8 = (readU16(bytes, p + 8) & 0x0800) !== 0 // general purpose bit 11: the name is UTF-8, else CP437
    const nameLen = readU16(bytes, p + 28)
    const next = p + ZIP_CENTRAL_SIZE + nameLen + readU16(bytes, p + 30) + readU16(bytes, p + 32)
    if (p + ZIP_CENTRAL_SIZE + nameLen > bytes.length) return null
    const raw = bytes.subarray(p + ZIP_CENTRAL_SIZE, p + ZIP_CENTRAL_SIZE + nameLen)
    const path = utf8 ? new TextDecoder().decode(raw) : Array.from(raw, (b) => (b < 0x80 ? String.fromCharCode(b) : CP437_TO_UNICODE[b])).join('')
    const base = path.replace(/^.*[\\/]/, '')
    if (base.length > 0) names.push(base)
    p = next
  }
  return names
}

/**
 * "zzt.zip is a zip archive. Unzip it first, then open TOWN.ZZT or another
 * .ZZT file from it." Names a world the archive lists (TOWN.ZZT first, as in
 * Epic's own archive), else a board or saved game, else any .ZZT file.
 */
export function zipOpenMessage(fileName: string, bytes: Uint8Array): string {
  const names = zipEntryNames(bytes)
  const lead = `${fileName} is a zip archive. Unzip it first, then open`
  if (names === null) return `${lead} a .ZZT file from it.`
  const worlds = names.filter((n) => fileKind(n) === 'zzt')
  if (worlds.length > 0) {
    const pick = worlds.find((n) => upcase(n) === 'TOWN.ZZT') ?? worlds[0]
    return `${lead} ${pick}${worlds.length > 1 ? ' or another .ZZT file' : ''} from it.`
  }
  const other = names.find((n) => fileKind(n) === 'brd' || fileKind(n) === 'sav')
  if (other !== undefined) return `${lead} ${other} from it.`
  return `${fileName} is a zip archive with no ZZT files in it (.ZZT, .BRD or .SAV).`
}

/**
 * Classifies a file by extension and content. A zip archive (by extension, or
 * by its "PK\x03\x04" bytes when misnamed) gets an unzip hint; `.brd` is left
 * to the board import flow; `.sav` parses like a world but is opened as a copy
 * (SavDialog); `.zzt` is parsed as a world; any other extension is refused.
 */
export function analyzeOpen(fileName: string, bytes: Uint8Array): OpenAnalysis {
  const kind: FileKind | null = fileKind(fileName)
  if (kind === 'zip' || isZipBytes(bytes)) return { kind: 'error', title: 'This is a zip archive', message: zipOpenMessage(fileName, bytes) }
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
