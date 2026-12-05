/**
 * FloatHud (UI-SPEC §8.3): the pill at the float's top-right —
 * "FLOAT 12×6 · 3 stats · 4 cells clipped" + toggles Skip empty tiles (T)
 * and Under: Keep copied / Use destination (U) + ✓ commit / ✕ cancel.
 *
 * The float-scope keys (T, U, Enter/Space, arrows) are WP3's tools key
 * layer and WP0a's cursor commands; the buttons run WP3's float commands
 * (float.commit / float.cancel / float.toggleSkipEmpty / float.toggleUnder)
 * when registered, else the editor slice's float actions.
 */

import { BOARD_WIDTH } from '../../core/model'
import type { CommandRegistry } from '../../state/commands'
import { useCommandRegistry } from '../../state/commands'
import { isCoreClip } from '../../state/slices/editor'
import { appStore, useStore } from '../../state/store'
import { CheckIcon, CloseIcon } from '../icons'
import { focusBoard } from '../input'
import { Tooltip } from '../primitives'
import styles from './BoardViewport.module.css'

export interface FloatHudProps {
  readonly cellW: number
  readonly cellH: number
  /** The stamp would be refused (stat budget): the chip turns --block. */
  readonly refused?: boolean
}

type FloatAction = 'commit' | 'cancel' | 'skipEmpty' | 'under'

const COMMANDS: Readonly<Record<FloatAction, string>> = {
  commit: 'float.commit',
  cancel: 'float.cancel',
  skipEmpty: 'float.toggleSkipEmpty',
  under: 'float.toggleUnder',
}

/** Run a float action through WP3's command when there is one (it adds budget handling), else the editor slice. */
export function runFloatAction(registry: Pick<CommandRegistry, 'has' | 'run'>, action: FloatAction): void {
  const id = COMMANDS[action]
  if (registry.has(id) && registry.run(id, { source: 'button' })) return
  const e = appStore.getState().editor
  const f = e.float
  if (!f) return
  if (action === 'commit') e.commitFloat()
  else if (action === 'cancel') e.cancelFloat()
  else if (action === 'skipEmpty') e.setFloatOption('skipEmpty', !f.skipEmpty)
  else e.setFloatOption('underMode', f.underMode === 'keep' ? 'destination' : 'keep')
}

export function FloatHud({ cellW, cellH, refused = false }: FloatHudProps) {
  const registry = useCommandRegistry()
  const float = useStore((s) => s.editor.float)
  const boardIndex = useStore((s) => s.editor.boardIndex)
  if (!float || float.boardIndex !== boardIndex) return null
  const act = (a: FloatAction): void => {
    runFloatAction(registry, a)
    focusBoard()
  }
  const clip = float.clip
  const stats = isCoreClip(clip) ? clip.stats.length : 0
  // Right edge on the float's right edge (kept over the board's margin when the float hangs off it).
  const left = Math.max(cellW * 8, Math.min((float.x - 1 + clip.w) * cellW, BOARD_WIDTH * cellW + 8))
  const top = Math.max(0, float.y - 1) * cellH
  return (
    <div className={`${styles.floatHud} ${refused ? styles.floatHudRefused : ''}`} style={{ left, top }} data-testid="FloatHud" role="group" aria-label="Floating selection">
      <span className={styles.floatLabel}>
        FLOAT {clip.w}×{clip.h}
        {stats > 0 && ` · ${stats} stat${stats === 1 ? '' : 's'}`}
        {float.clipped > 0 && ` · ${float.clipped} cell${float.clipped === 1 ? '' : 's'} clipped`}
        {refused && ' · not enough stat slots'}
      </span>
      <Tooltip content="Empty tiles without a stat don't overwrite" shortcut="T">
        <button type="button" className={styles.floatToggle} aria-pressed={float.skipEmpty} onClick={() => act('skipEmpty')}>
          Skip empty
        </button>
      </Tooltip>
      <Tooltip content="What lies under pasted stats: the copied Under, or the tile already here" shortcut="U">
        <button type="button" className={styles.floatToggle} onClick={() => act('under')}>
          Under: {float.underMode === 'keep' ? 'Keep copied' : 'Use destination'}
        </button>
      </Tooltip>
      <Tooltip content="Place it here" shortcut="Enter">
        <button type="button" className={styles.floatIcon} aria-label="Place floating tiles" onClick={() => act('commit')}>
          <CheckIcon size={14} aria-hidden />
        </button>
      </Tooltip>
      <Tooltip content="Cancel (restores the board exactly)" shortcut="Esc">
        <button type="button" className={styles.floatIcon} aria-label="Cancel floating tiles" onClick={() => act('cancel')}>
          <CloseIcon size={14} aria-hidden />
        </button>
      </Tooltip>
    </div>
  )
}
