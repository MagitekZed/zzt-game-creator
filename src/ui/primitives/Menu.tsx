import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { CheckIcon, ChevronRightIcon } from '../icons'
import { MOTION_MS } from '../styles/tokens'
import { cx } from './internal/cx'
import { activeElement, restoreFocus } from './internal/focus'
import { floatingZIndex, type DismissReason } from './internal/layers'
import { Portal } from './internal/Portal'
import type { Placement } from './internal/position'
import { usePresence } from './internal/presence'
import { toAriaKeyShortcuts } from './Kbd'
import { firstEnabledIndex, lastEnabledIndex, nextEnabledIndex } from './internal/roving'
import { anchorElement, useFloating, type AnchorProp } from './internal/useFloating'
import { useLayer } from './internal/useLayer'
import floating from './internal/floating.module.css'
import styles from './Menu.module.css'

export interface MenuItem {
  type?: 'item'
  /** Stable id (e.g. the command id). */
  id: string
  label: ReactNode
  /** Text for type-ahead when `label` is not a string. */
  textValue?: string
  icon?: ReactNode
  /** Shortcut text shown right-aligned in 12 px mono (e.g. 'Ctrl+S'). */
  shortcut?: string
  disabled?: boolean
  /** Checkable item: renders a check and role menuitemcheckbox (menuitemradio with `radio`). */
  checked?: boolean
  radio?: boolean
  /** Destructive item (--block text). */
  danger?: boolean
  /** Opens a submenu (▸). */
  submenu?: ReadonlyArray<MenuEntry>
  onSelect?: () => void
  /** Keep the menu open after selecting (e.g. toggles). */
  keepOpen?: boolean
}

export interface MenuSeparator {
  type: 'separator'
  id?: string
}

export interface MenuGroupLabel {
  type: 'label'
  id?: string
  label: ReactNode
}

export type MenuEntry = MenuItem | MenuSeparator | MenuGroupLabel

/**
 * Why a menu closed. 'back' = ArrowLeft in a submenu (returns to the
 * parent); 'tab' = Tab pressed (focus returns to the trigger).
 */
export type MenuCloseReason = DismissReason | 'select' | 'tab' | 'back'

export interface MenuProps {
  open: boolean
  onClose: (reason: MenuCloseReason) => void
  /** Trigger element, ref, or virtual anchor (context menus use a point). */
  anchor: AnchorProp
  items: ReadonlyArray<MenuEntry>
  /** Called for every activated item (after item.onSelect). */
  onSelect?: (item: MenuItem) => void
  /** Default 'bottom-start' ('right-start' for submenus). */
  placement?: Placement
  offset?: number
  crossOffset?: number
  /** Min/max width in px. Defaults 240 / 320 (§2.4). */
  minWidth?: number
  maxWidth?: number
  'aria-label'?: string
  'aria-labelledby'?: string
  /** Which item gets focus on open. Default 'first'. 'none' focuses the menu itself. */
  initialFocus?: 'first' | 'last' | 'none'
  /** Change to re-apply initialFocus while open (e.g. ArrowRight on an already open submenu parent). */
  focusKey?: number
  /** Menubar support: ArrowLeft / ArrowRight that leave this (root) menu. */
  onNavigateOut?: (direction: 'left' | 'right') => void
  /** Return focus to the element focused before opening on Escape / select / Tab. Default true. */
  returnFocus?: boolean
  /** DOM id (for the trigger's aria-controls). */
  id?: string
  className?: string
  style?: CSSProperties
}

const TYPEAHEAD_RESET_MS = 600

function isItem(e: MenuEntry): e is MenuItem {
  return e.type === undefined || e.type === 'item'
}

function itemText(item: MenuItem): string {
  if (item.textValue !== undefined) return item.textValue
  return typeof item.label === 'string' || typeof item.label === 'number' ? String(item.label) : ''
}

/**
 * Dropdown / context menu (UI-SPEC §2.4, §4.7, §22, §23): rows 28 h,
 * shortcuts right-aligned in 12 px mono --text-3, submenus ▸.
 * Keyboard (WAI-ARIA menu): ArrowUp/Down (wrap), Home/End, type-ahead,
 * Enter/Space activate, ArrowRight opens a submenu, ArrowLeft/Escape close
 * one level, Tab closes all. Disabled items are skipped. Portal-rendered,
 * stacked in the shared layer stack (outside press closes every level it
 * landed outside of).
 */
export function Menu({
  open,
  onClose,
  anchor,
  items,
  onSelect,
  placement = 'bottom-start',
  offset = 4,
  crossOffset,
  minWidth = 240,
  maxWidth = 320,
  initialFocus = 'first',
  focusKey,
  onNavigateOut,
  returnFocus = true,
  id,
  className,
  style,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
}: MenuProps) {
  const ref = useRef<HTMLDivElement | null>(null)
  const itemRefs = useRef<Array<HTMLElement | null>>([])
  const { mounted, state } = usePresence(open, MOTION_MS.exit1)
  const [active, setActive] = useState(-1)
  const [sub, setSub] = useState<{ index: number; focus: 'first' | 'last' | 'none'; key: number } | null>(null)
  const returnTo = useRef<HTMLElement | null>(null)
  const typeahead = useRef({ text: '', at: 0 })
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const enabled = items.map((e) => isItem(e) && !e.disabled)

  // Remember what had focus at open time (the trigger), to return to it.
  useLayoutEffect(() => {
    if (open) returnTo.current = activeElement()
  }, [open])

  const close = (reason: MenuCloseReason) => {
    if (returnFocus && (reason === 'escape' || reason === 'select' || reason === 'tab')) {
      // Restore only if focus is still in this menu tree (submenus are separate portals) or lost.
      const now = document.activeElement
      if (!now || now === document.body || now.closest('[data-zgc-layer="menu"]')) restoreFocus(returnTo.current)
    }
    onClose(reason)
  }

  // Register the layer BEFORE focus moves in (layout effects run in order): a
  // popover the menu opened from sees the focus move as going into a layer
  // above it, not as focus leaving it (closeOnFocusOut).
  useLayer(open, {
    kind: 'menu',
    getElements: () => [ref.current, anchorElement(anchor)],
    onDismiss: (reason) => close(reason),
  })

  // Initial focus whenever the menu opens (or focusKey changes).
  useLayoutEffect(() => {
    if (!open) {
      setSub(null)
      return
    }
    const start =
      initialFocus === 'first' ? firstEnabledIndex(enabled) : initialFocus === 'last' ? lastEnabledIndex(enabled) : -1
    setActive(start)
    if (start >= 0) {
      itemRefs.current[start]?.focus({ preventScroll: true })
    } else if (!document.activeElement?.closest('[data-zgc-layer="menu"]')) {
      // 'none' on a root menu: focus the menu so it still gets keys. A
      // submenu opened by hover leaves focus on its parent item.
      ref.current?.focus({ preventScroll: true })
    }
    // `enabled` derives from items; this re-runs only on open / explicit focus requests.
  }, [open, focusKey, initialFocus])

  // Move DOM focus to the active item.
  useLayoutEffect(() => {
    if (!open || active < 0) return
    itemRefs.current[active]?.focus({ preventScroll: false })
  }, [open, active])

  useEffect(
    () => () => {
      if (hoverTimer.current !== null) clearTimeout(hoverTimer.current)
    },
    [],
  )

  const { style: position } = useFloating(mounted, anchor, ref, { placement, offset, crossOffset })

  const openSub = (index: number, focus: 'first' | 'last' | 'none') => {
    setSub((s) => ({ index, focus, key: (s?.key ?? 0) + 1 }))
  }

  const activate = (index: number) => {
    const entry = items[index]
    if (!entry || !isItem(entry) || entry.disabled) return
    if (entry.submenu) {
      openSub(index, 'first')
      return
    }
    entry.onSelect?.()
    onSelect?.(entry)
    if (!entry.keepOpen) close('select')
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // Keys from an open submenu bubble through the React tree; let it handle them.
    if (!ref.current?.contains(e.target as Node)) return
    const current = active
    const entry = current >= 0 ? items[current] : undefined
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        e.preventDefault()
        const dir = e.key === 'ArrowDown' ? 1 : -1
        const from = current >= 0 ? current : dir === 1 ? -1 : items.length
        const next = current >= 0 ? nextEnabledIndex(enabled, from, dir) : dir === 1 ? firstEnabledIndex(enabled) : lastEnabledIndex(enabled)
        if (next >= 0) setActive(next)
        return
      }
      case 'Home':
      case 'End': {
        e.preventDefault()
        const next = e.key === 'Home' ? firstEnabledIndex(enabled) : lastEnabledIndex(enabled)
        if (next >= 0) setActive(next)
        return
      }
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (current >= 0) activate(current)
        return
      case 'ArrowRight':
        e.preventDefault()
        if (entry && isItem(entry) && entry.submenu && !entry.disabled) openSub(current, 'first')
        else onNavigateOut?.('right')
        return
      case 'ArrowLeft':
        e.preventDefault()
        if (onNavigateOut) onNavigateOut('left')
        else onClose('back')
        return
      case 'Tab':
        e.preventDefault()
        close('tab')
        return
      default:
        break
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const t = performance.now()
      const ta = typeahead.current
      ta.text = t - ta.at > TYPEAHEAD_RESET_MS ? e.key.toLowerCase() : ta.text + e.key.toLowerCase()
      ta.at = t
      const n = items.length
      const startOffset = ta.text.length === 1 ? 1 : 0
      for (let k = 0; k < n; k++) {
        const i = (Math.max(current, 0) + startOffset + k) % n
        const it = items[i]
        if (enabled[i] && isItem(it) && itemText(it).toLowerCase().startsWith(ta.text)) {
          setActive(i)
          break
        }
      }
      e.preventDefault()
    }
  }

  if (!mounted) return null

  const hasLeading = items.some((e) => isItem(e) && (e.checked !== undefined || e.icon !== undefined))

  return (
    <Portal>
      <div
        ref={ref}
        id={id}
        role="menu"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-orientation="vertical"
        tabIndex={-1}
        data-zgc-layer="menu"
        data-scope="popover"
        data-state={state}
        aria-hidden={state === 'closed' || undefined}
        className={cx(floating.surface, styles.menu, className)}
        style={{ ...position, zIndex: floatingZIndex('menu'), minWidth, maxWidth, ...style }}
        onKeyDown={onKeyDown}
      >
        {items.map((entry, i) => {
          if (entry.type === 'separator') {
            return <div key={entry.id ?? `sep-${i}`} role="separator" className={styles.separator} />
          }
          if (entry.type === 'label') {
            return (
              <div key={entry.id ?? `label-${i}`} role="presentation" className={styles.groupLabel}>
                {entry.label}
              </div>
            )
          }
          const item = entry
          const role = item.checked !== undefined ? (item.radio ? 'menuitemradio' : 'menuitemcheckbox') : 'menuitem'
          const subOpen = sub?.index === i
          return (
            <div
              key={item.id}
              ref={(el) => {
                itemRefs.current[i] = el
              }}
              role={role}
              tabIndex={-1}
              aria-disabled={item.disabled || undefined}
              aria-checked={item.checked !== undefined ? item.checked : undefined}
              aria-haspopup={item.submenu ? 'menu' : undefined}
              aria-expanded={item.submenu ? subOpen : undefined}
              aria-keyshortcuts={toAriaKeyShortcuts(item.shortcut)}
              data-active={active === i || undefined}
              className={cx(styles.item, item.danger && styles.danger)}
              onClick={() => activate(i)}
              onPointerMove={() => {
                if (item.disabled) return
                if (active !== i) setActive(i)
                if (hoverTimer.current !== null) clearTimeout(hoverTimer.current)
                if (item.submenu && !subOpen) {
                  hoverTimer.current = setTimeout(() => openSub(i, 'none'), 120)
                } else if (!item.submenu && sub !== null) {
                  hoverTimer.current = setTimeout(() => setSub(null), 120)
                }
              }}
            >
              {hasLeading && (
                <span className={styles.leading} aria-hidden="true">
                  {item.checked ? <CheckIcon size={14} /> : item.icon}
                </span>
              )}
              <span className={styles.label}>{item.label}</span>
              {item.shortcut !== undefined && <span className={styles.shortcut}>{item.shortcut}</span>}
              {item.submenu && (
                <span className={styles.chevron} aria-hidden="true">
                  <ChevronRightIcon size={14} />
                </span>
              )}
            </div>
          )
        })}
        {sub !== null && (() => {
          const parent = items[sub.index]
          if (!parent || !isItem(parent) || !parent.submenu) return null
          const i = sub.index
          return (
            <Menu
              key={parent.id}
              open={open}
              anchor={itemRefs.current[i] ?? null}
              items={parent.submenu}
              placement="right-start"
              offset={2}
              crossOffset={-5}
              minWidth={Math.min(minWidth, 220)}
              maxWidth={maxWidth}
              initialFocus={sub.focus}
              focusKey={sub.key}
              returnFocus={false}
              onSelect={onSelect}
              aria-label={typeof parent.label === 'string' ? parent.label : parent.textValue}
              onClose={(reason) => {
                setSub(null)
                if (reason === 'escape' || reason === 'back') {
                  setActive(i)
                  itemRefs.current[i]?.focus()
                } else if (reason === 'select' || reason === 'tab') {
                  close(reason)
                }
              }}
            />
          )
        })()}
      </div>
    </Portal>
  )
}
