/** The playtest overlay (bar, emulator frame, cheat sheet) as its own chunk (q-2): it loads when a playtest starts. */

import { lazy, Suspense, type ReactElement } from 'react'
import { PanelLoading } from '../primitives/PanelLoading'

const PlaytestOverlayChunk = lazy(() => import('./PlaytestOverlay').then((m) => ({ default: m.PlaytestOverlay })))

export function LazyPlaytestOverlay(): ReactElement {
  return (
    <Suspense fallback={<PanelLoading what="the playtest" testId="PlaytestOverlayLoading" />}>
      <PlaytestOverlayChunk />
    </Suspense>
  )
}
