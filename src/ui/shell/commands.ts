/**
 * WP1 Shell: command registrations (BUILD-PLAN §5 row WP1, UI-SPEC §20).
 *
 *   board.switcher      Board switcher (Modern Shift+B focuses the Boards tab; ZZT B, KevEdit b open the switcher)
 *   view.gotoAnything   Ctrl+P — palette in go-to mode (#boards, @objects, :labels)
 *   view.gotoCell       Ctrl+G — palette in go-to-cell mode (=x,y)
 *   app.settings        Ctrl+,
 *   view.focusMode      Ctrl+\
 *   view.shortcutSheet  ?
 *   view.rulers, view.hoverCard, view.drawer.{problems,references,history,find}, view.toggleDrawer, app.home
 *
 * Plus settings toggles (category "Settings") so every setting is searchable
 * in the command palette (§21).
 */

import type { Command, CommandContext, CommandRegistry } from '../../state/commands'
import { keys } from '../../state/keymaps'
import { KEYMAP_PRESETS } from '../../state/keymaps'
import { selectHoverCardOn } from '../../state/selectors'
import type { DrawerTab, KeymapPreset } from '../../state/types'
import { isDrawerTabAvailable } from './drawerTabs'
import { shellStore } from './shellStore'
import { focusLeftDockTab, revealLeftDock } from './dockAccess'
import type { SettingsSection } from './shellStore'

function inEditor(ctx: CommandContext): boolean {
  return ctx.get().view.screen === 'editor'
}

/** Modern Shift+B: show the Boards tab and put focus in it (§13.3). */
function focusBoardsTab(ctx: CommandContext): void {
  const l = ctx.get().view.layout
  if (l.leftTab !== 'boards' || l.leftCollapsed || l.focusMode) ctx.get().view.setLayout({ leftTab: 'boards', leftCollapsed: false, focusMode: false })
  // Below 1280 px, or folded into the MiniToolbelt by the Code panel (§2.1 squeeze): the left flyout (ux-3).
  revealLeftDock(ctx.get)
  // The Boards tab itself, docked or in the flyout (whose first control is its Close button, bb-12).
  setTimeout(() => {
    focusLeftDockTab()
  }, 0)
}

export function openSettings(ctx: Pick<CommandContext, 'get'>, section?: SettingsSection): void {
  const v = ctx.get().view
  v.openDialog({ id: 'settings', kind: 'settings', ...(section ? { props: { section } } : {}) })
}

const DRAWER_TABS: readonly { readonly tab: DrawerTab; readonly title: string }[] = [
  { tab: 'problems', title: 'Problems' },
  { tab: 'references', title: 'References' },
  { tab: 'history', title: 'History' },
  { tab: 'find', title: 'Find' },
]

/** Boolean settings exposed as palette toggles. */
const SETTING_TOGGLES: readonly { readonly key: 'showTips' | 'zztCursor' | 'cursorFollowsClicks' | 'inspectorFollowsCursor' | 'stayOnEyedropper' | 'fillHoverPreview' | 'announceCursor'; readonly title: string }[] = [
  { key: 'showTips', title: 'Show tips' },
  { key: 'zztCursor', title: 'ZZT cursor (┼)' },
  { key: 'cursorFollowsClicks', title: 'Cursor follows clicks' },
  { key: 'inspectorFollowsCursor', title: 'Inspector follows keyboard cursor' },
  { key: 'stayOnEyedropper', title: 'Stay on eyedropper' },
  { key: 'fillHoverPreview', title: 'Fill hover preview' },
  { key: 'announceCursor', title: 'Announce the cursor tile (screen readers)' },
]

const SETTINGS_SECTIONS: readonly { readonly id: SettingsSection; readonly title: string; readonly keywords: readonly string[] }[] = [
  { id: 'general', title: 'General', keywords: ['experience', 'basic', 'expert', 'tips', 'hover card', 'tutorial', 'screen reader'] },
  { id: 'keyboard', title: 'Keyboard', keywords: ['preset', 'keymap', 'rebind', 'zzt cursor', 'cursor follows clicks', 'inspector follows'] },
  { id: 'editing', title: 'Editing', keywords: ['right mouse button', 'erase leaves', 'placement prompts', 'open code after placing', 'eyedropper', 'fill preview', 'matching passage', 'doorway'] },
  { id: 'view', title: 'View', keywords: ['default overlays', 'blink', 'rulers', 'crossfade', 'reduced motion', 'animation'] },
  { id: 'code', title: 'Code', keywords: ['code font', 'play volume', 'music', 'style lint'] },
  { id: 'validation', title: 'Validation', keywords: ['meter thresholds', 'limits', 'risky exports', 'memory profile'] },
  { id: 'playtest', title: 'Playtest', keywords: ['auto-press p', 'delay', 'volume', 'hide editor', 'remember overrides'] },
  { id: 'storage', title: 'Storage', keywords: ['snapshots', 'prompt on close', 'unsaved'] },
]

export function shellCommands(): Command[] {
  const cmds: Command[] = [
    {
      id: 'board.switcher',
      title: 'Go to board…',
      category: 'Board',
      scope: 'board',
      keys: { modern: keys('Shift+B'), zzt: keys('B'), kevedit: keys('B') },
      keywords: ['switch board', 'boards', 'jump'],
      enabled: inEditor,
      run: (ctx) => {
        if (ctx.source === 'key' && ctx.preset === 'modern') {
          focusBoardsTab(ctx)
          return
        }
        if (ctx.get().view.centerMode !== 'board') ctx.get().view.setCenterMode('board')
        shellStore.getState().openSwitcher()
      },
    },
    {
      id: 'view.gotoAnything',
      title: 'Go to board, @object or :label…',
      category: 'View',
      scope: 'global',
      keys: { modern: keys('Ctrl+P') },
      keywords: ['go to', 'jump', 'find object', 'label'],
      enabled: inEditor,
      run: (ctx) => {
        const v = ctx.get().view
        const shell = shellStore.getState()
        if (v.paletteOpen && shell.paletteMode === 'goto' && v.paletteQuery === '') {
          v.closePalette()
          return
        }
        shell.setPaletteMode('goto')
        if (v.paletteOpen) v.closePalette()
        ctx.get().view.openPalette('')
      },
    },
    {
      id: 'view.gotoCell',
      title: 'Go to cell…',
      category: 'View',
      scope: 'global',
      keys: { modern: keys('Ctrl+G') },
      keywords: ['coordinates', 'position', 'x y'],
      enabled: inEditor,
      run: (ctx) => {
        const v = ctx.get().view
        shellStore.getState().setPaletteMode('commands')
        if (v.paletteOpen) v.closePalette()
        ctx.get().view.openPalette('=')
      },
    },
    {
      id: 'app.settings',
      title: 'Settings…',
      category: 'Edit',
      scope: 'global',
      keys: { modern: keys('Ctrl+,') },
      keywords: ['preferences', 'options', 'keyboard', 'keymap'],
      run: (ctx) => openSettings(ctx),
    },
    {
      id: 'view.focusMode',
      title: 'Focus mode',
      category: 'View',
      scope: 'global',
      keys: { modern: keys('Ctrl+\\') },
      keywords: ['hide panels', 'zen', 'distraction free'],
      enabled: inEditor,
      checked: (ctx) => ctx.get().view.layout.focusMode,
      run: (ctx) => {
        const v = ctx.get().view
        v.setLayout({ focusMode: !v.layout.focusMode })
      },
    },
    {
      id: 'view.shortcutSheet',
      title: 'Keyboard shortcuts',
      category: 'Help',
      scope: 'board',
      keys: { modern: keys('?') },
      keywords: ['keys', 'cheat sheet', 'hotkeys'],
      run: (ctx) => {
        ctx.get().view.openDialog({ id: 'shortcutSheet', kind: 'shortcutSheet' })
      },
    },
    {
      id: 'view.rulers',
      title: 'Rulers',
      category: 'View',
      scope: 'global',
      keys: {},
      checked: (ctx) => ctx.get().view.overlays.rulers,
      run: (ctx) => ctx.get().view.toggleOverlay('rulers'),
    },
    {
      id: 'view.hoverCard',
      title: 'Hover card',
      category: 'View',
      scope: 'global',
      keys: {},
      description: 'A card with details about the tile under the mouse, after a short rest.',
      checked: (ctx) => selectHoverCardOn(ctx.get()),
      run: (ctx) => {
        const s = ctx.get()
        s.prefs.set('hoverCard', selectHoverCardOn(s) ? 'off' : 'on')
      },
    },
    {
      id: 'view.toggleDrawer',
      title: 'Show or hide the bottom drawer',
      category: 'View',
      scope: 'global',
      keys: {},
      enabled: inEditor,
      checked: (ctx) => ctx.get().view.layout.drawer.open,
      run: (ctx) => {
        const v = ctx.get().view
        if (v.layout.drawer.open) v.closeDrawer()
        else v.openDrawer(isDrawerTabAvailable(v.layout.drawer.tab) ? v.layout.drawer.tab : 'problems')
      },
    },
    {
      id: 'app.home',
      title: 'Home',
      category: 'File',
      scope: 'global',
      keys: {},
      description: 'Your world is autosaved in this browser, so going Home never loses work.',
      keywords: ['start screen', 'recent worlds'],
      enabled: inEditor,
      run: (ctx) => {
        const s = ctx.get()
        s.editor.settleFloat()
        if (ctx.get().playtest.status !== 'idle') return false
        ctx.get().view.closePalette()
        ctx.get().view.setScreen('home')
      },
    },
    {
      id: 'settings.expertMode',
      title: 'Expert mode',
      category: 'Settings',
      scope: 'global',
      keys: {},
      keywords: ['experience', 'basic', 'advanced'],
      description: 'Shows raw fields, rule IDs, stat numbers and unsafe elements.',
      checked: (ctx) => ctx.get().prefs.experience === 'expert',
      run: (ctx) => {
        const p = ctx.get().prefs
        p.set('experience', p.experience === 'expert' ? 'basic' : 'expert')
      },
    },
  ]

  for (const d of DRAWER_TABS) {
    cmds.push({
      id: `view.drawer.${d.tab}`,
      title: `Bottom drawer: ${d.title}`,
      category: 'View',
      scope: 'global',
      keys: {},
      keywords: ['bottom drawer', d.title.toLowerCase()],
      enabled: (ctx) => inEditor(ctx) && isDrawerTabAvailable(d.tab),
      checked: (ctx) => {
        const dr = ctx.get().view.layout.drawer
        return dr.open && dr.tab === d.tab
      },
      run: (ctx) => {
        const v = ctx.get().view
        const dr = v.layout.drawer
        if (dr.open && dr.tab === d.tab) v.closeDrawer()
        else v.openDrawer(d.tab)
      },
    })
  }

  for (const p of KEYMAP_PRESETS) {
    cmds.push({
      id: `settings.keymap.${p.id}`,
      title: `Keymap: ${p.label}`,
      category: 'Settings',
      scope: 'global',
      keys: {},
      keywords: ['preset', 'keyboard', p.label.toLowerCase()],
      description: p.description,
      checked: (ctx) => ctx.get().prefs.keymap === p.id,
      run: (ctx) => ctx.get().prefs.set('keymap', p.id as KeymapPreset),
    })
  }

  // Every Settings section is reachable from the palette; keywords name the settings inside (§21 "searchable").
  for (const s of SETTINGS_SECTIONS) {
    cmds.push({
      id: `settings.open.${s.id}`,
      title: `Settings: ${s.title}…`,
      category: 'Settings',
      scope: 'global',
      keys: {},
      keywords: s.keywords,
      run: (ctx) => openSettings(ctx, s.id),
    })
  }

  for (const t of SETTING_TOGGLES) {
    cmds.push({
      id: `settings.${t.key}`,
      title: t.title,
      category: 'Settings',
      scope: 'global',
      keys: {},
      checked: (ctx) => ctx.get().prefs[t.key],
      run: (ctx) => {
        const p = ctx.get().prefs
        p.set(t.key, !p[t.key])
      },
    })
  }

  return cmds
}

export function registerCommands(registry: CommandRegistry): void {
  registry.registerAll(shellCommands())
}
