import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface PortalProps {
  children: ReactNode
  /** Where to mount. Default: document.body. */
  container?: Element | null
}

/** Renders children into document.body (or `container`). Floating layers use it so they escape clipping and stacking contexts. */
export function Portal({ children, container }: PortalProps) {
  if (typeof document === 'undefined') return null
  return createPortal(children, container ?? document.body)
}
