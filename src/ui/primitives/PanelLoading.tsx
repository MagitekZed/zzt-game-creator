/**
 * Placeholder for a panel whose code is still downloading (React.lazy +
 * Suspense: the Code panel, Help drawer, world map and playtest overlay are
 * separate chunks; BUILD-PLAN §7 Stage 4). Fills its slot so the layout does
 * not jump, and says what is coming.
 */

import type { ReactElement } from 'react'
import styles from './PanelLoading.module.css'

export interface PanelLoadingProps {
  /** What is loading, e.g. "the code editor". */
  readonly what: string
  /** data-testid of the placeholder. */
  readonly testId?: string
}

export function PanelLoading({ what, testId }: PanelLoadingProps): ReactElement {
  return (
    <div className={styles.loading} role="status" aria-busy="true" data-testid={testId}>
      Loading {what}…
    </div>
  )
}
