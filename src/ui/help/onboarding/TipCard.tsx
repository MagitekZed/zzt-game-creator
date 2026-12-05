/**
 * Contextual tip card (UI-SPEC §18.5): 300 w, anchored to the relevant UI,
 * [Got it] (and "Learn more"). Each tip shows once: it is recorded in
 * prefs.onboarding.tipsSeen when dismissed. Tips wait while the tutorial,
 * a dialog or a playtest is up.
 */

import { useLayoutEffect, useMemo, useState, type ReactElement } from 'react'
import { appStore, useStore } from '../../../state/store'
import { scopeProps } from '../../input'
import { Button, Popover } from '../../primitives'
import type { Rect } from '../../primitives/internal/position'
import { useTutorialUi } from './hooks'
import { resolveTarget } from './targets'
import { TIP_GAP, TIP_HEIGHT, TIP_WIDTH, sameAnchoring, tipAnchoring } from './tipPlacement'
import type { TipAnchoring } from './tipPlacement'
import { TIPS } from './tips'
import type { TipId } from './tips'
import { markTipSeenState, tutorialStore, updateOnboarding } from './tutorialStore'
import styles from './Onboarding.module.css'

/** Where the card points when its target is not on screen: the bottom-left of the viewport. */
function fallbackRect(): Rect {
  return { x: 24, y: window.innerHeight - 48, width: 0, height: 0 }
}

/** The lowest y a tip may use: below the TopBar, so it never covers Play. */
function topBarBottom(): number {
  const bar = document.querySelector('[data-region="topBar"]')
  return bar ? Math.max(0, bar.getBoundingClientRect().bottom || 0) : 0
}

function anchoringFor(target: HTMLElement | null): TipAnchoring {
  const r = target ? target.getBoundingClientRect() : fallbackRect()
  return tipAnchoring({ x: r.x, y: r.y, width: r.width, height: r.height }, { width: window.innerWidth, height: window.innerHeight }, { width: TIP_WIDTH, height: TIP_HEIGHT }, topBarBottom())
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

  useLayoutEffect(() => {
    if (!active || !tip) {
      setAnchor(null)
      return
    }
    setAnchor(resolveTarget(tip.target))
  }, [active, tip])

  // Tall targets (a whole dock or the code panel) leave no room above or below: the card then sits
  // beside them (or inside), at its natural height and below the TopBar (rg-2). Re-picked on resize.
  const [anchoring, setAnchoring] = useState<TipAnchoring | null>(null)
  useLayoutEffect(() => {
    if (!active) return
    const measure = (): void => {
      const next = anchoringFor(anchor)
      setAnchoring((prev) => (sameAnchoring(prev, next) ? prev : next))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [active, anchor])
  // Live rect (the Popover re-measures on scroll / resize); the target's own rect unless the card sits inside it.
  const virtualAnchor = useMemo(() => ({ getBoundingClientRect: (): Rect => anchoringFor(anchor).rect }), [anchor])

  if (!active || !tip) return null
  const done = (): void => dismissTip(tip.id)
  return (
    <Popover
      open
      onClose={(reason) => {
        if (reason === 'escape') done()
      }}
      anchor={virtualAnchor}
      placement={anchoring?.placement ?? 'top-start'}
      offset={TIP_GAP}
      width={TIP_WIDTH}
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
