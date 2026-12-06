import { useId, useRef, type CSSProperties, type FocusEvent, type ReactNode, type RefObject } from 'react'
import { MOTION_MS } from '../styles/tokens'
import { cx } from './internal/cx'
import { floatingZIndex, isInLayerAbove, type DismissReason } from './internal/layers'
import { Portal } from './internal/Portal'
import type { Placement } from './internal/position'
import { usePresence } from './internal/presence'
import { useFocusManagement } from './internal/useFocusManagement'
import { anchorElement, useFloating, type AnchorProp } from './internal/useFloating'
import { useLayer } from './internal/useLayer'
import floating from './internal/floating.module.css'
import styles from './Popover.module.css'

export type PopoverCloseReason = DismissReason | 'focus-out'

export interface PopoverProps {
  open: boolean
  /** Called when the popover asks to close (Escape, outside press, focus leaving). */
  onClose: (reason: PopoverCloseReason) => void
  /** Element, ref or virtual anchor ({ getBoundingClientRect }) to position against. */
  anchor: AnchorProp
  /** Default 'bottom-start'. Flips and shifts to stay on screen. */
  placement?: Placement
  /** Gap to the anchor. Default 4. */
  offset?: number
  /** Lowest y the panel may use (e.g. below the TopBar); default 8 px from the top. */
  minY?: number
  /** Fixed width in px (e.g. 300 for Overlays) or any CSS width. */
  width?: number | string
  /** Heading shown at the top; also labels the dialog. */
  title?: ReactNode
  /** Accessible name when there is no title. */
  'aria-label'?: string
  'aria-labelledby'?: string
  /** ARIA role. Default 'dialog' (non-modal). */
  role?: 'dialog' | 'region' | 'listbox' | 'grid' | 'tree'
  /** Move focus into the popover on open. Default true. */
  autoFocus?: boolean
  /** Element to focus first. */
  initialFocus?: RefObject<HTMLElement | null>
  /** Return focus to the previously focused element (or the anchor) on close. Default true. */
  returnFocus?: boolean
  closeOnEscape?: boolean
  closeOnOutsidePress?: boolean
  /** Close when focus moves outside (Tab away). Default true. */
  closeOnFocusOut?: boolean
  /** Panel padding (12 px). Default true. */
  padded?: boolean
  className?: string
  style?: CSSProperties
  children?: ReactNode
}

/**
 * Anchored, non-modal floating panel (UI-SPEC §3.5 E2, radius 6; §22 open
 * 120 ms scale .97→1 from the anchor, close 80 ms fade). Portal-rendered;
 * Escape and outside presses close it (topmost layer first); focus moves in
 * on open and back on close.
 */
export function Popover({
  open,
  onClose,
  anchor,
  placement = 'bottom-start',
  offset = 4,
  minY,
  width,
  title,
  role = 'dialog',
  autoFocus = true,
  initialFocus,
  returnFocus = true,
  closeOnEscape = true,
  closeOnOutsidePress = true,
  closeOnFocusOut = true,
  padded = true,
  className,
  style,
  children,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
}: PopoverProps) {
  const titleId = useId()
  const ref = useRef<HTMLDivElement | null>(null)
  const { mounted, state } = usePresence(open, MOTION_MS.exit1)

  const layer = useLayer(open, {
    kind: 'popover',
    getElements: () => [ref.current, anchorElement(anchor)],
    onDismiss: (reason) => onClose(reason),
    closeOnEscape,
    closeOnOutsidePress,
  })
  const { style: position } = useFloating(mounted, anchor, ref, { placement, offset, ...(minY !== undefined ? { minY } : {}) })
  useFocusManagement(open, ref, {
    autoFocus,
    initialFocus,
    returnFocus,
    fallbackReturn: () => {
      const a = anchorElement(anchor)
      return a instanceof HTMLElement ? a : null
    },
  })

  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!closeOnFocusOut || !open) return
    const next = e.relatedTarget
    if (!(next instanceof Node)) return
    if (ref.current?.contains(next) || anchorElement(anchor)?.contains(next)) return
    const id = layer.current?.id
    if (id !== undefined && isInLayerAbove(id, next)) return
    onClose('focus-out')
  }

  if (!mounted) return null
  return (
    <Portal>
      <div
        ref={ref}
        role={role}
        aria-label={title === undefined ? ariaLabel : undefined}
        aria-labelledby={title !== undefined ? titleId : ariaLabelledBy}
        tabIndex={-1}
        data-zgc-layer="popover"
        data-scope="popover"
        data-state={state}
        aria-hidden={state === 'closed' || undefined}
        className={cx(floating.surface, styles.popover, padded && styles.padded, className)}
        style={{ ...position, zIndex: floatingZIndex('popover'), width, ...style }}
        onBlur={onBlur}
      >
        {title !== undefined && (
          <div className={styles.header}>
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
          </div>
        )}
        {children}
      </div>
    </Portal>
  )
}
