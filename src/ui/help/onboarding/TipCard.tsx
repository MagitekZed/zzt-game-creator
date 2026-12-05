/**
 * Contextual tip card (UI-SPEC §18.5): 300 w, anchored to the relevant UI,
 * [Got it] (and "Learn more"). Each tip shows once: it is recorded in
 * prefs.onboarding.tipsSeen when dismissed. Tips wait while the tutorial,
 * a dialog or a playtest is up.
 */

import { useEffect, useState, type ReactElement } from 'react'
import { appStore, useStore } from '../../../state/store'
import { scopeProps } from '../../input'
import { Button, Popover } from '../../primitives'
import { useTutorialUi } from './hooks'
import { resolveTarget } from './targets'
import { TIPS } from './tips'
import type { TipId } from './tips'
import { markTipSeenState, tutorialStore, updateOnboarding } from './tutorialStore'
import styles from './Onboarding.module.css'

/** Virtual anchor at the bottom-left of the viewport when the target is not on screen. */
function fallbackAnchor(): { getBoundingClientRect: () => { x: number; y: number; width: number; height: number } } {
  return { getBoundingClientRect: () => ({ x: 24, y: window.innerHeight - 48, width: 0, height: 0 }) }
}

export function dismissTip(id: TipId): void {
  tutorialStore.getState().dropTip(id)
  updateOnboarding(appStore, (o) => markTipSeenState(o, id))
}

export function TipCard(): ReactElement | null {
  const tipId = useTutorialUi((s) => s.pendingTips[0] ?? null)
  const showTips = useStore((s) => s.prefs.showTips)
  const touring = useStore((s) => s.prefs.onboarding.tourStep !== null)
  const blocked = useStore((s) => s.view.dialogs.length > 0 || s.playtest.status !== 'idle' || s.view.screen !== 'editor')
  const openHelp = useStore((s) => s.view.openHelp)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)

  const tip = tipId ? TIPS[tipId] : null
  const active = tip !== null && showTips && !touring && !blocked

  useEffect(() => {
    if (!active || !tip) {
      setAnchor(null)
      return
    }
    setAnchor(resolveTarget(tip.target))
  }, [active, tip])

  if (!active || !tip) return null
  const done = (): void => dismissTip(tip.id)
  return (
    <Popover
      open
      onClose={(reason) => {
        if (reason === 'escape') done()
      }}
      anchor={anchor ?? fallbackAnchor()}
      placement="top-start"
      offset={8}
      width={300}
      title={tip.title}
      autoFocus={false}
      returnFocus={false}
      closeOnOutsidePress={false}
      closeOnFocusOut={false}
      className={styles.tip}
    >
      <div {...scopeProps('global')}>
        <p className={styles.tipBody}>{tip.body}</p>
        <div className={styles.tipActions}>
          {tip.topic ? (
            <button
              type="button"
              className={styles.link}
              onClick={() => {
                if (tip.topic) openHelp(tip.topic)
                done()
              }}
            >
              Learn more
            </button>
          ) : (
            <span />
          )}
          <Button size="sm" variant="primary" onClick={done}>
            Got it
          </Button>
        </div>
      </div>
    </Popover>
  )
}
