/**
 * Chunks that fail to load (r4-1). The Code panel, Help, the world map, the
 * playtest overlay, the dialogs, the drawer views and the '?' help search are
 * separate chunks (q-2, BUILD-PLAN §7). On GitHub Pages a deploy replaces the
 * hashed files, so a tab opened before it gets 404s for chunks it has not
 * loaded yet; offline, every fetch fails. The browser keeps a failed module
 * import in its module map and React.lazy keeps the rejected promise, so
 * retrying in the page can't recover: only a reload can. Reloading is safe:
 * the world is autosaved, and the persistence runtime's beforeunload handler
 * flushes a pending write (and asks first while one is still running).
 *
 * A leaf module (no React, no barrels): app/bootstrap, the shell's
 * RegionBoundary and DialogHost and the command palette use it.
 */

import type { AppStore } from '../../state/store'

/** Messages browsers and Vite give for a dynamic import or preload that failed. */
const CHUNK_ERROR =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|Loading (?:CSS )?chunk \S+ failed/i

/** True for the error a failed lazy chunk (or its preloaded CSS) rejects with, also when wrapped (`cause`). */
export function isChunkLoadError(error: unknown): boolean {
  let e = error
  for (let depth = 0; e !== null && e !== undefined && depth < 4; depth++) {
    const text = e instanceof Error ? e.message : typeof e === 'string' ? e : String((e as { message?: unknown }).message ?? '')
    if (CHUNK_ERROR.test(text)) return true
    e = typeof e === 'object' ? (e as { cause?: unknown }).cause : undefined
  }
  return false
}

/** What to tell the user (shown by RegionBoundary and the toast). */
export const CHUNK_ERROR_TEXT = 'ZZT Game Creator was updated, or you are offline. Reload to continue; your world is autosaved in this browser.'

/** One toast for every failed chunk (view.toast replaces a toast with the same id). */
export const CHUNK_ERROR_TOAST_ID = 'zgc-chunk-error'

/** Reload the page (the only way to recover a failed chunk). */
export function reloadPage(): void {
  if (typeof window !== 'undefined') window.location.reload()
}

/** A sticky error toast with a Reload action; shown once however many chunks fail. */
export function showChunkErrorToast(store: Pick<AppStore, 'getState'>): void {
  try {
    store.getState().view.toast({
      id: CHUNK_ERROR_TOAST_ID,
      kind: 'error',
      message: `Part of the editor couldn't be loaded. ${CHUNK_ERROR_TEXT}`,
      actions: [{ label: 'Reload', run: reloadPage }],
      durationMs: null,
    })
  } catch {
    /* the store itself failed: the console has the details */
  }
}

/**
 * Vite's preload helper dispatches 'vite:preloadError' on window when a lazy
 * chunk's dependencies (JS or CSS) fail to load, then rethrows unless the
 * event is cancelled. Show the Reload toast; the error still reaches the
 * panel's RegionBoundary, which offers Reload too. Returns the uninstall
 * function.
 */
export function installChunkErrorToasts(store: Pick<AppStore, 'getState'>, win: Window | undefined = typeof window === 'undefined' ? undefined : window): () => void {
  if (!win || typeof win.addEventListener !== 'function') return () => {}
  const onPreloadError = (): void => showChunkErrorToast(store)
  win.addEventListener('vite:preloadError', onPreloadError)
  return () => win.removeEventListener('vite:preloadError', onPreloadError)
}
