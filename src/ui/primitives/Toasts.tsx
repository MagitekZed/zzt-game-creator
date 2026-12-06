import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CircleCheckIcon, CloseIcon, ErrorIcon, InfoIcon, WarningIcon } from '../icons'
import { MOTION_MS } from '../styles/tokens'
import { Button } from './Button'
import { IconButton } from './IconButton'
import { cx } from './internal/cx'
import { Portal } from './internal/Portal'
import styles from './Toasts.module.css'

export type ToastKind = 'info' | 'success' | 'warning' | 'error'

export interface ToastAction {
  label: string
  onAction: () => void
}

export interface ToastItem {
  id: string
  message: ReactNode
  title?: ReactNode
  /** Default 'info'. Errors persist until dismissed. */
  kind?: ToastKind
  action?: ToastAction
  /**
   * Lifetime in ms; null = until dismissed. Default: info/success/warning
   * 4 s, 6 s with an action, errors persist (§3.7).
   */
  duration?: number | null
}

export interface ToastsProps {
  /** Toasts in arrival order (oldest first). */
  toasts: ReadonlyArray<ToastItem>
  /** Remove the toast from the list (timer expired, × clicked, or action taken). */
  onDismiss: (id: string) => void
  /** How many are visible at once (newest win). Default 3. */
  max?: number
  /** Accessible name of the notification region. */
  'aria-label'?: string
}

/** Effective lifetime of a toast (null = sticky). */
export function toastDuration(t: ToastItem): number | null {
  if (t.duration !== undefined) return t.duration
  if ((t.kind ?? 'info') === 'error') return null
  return t.action ? MOTION_MS.toastAction : MOTION_MS.toastInfo
}

/**
 * Structural shape of a toast in the view slice (src/state/types.ts `Toast`,
 * WP0a). Declared here so the design system does not depend on the store.
 */
export interface StoreToastLike {
  readonly id: string
  readonly kind?: ToastKind
  readonly message: ReactNode
  readonly title?: ReactNode
  readonly actions?: ReadonlyArray<{
    readonly label: string
    readonly commandId?: string
    readonly args?: unknown
    readonly run?: () => void
  }>
  /** undefined = the §3.7 default for the kind; null = until dismissed. */
  readonly durationMs?: number | null
}

/**
 * Maps a view-slice toast to a ToastItem: the first action becomes the
 * toast's button (a `run` callback, else `runCommand(commandId, args)`).
 * `durationMs` is passed through as given.
 *
 *   <Toasts toasts={toasts.map((t) => toToastItem(t, (id, args) => registry.run(id, { args })))} onDismiss={dismissToast} />
 */
export function toToastItem(t: StoreToastLike, runCommand?: (commandId: string, args: unknown) => void): ToastItem {
  const a = t.actions?.find((x) => x.run !== undefined || (x.commandId !== undefined && runCommand !== undefined))
  const item: ToastItem = { id: t.id, message: t.message, kind: t.kind ?? 'info' }
  if (t.title !== undefined) item.title = t.title
  if (t.durationMs !== undefined) item.duration = t.durationMs
  if (a) {
    const run = a.run
    const commandId = a.commandId
    item.action = {
      label: a.label,
      onAction: () => {
        if (run) run()
        else if (commandId !== undefined) runCommand?.(commandId, a.args)
      },
    }
  }
  return item
}

const ICONS: Record<ToastKind, ReactNode> = {
  info: <InfoIcon />,
  success: <CircleCheckIcon />,
  warning: <WarningIcon />,
  error: <ErrorIcon />,
}

interface Shown {
  item: ToastItem
  leaving: boolean
}

/**
 * Toast stack (UI-SPEC §3.7): bottom-centre above the StatusBar, max 3,
 * in: rise 8 px + fade 180 ms, out 120 ms; info 4 s, with action 6 s,
 * errors persist; hovering (or focusing) the stack pauses every timer.
 * Purely presentational: the list comes from props (the view slice) and
 * expiry is reported through onDismiss. The stack is a persistent polite
 * live region; errors use role="alert".
 */
export function Toasts({ toasts, onDismiss, max = 3, 'aria-label': ariaLabel = 'Notifications' }: ToastsProps) {
  const visible = toasts.slice(-max)
  const [shown, setShown] = useState<Shown[]>(() => visible.map((item) => ({ item, leaving: false })))
  const [paused, setPaused] = useState(false)
  const remaining = useRef(new Map<string, number>())
  const latestDismiss = useRef(onDismiss)
  useEffect(() => {
    latestDismiss.current = onDismiss
  })

  // Diff props against what is shown: new toasts enter, missing ones leave (exit animation).
  const visibleKey = visible.map((t) => t.id).join('\u0000')
  useEffect(() => {
    setShown((prev) => {
      const ids = new Set(visible.map((t) => t.id))
      const next: Shown[] = []
      for (const s of prev) {
        if (ids.has(s.item.id)) next.push({ item: visible.find((t) => t.id === s.item.id) ?? s.item, leaving: false })
        else next.push({ item: s.item, leaving: true })
      }
      for (const t of visible) if (!prev.some((s) => s.item.id === t.id)) next.push({ item: t, leaving: false })
      return next
    })
    // visibleKey captures the identity of `visible`.
  }, [visibleKey])

  // The pause follows pointer and focus events, but a toast that leaves (its action or × clicked) takes the pointer
  // and the focus with it without a pointerleave or a blur. So whenever the stack changes the pause is read again
  // from the DOM: a toast that is not leaving is hovered, or holds the focus (br-4).
  const regionRef = useRef<HTMLDivElement | null>(null)
  const shownKey = shown.map((s) => `${s.leaving ? '-' : '+'}${s.item.id}`).join('\u0000')
  useEffect(() => {
    const el = regionRef.current
    if (!el) return
    let hovered = false
    try {
      hovered = el.querySelector('[data-state="open"]:hover') !== null
    } catch {
      hovered = false
    }
    const active = typeof document === 'undefined' ? null : document.activeElement
    const focused = active !== null && el.contains(active) && active.closest('[data-state="closed"]') === null
    setPaused(hovered || focused)
  }, [shownKey])

  // Drop leaving toasts after their exit animation.
  const leavingKey = shown.filter((s) => s.leaving).map((s) => s.item.id).join('\u0000')
  useEffect(() => {
    if (!leavingKey) return
    const t = setTimeout(() => setShown((prev) => prev.filter((s) => !s.leaving)), MOTION_MS.exit2)
    return () => clearTimeout(t)
  }, [leavingKey])

  // Auto-dismiss timers; paused while hovered/focused (remaining time kept).
  useEffect(() => {
    if (paused) return
    const started = Date.now()
    const timers: Array<ReturnType<typeof setTimeout>> = []
    const live = visible.filter((t) => toastDuration(t) !== null)
    for (const t of live) {
      const left = remaining.current.get(t.id) ?? (toastDuration(t) as number)
      remaining.current.set(t.id, left)
      timers.push(setTimeout(() => latestDismiss.current(t.id), Math.max(0, left)))
    }
    for (const id of [...remaining.current.keys()]) if (!visible.some((t) => t.id === id)) remaining.current.delete(id)
    return () => {
      const elapsed = Date.now() - started
      for (const t of live) {
        const left = remaining.current.get(t.id)
        if (left !== undefined) remaining.current.set(t.id, left - elapsed)
      }
      timers.forEach(clearTimeout)
    }
  }, [paused, visibleKey])

  return (
    <Portal>
      <div
        ref={regionRef}
        role="region"
        aria-label={ariaLabel}
        aria-live="polite"
        aria-relevant="additions"
        className={styles.region}
        onPointerEnter={() => setPaused(true)}
        onPointerLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false)
        }}
      >
        {shown.map(({ item, leaving }) => {
          const kind = item.kind ?? 'info'
          return (
            <div
              key={item.id}
              role={kind === 'error' ? 'alert' : undefined}
              data-state={leaving ? 'closed' : 'open'}
              aria-hidden={leaving || undefined}
              className={cx(styles.toast, styles[kind])}
            >
              <span className={styles.icon} aria-hidden="true">
                {ICONS[kind]}
              </span>
              <div className={styles.content}>
                {item.title !== undefined && <div className={styles.title}>{item.title}</div>}
                <div className={styles.message}>{item.message}</div>
              </div>
              <div className={styles.actions}>
                {item.action && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      item.action?.onAction()
                      onDismiss(item.id)
                    }}
                  >
                    {item.action.label}
                  </Button>
                )}
                <IconButton icon={<CloseIcon />} label="Dismiss" size="sm" tooltip={false} onClick={() => onDismiss(item.id)} />
              </div>
            </div>
          )
        })}
      </div>
    </Portal>
  )
}
