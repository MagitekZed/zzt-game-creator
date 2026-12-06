// @vitest-environment jsdom
/**
 * End-to-end author flow through the real store, commands and package
 * services (no React): new world → Pencil places a Normal wall and an Object
 * (tool module + ToolPointerEvents) → the Object's program is written through
 * the code slice and WP6's editing session → a board is added and linked →
 * validation finds no Blockers → Save (download path) → the bytes re-parse
 * with core parseWorld → undo/redo restore every step. Also: DEMO.ZZT from
 * public/samples opens and preserve-saves byte-identically.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bstrToUnicode } from '../../core/cp437'
import { E } from '../../core/elements'
import { parseWorld, serializeWorld } from '../../core/format'
import { tileIndex } from '../../core/model'
import type { World } from '../../core/model'
import { resolveCode } from '../../core/model'
import { statAt } from '../../core/ops'
import { CommandRegistry } from '../../state/commands'
import { stopPersistence } from '../../state/persistence/runtime'
import { settle, startTestPersistence } from '../../state/persistence/testUtils'
import { selectBlockerCount } from '../../state/selectors'
import { createAppStore } from '../../state/store'
import type { AppStore } from '../../state/store'
import { addNewBoard, linkBoards } from '../../ui/boards'
import { CodeSession } from '../../ui/code/session'
import { getToolModule } from '../../ui/tools'
import type { ToolModule, ToolPointerEvent } from '../../ui/tools/types'
import { registerAll } from '../registerAll'

const EAST = 3
const WEST = 2

/** Blobs handed to URL.createObjectURL by the download path, with the file names clicked. */
let downloads: Array<{ blob: Blob; name: string }> = []

beforeEach(() => {
  downloads = []
  const blobs: Blob[] = []
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: (b: Blob) => (blobs.push(b), `blob:test/${blobs.length}`) })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => {} })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    const i = Number(this.href.split('/').pop()) - 1
    downloads.push({ blob: blobs[i], name: this.download })
  })
})

afterEach(() => {
  stopPersistence()
  vi.restoreAllMocks()
})

async function lastDownload(): Promise<{ bytes: Uint8Array; name: string }> {
  const d = downloads.at(-1)
  if (!d) throw new Error('nothing was downloaded')
  return { bytes: new Uint8Array(await d.blob.arrayBuffer()), name: d.name }
}

async function boot(): Promise<{ store: AppStore; registry: CommandRegistry }> {
  const store = createAppStore()
  const { runtime } = startTestPersistence(store)
  await runtime.ready
  const registry = new CommandRegistry({ getState: store.getState, platform: 'other' })
  registerAll(registry)
  return { store, registry }
}

function pointer(cell: { x: number; y: number }, button: number, buttons: number, t: number): ToolPointerEvent {
  return { cell, inside: true, button, buttons, shift: false, ctrl: false, alt: false, meta: false, pointerType: 'mouse', timeStamp: t, clientX: 0, clientY: 0, clickCount: 1 }
}

let clock = 1000
/** A single left click on a cell, as WP2's CanvasInputController delivers it. */
function click(mod: ToolModule, store: AppStore, cell: { x: number; y: number }): void {
  const ctx = { getState: store.getState }
  clock += 1000 // never a double-click
  mod.onPointerMove({ ...pointer(cell, -1, 0, clock - 10) }, ctx)
  mod.onPointerDown(pointer(cell, 0, 1, clock), ctx)
  mod.onPointerUp(pointer(cell, 0, 0, clock + 5), ctx)
}

function canonical(w: World): string {
  return Array.from(serializeWorld(w, { mode: 'clean' })).join(',')
}

describe('author flow (integration)', () => {
  it('new world → draw → code → boards → validate → save → re-parse → undo/redo', async () => {
    const { store, registry } = await boot()
    const get = store.getState

    // 1. New world (WP8 template: title screen + first board, Pencil + Solid).
    get().files.newWorld({ name: 'quest' })
    expect(get().view.screen).toBe('editor')
    expect(get().doc.world.boards).toHaveLength(2)
    expect(get().editor.boardIndex).toBe(1)
    const start = get().doc.world
    expect(get().history.past).toHaveLength(0)

    // 2. Pencil through its command, then a Normal wall and an Object through the tool module.
    get().editor.setTool('select')
    expect(registry.run('tool.pencil', { source: 'key', scope: 'board' })).toBe(true)
    expect(get().editor.tool).toBe('pencil')
    const pencil = getToolModule('pencil')!
    get().editor.setElement(E.NORMAL, 'palette')
    click(pencil, store, { x: 10, y: 5 })
    expect(get().doc.txn).toBeNull()
    expect(get().doc.world.boards[1].elements[tileIndex(10, 5)]).toBe(E.NORMAL)

    get().editor.setElement(E.OBJECT, 'palette')
    click(pencil, store, { x: 20, y: 8 })
    // Essentials prompts: an Object is inspected (or prompted); settle any prompt so the placement commits.
    if (get().editor.placementPrompt) get().editor.acceptPrompt()
    expect(get().doc.txn).toBeNull()
    const board1 = get().doc.world.boards[1]
    expect(board1.elements[tileIndex(20, 8)]).toBe(E.OBJECT)
    const si = statAt(board1, 20, 8)
    expect(si).toBeGreaterThan(0)

    // 3. Its program, through the code slice and WP6's editing session (one history entry).
    const ref = { boardIndex: 1, statIndex: si }
    get().code.openCode(ref)
    expect(get().code.panelOpen).toBe(true)
    expect(get().code.buffers).toContainEqual(expect.objectContaining(ref))
    const program = '@guard\r#end\r:touch\rHalt! Who goes there?\r#end\r'
    const session = new CodeSession(get)
    expect(session.push(ref, program)).toBe('ok')
    session.seal()
    expect(resolveCode(get().doc.world.boards[1], si)).toBe(program)
    get().code.closePanel()

    // 4. A new board, linked both ways from board 1's east edge.
    const added = addNewBoard(get, { title: 'Cave' })
    expect(added.ok).toBe(true)
    const caveIndex = added.ok ? added.value : -1
    expect(caveIndex).toBe(2)
    expect(linkBoards(get, 1, EAST, caveIndex, true).ok).toBe(true)
    expect(get().doc.world.boards[1].info.exits[EAST]).toBe(caveIndex)
    expect(get().doc.world.boards[caveIndex].info.exits[WEST]).toBe(1)

    // 5. Validation: nothing blocks the save.
    await get().validation.validateNow()
    expect(selectBlockerCount(get())).toBe(0)

    // 6. Save (no File System Access in jsdom → download) and re-parse the bytes with core.
    const outcome = await get().files.save()
    expect(outcome).toEqual({ status: 'saved', fileName: 'QUEST.ZZT' })
    expect(get().files.savedRev).toBe(get().doc.rev)
    const { bytes, name } = await lastDownload()
    expect(name).toBe('QUEST.ZZT')
    const parsed = parseWorld(bytes)
    const w = parsed.world
    expect(bstrToUnicode(w.info.name)).toBe('QUEST')
    expect(w.boards).toHaveLength(3)
    expect(w.boards[1].elements[tileIndex(10, 5)]).toBe(E.NORMAL)
    expect(w.boards[1].elements[tileIndex(20, 8)]).toBe(E.OBJECT)
    expect(resolveCode(w.boards[1], statAt(w.boards[1], 20, 8))).toBe(program)
    expect(w.boards[1].info.exits[EAST]).toBe(2)
    expect(w.boards[2].info.exits[WEST]).toBe(1)
    expect(bstrToUnicode(w.boards[2].title)).toBe('Cave')
    // What was written is exactly the document (clean mode).
    expect(Array.from(bytes).join(',')).toBe(canonical(get().doc.world))

    // 7. Undo everything, then redo everything.
    const final = get().doc.world
    const steps = get().history.past.length
    expect(steps).toBeGreaterThanOrEqual(5)
    for (let i = 0; i < steps; i++) get().history.undo()
    expect(get().history.past).toHaveLength(0)
    expect(canonical(get().doc.world)).toBe(canonical(start))
    for (let i = 0; i < steps; i++) get().history.redo()
    expect(canonical(get().doc.world)).toBe(canonical(final))
    await settle()
  })

  it('opens public/samples/DEMO.ZZT through the files slice and preserve-saves it byte-identically', async () => {
    const { store } = await boot()
    const get = store.getState
    const demo = new Uint8Array(readFileSync(resolve(process.cwd(), 'public/samples/DEMO.ZZT')))
    await get().files.open({ name: 'DEMO.ZZT', data: demo })
    expect(get().view.screen).toBe('editor')
    expect(get().files.saveMode).toBe('preserve')
    expect(get().doc.world.boards.length).toBeGreaterThan(1)
    const outcome = await get().files.save()
    expect(outcome.status).toBe('saved')
    const { bytes, name } = await lastDownload()
    expect(name).toBe('DEMO.ZZT')
    expect(bytes.length).toBe(demo.length)
    expect(Buffer.from(bytes).equals(Buffer.from(demo))).toBe(true)
    await settle()
  })
})
