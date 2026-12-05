import { useLayoutEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent, type ReactNode } from 'react'
import { cx } from './internal/cx'
import { firstEnabledIndex, rovingTarget } from './internal/roving'
import styles from './Tabs.module.css'

export interface TabItem<T extends string> {
  id: T
  label: ReactNode
  icon?: ReactNode
  /** Trailing content such as a count Badge. */
  badge?: ReactNode
  disabled?: boolean
  /** Accessible name when `label` is not text. */
  'aria-label'?: string
}

/** DOM id of a tab button. */
export function getTabId(tabsId: string, item: string): string {
  return `${tabsId}-tab-${item}`
}

/** DOM id of a tab panel. */
export function getTabPanelId(tabsId: string, item: string): string {
  return `${tabsId}-panel-${item}`
}

export interface TabsProps<T extends string> {
  /** Stable id prefix shared with the TabPanels (e.g. 'rightdock'). */
  id: string
  value: T
  items: ReadonlyArray<TabItem<T>>
  onChange: (value: T) => void
  'aria-label'?: string
  'aria-labelledby'?: string
  /**
   * automatic (default): arrow keys move focus and select.
   * manual: arrow keys move focus; Enter/Space select.
   */
  activation?: 'automatic' | 'manual'
  /** Tabs share the width equally. */
  fill?: boolean
  className?: string
}

/**
 * Tab list (UI-SPEC §3.7: 32 h, 13/500, selected --text-1 with a 2 px
 * --accent underline sliding 120 ms). WAI-ARIA tabs: roving focus, arrow
 * keys, Home/End; pair with <TabPanel tabsId value>. The tablist carries
 * data-scope="global" so the InputDispatcher (WP0a) does not treat its
 * arrow keys as board cursor moves while a tab has focus.
 */
export function Tabs<T extends string>({
  id,
  value,
  items,
  onChange,
  activation = 'automatic',
  fill,
  className,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
}: TabsProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null)
  const enabled = items.map((t) => !t.disabled)
  const selected = items.findIndex((t) => t.id === value)
  const tabStop = selected >= 0 && enabled[selected] ? selected : firstEnabledIndex(enabled)

  useLayoutEffect(() => {
    const el = selected >= 0 ? refs.current[selected] : null
    const next = el ? { left: el.offsetLeft, width: el.offsetWidth } : null
    setIndicator((prev) =>
      prev === next || (prev && next && prev.left === next.left && prev.width === next.width) ? prev : next,
    )
  })

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (activation === 'manual' && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      if (enabled[index] && items[index].id !== value) onChange(items[index].id)
      return
    }
    const target = rovingTarget(e.key, enabled, index, 'horizontal')
    if (target === null) return
    e.preventDefault()
    if (target < 0) return
    refs.current[target]?.focus()
    if (activation === 'automatic' && items[target].id !== value) onChange(items[target].id)
  }

  return (
    <div
      role="tablist"
      data-scope="global"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-orientation="horizontal"
      className={cx(styles.list, fill && styles.fill, className)}
    >
      {items.map((t, i) => {
        const isSelected = t.id === value
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el
            }}
            id={getTabId(id, t.id)}
            type="button"
            role="tab"
            aria-selected={isSelected}
            aria-controls={getTabPanelId(id, t.id)}
            aria-disabled={t.disabled || undefined}
            aria-label={t['aria-label']}
            tabIndex={i === tabStop ? 0 : -1}
            className={styles.tab}
            onClick={() => {
              if (!t.disabled && !isSelected) onChange(t.id)
            }}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {t.icon !== undefined && <span aria-hidden="true">{t.icon}</span>}
            <span className={styles.label}>{t.label}</span>
            {t.badge !== undefined && <span className={styles.badge}>{t.badge}</span>}
          </button>
        )
      })}
      {indicator && (
        <span
          className={styles.indicator}
          aria-hidden="true"
          style={{ width: indicator.width, transform: `translateX(${indicator.left}px)` }}
        />
      )}
    </div>
  )
}

export interface TabPanelProps extends HTMLAttributes<HTMLDivElement> {
  /** The Tabs `id`. */
  tabsId: string
  /** The tab this panel belongs to. */
  value: string
  /** Whether this panel's tab is selected. Unselected panels render hidden (kept mounted only with keepMounted). */
  selected: boolean
  /** Keep the content mounted while hidden (preserves scroll / editor state). */
  keepMounted?: boolean
  children?: ReactNode
}

/** role="tabpanel" linked to its tab; focusable so keyboard users can reach plain-text panels. */
export function TabPanel({ tabsId, value, selected, keepMounted, className, children, ...rest }: TabPanelProps) {
  if (!selected && !keepMounted) return null
  return (
    <div
      role="tabpanel"
      id={getTabPanelId(tabsId, value)}
      aria-labelledby={getTabId(tabsId, value)}
      tabIndex={0}
      hidden={!selected}
      className={cx(styles.panel, className)}
      {...rest}
    >
      {children}
    </div>
  )
}
