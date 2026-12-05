/**
 * The Code panel as its own chunk (q-2): CodeMirror (~370 kB) and the panel
 * load on first use, not with the editor. AppShell (maximised panel) and
 * RightDock (docked panel) render this; `preloadCodePanel()` warms the chunk
 * when the browser is idle after first paint.
 */

import { lazy, Suspense, type ReactElement } from 'react'
import { PanelLoading } from '../primitives/PanelLoading'

const loadCodePanel = () => import('./CodePanel')

const CodePanelChunk = lazy(() => loadCodePanel().then((m) => ({ default: m.CodePanel })))

export function LazyCodePanel(): ReactElement {
  return (
    <Suspense fallback={<PanelLoading what="the code editor" testId="CodePanelLoading" />}>
      <CodePanelChunk />
    </Suspense>
  )
}

/** Start downloading the Code panel chunk (idempotent). */
export function preloadCodePanel(): Promise<unknown> {
  return loadCodePanel()
}
