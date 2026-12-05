import { useEffect, useRef } from 'react'
import { appStore, useStore } from '../../state/store'
import type { RightTab } from '../../state/types'
import { IconButton, TabPanel, Tabs } from '../primitives'
import { PanelRightIcon } from '../icons'
import { focusBoard, regionProps, scopeProps } from '../input'
import { LazyCodePanel } from '../code/LazyCodePanel'
import { TileInspector } from './tile/TileInspector'
import { BoardInfoPanel } from './board/BoardInfoPanel'
import { StatsList } from './stats/StatsList'
import { PassageDestinationPopover } from './prompt/PassageDestinationPopover'
import styles from './RightDock.module.css'
import shared from './Inspector.module.css'

const TABS_ID = 'rightdock'

/**
 * RightDock (UI-SPEC §10, BUILD-PLAN §6): the inspector tabs Tile · Board ·
 * Stats, replaced by the Code panel (WP6) while `code.panelOpen`. Collapses
 * to a 28 px vertical "Inspector" tab. The dock is a `global` focus scope so
 * single-letter board keys never fire while a field has focus (digits go to
 * sliders, letters to inputs and lists). When a placement prompt ends while
 * focus is in the dock, focus returns to the board (§10.4).
 */
export function RightDock() {
  const codeOpen = useStore((s) => s.code.panelOpen)
  const collapsed = useStore((s) => s.view.layout.rightCollapsed)
  const tab = useStore((s) => s.view.layout.rightTab)
  const statCount = useStore((s) => (s.doc.world.boards[s.editor.boardIndex]?.stats.length ?? 1) - 1)
  const prompting = useStore((s) => s.editor.placementPrompt !== null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const wasPrompting = useRef(prompting)

  useEffect(() => {
    if (wasPrompting.current && !prompting) {
      const el = rootRef.current
      if (el && typeof document !== 'undefined' && el.contains(document.activeElement)) focusBoard()
    }
    wasPrompting.current = prompting
  }, [prompting])

  if (codeOpen) {
    return (
      <div className={styles.dock} ref={rootRef}>
        <div className={styles.code} {...regionProps('code')}>
          <LazyCodePanel />
        </div>
        <PassageDestinationPopover />
      </div>
    )
  }

  if (collapsed) {
    return (
      <div className={styles.collapsed} ref={rootRef}>
        <button type="button" className={styles.collapsedTab} onClick={() => appStore.getState().view.setLayout({ rightCollapsed: false })} aria-label="Show the inspector">
          Inspector
        </button>
        <PassageDestinationPopover />
      </div>
    )
  }

  return (
    <div className={styles.dock} ref={rootRef} {...scopeProps('global')} data-testid="RightDock">
      <div className={styles.tabBar}>
        <Tabs<RightTab>
          id={TABS_ID}
          aria-label="Inspector"
          value={tab}
          fill
          onChange={(t) => appStore.getState().view.setLayout({ rightTab: t })}
          items={[
            { id: 'tile', label: 'Tile' },
            { id: 'board', label: 'Board' },
            { id: 'stats', label: 'Stats', badge: statCount > 0 ? <span className={styles.count}>{statCount}</span> : undefined },
          ]}
          className={styles.tabs}
        />
        <IconButton
          size="sm"
          icon={<PanelRightIcon size={14} />}
          label="Collapse the inspector"
          onClick={() => appStore.getState().view.setLayout({ rightCollapsed: true })}
        />
      </div>
      <div className={styles.body}>
        <TabPanel tabsId={TABS_ID} value="tile" selected={tab === 'tile'} className={shared.fadeIn} data-inspector-panel="tile">
          {tab === 'tile' && <TileInspector />}
        </TabPanel>
        <TabPanel tabsId={TABS_ID} value="board" selected={tab === 'board'} className={shared.fadeIn} data-inspector-panel="board">
          {tab === 'board' && <BoardInfoPanel />}
        </TabPanel>
        <TabPanel tabsId={TABS_ID} value="stats" selected={tab === 'stats'} className={shared.fadeIn} data-inspector-panel="stats">
          {tab === 'stats' && <StatsList />}
        </TabPanel>
      </div>
      <PassageDestinationPopover />
    </div>
  )
}
