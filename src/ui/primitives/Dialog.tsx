import {
  useEffect,
  useId,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { CloseIcon } from '../icons'
import { MOTION_MS } from '../styles/tokens'
import { IconButton } from './IconButton'
import { cx } from './internal/cx'
import { getTabbables } from './internal/focus'
import { isInLayerAbove, isTopModal } from './internal/layers'
import { Portal } from './internal/Portal'
import { usePresence } from './internal/presence'
import { useFocusManagement } from './internal/useFocusManagement'
import { useLayer } from './internal/useLayer'
import styles from './Dialog.module.css'

export type DialogCloseReason = 'escape' | 'scrim' | 'close-button'

export interface DialogProps {
  open: boolean
  /** The dialog asks to close (Escape, scrim click, × button). The owner decides. */
  onClose: (reason: DialogCloseReason) => void
  /** Title (20/28 600); labels the dialog. */
  title: ReactNode
  /** Sentence under the title; describes the dialog (aria-describedby). */
  description?: ReactNode
  /** Icon before the title (e.g. the export gate's octagon). */
  icon?: ReactNode
  children?: ReactNode
  /** Action buttons, right-aligned (primary last). */
  footer?: ReactNode
  /** Content at the footer's left edge (e.g. a checkbox or "Learn more"). */
  footerStart?: ReactNode
  /** Width in px or CSS. Default 480. */
  width?: number | string
  height?: number | string
  /** 'center' (default) or 'top' (15vh from the top). */
  position?: 'center' | 'top'
  /** 'alertdialog' for confirmations that interrupt. Default 'dialog'. */
  role?: 'dialog' | 'alertdialog'
  /** Element to focus on open (default: first tabbable in the body, else the panel). */
  initialFocus?: RefObject<HTMLElement | null>
  /** Return focus to the element focused before opening. Default true. */
  returnFocus?: boolean
  closeOnEscape?: boolean
  closeOnScrim?: boolean
  hideCloseButton?: boolean
  /** Body padding 16×20. Default true (false for dialogs with their own layout, e.g. a left nav). */
  padded?: boolean
  className?: string
  bodyClassName?: string
  style?: CSSProperties
}

/**
 * Modal dialog (UI-SPEC §3.5 radius 8 + E3, z 59/60; §22 scrim 0→.55 in
 * 180 ms, panel scale .98→1 in 200 ms after 40 ms, close 140 ms; §23 focus
 * is trapped, Esc closes). Portal-rendered with aria-modal, labelled by
 * its title. Menus/popovers opened from inside keep working (the trap
 * lets focus into layers stacked above it).
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  icon,
  children,
  footer,
  footerStart,
  width = 480,
  height,
  position = 'center',
  role = 'dialog',
  initialFocus,
  returnFocus = true,
  closeOnEscape = true,
  closeOnScrim = true,
  hideCloseButton,
  padded = true,
  className,
  bodyClassName,
  style,
}: DialogProps) {
  const titleId = useId()
  const descId = useId()
  const panelRef = useRef<HTMLDivElement | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const scrimDown = useRef(false)
  const { mounted, state } = usePresence(open, MOTION_MS.exit3)

  const layer = useLayer(open, {
    kind: 'dialog',
    modal: true,
    closeOnOutsidePress: false,
    closeOnEscape,
    getElements: () => [panelRef.current],
    onDismiss: () => onClose('escape'),
  })

  // Initial focus: `initialFocus`, else the body's first field, else the
  // footer's last (primary) button, else the panel — never the header's ×.
  useFocusManagement(open, panelRef, {
    returnFocus,
    initialFocus: {
      get current(): HTMLElement | null {
        if (initialFocus?.current) return initialFocus.current
        const inBody = bodyRef.current ? getTabbables(bodyRef.current)[0] : undefined
        if (inBody) return inBody
        const foot = panelRef.current?.querySelector<HTMLElement>('[data-dialog-footer]')
        return (foot ? getTabbables(foot).at(-1) : undefined) ?? panelRef.current
      },
    },
  })

  // Pull focus back if it escapes (e.g. a click on the page behind via devtools, or programmatic focus).
  useEffect(() => {
    if (!open) return
    const onFocusIn = (e: FocusEvent) => {
      const panel = panelRef.current
      const id = layer.current?.id
      const target = e.target instanceof Node ? e.target : null
      if (!panel || id === undefined || !target || panel.contains(target)) return
      if (!isTopModal(id) || isInLayerAbove(id, target)) return
      ;(getTabbables(panel)[0] ?? panel).focus({ preventScroll: true })
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [open, layer])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !panelRef.current) return
    const panel = panelRef.current
    if (!panel.contains(e.target as Node)) return
    const tabbables = getTabbables(panel)
    if (tabbables.length === 0) {
      e.preventDefault()
      panel.focus({ preventScroll: true })
      return
    }
    const first = tabbables[0]
    const last = tabbables[tabbables.length - 1]
    const current = document.activeElement
    if (e.shiftKey && (current === first || current === panel)) {
      e.preventDefault()
      last.focus({ preventScroll: true })
    } else if (!e.shiftKey && current === last) {
      e.preventDefault()
      first.focus({ preventScroll: true })
    }
  }

  if (!mounted) return null
  return (
    <Portal>
      <div
        className={styles.root}
        data-zgc-layer="dialog"
        data-scope="dialog"
        data-state={state}
        aria-hidden={state === 'closed' || undefined}
      >
        <div
          className={styles.scrim}
          aria-hidden="true"
          onPointerDown={(e) => {
            scrimDown.current = e.target === e.currentTarget
          }}
          onClick={(e) => {
            if (closeOnScrim && open && scrimDown.current && e.target === e.currentTarget) onClose('scrim')
            scrimDown.current = false
          }}
        />
        <div className={cx(styles.positioner, position === 'top' && styles.top)}>
          <div
            ref={panelRef}
            role={role}
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={description !== undefined ? descId : undefined}
            tabIndex={-1}
            className={cx(styles.panel, className)}
            style={{ width, height, ...style }}
            onKeyDown={onKeyDown}
          >
            <div className={styles.header}>
              {icon !== undefined && (
                <span className={styles.icon} aria-hidden="true">
                  {icon}
                </span>
              )}
              <h2 id={titleId} className={styles.title}>
                {title}
              </h2>
              {!hideCloseButton && (
                <IconButton
                  className={styles.close}
                  icon={<CloseIcon />}
                  label="Close"
                  shortcut="Escape"
                  size="sm"
                  onClick={() => onClose('close-button')}
                />
              )}
            </div>
            {description !== undefined && (
              <p id={descId} className={styles.description}>
                {description}
              </p>
            )}
            <div ref={bodyRef} className={cx(styles.body, padded && styles.padded, bodyClassName)}>
              {children}
            </div>
            {(footer !== undefined || footerStart !== undefined) && (
              <div className={styles.footer} data-dialog-footer="">
                {footerStart !== undefined && <div className={styles.footerStart}>{footerStart}</div>}
                {footer}
              </div>
            )}
          </div>
        </div>
      </div>
    </Portal>
  )
}
