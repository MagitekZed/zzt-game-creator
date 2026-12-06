/**
 * Tag oracle for stat tracking (BUILD-PLAN §7.3): every program carries a
 * unique @name (its tag) that no operation below edits, and one of its lint
 * findings is ignored. After every step of a random session (reorder, erase,
 * Move with overwrite, Inspector X/Y, Copy + Paste, Cut + Paste across
 * boards, the second paste of a Cut, bind / unbind (split groups), board
 * insert / delete / move / title swap / duplicate, Version history ›
 * Restore here of an earlier version, undo / redo / jump) each ignore is
 * either parked (its program is not in the world) or attached to a program
 * that still carries its tag; a parked one's "Last on B…" row names the
 * board it was last seen on (its title), or no board across a restore; open
 * code tabs show their own program; the inspected stat is named exactly where
 * its stat is (or kept away with its identity while it is not in the world,
 * also when a restore leaves out its board, and on no board when the step's
 * last change replaced the world: never the cell of the board that has its
 * number now, k1-1); an inspected cell or player (Ctrl+click, no identity to
 * follow) is, after a restore or an undo / redo / jump that crossed one, on
 * the board shown or cleared, never another board's cell under its old number
 * (k2-1, f1-1); I1 / I2 hold; the safety net never had to repair anything;
 * and the bytes are those of the world without identities. Both float-op sets.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Board, World } from '../../core/model'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import { E } from '../../core/elements'
import { bstrToUnicode } from '../../core/cp437'
import { serializeWorld } from '../../core/format'
import { bindStats, eraseTile, moveStat, reorderStat, unbindStat } from '../../core/ops'
import { withStat, withTile, worldWithBoards, storeWith } from '../testUtils'
import type { RootState } from '../store'
import { rectSelection } from '../slices/editor'
import type { HistoryState } from '../slices/history'
import { NO_BOARD, lastSeen, locateProgram, locateStat, resetIdentityCounters, setIdentityRepairListener, worldWithoutIdentity } from '../identity'
import { setup, resetToolGlobals } from '../../ui/tools/__tests__/helpers'
import type { TestEnv } from '../../ui/tools/__tests__/helpers'
import { clipboardClip, copyToClipboard, pasteClipAsFloat } from '../../ui/tools/clipboardService'
import { addNewBoard, deleteBoardAt, duplicateBoardAt, moveBoardTo, useAsTitleScreen } from '../../ui/boards/boardOps'
import { programCode } from '../../ui/code/session'
import { inspectCell } from '../../ui/tools/tools/common'
import { entryIdentity } from './identityKeys'

type Get = () => RootState

let env: TestEnv | null = null
beforeEach(() => {
  resetIdentityCounters()
  setIdentityRepairListener((kind, detail) => {
    throw new Error(`identity repair (${kind}): ${detail}`)
  })
})
afterEach(() => {
  setIdentityRepairListener(null)
  env?.dispose()
  env = null
  resetToolGlobals()
})

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 0x100000000
  }
}

function startWorld(): World {
  let w = worldWithBoards(4)
  let n = 0
  for (let b = 1; b < 4; b++) {
    for (let k = 0; k < 5; k++) {
      n++
      const x = 5 + k * 3
      const y = 4 + b
      w = withStat(withTile(w, b, x, y, E.OBJECT, 0x0f), b, { x, y, code: `@T${n}\r#send nowhere\r` })
    }
  }
  return w
}

/** A board's title as lastSeen gives it. */
const titleOf = (b: Board | undefined): string | undefined => (b ? bstrToUnicode(b.title).trim() || 'Untitled' : undefined)

/** The tag of a program's code ('T7'), or null. */
const tagOf = (code: string): string | null => /^@(T\d+)\r/.exec(code)?.[1] ?? null

/**
 * Whether the last world change of a step replaced the world (no board numbering connects its two sides): a
 * restore, or undo / redo / a jump whose last crossed entry is one (HistoryEntry.replacesWorld, which the entry
 * made when crossing it keeps).
 */
function lastChangeReplacedWorld(name: string, h0: HistoryState, h1: HistoryState): boolean {
  if (name === 'restore') return h1.past !== h0.past && h1.past.at(-1)?.replacesWorld === true
  if (name !== 'undo' && name !== 'redo' && name !== 'jump') return false
  const p0 = h0.past.length
  const p1 = h1.past.length
  // Undo crosses past[p0 - 1] down to past[p1]; redo crosses the future from its end down to this one.
  if (p1 < p0) return h0.past[p1]?.replacesWorld === true
  if (p1 > p0) return h0.future[h0.future.length - (p1 - p0)]?.replacesWorld === true
  return false
}

/** Whether a step replaced the world or crossed an entry that did: a restore, or undo / redo / a jump across one anywhere in it. */
function crossedReplacement(name: string, h0: HistoryState, h1: HistoryState): boolean {
  if (name === 'restore') return h1.past !== h0.past && h1.past.at(-1)?.replacesWorld === true
  if (name !== 'undo' && name !== 'redo' && name !== 'jump') return false
  const p0 = h0.past.length
  const p1 = h1.past.length
  if (p1 < p0) return h0.past.slice(p1).some((e) => e.replacesWorld === true)
  if (p1 > p0) return h0.future.slice(h0.future.length - (p1 - p0)).some((e) => e.replacesWorld === true)
  return false
}

function checkInvariants(get: Get, tags: ReadonlyMap<string, string>, step: string, inspectedSid: string | null, replaced: boolean, crossed: boolean): void {
  const w = get().doc.world
  const sids = new Set<string>()
  const pids = new Set<string>()
  w.boards.forEach((b, bi) =>
    b.stats.forEach((s, i) => {
      if (i === 0) {
        expect(s.id, step).toBeUndefined()
        return
      }
      expect(s.id, `${step}: I1 board ${bi} stat ${i}`).toBeDefined()
      expect(sids.has(s.id as string), `${step}: duplicate stat identity`).toBe(false)
      sids.add(s.id as string)
      if (s.bindIndex > 0) expect(s.pid, `${step}: I2 member`).toBeUndefined()
      else {
        expect(s.pid, `${step}: I2 owner`).toBeDefined()
        expect(pids.has(s.pid as string), `${step}: duplicate program identity`).toBe(false)
        pids.add(s.pid as string)
      }
    }),
  )
  // Every ignore: parked, or on a program that still carries its tag.
  for (const k of get().doc.meta.ignoredDiagnostics) {
    const f = entryIdentity(k)
    if (f === null) continue
    const at = locateProgram(w, f.slice(1))
    if (!at) {
      // Parked: its row names the live board it was last seen on (the same title), never one of another numbering (c2-1).
      const seen = lastSeen(get().history, f, w)
      if (seen && typeof seen.board === 'number') expect(titleOf(w.boards[seen.board]), `${step}: ${k} last on B${seen.board}`).toBe(seen.boardTitle)
      continue
    }
    const code = (w.boards[at.boardIndex] as Board).stats[at.statIndex]?.code ?? ''
    expect(tagOf(code), `${step}: ${k}`).toBe(tags.get(k))
  }
  // Every open code tab: its own program.
  for (const b of get().code.buffers) {
    if (b.parked || b.pid === undefined) continue
    expect(tagOf(programCode(w, b)), `${step}: tab`).toBe(tags.get(`tab:${b.pid}`) ?? tagOf(programCode(w, b)))
  }
  // The inspected stat (the Inspector and the Stats list's active row): exactly where its stat is, or away
  // with its identity while it is not in the world (also across a board delete and its undo, c1-4).
  if (inspectedSid !== null) {
    const ins = get().editor.inspected
    const at = locateStat(w, inspectedSid)
    if (at) {
      const st = (w.boards[at.boardIndex] as Board).stats[at.statIndex]
      expect(ins, `${step}: inspected ${inspectedSid}`).toEqual({ boardIndex: at.boardIndex, statIndex: at.statIndex, x: st?.x, y: st?.y })
    } else {
      expect(ins?.statIndex, `${step}: inspected ${inspectedSid} away`).toBeUndefined()
      expect(ins?.sid, `${step}: inspected ${inspectedSid} away`).toBe(inspectedSid)
      // No board numbering crosses a world replacement: never the cell of the board that has its number now (k1-1).
      if (replaced) expect(ins?.boardIndex, `${step}: inspected ${inspectedSid} away across a restore`).toBe(NO_BOARD)
    }
  } else if (crossed) {
    // An inspected cell or player has no identity: across a world replacement its number goes with the view only, so
    // once the step is done (Undo / Redo / a jump moved the view to the change's board) it is on the board shown or
    // cleared, never another board's cell (k2-1, f1-1).
    const ins = get().editor.inspected
    if (ins !== null) expect(ins.boardIndex, `${step}: inspected cell (${ins.x},${ins.y}) across a restore, view on B${get().editor.boardIndex}`).toBe(get().editor.boardIndex)
  }
}

function sameBytes(w: World): boolean {
  const bare = worldWithoutIdentity(w)
  return (['preserve', 'clean'] as const).every((mode) => Buffer.from(serializeWorld(w, { mode })).equals(Buffer.from(serializeWorld(bare, { mode }))))
}

async function run(ops: 'tool' | 'core', seed: number, steps: number): Promise<void> {
  let get: Get
  if (ops === 'tool') {
    env = setup({ world: startWorld(), boardIndex: 1 })
    get = env.get
  } else {
    const store = storeWith(startWorld())
    store.getState().editor.switchBoard(1)
    get = store.getState
  }
  const r = rng(seed)
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(r() * a.length)] as T
  const int = (lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1))
  // Ignore every program's L65; remember each entry's tag.
  await get().validation.validateNow()
  const tags = new Map<string, string>()
  for (const list of Object.values(get().validation.oop)) {
    for (const d of list) {
      if (d.rule !== 'L65' || !d.codeRef) continue
      const code = (get().doc.world.boards[d.codeRef.board] as Board).stats[d.codeRef.stat]?.code ?? ''
      get().validation.ignore(d.id)
      tags.set(d.id, tagOf(code) as string)
    }
  }
  expect(tags.size).toBe(15)
  // Open a few code tabs and remember their programs' tags.
  for (const b of [1, 2]) {
    get().code.openCode({ boardIndex: b, statIndex: 1 })
    const buf = get().code.buffers.at(-1)
    if (buf?.pid) tags.set(`tab:${buf.pid}`, tagOf(programCode(get().doc.world, buf)) as string)
  }

  const board = (): Board => get().doc.world.boards[get().editor.boardIndex] as Board
  const statCells = (): Array<{ x: number; y: number; i: number }> =>
    board()
      .stats.map((s, i) => ({ x: s.x, y: s.y, i }))
      .filter((c) => c.i > 0 && c.x >= 1 && c.x <= BOARD_WIDTH && c.y >= 1 && c.y <= BOARD_HEIGHT)
  const apply = (label: string, f: (b: Board) => Board): void => {
    const bi = get().editor.boardIndex
    get().doc.apply(label, (w) => ({ ...w, boards: w.boards.map((x, i) => (i === bi && x.parseError === undefined ? f(x) : x)) }))
  }
  // The stat the user inspects (a click in the Stats list); the oracle follows its identity.
  let inspectedSid: string | null = null
  const inspect = (): void => {
    const c = statCells()
    if (!c.length) return
    const t = pick(c)
    const bi = get().editor.boardIndex
    get().editor.inspect({ boardIndex: bi, x: t.x, y: t.y, statIndex: t.i })
    inspectedSid = board().stats[t.i]?.id ?? null
  }
  inspect()
  // A cell (Ctrl+click: no stat index, often on an object) or the player (stat 0): nothing to follow.
  const inspectCellOrPlayer = (player: boolean): void => {
    const p = board().stats[0]
    if (player && p) get().editor.inspect({ boardIndex: get().editor.boardIndex, x: p.x, y: p.y, statIndex: 0 })
    else {
      const c = statCells()
      const t = c.length > 0 && r() < 0.7 ? pick(c) : { x: int(1, BOARD_WIDTH), y: int(1, BOARD_HEIGHT) }
      inspectCell(get, t.x, t.y, { reveal: true })
    }
    inspectedSid = null
  }
  // Versions the session stored (Version history): structured clones, as IndexedDB keeps them.
  const versions: World[] = [structuredClone(get().doc.world)]
  const actions: Array<[string, () => void]> = [
    ['inspect', inspect],
    ['ctrl-click', () => inspectCellOrPlayer(false)],
    ['inspect-player', () => inspectCellOrPlayer(true)],
    ['reorder', () => {
      const n = board().stats.length
      if (n > 2) apply('reorder', (b) => reorderStat(b, int(1, n - 1), int(1, n - 1)).board)
    }],
    ['erase', () => {
      const c = statCells()
      if (c.length > 4) {
        const t = pick(c)
        apply('erase', (b) => eraseTile(b, t.x, t.y).board)
      }
    }],
    ['xy', () => {
      const c = statCells()
      if (c.length) {
        const t = pick(c)
        const x = int(2, 58)
        const y = int(2, 24)
        if (!board().stats.some((s) => s.x === x && s.y === y)) apply('xy', (b) => moveStat(b, t.i, x, y))
      }
    }],
    ['move', () => {
      const c = statCells()
      if (!c.length) return
      const t = pick(c)
      get().editor.setSelection(rectSelection({ x: t.x, y: t.y }, { x: Math.min(BOARD_WIDTH, t.x + int(0, 4)), y: t.y }))
      if (!get().editor.liftFloat()) return
      // Often onto other objects (overwrite).
      get().editor.moveFloat(int(-4, 4), int(-1, 1))
      if (!get().editor.commitFloat()) get().editor.cancelFloat()
    }],
    ['copy-paste', () => {
      const c = statCells()
      if (!c.length) return
      const t = pick(c)
      get().editor.setSelection(rectSelection({ x: t.x, y: t.y }, { x: t.x, y: t.y }))
      copyToClipboard(get)
      if (pasteClipAsFloat(get, clipboardClip()!, { at: { x: int(2, 58), y: int(2, 24) } })) if (!get().editor.commitFloat()) get().editor.cancelFloat()
    }],
    ['cut', () => {
      const c = statCells()
      if (c.length < 3) return
      const t = pick(c)
      get().editor.setSelection(rectSelection({ x: t.x, y: t.y }, { x: t.x, y: t.y }))
      copyToClipboard(get, { cut: true })
    }],
    ['paste', () => {
      const clip = clipboardClip()
      if (!clip) return
      const n = get().doc.world.boards.length
      get().editor.switchBoard(int(1, n - 1))
      if (pasteClipAsFloat(get, clip, { at: { x: int(2, 58), y: int(2, 24) } })) if (!get().editor.commitFloat()) get().editor.cancelFloat()
    }],
    ['bind', () => {
      const n = board().stats.length
      if (n > 3) apply('bind', (b) => bindStats(b, int(1, n - 1), int(1, n - 1)))
    }],
    ['unbind', () => {
      const n = board().stats.length
      if (n > 2) apply('unbind', (b) => unbindStat(b, int(1, n - 1)))
    }],
    ['board-insert', () => void addNewBoard(get, { after: int(0, get().doc.world.boards.length - 1) })],
    ['board-delete', () => {
      const n = get().doc.world.boards.length
      if (n > 3) deleteBoardAt(get, int(1, n - 1))
    }],
    ['board-move', () => {
      const n = get().doc.world.boards.length
      moveBoardTo(get, int(1, n - 1), int(1, n - 1))
    }],
    ['title-swap', () => void useAsTitleScreen(get, int(1, get().doc.world.boards.length - 1))],
    ['duplicate', () => {
      if (get().doc.world.boards.length < 9) duplicateBoardAt(get, int(0, get().doc.world.boards.length - 1))
    }],
    ['switch', () => get().editor.switchBoard(int(0, get().doc.world.boards.length - 1))],
    ['version', () => {
      versions.push(structuredClone(get().doc.world))
      if (versions.length > 6) versions.shift()
    }],
    // Version history › Restore here, as files.restoreSnapshot makes it.
    ['restore', () => void get().doc.apply('Restore version', () => structuredClone(pick(versions)), { replacesWorld: true })],
    ['undo', () => void get().history.undo()],
    ['undo', () => void get().history.undo()],
    ['redo', () => void get().history.redo()],
    ['jump', () => {
      const h = get().history
      get().history.jumpTo(int(0, h.past.length + h.future.length))
    }],
  ]
  for (let step = 0; step < steps; step++) {
    const [name, act] = pick(actions)
    const h0 = get().history
    act()
    if (get().editor.float) get().editor.cancelFloat()
    checkInvariants(get, tags, `${ops}#${seed} step ${step} (${name})`, inspectedSid, lastChangeReplacedWorld(name, h0, get().history), crossedReplacement(name, h0, get().history))
    if (step % 10 === 0) expect(sameBytes(get().doc.world), `${ops} step ${step}: bytes`).toBe(true)
  }
  expect(sameBytes(get().doc.world)).toBe(true)
}

describe('stat tracking: tag oracle (random sessions)', () => {
  for (const ops of ['tool', 'core'] as const) {
    for (const seed of [1, 7, 42, 99, 2024]) {
      it(`${ops} float ops, seed ${seed}`, async () => {
        await run(ops, seed, 250)
      })
    }
  }
})
