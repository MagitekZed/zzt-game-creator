/**
 * Test helpers for WP3 (not used by app code): a real store (createAppStore)
 * holding DEMO.ZZT or a small synthetic world, pointer events, and the
 * WP3 services installed against that store.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import type { Board, World } from '../../../core/model'
import { tileIndex } from '../../../core/model'
import { parseWorld } from '../../../core/format'
import { createAppStore } from '../../../state/store'
import type { AppStore, RootState } from '../../../state/store'
import { storeWith, worldWithBoards } from '../../../state/testUtils'
import { CommandRegistry } from '../../../state/commands'
import { registerCoreCommands } from '../../../app/coreCommands'
import type { CellPos } from '../../../state/types'
import { clearKeyLayers, topKeyLayer } from '../../input/layers'
import type { KeyEventLike } from '../../../state/commands'
import { installToolServices } from '../services'
import { toolPreviewStore } from '../types'
import type { ToolContext, ToolPointerEvent } from '../types'
import { resetClipboard } from '../clipboardService'
import { resetClickTracking } from '../tools/common'
import { resetLastPlaced } from '../tools/pencil'
import { cancelActiveGesture } from '../gesture'
import { dropToolsLayer } from '../keyLayer'
import { registerCommands } from '../commands'

let demoCache: Uint8Array | null = null

/** DEMO.ZZT (read lazily; under jsdom import.meta.url is not a file URL, so fall back to the project root). */
export function demoBytes(): Uint8Array {
  if (!demoCache) {
    const url = new URL('../../../core/__fixtures__/DEMO.ZZT', import.meta.url)
    const path = url.protocol === 'file:' ? fileURLToPath(url.href) : resolve(process.cwd(), 'src/core/__fixtures__/DEMO.ZZT')
    demoCache = new Uint8Array(readFileSync(path))
  }
  return demoCache
}

export function demoWorld(): World {
  return parseWorld(demoBytes()).world
}

export interface TestEnv {
  readonly store: AppStore
  readonly get: () => RootState
  readonly ctx: ToolContext
  readonly registry: CommandRegistry
  readonly dispose: () => void
}

/**
 * A store holding `world` (default DEMO.ZZT) on board `boardIndex`, with WP0a's
 * core commands + WP3's commands registered on a fresh registry and the WP3
 * services installed against this store (no DOM clipboard listeners).
 */
export function setup(opts: { world?: World; boardIndex?: number } = {}): TestEnv {
  resetToolGlobals()
  const store = opts.world ? storeWith(opts.world) : storeWith(demoWorld())
  if (opts.boardIndex !== undefined) store.getState().editor.switchBoard(opts.boardIndex)
  const get = store.getState
  const registry = new CommandRegistry({ getState: get, platform: 'other' })
  registerCoreCommands(registry)
  registerCommands(registry)
  // registerCommands installed services with document listeners when a DOM exists; re-install without them.
  const uninstall = installToolServices(get, { clipboardTarget: null })
  store.getState().editor.setModality('keyboard')
  return {
    store,
    get,
    ctx: { getState: get },
    registry,
    dispose: () => {
      uninstall()
      resetToolGlobals()
    },
  }
}

export function syntheticSetup(nBoards = 3): TestEnv {
  return setup({ world: worldWithBoards(nBoards), boardIndex: 1 })
}

export function resetToolGlobals(): void {
  cancelActiveGesture()
  toolPreviewStore.setState({ preview: null, cursor: 'default', hint: '' })
  resetClipboard({ storage: true })
  resetClickTracking()
  resetLastPlaced()
  dropToolsLayer()
  clearKeyLayers()
}

let ts = 1000

/** A pointer event at a cell (primary button by default). */
export function pev(cell: CellPos, opts: Partial<Omit<ToolPointerEvent, 'cell'>> = {}): ToolPointerEvent {
  ts += 1000
  return {
    cell,
    inside: true,
    button: 0,
    buttons: 1,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    pointerType: 'mouse',
    timeStamp: ts,
    ...opts,
  }
}

export function move(cell: CellPos, opts: Partial<Omit<ToolPointerEvent, 'cell'>> = {}): ToolPointerEvent {
  return pev(cell, { button: -1, ...opts })
}

export function key(k: string, opts: Partial<KeyEventLike> & { code?: string } = {}): KeyEventLike {
  return { key: k, code: opts.code ?? '', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, repeat: false, ...opts }
}

/** Send a key to the topmost key layer (what the InputDispatcher does first). */
export function layerKey(k: KeyEventLike): boolean {
  const layer = topKeyLayer()
  return layer?.onKeyDown ? layer.onKeyDown(k) : false
}

export function board(env: TestEnv, i = env.get().editor.boardIndex): Board {
  return env.get().doc.world.boards[i]
}

export function tile(env: TestEnv, x: number, y: number, bi = env.get().editor.boardIndex): { element: number; colour: number } {
  const b = board(env, bi)
  const i = tileIndex(x, y)
  return { element: b.elements[i], colour: b.colors[i] }
}

export function historyLabels(env: TestEnv): string[] {
  return env.get().history.past.map((e) => e.label)
}

/** A clean store without services (pure-function tests). */
export function bareStore(world: World = worldWithBoards(2)): AppStore {
  const s = createAppStore()
  s.getState().doc.loadWorld(world, undefined, { fileName: null, mode: 'clean' })
  return s
}
