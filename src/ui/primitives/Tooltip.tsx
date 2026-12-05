import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react'
import { MOTION_MS } from '../styles/tokens'
import { cx } from './internal/cx'
import { Portal } from './internal/Portal'
import type { Align, Side } from './internal/position'
import { mergeRefs } from './internal/refs'
import { useFloating } from './internal/useFloating'
import { floatingZIndex } from './internal/layers'
import { useLayer } from './internal/useLayer'
import { Kbd } from './Kbd'
import styles from './Tooltip.module.css'

/** Props the trigger element must accept (any DOM element or forwarding component does). */
export interface TooltipTriggerProps {
  ref?: Ref<HTMLElement>
  onPointerEnter?: (e: PointerEvent<HTMLElement>) => void
  onPointerLeave?: (e: PointerEvent<HTMLElement>) => void
  onPointerDown?: (e: PointerEvent<HTMLElement>) => void
  onFocus?: (e: FocusEvent<HTMLElement>) => void
  onBlur?: (e: FocusEvent<HTMLElement>) => void
  'aria-describedby'?: string
}

export interface TooltipProps {
  /** Tooltip text (name or explanation). Empty/undefined renders the trigger alone. */
  content: ReactNode
  /** Shortcut shown as keycaps after the text, e.g. 'Ctrl+K' or ['Shift', '1']. */
  shortcut?: string | readonly string[]
  /** Side of the trigger. Default 'top'. */
  side?: Side
  align?: Align
  /** Gap to the trigger in px. Default 8. */
  offset?: number
  /** Open delay in ms. Default 400 (instant when another tooltip closed < 800 ms ago). */
  delay?: number
  disabled?: boolean
  /**
   * Link the tooltip to the trigger with aria-describedby (default true).
   * Pass false when the tooltip only repeats the trigger's accessible name.
   */
  describe?: boolean
  /** Exactly one element that accepts a ref and the handlers in TooltipTriggerProps. */
  children: ReactElement<TooltipTriggerProps>
}

/** Time the last tooltip closed; a tooltip opening soon after skips its delay (§3.7). */
let lastClosedAt = -Infinity
/** Only one tooltip is visible at a time. */
let closeCurrent: (() => void) | null = null

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

/**
 * Input modality, like the :focus-visible heuristic: focus that follows a
 * key press is keyboard focus; focus that follows a pointer press is not.
 */
let keyboardModality = true
let modalityInstalled = false

function installModalityTracking(): void {
  if (modalityInstalled || typeof document === 'undefined') return
  modalityInstalled = true
  document.addEventListener(
    'keydown',
    (e) => {
      if (!e.metaKey && !e.ctrlKey && !e.altKey) keyboardModality = true
    },
    true,
  )
  document.addEventListener('pointerdown', () => {
    keyboardModality = false
  }, true)
}

function isKeyboardFocus(): boolean {
  return keyboardModality
}

/**
 * Hover/focus tooltip (UI-SPEC §3.7): `--bg-raised`, 12/16, max-w 280,
 * 400 ms delay, instant if another closed < 800 ms ago, fades + rises 2 px in
 * 120 ms, closes instantly. Shows on keyboard focus too; Escape dismisses it
 * without moving focus (WCAG 1.4.13). Rendered in a portal with
 * role="tooltip".
 */
export function Tooltip({
  content,
  shortcut,
  side = 'top',
  align = 'center',
  offset = 8,
  delay = MOTION_MS.tooltipDelay,
  disabled,
  describe = true,
  children,
}: TooltipProps) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [trigger, setTrigger] = useState<HTMLElement | null>(null)
  const floatingRef = useRef<HTMLDivElement | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const empty = content === undefined || content === null || content === '' || content === false

  const cancel = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
      timer.current = null
    }
  }, [])

  const hide = useCallback(() => {
    cancel()
    setOpen((was) => {
      if (was) lastClosedAt = now()
      return false
    })
  }, [cancel])

  const show = useCallback(() => {
    cancel()
    if (closeCurrent && closeCurrent !== hide) closeCurrent()
    closeCurrent = hide
    setOpen(true)
  }, [cancel, hide])

  const schedule = useCallback(() => {
    cancel()
    const wait = now() - lastClosedAt < MOTION_MS.tooltipGrace ? 0 : delay
    if (wait <= 0) show()
    else timer.current = setTimeout(show, wait)
  }, [cancel, delay, show])

  useEffect(() => {
    installModalityTracking()
    return () => {
      cancel()
      if (closeCurrent === hide) closeCurrent = null
    }
  }, [cancel, hide])

  const active = open && !disabled && !empty
  useEffect(() => {
    if ((disabled || empty) && open) hide()
  }, [disabled, empty, open, hide])

  useLayer(active, {
    kind: 'tooltip',
    getElements: () => [floatingRef.current, trigger],
    onDismiss: hide,
  })
  const { style } = useFloating(active, trigger, floatingRef, { placement: align === 'center' ? side : `${side}-${align}`, offset })

  const p = children.props
  const childRef = p.ref
  const ref = useMemo(() => mergeRefs<HTMLElement>(setTrigger, childRef), [childRef])
  const triggerProps: TooltipTriggerProps = {
    ref,
    onPointerEnter: (e) => {
      p.onPointerEnter?.(e)
      if (e.pointerType !== 'touch' && !disabled && !empty) schedule()
    },
    onPointerLeave: (e) => {
      p.onPointerLeave?.(e)
      hide()
    },
    onPointerDown: (e) => {
      p.onPointerDown?.(e)
      hide()
    },
    onFocus: (e) => {
      p.onFocus?.(e)
      if (!disabled && !empty && isKeyboardFocus()) show()
    },
    onBlur: (e) => {
      p.onBlur?.(e)
      hide()
    },
  }
  if (describe && active) {
    triggerProps['aria-describedby'] = p['aria-describedby'] ? `${p['aria-describedby']} ${id}` : id
  }

  const keys = shortcut === undefined ? undefined : typeof shortcut === 'string' ? undefined : shortcut
  return (
    <>
      {cloneElement(children, triggerProps)}
      {active && (
        <Portal>
          <div
            ref={floatingRef}
            id={id}
            role="tooltip"
            data-zgc-layer="tooltip"
            data-side={side}
            className={cx(styles.tooltip)}
            style={{ ...style, zIndex: floatingZIndex('tooltip') }}
          >
            <span className={styles.text}>{content}</span>
            {shortcut !== undefined && (
              <Kbd className={styles.kbd} quiet keys={keys} combo={typeof shortcut === 'string' ? shortcut : undefined} />
            )}
          </div>
        </Portal>
      )}
    </>
  )
}
