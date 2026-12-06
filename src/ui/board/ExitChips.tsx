/**
 * ExitChips (UI-SPEC §5.2): one chip per board-edge exit in the 28 px zone
 * outside the rulers. N/S centred "↑ 2 · Forest path"; W/E compact "← 5" /
 * "7 →" with the title in a tooltip. Two-way / one-way (P-EXIT-2, --warn,
 * inline ⇄ to make it two-way) / missing (P-EXIT-1, --block). Click goes
 * there; Alt+click edits the exit. With no exit, hovering within 48 px of
 * that edge shows a ghost "+ Exit" chip opening a board picker with
 * "+ New board here". Ctrl+Arrow toward an edge without an exit shows a
 * ghost "No exit north · set it in Board (Shift+I)" chip for 1200 ms.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import { MAX_BOARDS } from '../../core/model'
import type { World } from '../../core/model'
import { makeReciprocalExit, setExit } from '../../core/ops'
import { appStore, useStore } from '../../state/store'
import { addLinkedBoard as addLinkedBoardOp } from '../boards/boardOps'
import { useCommandKeyLabel } from '../input'
import { Menu, Tooltip } from '../primitives'
import type { MenuEntry } from '../primitives'
import { ArrowRightIcon, PlusIcon, TwoWayIcon } from '../icons'
import { boardUiStore } from './boardUiStore'
import { EXIT_ARROWS, EXIT_DIRS, EXIT_NAMES, boardTitleText, exitChip, oppositeDir } from './exits'
import type { ExitChipModel, ExitDir } from './exits'
import styles from './BoardViewport.module.css'

/** Pointer distance from an edge that reveals the ghost "+ Exit" chip (§5.2). */
export const GHOST_EDGE_PX = 48

const DIR_CLASS: Readonly<Record<ExitDir, string>> = { 0: 'chipN', 1: 'chipS', 2: 'chipW', 3: 'chipE' }

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Chip text per §5.2. */
export function chipText(c: ExitChipModel): string {
  const arrow = EXIT_ARROWS[c.dir]
  const vertical = c.dir === 0 || c.dir === 1
  if (c.state === 'missing') return vertical ? `${arrow} #${c.target} (missing)` : c.dir === 2 ? `${arrow} #${c.target}?` : `#${c.target}? ${arrow}`
  if (vertical) return `${arrow} ${c.target}${c.title ? ` · ${c.title}` : ''}`
  return c.dir === 2 ? `${arrow} ${c.target}` : `${c.target} ${arrow}`
}

/** Tooltip / accessible description per state. */
export function chipDescription(c: ExitChipModel, boardIndex: number): string {
  const name = EXIT_NAMES[c.dir]
  if (c.state === 'missing') return `Exit ${name} leads to board ${c.target}, which doesn't exist: the player wraps to the opposite edge. Alt+click to change it.`
  const to = `board ${c.target}${c.title ? ` · ${c.title}` : ''}`
  if (c.state === 'oneWay') {
    const back = c.back === 0 ? `Board ${c.target} doesn't lead back` : `Board ${c.target}'s ${EXIT_NAMES[oppositeDir(c.dir)]} exit leads to board ${c.back}, not here`
    return `Exit ${name} to ${to}. ${back}${c.canMakeTwoWay ? ' · click ⇄ to make two-way' : ''}.`
  }
  if (c.target === boardIndex) return `Exit ${name} wraps around to this board's opposite edge.`
  return `Exit ${name} to ${to}. Alt+click to change it.`
}

function applyExit(label: string, fn: (w: World) => { ok: true; world: World } | { ok: false; error: string }): void {
  const s = appStore.getState()
  let error = ''
  s.doc.apply(label, (w) => {
    const r = fn(w)
    if (!r.ok) {
      error = r.error
      return w
    }
    return r.world
  })
  if (error) appStore.getState().view.showHud({ text: error, kind: 'refusal' })
}

/** Set this board's exit `dir` to `target`, making it two-way when the destination's opposite exit is free. */
export function chooseExit(boardIndex: number, dir: ExitDir, target: number): void {
  const w = appStore.getState().doc.world
  const dest = w.boards[target]
  const reciprocal = target !== 0 && target !== boardIndex && boardIndex !== 0 && dest !== undefined && dest.parseError === undefined && (dest.info.exits[oppositeDir(dir)] ?? 0) === 0
  const label = target === 0 ? `Remove exit ${EXIT_NAMES[dir]}` : `Exit ${EXIT_NAMES[dir]} → board ${target}`
  applyExit(label, (world) => setExit(world, boardIndex, dir, target, { reciprocal }))
}

/**
 * "+ New board here" (§5.2, §10.3): the Boards package's addLinkedBoard, so
 * every entry point makes the same board — a ZZT default board inserted
 * after this one, linked both ways, with a doorway in both border walls when
 * Settings › "Open doorway for new linked boards" is on, board-indexed
 * metadata remapped, and the view following to the new board. Named
 * "East of <this board>". The title screen can't be linked back to, so the
 * Boards op refuses board 0 (HUD).
 *
 * The picker offers it on an edge that already has an exit too (a missing
 * exit, P-EXIT-1, or Alt+click on any exit), and there it replaces that exit
 * (r5-5) in the same single undo step (`replaceExisting`). A refusal (board 0,
 * a full world, a lock) leaves the exit as it was and shows the HUD.
 */
export function addLinkedBoard(boardIndex: number, dir: ExitDir): void {
  const get = appStore.getState
  const world = get().doc.world
  const here = boardTitleText(world, boardIndex) || `board ${boardIndex}`
  const out = addLinkedBoardOp(get, boardIndex, dir, { title: `${capital(EXIT_NAMES[dir])} of ${here}`, replaceExisting: true })
  if (out.ok) get().view.showHud({ text: `Board ${out.value} added to the ${EXIT_NAMES[dir]}`, kind: 'info' })
}

interface PickerState {
  readonly dir: ExitDir
  readonly anchor: HTMLElement
}

export function ExitChips() {
  const boardIndex = useStore((s) => s.editor.boardIndex)
  const world = useStore((s) => s.doc.world)
  const crossfade = useStore((s) => s.prefs.boardSwitchCrossfade)
  const chips = useMemo(() => EXIT_DIRS.map((d) => exitChip(world, boardIndex, d)), [world, boardIndex])
  const [near, setNear] = useState<ExitDir | null>(null)
  const [noExit, setNoExit] = useState<ExitDir | null>(null)
  const [picker, setPicker] = useState<PickerState | null>(null)
  const boardKey = useCommandKeyLabel('inspector.boardTab')
  const readOnly = world.boards[boardIndex]?.parseError !== undefined

  // Ghost chip on hover near an edge without an exit.
  const chipsRef = useRef(chips)
  chipsRef.current = chips
  useEffect(() => {
    const onMove = (e: PointerEvent): void => {
      const g = boardUiStore.getState().geometry
      if (!g) return
      const inWell = e.clientX >= g.well.x && e.clientX <= g.well.x + g.well.width && e.clientY >= g.well.y && e.clientY <= g.well.y + g.well.height
      let found: ExitDir | null = null
      if (inWell) {
        const bx = e.clientX - g.boardClientX
        const by = e.clientY - g.boardClientY
        const bw = g.cellW * 60
        const bh = g.cellH * 25
        const reach = GHOST_EDGE_PX + 44
        const withinX = bx >= -reach && bx <= bw + reach
        const withinY = by >= -reach && by <= bh + reach
        const candidates: Array<[ExitDir, number]> = []
        if (withinX && by < GHOST_EDGE_PX && by > -reach) candidates.push([0, Math.abs(by)])
        if (withinX && by > bh - GHOST_EDGE_PX && by < bh + reach) candidates.push([1, Math.abs(by - bh)])
        if (withinY && bx < GHOST_EDGE_PX && bx > -reach) candidates.push([2, Math.abs(bx)])
        if (withinY && bx > bw - GHOST_EDGE_PX && bx < bw + reach) candidates.push([3, Math.abs(bx - bw)])
        candidates.sort((a, b) => a[1] - b[1])
        const first = candidates.find(([d]) => chipsRef.current[d].state === 'none')
        found = first ? first[0] : null
      }
      setNear((n) => (n === found ? n : found))
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => window.removeEventListener('pointermove', onMove)
  }, [])

  // Ctrl+Arrow toward an edge with no exit (WP0a's followExit shows "No exit north · …").
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsub = appStore.subscribe(
      (s) => s.view.hud,
      (h) => {
        const m = h ? /^No exit (north|south|west|east)\b/.exec(h.text) : null
        if (!m) return
        const dir = EXIT_DIRS.find((d) => EXIT_NAMES[d] === m[1]) ?? null
        setNoExit(dir)
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => setNoExit(null), 1200)
      },
    )
    return () => {
      unsub()
      if (timer) clearTimeout(timer)
    }
  }, [])
  useEffect(() => setPicker(null), [boardIndex])

  const go = (c: ExitChipModel, e: ReactMouseEvent<HTMLButtonElement>): void => {
    if (e.altKey || c.state === 'missing') {
      if (!readOnly) setPicker({ dir: c.dir, anchor: e.currentTarget })
      return
    }
    if (c.target > 0 && c.target < appStore.getState().doc.world.boards.length) appStore.getState().editor.switchBoard(c.target, { via: 'exit' })
  }

  const pickerItems = (dir: ExitDir): MenuEntry[] => {
    const current = world.boards[boardIndex]?.info.exits[dir] ?? 0
    const items: MenuEntry[] = [{ type: 'label', label: `Exit ${EXIT_NAMES[dir]} leads to…` }]
    world.boards.forEach((_, i) => {
      if (i === 0) return
      const t = boardTitleText(world, i)
      items.push({
        id: `board-${i}`,
        label: `${i} · ${t || 'Untitled'}${i === boardIndex ? ' (wraps to this board)' : ''}`,
        textValue: `${i} ${t}`,
        checked: current === i,
        radio: true,
        onSelect: () => chooseExit(boardIndex, dir, i),
      })
    })
    items.push({ type: 'separator' })
    // The title screen can't be linked both ways (no exit can lead back to board 0), so the Boards op refuses it.
    items.push({ id: 'new', label: '+ New board here', icon: <PlusIcon />, disabled: world.boards.length >= MAX_BOARDS || boardIndex === 0, onSelect: () => addLinkedBoard(boardIndex, dir) })
    if (current !== 0) items.push({ id: 'none', label: 'No exit', danger: true, onSelect: () => chooseExit(boardIndex, dir, 0) })
    return items
  }

  return (
    <>
      {chips.map((c) => {
        const cls = `${styles.chipSlot} ${styles[DIR_CLASS[c.dir]]}`
        if (c.state === 'none') {
          if (noExit === c.dir) {
            return (
              <div key={c.dir} className={cls}>
                <span className={`${styles.chip} ${styles.chipGhost}`} role="status">
                  No exit {EXIT_NAMES[c.dir]} · set it in Board{boardKey ? ` (${boardKey})` : ''}
                </span>
              </div>
            )
          }
          if (near !== c.dir || readOnly) return null
          return (
            <div key={c.dir} className={cls}>
              <button
                type="button"
                className={`${styles.chip} ${styles.chipGhost}`}
                aria-label={`Add an exit ${EXIT_NAMES[c.dir]}`}
                onClick={(e) => setPicker({ dir: c.dir, anchor: e.currentTarget })}
              >
                + Exit
              </button>
            </div>
          )
        }
        const stateCls = c.state === 'oneWay' ? styles.chipOneWay : c.state === 'missing' ? styles.chipMissing : ''
        const vertical = c.dir === 0 || c.dir === 1
        const desc = chipDescription(c, boardIndex)
        return (
          <div key={`${boardIndex}-${c.dir}`} className={`${cls} ${crossfade ? styles.crossfade : ''}`}>
            <Tooltip content={desc} describe={false}>
              <button type="button" className={`${styles.chip} ${stateCls} ${vertical ? styles.chipWide : ''}`} aria-label={desc} onClick={(e) => go(c, e)} data-exit={EXIT_NAMES[c.dir]} data-state={c.state}>
                {c.state === 'oneWay' && <ArrowRightIcon size={12} aria-hidden />}
                <span className={styles.chipText}>{chipText(c)}</span>
              </button>
            </Tooltip>
            {c.state === 'oneWay' && c.canMakeTwoWay && !readOnly && (
              <Tooltip content="Make two-way" describe={false}>
                <button
                  type="button"
                  className={`${styles.chip} ${styles.chipTwoWay}`}
                  aria-label={`Make exit ${EXIT_NAMES[c.dir]} two-way`}
                  onClick={() => applyExit(`Make exit ${EXIT_NAMES[c.dir]} two-way`, (w) => makeReciprocalExit(w, boardIndex, c.dir))}
                >
                  <TwoWayIcon size={12} aria-hidden />
                </button>
              </Tooltip>
            )}
          </div>
        )
      })}
      <Menu
        open={picker !== null}
        anchor={picker?.anchor ?? null}
        items={picker ? pickerItems(picker.dir) : []}
        onClose={() => setPicker(null)}
        aria-label="Choose exit destination"
        maxWidth={320}
      />
    </>
  )
}
