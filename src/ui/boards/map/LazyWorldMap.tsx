/** The world map as its own chunk (q-2): it loads the first time the map view opens. */

import { lazy, Suspense, type ReactElement } from 'react'
import { PanelLoading } from '../../primitives/PanelLoading'

const WorldMapChunk = lazy(() => import('./WorldMap').then((m) => ({ default: m.WorldMap })))

export function LazyWorldMap(): ReactElement {
  return (
    <Suspense fallback={<PanelLoading what="the world map" testId="WorldMapLoading" />}>
      <WorldMapChunk />
    </Suspense>
  )
}
