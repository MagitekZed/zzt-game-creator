/**
 * FindOnBoardPopover (UI-SPEC §8.2, Ctrl+F): 360 px popover with element,
 * colour, @name and program-text filters. Every change selects all matches
 * on the board; Enter walks through them with Locate (Shift+Enter goes
 * back). "Nothing matches on this board." when empty (§19).
 */

import { useEffect, useMemo, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useStore as useVanillaStore } from 'zustand'
import { getElement } from '../../core/elements'
import { selectionFromMask } from '../../state/slices/editor'
import { appStore, useStore } from '../../state/store'
import { Button, Input, MenuButton, Popover } from '../primitives'
import type { MenuEntry, VirtualAnchor } from '../primitives'
import { ChevronDownIcon, ChevronUpIcon, SearchIcon } from '../icons'
import { boardUiStore } from './boardUiStore'
import { colourCounts, elementCounts, findOnBoard, hasFilter, maskOf } from './findOnBoard'
import type { FindQuery } from './findOnBoard'
import { colourName, hex2 } from './readout'
import styles from './BoardViewport.module.css'

function wellAnchor(): VirtualAnchor | null {
  const g = boardUiStore.getState().geometry
  if (!g) return null
  const x = g.well.x + g.well.width - 12
  const y = g.well.y + 8
  return { getBoundingClientRect: () => ({ x, y, width: 0, height: 0 }) }
}

export function FindOnBoardPopover() {
  const open = useVanillaStore(boardUiStore, (s) => s.findOpen)
  const board = useStore((s) => s.doc.world.boards[s.editor.boardIndex])
  const boardIndex = useStore((s) => s.editor.boardIndex)
  const expert = useStore((s) => s.prefs.experience === 'expert')
  const [element, setElement] = useState<number | undefined>(undefined)
  const [colour, setColour] = useState<number | undefined>(undefined)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [index, setIndex] = useState(-1)
  const [anchor, setAnchor] = useState<VirtualAnchor | null>(null)

  useEffect(() => {
    if (open) setAnchor(wellAnchor())
  }, [open])

  const query: FindQuery = useMemo(
    () => ({ ...(element !== undefined ? { element } : {}), ...(colour !== undefined ? { colour } : {}), name, code }),
    [element, colour, name, code],
  )
  const matches = useMemo(() => (board && open ? findOnBoard(board, query) : []), [board, query, open])
  const filtered = hasFilter(query)

  // Select every match (debounced while typing).
  useEffect(() => {
    if (!open || !filtered) return
    const id = setTimeout(() => {
      const e = appStore.getState().editor
      if (e.float) return
      if (matches.length === 0) e.clearSelection()
      else e.setSelection(selectionFromMask(maskOf(matches)))
    }, 120)
    return () => clearTimeout(id)
  }, [matches, open, filtered])
  useEffect(() => setIndex(-1), [query, boardIndex])

  const go = (dir: 1 | -1): void => {
    if (matches.length === 0) return
    const next = index < 0 ? (dir > 0 ? 0 : matches.length - 1) : (index + dir + matches.length) % matches.length
    setIndex(next)
    const m = matches[next]
    appStore.getState().view.locate({ boardIndex, x: m.x, y: m.y })
  }

  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    // Enter steps through the matches from the popover's own fields only. Keys from the 'Any element' /
    // 'Any colour' menus bubble here through the React tree (the menus are portalled, outside this
    // element): Enter on a menu item only picks that filter (the menu handled it), r4-10.
    if (e.defaultPrevented || !(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return
    if (e.key === 'Enter') {
      // Enter on a button (the menu triggers, Prev/Next) activates that button.
      if (e.target instanceof Element && e.target.closest('button')) return
      e.preventDefault()
      go(e.shiftKey ? -1 : 1)
    }
  }

  const elementItems: MenuEntry[] = useMemo(() => {
    if (!board) return []
    return [
      { id: 'any', label: 'Any element', checked: element === undefined, radio: true, onSelect: () => setElement(undefined) },
      { type: 'separator' },
      ...elementCounts(board).map(
        (c): MenuEntry => ({
          id: `el-${c.element}`,
          label: `${getElement(c.element).displayName}${expert ? ` (${c.element})` : ''}`,
          shortcut: String(c.count),
          checked: element === c.element,
          radio: true,
          onSelect: () => {
            setElement(c.element)
            setColour(undefined)
          },
        }),
      ),
    ]
  }, [board, element, expert])

  const colourItems: MenuEntry[] = useMemo(() => {
    if (!board) return []
    return [
      { id: 'any', label: 'Any colour', checked: colour === undefined, radio: true, onSelect: () => setColour(undefined) },
      { type: 'separator' },
      ...colourCounts(board, element).map(
        (c): MenuEntry => ({
          id: `c-${c.colour}`,
          label: `${colourName(c.colour)}${expert ? ` ${hex2(c.colour)}` : ''}`,
          shortcut: String(c.count),
          checked: colour === c.colour,
          radio: true,
          onSelect: () => setColour(c.colour),
        }),
      ),
    ]
  }, [board, element, colour, expert])

  const status = !filtered
    ? 'Choose what to look for.'
    : matches.length === 0
      ? 'Nothing matches on this board.'
      : `${matches.length} match${matches.length === 1 ? '' : 'es'} selected${index >= 0 ? ` · ${index + 1} of ${matches.length}` : ' · Enter steps through them'}`

  return (
    <Popover
      open={open}
      onClose={() => boardUiStore.getState().closeFind()}
      anchor={anchor}
      placement="bottom-end"
      width={360}
      title="Find on board"
    >
      <div className={styles.findBody} onKeyDown={onKeyDown} data-testid="FindOnBoard">
        <div className={styles.findRow}>
          <span className={styles.findLabel}>Element</span>
          <MenuButton label={element === undefined ? 'Any element' : getElement(element).displayName} items={elementItems} size="sm" variant="secondary" maxWidth={320} />
        </div>
        <div className={styles.findRow}>
          <span className={styles.findLabel}>Colour</span>
          <MenuButton label={colour === undefined ? 'Any colour' : colourName(colour)} items={colourItems} size="sm" variant="secondary" maxWidth={320} />
        </div>
        <Input label="Object name" placeholder="@guard" mono value={name} onChange={(e) => setName(e.target.value)} leading={<SearchIcon size={14} aria-hidden />} />
        <Input label="Text in its program" placeholder=":touch, #send…" mono value={code} onChange={(e) => setCode(e.target.value)} />
        <div className={styles.findFooter}>
          <span className={styles.findStatus} role="status" aria-live="polite">
            {status}
          </span>
          <Button size="sm" variant="ghost" icon={<ChevronUpIcon size={14} />} disabled={matches.length === 0} disabledReason="No matches" onClick={() => go(-1)}>
            Previous
          </Button>
          <Button size="sm" variant="secondary" icon={<ChevronDownIcon size={14} />} disabled={matches.length === 0} disabledReason="No matches" onClick={() => go(1)}>
            Next
          </Button>
        </div>
      </div>
    </Popover>
  )
}
