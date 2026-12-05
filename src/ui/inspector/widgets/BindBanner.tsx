import { resolveCode } from '../../../core/model'
import type { Board } from '../../../core/model'
import { bstrToUnicode } from '../../../core/cp437'
import { programName } from '../../../core/oop'
import { bindGroupOf, unbindStat } from '../../../core/ops'
import { Button } from '../../primitives'
import { LinkIcon } from '../../icons'
import { applyBoard } from '../actions'
import { useBoard } from '../hooks'
import shared from '../Inspector.module.css'

/** Other members of a stat's bind group (ascending), or [] when it shares with nobody. */
export function bindPartners(board: Board, statIndex: number): number[] {
  try {
    return bindGroupOf(board, statIndex).filter((i) => i !== statIndex)
  } catch {
    return []
  }
}

/** '@guard' or '#4' for a stat. */
export function statHandle(board: Board, statIndex: number): string {
  const name = programName(resolveCode(board, statIndex))
  return name ? `@${bstrToUnicode(name).toLowerCase()}` : `#${statIndex}`
}

export interface BindBannerProps {
  boardIndex: number
  statIndex: number
  disabled?: boolean
}

/**
 * Shared-code warning (UI-SPEC §10.2): "Shares code with @guard and 2 others
 * — edits change all 3. [Make independent copy]" (core unbindStat).
 */
export function BindBanner({ boardIndex, statIndex, disabled }: BindBannerProps) {
  const board = useBoard(boardIndex)
  if (!board || !board.stats[statIndex]) return null
  const partners = bindPartners(board, statIndex)
  if (partners.length === 0) return null
  const first = statHandle(board, partners[0])
  const others = partners.length - 1
  const who = others === 0 ? first : `${first} and ${others} other${others === 1 ? '' : 's'}`
  return (
    <div className={`${shared.banner} ${shared.banner_warn}`} role="note">
      <span className={shared.bannerIcon}>
        <LinkIcon size={16} aria-hidden="true" />
      </span>
      <span className={shared.bannerText}>
        Shares code with {who} — edits change all {partners.length + 1}.
      </span>
      <Button
        size="sm"
        variant="secondary"
        disabled={disabled}
        onClick={() => applyBoard(`Unbind #${statIndex}`, boardIndex, (b) => unbindStat(b, statIndex))}
      >
        Make independent copy
      </Button>
    </div>
  )
}
