/**
 * BottomDrawer tab contents (BUILD-PLAN §6): Problems → ProblemsView (WP9),
 * References → ReferencesView (WP6), History → HistoryView (WP1),
 * Find → FindView (WP9).
 *
 * Each view is its own lazy chunk (r4-2): the drawer is closed at start-up.
 * They load from their leaf modules (never a package barrel); BottomDrawer
 * renders them inside Suspense. A focus request (F8, Ctrl+Shift+F) waits in
 * validation/focusRequests until the view mounts and takes it.
 */

import { lazy, type ComponentType } from 'react'
import type { DrawerTab } from '../../state/types'

type AnyComponent = ComponentType<Record<string, unknown>>

function lazyView(load: () => Promise<ComponentType<never>>): AnyComponent {
  return lazy(() => load().then((C) => ({ default: C as AnyComponent })))
}

const EXTERNAL_VIEWS: Readonly<Record<Exclude<DrawerTab, 'history'>, AnyComponent>> = {
  problems: lazyView(() => import('../validation/ProblemsView').then((m) => m.ProblemsView)),
  references: lazyView(() => import('../code/ReferencesView').then((m) => m.ReferencesView)),
  find: lazyView(() => import('../validation/FindView').then((m) => m.FindView)),
}

/** The shell's own History tab (a lazy chunk too). */
export const LazyHistoryView: AnyComponent = lazyView(() => import('./HistoryView').then((m) => m.HistoryView))

/** The component another package provides for a drawer tab (History is the shell's own). */
export function externalDrawerView(tab: Exclude<DrawerTab, 'history'>): AnyComponent | null {
  return EXTERNAL_VIEWS[tab] ?? null
}

/** Every drawer tab is available now that all packages have landed (kept for callers and tests). */
export function isDrawerTabAvailable(tab: DrawerTab): boolean {
  return tab === 'history' || externalDrawerView(tab) !== null
}
