/**
 * WP5 Inspector commands (BUILD-PLAN §5, UI-SPEC §20.2):
 *
 * - inspector.tileTab — show the Tile tab
 * - inspector.boardTab — Board tab (Modern Shift+I · ZZT I · KevEdit i)
 * - inspector.statsTab — Stats tab (Modern Shift+S · ZZT menu only · KevEdit Shift+S)
 * - inspector.pin — pin/unpin the inspected cell
 * - board.settings — "Board settings" menu item (opens the Board tab)
 *
 * Showing a tab closes the Code panel (which replaces the dock) and expands
 * a collapsed dock. registerCommands also installs the placement-prompt
 * follower: when a prompt starts, the Tile tab is shown so its fields are
 * visible (§10.4).
 */

import type { Command, CommandRegistry } from '../../state/commands'
import { keys } from '../../state/keymaps'
import { appStore } from '../../state/store'
import type { AppStore, RootState } from '../../state/store'
import type { PromptState, RightTab } from '../../state/types'
import { showInspectorTab } from './actions'
import { popoverOnlyPrompt } from './prompt/PlacementPromptBanner'
import { passagePopoverMounted } from './prompt/PassageDestinationPopover'

function tabShown(s: RootState, tab: RightTab): boolean {
  return !s.code.panelOpen && !s.view.layout.rightCollapsed && s.view.layout.rightTab === tab
}

export function inspectorCommands(): Command[] {
  return [
    {
      id: 'inspector.tileTab',
      title: 'Inspector: Tile tab',
      category: 'View',
      scope: 'global',
      keys: {},
      keywords: ['inspect', 'tile', 'properties'],
      checked: (ctx) => tabShown(ctx.get(), 'tile'),
      run: (ctx) => showInspectorTab('tile', ctx.get),
    },
    {
      id: 'inspector.boardTab',
      title: 'Inspector: Board tab',
      category: 'View',
      scope: 'board',
      keys: { modern: keys('Shift+I'), zzt: keys('I'), kevedit: keys('I') },
      keywords: ['board info', 'title', 'exits', 'dark', 'time limit'],
      checked: (ctx) => tabShown(ctx.get(), 'board'),
      run: (ctx) => showInspectorTab('board', ctx.get),
    },
    {
      id: 'inspector.statsTab',
      title: 'Inspector: Stats tab',
      category: 'View',
      scope: 'board',
      keys: { modern: keys('Shift+S'), zzt: [], kevedit: keys('Shift+S') },
      keywords: ['stats', 'active tiles', 'objects', 'list'],
      checked: (ctx) => tabShown(ctx.get(), 'stats'),
      run: (ctx) => showInspectorTab('stats', ctx.get),
    },
    {
      id: 'inspector.pin',
      title: 'Pin inspector',
      category: 'View',
      scope: 'global',
      keys: {},
      description: 'Keeps the Tile tab on the inspected cell while the cursor moves.',
      enabled: (ctx) => ctx.get().editor.inspected !== null || ctx.get().editor.inspectorPinned,
      checked: (ctx) => ctx.get().editor.inspectorPinned,
      run: (ctx) => {
        const e = ctx.get().editor
        e.pinInspector(!e.inspectorPinned)
      },
    },
    {
      id: 'board.settings',
      title: 'Board settings',
      category: 'Board',
      scope: 'global',
      keys: {},
      keywords: ['board info', 'title', 'exits', 'dark', 'shots', 'time limit'],
      run: (ctx) => showInspectorTab('board', ctx.get),
    },
  ]
}

const followers = new WeakMap<AppStore, () => void>()

function promptKey(p: PromptState | null): string {
  return p ? `${p.ref.boardIndex}:${p.ref.x}:${p.ref.y}:${p.element}` : ''
}

/**
 * Show the Tile tab when a placement prompt starts (its banner and fields
 * live there); a passage prompt handled by the destination popover only
 * needs the dock mounted (§10.4). Installed once per store.
 */
export function installPromptFollower(store: AppStore = appStore): () => void {
  const existing = followers.get(store)
  if (existing) return existing
  const unsub = store.subscribe(
    (s) => s.editor.placementPrompt,
    (p, prev) => {
      if (!p || promptKey(p) === promptKey(prev)) return
      const s = store.getState()
      if (popoverOnlyPrompt(p, s.prefs.placementPrompts)) {
        // The popover is mounted by the RightDock (and ideally by the shell); make sure one exists.
        if (!passagePopoverMounted()) {
          if (s.code.panelOpen) s.code.closePanel()
          if (s.view.layout.rightCollapsed) s.view.setLayout({ rightCollapsed: false })
        }
        return
      }
      if (s.code.panelOpen) s.code.closePanel()
      s.view.setLayout({ rightTab: 'tile', rightCollapsed: false })
    },
  )
  const dispose = (): void => {
    unsub()
    followers.delete(store)
  }
  followers.set(store, dispose)
  return dispose
}

export function registerCommands(registry: CommandRegistry): void {
  registry.registerAll(inspectorCommands())
  installPromptFollower()
}
