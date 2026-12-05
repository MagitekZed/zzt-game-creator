/**
 * FrameLabel (UI-SPEC §5.2): "#3 · Dungeon entrance" above the board with
 * badges — TITLE SCREEN (board 0), START, DARK, ⏱ 120 s, CAN'T SHOOT
 * (MaxShots 0), SHOTS n (≠ 255) — click opens the Board tab, double-click
 * renames inline (50-character field with counter; Esc cancels and never
 * clears; Enter or leaving the field saves).
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import type { Board } from '../../core/model'
import { BOARD_TITLE_CAPACITY } from '../../core/model'
import { unicodeToBstr } from '../../core/cp437'
import { useCommandRegistry } from '../../state/commands'
import { appStore, useStore } from '../../state/store'
import { Badge, Tooltip } from '../primitives'
import { boardTitleText } from './exits'
import styles from './BoardViewport.module.css'

export interface FrameBadge {
  readonly id: string
  readonly text: string
  readonly title: string
  readonly tone: 'neutral' | 'accent' | 'info' | 'warn' | 'block'
}

/** The frame-label badges of a board (§5.2). `startBoard` = world.info.currentBoard. */
export function frameBadges(b: Board | undefined, boardIndex: number, startBoard: number): FrameBadge[] {
  if (!b) return []
  const out: FrameBadge[] = []
  if (boardIndex === 0) out.push({ id: 'title', text: 'TITLE SCREEN', title: "Objects here run while ZZT's title menu shows", tone: 'accent' })
  if (startBoard === boardIndex) out.push({ id: 'start', text: 'START', title: 'Play starts on this board', tone: 'accent' })
  if (b.info.isDark !== 0) out.push({ id: 'dark', text: 'DARK', title: 'Dark room: the player needs a torch to see', tone: 'neutral' })
  if (b.info.timeLimitSec > 0) out.push({ id: 'time', text: `⏱ ${b.info.timeLimitSec} s`, title: `Time limit: ${b.info.timeLimitSec} seconds, then the player is hurt`, tone: 'warn' })
  if (b.info.maxShots === 0) out.push({ id: 'shots', text: "CAN'T SHOOT", title: 'Max shots is 0: the player cannot shoot here', tone: 'neutral' })
  else if (b.info.maxShots !== 255) out.push({ id: 'shots', text: `SHOTS ${b.info.maxShots}`, title: `At most ${b.info.maxShots} player bullets at a time`, tone: 'neutral' })
  if (b.parseError !== undefined) out.push({ id: 'readonly', text: 'READ-ONLY', title: b.parseError, tone: 'block' })
  return out
}

/** Board title as a ByteString of at most 50 bytes (unmappable characters dropped). */
export function titleBytes(text: string): string {
  return unicodeToBstr(text).value.slice(0, BOARD_TITLE_CAPACITY)
}

export function FrameLabel() {
  const registry = useCommandRegistry()
  const boardIndex = useStore((s) => s.editor.boardIndex)
  const title = useStore((s) => boardTitleText(s.doc.world, s.editor.boardIndex))
  const rawTitle = useStore((s) => s.doc.world.boards[s.editor.boardIndex]?.title ?? '')
  const board = useStore((s) => s.doc.world.boards[s.editor.boardIndex])
  const startBoard = useStore((s) => s.doc.world.info.currentBoard)
  const badges = useMemo(() => frameBadges(board, boardIndex, startBoard), [board, boardIndex, startBoard])
  const readOnly = board?.parseError !== undefined
  const crossfade = useStore((s) => s.prefs.boardSwitchCrossfade)
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)
  const done = useRef(false)

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [editing])
  useEffect(() => setEditing(false), [boardIndex])

  const openBoardTab = (): void => {
    if (registry.has('board.settings') && registry.isEnabled('board.settings')) {
      registry.run('board.settings', { source: 'button' })
      return
    }
    appStore.getState().view.setLayout({ rightTab: 'board', rightCollapsed: false })
  }

  const startRename = (): void => {
    if (readOnly) return
    done.current = false
    setValue(title)
    setEditing(true)
  }

  const commit = (): void => {
    if (done.current) return
    done.current = true
    setEditing(false)
    const bytes = titleBytes(value)
    if (bytes === rawTitle) return
    const bi = boardIndex
    appStore.getState().doc.apply(
      'Rename board',
      (w) => {
        const b = w.boards[bi]
        if (!b || b.title === bytes) return w
        const boards = w.boards.slice()
        boards[bi] = { ...b, title: bytes }
        return { ...w, boards }
      },
      { boardIndex: bi },
    )
  }

  const cancel = (): void => {
    done.current = true
    setEditing(false)
    const el = document.querySelector<HTMLElement>('[data-testid="BoardViewport"]')
    el?.focus({ preventScroll: true })
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      cancel()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      commit()
    }
  }

  const length = titleBytes(value).length
  return (
    <div key={crossfade ? boardIndex : undefined} className={`${styles.frameLabel} ${crossfade ? styles.crossfade : ''}`} data-testid="FrameLabel">
      {editing ? (
        <span className={styles.renameField}>
          <input
            ref={inputRef}
            className={styles.renameInput}
            value={value}
            maxLength={BOARD_TITLE_CAPACITY}
            aria-label={`Title of board ${boardIndex}`}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={onKeyDown}
            onBlur={commit}
          />
          <span className={length > 42 ? styles.renameCountWarn : styles.renameCount} aria-live="polite">
            {length}/{BOARD_TITLE_CAPACITY}
          </span>
        </span>
      ) : (
        <Tooltip content="Board settings · double-click to rename" describe={false}>
          <button type="button" className={styles.frameTitle} onClick={openBoardTab} onDoubleClick={startRename} aria-label={`Board ${boardIndex}${title ? `, ${title}` : ''}. Open board settings`}>
            <span className={styles.frameIndex}>#{boardIndex}</span>
            <span className={styles.frameSep}>·</span>
            <span className={styles.frameText}>{title || 'Untitled board'}</span>
          </button>
        </Tooltip>
      )}
      {badges.map((b) => (
        <Badge key={b.id} tone={b.tone} variant="outline" className={styles.frameBadge} title={b.title}>
          {b.text}
        </Badge>
      ))}
    </div>
  )
}
