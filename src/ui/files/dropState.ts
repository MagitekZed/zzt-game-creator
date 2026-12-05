/**
 * Drag-and-drop of files onto the window (UI-SPEC §15.3): a tiny external
 * store shared by OpenController (window listeners) and DropOverlay (veil).
 * Only file drags count (internal drags such as palette rows are ignored).
 */

import { useSyncExternalStore } from 'react'

export interface DropState {
  readonly active: boolean
  /** File names when the browser exposes them during the drag (most do not until drop). */
  readonly names: readonly string[] | null
}

const IDLE: DropState = Object.freeze({ active: false, names: null })

let state: DropState = IDLE
const listeners = new Set<() => void>()

export function getDropState(): DropState {
  return state
}

export function setDropState(next: DropState): void {
  if (next.active === state.active && next.names === state.names) return
  state = next
  for (const l of listeners) l()
}

export function resetDropState(): void {
  setDropState(IDLE)
}

export function subscribeDropState(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useDropState(): DropState {
  return useSyncExternalStore(subscribeDropState, getDropState, getDropState)
}

/** True when a drag carries files from the OS. */
export function isFileDrag(dt: DataTransfer | null | undefined): boolean {
  if (!dt) return false
  const types = Array.from(dt.types ?? [])
  return types.includes('Files')
}

/** File names visible during a drag (empty in Chromium until drop). */
export function dragFileNames(dt: DataTransfer | null | undefined): string[] | null {
  if (!dt) return null
  const names = Array.from(dt.files ?? [])
    .map((f) => f.name)
    .filter((n) => n.length > 0)
  return names.length > 0 ? names : null
}

export interface DropHandlers {
  /** Called with the dropped file. */
  readonly onDrop: (file: File) => void
  /** Drops are ignored while this returns false (playtest, modal dialogs). */
  readonly accept?: () => boolean
}

/** Installs window drag/drop listeners; returns the uninstall function. */
export function installDropListeners(target: Window, handlers: DropHandlers): () => void {
  let depth = 0
  const accepting = (): boolean => handlers.accept?.() ?? true

  const onEnter = (e: DragEvent): void => {
    if (!isFileDrag(e.dataTransfer) || !accepting()) return
    e.preventDefault()
    depth++
    setDropState({ active: true, names: dragFileNames(e.dataTransfer) })
  }
  const onOver = (e: DragEvent): void => {
    if (!isFileDrag(e.dataTransfer) || !accepting()) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    if (!state.active) setDropState({ active: true, names: dragFileNames(e.dataTransfer) })
  }
  const onLeave = (e: DragEvent): void => {
    if (!isFileDrag(e.dataTransfer)) return
    depth = Math.max(0, depth - 1)
    // Leaving the window (relatedTarget null) or the last nested element.
    if (depth === 0 || e.relatedTarget === null) {
      depth = 0
      resetDropState()
    }
  }
  const onDrop = (e: DragEvent): void => {
    if (!isFileDrag(e.dataTransfer)) return
    e.preventDefault()
    depth = 0
    resetDropState()
    if (!accepting()) return
    const file = e.dataTransfer?.files?.[0]
    if (file) handlers.onDrop(file)
  }
  target.addEventListener('dragenter', onEnter)
  target.addEventListener('dragover', onOver)
  target.addEventListener('dragleave', onLeave)
  target.addEventListener('drop', onDrop)
  return () => {
    target.removeEventListener('dragenter', onEnter)
    target.removeEventListener('dragover', onOver)
    target.removeEventListener('dragleave', onLeave)
    target.removeEventListener('drop', onDrop)
    resetDropState()
  }
}
