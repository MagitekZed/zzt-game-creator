/**
 * Stat identities never reach the bytes (BUILD-PLAN §7.3): the format writers
 * read named fields only, so .ZZT / .BRD output and board sizes are the same
 * with and without Stat.id / Stat.pid, in preserve and clean mode, for DEMO,
 * an adversarial file (pointer junk, forward and self binds, surplus bytes,
 * header junk, trailing bytes) and every world of a scripted editing session
 * with undo / redo. Preserve mode stays byte-identical for an opened file.
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { World } from '../core/model'
import { boardByteSize, parseWorld, serializeBrd, serializeWorld } from '../core/format'
import type { SaveMode } from '../core/format'
import { bindStats, reorderStat, setStatCode, unbindStat } from '../core/ops'
import { boardBlock, worldBytes } from '../core/format/testUtils'
import { ensureIdentity, worldWithoutIdentity } from './identity'
import { rectSelection } from './slices/editor'
import { setup } from '../ui/tools/__tests__/helpers'
import type { TestEnv } from '../ui/tools/__tests__/helpers'
import { clipboardClip, copyToClipboard, pasteClipAsFloat } from '../ui/tools/clipboardService'
import { duplicateBoardAt, moveBoardTo } from '../ui/boards/boardOps'

const DEMO = new Uint8Array(readFileSync(resolve(process.cwd(), 'public/samples/DEMO.ZZT')))
const MODES: readonly SaveMode[] = ['preserve', 'clean']

let env: TestEnv | null = null
afterEach(() => {
  env?.dispose()
  env = null
})

/** An adversarial file: pointer junk and unknown bytes in stat records, a forward bind, a self bind, surplus and trailing bytes, header junk. */
function adversarialBytes(): Uint8Array {
  const board = boardBlock({
    title: 'Adversarial',
    stats: [
      {},
      { x: 10, y: 5, pointer: [1, 2, 3, 4], unk: [9, 8, 7, 6, 5, 4, 3, 2], code: '@a\r#end\r' },
      { x: 12, y: 5, dataLen: -1, pointer: [5, 5, 5, 5] },
      { x: 14, y: 5, dataLen: -4 }, // forward bind
      { x: 16, y: 5, dataLen: -4 }, // self bind
      { x: 18, y: 5, stepX: -32768, stepY: 32767, cycle: -1, follower: 999, leader: -2 },
    ],
    surplus: [0xde, 0xad],
  })
  return worldBytes({ blocks: [boardBlock({ title: 'Title' }), board], headerJunk: { 400: 0x55 }, trailing: [1, 2, 3] })
}

function expectSameBytes(world: World): void {
  const bare = worldWithoutIdentity(world)
  for (const mode of MODES) {
    expect(Buffer.from(serializeWorld(world, { mode })).equals(Buffer.from(serializeWorld(bare, { mode }))), `world, ${mode}`).toBe(true)
    world.boards.forEach((b, i) => {
      expect(boardByteSize(b, mode)).toBe(boardByteSize(bare.boards[i]!, mode))
      expect(Buffer.from(serializeBrd(b, mode)).equals(Buffer.from(serializeBrd(bare.boards[i]!, mode))), `board ${i}, ${mode}`).toBe(true)
    })
  }
}

describe('identities never reach the bytes', () => {
  for (const [name, bytes] of [
    ['DEMO.ZZT', DEMO],
    ['adversarial', adversarialBytes()],
  ] as const) {
    it(`${name}: preserve-save of the loaded (identified) world is byte-identical; clean bytes are unchanged`, () => {
      const parsed = parseWorld(bytes).world
      const identified = ensureIdentity(null, parsed)
      expect(identified).not.toBe(parsed)
      expect(identified.boards.flatMap((b) => b.stats.slice(1)).every((s) => typeof s.id === 'string')).toBe(true)
      // Re-created stats keep their raw record (spread), so preserve mode is untouched.
      parsed.boards.forEach((b, i) => b.stats.forEach((s, j) => expect(identified.boards[i]!.stats[j]!.raw).toBe(s.raw)))
      expect(Buffer.from(serializeWorld(identified, { mode: 'preserve' })).equals(Buffer.from(bytes))).toBe(true)
      expect(Buffer.from(serializeWorld(identified, { mode: 'clean' })).equals(Buffer.from(serializeWorld(parsed, { mode: 'clean' })))).toBe(true)
      expectSameBytes(identified)
    })
  }

  it('every world of a scripted editing session (Move, Cut + Paste, reorder, bind, board ops, undo / redo) writes the same bytes as without identities', () => {
    env = setup({ boardIndex: 11 })
    const get = env.get
    const worlds: World[] = []
    const snap = (): void => void worlds.push(get().doc.world)
    const edit = (label: string, b: number, f: (board: World['boards'][number]) => World['boards'][number]): void => {
      get().doc.apply(label, (w) => ({ ...w, boards: w.boards.map((x, i) => (i === b ? f(x) : x)) }))
      snap()
    }
    snap()
    edit('Code', 11, (b) => setStatCode(b, 5, '@idler\r#send nowhere\r'))
    get().editor.setSelection(rectSelection({ x: 19, y: 9 }, { x: 19, y: 13 }))
    get().editor.liftFloat()
    get().editor.moveFloat(0, 2)
    get().editor.commitFloat()
    snap()
    get().editor.setSelection(rectSelection({ x: 50, y: 21 }, { x: 50, y: 21 }))
    copyToClipboard(get, { cut: true })
    snap()
    get().editor.switchBoard(12)
    pasteClipAsFloat(get, clipboardClip()!, { at: { x: 10, y: 10 } })
    get().editor.commitFloat()
    snap()
    edit('Reorder', 11, (b) => reorderStat(b, 3, 1).board)
    edit('Bind', 11, (b) => bindStats(b, 4, 2))
    edit('Unbind', 11, (b) => unbindStat(b, 2))
    duplicateBoardAt(get, 11)
    snap()
    moveBoardTo(get, 12, 3)
    snap()
    for (let i = 0; i < 4; i++) {
      get().history.undo()
      snap()
    }
    get().history.jumpTo(0)
    snap()
    get().history.redo()
    snap()
    for (const w of [...worlds, ...get().history.past.map((e) => e.world), ...get().history.future.map((e) => e.world)]) expectSameBytes(w)
    // Undo back to the start: preserve mode gives the file again.
    get().history.jumpTo(0)
    expect(Buffer.from(serializeWorld(get().doc.world, { mode: 'preserve' })).equals(Buffer.from(DEMO))).toBe(true)
  })
})
