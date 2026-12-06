/**
 * Code panel slice (UI-SPEC §11.1, §11.6, §24.2). Owned by WP6.
 *
 * Buffer bookkeeping for the ZZT-OOP editor: which programs are open as
 * buffer chips (max 8, least recently used closes), which one is active,
 * whether the panel is open / maximised, the outline, text-window preview and
 * problems-strip toggles, "follow selection", a pending caret placement
 * (`reveal`) and the References drawer query.
 *
 * Buffers stay valid when the document changes: on every world replacement
 * (edits, undo/redo, board operations) each buffer is re-mapped to the stat it
 * pointed at (by object identity, then by position) or closed when that
 * program no longer exists (`remapBufferRef`). A change that renumbered the
 * boards (insert, delete, move, duplicate, new title screen, and their
 * undo/redo) carries its board index table on the history entry it pushed
 * (HistoryEntry.boardMap); buffers follow their board with it (`changeBoardTable`),
 * so a same-count renumbering never re-targets another board's program.
 * `doc.loadWorld` closes all buffers itself.
 *
 * Text editing itself (CodeMirror state, transactions) lives in src/ui/code.
 */

import type { Board, Stat, World } from '../../core/model'
import { tileIndex } from '../../core/model'
import { E } from '../../core/elements'
import type { RootState, SliceCreator } from '../store'
import type { BoardIndexTable } from './history'
import { invertBoardTable } from './history'

/** A program buffer: the object or scroll at stats[statIndex] of boards[boardIndex]. */
export interface CodeBufferRef {
  readonly boardIndex: number
  readonly statIndex: number
}

/**
 * Where to put the caret when a buffer opens (problem/reference Locate).
 * `line` and `col` are **1-based**, as shown in the gutter and status line.
 */
export interface CodeReveal {
  readonly line: number
  readonly col?: number
  /** Highlight the line for 1200 ms (references, problems). Default true. */
  readonly flash?: boolean
}

export type CodeToggle = 'maximized' | 'outlineOpen' | 'previewOpen' | 'followSelection' | 'problemsOpen'

/** What "Find all references" looks for (§11.6). */
export type ReferenceKind = 'label' | 'name' | 'flag'

export interface ReferenceQuery {
  readonly kind: ReferenceKind
  /** Upper-case label, object name or flag (as ZZT compares them). */
  readonly word: string
  /** The board the search started on. */
  readonly boardIndex: number
  /** For labels: the program that owns the label (its recipients are matched exactly). */
  readonly statIndex?: number
  /** 'board' (default) or 'world' (labels and names matched by word on every board; flags are always world-wide). */
  readonly scope: 'board' | 'world'
}

/** A place in a program (the References "← Back" target). */
export interface CodeLocation {
  readonly ref: CodeBufferRef
  readonly at: CodeReveal
}

export interface CodeState {
  readonly buffers: readonly CodeBufferRef[]
  /** Index into buffers, -1 when none. */
  readonly active: number
  /** The Code panel replaces the RightDock while open (§11.1). */
  readonly panelOpen: boolean
  readonly maximized: boolean
  readonly outlineOpen: boolean
  readonly previewOpen: boolean
  readonly followSelection: boolean
  /** "Problems in this program" strip expanded (§11.5). */
  readonly problemsOpen: boolean
  /** Pending caret placement for the active buffer; the editor clears it after applying. */
  readonly reveal: CodeReveal | null
  /** LRU clock value per buffer (same length as `buffers`). */
  readonly touched: readonly number[]
  /** The References drawer's query (null = nothing searched yet). */
  readonly references: ReferenceQuery | null
  /** Where "Find references" was started ("← Back"). */
  readonly referencesBack: CodeLocation | null
  /** Increments when a buffer is opened or chosen on purpose (the editor then takes focus); not on re-maps or follow-selection. */
  readonly focusSeq: number
}

export interface CodeActions {
  /** Open (or focus) a program buffer and the panel; `at` places the caret. */
  openCode(ref: CodeBufferRef, at?: CodeReveal): void
  closeBuffer(i: number): void
  closePanel(): void
  setActive(i: number): void
  /** Next (+1) / previous (-1) buffer chip, wrapping (Alt+PgDn / Alt+PgUp). */
  cycleBuffer(dir: 1 | -1): void
  toggle(k: CodeToggle): void
  /** Set a toggle explicitly. */
  setFlag(k: CodeToggle, value: boolean): void
  /** Put the caret somewhere in the active buffer. */
  revealAt(at: CodeReveal): void
  clearReveal(): void
  /** Replace the active buffer with another program ("Follow selection"). */
  retarget(ref: CodeBufferRef): void
  /** Show a references query in the BottomDrawer › References tab. */
  showReferences(q: ReferenceQuery, back?: CodeLocation | null): void
  setReferenceScope(scope: ReferenceQuery['scope']): void
}

export type CodeSlice = CodeState & CodeActions

/** Max open buffer chips (§11.1). */
export const MAX_CODE_BUFFERS = 8

export function sameRef(a: CodeBufferRef, b: CodeBufferRef): boolean {
  return a.boardIndex === b.boardIndex && a.statIndex === b.statIndex
}

/** A stable key for a buffer ('3:7'). */
export function bufferKey(ref: CodeBufferRef): string {
  return `${ref.boardIndex}:${ref.statIndex}`
}

/** The element under a stat (0 when off the playfield). */
function elementUnder(board: Board, s: Stat): number {
  const i = tileIndex(s.x, s.y)
  return i < 0 ? 0 : (board.elements[i] ?? 0)
}

/** True when the stat runs ZZT-OOP (an Object or a Scroll tile). */
export function isProgramStat(board: Board | undefined, statIndex: number): boolean {
  if (!board || statIndex < 1) return false
  const s = board.stats[statIndex]
  if (!s) return false
  const el = elementUnder(board, s)
  return el === E.OBJECT || el === E.SCROLL
}

/** The buffer for the object/scroll at a cell (lowest stat index there), or null. */
export function programRefAt(world: World, boardIndex: number, x: number, y: number, statIndex?: number): CodeBufferRef | null {
  const board = world.boards[boardIndex]
  if (!board) return null
  if (statIndex !== undefined) {
    const s = board.stats[statIndex]
    return s && s.x === x && s.y === y && isProgramStat(board, statIndex) ? { boardIndex, statIndex } : null
  }
  for (let i = 1; i < board.stats.length; i++) {
    const s = board.stats[i] as Stat
    if (s.x === x && s.y === y) return isProgramStat(board, i) ? { boardIndex, statIndex: i } : null
  }
  return null
}

/**
 * The board index table (old index → new index, null = gone) of the change
 * that turned `prev` into `state`'s world, when that change renumbered boards
 * (doc.apply with ApplyOptions.boardMap, or the undo/redo of one); otherwise
 * undefined. The change pushed a history entry whose world is the previous
 * world (apply and redo: on top of `past`; undo: on top of `future`), and its
 * `boardMap` maps the live numbering to that world's: the inverse is the
 * forward table.
 */
export function changeBoardTable(state: RootState, prev: RootState): BoardIndexTable | undefined {
  const h = state.history
  const ph = prev.history
  if (h === ph) return undefined
  const prevWorld = prev.doc.world
  for (const [list, before] of [
    [h.past, ph.past],
    [h.future, ph.future],
  ] as const) {
    const e = list[list.length - 1]
    if (e && e !== before[before.length - 1] && e.world === prevWorld && e.boardMap) {
      return invertBoardTable(e.boardMap, prevWorld.boards.length)
    }
  }
  return undefined
}

function findBoard(prev: World, next: World, bi: number, pb: Board, ps: Stat, table?: BoardIndexTable): number {
  // The change renumbered the boards: the board is where the table says (gone when null).
  if (table) {
    const to = bi < table.length ? table[bi] : null
    return to !== null && to !== undefined && next.boards[to] ? to : -1
  }
  if (next.boards[bi] === pb) return bi
  const same = next.boards.indexOf(pb)
  if (same >= 0) return same
  // No renumbering recorded and the same count: the board kept its number (edits rewrite boards in place).
  if (prev.boards.length === next.boards.length) return next.boards[bi] ? bi : -1
  // Board operations shifted indices and rewrote this board (exit/passage fix-ups):
  // the stat list or the stat object usually survives.
  const byStats = next.boards.findIndex((b) => b.stats === pb.stats || b.stats.includes(ps))
  if (byStats >= 0) return byStats
  const byTitle = next.boards.findIndex((b) => b.title === pb.title && b.stats.length === pb.stats.length && b.stats[0]?.x === pb.stats[0]?.x && b.stats[0]?.y === pb.stats[0]?.y)
  return byTitle
}

/**
 * Where a buffer points after the world changed from `prev` to `next`, or
 * null when its program is gone. The board: by `boardTable` when the change
 * renumbered boards (changeBoardTable), else by identity. Matching order
 * within it: same stat object; the stat object elsewhere (index shifted by
 * RemoveStat); the same index when the stat count is unchanged (edited or
 * moved in place); an object/scroll stat at the same position.
 */
export function remapBufferRef(ref: CodeBufferRef, prev: World, next: World, boardTable?: BoardIndexTable): CodeBufferRef | null {
  const pb = prev.boards[ref.boardIndex]
  const ps = pb?.stats[ref.statIndex]
  if (!pb || !ps || ref.statIndex < 1) {
    // Unknown in the previous world: keep it only if it is valid now (on the board it was renumbered to).
    const to = boardTable ? (boardTable[ref.boardIndex] ?? null) : ref.boardIndex
    if (to === null) return null
    const moved = to === ref.boardIndex ? ref : { boardIndex: to, statIndex: ref.statIndex }
    return isProgramStat(next.boards[to], ref.statIndex) ? moved : null
  }
  const bi = findBoard(prev, next, ref.boardIndex, pb, ps, boardTable)
  const nb = bi >= 0 ? next.boards[bi] : undefined
  if (!nb) return null
  const keep = (statIndex: number): CodeBufferRef => (bi === ref.boardIndex && statIndex === ref.statIndex ? ref : { boardIndex: bi, statIndex })
  if (nb === pb || nb.stats === pb.stats) return keep(ref.statIndex)
  const si = ref.statIndex
  if (nb.stats[si] === ps) return keep(si)
  const moved = nb.stats.indexOf(ps)
  if (moved >= 1) return keep(moved)
  const there = nb.stats[si]
  // Same count and a new stat object in the slot (not another old stat shifted down): edited or moved in place,
  // unless the stat order changed (Expert Move up/down, core reorderStat, and its undo): stats never move
  // there, but the ones whose links or binds were renumbered are new objects, so a rewritten program at the
  // buffer's position (elsewhere in the list) is the stat it pointed at.
  if (there && nb.stats.length === pb.stats.length && !pb.stats.includes(there)) {
    if (there.x !== ps.x || there.y !== ps.y) {
      const k = nb.stats.findIndex((s, i) => i >= 1 && i !== si && s.x === ps.x && s.y === ps.y && !pb.stats.includes(s) && isProgramStat(nb, i))
      if (k >= 1) return keep(k)
    }
    return isProgramStat(nb, si) ? keep(si) : null
  }
  for (let i = 1; i < nb.stats.length; i++) {
    const s = nb.stats[i] as Stat
    if (s.x === ps.x && s.y === ps.y && isProgramStat(nb, i)) return keep(i)
  }
  return null
}

/** The References query after a world change: it follows a renumbered board, and is dropped when its board is gone. */
function remapReferenceQuery(q: ReferenceQuery | null, next: World, boardTable?: BoardIndexTable): ReferenceQuery | null {
  if (!q) return q
  const to = boardTable ? (boardTable[q.boardIndex] ?? null) : q.boardIndex
  if (to === null || !next.boards[to]) return null
  return to === q.boardIndex ? q : { ...q, boardIndex: to }
}

let lruClock = 0
const tick = (): number => ++lruClock

/** LRU values aligned with `buffers` (doc.loadWorld resets buffers without knowing about `touched`). */
function touchedOf(c: CodeState): number[] {
  return c.touched.length === c.buffers.length ? c.touched.slice() : c.buffers.map(() => 0)
}

/** Re-map every buffer after a world change; drops buffers whose program is gone (and duplicates). */
export function remapBuffers(c: CodeState, prev: World, next: World, boardTable?: BoardIndexTable): Partial<CodeState> | null {
  if (c.buffers.length === 0) return null
  const buffers: CodeBufferRef[] = []
  const touched: number[] = []
  const lru = touchedOf(c)
  let active = -1
  let changed = false
  c.buffers.forEach((b, i) => {
    const r = remapBufferRef(b, prev, next, boardTable)
    if (r !== b) changed = true
    if (!r || buffers.some((x) => sameRef(x, r))) {
      changed = true
      if (i === c.active && r) active = buffers.findIndex((x) => sameRef(x, r))
      return
    }
    if (i === c.active) active = buffers.length
    buffers.push(r)
    touched.push(lru[i] ?? 0)
  })
  const references = remapReferenceQuery(c.references, next, boardTable)
  if (!changed && references === c.references) return null
  if (!changed) return { references }
  if (active < 0 && buffers.length > 0) {
    // The active program vanished: fall back to the most recently used one.
    let best = 0
    touched.forEach((t, i) => {
      if (t > (touched[best] ?? 0)) best = i
    })
    active = best
  }
  return {
    buffers,
    touched,
    active: buffers.length === 0 ? -1 : active,
    panelOpen: c.panelOpen && buffers.length > 0,
    maximized: c.maximized && buffers.length > 0,
    reveal: active === c.active ? c.reveal : null,
    references,
  }
}

export const createCodeSlice: SliceCreator<CodeSlice> = (set, get, api) => {
  const setCode = (fn: (c: CodeState) => Partial<CodeState> | null): void =>
    set((s) => {
      const patch = fn(s.code)
      return patch && Object.keys(patch).length > 0 ? { code: { ...s.code, ...patch } } : s
    })

  // Keep buffers valid across document changes, and follow the inspected
  // object when "Follow selection" is on. (Plain listener form: the selector
  // form would read the state before the store finished initialising.)
  api.subscribe((state: RootState, prev: RootState) => {
    if (!prev) return
    if (state.doc.worldId !== prev.doc.worldId) {
      // A different document: loadWorld closed the buffers; forget the rest.
      if (state.code.references || state.code.referencesBack || state.code.touched.length > 0) {
        set((s) => ({ code: { ...s.code, touched: [], references: null, referencesBack: null } }))
      }
      return
    }
    const c0 = state.code
    if (state.doc.world !== prev.doc.world && (c0.buffers.length > 0 || c0.references || c0.referencesBack)) {
      const table = changeBoardTable(state, prev)
      const patch: { -readonly [K in keyof CodeState]?: CodeState[K] } = { ...remapBuffers(c0, prev.doc.world, state.doc.world, table) }
      if (c0.buffers.length === 0) {
        const references = remapReferenceQuery(c0.references, state.doc.world, table)
        if (references !== c0.references) patch.references = references
      }
      // "← Back" returns to the program it was started from.
      const back = c0.referencesBack
      if (back) {
        const r = remapBufferRef(back.ref, prev.doc.world, state.doc.world, table)
        if (r !== back.ref) patch.referencesBack = r ? { ...back, ref: r } : null
      }
      if (Object.keys(patch).length > 0) set((s) => ({ code: { ...s.code, ...patch } }))
    }
    if (state.editor.inspected !== prev.editor.inspected) {
      const c = get().code
      const ref = state.editor.inspected
      if (c.followSelection && c.panelOpen && c.active >= 0 && ref) {
        const target = programRefAt(state.doc.world, ref.boardIndex, ref.x, ref.y, ref.statIndex)
        const cur = c.buffers[c.active]
        if (target && cur && !sameRef(target, cur)) get().code.retarget(target)
      }
    }
  })

  return {
    buffers: [],
    active: -1,
    panelOpen: false,
    maximized: false,
    outlineOpen: false,
    previewOpen: false,
    followSelection: false,
    problemsOpen: true,
    reveal: null,
    touched: [],
    references: null,
    referencesBack: null,
    focusSeq: 0,

    openCode(ref, at) {
      setCode((c) => {
        const existing = c.buffers.findIndex((b) => sameRef(b, ref))
        if (existing >= 0) {
          const touched = touchedOf(c)
          touched[existing] = tick()
          return { active: existing, touched, panelOpen: true, reveal: at ?? null, focusSeq: c.focusSeq + 1 }
        }
        let buffers = [...c.buffers, ref]
        let touched = [...touchedOf(c), tick()]
        while (buffers.length > MAX_CODE_BUFFERS) {
          // LRU: close the least recently used buffer (never the one being opened).
          let victim = 0
          for (let i = 1; i < buffers.length - 1; i++) if ((touched[i] ?? 0) < (touched[victim] ?? 0)) victim = i
          buffers = buffers.filter((_, k) => k !== victim)
          touched = touched.filter((_, k) => k !== victim)
        }
        return { buffers, touched, active: buffers.length - 1, panelOpen: true, reveal: at ?? null, focusSeq: c.focusSeq + 1 }
      })
    },

    closeBuffer(i) {
      setCode((c) => {
        if (i < 0 || i >= c.buffers.length) return null
        const buffers = c.buffers.filter((_, k) => k !== i)
        const touched = touchedOf(c).filter((_, k) => k !== i)
        let active = c.active
        if (buffers.length === 0) active = -1
        else if (i === c.active) {
          // Activate the most recently used remaining buffer.
          active = 0
          touched.forEach((t, k) => {
            if (t > (touched[active] ?? 0)) active = k
          })
        } else if (c.active > i) active = c.active - 1
        const open = buffers.length > 0 && c.panelOpen
        return { buffers, touched, active, panelOpen: open, maximized: open && c.maximized, reveal: i === c.active ? null : c.reveal }
      })
    },

    closePanel() {
      setCode((c) => (c.panelOpen || c.maximized ? { panelOpen: false, maximized: false } : null))
    },

    setActive(i) {
      setCode((c) => {
        if (i < 0 || i >= c.buffers.length) return null
        const touched = touchedOf(c)
        touched[i] = tick()
        return { active: i, touched, panelOpen: true, reveal: i === c.active ? c.reveal : null, focusSeq: c.focusSeq + 1 }
      })
    },

    cycleBuffer(dir) {
      const c = get().code
      if (c.buffers.length < 2) return
      const n = c.buffers.length
      get().code.setActive((((c.active < 0 ? 0 : c.active) + dir) % n + n) % n)
    },

    toggle(k) {
      setCode((c) => {
        if (k === 'maximized' && !c.panelOpen) return null
        return { [k]: !c[k] }
      })
    },

    setFlag(k, value) {
      setCode((c) => (c[k] === value || (k === 'maximized' && value && !c.panelOpen) ? null : { [k]: value }))
    },

    revealAt(at) {
      setCode((c) => (c.active >= 0 ? { reveal: at } : null))
    },

    clearReveal() {
      setCode((c) => (c.reveal ? { reveal: null } : null))
    },

    retarget(ref) {
      setCode((c) => {
        const existing = c.buffers.findIndex((b) => sameRef(b, ref))
        const touched = touchedOf(c)
        if (existing >= 0) {
          touched[existing] = tick()
          return { active: existing, touched, reveal: null }
        }
        if (c.active < 0) return null
        const buffers = c.buffers.slice()
        buffers[c.active] = ref
        touched[c.active] = tick()
        return { buffers, touched, reveal: null }
      })
    },

    showReferences(q, back) {
      setCode(() => ({ references: q, ...(back !== undefined ? { referencesBack: back } : {}) }))
      get().view.openDrawer('references')
    },

    setReferenceScope(scope) {
      setCode((c) => (c.references && c.references.scope !== scope ? { references: { ...c.references, scope } } : null))
    },
  }
}
