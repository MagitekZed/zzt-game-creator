/**
 * MenuBar model (UI-SPEC §2.4) and the pure builder that turns it into
 * primitive Menu entries from the CommandRegistry (BUILD-PLAN §5: an ID that
 * is not registered, or not enabled right now, is skipped silently; empty
 * submenus and stray separators disappear with it).
 */

import type { ReactNode } from 'react'
import type { CommandRegistry, KeySpec } from '../../state/commands'
import { formatKeySpec } from '../../state/keymaps'
import type { RootState } from '../../state/store'
import type { KeymapPreset, Screen } from '../../state/types'
import type { MenuEntry, MenuItem } from '../primitives'

/** One menu row: a command (label overrides the command title), a submenu, a separator, or a dynamic list. */
export type MenuNode =
  | { readonly cmd: string; readonly label?: string | ((s: RootState) => string); readonly args?: unknown }
  | { readonly submenu: string; readonly items: readonly MenuNode[] }
  | { readonly sep: true }
  | { readonly dynamic: 'recent' | 'overlays' }

export interface MenuDef {
  readonly id: string
  readonly label: string
  readonly items: readonly MenuNode[]
}

const SEP = { sep: true } as const

/** Overlay toggles in §5.3 order (ids from WP0a: view.overlay.<key>). */
export const OVERLAY_MENU_KEYS = [
  'invisibleAsBlock',
  'statMarkers',
  'statsUnder',
  'colouredEmpties',
  'objectNames',
  'passageDestinations',
  'hidden',
  'problemMarkers',
  'darkPreview',
  'torchLit',
  'blink',
  'animateTicks',
  'grid',
  'rulers',
  'blockedEdges',
  'crosshair',
  'playerStart',
] as const

export const MENUS: readonly MenuDef[] = [
  {
    id: 'file',
    label: 'File',
    items: [
      { cmd: 'file.new', label: 'New world…' },
      { cmd: 'file.open', label: 'Open…' },
      { submenu: 'Open recent', items: [{ dynamic: 'recent' }] },
      SEP,
      { cmd: 'file.save', label: 'Save' },
      { cmd: 'file.exportAs', label: 'Export as…' },
      { cmd: 'file.exportClean', label: 'Export clean copy…' },
      {
        submenu: 'Save mode',
        items: [
          { cmd: 'file.saveModePreserve', label: 'Preserve (untouched bytes stay identical)' },
          { cmd: 'file.saveModeClean', label: 'Clean (canonical; applies tidy-ups)' },
        ],
      },
      SEP,
      { cmd: 'file.importBrd', label: 'Import board (.BRD)…' },
      { cmd: 'file.exportBrd', label: 'Export board (.BRD)…' },
      SEP,
      { cmd: 'file.versionHistory', label: 'Version history…' },
      { cmd: 'file.close', label: 'Close world' },
    ],
  },
  {
    id: 'edit',
    label: 'Edit',
    items: [
      { cmd: 'edit.undo', label: 'Undo' },
      { cmd: 'edit.redo', label: 'Redo' },
      { cmd: 'edit.history', label: 'History' },
      SEP,
      { cmd: 'edit.cut', label: 'Cut' },
      { cmd: 'edit.copy', label: 'Copy' },
      { cmd: 'edit.paste', label: 'Paste' },
      { cmd: 'edit.pasteInPlace', label: 'Paste in place' },
      { cmd: 'edit.duplicate', label: 'Duplicate' },
      { cmd: 'edit.delete', label: 'Delete' },
      SEP,
      { cmd: 'edit.selectAll', label: 'Select all' },
      { cmd: 'edit.selectSimilar', label: 'Select similar' },
      SEP,
      { cmd: 'edit.findOnBoard', label: 'Find on board…' },
      { cmd: 'edit.findInWorld', label: 'Find in world…' },
      SEP,
      { cmd: 'view.commandPalette', label: 'Command palette' },
      { cmd: 'app.settings', label: 'Settings' },
    ],
  },
  {
    id: 'view',
    label: 'View',
    items: [
      {
        submenu: 'Zoom',
        items: [
          { cmd: 'view.zoomIn', label: 'Zoom in' },
          { cmd: 'view.zoomOut', label: 'Zoom out' },
          SEP,
          { cmd: 'view.zoom1x', label: '1×' },
          { cmd: 'view.zoom2x', label: '2×' },
          { cmd: 'view.zoom3x', label: '3×' },
          { cmd: 'view.zoom4x', label: '4×' },
        ],
      },
      { cmd: 'view.zoomFit', label: 'Fit' },
      { cmd: 'view.grid', label: 'Grid' },
      { submenu: 'Overlays', items: [{ dynamic: 'overlays' }] },
      { cmd: 'view.rulers', label: 'Rulers' },
      { cmd: 'view.boardOrMap', label: 'Board / Map' },
      { cmd: 'view.focusMode', label: 'Focus mode' },
      {
        submenu: 'Bottom drawer',
        items: [
          { cmd: 'view.drawer.problems', label: 'Problems' },
          { cmd: 'view.drawer.references', label: 'References' },
          { cmd: 'view.drawer.history', label: 'History' },
          { cmd: 'view.drawer.find', label: 'Find' },
          SEP,
          { cmd: 'view.toggleDrawer', label: 'Show drawer' },
        ],
      },
      { cmd: 'view.hoverCard', label: 'Hover card' },
    ],
  },
  {
    id: 'board',
    label: 'Board',
    items: [
      { cmd: 'board.settings', label: 'Board settings' },
      {
        submenu: 'Add board',
        // Same choices as the Boards tab's "+ Add ▾" (WP7 BoardMenu).
        items: [
          { cmd: 'board.add', label: 'Board with walls' },
          { cmd: 'board.addEmpty', label: 'Empty board' },
          {
            submenu: 'Linked board',
            items: [
              { cmd: 'board.addLinkedNorth', label: 'North' },
              { cmd: 'board.addLinkedSouth', label: 'South' },
              { cmd: 'board.addLinkedWest', label: 'West' },
              { cmd: 'board.addLinkedEast', label: 'East' },
            ],
          },
        ],
      },
      { cmd: 'board.duplicate', label: 'Duplicate board' },
      { cmd: 'board.delete', label: 'Delete board…' },
      { cmd: 'board.clear', label: 'Clear board…' },
      SEP,
      { cmd: 'board.switcher', label: 'Go to board…' },
      { cmd: 'board.prev', label: 'Previous board' },
      { cmd: 'board.next', label: 'Next board' },
      SEP,
      { cmd: 'board.makeExitsTwoWay', label: 'Make all exits two-way' },
      SEP,
      { cmd: 'playtest.board', label: 'Play this board' },
      { cmd: 'playtest.cursor', label: (s) => `Play from cursor (${s.editor.cursor.x}, ${s.editor.cursor.y})` },
    ],
  },
  {
    id: 'world',
    label: 'World',
    items: [
      { cmd: 'world.settings', label: 'World settings…' },
      { cmd: 'world.inventory', label: 'Starting inventory…' },
      { cmd: 'world.flags', label: 'Flags…' },
      SEP,
      { cmd: 'world.validate', label: 'Validate now' },
      { cmd: 'problems.open', label: 'Problems' },
      SEP,
      { cmd: 'playtest.world', label: 'Play world' },
      { cmd: 'playtest.with', label: 'Play with…' },
    ],
  },
  {
    id: 'help',
    label: 'Help',
    items: [
      { cmd: 'help.open', label: 'Help' },
      { cmd: 'help.elements', label: 'Element reference' },
      { cmd: 'help.oopTutorial', label: 'ZZT-OOP tutorial' },
      { cmd: 'help.oopReference', label: 'ZZT-OOP reference' },
      { cmd: 'help.shortcuts', label: 'Keyboard shortcuts' },
      { cmd: 'help.restartTutorial', label: 'Restart tutorial' },
      { cmd: 'help.licences', label: 'Licences & credits' },
    ],
  },
]

/**
 * Home has no world open (UI-SPEC §15.1): only File › New / Open / Open
 * recent and the Help menu apply there. Everything else would act on the
 * hidden, closed world.
 */
export const HOME_MENU_IDS: ReadonlySet<string> = new Set(['file', 'help'])
const HOME_COMMANDS: ReadonlySet<string> = new Set(['file.new', 'file.open', 'file.openRecent'])

/** Whether a menu command applies on a screen. */
export function menuCommandOnScreen(screen: Screen, id: string): boolean {
  if (screen === 'editor') return true
  return HOME_COMMANDS.has(id) || id.startsWith('help.')
}

/** The top-level menus shown on a screen. */
export function menusOnScreen<T extends { readonly id: string }>(screen: Screen, defs: readonly T[]): T[] {
  return screen === 'editor' ? [...defs] : defs.filter((d) => HOME_MENU_IDS.has(d.id))
}

export interface BuildMenuEnv {
  readonly registry: CommandRegistry
  readonly state: RootState
  readonly preset: KeymapPreset
  /** Runs a command picked from a menu. */
  readonly run: (id: string, args?: unknown) => void
  /** Optional icon per command id. */
  readonly icon?: (id: string) => ReactNode | undefined
}

/** The first key of a command for the preset, formatted for a menu ('Ctrl+S', 'O G'). */
export function shortcutLabel(registry: CommandRegistry, id: string, preset: KeymapPreset): string | undefined {
  const specs: readonly KeySpec[] = registry.keysFor(id, preset)
  return specs.length > 0 ? formatKeySpec(specs[0], registry.platform) : undefined
}

function commandItem(env: BuildMenuEnv, id: string, label: string | undefined, args: unknown, key: string): MenuItem | null {
  const { registry } = env
  const cmd = registry.get(id)
  if (!cmd || !menuCommandOnScreen(env.state.view.screen, id)) return null
  const init = { source: 'menu' as const, preset: env.preset, ...(args !== undefined ? { args } : {}) }
  if (!registry.isEnabled(id, init)) return null
  const item: MenuItem = {
    id: key,
    label: label ?? cmd.title,
    onSelect: () => env.run(id, args),
  }
  const shortcut = shortcutLabel(registry, id, env.preset)
  if (shortcut !== undefined) item.shortcut = shortcut
  if (cmd.checked) item.checked = registry.isChecked(id, init)
  const icon = env.icon?.(id)
  if (icon !== undefined) item.icon = icon
  return item
}

/** Drop leading, trailing and doubled separators. */
export function tidySeparators(entries: MenuEntry[]): MenuEntry[] {
  const out: MenuEntry[] = []
  for (const e of entries) {
    if (e.type === 'separator' && (out.length === 0 || out[out.length - 1].type === 'separator')) continue
    out.push(e)
  }
  while (out.length > 0 && out[out.length - 1].type === 'separator') out.pop()
  return out
}

function buildNodes(env: BuildMenuEnv, nodes: readonly MenuNode[], prefix: string): MenuEntry[] {
  const out: MenuEntry[] = []
  nodes.forEach((n, i) => {
    if ('sep' in n) {
      out.push({ type: 'separator', id: `${prefix}-sep-${i}` })
    } else if ('cmd' in n) {
      const label = typeof n.label === 'function' ? n.label(env.state) : n.label
      const item = commandItem(env, n.cmd, label, n.args, n.cmd)
      if (item) out.push(item)
    } else if ('submenu' in n) {
      const sub = tidySeparators(buildNodes(env, n.items, `${prefix}-${i}`))
      if (sub.length > 0) out.push({ id: `${prefix}-sub-${i}`, label: n.submenu, submenu: sub })
    } else if (n.dynamic === 'recent') {
      if (!env.registry.has('file.openRecent')) return
      for (const r of env.state.files.recent.slice(0, 10)) {
        const item = commandItem(env, 'file.openRecent', r.fileName ?? `${r.name}.ZZT`, r.id, `file.openRecent:${r.id}`)
        if (item) out.push(item)
      }
    } else if (n.dynamic === 'overlays') {
      for (const k of OVERLAY_MENU_KEYS) {
        const id = `view.overlay.${k}`
        const cmd = env.registry.get(id)
        if (!cmd) continue
        const item = commandItem(env, id, cmd.title.replace(/^Overlay:\s*/, ''), undefined, id)
        if (item) {
          // Overlays always show their state (Blink: checked while animating).
          item.keepOpen = true
          out.push(item)
        }
      }
    }
  })
  return out
}

/** One built menu. */
export interface BuiltMenu {
  readonly id: string
  readonly label: string
  readonly items: MenuEntry[]
}

/** Build the menus of §2.4 for the current state; menus left empty are dropped. */
export function buildMenus(env: BuildMenuEnv, defs: readonly MenuDef[] = MENUS): BuiltMenu[] {
  const out: BuiltMenu[] = []
  for (const d of menusOnScreen(env.state.view.screen, defs)) {
    const items = tidySeparators(buildNodes(env, d.items, d.id))
    if (items.length > 0) out.push({ id: d.id, label: d.label, items })
  }
  return out
}

/** Build one menu by id (the MenuBar builds a menu when it opens). */
export function buildMenu(env: BuildMenuEnv, id: string): MenuEntry[] {
  const d = menusOnScreen(env.state.view.screen, MENUS).find((m) => m.id === id)
  return d ? tidySeparators(buildNodes(env, d.items, d.id)) : []
}
