/**
 * Test helpers for the format package: byte-by-byte builders that do NOT use
 * the writer under test (so synthetic files are independent of it), model
 * builders, a seeded PRNG and a semantic comparison.
 *
 * Layouts follow docs/research/01-file-format.md §1.1, §3.1, §4.1, §4.5, §4.7.
 */

import { BOARD_TILES, MAX_FLAG, resolveCode } from '../model'
import type { Board, ByteString, Stat, World, WorldInfo } from '../model'

// ---------------------------------------------------------------------------
// Little-endian byte assembly
// ---------------------------------------------------------------------------

export function le16(v: number): number[] {
  const u = v & 0xffff
  return [u & 0xff, u >>> 8]
}

export function ascii(s: string): number[] {
  return Array.from(s, (c) => c.charCodeAt(0) & 0xff)
}

/** A string[capacity] field: length byte, characters, then `tail` bytes (default zeros) up to capacity. */
export function pstr(text: string, capacity: number, opts: { length?: number; tail?: number[] } = {}): number[] {
  const chars = ascii(text)
  const out = [opts.length ?? chars.length, ...chars]
  const tail = opts.tail ?? []
  for (let i = 0; out.length < capacity + 1; i++) out.push(tail[i] ?? 0)
  return out.slice(0, capacity + 1)
}

export function concat(...parts: Array<ArrayLike<number>>): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(total)
  let at = 0
  for (const p of parts) {
    out.set(Array.from(p), at)
    at += p.length
  }
  return out
}

/** Triples (count, element, color) as bytes. */
export function rleBytes(runs: Array<[number, number, number]>): number[] {
  return runs.flat()
}

/**
 * The RLE of an all-Empty (0/0) board with the player tile (4, 0x1F) at
 * (30,12), as ZZT writes it (01 §11: 255, 255, 179, player, 255, 255, 255, 45).
 */
export const DEFAULT_RLE: Array<[number, number, number]> = [
  [255, 0, 0],
  [255, 0, 0],
  [179, 0, 0],
  [1, 4, 0x1f],
  [255, 0, 0],
  [255, 0, 0],
  [255, 0, 0],
  [45, 0, 0],
]

export interface InfoSpec {
  maxShots?: number
  isDark?: number
  exits?: number[]
  reenter?: number
  message?: string
  messageLength?: number
  messageTail?: number[]
  startX?: number
  startY?: number
  timeLimit?: number
  pad?: number[]
}

/** 86-byte TBoardInfo (01 §4.5). */
export function boardInfoBytes(spec: InfoSpec = {}): number[] {
  const exits = spec.exits ?? [0, 0, 0, 0]
  const out = [
    spec.maxShots ?? 255,
    spec.isDark ?? 0,
    exits[0] ?? 0,
    exits[1] ?? 0,
    exits[2] ?? 0,
    exits[3] ?? 0,
    spec.reenter ?? 0,
    ...pstr(spec.message ?? '', 58, { length: spec.messageLength, tail: spec.messageTail }),
    spec.startX ?? 0,
    spec.startY ?? 0,
    ...le16(spec.timeLimit ?? 0),
  ]
  const pad = spec.pad ?? []
  for (let i = 0; i < 16; i++) out.push(pad[i] ?? 0)
  return out
}

export interface StatSpec {
  x?: number
  y?: number
  stepX?: number
  stepY?: number
  cycle?: number
  p1?: number
  p2?: number
  p3?: number
  follower?: number
  leader?: number
  underElement?: number
  underColor?: number
  pointer?: number[]
  dataPos?: number
  dataLen?: number
  unk?: number[]
  /** Code bytes appended after the record (only when given). */
  code?: string
}

/** 33-byte TStat (01 §4.7) followed by `code` if given. */
export function statBytes(spec: StatSpec = {}): number[] {
  const ptr = spec.pointer ?? [0, 0, 0, 0]
  const unk = spec.unk ?? []
  const code = spec.code === undefined ? [] : ascii(spec.code)
  const dataLen = spec.dataLen ?? code.length
  const rec = [
    spec.x ?? 30,
    spec.y ?? 12,
    ...le16(spec.stepX ?? 0),
    ...le16(spec.stepY ?? 0),
    ...le16(spec.cycle ?? 1),
    spec.p1 ?? 0,
    spec.p2 ?? 0,
    spec.p3 ?? 0,
    ...le16(spec.follower ?? -1),
    ...le16(spec.leader ?? -1),
    spec.underElement ?? 0,
    spec.underColor ?? 0,
    ptr[0] ?? 0,
    ptr[1] ?? 0,
    ptr[2] ?? 0,
    ptr[3] ?? 0,
    ...le16(spec.dataPos ?? 0),
    ...le16(dataLen),
  ]
  for (let i = 0; i < 8; i++) rec.push(unk[i] ?? 0)
  return [...rec, ...code]
}

export interface BlockSpec {
  title?: string
  titleLength?: number
  titleTail?: number[]
  rle?: Array<[number, number, number]>
  /** Raw RLE bytes, used instead of `rle` (for malformed data). */
  rleRaw?: number[]
  info?: InfoSpec
  /** Overrides stats.length - 1. */
  statCount?: number
  stats?: StatSpec[]
  surplus?: number[]
}

/** A board block (without its length prefix), assembled field by field. */
export function boardBlock(spec: BlockSpec = {}): Uint8Array {
  const stats = spec.stats ?? [{}]
  return concat(
    pstr(spec.title ?? '', 50, { length: spec.titleLength, tail: spec.titleTail }),
    spec.rleRaw ?? rleBytes(spec.rle ?? DEFAULT_RLE),
    boardInfoBytes(spec.info),
    le16(spec.statCount ?? stats.length - 1),
    ...stats.map(statBytes),
    spec.surplus ?? [],
  )
}

export interface WorldInfoSpec {
  ammo?: number
  gems?: number
  keys?: number[]
  health?: number
  currentBoard?: number
  torches?: number
  torchTicks?: number
  energizerTicks?: number
  unk1?: number
  score?: number
  name?: string
  nameLength?: number
  nameTail?: number[]
  flags?: string[]
  boardTimeSec?: number
  boardTimeHsec?: number
  isSave?: number
  pad?: number[]
}

/** 275-byte TWorldInfo (01 §3.1, record offsets). */
export function worldInfoBytes(spec: WorldInfoSpec = {}): number[] {
  const keys = spec.keys ?? []
  const out = [
    ...le16(spec.ammo ?? 0),
    ...le16(spec.gems ?? 0),
    ...Array.from({ length: 7 }, (_, i) => keys[i] ?? 0),
    ...le16(spec.health ?? 100),
    ...le16(spec.currentBoard ?? 0),
    ...le16(spec.torches ?? 0),
    ...le16(spec.torchTicks ?? 0),
    ...le16(spec.energizerTicks ?? 0),
    ...le16(spec.unk1 ?? 0),
    ...le16(spec.score ?? 0),
    ...pstr(spec.name ?? '', 20, { length: spec.nameLength, tail: spec.nameTail }),
  ]
  const flags = spec.flags ?? []
  for (let i = 0; i < 10; i++) out.push(...pstr(flags[i] ?? '', 20))
  out.push(...le16(spec.boardTimeSec ?? 0), ...le16(spec.boardTimeHsec ?? 0), spec.isSave ?? 0)
  const pad = spec.pad ?? []
  for (let i = 0; i < 14; i++) out.push(pad[i] ?? 0)
  return out
}

export interface WorldSpec {
  /** 'zzt32' (default) writes -1 then BoardCount; 'legacy' writes BoardCount at offset 0. */
  layout?: 'zzt32' | 'legacy'
  /** Raw first int16 (overrides the layout's marker). */
  marker?: number
  /** Overrides blocks.length - 1. */
  boardCount?: number
  info?: WorldInfoSpec
  /** Non-zero bytes in the header padding (offset -> value). */
  headerJunk?: Record<number, number>
  blocks: Uint8Array[]
  /** Per-block length prefix overrides. */
  declaredLengths?: Array<number | undefined>
  trailing?: number[]
}

/** A whole world file assembled byte by byte (01 §2-§3). */
export function worldBytes(spec: WorldSpec): Uint8Array {
  const header = new Uint8Array(512)
  const layout = spec.layout ?? 'zzt32'
  const count = spec.boardCount ?? spec.blocks.length - 1
  const infoAt = layout === 'legacy' ? 2 : 4
  if (layout === 'legacy') {
    header.set(le16(spec.marker ?? count), 0)
  } else {
    header.set(le16(spec.marker ?? -1), 0)
    header.set(le16(count), 2)
  }
  header.set(worldInfoBytes(spec.info), infoAt)
  for (const [off, v] of Object.entries(spec.headerJunk ?? {})) header[Number(off)] = v
  const parts: Array<ArrayLike<number>> = [header]
  spec.blocks.forEach((b, i) => {
    parts.push(le16(spec.declaredLengths?.[i] ?? b.length), b)
  })
  parts.push(spec.trailing ?? [])
  return concat(...parts)
}

// ---------------------------------------------------------------------------
// Model builders
// ---------------------------------------------------------------------------

export function makeStat(partial: Partial<Stat> = {}): Stat {
  return {
    x: 30,
    y: 12,
    stepX: 0,
    stepY: 0,
    cycle: 1,
    p1: 0,
    p2: 0,
    p3: 0,
    follower: -1,
    leader: -1,
    underElement: 0,
    underColor: 0,
    dataPos: 0,
    code: '',
    bindIndex: 0,
    ...partial,
  }
}

/** An all-Empty board with the player at (30,12) and only the player stat (01 §11). */
export function makeBoard(partial: Partial<Board> = {}): Board {
  const elements = new Uint8Array(BOARD_TILES)
  const colors = new Uint8Array(BOARD_TILES)
  const p = (12 - 1) * 60 + (30 - 1)
  elements[p] = 4
  colors[p] = 0x1f
  return {
    title: '',
    elements,
    colors,
    info: {
      maxShots: 255,
      isDark: 0,
      exits: [0, 0, 0, 0],
      reenterWhenZapped: 0,
      message: '',
      startPlayerX: 30,
      startPlayerY: 12,
      timeLimitSec: 0,
    },
    stats: [makeStat()],
    ...partial,
  }
}

export function makeWorldInfo(partial: Partial<WorldInfo> = {}): WorldInfo {
  return {
    ammo: 0,
    gems: 0,
    keys: [0, 0, 0, 0, 0, 0, 0],
    health: 100,
    currentBoard: 0,
    torches: 0,
    torchTicks: 0,
    energizerTicks: 0,
    unk1: 0,
    score: 0,
    name: '',
    flags: Array.from({ length: MAX_FLAG }, () => ''),
    boardTimeSec: 0,
    boardTimeHsec: 0,
    isSave: 0,
    ...partial,
  }
}

export function makeWorld(boards: Board[], info: Partial<WorldInfo> = {}): World {
  return { headerFormat: 'zzt32', info: makeWorldInfo(info), boards }
}

// ---------------------------------------------------------------------------
// Semantic comparison
// ---------------------------------------------------------------------------

/** Lowest index of the bind group a stat belongs to (its own index if unbound), or -1 for an invalid bind. */
function bindRoot(stats: readonly Stat[], i: number): number {
  let j = i
  for (let guard = 0; guard <= stats.length; guard++) {
    const k = stats[j]?.bindIndex ?? 0
    if (k <= 0) return j
    if (k >= j) return -1
    j = k
  }
  return -1
}

/**
 * What the engine sees of a stat: every field, the code it runs and the
 * owner of its code. bindIndex itself is not compared because clean mode
 * rewrites ZZT-style highest-k references to the owner (01 §4.8).
 */
export function semanticStat(stats: readonly Stat[], i: number, board: Board): Record<string, unknown> {
  const s = stats[i] as Stat
  const root = bindRoot(stats, i)
  return {
    x: s.x,
    y: s.y,
    stepX: s.stepX,
    stepY: s.stepY,
    cycle: s.cycle,
    p1: s.p1,
    p2: s.p2,
    p3: s.p3,
    follower: s.follower,
    leader: s.leader,
    underElement: s.underElement,
    underColor: s.underColor,
    dataPos: s.dataPos,
    codeOwner: root === i ? 'own' : root,
    invalidBind: root < 0 ? s.bindIndex : 0,
    code: resolveCode(board, i),
  }
}

export function semanticBoard(board: Board): Record<string, unknown> {
  return {
    title: board.title,
    elements: Array.from(board.elements),
    colors: Array.from(board.colors),
    info: { ...board.info, exits: [...board.info.exits] },
    stats: board.stats.map((_, i) => semanticStat(board.stats, i, board)),
    opaque: board.parseError !== undefined,
  }
}

/** Semantic view of a world. Info.unk1 is excluded: clean export zeroes it (01 §10). */
export function semanticWorld(world: World): Record<string, unknown> {
  const { unk1: _unk1, ...info } = world.info
  void _unk1
  return { info: { ...info, keys: [...info.keys], flags: [...info.flags] }, boards: world.boards.map(semanticBoard) }
}

// ---------------------------------------------------------------------------
// Seeded PRNG (mulberry32) for reproducible property tests
// ---------------------------------------------------------------------------

export interface Rng {
  next(): number
  int(lo: number, hi: number): number
  pick<T>(items: readonly T[]): T
  chance(p: number): boolean
  bytes(n: number, lo?: number, hi?: number): ByteString
}

export function makeRng(seed: number): Rng {
  let a = seed >>> 0
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (lo: number, hi: number): number => lo + Math.floor(next() * (hi - lo + 1))
  return {
    next,
    int,
    pick: <T,>(items: readonly T[]): T => items[int(0, items.length - 1)] as T,
    chance: (p: number) => next() < p,
    bytes: (n: number, lo = 0, hi = 255) => {
      let s = ''
      for (let i = 0; i < n; i++) s += String.fromCharCode(int(lo, hi))
      return s
    },
  }
}
