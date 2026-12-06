/**
 * The command palette's '?' help search, loaded on demand (q-2): the help
 * search index and the page table pull in all the help content (elements,
 * rules, glossary, the ZZT .HLP files), which should not be part of the
 * editor's first download. The palette starts loading it when it opens; until
 * it has arrived, '?' lists the Help commands only, and the palette re-renders
 * when it lands (`useHelpSearchReady`).
 *
 * The chunk is shared with the Help drawer (same modules), so opening one
 * warms the other.
 */

import { useSyncExternalStore } from 'react'

export interface HelpSearchHit {
  readonly topic: string
  readonly title: string
  readonly section: string
  readonly score: number
}

export interface HelpSearchApi {
  /** Best first (the Help drawer's own search). */
  search(term: string, limit: number): readonly HelpSearchHit[]
  /** A help page's title (e.g. 'start' → 'Getting started'). */
  pageTitle(id: string): string
}

let api: HelpSearchApi | null = null
let pending: Promise<HelpSearchApi> | null = null
const listeners = new Set<() => void>()

/** The loaded search, or null while it is still loading (call loadHelpSearch first). */
export function helpSearchApi(): HelpSearchApi | null {
  return api
}

/**
 * Load the help search (idempotent). Resolves with the API; listeners hear
 * about it once. A failed load (offline, or a new deploy, r4-1) is not kept:
 * the next call tries again, and the caller reports the failure.
 */
export function loadHelpSearch(): Promise<HelpSearchApi> {
  if (api) return Promise.resolve(api)
  pending ??= Promise.all([import('../help/search'), import('../help/topics')]).then(
    ([search, topics]) => {
      const loaded: HelpSearchApi = {
        search: (term, limit) => search.searchHelp(search.staticSearchIndex(), term, limit),
        pageTitle: (id) => (topics.PAGES as Readonly<Record<string, { readonly title: string }>>)[id]?.title ?? id,
      }
      api = loaded
      for (const l of [...listeners]) l()
      return loaded
    },
    (error: unknown) => {
      pending = null
      throw error
    },
  )
  return pending
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** True once the help search has loaded (re-renders the caller when it lands). */
export function useHelpSearchReady(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => api !== null,
    () => api !== null,
  )
}
