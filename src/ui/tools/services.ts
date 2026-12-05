/**
 * Editor services WP3 installs into the store (BUILD-PLAN §4.3):
 * - floatOps: TOOL_FLOAT_OPS (Move keeps stat order; binds/notices per §8.4);
 * - plotAtCursor: Draw-mode moves and ZZT Shift+arrows (keyboardDrawing);
 * - cancelGesture: Esc cascade step 2 — the pointer gesture in progress, or
 *   a keyboard shape anchor (with its preview).
 * plus the document copy / cut / paste listeners (clipboardService).
 *
 * `installToolServices(get)` is called once from registerCommands with the
 * registry's state getter; tests call it with their own store's getState.
 */

import { installEditorServices } from '../../state/slices/editor'
import { installClipboardListeners } from './clipboardService'
import { setFloatOpsContext, TOOL_FLOAT_OPS } from './floatOps'
import { cancelActiveGesture } from './gesture'
import { cancelShapeAnchor, plotAtCursor } from './keyboardDrawing'
import type { GetState } from './shared'
import { clearPreview } from './shared'
import { publishToolHint } from './toolRegistry'
import type { AppStore } from '../../state/store'

let installed: { get: GetState; uninstall: () => void } | null = null

/** The state getter services were installed with (null before installation). */
export function servicesGet(): GetState | null {
  return installed?.get ?? null
}

export interface InstallOptions {
  /** Listen for copy/cut/paste on this target (default: `document` when it exists). Pass null to skip. */
  readonly clipboardTarget?: Pick<Document, 'addEventListener' | 'removeEventListener'> | null
  /** The store (subscribeWithSelector API): keeps the StatusBar hint in step with tool / mode changes made elsewhere. */
  readonly store?: Pick<AppStore, 'subscribe'>
}

/** Install WP3's editor services and listeners; returns the uninstall function. Re-installing replaces the previous set. */
export function installToolServices(get: GetState, opts: InstallOptions = {}): () => void {
  installed?.uninstall()
  const uninstallServices = installEditorServices({
    floatOps: TOOL_FLOAT_OPS,
    plotAtCursor: (g) => plotAtCursor(g),
    cancelGesture: () => {
      if (cancelActiveGesture()) {
        clearPreview()
        return true
      }
      return cancelShapeAnchor(get)
    },
  })
  setFloatOpsContext(get)
  const target = opts.clipboardTarget === undefined ? (typeof document === 'undefined' ? null : document) : opts.clipboardTarget
  const uninstallClipboard = target ? installClipboardListeners(target, get) : () => {}
  const unsubscribeHint = opts.store
    ? opts.store.subscribe(
        (s) => `${s.editor.tool}|${s.editor.mode}|${s.editor.toolOptions.fillMode}|${s.editor.toolOptions.rectFilled}`,
        () => publishToolHint(get),
      )
    : () => {}
  const entry = {
    get,
    uninstall: () => {
      unsubscribeHint()
      uninstallClipboard()
      uninstallServices()
      setFloatOpsContext(null)
      if (installed === entry) installed = null
    },
  }
  installed = entry
  return entry.uninstall
}
