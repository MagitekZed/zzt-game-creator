/**
 * Per-element stat editors (UI-SPEC §10.2 table) and the registry mapping
 * element IDs to them. Every editor reports field changes through
 * `onChange(patch, field)`; the Tile inspector turns them into core
 * updateStat calls (coalesced per field).
 */

import { useEffect, useState } from 'react'
import type { ComponentType } from 'react'
import { useStore as useZustandStore } from 'zustand'
import type { Stat } from '../../../core/model'
import { E, getElement } from '../../../core/elements'
import type { StatPatch } from '../../../core/ops'
import { addBoard } from '../../../core/ops'
import { appStore, useStore } from '../../../state/store'
import type { CellRef } from '../../../state/types'
import { inspectorRequestStore, takeInspectorFieldRequest } from '../../../state/validation/inspectorRequest'
import { Button, NumberField, Segmented, Switch } from '../../primitives'
import { ArrowRightIcon, CodeIcon, EyeIcon, LocateIcon, MapPinIcon, UnlinkIcon } from '../../icons'
import { ParamSlider } from '../widgets/ParamSlider'
import { DirectionPad } from '../widgets/DirectionPad'
import { BulletTypeToggle, bulletTypeOf, withBulletType } from '../widgets/BulletTypeToggle'
import { CharPicker } from '../widgets/CharPicker'
import { BoardPicker } from '../widgets/BoardPicker'
import { PassageArrivalInfo } from '../widgets/PassageArrivalInfo'
import { PromptFieldFrame } from '../prompt/PromptFieldFrame'
import { armMovePlayer } from '../../palette'
import { focusBoard, pushKeyLayer } from '../../input'
import { WALK_DIRECTION, elementNote, paramSpecs, sliderStored, sliderWrite } from '../logic/params'
import type { ParamSpec } from '../logic/params'
import { directionOf } from '../logic/format'
import type { ShownProblem } from '../logic/diagnostics'
import { fieldOfProblem } from '../logic/diagnostics'
import { applyWorld, locateStat, openCode } from '../actions'
import shared from '../Inspector.module.css'

export type EditField = keyof StatPatch | 'step' | 'bulletType'

export interface StatEditorProps {
  boardIndex: number
  statIndex: number
  stat: Stat
  element: number
  /** The inspected cell (placement prompts target it). */
  cell: CellRef
  expert: boolean
  disabled: boolean
  problems: readonly ShownProblem[]
  onChange: (patch: StatPatch, field: EditField, label: string) => void
}

function problemText(problems: readonly ShownProblem[], field: string): string | undefined {
  const p = problems.find((x) => fieldOfProblem(x) === field)
  return p ? p.explanation : undefined
}

/** Captions for direction problems (S-STEP), in their severity colour. */
function StepProblems({ problems }: { problems: readonly ShownProblem[] }) {
  const list = problems.filter((x) => fieldOfProblem(x) === 'step')
  return (
    <>
      {list.map((x) => (
        <p key={x.id} className={`${shared.caption} ${shared[`caption_${x.level}`]}`}>
          {x.title}
        </p>
      ))}
    </>
  )
}

/** One parameter widget from a ParamSpec. */
function ParamWidget({ spec, p }: { spec: ParamSpec; p: StatEditorProps }) {
  const name = getElement(p.element).displayName
  if (spec.kind === 'slider') {
    const raw = p.stat[spec.field]
    const stored = sliderStored(spec, raw)
    return (
      <PromptFieldFrame field={spec.field} cell={p.cell}>
        <ParamSlider
          label={spec.label}
          prompt={spec.prompt}
          ends={spec.ends}
          value={stored}
          rawMax={spec.mask ?? 255}
          field={spec.field.toUpperCase()}
          showRaw={p.expert}
          help={spec.help(stored)}
          warning={problemText(p.problems, spec.field)}
          disabled={p.disabled}
          onChange={(v) => p.onChange({ [spec.field]: sliderWrite(spec, raw, v) }, spec.field, `${name} ${spec.label.toLowerCase()} ${v + 1}`)}
        />
      </PromptFieldFrame>
    )
  }
  if (spec.kind === 'direction') {
    const dir = directionOf(p.stat.stepX, p.stat.stepY)
    return (
      <PromptFieldFrame field="direction" cell={p.cell}>
        <div className={shared.field}>
          <span className={shared.label} title={spec.prompt ? `ZZT prompt: ${spec.prompt}` : undefined}>
            {spec.label}
          </span>
          <DirectionPad
            label={`${name}: ${spec.label}`}
            stepX={p.stat.stepX}
            stepY={p.stat.stepY}
            allowIdle={spec.allowIdle}
            meaning={spec.meaning(dir)}
            disabled={p.disabled}
            onChange={(s) => p.onChange(s, 'step', `${name} direction`)}
          />
          <StepProblems problems={p.problems} />
        </div>
      </PromptFieldFrame>
    )
  }
  return (
    <PromptFieldFrame field="bulletType" cell={p.cell}>
      <div className={shared.row}>
        <span className={shared.label} title={spec.prompt ? `ZZT prompt: ${spec.prompt}` : undefined}>
          {spec.label}
        </span>
        <BulletTypeToggle
          value={bulletTypeOf(p.stat.p2)}
          disabled={p.disabled}
          onChange={(t) => p.onChange({ p2: withBulletType(p.stat.p2, t) }, 'bulletType', `${name} fires ${t}`)}
        />
      </div>
    </PromptFieldFrame>
  )
}

/** Generic editor: the element's prompt-driven parameters (§10.2 rows for creatures, duplicator, blink wall, transporter, pusher…). */
export function ParamsEditor(p: StatEditorProps) {
  const specs = paramSpecs(p.element)
  return (
    <>
      {specs.map((spec, i) => (
        <ParamWidget key={`${spec.kind}-${i}`} spec={spec} p={p} />
      ))}
      {(p.element === E.CENTIPEDE_HEAD || p.element === E.CENTIPEDE_SEGMENT) && <CentipedeLinks {...p} />}
    </>
  )
}

/** Leader / Follower as read-only links with Go (§10.2; editable in Advanced). */
export function CentipedeLinks(p: StatEditorProps) {
  const board = useStore((s) => s.doc.world.boards[p.boardIndex])
  const link = (label: string, idx: number) => {
    const target = idx >= 0 ? board?.stats[idx] : undefined
    return (
      <div className={shared.row}>
        <span className={shared.label} style={{ width: 64 }}>
          {label}
        </span>
        <span className={`${shared.value} ${shared.grow}`}>
          {idx < 0 ? 'none' : target ? `#${idx} at (${target.x}, ${target.y})` : `#${idx} (missing)`}
        </span>
        {target && (
          <Button size="sm" variant="ghost" icon={<ArrowRightIcon size={14} aria-hidden="true" />} onClick={() => locateStat(p.boardIndex, idx)} aria-label={`Go to ${label.toLowerCase()} #${idx}`}>
            Go
          </Button>
        )}
      </div>
    )
  }
  return (
    <div className={shared.field}>
      {link('Leader', p.stat.leader)}
      {link('Follower', p.stat.follower)}
      {(p.stat.leader !== -1 || p.stat.follower !== -1) && (
        <div>
          <Button
            size="sm"
            variant="ghost"
            icon={<UnlinkIcon size={14} aria-hidden="true" />}
            disabled={p.disabled}
            onClick={() => p.onChange({ leader: -1, follower: -1 }, 'leader', 'Unlink centipede')}
          >
            Normalize links
          </Button>
          <p className={shared.caption}>Unlinks this part (−1), as ZZT's editor writes it; the head re-links the chain on its first moves.</p>
        </div>
      )}
    </div>
  )
}

/** Object (36): Character (P1), Locked at start (P2 ≠ 0). Program and walk direction live in their own sections. */
export function ObjectEditor(p: StatEditorProps) {
  return (
    <>
      <PromptFieldFrame field="p1" cell={p.cell}>
        <div className={shared.field}>
          <span className={shared.label} title="ZZT prompt: Character?">
            Character
          </span>
          <CharPicker
            label="Character"
            value={p.stat.p1}
            attr={0x0f}
            disabled={p.disabled}
            onChange={(c) => p.onChange({ p1: c }, 'p1', `Object character ${c}`)}
          />
        </div>
      </PromptFieldFrame>
      <div className={shared.field}>
        <Switch
          checked={p.stat.p2 !== 0}
          disabled={p.disabled}
          label="Locked at start"
          description={p.stat.p2 !== 0 ? "Won't respond to touch or messages from other objects until it runs #unlock." : 'Responds to touch and messages.'}
          onChange={(v) => p.onChange({ p2: v ? 1 : 0 }, 'p2', v ? 'Lock object' : 'Unlock object')}
        />
      </div>
    </>
  )
}

/** Walk direction for objects (Advanced section). */
export function ObjectWalkField(p: StatEditorProps) {
  const dir = directionOf(p.stat.stepX, p.stat.stepY)
  return (
    <div className={shared.field}>
      <span className={shared.label}>{WALK_DIRECTION.label}</span>
      <DirectionPad
        label="Object walk direction"
        stepX={p.stat.stepX}
        stepY={p.stat.stepY}
        allowIdle
        meaning={WALK_DIRECTION.meaning(dir)}
        disabled={p.disabled}
        onChange={(s) => p.onChange(s, 'step', 'Object walk direction')}
      />
    </div>
  )
}

/** Passage (11): Leads to (P3) + arrival + Go to destination. */
export function PassageEditor(p: StatEditorProps) {
  const count = useStore((s) => s.doc.world.boards.length)
  const dest = p.stat.p3
  // P-PASS-2 "Choose destination…" (state/validation fixes): open the Leads to picker once per request.
  const request = useZustandStore(inspectorRequestStore, (s) => s.request)
  const [openRequest, setOpenRequest] = useState<number | undefined>(undefined)
  useEffect(() => {
    if (!request || request.boardIndex !== p.boardIndex || request.statIndex !== p.statIndex || request.field !== 'p3') return
    if (takeInspectorFieldRequest(p.boardIndex, p.statIndex, 'p3')) setOpenRequest(request.nonce)
  }, [request, p.boardIndex, p.statIndex])
  const createBoard = (): number | null => {
    let index: number | null = null
    applyWorld('Add board', (w) => {
      const r = addBoard(w)
      if (!r.ok) {
        appStore.getState().view.showHud({ text: r.error, kind: 'refusal' })
        return w
      }
      index = r.index
      return r.world
    })
    return index
  }
  return (
    <>
      <PromptFieldFrame field="board" cell={p.cell} autoFocus={false}>
        <div className={shared.field}>
          <span className={shared.label} title="ZZT prompt: Room thru passage?">
            Leads to
          </span>
          <BoardPicker
            mode="passage"
            label="Leads to"
            value={dest}
            disabled={p.disabled}
            onCreateBoard={createBoard}
            openRequest={openRequest}
            onChange={(i) => p.onChange({ p3: i }, 'p3', `Passage leads to board ${i}`)}
          />
          {dest === 0 && <p className={`${shared.caption} ${shared.caption_warning}`}>Board 0 is the title screen, not “nowhere”.</p>}
          {dest >= count && <p className={`${shared.caption} ${shared.caption_warning}`}>Board {dest} does not exist.</p>}
        </div>
      </PromptFieldFrame>
      <PassageArrivalInfo boardIndex={p.boardIndex} statIndex={p.statIndex} disabled={p.disabled} />
      {dest < count && dest !== p.boardIndex && (
        <div>
          <Button
            size="sm"
            variant="secondary"
            icon={<MapPinIcon size={14} aria-hidden="true" />}
            onClick={() => appStore.getState().editor.switchBoard(dest, { via: 'passage' })}
          >
            Go to destination
          </Button>
        </div>
      )}
    </>
  )
}

/** Player (4): position (read-only), Move player…, speed note. */
export function PlayerEditor(p: StatEditorProps) {
  return (
    <div className={shared.field}>
      <div className={shared.row}>
        <span className={shared.label}>Position</span>
        <span className={`${shared.value} ${shared.grow}`}>
          ({p.stat.x}, {p.stat.y})
        </span>
        <Button
          size="sm"
          variant="secondary"
          disabled={p.disabled}
          icon={<LocateIcon size={14} aria-hidden="true" />}
          onClick={() => {
            // WP4's one-shot move-player pointer (same as the palette's Player row, ZZT's F1 Z):
            // Player brush + Pencil until the player has moved, then the previous brush returns; Esc cancels.
            armMovePlayer(appStore, { pushLayer: (close) => pushKeyLayer({ id: 'inspector.movePlayer', close }) })
            focusBoard()
          }}
        >
          Move player…
        </Button>
      </div>
    </div>
  )
}

/** Scroll (10): Edit text, Preview window. */
export function ScrollEditor(p: StatEditorProps) {
  return (
    <div className={`${shared.row} ${shared.wrap}`}>
      <Button size="sm" variant="secondary" icon={<CodeIcon size={14} aria-hidden="true" />} onClick={() => openCode(p.boardIndex, p.statIndex)}>
        Edit text
      </Button>
      <Button
        size="sm"
        variant="ghost"
        icon={<EyeIcon size={14} aria-hidden="true" />}
        onClick={() => {
          openCode(p.boardIndex, p.statIndex)
          const c = appStore.getState().code
          if (!c.previewOpen) c.toggle('previewOpen')
        }}
      >
        Preview window
      </Button>
    </div>
  )
}

/** Star (15, NS): Direction (Step), Lifetime (P2). */
export function StarEditor(p: StatEditorProps) {
  return (
    <>
      <ParamsEditor {...p} />
      <div className={shared.field}>
        <NumberField
          label="Lifetime (P2)"
          value={p.stat.p2}
          min={0}
          max={255}
          stepper
          disabled={p.disabled}
          onChange={(v) => p.onChange({ p2: v }, 'p2', `Star lifetime ${v}`)}
        />
        <p className={`${shared.caption} ${p.stat.p2 === 0 ? shared.caption_warning : ''}`}>
          {p.stat.p2 === 0 ? 'Lifetime 0 wraps to 255: the star lives 255 more ticks.' : `Counts down each tick; the star dies at 0. Thrown stars start at 100.`}
        </p>
      </div>
    </>
  )
}

/** Bullet (18, NS): Source (P1), Direction (Step). */
export function BulletEditor(p: StatEditorProps) {
  return (
    <>
      <div className={shared.row}>
        <span className={shared.label}>Source</span>
        <Segmented<'player' | 'enemy'>
          size="sm"
          aria-label="Bullet source"
          value={p.stat.p1 === 0 ? 'player' : 'enemy'}
          disabled={p.disabled}
          options={[
            { value: 'player', label: 'Player', tooltip: 'Hurts creatures, not the player (P1 = 0)' },
            { value: 'enemy', label: 'Enemy', tooltip: 'Hurts the player (P1 = 1)' },
          ]}
          onChange={(v) => p.onChange({ p1: v === 'player' ? 0 : 1 }, 'p1', `Bullet source ${v}`)}
        />
      </div>
      <ParamsEditor {...p} />
    </>
  )
}

/** Elements with nothing to edit here (Bomb, conveyors, segments…): their note only. */
export function NoParamsEditor(p: StatEditorProps) {
  if (p.element === E.CENTIPEDE_SEGMENT) return <CentipedeLinks {...p} />
  return null
}

const REGISTRY: Readonly<Record<number, ComponentType<StatEditorProps>>> = {
  [E.PLAYER]: PlayerEditor,
  [E.SCROLL]: ScrollEditor,
  [E.PASSAGE]: PassageEditor,
  [E.OBJECT]: ObjectEditor,
  [E.STAR]: StarEditor,
  [E.BULLET]: BulletEditor,
  [E.BOMB]: NoParamsEditor,
  [E.CONVEYOR_CW]: NoParamsEditor,
  [E.CONVEYOR_CCW]: NoParamsEditor,
  [E.CENTIPEDE_SEGMENT]: NoParamsEditor,
}

/** The editor for an element (§10.2 table); the generic prompt-driven editor otherwise. */
export function getStatEditor(element: number): ComponentType<StatEditorProps> {
  return REGISTRY[element] ?? ParamsEditor
}

/** `StatEditorRegistry` component (§24.3): renders the editor for `element` plus its plain-language note. */
export function StatEditorRegistry(props: StatEditorProps) {
  const Editor = getStatEditor(props.element)
  const note = elementNote(props.element, props.boardIndex)
  return (
    <>
      {note && <p className={shared.text}>{note}</p>}
      <Editor {...props} />
    </>
  )
}
