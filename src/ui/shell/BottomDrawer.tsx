/**
 * BottomDrawer (UI-SPEC §2.1): overlays the lower canvas (does not shrink
 * it), 240 h by default (200 on short viewports), resizable 160 to 60% of
 * the viewport, closed by default. Tabs Problems · References · History ·
 * Find (BUILD-PLAN §6: ProblemsView WP9, ReferencesView WP6, HistoryView
 * WP1, FindView WP9 — a tab whose view does not exist is hidden).
 */

import { Suspense } from 'react'
import { useStore } from '../../state/store'
import { appStore } from '../../state/store'
import { DEFAULT_LAYOUT } from '../../state/slices/view'
import type { DrawerTab } from '../../state/types'
import { regionProps } from '../input/focus'
import { Drawer, TabPanel, Tabs } from '../primitives'
import { PanelLoading } from '../primitives/PanelLoading'
import { LazyHistoryView, externalDrawerView, isDrawerTabAvailable } from './drawerTabs'
import { useWindowSize } from './hooks'
import { clampDrawerHeight, isShortViewport, LIMITS } from './layout'
import { RegionBoundary } from './RegionBoundary'
import styles from './BottomDrawer.module.css'

const TABS: readonly { readonly id: DrawerTab; readonly label: string }[] = [
  { id: 'problems', label: 'Problems' },
  { id: 'references', label: 'References' },
  { id: 'history', label: 'History' },
  { id: 'find', label: 'Find' },
]

const TABS_ID = 'bottom-drawer'

/** Drawer height to use (short viewports default to 200). */
export function drawerHeightFor(stored: number, windowHeight: number): number {
  const base = stored === DEFAULT_LAYOUT.drawer.height && isShortViewport(windowHeight) ? 200 : stored
  return clampDrawerHeight(base, windowHeight)
}

/** The tab's view: each is a lazy chunk (r4-2), shown with a "Loading…" placeholder while it downloads. */
function TabContent({ tab }: { tab: DrawerTab }) {
  const View = tab === 'history' ? LazyHistoryView : externalDrawerView(tab)
  if (!View) return null
  return (
    <Suspense fallback={<PanelLoading what={`the ${tab} tab`} testId="DrawerTabLoading" />}>
      <View />
    </Suspense>
  )
}

export function BottomDrawer() {
  const open = useStore((s) => s.view.layout.drawer.open)
  const tab = useStore((s) => s.view.layout.drawer.tab)
  const stored = useStore((s) => s.view.layout.drawer.height)
  const historyCount = useStore((s) => s.history.past.length)
  const { height: windowHeight } = useWindowSize()
  const tabs = TABS.filter((t) => isDrawerTabAvailable(t.id))
  const current = tabs.some((t) => t.id === tab) ? tab : (tabs[0]?.id ?? 'history')
  const size = drawerHeightFor(stored, windowHeight)
  const max = Math.max(LIMITS.drawerMin, Math.floor(windowHeight * LIMITS.drawerMaxShare))

  return (
    <Drawer
      open={open}
      side="bottom"
      size={size}
      aria-label="Bottom drawer"
      className={styles.drawer}
      bodyClassName={styles.body}
      data-testid="BottomDrawer"
      {...regionProps('drawer')}
      onClose={() => appStore.getState().view.closeDrawer()}
      header={
        <Tabs
          id={TABS_ID}
          value={current}
          aria-label="Drawer tabs"
          items={tabs.map((t) => ({
            id: t.id,
            label: t.label,
            ...(t.id === 'history' && historyCount > 0 ? { badge: <span className={styles.badge}>{historyCount}</span> } : {}),
          }))}
          onChange={(v) => appStore.getState().view.openDrawer(v)}
        />
      }
      resize={{
        min: LIMITS.drawerMin,
        max,
        label: 'Resize the bottom drawer',
        onResize: (h) => appStore.getState().view.setLayout({ drawer: { height: h } }),
        onReset: () => appStore.getState().view.setLayout({ drawer: { height: DEFAULT_LAYOUT.drawer.height } }),
      }}
    >
      <TabPanel tabsId={TABS_ID} value={current} selected className={styles.panel}>
        {/* Keyed by tab: a failure in one view (or its chunk, r4-1) is not shown on the next. */}
        <RegionBoundary key={current} name={`The ${current} tab`}>
          <TabContent tab={current} />
        </RegionBoundary>
      </TabPanel>
    </Drawer>
  )
}
