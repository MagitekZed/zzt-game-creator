/**
 * "Move keyboard focus into the Problems / Find panel" requests from
 * commands (problems.open, edit.findInWorld). The drawer may still be
 * mounting when the command runs, so a request stays pending until the panel
 * takes it.
 */

export type PanelId = 'problems' | 'find'

type Listener = () => void

const pending = new Set<PanelId>()
const listeners = new Map<PanelId, Set<Listener>>()

export function requestPanelFocus(panel: PanelId): void {
  pending.add(panel)
  for (const l of listeners.get(panel) ?? []) l()
}

/** Takes a pending request (true once per request). */
export function takePanelFocus(panel: PanelId): boolean {
  return pending.delete(panel)
}

export function onPanelFocusRequest(panel: PanelId, l: Listener): () => void {
  let set = listeners.get(panel)
  if (!set) listeners.set(panel, (set = new Set()))
  set.add(l)
  return () => {
    set.delete(l)
  }
}
