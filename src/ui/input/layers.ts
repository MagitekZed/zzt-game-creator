/**
 * Key layers: transient UI that must see keys before the board while focus
 * stays where it is (F1–F3 ElementMenuPopover, which-key, context menu,
 * colour matrix opened from the keyboard…), and things Esc closes first
 * (cascade step 1, §4.3).
 *
 *   useEffect(() => pushKeyLayer({ id: 'fmenu', scope: 'popover', onKeyDown, close }), [])
 *
 * The topmost layer's `onKeyDown` runs first in the capture phase; returning
 * true consumes the key. Its `scope` takes part in scope resolution. Esc
 * calls the topmost layer's `close` (unless onKeyDown handled Esc itself).
 */

import type { KeyEventLike } from '../../state/commands'
import type { Scope } from '../../state/types'

export interface KeyLayer {
  readonly id: string
  readonly scope?: Scope
  /** Return true when the key was handled (it is then preventDefault-ed and stopped). */
  onKeyDown?(ev: KeyEventLike): boolean
  /** Close the transient (Esc cascade step 1). */
  close?(): void
}

const stack: KeyLayer[] = []

/** Push a layer on top; returns a function that removes it. Re-pushing an id replaces the old one. */
export function pushKeyLayer(layer: KeyLayer): () => void {
  const existing = stack.findIndex((l) => l.id === layer.id)
  if (existing >= 0) stack.splice(existing, 1)
  stack.push(layer)
  return () => {
    const i = stack.indexOf(layer)
    if (i >= 0) stack.splice(i, 1)
  }
}

export function topKeyLayer(): KeyLayer | undefined {
  return stack[stack.length - 1]
}

export function keyLayers(): readonly KeyLayer[] {
  return stack
}

export function layerScopes(): Scope[] {
  const out: Scope[] = []
  for (const l of stack) if (l.scope) out.push(l.scope)
  return out
}

/** Close and remove the topmost layer that can close. Returns true if one was closed. */
export function closeTopTransient(): boolean {
  for (let i = stack.length - 1; i >= 0; i--) {
    const l = stack[i]
    if (l.close) {
      stack.splice(i, 1)
      l.close()
      return true
    }
  }
  return false
}

/** Remove every layer (tests). */
export function clearKeyLayers(): void {
  stack.length = 0
}
