/**
 * Stats tab rows, filter grammar and view-only sorting (UI-SPEC §10.5).
 *
 * Filter terms (AND-ed, case-insensitive): a word matches the element name
 * or an object's @name (`lion`, `guard`); `@guard` matches object names only;
 * `#7` a stat index; `cyc:0` / `speed>3`, `code>1000`, `x:12`, `y<5`,
 * `p1:4`, `p2>0`, `p3:2` compare numbers (`:` and `=` mean equal, plus `<`,
 * `>`, `<=`, `>=`).
 */

import type { Board, Stat } from '../../../core/model'
import { inBoard, resolveCode, tileIndex } from '../../../core/model'
import { E, getElement } from '../../../core/elements'
import { bstrToUnicode } from '../../../core/cp437'
import { programName } from '../../../core/oop'
import { bindGroupOf } from '../../../core/ops'
import { statElement } from '../../../core/validate/util'

export interface StatRow {
  readonly index: number
  readonly stat: Stat
  /** Element whose behaviour the stat has (its tile; see core statElement), -1 off-board. */
  readonly element: number
  readonly elementName: string
  /** Effective object @name (ZZT's first word), or ''. */
  readonly objectName: string
  readonly x: number
  readonly y: number
  readonly onBoard: boolean
  readonly isPlayer: boolean
  /** The engine's message-timer stat at (0, 0). */
  readonly isTimer: boolean
  readonly cycle: number
  /** Bytes of the code this stat runs (own or shared). */
  readonly codeBytes: number
  /** Shares code with other stats (bind group size > 1). */
  readonly shared: number
  readonly locked: boolean
  /** Other stat indices on the same cell. */
  readonly stackedWith: readonly number[]
  /** Centipede leader/follower links set. */
  readonly linked: boolean
  /** Passage destination (P3) for passages. */
  readonly passageTo: number | null
}

const CODE_ELEMENTS = new Set<number>([E.OBJECT, E.SCROLL])

export function canHaveCode(element: number): boolean {
  return CODE_ELEMENTS.has(element)
}

export function buildStatRows(board: Board): StatRow[] {
  const byCell = new Map<number, number[]>()
  board.stats.forEach((s, i) => {
    if (!inBoard(s.x, s.y)) return
    const k = tileIndex(s.x, s.y)
    const list = byCell.get(k)
    if (list) list.push(i)
    else byCell.set(k, [i])
  })
  return board.stats.map((stat, index) => {
    const onBoard = inBoard(stat.x, stat.y)
    const element = onBoard ? statElement(board, index) : -1
    const code = resolveCode(board, index)
    const name = canHaveCode(element) ? programName(code) : null
    let shared = 1
    try {
      shared = bindGroupOf(board, index).length
    } catch {
      shared = 1
    }
    const cell = onBoard ? (byCell.get(tileIndex(stat.x, stat.y)) ?? []) : []
    return {
      index,
      stat,
      element,
      elementName: element < 0 ? (stat.x === 0 && stat.y === 0 ? 'Message timer' : 'Off-board stat') : getElement(element).displayName,
      objectName: name ? bstrToUnicode(name) : '',
      x: stat.x,
      y: stat.y,
      onBoard,
      isPlayer: index === 0,
      isTimer: index > 0 && stat.x === 0 && stat.y === 0,
      cycle: stat.cycle,
      codeBytes: code.length,
      shared,
      locked: element === E.OBJECT && stat.p2 !== 0,
      stackedWith: cell.filter((i) => i !== index),
      linked: stat.leader !== -1 || stat.follower !== -1,
      passageTo: element === E.PASSAGE ? stat.p3 : null,
    }
  })
}

/** Row name as shown: objects '@guard', passages 'Passage → 4', others the element name. */
export function rowName(r: StatRow): string {
  if (r.objectName) return `@${r.objectName.toLowerCase()}`
  if (r.passageTo !== null) return `Passage → ${r.passageTo}`
  return r.elementName
}

type Cmp = '=' | '<' | '>' | '<=' | '>='

interface NumTerm {
  readonly key: 'cyc' | 'code' | 'x' | 'y' | 'p1' | 'p2' | 'p3'
  readonly cmp: Cmp
  readonly n: number
}

const KEY_ALIASES: Readonly<Record<string, NumTerm['key']>> = {
  cyc: 'cyc',
  cycle: 'cyc',
  speed: 'cyc',
  code: 'code',
  x: 'x',
  y: 'y',
  p1: 'p1',
  p2: 'p2',
  p3: 'p3',
}

function compare(a: number, cmp: Cmp, b: number): boolean {
  switch (cmp) {
    case '=':
      return a === b
    case '<':
      return a < b
    case '>':
      return a > b
    case '<=':
      return a <= b
    case '>=':
      return a >= b
  }
}

function numOf(r: StatRow, key: NumTerm['key']): number {
  switch (key) {
    case 'cyc':
      return r.cycle
    case 'code':
      return r.codeBytes
    case 'x':
      return r.x
    case 'y':
      return r.y
    default:
      return r.stat[key]
  }
}

export type StatPredicate = (r: StatRow) => boolean

/** Parse the filter text into a predicate (empty text matches everything). */
export function parseStatFilter(text: string): StatPredicate {
  const terms = text.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const preds: StatPredicate[] = terms.map((t): StatPredicate => {
    const m = /^([a-z0-9]+)(<=|>=|:|=|<|>)(-?\d+)$/.exec(t)
    if (m && KEY_ALIASES[m[1]]) {
      const key = KEY_ALIASES[m[1]]
      const cmp = (m[2] === ':' ? '=' : m[2]) as Cmp
      const n = Number(m[3])
      return (r) => compare(numOf(r, key), cmp, n)
    }
    if (/^#\d+$/.test(t)) {
      const n = Number(t.slice(1))
      return (r) => r.index === n
    }
    if (t.startsWith('@')) {
      const w = t.slice(1)
      return (r) => r.objectName.toLowerCase().includes(w)
    }
    return (r) => r.elementName.toLowerCase().includes(t) || r.objectName.toLowerCase().includes(t)
  })
  return (r) => preds.every((p) => p(r))
}

export type SortKey = 'index' | 'name' | 'pos' | 'cycle' | 'code'

export function sortRows(rows: readonly StatRow[], key: SortKey, dir: 1 | -1): StatRow[] {
  const val = (r: StatRow): number | string => {
    switch (key) {
      case 'index':
        return r.index
      case 'name':
        return rowName(r).toLowerCase()
      case 'pos':
        return r.y * 100 + r.x
      case 'cycle':
        return r.cycle
      case 'code':
        return r.codeBytes
    }
  }
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const va = val(a.r)
      const vb = val(b.r)
      const c = typeof va === 'string' && typeof vb === 'string' ? va.localeCompare(vb) : (va as number) - (vb as number)
      return c * dir || a.i - b.i
    })
    .map((x) => x.r)
}

/** Stats on the cells of a selection mask, by element (§10.1 multi-cell summary). */
export function selectionStatCounts(board: Board, mask: Uint8Array): { total: number; byElement: { element: number; name: string; count: number }[] } {
  const counts = new Map<number, number>()
  let total = 0
  board.stats.forEach((s, i) => {
    if (i === 0 || !inBoard(s.x, s.y) || !mask[tileIndex(s.x, s.y)]) return
    total++
    const e = statElement(board, i)
    counts.set(e, (counts.get(e) ?? 0) + 1)
  })
  const byElement = [...counts.entries()]
    .map(([element, count]) => ({ element, name: element < 0 ? 'Off-board' : getElement(element).displayName, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  return { total, byElement }
}

/** Indices of every stat standing on (x, y). */
export function statsAtCell(board: Board, x: number, y: number): number[] {
  const out: number[] = []
  board.stats.forEach((s, i) => {
    if (s.x === x && s.y === y) out.push(i)
  })
  return out
}

/** Objects with code on the board (Bind to… picker), excluding `except`. */
export function bindTargets(board: Board, except: number): { index: number; label: string }[] {
  const out: { index: number; label: string }[] = []
  board.stats.forEach((s, i) => {
    if (i === 0 || i === except || !inBoard(s.x, s.y)) return
    const e = statElement(board, i)
    if (!canHaveCode(e)) return
    const code = resolveCode(board, i)
    if (code === '') return
    const name = programName(code)
    out.push({ index: i, label: `#${i}${name ? ` @${bstrToUnicode(name).toLowerCase()}` : ''} · ${getElement(e).displayName} (${s.x}, ${s.y})` })
  })
  return out
}
