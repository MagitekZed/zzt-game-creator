/**
 * Tile tab sections (UI-SPEC §10.1): Appearance, Program, Speed (cycle),
 * Floor underneath, Advanced (raw fields + bind), statless tiles, a stat
 * element missing its stat, and the multi-cell selection summary.
 */

import { useMemo, useRef, useState, type ReactNode } from 'react'
import type { Board, Stat } from '../../../core/model'
import { BOARD_HEIGHT, BOARD_WIDTH, resolveCode } from '../../../core/model'
import { E, E_TEXT_MAX, E_TEXT_MIN, ELEMENTS, elementUsesStat, getElement, isTextElement } from '../../../core/elements'
import { bstrToUnicode } from '../../../core/cp437'
import { programName as oopProgramName } from '../../../core/oop'
import { bindStats, codeOwnerOf, moveStat, movePlayer, placeElement, setStatCode, setTileRaw, unbindStat, updateStat } from '../../../core/ops'
import { appStore, useStore } from '../../../state/store'
import { HUD_EDIT_LOCKED, selectIsEditLocked } from '../../../state/selectors'
import type { CellRef } from '../../../state/types'
import { deriveBrushColour } from '../../../state/slices/editor'
import { Badge, Button, Glyph, MenuButton, NumberField, Popover, cx } from '../../primitives'
import type { MenuEntry } from '../../primitives'
import { ArrowRightIcon, ChevronDownIcon, ChevronRightIcon, CodeIcon, CopyIcon, LinkIcon, TrashIcon, UnlinkIcon } from '../../icons'
import { useRunCommand } from '../../input'
// Deep imports (not '../../code'): the template list and its byte conversion only, not the CodeMirror panel.
import { CODE_TEMPLATES } from '../../code/templates'
import type { CodeTemplate } from '../../code/templates'
import { textToCode } from '../../code/codeText'
import { ColourField } from '../widgets/ColourField'
import { CharPicker } from '../widgets/CharPicker'
import { ParamSlider } from '../widgets/ParamSlider'
import { paramSpecs, sliderStored, sliderWrite } from '../logic/params'
import type { SliderSpec } from '../logic/params'
import { PromptFieldFrame } from '../prompt/PromptFieldFrame'
import { CYCLE_PRESETS, cycleHelp, elementGlyph, elementName, fmtBytes, fmtInt, hex2 } from '../logic/format'
import { elementDescription } from '../logic/descriptions'
import type { ShownProblem } from '../logic/diagnostics'
import { fieldOfProblem, problemsForStat } from '../logic/diagnostics'
import { bindTargets, selectionStatCounts } from '../logic/statsQuery'
import { bindPartners, statHandle } from '../widgets/BindBanner'
import { applyBoard, editStat, locateStat, openCode } from '../actions'
import { useBoardProblems, useHasCommand, useIsExpert } from '../hooks'
import { useInspectorUi, inspectorUi } from '../uiStore'
import { ObjectWalkField } from './StatEditors'
import type { StatEditorProps } from './StatEditors'
import shared from '../Inspector.module.css'
import styles from './tile.module.css'

// ---------------------------------------------------------------------------
// Section frame
// ---------------------------------------------------------------------------

export function Section({ title, children, actions, id }: { title: ReactNode; children: ReactNode; actions?: ReactNode; id?: string }) {
  return (
    <section className={shared.section} aria-labelledby={id}>
      <h3 className={shared.sectionTitle} id={id}>
        <span className={shared.grow}>{title}</span>
        {actions}
      </h3>
      {children}
    </section>
  )
}

/** Captions for problems attached to one field (severity colour; rule chip in Expert). */
export function FieldProblems({ problems, field }: { problems: readonly ShownProblem[]; field: string }) {
  const expert = useIsExpert()
  const list = problems.filter((p) => fieldOfProblem(p) === field)
  if (list.length === 0) return null
  return (
    <>
      {list.map((p) => (
        <p key={p.id} className={cx(shared.caption, shared[`caption_${p.level}`])}>
          {expert && <span className={styles.ruleInline}>{p.rule}</span>} {p.title}
        </p>
      ))}
    </>
  )
}

// ---------------------------------------------------------------------------
// Appearance
// ---------------------------------------------------------------------------

export interface CellProps {
  boardIndex: number
  x: number
  y: number
  element: number
  colour: number
  disabled: boolean
}

function setTile(boardIndex: number, x: number, y: number, element: number, colour: number, label: string): void {
  applyBoard(label, boardIndex, (b) => setTileRaw(b, x, y, element, colour), { coalesceKey: `tile:${boardIndex}:${x}:${y}` })
}

const TEXT_COLOURS = Array.from({ length: E_TEXT_MAX - E_TEXT_MIN + 1 }, (_, i) => E_TEXT_MIN + i)

/** Appearance (§10.1): colour field; text tiles get Character + Text colour. */
export function AppearanceSection(p: CellProps) {
  if (isTextElement(p.element)) {
    return (
      <Section title="Appearance">
        <div className={shared.field}>
          <span className={shared.label}>Character</span>
          <CharPicker
            value={p.colour}
            attr={elementGlyph(p.element, p.colour).attr}
            disabled={p.disabled}
            onChange={(c) => setTile(p.boardIndex, p.x, p.y, p.element, c, 'Text character')}
          />
        </div>
        <label className={shared.field}>
          <span className={shared.label}>Text colour</span>
          <select
            className={shared.select}
            value={p.element}
            disabled={p.disabled}
            onChange={(e) => setTile(p.boardIndex, p.x, p.y, Number(e.target.value), p.colour, 'Text colour')}
          >
            {TEXT_COLOURS.map((id) => (
              <option key={id} value={id}>
                {getElement(id).displayName}
              </option>
            ))}
          </select>
        </label>
      </Section>
    )
  }
  const note =
    p.element === E.PLAYER
      ? 'ZZT gives the player white on blue ($1F) when play starts.'
      : p.element === E.EMPTY
        ? 'Empty floor is drawn black in play; its colour byte is kept.'
        : p.element === E.KEY
          ? 'The foreground picks which key this is (Blue … White).'
          : p.element === E.DOOR || p.element === E.PASSAGE
            ? 'The background picks the door or passage colour.'
            : null
  return (
    <Section title="Appearance">
      <ColourField
        value={p.colour}
        previewChar={elementGlyph(p.element, p.colour).char}
        disabled={p.disabled}
        onChange={(c) => setTile(p.boardIndex, p.x, p.y, p.element, c, `${elementName(p.element)} colour ${hex2(c)}`)}
      />
      {note && <p className={shared.caption}>{note}</p>}
    </Section>
  )
}

// ---------------------------------------------------------------------------
// Program (Object, Scroll)
// ---------------------------------------------------------------------------

/** The effective @name ZZT reads and whether the first line says more than that (O-NAME). */
export function effectiveName(code: string): { name: string; raw: string; mismatch: boolean } | null {
  if (!code.startsWith('@')) return null
  const end = code.indexOf('\r')
  const raw = bstrToUnicode(code.slice(1, end < 0 ? undefined : end)).trim()
  const word = oopProgramName(code) ?? ''
  return { name: word, raw, mismatch: raw.toUpperCase() !== word }
}

export interface ProgramProps {
  boardIndex: number
  statIndex: number
  element: number
  cell: CellRef
  disabled: boolean
  problems: readonly ShownProblem[]
}

/**
 * Program templates (§10.1 Program `[Templates ▾]`, the list of §11.10): an
 * empty program becomes the template; a non-empty one is replaced (one
 * undoable change, with an Undo toast). The program then opens in the Code
 * panel. Bound stats share the result (core setStatCode writes the owner).
 */
export function applyProgramTemplate(boardIndex: number, statIndex: number, template: CodeTemplate): boolean {
  const board = appStore.getState().doc.world.boards[boardIndex]
  if (!board || !board.stats[statIndex]) return false
  const replacing = resolveCode(board, statIndex) !== ''
  const { code } = textToCode(template.text)
  const ok = applyBoard(replacing ? `Replace program with template: ${template.title}` : `Program from template: ${template.title}`, boardIndex, (b) =>
    setStatCode(b, statIndex, code),
  )
  if (!ok && resolveCode(appStore.getState().doc.world.boards[boardIndex] ?? board, statIndex) !== code) return false
  openCode(boardIndex, statIndex)
  if (ok && replacing) {
    appStore.getState().view.toast({
      kind: 'info',
      message: `Replaced the program with the ${template.title} template.`,
      actions: [{ label: 'Undo', commandId: 'edit.undo' }],
    })
  }
  return true
}

/**
 * Why the Program actions are disabled (r4-14): an undecodable board, a
 * read-only tab (another tab holds the world's lock, §15.3), or neither.
 */
function readOnlyReason(opaque: boolean, locked: boolean): string {
  if (opaque) return "This board couldn't be read, so it is read-only."
  if (locked) return HUD_EDIT_LOCKED
  return 'Read-only here.'
}

function TemplatesMenu({ boardIndex, statIndex, empty, disabled }: { boardIndex: number; statIndex: number; empty: boolean; disabled: boolean }) {
  const opaque = useStore((s) => s.doc.world.boards[boardIndex]?.parseError !== undefined)
  const locked = useStore(selectIsEditLocked)
  const items: MenuEntry[] = [
    ...(empty ? [] : [{ type: 'label' as const, id: 'replaces', label: 'Replaces the current program' }]),
    ...CODE_TEMPLATES.map((t) => ({ id: t.id, label: t.title, textValue: t.title, onSelect: () => void applyProgramTemplate(boardIndex, statIndex, t) })),
  ]
  return (
    <MenuButton
      label="Templates"
      items={items}
      size="md"
      variant="secondary"
      disabled={disabled}
      disabledReason={disabled ? readOnlyReason(opaque, locked) : undefined}
      minWidth={220}
    />
  )
}

/** Levels the program summary counts as warnings (tidy-ups, style and info are not). */
const COUNTED_LEVELS: ReadonlySet<string> = new Set(['blocker', 'error', 'warning'])

/**
 * Program summary (§10.1): @name, first 6 lines (DOS font), size, warnings, Edit program, Templates.
 * The warnings are the program's: its lint findings (kept under the code owner) plus the validator's
 * findings about its code (on the owner's stat), so a bound member shows its group's program. Ignored
 * findings are left out like in every other count (line ignores are already left out by lint), and
 * tidy-ups, style and info notes are not warnings.
 */
export function ProgramSummary({ boardIndex, statIndex, element, cell, disabled, problems }: ProgramProps) {
  const board = useStore((s) => s.doc.world.boards[boardIndex])
  const owner = board && statIndex >= 1 && statIndex < board.stats.length ? codeOwnerOf(board, statIndex) : -1
  const programStat = owner >= 1 ? owner : statIndex
  const lint = useStore((s) => s.validation.oop[`${boardIndex}:${programStat}`])
  const ignored = useStore((s) => s.doc.meta.ignoredDiagnostics)
  const boardProblems = useBoardProblems(boardIndex)
  const code = board ? resolveCode(board, statIndex) : ''
  const lines = code === '' ? [] : code.split('\r')
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  const name = effectiveName(code)
  const ownerStat = programStat !== statIndex ? board?.stats[programStat] : undefined
  const codeProblems = ownerStat ? problemsForStat(boardProblems, programStat, ownerStat.x, ownerStat.y) : problems
  const warnings =
    (lint ?? []).filter((d) => COUNTED_LEVELS.has(d.level) && !ignored.includes(d.id)).length +
    codeProblems.filter((p) => COUNTED_LEVELS.has(p.level) && fieldOfProblem(p) === 'code').length
  const isScroll = element === E.SCROLL
  return (
    <Section title={isScroll ? 'Text' : 'Program'}>
      {name && (
        <div className={shared.row}>
          <span className={shared.label}>Name</span>
          <span className={styles.objName}>@{name.name.toLowerCase() || '(none)'}</span>
          {name.mismatch && (
            <Badge tone="warn" variant="outline" title="ZZT only reads the first word after @ (O-NAME)">
              ZZT reads “{name.name}”
            </Badge>
          )}
        </div>
      )}
      {lines.length > 0 ? (
        <pre className={shared.code} aria-label={`First lines of the ${isScroll ? 'text' : 'program'}`}>
          {lines.slice(0, 6).map((l, i) => (
            <span key={i} className={shared.codeLine}>
              {bstrToUnicode(l) || ' '}
            </span>
          ))}
        </pre>
      ) : (
        <p className={shared.caption}>{isScroll ? 'No text yet.' : 'No program yet. Objects without code just sit there.'}</p>
      )}
      <p className={shared.caption}>
        {fmtInt(lines.length)} line{lines.length === 1 ? '' : 's'} · {fmtBytes(code.length)}
        {warnings > 0 ? ` · ${warnings} warning${warnings === 1 ? '' : 's'}` : ''}
      </p>
      {/* Wraps: at 1280 px or 125 % UI scale [Templates ▾] would run past the dock's edge (bb-11). */}
      <div className={cx(shared.row, shared.wrap)} data-testid="ProgramActions">
        <PromptFieldFrame field="code" cell={cell} onAccept={() => openCode(boardIndex, statIndex)}>
          <Button variant="primary" size="md" icon={<CodeIcon size={14} aria-hidden="true" />} onClick={() => openCode(boardIndex, statIndex)} aria-keyshortcuts="Control+E">
            {isScroll ? 'Edit text' : 'Edit program'} <span className={styles.kbdHint}>Ctrl+E</span>
          </Button>
        </PromptFieldFrame>
        {/* Outside the prompt frame: Enter there advances the placement prompt. Templates are object programs. */}
        {!isScroll && <TemplatesMenu boardIndex={boardIndex} statIndex={statIndex} empty={code === ''} disabled={disabled} />}
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------------------
// Speed (cycle)
// ---------------------------------------------------------------------------

export interface StatFieldProps {
  boardIndex: number
  statIndex: number
  stat: Stat
  element: number
  disabled: boolean
  problems: readonly ShownProblem[]
}

/** Speed (§10.1): stepper 0–32767 + presets; helper text; Player locked at 1. */
export function CycleField({ boardIndex, statIndex, stat, element, disabled, problems }: StatFieldProps) {
  const def = getElement(element < 0 ? 0 : element)
  const isPlayer = statIndex === 0
  const set = (v: number) => editStat(boardIndex, statIndex, { cycle: v }, { label: `${def.displayName} speed ${v}`, coalesceKey: `stat:${boardIndex}:${statIndex}:cycle` })
  const presets: MenuEntry[] = [
    ...CYCLE_PRESETS.map((p) => ({ id: `c${p.value}`, label: `${p.label} · ${p.value}`, checked: stat.cycle === p.value, radio: true, onSelect: () => set(p.value) })),
    ...(def.cycle >= 0 ? [{ type: 'separator' as const }, { id: 'default', label: `Default (${def.cycle})`, onSelect: () => set(def.cycle) }] : []),
  ]
  return (
    <Section title="Speed">
      {isPlayer ? (
        <>
          <div className={shared.row}>
            <span className={shared.value}>{stat.cycle}</span>
            <span className={shared.caption}>The player's speed is always 1.</span>
            {stat.cycle !== 1 && (
              <Button size="sm" variant="secondary" disabled={disabled} onClick={() => set(1)}>
                Set to 1
              </Button>
            )}
          </div>
        </>
      ) : (
        <>
          <div className={shared.row}>
            <NumberField
              aria-label="Speed (cycle)"
              value={stat.cycle}
              min={0}
              max={32767}
              stepper
              disabled={disabled}
              onChange={set}
              className={styles.cycleField}
            />
            <MenuButton label="Presets" items={presets} size="sm" variant="ghost" disabled={disabled} />
          </div>
          <p className={shared.caption}>
            {stat.cycle === 0 && element === E.PASSAGE
              ? "Passages never need to act; 0 is ZZT's speed for them."
              : cycleHelp(stat.cycle, stat.cycle === def.cycle && def.cycle > 0)}
          </p>
          {element === E.DUPLICATOR && <p className={shared.caption}>A duplicator resets its speed from its rate every time it acts: (9 − rate) × 3.</p>}
        </>
      )}
      <FieldProblems problems={problems} field="cycle" />
    </Section>
  )
}

// ---------------------------------------------------------------------------
// Floor underneath (Under)
// ---------------------------------------------------------------------------

const BASIC_UNDER: readonly number[] = [E.EMPTY, E.WATER, E.FAKE]

function defaultUnderColour(element: number): number {
  if (element === E.EMPTY) return 0
  const s = appStore.getState().editor
  return deriveBrushColour(element, s.choice, true)
}

/** Floor underneath (§10.1): mini tile + name + `$00`, [Change…]; Basic offers Empty, Water, Fake; Expert any statless element + colour. */
export function UnderField({ boardIndex, statIndex, stat, disabled, problems }: StatFieldProps) {
  const expert = useIsExpert()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement | null>(null)
  const g = elementGlyph(stat.underElement, stat.underColor)
  const set = (underElement: number, underColor: number) =>
    editStat(boardIndex, statIndex, { underElement, underColor }, { label: `Floor underneath: ${elementName(underElement)}`, coalesceKey: `stat:${boardIndex}:${statIndex}:under` })
  const statless = useMemo(() => ELEMENTS.filter((d) => d.defined && d.cycle < 0 && d.id !== E.BOARD_EDGE).map((d) => d.id), [])
  return (
    <Section title="Floor underneath">
      <div className={shared.row}>
        <span className={shared.glyphWell} style={{ width: 20, height: 28 }}>
          <Glyph char={g.char} attr={g.attr} scale={2} />
        </span>
        <span className={shared.grow}>
          {elementName(stat.underElement)} <span className={shared.muted}>{hex2(stat.underColor)}</span>
        </span>
        <Button ref={ref} size="sm" variant="secondary" disabled={disabled} onClick={() => setOpen(true)} aria-haspopup="dialog">
          Change…
        </Button>
      </div>
      <p className={shared.caption}>Shown when this tile moves away or is removed.</p>
      <FieldProblems problems={problems} field="under" />
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} width={280} title="Floor underneath">
        <div className={shared.section}>
          <div className={`${shared.row} ${shared.wrap}`} role="group" aria-label="Floor">
            {BASIC_UNDER.map((id) => {
              const gl = elementGlyph(id, id === stat.underElement ? stat.underColor : defaultUnderColour(id))
              return (
                <button
                  key={id}
                  type="button"
                  className={cx(shared.chip, stat.underElement === id && shared.chipActive)}
                  aria-pressed={stat.underElement === id}
                  onClick={() => {
                    set(id, id === stat.underElement ? stat.underColor : defaultUnderColour(id))
                    setOpen(false)
                  }}
                >
                  <Glyph char={gl.char} attr={gl.attr} />
                  {elementName(id)}
                </button>
              )
            })}
          </div>
          {expert && (
            <>
              <label className={shared.field}>
                <span className={shared.label}>Element</span>
                <select className={shared.select} value={stat.underElement} onChange={(e) => set(Number(e.target.value), stat.underColor)}>
                  {!statless.includes(stat.underElement) && <option value={stat.underElement}>{elementName(stat.underElement)} (current)</option>}
                  {statless.map((id) => (
                    <option key={id} value={id}>
                      {id} · {elementName(id)}
                    </option>
                  ))}
                </select>
              </label>
              <ColourField label="Under colour" value={stat.underColor} onChange={(c) => set(stat.underElement, c)} />
            </>
          )}
        </div>
      </Popover>
    </Section>
  )
}

// ---------------------------------------------------------------------------
// Advanced (raw fields + bind)
// ---------------------------------------------------------------------------

function RawNumber({
  label,
  value,
  min,
  max,
  onChange,
  disabled,
  hint,
  format,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (v: number) => void
  disabled: boolean
  hint?: ReactNode
  format?: 'dec' | 'hex'
}) {
  return <NumberField label={label} value={value} min={min} max={max} onChange={onChange} disabled={disabled} hint={hint} format={format} />
}

/** Raw stat bytes kept for byte-exact re-save (Data pointer 17–20, unk 25–32). */
function rawBytes(stat: Stat): string | null {
  const r = stat.raw
  if (!r) return null
  const hex = (a: number, b: number) => Array.from(r.slice(a, b), (x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ')
  return `${hex(17, 21)} · ${hex(25, 33)}`
}

export interface AdvancedProps extends StatFieldProps {
  editorProps: StatEditorProps
}

/** Advanced (§10.1): two-column raw grid, code ownership, bind field, raw bytes. Collapsed in Basic, open in Expert, remembered. */
export function AdvancedStatFields(p: AdvancedProps) {
  const expert = useIsExpert()
  const remembered = useInspectorUi((s) => s.advancedOpen)
  const open = remembered ?? expert
  const board = useStore((s) => s.doc.world.boards[p.boardIndex])
  const { boardIndex, statIndex, stat, element, disabled, problems } = p
  const name = getElement(element < 0 ? 0 : element).displayName
  const key = (f: string) => `stat:${boardIndex}:${statIndex}:${f}`
  const set = (patch: Parameters<typeof editStat>[2], f: string) => editStat(boardIndex, statIndex, patch, { label: `${name}: ${f}`, coalesceKey: key(f) })
  const move = (x: number, y: number) => {
    if (x === stat.x && y === stat.y) return
    const ok = applyBoard(`Move ${name} to (${x}, ${y})`, boardIndex, (b) => (statIndex === 0 ? movePlayer(b, x, y).board : moveStat(b, statIndex, x, y)))
    if (ok) appStore.getState().editor.inspect({ boardIndex, x, y, statIndex })
  }
  const caption = (f: string) => {
    const list = problems.filter((x) => fieldOfProblem(x) === f)
    if (list.length === 0) return undefined
    return <span className={shared[`caption_${list[0].level}`]}>{expert ? `${list[0].rule}: ` : ''}{list[0].title}</span>
  }
  const raw = rawBytes(stat)
  return (
    <section className={shared.section}>
      <h3 className={shared.sectionTitle}>
        <button type="button" className={styles.disclosure} aria-expanded={open} onClick={() => inspectorUi.getState().setAdvancedOpen(!open)}>
          {open ? <ChevronDownIcon size={14} aria-hidden="true" /> : <ChevronRightIcon size={14} aria-hidden="true" />}
          Advanced
        </button>
      </h3>
      {open && board && (
        <>
          {element === E.OBJECT && <ObjectWalkField {...p.editorProps} />}
          <div className={shared.grid2}>
            <RawNumber label="X" value={stat.x} min={1} max={BOARD_WIDTH} disabled={disabled} onChange={(x) => move(x, stat.y)} hint={caption('position')} />
            <RawNumber label="Y" value={stat.y} min={1} max={BOARD_HEIGHT} disabled={disabled} onChange={(y) => move(stat.x, y)} />
            <RawNumber label="StepX" value={stat.stepX} min={-32768} max={32767} disabled={disabled} onChange={(v) => set({ stepX: v }, 'step')} hint={caption('step')} />
            <RawNumber label="StepY" value={stat.stepY} min={-32768} max={32767} disabled={disabled} onChange={(v) => set({ stepY: v }, 'step')} />
            <RawNumber label="Cycle" value={stat.cycle} min={-32768} max={32767} disabled={disabled} onChange={(v) => set({ cycle: v }, 'cycle')} hint={caption('cycle')} />
            <RawNumber label={element === E.BOMB ? 'P1 · Fuse' : 'P1'} value={stat.p1} min={0} max={255} disabled={disabled} onChange={(v) => set({ p1: v }, 'p1')} hint={caption('p1')} />
            <RawNumber label="P2" value={stat.p2} min={0} max={255} disabled={disabled} onChange={(v) => set({ p2: v }, 'p2')} hint={caption('p2')} />
            <RawNumber label="P3" value={stat.p3} min={0} max={255} disabled={disabled} onChange={(v) => set({ p3: v }, 'p3')} hint={caption('p3')} />
            <LinkNumber label="Follower" value={stat.follower} boardIndex={boardIndex} board={board} disabled={disabled} onChange={(v) => set({ follower: v }, 'links')} hint={caption('links')} />
            <LinkNumber label="Leader" value={stat.leader} boardIndex={boardIndex} board={board} disabled={disabled} onChange={(v) => set({ leader: v }, 'links')} />
            <RawNumber label="Under element" value={stat.underElement} min={0} max={255} disabled={disabled} onChange={(v) => set({ underElement: v }, 'under')} hint={caption('under')} />
            <RawNumber label="Under colour" value={stat.underColor} min={0} max={255} format="hex" disabled={disabled} onChange={(v) => set({ underColor: v }, 'under')} />
            <RawNumber
              label="DataPos"
              value={stat.dataPos}
              min={-32768}
              max={32767}
              disabled={disabled}
              onChange={(v) => set({ dataPos: v }, 'dataPos')}
              hint={caption('dataPos') ?? (stat.dataPos === -1 ? 'Starts halted' : stat.dataPos === 0 ? 'Starts at the top' : `Resumes at byte ${stat.dataPos}`)}
            />
          </div>
          <CodeOwnership board={board} boardIndex={boardIndex} statIndex={statIndex} />
          <BindField boardIndex={boardIndex} statIndex={statIndex} element={element} disabled={disabled} problems={problems} />
          {raw && (
            <div className={shared.field}>
              <span className={shared.label}>Raw pointer bytes</span>
              <span className={shared.mono} title="Kept for byte-exact re-save">
                {raw}
              </span>
              <p className={shared.caption}>Kept for byte-exact re-save; ZZT ignores them.</p>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function LinkNumber({
  label,
  value,
  boardIndex,
  board,
  disabled,
  onChange,
  hint,
}: {
  label: string
  value: number
  boardIndex: number
  board: Board
  disabled: boolean
  onChange: (v: number) => void
  hint?: ReactNode
}) {
  const exists = value >= 0 && value < board.stats.length
  return (
    <div className={shared.field}>
      <NumberField label={label} value={value} min={-1} max={32767} onChange={onChange} disabled={disabled} hint={hint ?? (value < 0 ? 'None (−1)' : exists ? undefined : 'No such stat')} />
      {exists && (
        <button type="button" className={shared.link} onClick={() => locateStat(boardIndex, value)}>
          Go to #{value}
        </button>
      )}
    </div>
  )
}

function CodeOwnership({ board, boardIndex, statIndex }: { board: Board; boardIndex: number; statIndex: number }) {
  const stat = board.stats[statIndex]
  let owner = -1
  try {
    owner = codeOwnerOf(board, statIndex)
  } catch {
    owner = -1
  }
  const text =
    stat.bindIndex > 0
      ? owner >= 0
        ? `Shares code with #${owner} ${statHandle(board, owner)}`
        : `Bound to #${stat.bindIndex}, which is not an earlier stat: ZZT reads garbage`
      : stat.code.length > 0
        ? `Owns ${fmtBytes(stat.code.length)}`
        : 'No code'
  return (
    <div className={shared.row}>
      <span className={shared.label}>Code</span>
      <span className={`${shared.grow} ${shared.mono}`}>{text}</span>
      {stat.bindIndex > 0 && owner >= 0 && (
        <Button size="sm" variant="ghost" icon={<ArrowRightIcon size={14} aria-hidden="true" />} onClick={() => locateStat(boardIndex, owner)}>
          Go
        </Button>
      )}
    </div>
  )
}

/** Bind field (§10.1): [Unbind (copy code)] and "Bind to…" (objects with code) via core unbindStat / bindStats. */
export function BindField({ boardIndex, statIndex, element, disabled, problems }: { boardIndex: number; statIndex: number; element: number; disabled: boolean; problems: readonly ShownProblem[] }) {
  const board = useStore((s) => s.doc.world.boards[boardIndex])
  if (!board || statIndex === 0 || (element !== E.OBJECT && element !== E.SCROLL)) return null
  const partners = bindPartners(board, statIndex)
  const targets = bindTargets(board, statIndex).filter((t) => !partners.includes(t.index))
  const items: MenuEntry[] = targets.map((t) => ({
    id: `b${t.index}`,
    label: t.label,
    onSelect: () => applyBoard(`Bind #${statIndex} to #${t.index}`, boardIndex, (b) => bindStats(b, statIndex, t.index)),
  }))
  return (
    <div className={shared.field}>
      <span className={shared.label}>Bind</span>
      <div className={`${shared.row} ${shared.wrap}`}>
        {partners.length > 0 && (
          <Button size="sm" variant="secondary" disabled={disabled} icon={<UnlinkIcon size={14} aria-hidden="true" />} onClick={() => applyBoard(`Unbind #${statIndex}`, boardIndex, (b) => unbindStat(b, statIndex))}>
            Unbind (copy code)
          </Button>
        )}
        {items.length > 0 ? (
          <MenuButton label="Bind to…" items={items} size="sm" variant="secondary" icon={<LinkIcon size={14} aria-hidden="true" />} disabled={disabled} maxWidth={360} />
        ) : (
          partners.length === 0 && <span className={shared.caption}>No other object on this board has code to share.</span>
        )}
      </div>
      <p className={shared.caption}>Bound objects store one program and all run it (like #bind).</p>
      <FieldProblems problems={problems} field="bind" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Statless tiles, missing stats
// ---------------------------------------------------------------------------

const ELEMENT_GROUPS: readonly { label: string; ids: readonly number[] }[] = (() => {
  const items: number[] = []
  const creatures: number[] = []
  const terrain: number[] = []
  const other: number[] = []
  for (const d of ELEMENTS) {
    if (!d.defined || d.id === E.PLAYER || isTextElement(d.id)) continue
    if (d.editorCategory === 1) items.push(d.id)
    else if (d.editorCategory === 2) creatures.push(d.id)
    else if (d.editorCategory === 3 || d.id === E.LINE) terrain.push(d.id)
    else other.push(d.id)
  }
  return [
    { label: 'Items', ids: items },
    { label: 'Creatures', ids: creatures },
    { label: 'Terrain', ids: terrain },
    { label: 'Text', ids: Array.from({ length: E_TEXT_MAX - E_TEXT_MIN + 1 }, (_, i) => E_TEXT_MIN + i) },
    { label: 'Other', ids: other },
  ]
})()

/** Change the element in place (§10.1): keeps the colour; a stat element gets its default stat (core placeElement). */
export function changeElement(boardIndex: number, x: number, y: number, from: number, to: number, colour: number): void {
  if (from === to) return
  const label = `Change to ${elementName(to)}`
  if (elementUsesStat(to)) {
    const s = appStore.getState().editor
    const c = from === E.EMPTY ? deriveBrushColour(to, s.choice, s.zztColours) : colour
    applyBoard(label, boardIndex, (b) => {
      const r = placeElement(b, x, y, to, c, { exactColor: true })
      if (r.report.refused.length > 0) throw new Error(r.report.refused[0].message)
      return r.board
    })
    return
  }
  const c = isTextElement(to) && !isTextElement(from) ? 0x20 : colour
  applyBoard(label, boardIndex, (b) => setTileRaw(b, x, y, to, c))
}

/** Statless tile (§10.1): "No settings" + Element dropdown + colour + one-line description. */
export function StatlessPanel(p: CellProps) {
  const expert = useIsExpert()
  const groups = expert ? ELEMENT_GROUPS : ELEMENT_GROUPS.filter((g) => g.label !== 'Other')
  return (
    <>
      <Section title="Tile">
        <label className={shared.field}>
          <span className={shared.label}>Element</span>
          <select
            className={shared.select}
            value={p.element}
            disabled={p.disabled || p.element === E.PLAYER}
            onChange={(e) => changeElement(p.boardIndex, p.x, p.y, p.element, Number(e.target.value), p.colour)}
          >
            {!groups.some((g) => g.ids.includes(p.element)) && <option value={p.element}>{elementName(p.element)}</option>}
            {groups.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.ids.map((id) => (
                  <option key={id} value={id}>
                    {elementName(id)}
                    {elementUsesStat(id) ? ' (adds a stat)' : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <p className={shared.caption}>{elementDescription(p.element)}</p>
      </Section>
      <AppearanceSection {...p} />
    </>
  )
}

/** A stat element without its stat (§10.1): BLOCK banner + [Add default stat]. */
export function MissingStatBanner(p: CellProps) {
  const name = elementName(p.element)
  return (
    <div className={`${shared.banner} ${shared.banner_block}`} role="alert">
      <span className={shared.bannerText}>
        This {name} has no data. Touching it would corrupt ZZT's memory.
      </span>
      <Button
        size="sm"
        variant="secondary"
        disabled={p.disabled}
        onClick={() =>
          applyBoard(`Add ${name} stat`, p.boardIndex, (b) => {
            const r = placeElement(b, p.x, p.y, p.element, p.colour, { exactColor: true })
            if (r.report.refused.length > 0) throw new Error(r.report.refused[0].message)
            return r.board
          })
        }
      >
        Add default stat
      </Button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Multi-cell selection
// ---------------------------------------------------------------------------

/** "12 × 5 · 60 cells · 4 stats (3 Lion, 1 Object)" + [Fill with brush] [Recolour…] [Delete] [Copy] (§10.1). */
export function SelectionSummary({ boardIndex }: { boardIndex: number }) {
  const selection = useStore((s) => s.editor.selection)
  const board = useStore((s) => s.doc.world.boards[boardIndex])
  const run = useRunCommand()
  const hasFill = useHasCommand('selection.fillWithBrush')
  const hasRecolour = useHasCommand('selection.recolour')
  const hasDelete = useHasCommand('edit.delete')
  const hasCopy = useHasCommand('edit.copy')
  const counts = useMemo(() => (board && selection ? selectionStatCounts(board, selection.mask) : null), [board, selection])
  if (!selection || !selection.bounds || !counts || !board) return null
  const b = selection.bounds
  const list = counts.byElement.map((e) => `${e.count} ${e.name}`).join(', ')
  return (
    <div className={shared.panel}>
      <Section title="Selection">
        <p className={shared.text}>
          <span className={shared.mono}>
            {b.w} × {b.h}
          </span>{' '}
          · {fmtInt(selection.count)} cell{selection.count === 1 ? '' : 's'} · {counts.total} stat{counts.total === 1 ? '' : 's'}
          {list ? ` (${list})` : ''}
        </p>
        <div className={`${shared.row} ${shared.wrap}`}>
          {hasFill && (
            <Button size="sm" variant="secondary" onClick={() => run('selection.fillWithBrush')}>
              Fill with brush
            </Button>
          )}
          {hasRecolour && (
            <Button size="sm" variant="secondary" onClick={() => run('selection.recolour')}>
              Recolour…
            </Button>
          )}
          {hasDelete && (
            <Button size="sm" variant="secondary" icon={<TrashIcon size={14} aria-hidden="true" />} onClick={() => run('edit.delete')}>
              Delete
            </Button>
          )}
          {hasCopy && (
            <Button size="sm" variant="secondary" icon={<CopyIcon size={14} aria-hidden="true" />} onClick={() => run('edit.copy')}>
              Copy
            </Button>
          )}
        </div>
      </Section>
      {counts.byElement.length === 1 && counts.byElement[0].element >= 0 && (
        <SharedParams boardIndex={boardIndex} board={board} mask={selection.mask} element={counts.byElement[0].element} />
      )}
    </div>
  )
}

/** Stats (index ≥ 1) standing on the selected cells. */
function selectedStats(board: Board, mask: Uint8Array): number[] {
  const out: number[] = []
  board.stats.forEach((st, i) => {
    if (i > 0 && st.x >= 1 && st.x <= BOARD_WIDTH && st.y >= 1 && st.y <= BOARD_HEIGHT && mask[(st.y - 1) * BOARD_WIDTH + (st.x - 1)]) out.push(i)
  })
  return out
}

/** When every selected stat has the same element, its sliders edit them all at once (mixed values show "—"). */
function SharedParams({ boardIndex, board, mask, element }: { boardIndex: number; board: Board; mask: Uint8Array; element: number }) {
  const ids = selectedStats(board, mask)
  const sliders = paramSpecs(element).filter((x): x is SliderSpec => x.kind === 'slider')
  if (ids.length < 2 || sliders.length === 0) return null
  const name = elementName(element)
  return (
    <Section title={`All ${ids.length} ${name} stats`}>
      {sliders.map((spec) => {
        const values = ids.map((i) => sliderStored(spec, board.stats[i][spec.field]))
        const mixed = values.some((v) => v !== values[0])
        return (
          <ParamSlider
            key={spec.field}
            label={spec.label}
            prompt={spec.prompt}
            ends={spec.ends}
            value={values[0]}
            mixed={mixed}
            help={mixed ? 'Mixed values; a change sets them all.' : spec.help(values[0])}
            onChange={(v) =>
              applyBoard(`${name} ${spec.label.toLowerCase()} ${v + 1} (${ids.length} stats)`, boardIndex, (bd) =>
                ids.reduce((acc, i) => updateStat(acc, i, { [spec.field]: sliderWrite(spec, acc.stats[i][spec.field], v) }), bd),
                { coalesceKey: `multi:${boardIndex}:${spec.field}` },
              )
            }
          />
        )
      })}
    </Section>
  )
}
