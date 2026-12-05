/**
 * The Help drawer and its pages as their own chunk (q-2): they load the
 * first time Help opens. The tutorial layers, the Welcome sheet and the
 * command palette's '?' search stay in the entry (they are small).
 */

import { lazy, Suspense, type ReactElement } from 'react'
import { PanelLoading } from '../primitives/PanelLoading'

const loadHelpDrawer = () => import('./HelpDrawer')

const HelpDrawerChunk = lazy(() => loadHelpDrawer().then((m) => ({ default: m.HelpDrawer })))

export function LazyHelpDrawer(): ReactElement {
  return (
    <Suspense fallback={<PanelLoading what="Help" testId="HelpDrawerLoading" />}>
      <HelpDrawerChunk />
    </Suspense>
  )
}

/** Start downloading the Help chunk (idempotent). */
export function preloadHelpDrawer(): Promise<unknown> {
  return loadHelpDrawer()
}
