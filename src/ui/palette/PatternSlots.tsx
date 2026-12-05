/**
 * Patterns and slots (UI-SPEC §6.4): patterns 1–5 (Solid █, Normal ▓,
 * Breakable ▒, Empty, Line wall ╬) drawn in the derived colour, then the
 * five visible brush slots (keys 6 7 8 9 0) and a ▸ flyout with the other
 * five. A stat brush shows a dot, a code brush `{}`. The pin locks the
 * slots (dashed outlines, --warn lock). Selecting a chip sets the brush
 * (editor.selectSlot); the selected chip has a 2 px --accent ring.
 */

import { useRef, useState, type KeyboardEvent } from 'react'
import { EDITOR_PATTERNS } from '../../core/elements'
import { useStore, useStoreShallow } from '../../state/store'
import { useCommandRegistry } from '../../state/commands'
import { formatKeys } from '../../state/keymaps'
import { brushForElement } from '../../state/slices/editor'
import type { Brush } from '../../state/types'
import { PATTERN_COUNT, SLOT_COUNT } from '../../state/types'
import { appStore } from '../../state/store'
import { Glyph, IconButton, Popover, Tooltip, cx } from '../primitives'
import { ChevronRightIcon, LockIcon, PinIcon, PinOffIcon } from '../icons'
import { useCommandKeyLabel, useRegistryVersion, useRunCommand } from '../input'
import { elementLabel } from './catalog'
import { describeAttr } from './colour'
import { brushGlyph } from './glyphs'
import { useBlinkMode, useRadioNav } from './hooks'
import styles from './PatternSlots.module.css'

const PATTERN_NAMES = ['Solid', 'Normal', 'Breakable', 'Empty', 'Line wall']
/** Slots shown inline (keys 6 7 8 9 0). */
const VISIBLE_SLOTS = 5

/** Key digit of a unified chip index (0..4 → 1..5, 5..8 → 6..9, 9 → 0), or '' for flyout slots. */
export function digitForIndex(i: number): string {
  if (i < 9) return String(i + 1)
  if (i === 9) return '0'
  return ''
}

/** Accessible description of a slot brush: "Lion, red on black, with stat". */
export function describeBrush(b: Brush): string {
  const g = brushGlyph(b)
  const parts = [elementLabel(b.element), describeAttr(g.attr).toLowerCase()]
  if (b.stat?.code) parts.push('with code')
  else if (b.stat) parts.push('with stat settings')
  return parts.join(', ')
}

function Chip({
  index,
  brush,
  label,
  selected,
  locked,
  tabStop,
  blink,
  onSelect,
  navRef,
  onKeyDown,
  empty,
  shortcut,
}: {
  index: number
  brush: Brush | null
  label: string
  selected: boolean
  locked: boolean
  tabStop: boolean
  blink: ReturnType<typeof useBlinkMode>
  onSelect: () => void
  navRef?: (el: HTMLElement | null) => void
  onKeyDown?: (e: KeyboardEvent<HTMLElement>) => void
  empty?: boolean
  shortcut?: string
}) {
  const digit = digitForIndex(index)
  const g = brush ? brushGlyph(brush) : null
  const isEmptyPattern = brush !== null && index === 3
  return (
    <Tooltip content={label} shortcut={shortcut || undefined} describe={false}>
      <button
        ref={navRef}
        type="button"
        role="radio"
        aria-checked={selected}
        aria-label={label}
        aria-disabled={brush === null || undefined}
        tabIndex={tabStop ? 0 : -1}
        className={cx(styles.chip, selected && styles.selected, locked && index >= PATTERN_COUNT && styles.locked, empty && styles.empty)}
        onClick={() => {
          if (brush) onSelect()
        }}
        onKeyDown={onKeyDown}
      >
        {digit && <span className={styles.digit}>{digit}</span>}
        <span className={cx(styles.well, isEmptyPattern && styles.dotted)}>
          {g && !isEmptyPattern && <Glyph char={g.char} attr={g.attr} scale={2} blink={blink} />}
        </span>
        {brush?.stat && (brush.stat.code ? <span className={styles.code}>{'{}'}</span> : <span className={styles.statDot} aria-hidden="true" />)}
      </button>
    </Tooltip>
  )
}

export function PatternSlots() {
  const { choice, zzt, slots, slotIndex, locked, meta } = useStoreShallow((s) => ({
    choice: s.editor.choice,
    zzt: s.editor.zztColours,
    slots: s.editor.slots,
    slotIndex: s.editor.slotIndex,
    locked: s.editor.slotsLocked,
    meta: s.doc.meta,
  }))
  const blink = useBlinkMode()
  const run = useRunCommand()
  const lockKey = useCommandKeyLabel('brush.lockSlots')
  const acquireKey = useCommandKeyLabel('brush.acquire')
  const registry = useCommandRegistry()
  useRegistryVersion()
  const preset = useStore((s) => s.prefs.keymap)
  const keyFor = (index: number): string => {
    const d = digitForIndex(index)
    return d ? formatKeys(registry.keysFor(`brush.slot${d}`, preset), registry.platform) : ''
  }
  const moreRef = useRef<HTMLButtonElement | null>(null)
  const [more, setMore] = useState(false)

  const patterns: Brush[] = EDITOR_PATTERNS.map((el) => brushForElement(el, choice, zzt, 'pattern', { meta }))
  const chips: { index: number; brush: Brush | null; label: string }[] = [
    ...patterns.map((b, i) => ({ index: i, brush: b, label: `Pattern ${i + 1}: ${PATTERN_NAMES[i]}` })),
    ...slots.slice(0, VISIBLE_SLOTS).map((b, k) => ({
      index: PATTERN_COUNT + k,
      brush: b,
      label: b ? `Slot ${digitForIndex(PATTERN_COUNT + k)}: ${describeBrush(b)}` : `Slot ${digitForIndex(PATTERN_COUNT + k)}: empty`,
    })),
  ]
  const select = (index: number): void => appStore.getState().editor.selectSlot(index)
  const nav = useRadioNav(chips.length, chips.length, (i) => select(chips[i].index), (i) => chips[i].brush !== null)
  const selectedPos = chips.findIndex((c) => c.index === slotIndex)
  const hidden = slots.slice(VISIBLE_SLOTS)
  const hiddenCount = hidden.filter((b) => b !== null).length

  return (
    <div className={styles.root}>
      <div className={styles.labels}>
        <span className={styles.patternsLabel} aria-hidden="true">
          Patterns
        </span>
        <span className={styles.slotsLabel} aria-hidden="true">
          Slots
          {locked && (
            <span className={styles.lockNote}>
              <LockIcon size={12} /> locked
            </span>
          )}
        </span>
        <span className={styles.tools}>
          <IconButton
            ref={moreRef}
            icon={<ChevronRightIcon />}
            label={hiddenCount ? `${hiddenCount} older brush${hiddenCount === 1 ? '' : 'es'}` : 'Older brushes (none yet)'}
            size="sm"
            pressed={more}
            onClick={() => setMore((m) => !m)}
          />
          <IconButton
            icon={locked ? <PinOffIcon /> : <PinIcon />}
            label={locked ? 'Unlock brush slots' : 'Lock brush slots'}
            tooltip={
              locked
                ? `Slots are locked: new picks don't push into them${acquireKey ? ` (${acquireKey} still adds the tile at the cursor)` : ''}`
                : 'Lock the slots so new picks no longer push into them'
            }
            shortcut={lockKey || undefined}
            size="sm"
            pressed={locked}
            className={styles.pin}
            onClick={() => run('brush.lockSlots')}
          />
        </span>
      </div>
      <div role="radiogroup" aria-label="Patterns and brush slots" data-scope="global" className={styles.chips}>
        {chips.map((c, i) => (
          <Chip
            key={c.index}
            index={c.index}
            brush={c.brush}
            label={c.label}
            selected={slotIndex === c.index}
            locked={locked}
            tabStop={selectedPos >= 0 ? i === selectedPos : i === 0}
            blink={blink}
            empty={c.brush === null}
            shortcut={keyFor(c.index)}
            onSelect={() => select(c.index)}
            navRef={nav.ref(i)}
            onKeyDown={(e) => nav.onKeyDown(e, i)}
          />
        ))}
      </div>
      <Popover open={more} anchor={moreRef} onClose={() => setMore(false)} title="More slots" placement="top-start">
        <div role="radiogroup" aria-label="More brush slots" data-scope="global" className={styles.chips}>
          {hidden.map((b, k) => {
            const index = PATTERN_COUNT + VISIBLE_SLOTS + k
            return (
              <Chip
                key={index}
                index={index}
                brush={b}
                label={b ? `Older brush ${k + 1}: ${describeBrush(b)}` : `Older brush ${k + 1}: empty`}
                selected={slotIndex === index}
                locked={locked}
                tabStop={k === 0}
                blink={blink}
                empty={b === null}
                onSelect={() => {
                  select(index)
                  setMore(false)
                }}
              />
            )
          })}
        </div>
        <p className={styles.flyoutNote}>{SLOT_COUNT} recent brushes, newest first. P cycles through patterns and slots.</p>
      </Popover>
    </div>
  )
}
