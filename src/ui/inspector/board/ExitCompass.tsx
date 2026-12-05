import { useRef, useState } from 'react'
import type { World } from '../../../core/model'
import { EXIT_EAST, EXIT_NORTH, EXIT_SOUTH, EXIT_WEST, MAX_BOARDS } from '../../../core/model'
import { unicodeToBstr } from '../../../core/cp437'
import { addBoard, makeReciprocalExit, oppositeExit, setExit } from '../../../core/ops'
import { appStore, useStore } from '../../../state/store'
import { Button, cx } from '../../primitives'
import { ArrowRightIcon, BanIcon, PlusIcon, TwoWayIcon } from '../../icons'
import { BoardPicker } from '../widgets/BoardPicker'
import { BoardThumb } from '../widgets/BoardThumb'
import { EXIT_DIR_NAMES, boardLabel, boardTitle, capitalise } from '../logic/format'
import { addLinkedBoard, exitStatus, makeBoardExitsTwoWay } from '../logic/worldEdit'
import type { ExitStatus } from '../logic/worldEdit'
import { applyWorld } from '../actions'
import shared from '../Inspector.module.css'
import styles from './board.module.css'

const DIRS = [EXIT_NORTH, EXIT_WEST, EXIT_EAST, EXIT_SOUTH] as const

/** "Also set board 4's West exit to here?" — remembered answer (Yes by default). */
let lastReverseChoice: 'yes' | 'oneWay' = 'yes'

interface Pending {
  readonly dir: number
  readonly target: number
  /** The target's opposite exit before (0 = empty). */
  readonly reverse: number
}

function StatusGlyph({ st }: { st: ExitStatus }) {
  switch (st.kind) {
    case 'twoWay':
      return (
        <span className={cx(styles.status, styles.statusTwoWay)} title="Two-way: walking back returns here">
          <TwoWayIcon size={12} aria-label="two-way" role="img" />
        </span>
      )
    case 'oneWay':
      return (
        <span className={cx(styles.status, styles.statusOneWay)} title="One-way: walking back does not return here">
          <ArrowRightIcon size={12} aria-label="one-way" role="img" />
        </span>
      )
    case 'missing':
      return (
        <span className={cx(styles.status, styles.statusMissing)} title="Leads to a board that does not exist">
          <BanIcon size={12} aria-label="missing board" role="img" />
        </span>
      )
    case 'self':
      return (
        <span className={cx(styles.status, styles.statusOneWay)} title="Leads to this board: the player wraps to the opposite edge">
          <TwoWayIcon size={12} aria-label="wraps around" role="img" />
        </span>
      )
    default:
      return null
  }
}

export interface ExitCompassProps {
  boardIndex: number
  disabled?: boolean
}

/**
 * ExitCompass (UI-SPEC §10.3): this board's thumbnail in the centre and a
 * BoardPicker per side with a status glyph (⇄ two-way, → one-way, ✕
 * missing). Choosing a destination asks inline whether to set the reverse
 * exit too (and confirms replacing a reverse that leads elsewhere). Empty
 * sides offer "+ New board to the east" with an optional doorway in both
 * border walls. Footer: Make all exits two-way.
 */
export function ExitCompass({ boardIndex, disabled }: ExitCompassProps) {
  const world = useStore((s) => s.doc.world)
  const experience = useStore((s) => s.prefs.experience)
  const openDoorwayPref = useStore((s) => s.prefs.openDoorway)
  const eraseLeaves = useStore((s) => s.prefs.eraseLeaves)
  const [doorway, setDoorway] = useState(openDoorwayPref || experience === 'basic')
  const [pending, setPending] = useState<Pending | null>(null)
  /** Each side's wrapper, to put focus back on its BoardPicker after the inline reverse-exit question. */
  const sideRefs = useRef<Record<number, HTMLDivElement | null>>({})
  const board = world.boards[boardIndex]
  if (!board) return null
  const statuses = [0, 1, 2, 3].map((d) => exitStatus(world, boardIndex, d))
  const full = world.boards.length >= MAX_BOARDS

  const setOne = (dir: number, target: number): void => {
    const name = EXIT_DIR_NAMES[dir]
    const before = statuses[dir].target
    if (target === before) return
    const ok = applyWorld(
      target === 0 ? `Clear ${name} exit` : `${capitalise(name)} exit → board ${target}`,
      (w) => {
        const r = setExit(w, boardIndex, dir, target)
        if (!r.ok) throw new Error(r.error)
        return r.world
      },
      { boardIndex, coalesceKey: `exit:${boardIndex}:${dir}`, coalesceWindowMs: 60_000 },
    )
    if (!ok || target === 0 || target === boardIndex || boardIndex === 0) {
      setPending(null)
      return
    }
    const t = appStore.getState().doc.world.boards[target]
    if (!t || t.parseError !== undefined) {
      setPending(null)
      return
    }
    const reverse = t.info.exits[oppositeExit(dir)] ?? 0
    setPending(reverse === boardIndex ? null : { dir, target, reverse })
  }

  /** Focus the side's exit picker (the Yes/One-way buttons are about to unmount with focus in them). */
  const focusSide = (dir: number): void => {
    sideRefs.current[dir]?.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"]')?.focus({ preventScroll: true })
  }

  const answer = (yes: boolean): void => {
    const p = pending
    setPending(null)
    if (!p) return
    focusSide(p.dir)
    lastReverseChoice = yes ? 'yes' : 'oneWay'
    if (!yes) return
    applyWorld(
      `${capitalise(EXIT_DIR_NAMES[p.dir])} exit → board ${p.target} (two-way)`,
      (w) => {
        const r = makeReciprocalExit(w, boardIndex, p.dir)
        if (!r.ok) throw new Error(r.error)
        return r.world
      },
      { boardIndex, coalesceKey: `exit:${boardIndex}:${p.dir}`, coalesceWindowMs: 60_000 },
    )
  }

  const createBoard = (): number | null => {
    let index: number | null = null
    applyWorld('Add board', (w: World) => {
      const r = addBoard(w)
      if (!r.ok) throw new Error(r.error)
      index = r.index
      return r.world
    })
    return index
  }

  const addLinked = (dir: number): void => {
    const name = EXIT_DIR_NAMES[dir]
    const title = unicodeToBstr(`${capitalise(name)} of ${boardTitle(board)}`.slice(0, 50)).value
    let made: { index: number; twoWay: boolean } | null = null
    applyWorld(
      `New board to the ${name}`,
      (w) => {
        const r = addLinkedBoard(w, boardIndex, dir, { title, doorway, ...(eraseLeaves === 'zero' ? { eraseColour: 0 } : {}) })
        if (!r.ok) throw new Error(r.error)
        made = { index: r.index, twoWay: r.twoWay }
        return r.world
      },
      { boardIndex },
    )
    const m = made as { index: number; twoWay: boolean } | null
    if (m) {
      const label = boardLabel(appStore.getState().doc.world.boards[m.index], m.index)
      appStore.getState().view.toast({
        kind: 'success',
        message: `Added board ${label} to the ${name}, linked ${m.twoWay ? 'both ways' : 'one way (no exit can lead back to the title screen)'}.`,
        actions: [{ label: 'Go there', run: () => appStore.getState().editor.switchBoard(m.index, { via: 'nav' }) }],
      })
    }
  }

  const twoWay = (): void => {
    const r = makeBoardExitsTwoWay(appStore.getState().doc.world, boardIndex)
    if (r.made > 0) applyWorld('Make exits two-way', () => r.world, { boardIndex })
    const s = appStore.getState()
    if (r.skipped > 0) s.view.showHud({ text: `${r.skipped} exit${r.skipped === 1 ? '' : 's'} left one-way: the other board's exit leads elsewhere.`, kind: 'warning' })
    else if (r.made === 0) s.view.showHud({ text: 'All exits are already two-way.', kind: 'info' })
  }

  const side = (dir: number) => {
    const st = statuses[dir]
    const name = EXIT_DIR_NAMES[dir]
    return (
      <div
        className={cx(styles.side, styles[`side_${name}`])}
        key={dir}
        ref={(el) => {
          sideRefs.current[dir] = el
        }}
      >
        <span className={styles.sideLabel}>{name[0].toUpperCase()}</span>
        <BoardPicker
          mode="exit"
          label={`${capitalise(name)} exit`}
          value={st.target}
          disabled={disabled}
          className={styles.sidePicker}
          compact={dir === EXIT_WEST || dir === EXIT_EAST}
          leading={<StatusGlyph st={st} />}
          onCreateBoard={createBoard}
          onChange={(i) => setOne(dir, i)}
        />
      </div>
    )
  }

  const oneWay = statuses.filter((s) => s.kind === 'oneWay' || s.kind === 'missing')
  const empty = DIRS.filter((d) => statuses[d].kind === 'none')

  return (
    <div className={styles.compassWrap} data-tour="exits">
      <div className={styles.compass} role="group" aria-label="Board exits">
        {side(EXIT_NORTH)}
        {side(EXIT_WEST)}
        <div className={styles.centre}>
          <BoardThumb boardIndex={boardIndex} width={120} height={50} label={`This board, ${boardLabel(board, boardIndex)}`} />
        </div>
        {side(EXIT_EAST)}
        {side(EXIT_SOUTH)}
      </div>

      {pending && (
        <div className={`${shared.banner} ${shared.banner_info}`} role="group" aria-label="Reverse exit">
          <span className={shared.bannerText}>
            {pending.reverse === 0
              ? `Also set board ${pending.target}'s ${capitalise(EXIT_DIR_NAMES[oppositeExit(pending.dir)])} exit to here?`
              : `Board ${pending.target}'s ${EXIT_DIR_NAMES[oppositeExit(pending.dir)]} exit leads to ${boardLabel(world.boards[pending.reverse], pending.reverse)}. Replace with ${boardIndex}?`}
          </span>
          <Button size="sm" variant={lastReverseChoice === 'yes' ? 'primary' : 'secondary'} autoFocus={lastReverseChoice === 'yes'} onClick={() => answer(true)}>
            {pending.reverse === 0 ? 'Yes' : 'Replace'}
          </Button>
          <Button size="sm" variant={lastReverseChoice === 'oneWay' ? 'primary' : 'secondary'} autoFocus={lastReverseChoice === 'oneWay'} onClick={() => answer(false)}>
            One-way
          </Button>
        </div>
      )}

      {oneWay.map((st) => {
        const name = EXIT_DIR_NAMES[st.dir]
        if (st.kind === 'missing') {
          return (
            <div className={shared.row} key={`m${st.dir}`}>
              <p className={`${shared.caption} ${shared.caption_blocker} ${shared.grow}`}>
                {capitalise(name)} exit leads to board {st.target}, which doesn't exist; walking off this edge wraps around.
              </p>
              <Button size="sm" variant="secondary" disabled={disabled} onClick={() => setOne(st.dir, 0)}>
                Clear
              </Button>
            </div>
          )
        }
        return (
          <div className={shared.row} key={`o${st.dir}`}>
            <p className={`${shared.caption} ${shared.caption_warning} ${shared.grow}`}>
              {capitalise(name)} → {st.target} is one-way
              {st.reverse !== 0 ? ` (board ${st.target}'s ${EXIT_DIR_NAMES[oppositeExit(st.dir)]} exit leads to ${st.reverse})` : ''}.
            </p>
            {st.canMakeTwoWay && st.reverse === 0 && (
              <Button
                size="sm"
                variant="secondary"
                disabled={disabled}
                onClick={() =>
                  applyWorld(`${capitalise(name)} exit two-way`, (w) => {
                    const r = makeReciprocalExit(w, boardIndex, st.dir)
                    if (!r.ok) throw new Error(r.error)
                    return r.world
                  }, { boardIndex })
                }
              >
                Make two-way
              </Button>
            )}
          </div>
        )
      })}
      {boardIndex === 0 && statuses.some((s) => s.target !== 0) && (
        <p className={shared.caption}>Exits from the title screen are always one-way: no exit can lead back to board 0.</p>
      )}

      {empty.length > 0 && (
        <div className={styles.newBoards}>
          <div className={styles.newBoardButtons}>
            {empty.map((d) => (
              <Button
                key={d}
                size="sm"
                variant="ghost"
                disabled={disabled || full}
                disabledReason={full ? "This world already has 101 boards, ZZT's limit." : undefined}
                icon={<PlusIcon size={14} aria-hidden="true" />}
                onClick={() => addLinked(d)}
              >
                New board to the {EXIT_DIR_NAMES[d]}
              </Button>
            ))}
          </div>
          <label className={shared.checkbox}>
            <input type="checkbox" checked={doorway} onChange={(e) => setDoorway(e.target.checked)} disabled={disabled} />
            Open a doorway in both border walls
          </label>
        </div>
      )}

      <div>
        <Button size="sm" variant="secondary" disabled={disabled || boardIndex === 0} disabledReason={boardIndex === 0 ? 'No exit can lead back to the title screen.' : undefined} icon={<TwoWayIcon size={14} aria-hidden="true" />} onClick={twoWay}>
          Make all exits two-way
        </Button>
      </div>
    </div>
  )
}
