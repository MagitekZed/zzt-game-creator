/**
 * History drawer rows (UI-SPEC §16.1), pure. Newest first:
 * redo-able changes (dimmed) on top, then applied changes, then the
 * starting point. Row `index` is the timeline position `history.jumpTo`
 * takes: change k (1-based) → k; "Start" → 0. The row whose index equals
 * `past.length` is the current position.
 */

import type { HistoryState } from '../../state/slices/history'

export type HistoryKind = 'draw' | 'erase' | 'fill' | 'paste' | 'board' | 'code' | 'world' | 'text' | 'stat' | 'other'

export interface HistoryRow {
  readonly index: number
  readonly label: string
  readonly boardIndex: number | null
  readonly ts: number | null
  readonly kind: HistoryKind
  readonly current: boolean
  /** Undone (can be redone). */
  readonly redoable: boolean
}

const KIND_RULES: readonly (readonly [RegExp, HistoryKind])[] = [
  [/^(draw|paint|place|pencil|line|rect|outline)/i, 'draw'],
  [/^(erase|delete|clear|cut)/i, 'erase'],
  [/^(fill|random fill)/i, 'fill'],
  [/^(paste|move|duplicate|stamp|nudge)/i, 'paste'],
  [/board/i, 'board'],
  [/code|program|rename label|@/i, 'code'],
  [/world|flag|inventory/i, 'world'],
  [/^(type|text)/i, 'text'],
  [/stat|cycle|param|edit/i, 'stat'],
]

export function historyKind(label: string): HistoryKind {
  for (const [re, kind] of KIND_RULES) if (re.test(label)) return kind
  return 'other'
}

export function historyRows(h: Pick<HistoryState, 'past' | 'future'>): HistoryRow[] {
  const position = h.past.length
  const total = h.past.length + h.future.length
  const rows: HistoryRow[] = []
  // future: last element = next redo (change position + 1); first element = the newest undone change.
  for (let k = total; k > position; k--) {
    const e = h.future[total - k]
    rows.push({ index: k, label: e.label, boardIndex: e.boardIndex, ts: e.ts, kind: historyKind(e.label), current: false, redoable: true })
  }
  for (let k = position; k >= 1; k--) {
    const e = h.past[k - 1]
    rows.push({ index: k, label: e.label, boardIndex: e.boardIndex, ts: e.ts, kind: historyKind(e.label), current: k === position, redoable: false })
  }
  if (total > 0) rows.push({ index: 0, label: 'Start', boardIndex: null, ts: null, kind: 'other', current: position === 0, redoable: false })
  return rows
}

/** "just now", "3 min ago", "2 h ago", "yesterday". */
export function relativeTime(ts: number, now: number): string {
  const s = Math.max(0, Math.round((now - ts) / 1000))
  if (s < 10) return 'just now'
  if (s < 60) return `${s} s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}
