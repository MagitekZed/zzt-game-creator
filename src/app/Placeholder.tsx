/**
 * Placeholder components for work packages that have not landed yet
 * (BUILD-PLAN §2.4). Each WP replaces its stubs keeping the export names.
 */

import type { ReactElement } from 'react'
import type { Region } from '../ui/input/focus'
import type { Scope } from '../state/types'
import styles from './Placeholder.module.css'

export interface PlaceholderOptions {
  /** data-scope of the placeholder (e.g. 'board' so keyboard input works end-to-end). */
  readonly scope?: Scope
  /** data-region for F6 cycling and the Esc cascade. */
  readonly region?: Region
  /** Make it focusable (tabIndex 0). */
  readonly focusable?: boolean
  /** Render nothing visible (overlays, controllers, dialogs). */
  readonly hidden?: boolean
  readonly role?: string
  readonly label?: string
}

/** Any props are accepted so call sites can already pass the final props. */
export type PlaceholderProps = Readonly<Record<string, unknown>>

export type PlaceholderComponent = ((props: PlaceholderProps) => ReactElement | null) & { displayName?: string }

export function makePlaceholder(name: string, opts: PlaceholderOptions = {}): PlaceholderComponent {
  const Component: PlaceholderComponent = () => {
    if (opts.hidden) return <span hidden data-testid={name} data-placeholder={name} />
    // aria-label is only valid on an element with a role (not on a generic div).
    const role = opts.role ?? (opts.focusable ? 'group' : undefined)
    return (
      <div
        className={styles.placeholder}
        data-testid={name}
        data-placeholder={name}
        data-scope={opts.scope}
        data-region={opts.region}
        tabIndex={opts.focusable ? 0 : undefined}
        role={role}
        aria-label={role ? (opts.label ?? name) : undefined}
      >
        <span className={styles.name}>{name}</span>
      </div>
    )
  }
  Component.displayName = name
  return Component
}
