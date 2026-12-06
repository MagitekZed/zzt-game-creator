/**
 * Error boundary around each shell region (UI-SPEC §19 at shell level): a
 * panel that fails to render shows a plain message and a retry button
 * instead of taking the whole editor down. The document is untouched (it is
 * autosaved), so retrying is always safe.
 *
 * A lazy chunk that failed to load (a new deploy, or offline; r4-1) can't be
 * retried in the page: the browser and React.lazy both keep the failure. The
 * boundary says so and offers Reload instead of "Try again". Give a boundary
 * a `key` for what it shows when one slot shows several panels in turn, so a
 * failure in one doesn't stay on screen for the next.
 */

import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button } from '../primitives'
import { WarningIcon } from '../icons'
import { CHUNK_ERROR_TEXT, isChunkLoadError, reloadPage } from './chunkErrors'
import styles from './RegionBoundary.module.css'

export interface RegionBoundaryAction {
  readonly label: string
  readonly onClick: () => void
}

export interface RegionBoundaryProps {
  /** Shown in the message, e.g. "The inspector". */
  readonly name: string
  readonly children?: ReactNode
  /** Compact one-line variant for bars. */
  readonly compact?: boolean
  /** Centre the message on an opaque layer filling the slot (full-window layers such as the playtest). */
  readonly fill?: boolean
  /** An extra way out shown with the message (e.g. the playtest's "Back to editor"). */
  readonly action?: RegionBoundaryAction
  /** Called once when the subtree fails (e.g. close the dialog that failed). */
  readonly onError?: (error: Error) => void
}

interface State {
  readonly error: Error | null
}

export class RegionBoundary extends Component<RegionBoundaryProps, State> {
  override state: State = { error: null }

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(`${this.props.name} failed to render`, error, info.componentStack)
    this.props.onError?.(error instanceof Error ? error : new Error(String(error)))
  }

  override render(): ReactNode {
    const { error } = this.state
    if (!error) return this.props.children
    const chunk = isChunkLoadError(error)
    const { action, compact, fill, name } = this.props
    const box = (
      <div className={compact ? styles.compact : styles.box} role="alert" data-chunk-error={chunk || undefined}>
        <WarningIcon className={styles.icon} aria-hidden="true" />
        <span className={styles.text}>
          {chunk ? `${name} couldn't be loaded. ${CHUNK_ERROR_TEXT}` : `${name} hit a problem and was closed. Your world is safe — it is autosaved in this browser.`}
        </span>
        <span className={styles.actions}>
          {chunk ? (
            <Button size="sm" variant="secondary" onClick={reloadPage}>
              Reload
            </Button>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => this.setState({ error: null })}>
              Try again
            </Button>
          )}
          {action && (
            <Button size="sm" variant="secondary" onClick={action.onClick}>
              {action.label}
            </Button>
          )}
        </span>
      </div>
    )
    return fill ? <div className={styles.fill}>{box}</div> : box
  }
}
