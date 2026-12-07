// @vitest-environment jsdom
/**
 * LOCAL-ONLY app check with the official ZZT 3.2 worlds (TOWN, CAVES,
 * DUNGEONS, CITY, TOUR), the way an author who downloads them and opens them
 * here would use them.
 *
 * The worlds are NOT part of this repository: Epic's licence lets them be
 * passed on only as the complete, unaltered archive and forbids derivative
 * works. This file only READS them at run time from
 * reference/zzt-32-registered/files (gitignored, present on the maintainer's
 * machine) and skips cleanly everywhere else. It never copies their bytes,
 * boards, text or programs into the repository: no snapshots, no inline
 * expectations of their content. Every expected value is derived from the
 * file at run time (sizes, board counts), and byte comparisons report only
 * the first differing offset.
 *
 * What holds for every official world:
 * - Open through the real files slice: no prompt, no error toast, the world
 *   name / origin / Recent-worlds entry match the file; unchanged after the
 *   validator ran. The normal "Opened" toast, never the "problems ZZT may trip
 *   on" banner (TOWN's saved message timer is an info-level parser issue).
 * - Save with nothing changed writes the file byte for byte (download path,
 *   and the File System Access path with stubbed pickers).
 * - Autosave → reload → reopen from Recent worlds → Save is byte-identical
 *   (storage that structured-clones like IndexedDB).
 * - One edit + undo is back to "saved" and saves byte-identically.
 * - No Blockers or Errors in the Problems feed; useBoardProblems agrees with
 *   the feed per board; every board fits ZZT's limits; thumbnails render.
 * - The Problems feed matches the official-worlds review (2026-12-06): counts
 *   per level, W-NAME-3 only as info for the world opened from its own file,
 *   the reviewed false positives no longer shown as warnings and the true
 *   positives still shown. Findings are named only by rule ID, board, stat and
 *   program line (`rule@B<board>#<stat>[:<line>]`), never by world content.
 * - Walking every board and every stat in the Inspector, with each program
 *   loaded in the Code panel controller, throws nothing and logs no error;
 *   the Code panel's lint agrees with the Problems feed.
 * - Playtest packaging: ZGCTEST copy + ZZT.CFG, header Name = stem, start on
 *   the world's own starting board, the document untouched.
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, cleanup, render, renderHook } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { bstrToUnicode } from '../../core/cp437'
import { E } from '../../core/elements'
import { parseWorld } from '../../core/format'
import type { World } from '../../core/model'
import { MAX_BOARD_BYTES, MAX_STAT, tileIndex } from '../../core/model'
import { placeElement } from '../../core/ops'
import { DEFAULT_PLAYTEST_STEM } from '../../core/playtest'
import { renderBoardThumbnail } from '../../render/thumbnail'
import { MemoryKv } from '../../state/persistence/kv'
import type { KvOp, StoreName } from '../../state/persistence/kv'
import type { FsFileHandle } from '../../state/persistence/fileAccess'
import { stopPersistence } from '../../state/persistence/runtime'
import { memoryStorage, settle, startTestPersistence } from '../../state/persistence/testUtils'
import { selectUnsavedChanges } from '../../state/selectors'
import { appStore, createAppStore } from '../../state/store'
import type { AppStore } from '../../state/store'
import type { UiDiagnostic, UiLevel } from '../../state/types'
import { boardBytes } from '../../state/validation/meters'
import { BoardsTab } from '../boards/BoardsTab'
import { CodeEditorController } from '../code/controller'
import type { CodeProblem } from '../code/problems'
import { CodeSession, programCode } from '../code/session'
import { useBoardProblems } from '../inspector/hooks'
import { BoardInfoPanel } from '../inspector/board/BoardInfoPanel'
import { StatsList } from '../inspector/stats/StatsList'
import { TileInspector } from '../inspector/tile/TileInspector'
import { problemCounts } from '../shell/ProblemsPill'

const DIR = resolve(process.cwd(), 'reference/zzt-32-registered/files')
const WORLDS = ['TOWN', 'CAVES', 'DUNGEONS', 'CITY', 'TOUR'] as const
const available = WORLDS.filter((w) => existsSync(resolve(DIR, `${w}.ZZT`)))

interface Review {
  /**
   * Problems feed counts per level with default Settings. Before the review the
   * feed had TOWN 12 warnings / 2 info / 9 style, CAVES 6 / 1 / 4, DUNGEONS
   * 14 / 2 / 9, CITY 21 / 1 / 6, TOUR 10 / 4 / 4 (tidy-ups unchanged).
   */
  readonly levels: Readonly<Record<UiLevel, number>>
  /** True positives (checked against the engine source): shown as warnings, exactly these copies. */
  readonly warnings: readonly string[]
  /** False positives and deliberate idioms: never shown as warnings (gone, or style / info). */
  readonly notWarnings: readonly string[]
}

const REVIEW: Readonly<Record<(typeof WORLDS)[number], Review>> = {
  TOWN: {
    levels: { blocker: 0, error: 0, warning: 9, tidy: 86, info: 3, style: 9 },
    warnings: ['L58@B29#3:9', 'L64@B31#1:17', 'L65@B32#5:9'],
    notWarnings: ['W-NAME-3@B-#-', 'P-PASS-4@B0#1', 'L58@B31#1:17'],
  },
  CAVES: {
    levels: { blocker: 0, error: 0, warning: 4, tidy: 109, info: 2, style: 4 },
    warnings: ['L65@B23#57:5', 'L103@B41#1:11'],
    notWarnings: ['W-NAME-3@B-#-', 'L69@B41#1:3'],
  },
  DUNGEONS: {
    levels: { blocker: 0, error: 0, warning: 12, tidy: 73, info: 3, style: 7 },
    warnings: ['L64@B1#17:19', ...[21, 22, 23, 24, 25, 26, 27, 28].map((i) => `S-STACK-1@B23#${i}`)],
    notWarnings: ['W-NAME-3@B-#-', 'L65@B23#2:9'],
  },
  CITY: {
    levels: { blocker: 0, error: 0, warning: 13, tidy: 83, info: 2, style: 7 },
    warnings: ['L69@B9#27:7', ...[64, 65, 66, 67, 69, 70, 71, 72].map((i) => `S-STACK-1@B17#${i}`)],
    notWarnings: ['W-NAME-3@B-#-', 'L58@B9#1:30', 'L58@B9#1:31', 'L58@B9#1:41', 'L58@B9#1:42', 'L65@B9#1:29', 'L69@B12#14:3', 'L69@B22#1:15'],
  },
  TOUR: {
    levels: { blocker: 0, error: 0, warning: 8, tidy: 34, info: 5, style: 2 },
    warnings: ['L64@B11#17:21', 'P-EXIT-1@B3#-', 'P-EXIT-1@B9#-', 'P-EXIT-1@B9#-', 'P-PASS-2@B4#83'],
    notWarnings: ['W-NAME-3@B-#-', 'L54@B11#17:3'],
  },
}

/** `rule@B<board>#<stat>` (validator) or `rule@B<board>#<stat>:<line>` (lint, 1-based line): no world content. */
function feedKey(d: UiDiagnostic): string {
  return `${d.rule}@B${d.location.board ?? '-'}#${d.location.stat ?? '-'}${d.codeRef ? `:${d.codeRef.line}` : ''}`
}

function fileBytes(stem: string): Uint8Array {
  return new Uint8Array(readFileSync(resolve(DIR, `${stem}.ZZT`)))
}

/** -1 when equal, else the first differing offset (never prints the bytes themselves). */
function firstDiff(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i
  return a.length === b.length ? -1 : n
}

/** A KvStore that structured-clones on the way in and out, like IndexedDB. */
class CloningKv extends MemoryKv {
  override get<T>(store: StoreName, key: string): Promise<T | undefined> {
    return super.get<T>(store, key).then((v) => (v === undefined ? v : structuredClone(v)))
  }
  override getAll<T>(store: StoreName, prefix?: string): Promise<T[]> {
    return super.getAll<T>(store, prefix).then((list) => list.map((v) => structuredClone(v)))
  }
  override batch(ops: readonly KvOp[]): Promise<void> {
    return super.batch(ops.map((o) => (o.type === 'put' ? { ...o, value: structuredClone(o.value) } : o)))
  }
}

// ---------------------------------------------------------------------------
// Download path capture (the real downloadBytes: Blob → object URL → <a>.click())
// ---------------------------------------------------------------------------

let downloads: Array<{ blob: Blob; name: string }> = []

async function lastDownload(): Promise<{ bytes: Uint8Array; name: string }> {
  const d = downloads.at(-1)
  if (!d) throw new Error('nothing was downloaded')
  return { bytes: new Uint8Array(await d.blob.arrayBuffer()), name: d.name }
}

const pickerWindow = window as unknown as Record<string, unknown>

beforeAll(() => {
  // jsdom has no layout: CodeMirror measures text ranges.
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) }
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => rect })
})

afterAll(() => {
  delete (Range.prototype as unknown as Record<string, unknown>).getClientRects
  delete (Range.prototype as unknown as Record<string, unknown>).getBoundingClientRect
})

beforeEach(() => {
  downloads = []
  const blobs: Blob[] = []
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: (b: Blob) => (blobs.push(b), `blob:test/${blobs.length}`) })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => {} })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ blob: blobs[Number(this.href.split('/').pop()) - 1], name: this.download })
  })
})

afterEach(() => {
  cleanup()
  stopPersistence()
  vi.useRealTimers()
  vi.restoreAllMocks()
  delete pickerWindow.showOpenFilePicker
  delete pickerWindow.showSaveFilePicker
})

async function boot(kv: MemoryKv = new CloningKv(), storage = memoryStorage(), tabId = 'tab'): Promise<{ store: AppStore; t: ReturnType<typeof startTestPersistence> }> {
  const store = createAppStore()
  const t = startTestPersistence(store, { kv, storage, tabId })
  await t.runtime.ready
  return { store, t }
}

/** An empty cell (no stat) on a board, for a test edit. */
function emptyCell(world: World, boardIndex: number): { x: number; y: number } {
  const b = world.boards[boardIndex]
  for (let y = 1; y <= 25; y++) {
    for (let x = 1; x <= 60; x++) {
      if (b.elements[tileIndex(x, y)] === E.EMPTY && !b.stats.some((s) => s.x === x && s.y === y)) return { x, y }
    }
  }
  throw new Error(`board ${boardIndex} has no empty cell`)
}

function levelCounts(list: readonly { level: string }[]): Record<string, number> {
  const c: Record<string, number> = {}
  for (const d of list) c[d.level] = (c[d.level] ?? 0) + 1
  return c
}

describe.skipIf(available.length === 0)('official ZZT 3.2 worlds in the editor (local only: reference/ is not in the repository)', () => {
  for (const stem of available) {
    const fileName = `${stem}.ZZT`

    describe(fileName, () => {
      it('opens through the files slice with the right name, origin and Recent-worlds entry, and stays unchanged', async () => {
        const data = fileBytes(stem)
        const parsed = parseWorld(data).world
        const { store, t } = await boot()
        const get = store.getState
        await get().files.open({ name: fileName, data })
        await settle(10)
        const s = get()
        expect(s.files.prompt).toBeNull()
        expect(s.view.screen).toBe('editor')
        expect(s.view.toasts.filter((x) => x.kind === 'error' || x.kind === 'warning')).toEqual([])
        // The normal "Opened" toast and no "problems ZZT may trip on" banner (only the SECRET flag's protected notice).
        expect(s.view.toasts.some((x) => x.kind === 'success' && x.message === `Opened ${fileName} · ${parsed.boards.length} boards`)).toBe(true)
        expect(s.files.notices.filter((n) => n.kind !== 'protected')).toEqual([])
        expect(bstrToUnicode(s.doc.world.info.name)).toBe(stem)
        expect(s.doc.meta.origin).toEqual({ fileName, mode: 'preserve' })
        expect(s.files.saveMode).toBe('preserve')
        expect(s.doc.world.boards).toHaveLength(parsed.boards.length)
        expect(s.editor.boardIndex).toBe(parsed.info.currentBoard)
        expect(selectUnsavedChanges(s)).toBe(false)
        const entry = s.files.recent.find((r) => r.id === s.files.currentKey)
        expect(entry).toMatchObject({ name: stem, fileName, unsaved: false, boardCount: parsed.boards.length, sizeBytes: data.length, saveMode: 'preserve' })
        expect(entry?.thumb?.width).toBeGreaterThan(0)
        const snaps = await (await t.runtime.repo())!.listSnapshots(s.files.currentKey!)
        expect(snaps.map((x) => [x.reason, x.savedToFile])).toEqual([[`Opened ${fileName}`, true]])
        // The validator never changes the document.
        const rev = get().doc.rev
        await get().validation.validateNow()
        expect(get().doc.rev).toBe(rev)
        expect(selectUnsavedChanges(get())).toBe(false)
      })

      it('Save with nothing changed downloads the file byte for byte', async () => {
        const data = fileBytes(stem)
        const { store } = await boot()
        const get = store.getState
        await get().files.open({ name: fileName, data })
        expect(await get().files.save()).toEqual({ status: 'saved', fileName })
        const { bytes, name } = await lastDownload()
        expect(name).toBe(fileName)
        expect(bytes.length).toBe(data.length)
        expect(firstDiff(bytes, data)).toBe(-1)
        expect(get().view.toasts.some((x) => x.kind === 'success' && x.message.startsWith(`Downloaded ${fileName} `) && x.message.includes('0 boards rewritten'))).toBe(true)
        expect(selectUnsavedChanges(get())).toBe(false)
      })

      it('Save in place (File System Access, pickers stubbed) writes the file byte for byte', async () => {
        const data = fileBytes(stem)
        const written: Uint8Array[] = []
        const picker = vi.fn(async () => {
          throw new Error('no picker may open for an in-place save')
        })
        pickerWindow.showOpenFilePicker = picker
        pickerWindow.showSaveFilePicker = picker
        const handle: FsFileHandle = {
          kind: 'file',
          name: fileName,
          getFile: async () => new File([data.slice()], fileName, { lastModified: 1_000_000 }),
          queryPermission: async () => 'granted',
          createWritable: async () => ({
            write: async (d: BufferSource | Blob) => void written.push(new Uint8Array(d instanceof Blob ? await d.arrayBuffer() : (d as ArrayBuffer))),
            close: async () => {},
          }),
        }
        const store = createAppStore()
        const get = store.getState
        await get().files.open(handle)
        expect(get().files.handle).toBe(handle)
        expect(await get().files.save()).toEqual({ status: 'saved', fileName })
        expect(picker).not.toHaveBeenCalled()
        expect(downloads).toHaveLength(0)
        expect(written).toHaveLength(1)
        expect(firstDiff(written[0], data)).toBe(-1)
      })

      it('autosave → reload → reopen from Recent worlds → Save is byte-identical', async () => {
        const data = fileBytes(stem)
        const kv = new CloningKv()
        const storage = memoryStorage()
        const first = await boot(kv, storage, 'first')
        await first.store.getState().files.open({ name: fileName, data })
        const key = first.store.getState().files.currentKey!
        await first.t.runtime.autosave.flush()
        await settle(10)
        stopPersistence()

        const second = await boot(kv, storage, 'second')
        const get = second.store.getState
        expect(get().files.lastKey).toBe(key)
        expect(get().files.recovery).toBeNull()
        expect(get().files.recent.find((r) => r.id === key)).toMatchObject({ name: stem, fileName, unsaved: false, sizeBytes: data.length })
        await get().files.openRecent(key)
        expect(get().view.screen).toBe('editor')
        expect(get().files.currentKey).toBe(key)
        expect(get().files.saveMode).toBe('preserve')
        expect(selectUnsavedChanges(get())).toBe(false)
        expect(await get().files.save()).toEqual({ status: 'saved', fileName })
        const { bytes } = await lastDownload()
        expect(firstDiff(bytes, data)).toBe(-1)
      })

      it('one edit and its undo are back to "saved", and Save is byte-identical', async () => {
        const data = fileBytes(stem)
        const { store } = await boot()
        const get = store.getState
        await get().files.open({ name: fileName, data })
        const bi = get().editor.boardIndex
        const { x, y } = emptyCell(get().doc.world, bi)
        const changed = get().doc.apply(
          'Draw 1 tile',
          (w) => {
            const boards = w.boards.slice()
            boards[bi] = placeElement(w.boards[bi], x, y, E.SOLID, 0x0e).board
            return { ...w, boards }
          },
          { boardIndex: bi },
        )
        expect(changed).toBe(true)
        expect(selectUnsavedChanges(get())).toBe(true)
        expect(get().history.undo()).toBe(true)
        expect(selectUnsavedChanges(get())).toBe(false)
        expect(await get().files.save()).toEqual({ status: 'saved', fileName })
        expect(firstDiff((await lastDownload()).bytes, data)).toBe(-1)
        // Redo: exactly one board is rewritten; undo again: identical once more.
        expect(get().history.redo()).toBe(true)
        await get().files.save()
        expect(get().view.toasts.some((t) => t.message.includes('1 board rewritten'))).toBe(true)
        expect(firstDiff((await lastDownload()).bytes, data)).not.toBe(-1)
        get().history.undo()
        await get().files.save()
        expect(firstDiff((await lastDownload()).bytes, data)).toBe(-1)
      })

      it('Problems: no Blockers or Errors; useBoardProblems matches the feed; limits, meters and thumbnails are sane', async () => {
        const data = fileBytes(stem)
        const t0 = performance.now()
        await act(async () => {
          await appStore.getState().files.open({ name: fileName, data })
          await appStore.getState().validation.validateNow()
        })
        expect(performance.now() - t0).toBeLessThan(5_000)
        const s = appStore.getState()
        const v = s.validation
        expect(v.stale).toBe(false)
        const pill = problemCounts(s)
        expect(pill.blockers).toBe(0)
        expect(pill.errors).toBe(0)
        const all = [...v.world, ...Object.values(v.byBoard).flat(), ...Object.values(v.oop).flat()]
        const counts = levelCounts(all)
        expect(counts.blocker ?? 0).toBe(0)
        expect(counts.error ?? 0).toBe(0)
        // The official-worlds review (2026-12-06).
        const review = REVIEW[stem]
        expect({ blocker: 0, error: 0, warning: 0, tidy: 0, info: 0, style: 0, ...counts }).toEqual(review.levels)
        expect(pill.warnings).toBe(review.levels.warning)
        // Opened from its own file: the official name is only explained, not warned about.
        expect(v.world.filter((d) => d.rule === 'W-NAME-3').map((d) => d.level)).toEqual(['info'])
        const warned = all.filter((d) => d.level === 'warning').map(feedKey)
        expect(warned.filter((k) => review.warnings.includes(k)).sort()).toEqual([...review.warnings].sort())
        expect(warned.filter((k) => review.notWarnings.includes(k))).toEqual([])
        for (const k of review.notWarnings) {
          expect(all.filter((d) => feedKey(d) === k).every((d) => d.level === 'style' || d.level === 'info'), k).toBe(true)
        }
        const world = s.doc.world
        for (let i = 0; i < world.boards.length; i++) {
          const { result, unmount } = renderHook(() => useBoardProblems(i))
          expect(result.current.length).toBe((v.byBoard[i] ?? []).length)
          unmount()
          const b = world.boards[i]
          expect(b.parseError).toBeUndefined()
          expect(boardBytes(b)).toBeLessThanOrEqual(MAX_BOARD_BYTES)
          expect(b.stats.length - 1).toBeLessThanOrEqual(MAX_STAT)
          const thumb = renderBoardThumbnail(b)
          expect(thumb.width * thumb.height * 4).toBe(thumb.data.length)
        }
        expect(v.meters.boards.value).toBe(world.boards.length)
        expect(['ok', 'warn']).toContain(v.meters.bytes.level)
        expect(['ok', 'warn']).toContain(v.meters.stats.level)
        expect(v.meters.worldBytes).toBe(data.length)
      })

      it('walking every board and stat in the Inspector, with every program in the Code panel, throws nothing; its lint matches the feed', async () => {
        const data = fileBytes(stem)
        await act(async () => {
          await appStore.getState().files.open({ name: fileName, data })
          await appStore.getState().validation.validateNow()
        })
        const get = appStore.getState
        const errors = vi.spyOn(console, 'error')
        const rev = get().doc.rev
        vi.useFakeTimers()
        const { container } = render(
          <>
            <TileInspector />
            <StatsList />
            <BoardInfoPanel />
            <BoardsTab />
          </>,
        )
        expect(container.querySelectorAll('[role="grid"][aria-label="Boards"] [role="row"]')).toHaveLength(get().doc.world.boards.length)
        const parent = document.createElement('div')
        document.body.append(parent)
        let reported: CodeProblem[] = []
        const ctl = new CodeEditorController(parent, {
          getState: get,
          subscribe: (l) => appStore.subscribe(l),
          session: new CodeSession(get),
          onCaret: () => undefined,
          onProblems: (p) => void (reported = p),
          onNotice: () => undefined,
          onGoTo: () => undefined,
          onPushRefused: () => undefined,
          onWhy: () => undefined,
          onQuickFix: () => undefined,
        })
        const world = get().doc.world
        let programs = 0
        const mismatches: string[] = []
        try {
          for (let bi = 0; bi < world.boards.length; bi++) {
            act(() => void get().editor.switchBoard(bi))
            expect(get().editor.boardIndex).toBe(bi)
            const board = world.boards[bi]
            for (let si = 0; si < board.stats.length; si++) {
              const st = board.stats[si]
              act(() => get().editor.inspect({ boardIndex: bi, x: st.x, y: st.y, statIndex: si }))
              const code = programCode(world, { boardIndex: bi, statIndex: si })
              if (si === 0 || code.length === 0) continue
              programs++
              ctl.setBuffer({ boardIndex: bi, statIndex: si }, code, false, `Program ${bi}:${si}`)
              expect(ctl.buffer).toMatchObject({ boardIndex: bi, statIndex: si })
              // CodeMirror's linter runs 250 ms after the buffer changes and posts its results from a promise.
              await vi.advanceTimersByTimeAsync(400)
              const shown = ctl.problems().filter((p) => p.severity !== 'style')
              const feed = (get().validation.oop[`${bi}:${si}`] ?? []).filter((d) => d.level !== 'style')
              if (shown.map((p) => p.rule).sort().join() !== feed.map((d) => d.rule).sort().join()) mismatches.push(`${bi}:${si}`)
            }
          }
        } finally {
          ctl.destroy()
          parent.remove()
        }
        expect(Array.isArray(reported)).toBe(true)
        expect(programs).toBeGreaterThan(0)
        expect(mismatches).toEqual([])
        expect(errors).not.toHaveBeenCalled()
        expect(get().view.hud).toBeNull()
        expect(get().view.toasts.filter((x) => x.kind === 'error')).toEqual([])
        // Looking is not editing.
        expect(get().doc.rev).toBe(rev)
        expect(get().history.past).toHaveLength(0)
        expect(selectUnsavedChanges(get())).toBe(false)
      })

      it('Playtest packages a ZGCTEST copy with its ZZT.CFG and leaves the document alone', async () => {
        const data = fileBytes(stem)
        const parsed = parseWorld(data).world
        const store = createAppStore()
        const get = store.getState
        await get().files.open({ name: fileName, data })
        const rev = get().doc.rev
        expect(get().playtest.start('world')).toBe('started')
        const run = get().playtest.run
        expect(run).not.toBeNull()
        const payload = run!.payload
        expect(payload.stem).toBe(DEFAULT_PLAYTEST_STEM)
        expect(new TextDecoder('latin1').decode(payload.cfgBytes)).toBe(`*${DEFAULT_PLAYTEST_STEM}\r\nREGISTERED\r\n`)
        const copy = parseWorld(payload.worldBytes)
        expect(copy.issues.filter((i) => i.severity === 'error' || i.severity === 'warning')).toEqual([])
        expect(bstrToUnicode(copy.world.info.name)).toBe(DEFAULT_PLAYTEST_STEM)
        expect(copy.world.info.currentBoard).toBe(parsed.info.currentBoard)
        expect(copy.world.info.isSave).toBe(0)
        expect(copy.world.boards).toHaveLength(parsed.boards.length)
        // The test copy never touches the open document (nor its saved state).
        expect(get().doc.rev).toBe(rev)
        expect(bstrToUnicode(get().doc.world.info.name)).toBe(stem)
        expect(selectUnsavedChanges(get())).toBe(false)
        get().playtest.stop()
        expect(get().playtest.status).toBe('idle')
      })
    })
  }
})
