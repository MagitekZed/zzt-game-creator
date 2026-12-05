/**
 * <InputDispatcher/> (UI-SPEC §4.1, §24.3): the single window keydown
 * listener (capture + bubble) that routes keys to the CommandRegistry.
 * Render it once near the root (src/app/App.tsx).
 */

import { useEffect } from 'react'
import type { CommandRegistry } from '../../state/commands'
import { useCommandRegistry } from '../../state/commands'
import { appStore } from '../../state/store'
import type { RootState } from '../../state/store'
import { createKeyDispatcher } from './dispatcher'
import type { KeyLayer } from './layers'
import { pushKeyLayer } from './layers'

export interface InputDispatcherProps {
  readonly registry?: CommandRegistry
  readonly getState?: () => RootState
  /** Listen on this target instead of window (tests). */
  readonly target?: Window | HTMLElement
}

/** Hook form of the dispatcher. */
export function useInputDispatcher(props: InputDispatcherProps = {}): void {
  const contextRegistry = useCommandRegistry()
  const registry = props.registry ?? contextRegistry
  const getState = props.getState ?? appStore.getState
  const target = props.target

  useEffect(() => {
    const el: Window | HTMLElement = target ?? window
    const d = createKeyDispatcher({ registry, getState })
    const capture = (e: Event): void => {
      if (e instanceof KeyboardEvent) d.handleCapture(e)
    }
    const bubble = (e: Event): void => {
      if (e instanceof KeyboardEvent) d.handleBubble(e)
    }
    el.addEventListener('keydown', capture, true)
    el.addEventListener('keydown', bubble, false)
    return () => {
      el.removeEventListener('keydown', capture, true)
      el.removeEventListener('keydown', bubble, false)
    }
  }, [registry, getState, target])
}

export function InputDispatcher(props: InputDispatcherProps): null {
  useInputDispatcher(props)
  return null
}

/**
 * Push a key layer while mounted (popovers that keep focus on the board,
 * which-key, context menus). Pass null to push nothing. The layer object
 * should be stable (useMemo) or its id constant.
 */
export function useKeyLayer(layer: KeyLayer | null): void {
  useEffect(() => (layer ? pushKeyLayer(layer) : undefined), [layer])
}
