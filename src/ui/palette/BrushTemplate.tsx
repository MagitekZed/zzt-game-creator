/**
 * Brush template (UI-SPEC §6.2, §10.2): the stat settings new tiles of a stat
 * element are placed with. The summary line ("Intelligence 5/9 · Speed 2 ▸")
 * opens the Brush template popover (296 w, "New Lions use…") with ZZT's
 * prompt widgets: 1–9 sliders (stored 0–8), bullet type, direction,
 * character, passage destination, speed (cycle), the program carried by
 * value (Clear code, Share code between copies), and "Reset to ZZT defaults".
 *
 * Changing the template updates the brush and remembers it as the element's
 * template for this world (doc.meta.elementTemplates, ZZT's EditorStatSettings
 * behaviour; never written to the .ZZT file).
 */

import { useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { E, getElement } from '../../core/elements'
import { bstrToUnicode } from '../../core/cp437'
import { selectIsEditLocked } from '../../state/selectors'
import { appStore, useStore } from '../../state/store'
import { defaultStatTemplate } from '../../state/slices/editor'
import type { Brush, StatTemplate } from '../../state/types'
import { Button, Glyph, NumberField, Popover, Segmented, Switch, cx } from '../primitives'
import { elementLabel, promptLabel } from './catalog'
import { describeChar, CP437PickerPopover } from './CP437Picker'
import styles from './BrushTemplate.module.css'

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** Slider end labels from the prompt suffix (`;SF` → S…F, `;FS` → F…S), else 1…9 (02 §13.3). */
export function sliderEnds(raw: string): [string, string] {
  const m = /;([A-Z])([A-Z])$/.exec(raw)
  return m ? [m[1] === 'S' ? 'Slow' : 'Fast', m[2] === 'S' ? 'Slow' : 'Fast'] : ['1', '9']
}

/** "5/9" for stored 0–8, "Custom 12" outside the slider range. */
export function sliderText(v: number): string {
  return v >= 0 && v <= 8 ? `${v + 1}/9` : `Custom ${v}`
}

export type Direction = 'n' | 's' | 'w' | 'e' | 'idle'

export const DIRECTION_STEPS: Readonly<Record<Direction, { x: number; y: number }>> = {
  n: { x: 0, y: -1 },
  s: { x: 0, y: 1 },
  w: { x: -1, y: 0 },
  e: { x: 1, y: 0 },
  idle: { x: 0, y: 0 },
}

const DIRECTION_ARROWS: Readonly<Record<Direction, string>> = { n: '↑', s: '↓', w: '←', e: '→', idle: '·' }
const DIRECTION_NAMES: Readonly<Record<Direction, string>> = { n: 'North', s: 'South', w: 'West', e: 'East', idle: 'Idle' }

/** ZZT's prompt reading of a step (north if StepY = −1, south if 1, west if StepX = −1, else east; idle when 0,0). */
export function directionOf(stepX: number, stepY: number): Direction {
  if (stepX === 0 && stepY === 0) return 'idle'
  if (stepY === -1) return 'n'
  if (stepY === 1) return 's'
  if (stepX === -1) return 'w'
  return 'e'
}

/** The parts of the summary line for a brush's template. */
export function templateSummary(element: number, t: StatTemplate, boardTitle?: (i: number) => string | undefined): string[] {
  const d = getElement(element)
  const parts: string[] = []
  if (d.param1Name) {
    if (element === E.OBJECT) parts.push(`Char ${t.p1}`)
    else parts.push(`${promptLabel(d.param1Name)} ${sliderText(t.p1)}`)
  }
  if (d.param2Name) {
    const v = d.paramBulletTypeName ? t.p2 & 0x7f : t.p2
    parts.push(`${promptLabel(d.param2Name)} ${sliderText(v)}`)
  }
  if (d.paramBulletTypeName) parts.push(t.p2 & 0x80 ? 'Stars' : 'Bullets')
  if (d.paramDirName) parts.push(`${promptLabel(d.paramDirName)} ${DIRECTION_ARROWS[directionOf(t.stepX, t.stepY)]}`)
  if (d.paramBoardName) {
    const title = boardTitle?.(t.p3)
    parts.push(`→ board ${t.p3}${title ? ` ${title}` : ''}`)
  }
  parts.push(`Speed ${t.cycle}`)
  return parts
}

/** Lines of a program (CR-separated). */
export function codeLines(code: string): number {
  if (code === '') return 0
  const parts = code.split('\r')
  return parts[parts.length - 1] === '' ? parts.length - 1 : parts.length
}

/**
 * Apply a template change: brush + remembered element template (without the
 * program). In a read-only tab only the brush changes: the remembered
 * templates are the author's metadata (doc.setMeta would refuse each step
 * of a slider with the lock HUD, r1-5).
 */
export function setBrushTemplate(next: StatTemplate): void {
  const s = appStore.getState()
  const b = s.editor.brush
  s.editor.setBrush({ ...b, stat: next }, 'template')
  if (selectIsEditLocked(s)) return
  const remembered: StatTemplate = { cycle: next.cycle, p1: next.p1, p2: next.p2, p3: next.p3, stepX: next.stepX, stepY: next.stepY }
  s.doc.setMeta((m) => ({ ...m, elementTemplates: { ...m.elementTemplates, [b.element]: remembered } }))
}

/** "Reset to ZZT defaults": ZZT's EditorStatSettings seed (02 §13.2); forgets the remembered template. */
export function resetBrushTemplate(): void {
  const s = appStore.getState()
  const b = s.editor.brush
  const t = defaultStatTemplate(b.element)
  if (!t) return
  s.editor.setBrush({ ...b, stat: t }, 'template')
  if (selectIsEditLocked(s)) return
  s.doc.setMeta((m) => {
    if (!(b.element in m.elementTemplates)) return m
    const rest = { ...m.elementTemplates }
    delete rest[b.element]
    return { ...m, elementTemplates: rest }
  })
}

// ---------------------------------------------------------------------------
// Widgets
// ---------------------------------------------------------------------------

/** ZZT 1–9 slider storing 0–8 (§10.2 ParamSlider). */
export function ParamSlider({ label, raw, value, onChange }: { label: string; raw: string; value: number; onChange: (v: number) => void }) {
  const id = useId()
  const [lo, hi] = sliderEnds(raw)
  const custom = value < 0 || value > 8
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = Math.max(0, (custom ? 8 : value) - 1)
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = Math.min(8, (custom ? 0 : value) + 1)
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = 8
    else if (/^[1-9]$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) next = Number(e.key) - 1
    if (next === null) return
    e.preventDefault()
    if (next !== value) onChange(next)
  }
  return (
    <div className={styles.field}>
      <div className={styles.fieldHead}>
        <span id={id} className={styles.label}>
          {label}
        </span>
        <span className={styles.value}>{sliderText(value)}</span>
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-labelledby={id}
        aria-valuemin={1}
        aria-valuemax={9}
        aria-valuenow={custom ? undefined : value + 1}
        aria-valuetext={custom ? `Custom ${value}` : `${value + 1} of 9`}
        className={cx(styles.slider, custom && styles.custom)}
        onKeyDown={onKeyDown}
      >
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} className={cx(styles.segment, !custom && i <= value && styles.filled, !custom && i === value && styles.current)} onClick={() => onChange(i)} />
        ))}
      </div>
      <div className={styles.ends} aria-hidden="true">
        <span>{lo}</span>
        <span>{hi}</span>
      </div>
    </div>
  )
}

/** 4-way direction choice (§10.2 DirectionPad, ZZT SidebarPromptDirection). */
export function DirectionPad({ label, value, onChange, allowIdle = false }: { label: string; value: Direction; onChange: (d: Direction) => void; allowIdle?: boolean }) {
  const id = useId()
  const order: Direction[] = allowIdle ? ['n', 'w', 'idle', 'e', 's'] : ['n', 'w', 'e', 's']
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const map: Record<string, Direction> = { ArrowUp: 'n', ArrowDown: 's', ArrowLeft: 'w', ArrowRight: 'e' }
    const d = map[e.key]
    if (!d) return
    e.preventDefault()
    refs.current[d]?.focus()
    onChange(d)
  }
  const cell = (d: Direction, area: string) => (
    <button
      key={d}
      ref={(el) => {
        refs.current[d] = el
      }}
      type="button"
      role="radio"
      aria-checked={value === d}
      aria-label={DIRECTION_NAMES[d]}
      tabIndex={value === d ? 0 : -1}
      className={cx(styles.dir, value === d && styles.dirOn)}
      style={{ gridArea: area }}
      onClick={() => onChange(d)}
    >
      {DIRECTION_ARROWS[d]}
    </button>
  )
  return (
    <div className={styles.field}>
      <span id={id} className={styles.label}>
        {label}
      </span>
      <div role="radiogroup" aria-labelledby={id} data-scope="global" className={styles.pad} onKeyDown={onKeyDown}>
        {order.map((d) => cell(d, d === 'idle' ? 'c' : d))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Popover
// ---------------------------------------------------------------------------

export function BrushTemplatePopover({ open, anchor, onClose }: { open: boolean; anchor: RefObject<HTMLElement | null>; onClose: () => void }) {
  const brush = useStore((s) => s.editor.brush)
  const name = elementLabel(brush.element)
  return (
    <Popover open={open} anchor={anchor} onClose={onClose} width={296} title={`New ${name}s use…`} placement="right-start">
      {open && brush.stat && <TemplateFields brush={brush as Brush & { stat: StatTemplate }} />}
    </Popover>
  )
}

function TemplateFields({ brush }: { brush: Brush & { stat: StatTemplate } }) {
  const d = getElement(brush.element)
  const t = brush.stat
  const boards = useStore((s) => s.doc.world.boards)
  const charRef = useRef<HTMLButtonElement | null>(null)
  const [charOpen, setCharOpen] = useState(false)
  const set = (patch: Partial<StatTemplate>): void => setBrushTemplate({ ...t, ...patch })
  const bullet = d.paramBulletTypeName !== ''
  return (
    <div className={styles.fields}>
      {d.param1Name &&
        (brush.element === E.OBJECT ? (
          <div className={styles.field}>
            <span className={styles.label}>{promptLabel(d.param1Name)}</span>
            <button ref={charRef} type="button" className={styles.charButton} onClick={() => setCharOpen(true)} aria-label={`Character: ${describeChar(t.p1)}. Change`}>
              <span className={styles.charWell}>
                <Glyph char={t.p1} attr={brush.colour} scale={2} />
              </span>
              <span className={styles.value}>{describeChar(t.p1)}</span>
            </button>
            <CP437PickerPopover open={charOpen} anchor={charRef} value={t.p1} onPick={(c) => set({ p1: c })} onClose={() => setCharOpen(false)} />
          </div>
        ) : (
          <ParamSlider label={promptLabel(d.param1Name)} raw={d.param1Name} value={t.p1} onChange={(v) => set({ p1: v })} />
        ))}
      {d.param2Name && (
        <ParamSlider
          label={promptLabel(d.param2Name)}
          raw={d.param2Name}
          value={bullet ? t.p2 & 0x7f : t.p2}
          onChange={(v) => set({ p2: bullet ? (t.p2 & 0x80) | v : v })}
        />
      )}
      {bullet && (
        <div className={styles.field}>
          <span className={styles.label}>{promptLabel(d.paramBulletTypeName)}</span>
          <Segmented
            aria-label={promptLabel(d.paramBulletTypeName)}
            value={t.p2 & 0x80 ? 'stars' : 'bullets'}
            options={[
              { value: 'bullets', label: 'Bullets' },
              { value: 'stars', label: 'Stars' },
            ]}
            onChange={(v) => set({ p2: (t.p2 & 0x7f) | (v === 'stars' ? 0x80 : 0) })}
          />
        </div>
      )}
      {d.paramDirName && (
        <DirectionPad
          label={promptLabel(d.paramDirName)}
          value={directionOf(t.stepX, t.stepY)}
          onChange={(dir) => set({ stepX: DIRECTION_STEPS[dir].x, stepY: DIRECTION_STEPS[dir].y })}
        />
      )}
      {d.paramBoardName && (
        <div className={styles.field}>
          <NumberField
            label={promptLabel(d.paramBoardName)}
            value={t.p3}
            min={0}
            max={255}
            onChange={(v) => set({ p3: v })}
            hint={boards[t.p3] ? `${t.p3} · ${bstrToUnicode(boards[t.p3].title) || 'Untitled'}${t.p3 === 0 ? ' (title screen)' : ''}` : `Board ${t.p3} doesn't exist yet`}
          />
        </div>
      )}
      <NumberField label="Speed (cycle)" value={t.cycle} min={0} max={32767} onChange={(v) => set({ cycle: v })} hint={t.cycle === 0 ? 'Never acts' : `Acts once every ${t.cycle} tick${t.cycle === 1 ? '' : 's'}. 1 is fastest.`} />
      {t.code !== undefined && t.code !== '' && (
        <div className={styles.code}>
          <span className={styles.value}>
            Program: {codeLines(t.code)} line{codeLines(t.code) === 1 ? '' : 's'}
            {t.codeSource ? ` · from ${t.codeSource}` : ''}
          </span>
          <Switch checked={t.shareCode === true} onChange={(b) => appStore.getState().editor.setBrush({ ...brush, stat: { ...t, shareCode: b } }, 'template')} label="Share code between copies (bind)" description="Copies store the program once; editing one changes all." />
          <Button size="sm" variant="secondary" onClick={clearBrushCode}>
            Clear code
          </Button>
        </div>
      )}
      <button type="button" className={styles.reset} onClick={resetBrushTemplate}>
        Reset to ZZT defaults
      </button>
    </div>
  )
}

/** The template line under the brush name (click opens the popover). */
export function TemplateLine({ brush }: { brush: Brush }) {
  const ref = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const boards = useStore((s) => s.doc.world.boards)
  if (!brush.stat || brush.element === E.PLAYER) return null
  const code = brush.stat.code ?? ''
  const summary = templateSummary(brush.element, brush.stat, (i) => (boards[i] ? bstrToUnicode(boards[i].title) || undefined : undefined))
  return (
    <>
      <button ref={ref} type="button" className={styles.line} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} title="Settings new tiles are placed with">
        {code !== '' ? (
          <span className={styles.lineText}>
            {elementLabel(brush.element)} with code ({codeLines(code)} line{codeLines(code) === 1 ? '' : 's'}){brush.stat.codeSource ? ` · from ${brush.stat.codeSource}` : ''}
          </span>
        ) : (
          <span className={styles.lineText}>{summary.join(' · ')}</span>
        )}
        <span aria-hidden="true">▸</span>
      </button>
      {code !== '' && (
        <button type="button" className={styles.clearCode} onClick={() => clearBrushCode()}>
          Clear code
        </button>
      )}
      <BrushTemplatePopover open={open} anchor={ref} onClose={() => setOpen(false)} />
    </>
  )
}

/** Drop the program a picked-up Object/Scroll brush carries (new copies start with no code). */
export function clearBrushCode(): void {
  const b = appStore.getState().editor.brush
  if (!b.stat) return
  appStore.getState().editor.setBrush({ ...b, stat: { ...b.stat, code: undefined, codeSource: undefined, shareCode: undefined } }, 'template')
}
