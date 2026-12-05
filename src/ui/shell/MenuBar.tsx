/**
 * MenuBar (UI-SPEC §2.4 item 2): File · Edit · View · Board · World · Help,
 * built from the CommandRegistry when a menu opens (menus.ts). WAI-ARIA
 * menubar: ←/→ move between menus (also while one is open), ↓ / Enter /
 * Space open the focused menu, ↑ opens it at its last item; hovering another
 * title while a menu is open switches to it. Below 1366 px the bar collapses
 * into one "Menu" button with a submenu per menu (§2.2).
 */

import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useCommandRegistry } from '../../state/commands'
import { appStore, useStore } from '../../state/store'
import { useRegistryVersion, useRunCommand } from '../input/useCommand'
import { Menu, MenuButton } from '../primitives'
import type { MenuEntry } from '../primitives'
import { MenuIcon } from './icons'
import { MENUS, buildMenu, buildMenus, menusOnScreen } from './menus'
import type { BuildMenuEnv } from './menus'
import styles from './MenuBar.module.css'

function useMenuEnv(): (state: ReturnType<typeof appStore.getState>) => BuildMenuEnv {
  const registry = useCommandRegistry()
  const run = useRunCommand()
  return (state) => ({ registry, state, preset: state.prefs.keymap, run: (id, args) => run(id, args, 'menu') })
}

/**
 * Which top-level menus have at least one registered command (registration
 * changes rarely); on Home only File and Help (§15.1: no world is open).
 */
function useVisibleMenus(): readonly (typeof MENUS)[number][] {
  const registry = useCommandRegistry()
  const version = useRegistryVersion()
  const screen = useStore((s) => s.view.screen)
  return useMemo(() => {
    const hasAny = (nodes: (typeof MENUS)[number]['items']): boolean =>
      nodes.some((n) => ('cmd' in n ? registry.has(n.cmd) : 'submenu' in n ? hasAny(n.items) : 'dynamic' in n ? n.dynamic === 'overlays' || registry.has('file.openRecent') : false))
    return menusOnScreen(screen, MENUS).filter((m) => hasAny(m.items))
    // version: re-evaluate when commands are (un)registered.
  }, [registry, version, screen])
}

export interface MenuBarProps {
  /** Collapse into one "Menu" button (< 1366 px). */
  readonly collapsed?: boolean
}

export function MenuBar({ collapsed }: MenuBarProps) {
  return collapsed ? <CollapsedMenu /> : <FullMenuBar />
}

function FullMenuBar() {
  const menus = useVisibleMenus()
  const envFor = useMenuEnv()
  const [open, setOpen] = useState<{ id: string; focus: 'first' | 'last' | 'none'; key: number } | null>(null)
  const [tabStop, setTabStop] = useState(0)
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  // While a menu is open, rebuild it on every state change so checks and enabled states stay live.
  const live = useStore((s) => (open ? s : null))
  const items: MenuEntry[] = useMemo(() => {
    if (!open) return []
    const built = buildMenu(envFor(live ?? appStore.getState()), open.id)
    return built.length > 0 ? built : [{ type: 'label', id: 'empty', label: 'Nothing available right now' }]
    // envFor is recreated each render but only reads stable values.
  }, [open, live])

  const openAt = (index: number, focus: 'first' | 'last' | 'none') => {
    const m = menus[index]
    if (!m) return
    setTabStop(index)
    setOpen((o) => ({ id: m.id, focus, key: (o?.key ?? 0) + 1 }))
  }

  const move = (from: number, dir: 1 | -1): number => (from + dir + menus.length) % menus.length

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowLeft': {
        e.preventDefault()
        const next = move(index, e.key === 'ArrowRight' ? 1 : -1)
        setTabStop(next)
        refs.current[next]?.focus()
        return
      }
      case 'ArrowDown':
      case 'Enter':
      case ' ':
        e.preventDefault()
        openAt(index, 'first')
        return
      case 'ArrowUp':
        e.preventDefault()
        openAt(index, 'last')
        return
      case 'Home':
      case 'End': {
        e.preventDefault()
        const next = e.key === 'Home' ? 0 : menus.length - 1
        setTabStop(next)
        refs.current[next]?.focus()
        return
      }
      default:
    }
  }

  const openIndex = open ? menus.findIndex((m) => m.id === open.id) : -1

  return (
    <div role="menubar" aria-label="Main menu" className={styles.bar}>
      {menus.map((m, i) => (
        <button
          key={m.id}
          ref={(el) => {
            refs.current[i] = el
          }}
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={openIndex === i}
          tabIndex={i === tabStop ? 0 : -1}
          className={styles.title}
          data-open={openIndex === i || undefined}
          onClick={() => (openIndex === i ? setOpen(null) : openAt(i, 'none'))}
          onKeyDown={(e) => onKeyDown(e, i)}
          onPointerEnter={() => {
            if (open && openIndex !== i) openAt(i, 'none')
          }}
          onFocus={() => setTabStop(i)}
        >
          {m.label}
        </button>
      ))}
      {open && openIndex >= 0 && (
        <Menu
          key={open.id}
          open
          anchor={refs.current[openIndex] ?? null}
          items={items}
          initialFocus={open.focus}
          focusKey={open.key}
          aria-label={menus[openIndex].label}
          onNavigateOut={(dir) => openAt(move(openIndex, dir === 'right' ? 1 : -1), 'first')}
          onClose={(reason) => {
            setOpen(null)
            if (reason === 'escape' || reason === 'tab') refs.current[openIndex]?.focus()
          }}
        />
      )}
    </div>
  )
}

function CollapsedMenu() {
  const envFor = useMenuEnv()
  const [open, setOpen] = useState(false)
  const live = useStore((s) => (open ? s : null))
  const items: MenuEntry[] = useMemo(() => {
    if (!open) return []
    return buildMenus(envFor(live ?? appStore.getState())).map((m) => ({ id: `menu-${m.id}`, label: m.label, submenu: m.items }))
  }, [open, live])
  return (
    <div className={styles.collapsed}>
      <MenuButton label="Menu" icon={<MenuIcon />} items={items} open={open} onOpenChange={setOpen} minWidth={200} />
    </div>
  )
}
