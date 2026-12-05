/**
 * BottomDrawer tab contents (BUILD-PLAN §6): Problems → ProblemsView (WP9),
 * References → ReferencesView (WP6), History → HistoryView (WP1),
 * Find → FindView (WP9).
 */

import type { ComponentType } from 'react'
import { ReferencesView } from '../code/ReferencesView'
import { FindView, ProblemsView } from '../validation'
import type { DrawerTab } from '../../state/types'

type AnyComponent = ComponentType<Record<string, unknown>>

const EXTERNAL_VIEWS: Readonly<Record<Exclude<DrawerTab, 'history'>, AnyComponent>> = {
  problems: ProblemsView as AnyComponent,
  references: ReferencesView as AnyComponent,
  find: FindView as AnyComponent,
}

/** The component another package provides for a drawer tab (History is the shell's own). */
export function externalDrawerView(tab: Exclude<DrawerTab, 'history'>): AnyComponent | null {
  return EXTERNAL_VIEWS[tab] ?? null
}

/** Every drawer tab is available now that all packages have landed (kept for callers and tests). */
export function isDrawerTabAvailable(tab: DrawerTab): boolean {
  return tab === 'history' || externalDrawerView(tab) !== null
}
