/**
 * Command palette (UI-SPEC §16.2): 600 w at 15vh, 44 h input, 36 h rows
 * (icon, title, category, keycaps), ≤ 10 visible; empty input lists the 8
 * most recent commands. Prefixes switch modes: > commands, # boards,
 * @ objects, : labels, ! problems, ? help, =x,y go to cell, / elements.
 * Ctrl+P opens the go-to mode (boards + @objects + :labels), Ctrl+G the
 * go-to-cell mode. Every command comes from the CommandRegistry.
 *
 * Opened by view.openPalette (view.paletteOpen / paletteQuery); Esc, a
 * click outside or running an item closes it.
 */

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useCommandRegistry } from '../../state/commands'
import { appStore, useStore } from '../../state/store'
import { getElement } from '../../core/elements'
import { Glyph, Portal } from '../primitives'
import { CheckIcon, CommandIcon, CrosshairIcon, HelpIcon, LayersIcon, LocateIcon, SearchIcon, SettingsIcon, WarningIcon, BookIcon } from './icons'
import { KeyChords } from './KeyChord'
import { renderTile } from './glyphs'
import { MODE_HINTS, emptyMessage, paletteItems, parseQuery } from './palette'
import type { PaletteIcon, PaletteItem, PaletteMode } from './palette'
import { shellStore, useShell } from './shellStore'
import { isChunkLoadError, showChunkErrorToast } from './chunkErrors'
import { loadHelpSearch, useHelpSearchReady } from './helpSearch'
import styles from './CommandPalette.module.css'

// ---------------------------------------------------------------------------
// Recent commands (persisted per browser)
// ---------------------------------------------------------------------------

const RECENT_KEY = 'zgc.palette.recent'
const RECENT_MAX = 20
let recentCache: string[] | null = null

function storage(): Storage | null {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null
  } catch {
    return null
  }
}

export function recentCommands(): readonly string[] {
  if (recentCache) return recentCache
  try {
    const raw = storage()?.getItem(RECENT_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    recentCache = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : []
  } catch {
    recentCache = []
  }
  return recentCache
}

export function pushRecentCommand(id: string): void {
  recentCache = [id, ...recentCommands().filter((x) => x !== id)].slice(0, RECENT_MAX)
  try {
    storage()?.setItem(RECENT_KEY, JSON.stringify(recentCache))
  } catch {
    // Storage unavailable: recents last for this session.
  }
}

// ---------------------------------------------------------------------------

const MODE_LABELS: Readonly<Record<PaletteMode, string | null>> = {
  commands: null,
  goto: 'Go to',
  boards: 'Boards',
  objects: 'Objects',
  labels: 'Labels',
  problems: 'Problems',
  help: 'Help',
  cell: 'Cell',
  elements: 'Elements',
}

function ItemIcon({ item }: { item: PaletteItem }) {
  if (item.icon === 'element' && item.element !== undefined) {
    const def = getElement(item.element)
    const colour = def.color >= 0xf0 ? 0x0f : def.color
    const { char, attr } = renderTile(item.element, item.element >= 47 && item.element <= 53 ? 65 : colour)
    return <Glyph char={char} attr={attr} />
  }
  const icons: Record<PaletteIcon, typeof CommandIcon> = {
    command: CommandIcon,
    board: LayersIcon,
    object: LocateIcon,
    label: BookIcon,
    problem: WarningIcon,
    cell: CrosshairIcon,
    element: CommandIcon,
    help: HelpIcon,
    setting: SettingsIcon,
  }
  const Icon = icons[item.icon]
  return <Icon size={16} aria-hidden="true" />
}

export function CommandPalette() {
  const open = useStore((s) => s.view.paletteOpen)
  const query = useStore((s) => s.view.paletteQuery)
  const base = useShell((s) => s.paletteMode)
  // Back to the command mode once closed (Ctrl+K after Ctrl+P starts fresh).
  useEffect(() => {
    if (!open && shellStore.getState().paletteMode !== 'commands') shellStore.getState().setPaletteMode('commands')
  }, [open])
  if (!open) return null
  return (
    <Portal>
      <PaletteSurface key={`${base}|${query}`} initial={query} base={base} />
    </Portal>
  )
}

function PaletteSurface({ initial, base }: { initial: string; base: 'commands' | 'goto' }) {
  const registry = useCommandRegistry()
  const [text, setText] = useState(initial)
  const [active, setActive] = useState(0)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLUListElement | null>(null)
  const returnTo = useRef<Element | null>(null)
  const listId = useId()
  const preset = useStore((s) => s.prefs.keymap)
  // Sources read the live state; rebuild when the world, board or problems change.
  const world = useStore((s) => s.doc.world)
  const boardIndex = useStore((s) => s.editor.boardIndex)
  const validationRev = useStore((s) => s.validation.rev)
  const screen = useStore((s) => s.view.screen)

  // '?' help topics arrive with the help search chunk (q-2): start loading it with the palette, re-list when it lands.
  const helpReady = useHelpSearchReady()
  useEffect(() => {
    // Without it '?' lists only the Help commands: say why and offer Reload (r4-1).
    void loadHelpSearch().catch((error: unknown) => {
      if (isChunkLoadError(error)) showChunkErrorToast(appStore)
    })
  }, [])
  const { mode, items } = useMemo(
    () => paletteItems({ registry, state: appStore.getState(), preset, recent: recentCommands() }, text, base),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- helpReady: re-list when the help search loads
    [registry, text, base, preset, world, boardIndex, validationRev, helpReady, screen],
  )
  const term = parseQuery(text, base).term

  useLayoutEffect(() => {
    returnTo.current = document.activeElement
    const input = inputRef.current
    if (input) {
      input.focus({ preventScroll: true })
      const end = input.value.length
      input.setSelectionRange(end, end)
    }
    return () => {
      const back = returnTo.current
      const now = document.activeElement
      if (back instanceof HTMLElement && back.isConnected && (!now || now === document.body || rootRef.current?.contains(now))) back.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => setActive(0), [text])
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-row="${active}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [active])

  // Close on a press outside.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && e.target instanceof Node && !rootRef.current.contains(e.target)) appStore.getState().view.closePalette()
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [])

  const execute = (item: PaletteItem | undefined) => {
    if (!item || item.disabled || item.action.type === 'none') return
    const s = appStore.getState()
    s.view.closePalette()
    const a = item.action
    switch (a.type) {
      case 'command':
        pushRecentCommand(a.id)
        registry.run(a.id, { source: 'palette', preset: s.prefs.keymap })
        break
      case 'board':
        s.editor.switchBoard(a.index, { via: 'switcher' })
        break
      case 'locate':
        s.view.locate(a.target)
        break
      case 'element':
        s.editor.setElement(a.id, 'palette')
        break
      case 'help':
        s.view.openHelp(a.topic)
        break
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const n = items.length
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        e.preventDefault()
        if (n > 0) setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + n) % n)
        return
      case 'PageDown':
      case 'PageUp':
        e.preventDefault()
        if (n > 0) setActive((a) => Math.max(0, Math.min(n - 1, a + (e.key === 'PageDown' ? 10 : -10))))
        return
      case 'Enter':
        e.preventDefault()
        execute(items[active])
        return
      case 'Escape':
        e.preventDefault()
        appStore.getState().view.closePalette()
        return
      case 'Backspace':
        // Backspace on an empty go-to/cell query drops back to commands.
        if (text === '' && base === 'goto') {
          e.preventDefault()
          shellStore.getState().setPaletteMode('commands')
        }
        return
      default:
    }
  }

  const modeLabel = MODE_LABELS[mode]
  const empty = items.length === 0 ? emptyMessage(mode, term, screen) : ''

  return (
    <div ref={rootRef} className={styles.palette} data-testid="CommandPalette" data-scope="popover" role="dialog" aria-label="Command palette">
      <div className={styles.inputRow}>
        <SearchIcon size={18} className={styles.searchIcon} aria-hidden="true" />
        {modeLabel && <span className={styles.mode}>{modeLabel}</span>}
        <input
          ref={inputRef}
          className={styles.input}
          value={text}
          placeholder={MODE_HINTS[mode]}
          aria-label={MODE_HINTS[mode]}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={items.length > 0 ? `${listId}-${active}` : undefined}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <ul ref={listRef} id={listId} role="listbox" aria-label="Results" className={styles.list}>
        {items.map((it, i) => (
          <li
            key={it.key}
            id={`${listId}-${i}`}
            data-row={i}
            role="option"
            aria-selected={i === active}
            aria-disabled={it.disabled || undefined}
            className={styles.row}
            data-active={i === active || undefined}
            data-disabled={it.disabled || undefined}
            onPointerMove={() => setActive(i)}
            onClick={() => execute(it)}
          >
            <span className={styles.rowIcon}>
              <ItemIcon item={it} />
            </span>
            <span className={styles.rowTitle}>{it.title}</span>
            {it.checked !== undefined && (
              <span className={styles.state} data-on={it.checked || undefined}>
                {it.checked ? <CheckIcon size={14} aria-label="On" /> : 'Off'}
              </span>
            )}
            {it.detail && <span className={styles.rowDetail}>{it.detail}</span>}
            {it.keys && it.keys.length > 0 && (
              <span className={styles.rowKeys}>
                <KeyChords specs={it.keys} platform={registry.platform} quiet max={1} />
              </span>
            )}
          </li>
        ))}
      </ul>
      {empty && (
        <p className={styles.empty} role="status">
          {empty}
        </p>
      )}
      <p className={styles.footer}>
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> move
        </span>
        <span>
          <kbd>Enter</kbd> run
        </span>
        <span>
          <kbd>#</kbd> boards <kbd>@</kbd> objects <kbd>:</kbd> labels <kbd>=</kbd> cell <kbd>!</kbd> problems <kbd>/</kbd> elements
        </span>
      </p>
    </div>
  )
}
