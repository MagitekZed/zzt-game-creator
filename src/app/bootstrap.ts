/**
 * App start-up (called once from src/main.tsx before the first render):
 * registers every command, keeps the registry in sync with the user's key
 * rebindings, and opens a fresh ZZT world (core createWorld) so the editor
 * is usable immediately. WP8 may later replace the initial world with a
 * recovered autosave from its own start-up code.
 */

import { createWorld } from '../core/create'
import type { CommandRegistry } from '../state/commands'
import { commandRegistry } from '../state/commands'
import { appStore } from '../state/store'
import type { AppStore } from '../state/store'
import { installChunkErrorToasts, isChunkLoadError, showChunkErrorToast } from '../ui/shell/chunkErrors'
import { registerAll } from './registerAll'

export interface BootstrapOptions {
  readonly registry?: CommandRegistry
  readonly store?: AppStore
}

const booted = new WeakSet<CommandRegistry>()

/** Idempotent per registry. Returns a function that stops the key-override sync. */
export function bootstrap(opts: BootstrapOptions = {}): () => void {
  const registry = opts.registry ?? commandRegistry
  const store = opts.store ?? appStore
  if (booted.has(registry)) return () => {}
  booted.add(registry)

  registerAll(registry)
  const stopSync = store.subscribe((s) => s.prefs.keyOverrides, (o) => registry.setOverrides(o), { fireImmediately: true })
  store.getState().doc.loadWorld(createWorld(), undefined, { fileName: null, mode: 'clean' })
  const stopErrors = installGlobalErrorToasts(store)
  const stopChunkErrors = installChunkErrorToasts(store)
  return () => {
    stopSync()
    stopErrors()
    stopChunkErrors()
  }
}

/** Browser noise that is not an app failure (Chrome reports ResizeObserver loops as window errors). */
const BENIGN_ERROR = /ResizeObserver loop/i
/** At most one "Something went wrong" toast per this many ms. */
const ERROR_TOAST_GAP_MS = 10_000

/**
 * Last-resort reporting for errors that escape React's error boundaries
 * (event handlers, timers, promises): log them and tell the user once that
 * the world is safe (it is autosaved). Render errors are handled by the
 * shell's RegionBoundary components. A lazy chunk that failed to load (a new
 * deploy, or offline; r4-1) gets the sticky Reload toast instead.
 */
export function installGlobalErrorToasts(store: AppStore, win: Window | undefined = typeof window === 'undefined' ? undefined : window): () => void {
  if (!win || typeof win.addEventListener !== 'function') return () => {}
  let lastToast = -Infinity
  const report = (what: string, error: unknown): void => {
    const text = error instanceof Error ? error.message : String(error ?? '')
    if (BENIGN_ERROR.test(text)) return
    console.error(`Unhandled ${what}`, error)
    if (isChunkLoadError(error)) {
      showChunkErrorToast(store)
      return
    }
    const now = Date.now()
    if (now - lastToast < ERROR_TOAST_GAP_MS) return
    lastToast = now
    try {
      store.getState().view.toast({ kind: 'error', message: 'Something went wrong — your world is autosaved.' })
    } catch {
      /* the store itself failed: the console has the details */
    }
  }
  const onError = (e: ErrorEvent): void => report('error', e.error ?? e.message)
  const onRejection = (e: PromiseRejectionEvent): void => report('promise rejection', e.reason)
  win.addEventListener('error', onError)
  win.addEventListener('unhandledrejection', onRejection)
  return () => {
    win.removeEventListener('error', onError)
    win.removeEventListener('unhandledrejection', onRejection)
  }
}
