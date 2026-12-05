import { useCallback, useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { Menu, type MenuCloseReason, type MenuEntry, type MenuItem } from './Menu'
import type { VirtualAnchor } from './internal/useFloating'

export interface Point {
  x: number
  y: number
}

export interface ContextMenuProps {
  items: ReadonlyArray<MenuEntry>
  /** Viewport point to open at (clientX/clientY), or null when closed. */
  position: Point | null
  onClose: (reason: MenuCloseReason) => void
  onSelect?: (item: MenuItem) => void
  'aria-label'?: string
  /** Default 220 (§4.7). */
  minWidth?: number
  maxWidth?: number
}

/**
 * Menu opened at a point (UI-SPEC §4.7: 220 w, 28 h rows, shortcuts
 * right-aligned). Same keyboard model as Menu. Pair with useContextMenu()
 * or open it programmatically (the board decides when RMB means "menu").
 */
export function ContextMenu({ items, position, onClose, onSelect, minWidth = 220, maxWidth = 320, ...rest }: ContextMenuProps) {
  const x = position?.x
  const y = position?.y
  const anchor = useMemo<VirtualAnchor | null>(
    () =>
      x === undefined || y === undefined ? null : { getBoundingClientRect: () => ({ x, y, width: 0, height: 0 }) },
    [x, y],
  )
  return (
    <Menu
      open={position !== null}
      anchor={anchor}
      items={items}
      placement="bottom-start"
      offset={2}
      minWidth={minWidth}
      maxWidth={maxWidth}
      onClose={onClose}
      onSelect={onSelect}
      aria-label={rest['aria-label'] ?? 'Context menu'}
    />
  )
}

export interface ContextMenuTriggerProps {
  onContextMenu: (e: MouseEvent<HTMLElement>) => void
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void
}

/**
 * State for a ContextMenu: spread `triggerProps` on the target element to
 * open on right-click, the ContextMenu key or Shift+F10.
 */
export function useContextMenu(): {
  position: Point | null
  openAt: (x: number, y: number) => void
  close: () => void
  triggerProps: ContextMenuTriggerProps
} {
  const [position, setPosition] = useState<Point | null>(null)
  const openAt = useCallback((x: number, y: number) => setPosition({ x, y }), [])
  const close = useCallback(() => setPosition(null), [])
  const triggerProps = useMemo<ContextMenuTriggerProps>(
    () => ({
      onContextMenu: (e) => {
        e.preventDefault()
        openAt(e.clientX, e.clientY)
      },
      onKeyDown: (e) => {
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault()
          const r = e.currentTarget.getBoundingClientRect()
          openAt(r.left + Math.min(16, r.width / 2), r.top + Math.min(16, r.height / 2))
        }
      },
    }),
    [openAt],
  )
  return { position, openAt, close, triggerProps }
}
