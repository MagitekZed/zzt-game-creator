/**
 * Play split button (UI-SPEC §2.4 item 6, §17.1): "▶ Play" plays this board
 * (playtest.board, Ctrl+Enter); the caret opens the Play menu: Play this
 * board · Play world from start · Play from cursor (x, y) (label follows the
 * cursor live; disabled on the player) · Play with…. Every entry runs a
 * playtest.* command (WP10), which owns building the test copy and the
 * pre-flight. With Blockers the button shows a ⛔ dot and says why.
 */

import { useRef, useState, type RefObject } from 'react'
import { useCommandRegistry } from '../../state/commands'
import { formatKeySpec } from '../../state/keymaps'
import { selectBlockerCount } from '../../state/selectors'
import { appStore, useStore } from '../../state/store'
import { getElement, E } from '../../core/elements'
import { tileIndex } from '../../core/model'
import { useCommandEnabled, useRegistryVersion, useRunCommand } from '../input/useCommand'
import { useFirstKeyLabel } from './hooks'
import { Menu, Tooltip } from '../primitives'
import type { MenuEntry, MenuItem } from '../primitives'
import { ChevronDownIcon, PlayIcon } from './icons'
import styles from './PlayButton.module.css'

export function PlayButton() {
  const registry = useCommandRegistry()
  useRegistryVersion()
  const run = useRunCommand()
  const enabled = useCommandEnabled('playtest.board')
  const key = useFirstKeyLabel('playtest.board')
  const blockers = useStore(selectBlockerCount)
  const [open, setOpen] = useState(false)
  const caret = useRef<HTMLButtonElement | null>(null)
  if (!registry.has('playtest.board')) return null

  const tip = blockers > 0 ? `ZZT may crash during this test: ${blockers} blocker${blockers === 1 ? '' : 's'}. You can still play.` : 'Play this board in the real ZZT engine'

  return (
    <div className={styles.split} role="group" aria-label="Play" data-play-button>
      <Tooltip content={tip} shortcut={key || undefined}>
        <button
          type="button"
          className={styles.main}
          aria-disabled={!enabled || undefined}
          aria-keyshortcuts={key || undefined}
          onClick={() => {
            if (enabled) run('playtest.board', undefined, 'button')
          }}
        >
          <PlayIcon size={16} fill="currentColor" aria-hidden="true" />
          <span>Play</span>
          {blockers > 0 && <span className={styles.blockerDot} aria-label={`${blockers} blockers`} />}
        </button>
      </Tooltip>
      <button
        ref={caret}
        type="button"
        className={styles.caret}
        aria-label="More ways to play"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setOpen(true)
          }
        }}
      >
        <ChevronDownIcon size={14} aria-hidden="true" />
      </button>
      <PlayMenu open={open} anchor={caret} onClose={() => setOpen(false)} />
    </div>
  )
}

export interface PlayMenuProps {
  readonly open: boolean
  readonly anchor: RefObject<HTMLElement | null> | HTMLElement | null
  readonly onClose: () => void
}

/** What "Play from cursor" would do at the cursor (§17.1). */
function cursorNote(): { disabled: boolean; note: string | null } {
  const s = appStore.getState()
  const board = s.doc.world.boards[s.editor.boardIndex]
  const { x, y } = s.editor.cursor
  if (!board) return { disabled: true, note: null }
  const player = board.stats[0]
  if (player && player.x === x && player.y === y) return { disabled: true, note: 'The cursor is on the player.' }
  const el = board.elements[tileIndex(x, y)]
  const si = board.stats.findIndex((st, i) => i > 0 && st.x === x && st.y === y)
  if (si > 0 || (el !== E.EMPTY && getElement(el).cycle >= 0)) {
    const name = getElement(el).displayName.toLowerCase() || 'tile'
    return { disabled: false, note: `The ${name} at (${x}, ${y}) is removed for this test only.` }
  }
  return { disabled: false, note: null }
}

export function PlayMenu({ open, anchor, onClose }: PlayMenuProps) {
  const registry = useCommandRegistry()
  const run = useRunCommand()
  // Only while open: the label follows the keyboard cursor live.
  const cursor = useStore((s) => (open ? `${s.editor.cursor.x}, ${s.editor.cursor.y}` : ''))
  const preset = useStore((s) => s.prefs.keymap)
  if (!open) return null

  const shortcut = (id: string): string | undefined => {
    const k = registry.keysFor(id, preset)
    return k.length > 0 ? formatKeySpec(k[0], registry.platform) : undefined
  }
  const item = (id: string, label: string, extra: Partial<MenuItem> = {}): MenuEntry | null => {
    if (!registry.has(id)) return null
    const enabled = registry.isEnabled(id, { source: 'menu' })
    const sc = shortcut(id)
    const entry: MenuItem = { id, label, ...(sc ? { shortcut: sc } : {}), disabled: !enabled, onSelect: () => run(id, undefined, 'menu'), ...extra }
    return entry
  }
  const c = cursorNote()
  const entries: (MenuEntry | null)[] = [
    item('playtest.board', 'Play this board'),
    item('playtest.world', 'Play world from start'),
    item('playtest.cursor', `Play from cursor (${cursor})`, c.disabled ? { disabled: true } : {}),
    c.note && registry.has('playtest.cursor') ? { type: 'label', id: 'cursor-note', label: c.note } : null,
    { type: 'separator', id: 'sep' },
    item('playtest.with', 'Play with…'),
  ]
  const items = entries.filter((e): e is MenuEntry => e !== null)
  while (items.length > 0 && items[items.length - 1].type === 'separator') items.pop()
  return <Menu open anchor={anchor} items={items} onClose={onClose} placement="bottom-end" aria-label="Play" minWidth={260} />
}
