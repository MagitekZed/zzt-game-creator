/**
 * Code panel slice (UI-SPEC §11.1, §11.6, §24.2). Owned by WP6.
 *
 * Buffer bookkeeping for the ZZT-OOP editor: which programs are open as
 * buffer chips (max 8, least recently used closes), which one is active,
 * whether the panel is open / maximised, the outline, text-window preview and
 * problems-strip toggles, "follow selection", a pending caret placement
 * (`reveal`) and the References drawer query.
 *
 * Buffers follow their program by construction: a buffer carries the
 * identity of the program it shows (CodeBufferRef.pid, state/identity.ts) and
 * of the stat it was opened on (sid). On every world replacement (edits,
 * undo/redo/jump, board operations, a Move, Cut + Paste on another board,
 * a bind group's program passing to another member) each buffer is resolved
 * again from those identities (`followBufferRef`): its location is where the
 * program is now. A program that is not in the world (erased, cut, lifted by
 * a Move float) leaves its buffer "parked": a greyed, read-only chip at the
 * sentinel location -1 (no push can reach another stat) that keeps the
 * program's name and last bytes (`label`, `lastCode`), which comes back
 * when undo, redo or the stamp / paste brings that same program back; the LRU
 * limit closes parked chips first. A buffer never re-targets another program.
 * One chip per program: two members of a bind group share one.
 * `doc.loadWorld` closes all buffers itself.
 *
 * Text editing itself (CodeMirror state, transactions) lives in src/ui/code.
 */

import type { Board, ByteString, Stat, World } from '../../core/model'
import { resolveCode, tileIndex } from '../../core/model'
import { E } from '../../core/elements'
import type { RootState, SliceCreator } from '../store'
import { identifyRef, locateProgram, programIdAt, programLabel, resolveProgramRef } from '../identity'
import type { BoardIndexTable } from './history'
import { invertBoardTable } from './history'

/**
 * A program buffer: the object or scroll at stats[statIndex] of
 * boards[boardIndex], i.e. where its program is now. Buffers in the slice
 * also carry the identities they follow (see the module comment); a literal
 * `{ boardIndex, statIndex }` is identified when it is opened.
 */
export interface CodeBufferRef {
  readonly boardIndex: number
  readonly statIndex: number
  /** The program shown (Stat.pid of its code owner). */
  readonly pid?: string
  /** The stat it was opened on (Stat.id); the chip stays on it while it runs the program. */
  readonly sid?: string
  /** The program is not in the world: boardIndex and statIndex are PARKED_INDEX. */
  readonly parked?: boolean
  /** With `parked`: the program's name when it left ("@guard"). */
  readonly label?: string
  /**
   * With `parked`: the program's bytes when it left. Its tab shows them
   * read-only under the notice, also when no editor showed it then (the
   * panel was closed, br-2, or another tab was shown, even with an editor
   * state cached from before the program changed: f1-2); the editor that
   * showed it when it parked keeps its own text.
   */
  readonly lastCode?: ByteString
}

/** The location of a parked buffer: no board, no stat, so nothing can be written through it. */
export const PARKED_INDEX = -1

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
  /** With `statIndex`: that program's identity (Stat.pid), which the query follows (set by showReferences). */
  readonly pid?: string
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

/** The same buffer: the same program when both know it, else the same stat when neither runs an identified program, else the same (unparked) location. */
export function sameRef(a: CodeBufferRef, b: CodeBufferRef): boolean {
  if (a.pid !== undefined && b.pid !== undefined) return a.pid === b.pid
  if (a.pid === undefined && b.pid === undefined && a.sid !== undefined && b.sid !== undefined) return a.sid === b.sid
  return a.boardIndex === b.boardIndex && a.statIndex === b.statIndex && a.parked !== true && b.parked !== true
}

/** A stable key for a buffer: its program ('p<pid>', survives moves and renumbering), else its stat ('s<sid>'), else its location ('3:7'). */
export function bufferKey(ref: CodeBufferRef): string {
  return ref.pid !== undefined ? `p${ref.pid}` : ref.sid !== undefined ? `s${ref.sid}` : `${ref.boardIndex}:${ref.statIndex}`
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
 * forward table. Buffers follow their program's identity instead; this is
 * used only for the board of a References query without a program.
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

/** `ref` identified in `world` (its program and stat), without any parked state: how buffers are opened. */
export function identifyBufferRef(world: World, ref: CodeBufferRef): CodeBufferRef {
  const plain: CodeBufferRef = ref.parked || ref.label !== undefined || ref.lastCode !== undefined ? { boardIndex: ref.boardIndex, statIndex: ref.statIndex } : ref
  return identifyRef(world, plain)
}

/**
 * Where a buffer points after the world changed from `prev` to `next`
 * (state/identity.resolveProgramRef): its program on the stat it was opened
 * on while that stat runs it, else on the program's owner; parked (location
 * PARKED_INDEX) while the program is not in the world. A buffer without a
 * program identity (its stat has an invalid bind, so it runs no identified
 * program) follows its stat (`sid`) instead, parks while that stat is out of
 * the world, and takes the program identity as soon as the stat runs one
 * (e.g. the first push cleared the bind). A buffer with neither (an id-less
 * world) cannot be followed: it stays only while the very same stat is at
 * its place, and is closed (null) otherwise, so it never points at another
 * program. Returns `ref` itself when nothing changed.
 */
export function followBufferRef(ref: CodeBufferRef, prev: World, next: World): CodeBufferRef | null {
  const at = resolveProgramRef(next, ref, ref.pid === undefined ? prev : undefined)
  if (!at) {
    if (ref.pid === undefined && ref.sid === undefined) return null
    if (ref.parked) return ref
    const board = prev.boards[ref.boardIndex]
    const label = programLabel(board, ref.statIndex)
    const lastCode = board?.stats[ref.statIndex] ? resolveCode(board, ref.statIndex) : ''
    return { boardIndex: PARKED_INDEX, statIndex: PARKED_INDEX, ...(ref.pid !== undefined ? { pid: ref.pid } : {}), ...(ref.sid !== undefined ? { sid: ref.sid } : {}), parked: true, label, lastCode }
  }
  if (ref.pid === undefined) {
    if (ref.sid === undefined) return ref
    // Followed by its stat: identified again where it is (it may run an identified program now).
    const again = identifyRef<CodeBufferRef>(next, { boardIndex: at.boardIndex, statIndex: at.statIndex, sid: ref.sid })
    if (!ref.parked && again.boardIndex === ref.boardIndex && again.statIndex === ref.statIndex && again.pid === undefined && again.sid === ref.sid) return ref
    return again
  }
  const sid = at.sid ?? ref.sid
  if (!ref.parked && at.boardIndex === ref.boardIndex && at.statIndex === ref.statIndex && sid === ref.sid) return ref
  return { boardIndex: at.boardIndex, statIndex: at.statIndex, pid: ref.pid, ...(sid !== undefined ? { sid } : {}) }
}

/**
 * The References query after a world change: a label query follows its
 * program (pid) to wherever it is now; otherwise it follows a renumbered
 * board, and is dropped when its board is gone.
 */
function remapReferenceQuery(q: ReferenceQuery | null, next: World, boardTable?: BoardIndexTable): ReferenceQuery | null {
  if (!q) return q
  if (q.pid !== undefined) {
    const at = locateProgram(next, q.pid)
    if (at) return at.boardIndex === q.boardIndex && at.statIndex === q.statIndex ? q : { ...q, boardIndex: at.boardIndex, statIndex: at.statIndex }
  }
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

/** Follow every buffer after a world change (followBufferRef); parks the ones whose program left, drops unfollowable ones (and duplicates). */
export function remapBuffers(c: CodeState, prev: World, next: World, boardTable?: BoardIndexTable): Partial<CodeState> | null {
  if (c.buffers.length === 0) return null
  const buffers: CodeBufferRef[] = []
  const touched: number[] = []
  const lru = touchedOf(c)
  let active = -1
  let changed = false
  c.buffers.forEach((b, i) => {
    const r = followBufferRef(b, prev, next)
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

/**
 * Opening (or following the selection to) another member of a bind group
 * whose program already has a chip: the chip moves to the member asked for,
 * so the header, the bind banner's "Unbind this one" and "Show on the board"
 * act on the object the user chose (one chip per program).
 */
function onMember(c: CodeState, existing: number, ref: CodeBufferRef): Pick<CodeState, 'buffers'> | null {
  const cur = c.buffers[existing]
  if (!cur || ref.parked || (cur.boardIndex === ref.boardIndex && cur.statIndex === ref.statIndex && cur.sid === ref.sid && !cur.parked)) return null
  const buffers = c.buffers.slice()
  buffers[existing] = ref
  return { buffers }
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
      // "← Back" returns to the program it was started from (forgotten while that program is not in the world).
      const back = c0.referencesBack
      if (back) {
        const r = followBufferRef(back.ref, prev.doc.world, state.doc.world)
        if (r !== back.ref) patch.referencesBack = r && !r.parked ? { ...back, ref: r } : null
      }
      if (Object.keys(patch).length > 0) set((s) => ({ code: { ...s.code, ...patch } }))
    }
    if (state.editor.inspected !== prev.editor.inspected) {
      const c = get().code
      const ref = state.editor.inspected
      // A stat out of the world (Move float, Cut: `sid` without `statIndex`) is not a selection of its old cell.
      if (c.followSelection && c.panelOpen && c.active >= 0 && ref && !(ref.statIndex === undefined && ref.sid !== undefined)) {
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

    openCode(input, at) {
      const ref = identifyBufferRef(get().doc.world, input)
      setCode((c) => {
        const existing = c.buffers.findIndex((b) => sameRef(b, ref))
        if (existing >= 0) {
          const touched = touchedOf(c)
          touched[existing] = tick()
          return { ...onMember(c, existing, ref), active: existing, touched, panelOpen: true, reveal: at ?? null, focusSeq: c.focusSeq + 1 }
        }
        let buffers = [...c.buffers, ref]
        let touched = [...touchedOf(c), tick()]
        while (buffers.length > MAX_CODE_BUFFERS) {
          // LRU: close a parked buffer first, else the least recently used one (never the one being opened).
          let victim = buffers.findIndex((b, k) => b.parked === true && k < buffers.length - 1)
          if (victim < 0) {
            victim = 0
            for (let i = 1; i < buffers.length - 1; i++) if ((touched[i] ?? 0) < (touched[victim] ?? 0)) victim = i
          }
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

    retarget(input) {
      const ref = identifyBufferRef(get().doc.world, input)
      setCode((c) => {
        const existing = c.buffers.findIndex((b) => sameRef(b, ref))
        const touched = touchedOf(c)
        if (existing >= 0) {
          touched[existing] = tick()
          return { ...onMember(c, existing, ref), active: existing, touched, reveal: null }
        }
        if (c.active < 0) return null
        const buffers = c.buffers.slice()
        buffers[c.active] = ref
        touched[c.active] = tick()
        return { buffers, touched, reveal: null }
      })
    },

    showReferences(input, back) {
      const world = get().doc.world
      const pid = input.statIndex !== undefined ? programIdAt(world.boards[input.boardIndex], input.statIndex) : undefined
      const q: ReferenceQuery = pid !== undefined ? { ...input, pid } : input
      const b = back ? { ...back, ref: identifyBufferRef(world, back.ref) } : back
      setCode(() => ({ references: q, ...(b !== undefined ? { referencesBack: b } : {}) }))
      get().view.openDrawer('references')
    },

    setReferenceScope(scope) {
      setCode((c) => (c.references && c.references.scope !== scope ? { references: { ...c.references, scope } } : null))
    },
  }
}
