/**
 * Home hero canvas (UI-SPEC §15.1): a 480 × 350 crisp rendering of a
 * bundled attract board (the demo world's title screen, game view) with
 * live blink from the shared BlinkClock (still under reduced motion). Also
 * `Cp437Box`: a text-mode box (double-line frame + text) drawn with the
 * same EGA 8 × 14 font, used for the empty Recent worlds state.
 */

import { canUseCanvas } from '../../render/support'
import { useEffect, useMemo, useRef } from 'react'
import type { Board } from '../../core/model'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import { E } from '../../core/elements'
import { setTileRaw } from '../../core/ops'
import { parseWorld } from '../../core/format'
import { renderBoardCells } from '../../core/render'
import { unicodeToBstr } from '../../core/cp437'
import { CellBlitter, sharedBlinkClock } from '../../render'
import { prefersReducedMotion } from '../styles/tokens'
import { getPersistence } from '../../state/persistence/runtime'
import { buildNewWorld } from '../../state/persistence/templates'
import styles from './HomeScreen.module.css'


let attract: Promise<Board | null> | null = null

/** The attract board: the demo world's title screen (fetched once). */
function loadAttractBoard(): Promise<Board | null> {
  if (!attract) {
    const rt = getPersistence()
    attract = (rt ? rt.fetchSample() : Promise.reject(new Error('no runtime')))
      .then((bytes) => parseWorld(bytes).world.boards[0] ?? null)
      .catch(() => {
        attract = null
        return null
      })
  }
  return attract
}

/**
 * The board as ZZT's title screen shows it: GAME.PAS › GameTitleLoop sets
 * GameStateElement := E_MONITOR, and GamePlayLoop stamps it with
 * ElementDefs[E_MONITOR].Color ($07, character ' ') on stat 0's cell, so the
 * player is not visible there (eng-4). Read-only boards are left as they are.
 */
export function asTitleScreen(board: Board): Board {
  const p = board.stats[0]
  if (!p || board.parseError !== undefined || p.x < 1 || p.x > BOARD_WIDTH || p.y < 1 || p.y > BOARD_HEIGHT) return board
  try {
    return setTileRaw(board, p.x, p.y, E.MONITOR, 0x07)
  } catch {
    return board
  }
}

/** Shown until (or instead of) the demo title screen. */
function fallbackBoard(): Board {
  return buildNewWorld({ name: 'ZZT', start: 'blank', writeNameOnTitle: true }).boards[0]
}

export function HeroAttract() {
  const ref = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !canUseCanvas()) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const blitter = new CellBlitter(BOARD_WIDTH, BOARD_HEIGHT)
    let cells = renderBoardCells(asTitleScreen(fallbackBoard()), { mode: 'game' })
    const still = prefersReducedMotion()
    const clock = sharedBlinkClock()
    const draw = (): void => {
      blitter.draw(ctx, cells, still ? true : clock.blinkOn)
    }
    draw()
    const unsub = still ? () => {} : clock.subscribe(draw)
    let alive = true
    void loadAttractBoard().then((b) => {
      if (!alive || !b) return
      try {
        cells = renderBoardCells(asTitleScreen(b), { mode: 'game' })
        draw()
      } catch {
        // Keep the fallback.
      }
    })
    return () => {
      alive = false
      unsub()
    }
  }, [])

  return (
    <canvas
      ref={ref}
      className={styles.attract}
      width={BOARD_WIDTH * 8}
      height={BOARD_HEIGHT * 14}
      role="img"
      aria-label="The title screen of ZZT's demo world, drawn exactly as ZZT shows it"
    />
  )
}

const BOX = { tl: 0xc9, tr: 0xbb, bl: 0xc8, br: 0xbc, h: 0xcd, v: 0xba } as const

/** Cells (attr << 8 | char) of a double-line box around centred text lines. */
export function boxCells(lines: readonly string[], cols: number, attr: number): { cells: Uint16Array; rows: number } {
  const rows = lines.length + 2
  const cells = new Uint16Array(cols * rows)
  const put = (x: number, y: number, ch: number): void => {
    cells[y * cols + x] = (attr << 8) | ch
  }
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) put(x, y, 0x20)
  for (let x = 1; x < cols - 1; x++) {
    put(x, 0, BOX.h)
    put(x, rows - 1, BOX.h)
  }
  for (let y = 1; y < rows - 1; y++) {
    put(0, y, BOX.v)
    put(cols - 1, y, BOX.v)
  }
  put(0, 0, BOX.tl)
  put(cols - 1, 0, BOX.tr)
  put(0, rows - 1, BOX.bl)
  put(cols - 1, rows - 1, BOX.br)
  lines.forEach((line, i) => {
    const t = unicodeToBstr(line).value.slice(0, cols - 4)
    const x0 = Math.floor((cols - t.length) / 2)
    for (let j = 0; j < t.length; j++) put(x0 + j, i + 1, t.charCodeAt(j))
  })
  return { cells, rows }
}

export interface Cp437BoxProps {
  readonly lines: readonly string[]
  readonly cols?: number
  /** Text attribute, default yellow on blue ($1E), like ZZT's text windows. */
  readonly attr?: number
  readonly className?: string
}

/** A CP437 box drawn with the EGA font; the text is also given to assistive technology. */
export function Cp437Box({ lines, cols = 64, attr = 0x1e, className }: Cp437BoxProps) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const key = lines.join('\n')
  const { cells, rows } = useMemo(() => boxCells(key.split('\n'), cols, attr), [key, cols, attr])
  useEffect(() => {
    const c = ref.current
    if (!c || !canUseCanvas()) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    new CellBlitter(cols, rows).draw(ctx, cells, true)
  }, [cells, cols, rows])
  return (
    <div className={className}>
      <canvas ref={ref} className={styles.box} width={cols * 8} height={rows * 14} aria-hidden="true" />
      <p className="zgc-sr-only">{lines.join(' ')}</p>
    </div>
  )
}
