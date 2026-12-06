/**
 * Contextual tip card (UI-SPEC §18.5): 300 w, anchored to the relevant UI,
 * [Got it] (and "Learn more"). Each tip shows once: it is recorded in
 * prefs.onboarding.tipsSeen when dismissed. Tips wait while the tutorial,
 * a dialog or a playtest is up.
 */

import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react'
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

/** Still in the document and laid out (an unmounted target measures 0 × 0 at the top-left corner). */
export function isLiveTarget(el: HTMLElement | null): el is HTMLElement {
  if (!el || !el.isConnected) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

/** Layout changes that mount or unmount tip targets (the inspector tabs, the Code panel, the docks). */
function layoutKey(s: ReturnType<typeof appStore.getState>): string {
  const l = s.view.layout
  return [l.rightTab, l.rightCollapsed, l.leftTab, l.leftCollapsed, l.focusMode, l.helpOpen, s.code.panelOpen, s.code.maximized, s.view.centerMode].join('|')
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
  const tip = tipId ? TIPS[tipId] : null
  const active = tip !== null && showTips && !touring && !blocked

  // The target element, re-resolved whenever it is unmounted or hidden (an inspector tab switched,
  // the Code panel closed): a detached element measures 0 × 0 at the window's corner (r4-6).
  const target = useRef<HTMLElement | null>(null)
  const liveTarget = useCallback((): HTMLElement | null => {
    if (!tip) return null
    if (!isLiveTarget(target.current)) target.current = resolveTarget(tip.target)
    return target.current
  }, [tip])

  // Tall targets (a whole dock or the code panel) leave no room above or below: the card then sits
  // beside them (or inside), at its natural height and below the TopBar (rg-2). The rect and the
  // placement are picked together from the live target on every measure.
  const [anchoring, setAnchoring] = useState<TipAnchoring | null>(null)
  const anchoringRef = useRef<TipAnchoring | null>(null)
  const measure = useCallback((): TipAnchoring => {
    const next = anchoringFor(liveTarget())
    if (!sameAnchoring(anchoringRef.current, next)) {
      anchoringRef.current = next
      setAnchoring(next)
    }
    return anchoringRef.current ?? next
  }, [liveTarget])

  useLayoutEffect(() => {
    target.current = null
    anchoringRef.current = null
    if (!active) {
      setAnchoring(null)
      return
    }
    measure()
    let frame = 0
    const later = (): void => {
      // Re-resolve from the start: a better target may have mounted (the exit compass on the Board tab).
      target.current = null
      if (typeof window.requestAnimationFrame !== 'function') {
        measure()
        return
      }
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        measure()
      })
    }
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    // Panels mount and unmount with the layout: re-resolve the target once React has rendered.
    const off = appStore.subscribe(layoutKey, later)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
      off()
      if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame)
    }
  }, [active, measure])
  // Live rect for the Popover (it re-measures on scroll / resize): the target's own rect unless the card sits inside it.
  const virtualAnchor = useMemo(() => ({ getBoundingClientRect: (): Rect => measure().rect }), [measure])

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
      minY={topBarBottom()}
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
