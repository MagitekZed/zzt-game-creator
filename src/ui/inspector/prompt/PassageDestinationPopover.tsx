import { useEffect, useMemo, useState } from 'react'
import type { World } from '../../../core/model'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../../core/model'
import { E } from '../../../core/elements'
import { addBoard, updateStat } from '../../../core/ops'
import { appStore, useStore } from '../../../state/store'
import type { PromptState } from '../../../state/types'
import { Popover } from '../../primitives'
import type { PopoverCloseReason, VirtualAnchor } from '../../primitives'
import { BoardList } from '../widgets/BoardPicker'
import { addMatchingPassage } from '../logic/passage'
import { mapBoard } from '../logic/worldEdit'
import { resolveInspectedStat } from '../tile/TileInspector'
import { applyWorld, reportError } from '../actions'
import { focusBoard } from '../../input'
import shared from '../Inspector.module.css'
import styles from './prompt.module.css'

/** The on-screen rectangle of a board cell, found from the board canvas in the board region (§10.4 "anchored to the tile"). */
export function cellAnchor(x: number, y: number): VirtualAnchor {
  return {
    getBoundingClientRect() {
      if (typeof document === 'undefined') return { x: 0, y: 0, width: 0, height: 0 }
      const region = document.querySelector('[data-region="board"]')
      let best: DOMRect | null = null
      for (const c of Array.from(region?.querySelectorAll('canvas') ?? [])) {
        const r = c.getBoundingClientRect()
        if (r.width <= 0 || r.height <= 0) continue
        // The board canvas has the board's 480:350 aspect.
        if (Math.abs(r.width / r.height - 480 / 350) > 0.05) continue
        if (!best || r.width * r.height > best.width * best.height) best = r
      }
      if (best) {
        const w = best.width / BOARD_WIDTH
        const h = best.height / BOARD_HEIGHT
        return { x: best.left + (x - 1) * w, y: best.top + (y - 1) * h, width: w, height: h }
      }
      const r = region?.getBoundingClientRect()
      if (r && r.width > 0) return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: 0, height: 0 }
      return { x: window.innerWidth / 2, y: window.innerHeight / 3, width: 0, height: 0 }
    },
  }
}

// Only one instance renders (it may be mounted by the RightDock and by the shell): the
// earliest mounted instance is the owner; when it unmounts the next one takes over.
interface Instance {
  readonly set: (mine: boolean) => void
}
const instances: Instance[] = []

function elect(): void {
  instances.forEach((inst, i) => inst.set(i === 0))
}

/** Whether some PassageDestinationPopover is mounted (the prompt follower makes room for one otherwise). */
export function passagePopoverMounted(): boolean {
  return instances.length > 0
}

function useSingleton(): boolean {
  const [mine, setMine] = useState(false)
  useEffect(() => {
    const me: Instance = { set: setMine }
    instances.push(me)
    elect()
    return () => {
      const i = instances.indexOf(me)
      if (i >= 0) instances.splice(i, 1)
      elect()
    }
  }, [])
  return mine
}

/** True when the prompt is asking for a passage destination. */
export function isPassageBoardStep(prompt: PromptState | null): prompt is PromptState {
  return !!prompt && prompt.element === E.PASSAGE && prompt.fields[prompt.step] === 'board'
}

/**
 * "Where does this passage lead?" (UI-SPEC §10.4): opens while a placement
 * prompt asks for a passage's destination, anchored to the tile. Picking a
 * board sets P3 (and optionally adds a matching passage there, then toasts
 * "[Go there]"), then accepts the step. Esc keeps the passage with its
 * current destination in Essentials mode and removes it in Always (ZZT)
 * mode.
 */
export function PassageDestinationPopover() {
  const mine = useSingleton()
  const prompt = useStore((s) => s.editor.placementPrompt)
  const mode = useStore((s) => s.prefs.placementPrompts)
  const experience = useStore((s) => s.prefs.experience)
  const matchingPref = useStore((s) => s.prefs.addMatchingPassage)
  const defaultMatching = matchingPref === 'auto' ? experience === 'basic' : matchingPref === 'on'
  const [matching, setMatching] = useState(defaultMatching)
  const active = mine && isPassageBoardStep(prompt)
  const key = active ? `${prompt.ref.boardIndex}:${prompt.ref.x}:${prompt.ref.y}` : ''
  useEffect(() => {
    if (key) setMatching(defaultMatching)
  }, [key, defaultMatching])
  const anchor = useMemo(() => (active ? cellAnchor(prompt.ref.x, prompt.ref.y) : null), [active, prompt])
  const value = useStore((s) => {
    if (!isPassageBoardStep(s.editor.placementPrompt)) return 0
    const ref = s.editor.placementPrompt.ref
    const b = s.doc.world.boards[ref.boardIndex]
    const i = b ? resolveInspectedStat(b, ref) : -1
    return i >= 0 && b ? b.stats[i].p3 : 0
  })
  if (!active || !anchor) return null
  const ref = prompt.ref

  const choose = (dest: number): void => {
    const s = appStore.getState()
    const board = s.doc.world.boards[ref.boardIndex]
    const statIndex = board ? resolveInspectedStat(board, ref) : -1
    if (!board || statIndex < 0) {
      s.editor.acceptPrompt()
      return
    }
    let added: { dest: number; x: number; y: number } | null = null
    let refusal: string | null = null
    applyWorld(`Passage leads to board ${dest}`, (w: World) => {
      const w1 = mapBoard(w, ref.boardIndex, (b) => updateStat(b, statIndex, { p3: dest }))
      if (!matching || dest === ref.boardIndex) return w1
      const r = addMatchingPassage(w1, ref.boardIndex, statIndex)
      if (!r.ok) {
        refusal = r.error
        return w1
      }
      added = { dest: r.dest, x: r.x, y: r.y }
      return r.world
    })
    appStore.getState().editor.advancePrompt()
    focusBoard()
    const done = added as { dest: number; x: number; y: number } | null
    const why = refusal as string | null
    if (done) {
      appStore.getState().view.toast({
        kind: 'success',
        message: `Added a matching passage on board ${done.dest} at (${done.x}, ${done.y}).`,
        actions: [{ label: 'Go there', run: () => appStore.getState().view.locate({ boardIndex: done.dest, x: done.x, y: done.y }) }],
      })
    } else if (why) {
      appStore.getState().view.showHud({ text: `No matching passage added: ${why}`, kind: 'warning' })
    }
  }

  const create = (): void => {
    let index = -1
    try {
      applyWorld('Add board', (w) => {
        const r = addBoard(w)
        if (!r.ok) throw new Error(r.error)
        index = r.index
        return r.world
      })
    } catch (e) {
      reportError(e)
    }
    if (index > 0) choose(index)
  }

  const onClose = (reason: PopoverCloseReason): void => {
    const ed = appStore.getState().editor
    if (!ed.placementPrompt) return
    if (reason === 'escape' && mode === 'always') ed.cancelPrompt()
    else ed.acceptPrompt()
    focusBoard()
  }

  return (
    <Popover open onClose={onClose} anchor={anchor} width={360} title="Where does this passage lead?" placement="right-start" returnFocus={false}>
      <div className={styles.popoverBody}>
        <BoardList
          value={value}
          mode="passage"
          label="Passage destination"
          onPick={choose}
          onCreate={create}
          footer={
            <label className={shared.checkbox}>
              <input type="checkbox" checked={matching} onChange={(e) => setMatching(e.target.checked)} />
              Add a matching passage there
            </label>
          }
        />
        <p className={styles.popoverHint}>
          {mode === 'always' ? 'Esc removes the passage (ZZT).' : `Esc keeps the passage leading to board ${value}${value === 0 ? ', the title screen' : ''}.`}
        </p>
      </div>
    </Popover>
  )
}
