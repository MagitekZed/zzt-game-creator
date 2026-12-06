/**
 * ElementPalette (UI-SPEC §9.1): the Elements tab of the LeftDock.
 *
 * - Search ("Search elements  /"): names, ZZT names, ZZT-OOP kind words and
 *   synonyms; ↓ moves into the list, Enter chooses the first match. The
 *   list/grid view toggle sits at the end of the search row.
 * - Category tabs ★ · Items · Creatures · Terrain · Text · All (←/→ switch
 *   while the list has focus); they have the whole row and wrap onto a
 *   second line rather than scroll or clip in a narrow dock or at 125 %.
 * - Rows (listbox, 32 h): glyph box, name, S badge (uses a stat), NS / Trick /
 *   Unsafe badges, ZZT shortcut keycap, ☆ favourite on hover.
 * - Group headers are ZZT's CategoryName strings; "Not in ZZT's editor (n)"
 *   is a collapsed disclosure per category; Unsafe rows are Expert only and
 *   need a confirmation.
 * - Click = set brush · double-click = set and place at the keyboard cursor ·
 *   Enter = set · Shift+Enter = set and place · shortcut letter jumps to its
 *   row · * toggles favourite · drag onto the canvas places at the drop cell
 *   (dataTransfer 'application/x-zgc-element') · Player row arms a one-shot
 *   "move player" pointer.
 * - ★ tab: favourites (drag or Alt+↑/↓ to reorder, Del removes) then Recent.
 * - Element card after 500 ms hover (or keyboard rest) with plain facts.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react'
import { E, isTextElement } from '../../core/elements'
import { appStore, useStoreShallow } from '../../state/store'
import { deriveBrushColour, textElementForFg } from '../../state/slices/editor'
import type { ChoiceColour } from '../../state/types'
import { Badge, Button, EmptyState, Glyph, IconButton, Input, Kbd, Popover, Segmented, cx } from '../primitives'
import { SearchIcon, StarIcon, CloseIcon, ChevronRightIcon, ChevronDownIcon, GridIcon } from '../icons'
import { pushKeyLayer } from '../input'
import type { PaletteCategory, PaletteEntry, PaletteGroup } from './catalog'
import {
  CATEGORY_FKEYS,
  CATEGORY_LABELS,
  CATEGORY_TOOLTIPS,
  NON_STANDARD_GROUP,
  PALETTE_CATEGORIES,
  SEARCH_SUGGESTIONS,
  elementFacts,
  isUnsafeElement,
  paletteGroups,
  unsafeConfirmText,
} from './catalog'
import { TEXT_STYLES, hexByte } from './colour'
import { CP437PickerPopover } from './CP437Picker'
import { elementGlyphChar } from './glyphs'
import { gridStep } from './gridNav'
import { useFirstKey, useIsExpert } from './hooks'
import { paletteStore, usePaletteStore } from './paletteStore'
import {
  ELEMENT_DRAG_TYPE,
  armMovePlayer,
  chooseAndPlace,
  chooseElement,
  moveFavourite,
  movePlayerAt,
  toggleFavourite,
} from './placement'
import styles from './ElementPalette.module.css'

const FAVOURITE_DRAG_TYPE = 'application/x-zgc-favourite'
const CARD_DELAY_MS = 500
const BADGE_NAMES = { ns: 'non-standard', trick: 'trick', unsafe: 'unsafe' } as const

const get = (): ReturnType<typeof appStore.getState> => appStore.getState()

/** Choose a row (click / Enter): Player arms the move-player pointer; Unsafe asks first. */
function chooseEntry(entry: PaletteEntry, place: boolean, confirm: (entry: PaletteEntry, place: boolean) => void): void {
  if (isUnsafeElement(entry.element)) {
    confirm(entry, place)
    return
  }
  if (entry.element === E.PLAYER) {
    // Double-click / Shift+Enter: move the player to the keyboard cursor (brush unchanged).
    if (place) movePlayerAt(get)
    else armMovePlayer(appStore, { pushLayer: (close) => pushKeyLayer({ id: 'palette.movePlayer', close }) })
    return
  }
  if (place) chooseAndPlace(get, entry.element)
  else chooseElement(get, entry.element)
}

/** The derived glyph attribute for a row (§9.1: default glyph in its derived placement colour). */
function rowAttr(element: number, choice: ChoiceColour, zzt: boolean): number {
  if (isTextElement(element)) return TEXT_STYLES[element - TEXT_STYLES[0].element].attr
  return deriveBrushColour(element, choice, zzt)
}

interface RowProps {
  entry: PaletteEntry
  id: string
  selected: boolean
  active: boolean
  favourite: boolean
  choice: ChoiceColour
  zzt: boolean
  reorderable: boolean
  /** Grid view tile (36×44) instead of a row. */
  grid: boolean
  onActivate: (el: HTMLElement) => void
  onChoose: (place: boolean, el: HTMLElement) => void
  onHover: (el: HTMLElement | null) => void
  onToggleFavourite: () => void
  onReorderDrop: (element: number) => void
}

function ElementRow({ entry, id, selected, active, favourite, choice, zzt, reorderable, grid, onActivate, onChoose, onHover, onToggleFavourite, onReorderDrop }: RowProps) {
  const attr = rowAttr(entry.element, choice, zzt)
  const text = isTextElement(entry.element)
  const empty = entry.element === E.EMPTY
  const ariaLabel = [
    entry.label,
    entry.usesStat ? 'uses a stat' : '',
    entry.badge ? BADGE_NAMES[entry.badge] : '',
    entry.shortcut ? `shortcut ${entry.shortcut}` : '',
    favourite ? 'favourite' : '',
  ]
    .filter(Boolean)
    .join(', ')
  const onDragStart = (e: DragEvent<HTMLDivElement>): void => {
    onHover(null)
    e.dataTransfer.setData(ELEMENT_DRAG_TYPE, String(entry.element))
    e.dataTransfer.setData('text/plain', entry.label)
    if (reorderable) e.dataTransfer.setData(FAVOURITE_DRAG_TYPE, String(entry.element))
    e.dataTransfer.effectAllowed = reorderable ? 'copyMove' : 'copy'
  }
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      aria-label={ariaLabel}
      data-element={entry.element}
      className={cx(grid ? styles.tile : styles.row, selected && styles.selected, active && styles.active)}
      draggable
      onDragStart={onDragStart}
      onDragOver={(e) => {
        if (reorderable && Array.from(e.dataTransfer.types).includes(FAVOURITE_DRAG_TYPE)) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
        }
      }}
      onDrop={(e) => {
        const dragged = Number.parseInt(e.dataTransfer.getData(FAVOURITE_DRAG_TYPE), 10)
        if (reorderable && Number.isInteger(dragged)) {
          e.preventDefault()
          onReorderDrop(dragged)
        }
      }}
      onPointerDown={(e) => onActivate(e.currentTarget)}
      onClick={(e) => onChoose(false, e.currentTarget)}
      onDoubleClick={(e) => onChoose(true, e.currentTarget)}
      onPointerEnter={(e) => onHover(e.currentTarget)}
      onPointerLeave={() => onHover(null)}
    >
      <span className={cx(styles.glyphBox, empty && styles.emptyBox)} aria-hidden="true">
        {text ? (
          <>
            <Glyph char={65} attr={attr} scale={1} />
            <Glyph char={97} attr={attr} scale={1} />
          </>
        ) : empty ? null : (
          <Glyph char={elementGlyphChar(entry.element)} attr={attr} scale={2} />
        )}
      </span>
      {grid ? (
        <>
          {entry.usesStat && <span className={styles.tileStat} aria-hidden="true" title="Active tile: uses 1 of the board's 150 stat slots" />}
          {entry.badge && <span className={cx(styles.tileBadge, styles[`tileBadge_${entry.badge}`])} aria-hidden="true" title={entry.note} />}
          <span className={styles.tileKey} aria-hidden="true">
            {entry.shortcut}
          </span>
        </>
      ) : (
        <>
          <span className={styles.label}>{entry.label}</span>
          {entry.usesStat && <Badge preset="stat" title="Active tile: uses 1 of the board's 150 stat slots" aria-hidden="true" />}
          {entry.badge && <Badge preset={entry.badge} title={entry.note} aria-hidden="true" />}
          <span className={styles.spacer} />
        </>
      )}
      <span
        className={cx(styles.fav, grid && styles.tileFav, favourite && styles.favOn)}
        aria-hidden="true"
        title={favourite ? 'Remove from favourites (*)' : 'Add to favourites (*)'}
        onClick={(e) => {
          e.stopPropagation()
          onToggleFavourite()
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <StarIcon size={grid ? 10 : 14} fill={favourite ? 'currentColor' : 'none'} />
      </span>
      {!grid && entry.shortcut && (
        <Kbd quiet className={styles.key} aria-hidden="true">
          {entry.shortcut}
        </Kbd>
      )}
    </div>
  )
}

interface ListProps {
  label: string
  groups: readonly PaletteGroup[]
  /** Rows of the ★ Favourites group can be reordered. */
  favouritesGroupId?: string
  onCategoryStep: (dir: 1 | -1) => void
  onConfirmUnsafe: (entry: PaletteEntry, place: boolean, anchor: HTMLElement) => void
  onCard: (entry: PaletteEntry | null, anchor: HTMLElement | null, delay: number) => void
  listRef?: (el: HTMLDivElement | null) => void
  onLeaveTop?: () => void
  /** Grid view: 6-column tiles; ←/→ move between tiles, ↑/↓ by a row (category tabs stay on the tab strip). */
  grid?: boolean
}

interface FlatRow {
  key: string
  entry: PaletteEntry
  groupId: string
}

function ElementList({ label, groups, favouritesGroupId, onCategoryStep, onConfirmUnsafe, onCard, listRef, onLeaveTop, grid = false }: ListProps) {
  const base = useId().replace(/:/g, '')
  const { choice, zzt, brushElement, favourites } = useStoreShallow((s) => ({
    choice: s.editor.choice,
    zzt: s.editor.zztColours,
    brushElement: s.editor.brush.element,
    favourites: s.doc.meta.favourites,
  }))
  const rows: FlatRow[] = useMemo(() => groups.flatMap((g) => g.entries.map((entry) => ({ key: `${g.id}-${entry.element}`, entry, groupId: g.id }))), [groups])
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const rowId = (key: string): string => `${base}-${key}`
  const activeIndex = rows.findIndex((r) => r.key === activeKey)

  useEffect(() => {
    if (activeKey !== null && activeIndex < 0) setActiveKey(null)
  }, [activeKey, activeIndex])

  const scrollTo = (key: string): void => {
    if (typeof document === 'undefined') return
    document.getElementById(rowId(key))?.scrollIntoView?.({ block: 'nearest' })
  }

  const activate = (i: number, fromKeyboard: boolean): void => {
    const r = rows[i]
    if (!r) return
    setActiveKey(r.key)
    scrollTo(r.key)
    if (fromKeyboard) {
      const el = typeof document !== 'undefined' ? document.getElementById(rowId(r.key)) : null
      onCard(r.entry, el, CARD_DELAY_MS)
    }
  }

  const choose = (r: FlatRow, place: boolean, el: HTMLElement | null): void => {
    onCard(null, null, 0)
    if (isUnsafeElement(r.entry.element) && el) {
      onConfirmUnsafe(r.entry, place, el)
      return
    }
    chooseEntry(r.entry, place, () => undefined)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (rows.length === 0) return
    const cur = activeIndex >= 0 ? activeIndex : -1
    const r = cur >= 0 ? rows[cur] : undefined
    const inFavs = r !== undefined && r.groupId === favouritesGroupId
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      if (inFavs && r) {
        e.preventDefault()
        const pos = favourites.indexOf(r.entry.element)
        moveFavourite(get, r.entry.element, pos + (e.key === 'ArrowUp' ? -1 : 1))
      }
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (grid && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      if (cur < 0) {
        activate(0, true)
        return
      }
      const to = gridStep(
        groups.map((g) => g.entries.length),
        cur,
        e.key === 'ArrowDown' ? 1 : -1,
      )
      if (to === 'top') onLeaveTop?.()
      else activate(to, true)
      return
    }
    if (grid && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault()
      activate(cur < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, cur + (e.key === 'ArrowRight' ? 1 : -1))), true)
      return
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        activate(cur < 0 ? 0 : Math.min(rows.length - 1, cur + 1), true)
        return
      case 'ArrowUp':
        e.preventDefault()
        if (cur <= 0 && onLeaveTop) {
          onLeaveTop()
          return
        }
        activate(Math.max(0, cur - 1), true)
        return
      case 'Home':
        e.preventDefault()
        activate(0, true)
        return
      case 'End':
        e.preventDefault()
        activate(rows.length - 1, true)
        return
      case 'ArrowLeft':
      case 'ArrowRight':
        e.preventDefault()
        onCategoryStep(e.key === 'ArrowRight' ? 1 : -1)
        return
      case 'Enter':
        if (r) {
          e.preventDefault()
          choose(r, e.shiftKey, document.getElementById(rowId(r.key)))
        }
        return
      case 'Delete':
        if (inFavs && r) {
          e.preventDefault()
          toggleFavourite(get, r.entry.element)
        }
        return
      case '*':
        if (r) {
          e.preventDefault()
          toggleFavourite(get, r.entry.element)
        }
        return
      default:
        break
    }
    if (e.key.length === 1 && /[a-z0-9]/i.test(e.key)) {
      // A shortcut letter jumps to its row (cycling); otherwise type-ahead on the name.
      const k = e.key.toUpperCase()
      const order = rows.map((_, j) => (cur + 1 + j) % rows.length)
      const hit = order.find((j) => rows[j].entry.shortcut === k) ?? order.find((j) => rows[j].entry.label.toUpperCase().startsWith(k))
      if (hit !== undefined) {
        e.preventDefault()
        activate(hit, true)
      }
    }
  }

  const onFocus = (): void => {
    if (activeIndex >= 0) return
    const sel = rows.findIndex((r) => r.entry.element === brushElement)
    activate(sel >= 0 ? sel : 0, false)
  }

  let cursor = 0
  return (
    <div
      ref={(el) => {
        containerRef.current = el
        listRef?.(el)
      }}
      role="listbox"
      aria-label={label}
      tabIndex={0}
      aria-activedescendant={activeIndex >= 0 ? rowId(rows[activeIndex].key) : undefined}
      className={cx(styles.list, grid && styles.gridList)}
      data-view={grid ? 'grid' : 'list'}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      onBlur={() => onCard(null, null, 0)}
    >
      {groups.map((g) => {
        const headerId = `${base}-h-${g.id}`
        const items: ReactNode[] = g.entries.map((entry) => {
          const r = rows[cursor++]
          const reorderable = g.id === favouritesGroupId
          return (
            <ElementRow
              key={r.key}
              id={rowId(r.key)}
              entry={entry}
              selected={entry.element === brushElement}
              active={r.key === activeKey}
              favourite={favourites.includes(entry.element)}
              choice={choice}
              zzt={zzt}
              reorderable={reorderable}
              grid={grid}
              onActivate={() => setActiveKey(r.key)}
              onChoose={(place, el) => choose(r, place, el)}
              onHover={(el) => onCard(el ? entry : null, el, CARD_DELAY_MS)}
              onToggleFavourite={() => toggleFavourite(get, entry.element)}
              onReorderDrop={(dragged) => moveFavourite(get, dragged, favourites.indexOf(entry.element))}
            />
          )
        })
        return (
          <div key={g.id} role="group" aria-labelledby={g.label ? headerId : undefined} aria-label={g.label ? undefined : label} className={cx(styles.group, grid && styles.gridGroup)}>
            {g.label && (
              <div id={headerId} role="presentation" className={styles.groupHeader}>
                {g.label}
              </div>
            )}
            {items}
          </div>
        )
      })}
    </div>
  )
}

function ElementCard({ entry, anchor, onClose, onPointerEnter, onPointerLeave }: { entry: PaletteEntry; anchor: HTMLElement; onClose: () => void; onPointerEnter: () => void; onPointerLeave: () => void }) {
  const expert = useIsExpert()
  const { choice, zzt } = useStoreShallow((s) => ({ choice: s.editor.choice, zzt: s.editor.zztColours }))
  const facts = elementFacts(entry.element)
  const attr = rowAttr(entry.element, choice, zzt)
  const text = isTextElement(entry.element)
  return (
    <Popover open anchor={anchor} onClose={onClose} placement="right-start" offset={8} width={280} autoFocus={false} returnFocus={false} closeOnFocusOut={false} role="region" aria-label={`${entry.label} facts`}>
      <div className={styles.card} onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave}>
        <div className={styles.cardHead}>
          <span className={styles.cardGlyph}>
            {entry.element === E.EMPTY ? <span className={styles.cardEmpty} /> : <Glyph char={text ? 65 : elementGlyphChar(entry.element)} attr={attr} scale={4} />}
          </span>
          <span className={styles.cardTitle}>{entry.label}</span>
        </div>
        <p className={styles.cardText}>{facts.description}</p>
        {entry.note && entry.badge && <p className={styles.cardNote}>{entry.note}</p>}
        <ul className={styles.facts}>
          <li>{facts.usesStat}</li>
          <li>{facts.colourRule}</li>
          {facts.oopName && <li>ZZT-OOP name: {facts.oopName}</li>}
          {facts.shortcut && <li>Shortcut: {facts.shortcut}</li>}
          {expert && (
            <li className={styles.expert}>
              ID {facts.id} · cycle {facts.cycle < 0 ? 'no stat' : facts.cycle}
              {facts.prompts.length ? ` · ${facts.prompts.join(', ')}` : ''}
            </li>
          )}
        </ul>
        <button type="button" className={styles.link} onClick={() => get().view.openHelp(`element:${entry.element}`)}>
          More in Help
        </button>
      </div>
    </Popover>
  )
}

function UnsafeConfirm({ entry, anchor, onDone }: { entry: PaletteEntry; anchor: HTMLElement; onDone: (ok: boolean) => void }) {
  const cancelRef = useRef<HTMLButtonElement | null>(null)
  return (
    <Popover open anchor={anchor} onClose={() => onDone(false)} placement="right-start" width={280} title={`Use ${entry.label}?`} initialFocus={cancelRef}>
      <p className={styles.confirmText}>{unsafeConfirmText(entry.element)}</p>
      <div className={styles.confirmActions}>
        <Button ref={cancelRef} size="sm" variant="secondary" onClick={() => onDone(false)}>
          Cancel
        </Button>
        <Button size="sm" variant="danger" onClick={() => onDone(true)}>
          Place anyway
        </Button>
      </div>
    </Popover>
  )
}

export interface ElementPaletteProps {
  /** Compact layout for the MiniToolbelt flyout. */
  compact?: boolean
}

export function ElementPalette({ compact = false }: ElementPaletteProps) {
  const category = usePaletteStore((s) => s.category)
  const query = usePaletteStore((s) => s.query)
  const view = usePaletteStore((s) => s.view)
  const searchFocus = usePaletteStore((s) => s.searchFocus)
  const expert = useIsExpert()
  const { favourites, recent } = useStoreShallow((s) => ({ favourites: s.doc.meta.favourites, recent: s.doc.meta.recentElements }))
  const slashKey = useFirstKey('palette.focusSearch')
  const [openNs, setOpenNs] = useState<Partial<Record<PaletteCategory, boolean>>>({})
  const [card, setCard] = useState<{ entry: PaletteEntry; anchor: HTMLElement } | null>(null)
  const [confirm, setConfirm] = useState<{ entry: PaletteEntry; place: boolean; anchor: HTMLElement } | null>(null)
  const [charOpen, setCharOpen] = useState(false)
  const charRef = useRef<HTMLButtonElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const mainList = useRef<HTMLDivElement | null>(null)
  const cardTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const overCard = useRef(false)

  // '/' (palette.focusSearch). Runs on mount too: the command brings this
  // palette up in the same tick when it wasn't mounted (left flyout, Focus
  // mode, a collapsed dock, the Boards tab), and the request is still
  // waiting for it then (r4-11).
  useEffect(() => {
    if (!paletteStore.getState().takeSearchFocus()) return
    searchRef.current?.focus()
    searchRef.current?.select()
  }, [searchFocus])

  useEffect(
    () => () => {
      if (cardTimer.current) clearTimeout(cardTimer.current)
    },
    [],
  )

  // Rows are replaced when the tab or search changes: drop a card anchored to an old row.
  useEffect(() => {
    if (cardTimer.current) clearTimeout(cardTimer.current)
    setCard(null)
    setConfirm(null)
  }, [category, query])

  const groups = useMemo(() => paletteGroups(category, { expert, favourites, recent, query }), [category, expert, favourites, recent, query])
  const standardGroups = groups.filter((g) => !g.nonStandard)
  const nsGroups = groups.filter((g) => g.nonStandard)
  const nsCount = nsGroups.reduce((n, g) => n + g.entries.length, 0)
  const nsOpen = query.trim() !== '' || openNs[category] === true

  const onCard = useCallback((entry: PaletteEntry | null, anchor: HTMLElement | null, delay: number) => {
    if (cardTimer.current) clearTimeout(cardTimer.current)
    cardTimer.current = null
    if (!entry || !anchor) {
      // Small grace so the pointer can move onto the card.
      cardTimer.current = setTimeout(() => {
        if (!overCard.current) setCard(null)
      }, 150)
      return
    }
    cardTimer.current = setTimeout(() => setCard({ entry, anchor }), delay)
  }, [])

  const step = (dir: 1 | -1): void => {
    const i = PALETTE_CATEGORIES.indexOf(category)
    paletteStore.getState().setCategory(PALETTE_CATEGORIES[(i + dir + PALETTE_CATEGORIES.length) % PALETTE_CATEGORIES.length])
  }

  const firstEntry = (standardGroups[0] ?? nsGroups[0])?.entries[0]
  const searching = query.trim() !== ''
  const empty = standardGroups.length === 0 && nsGroups.length === 0
  const grid = view === 'grid'

  const suggest = (word: string): void => {
    paletteStore.getState().setQuery(word)
    searchRef.current?.focus()
  }

  const confirmUnsafe = (entry: PaletteEntry, place: boolean, anchor: HTMLElement): void => {
    if (!expert) {
      get().view.showHud({ text: `${entry.label} can only be used in Expert mode.`, kind: 'refusal' })
      return
    }
    setConfirm({ entry, place, anchor })
  }

  return (
    <div className={cx(styles.palette, compact && styles.compact)} data-testid="ElementPalette">
      {/* The view toggle shares the search row so the six category tabs keep the whole dock width (r4-5). */}
      <div className={styles.search}>
        <Input
          ref={searchRef}
          type="search"
          aria-label="Search elements"
          placeholder="Search elements"
          fieldClassName={styles.searchField}
          value={query}
          leading={<SearchIcon />}
          trailing={
            query ? (
              <button type="button" className={styles.clear} aria-label="Clear search" onClick={() => paletteStore.getState().setQuery('')}>
                <CloseIcon size={14} />
              </button>
            ) : slashKey ? (
              <Kbd quiet>{slashKey}</Kbd>
            ) : undefined
          }
          onChange={(e) => paletteStore.getState().setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              mainList.current?.focus()
            } else if (e.key === 'Enter' && firstEntry) {
              e.preventDefault()
              chooseEntry(firstEntry, e.shiftKey, (entry, place) => {
                const row = mainList.current?.querySelector<HTMLElement>(`[data-element="${entry.element}"]`)
                if (row) confirmUnsafe(entry, place, row)
              })
            } else if (e.key === 'Escape' && query) {
              e.preventDefault()
              paletteStore.getState().setQuery('')
            }
          }}
        />
        <IconButton
          icon={<GridIcon size={14} />}
          label="Grid view"
          tooltip={grid ? 'Show elements as a list' : 'Show elements as a grid of tiles'}
          size="sm"
          pressed={grid}
          className={styles.viewToggle}
          onClick={() => paletteStore.getState().setView(grid ? 'list' : 'grid')}
        />
      </div>
      {/* data-palette-tabs: WP2's ElementMenuPopover anchors F-menus here in mouse modality (§9.2). */}
      <div className={styles.tabsRow} data-palette-tabs="">
        <Segmented
          aria-label="Element categories"
          value={category}
          fullWidth
          className={styles.categories}
          options={PALETTE_CATEGORIES.map((c) => ({
            value: c,
            label: CATEGORY_LABELS[c],
            'aria-label': c === 'favourites' ? 'Favourites and recent' : CATEGORY_LABELS[c],
            tooltip: c === 'favourites' || c === 'all' ? CATEGORY_TOOLTIPS[c] : `${CATEGORY_TOOLTIPS[c]} · ${CATEGORY_FKEYS[c]}`,
          }))}
          onChange={(c) => paletteStore.getState().setCategory(c)}
        />
      </div>
      <div className={styles.scroll}>
        {empty ? (
          !searching ? (
            <EmptyState size="sm" icon={<StarIcon />} title="No favourites yet." description="Hover a row and click ☆ (or press * in the list). Elements you place appear here under Recent." />
          ) : (
            <EmptyState
              size="sm"
              icon={<SearchIcon />}
              title={`No element matches '${query.trim()}'.`}
              actions={
                <div className={styles.tryRow}>
                  <span className={styles.tryLabel}>Try:</span>
                  {SEARCH_SUGGESTIONS.map((word, i) => (
                    <span key={word} className={styles.tryItem}>
                      {i > 0 && (
                        <span className={styles.trySep} aria-hidden="true">
                          ·
                        </span>
                      )}
                      <Button size="sm" variant="ghost" aria-label={`Search for ${word}`} onClick={() => suggest(word)}>
                        {word}
                      </Button>
                    </span>
                  ))}
                </div>
              }
            />
          )
        ) : (
          <>
            {searching && <p className={styles.searchCaption}>Results from every category</p>}
            {standardGroups.length > 0 && (
              <ElementList
                label={searching ? 'Matching elements' : category === 'favourites' ? 'Favourite and recent elements' : `${CATEGORY_LABELS[category]} elements`}
                groups={standardGroups}
                grid={grid}
                favouritesGroupId={!searching && category === 'favourites' ? 'fav-favourites' : undefined}
                onCategoryStep={step}
                onConfirmUnsafe={confirmUnsafe}
                onCard={onCard}
                listRef={(el) => {
                  mainList.current = el
                }}
                onLeaveTop={() => searchRef.current?.focus()}
              />
            )}
            {nsCount > 0 && (
              <div className={styles.ns}>
                <button
                  type="button"
                  className={styles.disclosure}
                  aria-expanded={nsOpen}
                  onClick={() => setOpenNs((o) => ({ ...o, [category]: !nsOpen }))}
                  disabled={query.trim() !== ''}
                >
                  {nsOpen ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
                  {NON_STANDARD_GROUP} ({nsCount})
                </button>
                {nsOpen && (
                  <>
                    <p className={styles.nsCaption}>ZZT's own editor can't place these. Some are tricks; some can crash ZZT.</p>
                    <ElementList
                      label={NON_STANDARD_GROUP}
                      grid={grid}
                      groups={nsGroups.map((g) => ({ ...g, label: '' }))}
                      onCategoryStep={step}
                      onConfirmUnsafe={confirmUnsafe}
                      onCard={onCard}
                      listRef={(el) => {
                        if (standardGroups.length === 0) mainList.current = el
                      }}
                    />
                  </>
                )}
              </div>
            )}
            {category === 'text' && (
              <div className={styles.textExtra}>
                <button ref={charRef} type="button" className={styles.insertChar} onClick={() => setCharOpen(true)} aria-haspopup="dialog">
                  Insert character…
                  <Kbd quiet combo="Alt+A" />
                </button>
                <CP437PickerPopover
                  open={charOpen}
                  anchor={charRef}
                  value={null}
                  title="Character for the text brush"
                  placement="right-start"
                  onPick={(c) => pickTextCharacter(c)}
                  onClose={() => setCharOpen(false)}
                />
              </div>
            )}
          </>
        )}
      </div>
      {card && (
        <ElementCard
          entry={card.entry}
          anchor={card.anchor}
          onClose={() => setCard(null)}
          onPointerEnter={() => {
            overCard.current = true
            if (cardTimer.current) clearTimeout(cardTimer.current)
          }}
          onPointerLeave={() => {
            overCard.current = false
            setCard(null)
          }}
        />
      )}
      {confirm && (
        <UnsafeConfirm
          entry={confirm.entry}
          anchor={confirm.anchor}
          onDone={(ok) => {
            const c = confirm
            setConfirm(null)
            if (!ok) return
            if (c.place) chooseAndPlace(get, c.entry.element)
            else chooseElement(get, c.entry.element)
          }}
        />
      )}
    </div>
  )
}

/** "Insert character…" in the Text tab: a text brush with that character, placed with the Pencil. */
export function pickTextCharacter(code: number): void {
  const s = get()
  const b = s.editor.brush
  const element = isTextElement(b.element) ? b.element : textElementForFg(s.editor.choice.fg)
  s.editor.setBrush({ element, colour: code & 0xff, char: code & 0xff }, 'palette')
  if (get().editor.tool !== 'pencil') get().editor.setTool('pencil')
  get().view.showHud({ text: `Brush: character ${code} (${hexByte(code)}) · click the board to place it`, kind: 'info', durationMs: 2400 })
}
