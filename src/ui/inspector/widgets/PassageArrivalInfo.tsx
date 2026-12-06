import { Button } from '../../primitives'
import { LocateIcon, PlusIcon } from '../../icons'
import { useStore } from '../../../state/store'
import { appStore } from '../../../state/store'
import { passageArrival, addMatchingPassage } from '../logic/passage'
import { boardLabel, passageColourWord } from '../logic/format'
import { applyWorld } from '../actions'
import shared from '../Inspector.module.css'

export interface PassageArrivalInfoProps {
  boardIndex: number
  statIndex: number
  disabled?: boolean
}

/** Run "Add matching passage" for a passage and toast the result with a [Go there] action. */
export function runAddMatchingPassage(boardIndex: number, statIndex: number): boolean {
  const s = appStore.getState()
  const r = addMatchingPassage(s.doc.world, boardIndex, statIndex)
  if (!r.ok) {
    s.view.showHud({ text: r.error, kind: 'refusal' })
    return false
  }
  const before = s.doc.world
  // Computed again inside apply when sealing an open gesture changed the world first (never a stale result).
  const ok = applyWorld(
    'Add matching passage',
    (w) => {
      if (w === before) return r.world
      const again = addMatchingPassage(w, boardIndex, statIndex)
      return again.ok ? again.world : w
    },
    { boardIndex: r.dest },
  )
  if (ok) {
    appStore.getState().view.toast({
      kind: 'success',
      message: `Added a matching passage on board ${r.dest} at (${r.x}, ${r.y}).`,
      actions: [{ label: 'Go there', run: () => appStore.getState().view.locate({ boardIndex: r.dest, x: r.x, y: r.y }) }],
    })
  }
  return ok
}

/**
 * Where a passage takes the player (UI-SPEC §10.2): "Player arrives at the
 * purple passage at (54, 20) on board 4" with Locate, or "No matching passage
 * — the player appears at board 4's player position. [Add matching passage]"
 * (04 P-PASS-4). The scan is ZZT's (column-major, last match wins).
 */
export function PassageArrivalInfo({ boardIndex, statIndex, disabled }: PassageArrivalInfoProps) {
  const world = useStore((s) => s.doc.world)
  const arrival = passageArrival(world, boardIndex, statIndex)
  if (!arrival) return null
  if (arrival.kind === 'unreadable') {
    return <p className={shared.caption}>Board {arrival.dest} could not be decoded, so the arrival point is unknown.</p>
  }
  const destBoard = world.boards[arrival.dest]
  const where = boardLabel(destBoard, arrival.dest)
  const colour = passageColourWord(arrival.colour)
  const reopen = arrival.reopens ? (
    <p className={`${shared.caption} ${shared.caption_warning}`}>
      The destination board does not exist, so ZZT re-opens this board and moves the player within it.
    </p>
  ) : null
  if (arrival.kind === 'match') {
    return (
      <div className={shared.field}>
        {reopen}
        <div className={shared.row}>
          <p className={`${shared.text} ${shared.grow}`}>
            Player arrives at the {colour} passage at ({arrival.x}, {arrival.y}) on board {where}.
          </p>
          <Button
            size="sm"
            variant="ghost"
            icon={<LocateIcon size={14} aria-hidden="true" />}
            aria-label={`Locate the arrival passage on board ${arrival.dest}`}
            onClick={() => appStore.getState().view.locate({ boardIndex: arrival.dest, x: arrival.x, y: arrival.y })}
          >
            Locate
          </Button>
        </div>
        {arrival.count > 1 && (
          <p className={shared.caption}>
            Board {arrival.dest} has {arrival.count} {colour} passages; ZZT uses the right-most one (bottom-most in its column).
          </p>
        )}
      </div>
    )
  }
  return (
    <div className={shared.field}>
      {reopen}
      <p className={`${shared.text} ${shared.caption_warning}`}>
        No matching passage — the player appears at board {arrival.dest}'s player position ({arrival.x}, {arrival.y}).
      </p>
      {!arrival.reopens && arrival.dest !== boardIndex && (
        <div>
          <Button size="sm" variant="secondary" disabled={disabled} icon={<PlusIcon size={14} aria-hidden="true" />} onClick={() => runAddMatchingPassage(boardIndex, statIndex)}>
            Add matching passage
          </Button>
        </div>
      )}
    </div>
  )
}
