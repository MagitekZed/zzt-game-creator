/**
 * Tiny UI channel between WP7 commands and the Boards tab: a freshly added
 * board asks for its inline rename (§13.2 "Inserted after current, titled
 * 'Untitled N' with inline rename focused"). The Boards tab takes the request
 * if it is on screen within a moment; otherwise it expires.
 */

let pending: { readonly index: number; readonly at: number } | null = null
const listeners = new Set<() => void>()

/** How long a rename request stays valid. */
export const RENAME_REQUEST_MS = 1500

export function requestRename(index: number): void {
  pending = { index, at: Date.now() }
  for (const l of listeners) l()
}

/** Takes (and clears) a fresh rename request. */
export function takeRenameRequest(now: number = Date.now()): number | null {
  const p = pending
  pending = null
  return p && now - p.at <= RENAME_REQUEST_MS ? p.index : null
}

export function onRenameRequest(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
