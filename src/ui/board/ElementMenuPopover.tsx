/**
 * ElementMenuPopover (UI-SPEC §7.10, §9.2): ZZT's F1 Items / F2 Creatures /
 * F3 Terrain menus. 240 px, 24 px rows (keycap · glyph · name), header
 * "F2 · Creatures", ZZT's group headers, footer "More…" (palette tab).
 *
 * Focus stays on the board (a key layer sees keys first): a listed letter
 * (case-insensitive) chooses — placed at the cursor and made the brush in
 * keyboard modality or the ZZT preset, only made the brush in mouse
 * modality; Z in F1 moves the player; F1/F2/F3 switch menus in place; F4
 * closes and toggles Text mode; arrows + Enter and clicks work; an unlisted
 * key shakes the popover; Esc closes.
 *
 * Opened by `openElementMenu(category)` (src/ui/board), which the
 * menu.items / menu.creatures / menu.terrain commands call.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore as useVanillaStore } from 'zustand'
import { CATEGORY_CREATURE, CATEGORY_ITEM, CATEGORY_TERRAIN, E } from '../../core/elements'
import type { KeyEventLike } from '../../state/commands'
import { useCommandRegistry } from '../../state/commands'
import { defaultStatTemplate, deriveBrushColour } from '../../state/slices/editor'
import { appStore, useStore } from '../../state/store'
import { useKeyLayer } from '../input'
import type { KeyLayer } from '../input'
import { Glyph, Kbd, Popover } from '../primitives'
import type { AnchorProp, VirtualAnchor } from '../primitives'
import type { PaletteCategory } from '../palette/catalog'
import { paletteStore } from '../palette/paletteStore'
import { revealLeftDock } from '../shell/dockAccess'
import { boardUiStore } from './boardUiStore'
import { MENU_INFO, categoryForFunctionKey, elementMenuEntries, entryForKey, previewGlyph } from './elementMenu'
import type { ElementMenuEntry, MenuCategory } from './elementMenu'
import { movePlayerTo, plotBrushAtCursor } from './placement'
import styles from './BoardViewport.module.css'

/** Choose an element from an F-menu (§9.2). `place` = keyboard modality or the ZZT preset. */
export function chooseMenuElement(entry: ElementMenuEntry, place: boolean): void {
  const get = appStore.getState
  if (entry.element === E.PLAYER && place) {
    const c = get().editor.cursor
    movePlayerTo(get, c.x, c.y)
    return
  }
  get().editor.setElement(entry.element, 'menu')
  if (place) plotBrushAtCursor(get)
}

/** The palette tab holding each F-menu's elements, including the non-standard ones (§9.2 "More…"). */
export const PALETTE_CATEGORY_FOR_MENU: Readonly<Record<MenuCategory, PaletteCategory>> = Object.freeze({
  [CATEGORY_ITEM]: 'items',
  [CATEGORY_CREATURE]: 'creatures',
  [CATEGORY_TERRAIN]: 'terrain',
})

/** Frames "More…" waits for the element list to mount (the left flyout opens a frame or two later). */
const PALETTE_FOCUS_FRAMES = 6

/**
 * F-menu footer "More…": open the Elements tab of the left dock on the
 * menu's own category (clearing a search that would hide it) and move focus
 * to the element list once it has rendered. The dock is revealed like the
 * brush chip, Shift+B and '/' do (ux-3, r5-8): un-collapsed, out of Focus
 * mode, and as the shell's left flyout below 1280 px or while the Code
 * panel squeezes the canvas.
 */
export function openPaletteCategory(category: MenuCategory): void {
  const ps = paletteStore.getState()
  ps.setQuery('')
  ps.setCategory(PALETTE_CATEGORY_FOR_MENU[category])
  const get = appStore.getState
  if (get().view.layout.leftTab !== 'elements') get().view.setLayout({ leftTab: 'elements' })
  revealLeftDock(get)
  if (typeof document === 'undefined' || typeof requestAnimationFrame !== 'function') return
  let frames = 0
  const focusList = (): void => {
    const list = document.querySelector<HTMLElement>('[data-region="leftDock"] [role="listbox"]')
    if (list) list.focus()
    else if (++frames < PALETTE_FOCUS_FRAMES) requestAnimationFrame(focusList)
  }
  requestAnimationFrame(focusList)
}

function isEditableTarget(ev: KeyEventLike): boolean {
  const t = (ev as { target?: EventTarget | null }).target
  if (!t || typeof Element === 'undefined' || !(t instanceof Element)) return false
  return t.closest('input, textarea, select, [contenteditable="true"], .cm-editor') !== null
}

function cursorAnchor(): VirtualAnchor | null {
  const g = boardUiStore.getState().geometry
  if (!g) return null
  const c = appStore.getState().editor.cursor
  const x = g.boardClientX + (c.x - 1) * g.cellW
  const y = g.boardClientY + (c.y - 1) * g.cellH
  return { getBoundingClientRect: () => ({ x, y, width: g.cellW, height: g.cellH }) }
}

function paletteAnchor(): AnchorProp {
  if (typeof document === 'undefined') return null
  return document.querySelector('[data-palette-tabs]') ?? document.querySelector('[data-region="leftDock"]') ?? cursorAnchor()
}

export function ElementMenuPopover() {
  const registry = useCommandRegistry()
  const menu = useVanillaStore(boardUiStore, (s) => s.elementMenu)
  const choice = useStore((s) => s.editor.choice)
  const zztColours = useStore((s) => s.editor.zztColours)
  const templates = useStore((s) => s.doc.meta.elementTemplates)
  const [category, setCategory] = useState<MenuCategory | null>(null)
  const [active, setActiveState] = useState(0)
  const activeRef = useRef(0)
  const setActive = (v: number | ((a: number) => number)): void => {
    activeRef.current = typeof v === 'function' ? v(activeRef.current) : v
    setActiveState(activeRef.current)
  }
  const [shake, setShake] = useState(0)
  const [anchor, setAnchor] = useState<{ a: AnchorProp; keyboard: boolean } | null>(null)

  useEffect(() => {
    if (!menu) {
      setCategory(null)
      return
    }
    const s = appStore.getState()
    const keyboard = s.editor.modality === 'keyboard' || s.prefs.keymap === 'zzt'
    setCategory(menu.category)
    setActive(0)
    setAnchor({ a: keyboard ? cursorAnchor() : paletteAnchor(), keyboard })
  }, [menu])

  const entries = useMemo(() => (category ? elementMenuEntries(category) : []), [category])
  const glyphs = useMemo(
    () =>
      entries.map((e) => {
        const colour = deriveBrushColour(e.element, choice, zztColours)
        return previewGlyph(e.element, colour, defaultStatTemplate(e.element, { elementTemplates: templates }))
      }),
    [entries, choice, zztColours, templates],
  )

  const open = menu !== null && category !== null
  const close = (): void => boardUiStore.getState().closeElementMenu()

  const choose = (entry: ElementMenuEntry): void => {
    const s = appStore.getState()
    const place = s.editor.modality === 'keyboard' || s.prefs.keymap === 'zzt'
    close()
    chooseMenuElement(entry, place)
  }

  const layer = useMemo<KeyLayer | null>(() => {
    if (!open) return null
    return {
      id: 'board.elementMenu',
      scope: 'popover',
      close: () => boardUiStore.getState().closeElementMenu(),
      onKeyDown(ev) {
        if (isEditableTarget(ev)) return false
        if (ev.key === 'Escape') {
          close()
          return true
        }
        const cat = categoryForFunctionKey(ev.key)
        if (cat && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.shiftKey) {
          setCategory(cat)
          setActive(0)
          return true
        }
        if (ev.key === 'F4' && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
          close()
          if (!(registry.has('draw.textMode') && registry.run('draw.textMode', { source: 'key' }))) {
            const e = appStore.getState().editor
            e.setMode(e.mode === 'text' ? 'normal' : 'text')
          }
          return true
        }
        if (ev.ctrlKey || ev.altKey || ev.metaKey) return false
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
          const n = entries.length
          setActive((a) => (n === 0 ? 0 : (a + (ev.key === 'ArrowDown' ? 1 : -1) + n) % n))
          return true
        }
        if (ev.key === 'Home' || ev.key === 'End') {
          setActive(ev.key === 'Home' ? 0 : Math.max(0, entries.length - 1))
          return true
        }
        if (ev.key === 'Enter') {
          const e = entries[activeRef.current]
          if (e) choose(e)
          return true
        }
        if (ev.key === 'Tab') return false
        const entry = entryForKey(entries, ev.key)
        if (entry) {
          choose(entry)
          return true
        }
        if (ev.key.length === 1 || /^F\d+$/.test(ev.key)) {
          setShake((k) => k + 1)
          return true
        }
        return false
      },
    }
    // choose/close/setActive read live state; the layer changes with the menu's entries.
  }, [open, entries, registry])
  useKeyLayer(layer)

  const info = category ? MENU_INFO[category] : null
  const activeEntry = entries[active]
  return (
    <Popover
      open={open}
      onClose={close}
      anchor={anchor?.a ?? null}
      placement={anchor?.keyboard ? 'right' : 'right-start'}
      offset={12}
      width={240}
      title={info ? `${info.key} · ${info.title}` : undefined}
      autoFocus={false}
      returnFocus={false}
      closeOnFocusOut={false}
      padded={false}
      className={shake ? styles[`shake${shake % 2}`] : undefined}
    >
      <div role="listbox" aria-label={info ? `${info.title} menu` : 'Element menu'} aria-activedescendant={activeEntry ? `fmenu-${activeEntry.element}` : undefined} className={styles.fmenuList} data-testid="ElementMenu">
        {entries.map((e, i) => (
          <div key={e.element}>
            {e.header && <div className={styles.fmenuHeader}>{e.header}</div>}
            <div
              id={`fmenu-${e.element}`}
              role="option"
              aria-selected={i === active}
              className={`${styles.fmenuRow} ${i === active ? styles.fmenuActive : ''}`}
              onPointerEnter={() => setActive(i)}
              onClick={() => choose(e)}
              data-element={e.element}
            >
              <Kbd keys={[e.key]} />
              <span className={styles.fmenuGlyph}>
                <Glyph char={glyphs[i]?.char ?? 32} attr={glyphs[i]?.attr ?? 0x0f} scale={1} />
              </span>
              <span className={styles.fmenuName}>{e.name}</span>
            </div>
          </div>
        ))}
      </div>
      <button
        type="button"
        className={styles.fmenuFooter}
        onClick={() => {
          close()
          if (category) openPaletteCategory(category)
        }}
      >
        More… (opens the palette tab)
      </button>
      <div className="zgc-sr-only" role="status">
        {info ? `${info.title} menu. ${entries.map((e) => `${e.key} ${e.name}`).join(', ')}.` : ''}
      </div>
    </Popover>
  )
}
