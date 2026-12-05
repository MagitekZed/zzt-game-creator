import { useId, type CSSProperties, type HTMLAttributes, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { CloseIcon } from '../icons'
import { MOTION_MS } from '../styles/tokens'
import { IconButton } from './IconButton'
import { cx } from './internal/cx'
import { hasOpenLayers } from './internal/layers'
import { usePresence } from './internal/presence'
import { ResizeHandle } from './ResizeHandle'
import styles from './Drawer.module.css'

export type DrawerSide = 'left' | 'right' | 'bottom'

export interface DrawerResize {
  min: number
  max: number
  onResize: (size: number) => void
  onResizeEnd?: (size: number) => void
  onReset?: () => void
  /** Accessible name of the handle. Default "Resize <label>". */
  label?: string
}

/**
 * Other attributes go to the <section> root, e.g. WP0a's
 * `{...regionProps('bottomDrawer')}` / `{...scopeProps('list')}` (F6 cycling,
 * Esc cascade step 5) or a data-testid.
 */
export interface DrawerProps extends Omit<HTMLAttributes<HTMLElement>, 'title' | 'children' | 'role' | 'onKeyDown' | 'style' | 'className' | 'id'> {
  open: boolean
  /** × button and Escape (when focus is inside). Omit to hide the × button. */
  onClose?: () => void
  side: DrawerSide
  /** Width (left/right) or height (bottom) in px. */
  size: number
  /** Header title; also the region's name. */
  title?: ReactNode
  /** Region name when there is no text title. */
  'aria-label'?: string
  /** Header content instead of a title (e.g. the BottomDrawer's Tabs). */
  header?: ReactNode
  /** Header buttons before the ×. */
  actions?: ReactNode
  /** Adds a ResizeHandle on the inner edge. */
  resize?: DrawerResize
  /** Close on Escape while focus is inside. Default true. */
  closeOnEscape?: boolean
  id?: string
  className?: string
  bodyClassName?: string
  style?: CSSProperties
  children?: ReactNode
  ref?: Ref<HTMLElement>
}

const INNER_EDGE = { left: 'right', right: 'left', bottom: 'top' } as const

/**
 * Non-modal drawer that overlays its positioned container (UI-SPEC §2.1:
 * Help drawer, BottomDrawer; §22: in 240 ms --ease-out, out 170 ms
 * --ease-in). A labelled region; Escape closes it only while focus is
 * inside (Esc cascade step 5). It never traps focus.
 */
export function Drawer({
  open,
  onClose,
  side,
  size,
  title,
  header,
  actions,
  resize,
  closeOnEscape = true,
  id,
  className,
  bodyClassName,
  style,
  children,
  ref,
  'aria-label': ariaLabel,
  ...rest
}: DrawerProps) {
  const autoId = useId()
  const drawerId = id ?? autoId
  const titleId = `${drawerId}-title`
  const { mounted, state } = usePresence(open, MOTION_MS.exit4)
  if (!mounted) return null

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !closeOnEscape || !onClose) return
    // Keys from portalled menus/popovers bubble here through the React tree:
    // only handle Escape from the drawer's own DOM, and let open layers
    // (tooltips, menus, popovers) close first (Esc cascade).
    if (!e.currentTarget.contains(e.target as Node) || hasOpenLayers()) return
    e.preventDefault()
    e.stopPropagation()
    onClose()
  }
  const sizeStyle: CSSProperties = side === 'bottom' ? { height: size } : { width: size }
  const label = typeof title === 'string' ? title : ariaLabel

  return (
    <section
      {...rest}
      ref={ref}
      id={drawerId}
      role="region"
      aria-labelledby={title !== undefined ? titleId : undefined}
      aria-label={title === undefined ? ariaLabel : undefined}
      data-state={state}
      aria-hidden={state === 'closed' || undefined}
      className={cx(styles.drawer, styles[side], className)}
      style={{ ...sizeStyle, ...style }}
      onKeyDown={onKeyDown}
    >
      {resize && (
        <ResizeHandle
          edge={INNER_EDGE[side]}
          size={size}
          min={resize.min}
          max={resize.max}
          onResize={resize.onResize}
          onResizeEnd={resize.onResizeEnd}
          onReset={resize.onReset}
          aria-label={resize.label ?? `Resize ${label ?? 'drawer'}`}
          aria-controls={drawerId}
        />
      )}
      {(title !== undefined || header !== undefined || actions !== undefined || onClose) && (
        <div className={styles.header}>
          {title !== undefined && (
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
          )}
          {header !== undefined && <div className={styles.headerContent}>{header}</div>}
          <div className={styles.actions}>
            {actions}
            {onClose && <IconButton icon={<CloseIcon />} label="Close" shortcut="Escape" size="sm" onClick={onClose} />}
          </div>
        </div>
      )}
      <div className={cx(styles.body, bodyClassName)}>{children}</div>
    </section>
  )
}
