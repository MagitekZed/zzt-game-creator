import { useLayoutEffect, useRef } from 'react'
import { pushLayer, type LayerHandle, type LayerOptions } from './layers'

/**
 * Registers a layer in the shared stack while `active`. Callbacks may change
 * every render; the latest ones are used.
 */
export function useLayer(active: boolean, options: LayerOptions): { readonly current: LayerHandle | null } {
  const handle = useRef<LayerHandle | null>(null)
  const latest = useRef(options)

  useLayoutEffect(() => {
    latest.current = options
    handle.current?.update({
      kind: options.kind,
      closeOnEscape: options.closeOnEscape,
      closeOnOutsidePress: options.closeOnOutsidePress,
      modal: options.modal,
    })
  })

  useLayoutEffect(() => {
    if (!active) return
    const h = pushLayer({
      kind: latest.current.kind,
      modal: latest.current.modal,
      closeOnEscape: latest.current.closeOnEscape,
      closeOnOutsidePress: latest.current.closeOnOutsidePress,
      getElements: () => latest.current.getElements(),
      onDismiss: (reason) => latest.current.onDismiss(reason),
    })
    handle.current = h
    return () => {
      h.remove()
      if (handle.current === h) handle.current = null
    }
  }, [active])

  return handle
}
