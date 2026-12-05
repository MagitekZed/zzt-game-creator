/**
 * Error boundary around each shell region (UI-SPEC §19 at shell level): a
 * panel that fails to render shows a plain message and a retry button
 * instead of taking the whole editor down. The document is untouched (it is
 * autosaved), so retrying is always safe.
 */

import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button } from '../primitives'
import { WarningIcon } from '../icons'
import styles from './RegionBoundary.module.css'

export interface RegionBoundaryProps {
  /** Shown in the message, e.g. "The inspector". */
  readonly name: string
  readonly children?: ReactNode
  /** Compact one-line variant for bars. */
  readonly compact?: boolean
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
    return (
      <div className={this.props.compact ? styles.compact : styles.box} role="alert">
        <WarningIcon className={styles.icon} aria-hidden="true" />
        <span className={styles.text}>
          {this.props.name} hit a problem and was closed. Your world is safe — it is autosaved in this browser.
        </span>
        <Button size="sm" variant="secondary" onClick={() => this.setState({ error: null })}>
          Try again
        </Button>
      </div>
    )
  }
}
