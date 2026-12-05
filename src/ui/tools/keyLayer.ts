/**
 * The tools key layer (WP3): ONE key layer (src/ui/input/layers) that sees
 * board keys before the CommandRegistry while a float, Text mode or a
 * keyboard shape anchor is active (UI-SPEC §20.2 "Float scope", "Text mode",
 * "Shape anchor"). Focus stays on the board; the layer has no scope and no
 * `close`, so Esc still runs the cascade (§4.3).
 *
 * Handlers register themselves (float keys, text typing, shape anchor) with a
 * priority; the layer is pushed on demand (`ensureToolsLayer`) and removes
 * itself as soon as no handler is active. Keys only reach handlers when the
 * focus target resolves to Board scope (never while typing in an input).
 */

import type { KeyEventLike } from '../../state/commands'
import { layerScopes, pushKeyLayer } from '../input/layers'
import { describeTarget, resolveScope } from '../input/scope'
import type { RootState } from '../../state/store'
import type { GetState } from './shared'

export interface ToolsLayerHandler {
  readonly id: string
  /** Lower runs first. */
  readonly priority: number
  active(s: RootState): boolean
  /** Return true when the key was handled (consumed). */
  onKey(ev: KeyEventLike, get: GetState): boolean
}

const handlers: ToolsLayerHandler[] = []

export function registerToolsLayerHandler(h: ToolsLayerHandler): void {
  const i = handlers.findIndex((x) => x.id === h.id)
  if (i >= 0) handlers.splice(i, 1)
  handlers.push(h)
  handlers.sort((a, b) => a.priority - b.priority)
}

export const TOOLS_LAYER_ID = 'zgc.tools'

let removeLayer: (() => void) | null = null
let layerGet: GetState | null = null

/** Does a key event come from Board scope (not an input, list, popover, dialog…)? */
export function isBoardKeyEvent(ev: KeyEventLike, get: GetState): boolean {
  const target = (ev as KeyEventLike & { target?: unknown }).target
  const info = describeTarget(target ?? null)
  const s = get()
  const scope = resolveScope({
    modalOpen: s.view.dialogs.some((d) => d.modal),
    playtestActive: s.playtest.status !== 'idle',
    domScopes: info.domScopes,
    editable: info.editable,
    layerScopes: layerScopes(),
  })
  if (scope !== 'board') return false
  // A focused button keeps Enter/Space (activation).
  if (info.control && (ev.key === 'Enter' || ev.key === ' ')) return false
  return true
}

function anyActive(s: RootState): boolean {
  return handlers.some((h) => h.active(s))
}

/** The layer's key handler (exported for tests). */
export function toolsLayerKeyDown(ev: KeyEventLike, get: GetState): boolean {
  const s = get()
  if (!anyActive(s)) {
    dropToolsLayer()
    return false
  }
  if (ev.isComposing) return false
  if (!isBoardKeyEvent(ev, get)) return false
  for (const h of handlers) {
    if (h.active(get()) && h.onKey(ev, get)) return true
  }
  return false
}

/** Push the tools layer if it is not on the stack (idempotent; re-pushing moves it to the top). */
export function ensureToolsLayer(get: GetState): void {
  layerGet = get
  if (removeLayer) removeLayer()
  removeLayer = pushKeyLayer({
    id: TOOLS_LAYER_ID,
    onKeyDown: (ev) => toolsLayerKeyDown(ev, layerGet ?? get),
  })
}

export function dropToolsLayer(): void {
  if (removeLayer) {
    removeLayer()
    removeLayer = null
  }
}

export function toolsLayerPushed(): boolean {
  return removeLayer !== null
}
