/**
 * CenterHeader (UI-SPEC §2.5, 40 h, spans the canvas column):
 * - left: ToolOptionsBar — the active tool's options (§7), crossfading on
 *   tool switch (§22);
 * - right: [Board | Map] (ViewSwitch), Overlays ▾ (§5.3), Grid, and the
 *   zoom group [−] [2× ▾] [+] [Fit] (zoom maths in zoom.ts).
 * Buttons run the owning package's commands (view.zoom*, view.grid,
 * view.boardOrMap, edit.*, selection.*) when registered, else the matching
 * view/editor store action.
 */

import { useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useCommandRegistry } from '../../state/commands'
import { appStore, useStore, useStoreShallow } from '../../state/store'
import type { OverlayFlags, ToolId, ToolOptions } from '../../state/types'
import { textElementForFg } from '../../state/slices/editor'
import { textElementAttr } from '../../core/elements'
import { useCommandEnabled, useRegistryVersion, useRunCommand } from '../input/useCommand'
import { useFirstKeyLabel } from './hooks'
import { Button, Glyph, IconButton, Menu, Popover, Segmented, Switch, Tooltip, useDevicePixelRatio } from '../primitives'
import type { MenuEntry } from '../primitives'
import { ChevronDownIcon, EyeIcon, FitIcon, GridIcon, MapIcon, MinusIcon, PlusIcon } from './icons'
import { BLINK_INFO, HIDDEN_THINGS_INFO, OVERLAY_INFO } from './overlayInfo'
import { cssScale, stepZoom, zoomLabel, zoomSteps } from './zoom'
import styles from './CenterHeader.module.css'

/** Run a command when it is registered (and handles the request), else the fallback. */
function useCommandOr(): (id: string, fallback: () => void) => void {
  const registry = useCommandRegistry()
  const run = useRunCommand()
  return (id, fallback) => {
    if (registry.has(id) && run(id, undefined, 'button')) return
    fallback()
  }
}

export interface CenterHeaderProps {
  /** Merged into the TopBar (short viewport): denser. */
  readonly merged?: boolean
  /** Show the tool options too (merged mode on wide windows). Default: unless merged. */
  readonly toolOptions?: boolean
}

export function CenterHeader({ merged, toolOptions = !merged }: CenterHeaderProps) {
  return (
    <div className={merged ? styles.mergedBar : styles.bar} data-testid="CenterHeader">
      {toolOptions && (
        <div className={styles.left}>
          <ToolOptionsBar />
        </div>
      )}
      <div className={styles.right}>
        <ViewSwitch />
        <OverlaysButton />
        <GridToggle />
        <ZoomControl />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tool options (§7)
// ---------------------------------------------------------------------------

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className={styles.group}>
      <span className={styles.label}>{label}</span>
      {children}
    </span>
  )
}

function OptionSegment<K extends keyof ToolOptions>({ k, label, options }: { k: K; label: string; options: readonly { value: ToolOptions[K] & string; label: string; tooltip?: string }[] }) {
  const value = useStore((s) => s.editor.toolOptions[k]) as ToolOptions[K] & string
  return (
    <Labelled label={label}>
      <Segmented className={styles.seg}
        aria-label={label}
        size="sm"
        value={value}
        options={options.map((o) => ({ value: o.value, label: o.label, ...(o.tooltip ? { tooltip: o.tooltip } : {}) }))}
        onChange={(v) => appStore.getState().editor.setToolOption(k, v as ToolOptions[K])}
      />
    </Labelled>
  )
}

function Hint({ children }: { children: ReactNode }) {
  return <span className={styles.hint}>{children}</span>
}

export function ToolOptionsBar() {
  const tool = useStore((s) => s.editor.tool)
  return (
    <div key={tool} className={styles.options} role="group" aria-label="Tool options">
      <ToolOptions tool={tool} />
    </div>
  )
}

function ToolOptions({ tool }: { tool: ToolId }) {
  switch (tool) {
    case 'pencil':
      return (
        <OptionSegment
          k="pencilAffect"
          label="Affect"
          options={[
            { value: 'tile', label: 'Tile' },
            { value: 'colour', label: 'Colour only', tooltip: 'Rewrites the colour byte; stats stay' },
            { value: 'element', label: 'Element only', tooltip: 'Keeps the colour unless the element has a fixed colour' },
          ]}
        />
      )
    case 'eraser':
      return <EraseLeaves />
    case 'line':
      return (
        <OptionSegment
          k="lineConnectivity"
          label="Steps"
          options={[
            { value: 'auto', label: 'Auto', tooltip: '4-connected for Line walls, 8-connected otherwise' },
            { value: '4', label: '4-connected' },
            { value: '8', label: '8-connected' },
          ]}
        />
      )
    case 'rect':
      return <RectMode />
    case 'fill':
      return (
        <OptionSegment
          k="fillMode"
          label="Match"
          options={[
            { value: 'zzt', label: 'ZZT match', tooltip: "Same element and colour (Empty matches any Empty), like ZZT's editor" },
            { value: 'sameElement', label: 'Same element', tooltip: 'Ignores colour' },
          ]}
        />
      )
    case 'select':
      return <SelectOptions />
    case 'eyedropper':
      return (
        <OptionSegment
          k="eyedropperMode"
          label="Pick"
          options={[
            { value: 'tile', label: 'Tile + stat', tooltip: 'Element, colour and settings (code too)' },
            { value: 'colour', label: 'Colour only', tooltip: 'Also Alt+Shift+click' },
          ]}
        />
      )
    case 'text':
      return <TextOptions />
    case 'hand':
      return <Hint>Drag to pan · Space+drag or middle-drag pans with any tool</Hint>
  }
}

function EraseLeaves() {
  const value = useStore((s) => s.prefs.eraseLeaves)
  return (
    <Labelled label="Erase leaves">
      <Segmented className={styles.seg}
        aria-label="Erase leaves"
        size="sm"
        value={value}
        options={[
          { value: 'keep', label: 'Keep colour (ZZT)', tooltip: 'Empty keeps the colour byte, like ZZT' },
          { value: 'zero', label: 'Empty $00' },
        ]}
        onChange={(v) => appStore.getState().prefs.set('eraseLeaves', v)}
      />
    </Labelled>
  )
}

function RectMode() {
  const filled = useStore((s) => s.editor.toolOptions.rectFilled)
  return (
    <Labelled label="Shape">
      <Segmented className={styles.seg}
        aria-label="Rectangle shape"
        size="sm"
        value={filled ? 'filled' : 'outline'}
        options={[
          { value: 'outline', label: 'Outline' },
          { value: 'filled', label: 'Filled', tooltip: 'Alt during a drag inverts it for that drag' },
        ]}
        onChange={(v) => appStore.getState().editor.setToolOption('rectFilled', v === 'filled')}
      />
    </Labelled>
  )
}

/** Stats inside the selection mask on the current board. */
function selectionSummary(s: ReturnType<typeof appStore.getState>): string | null {
  const sel = s.editor.selection
  if (!sel || !sel.bounds) return null
  const board = s.doc.world.boards[s.editor.boardIndex]
  let stats = 0
  if (board) {
    for (let i = 1; i < board.stats.length; i++) {
      const st = board.stats[i]
      if (st.x >= 1 && st.x <= 60 && st.y >= 1 && st.y <= 25 && sel.mask[(st.y - 1) * 60 + (st.x - 1)]) stats++
    }
  }
  return `${sel.bounds.w} × ${sel.bounds.h} · ${sel.count} cell${sel.count === 1 ? '' : 's'} · ${stats} stat${stats === 1 ? '' : 's'}`
}

const SELECTION_ACTIONS: readonly { id: string; label: string }[] = [
  { id: 'edit.copy', label: 'Copy' },
  { id: 'edit.cut', label: 'Cut' },
  { id: 'edit.delete', label: 'Delete' },
  { id: 'draw.fill', label: 'Fill' },
  { id: 'selection.outline', label: 'Outline' },
]

function SelectionAction({ id, label }: { id: string; label: string }) {
  const registry = useCommandRegistry()
  const enabled = useCommandEnabled(id)
  const key = useFirstKeyLabel(id)
  const run = useRunCommand()
  if (!registry.has(id) || !enabled) return null
  return (
    <Tooltip content={label} shortcut={key || undefined} describe={false}>
      <Button size="sm" variant="ghost" onClick={() => run(id, undefined, 'button')}>
        {label}
        {key && <span className={styles.inlineKey}>{key}</span>}
      </Button>
    </Tooltip>
  )
}

function SelectOptions() {
  useRegistryVersion()
  const summary = useStore(selectionSummary)
  return (
    <>
      <OptionSegment
        k="selectMode"
        label="Mode"
        options={[
          { value: 'replace', label: 'Replace' },
          { value: 'add', label: 'Add', tooltip: 'Or hold Shift' },
          { value: 'subtract', label: 'Subtract', tooltip: 'Or hold Alt' },
        ]}
      />
      {summary && (
        <>
          <span className={styles.divider} aria-hidden="true" />
          {SELECTION_ACTIONS.map((a) => (
            <SelectionAction key={a.id} id={a.id} label={a.label} />
          ))}
          <span className={styles.readout} aria-live="polite">
            {summary}
          </span>
        </>
      )}
    </>
  )
}

const TEXT_FGS = [9, 10, 11, 12, 13, 14, 15] as const
const TEXT_NAMES = ['White on blue', 'White on green', 'White on cyan', 'White on red', 'White on purple', 'White on brown', 'White on black']

function TextOptions() {
  // The colour typing uses (§6.5: from the choice fg), not the brush element.
  const element = useStore((s) => textElementForFg(s.editor.choice.fg))
  return (
    <>
      <Labelled label="Text colour">
        <span className={styles.swatches} role="radiogroup" aria-label="Text colour">
          {TEXT_FGS.map((fg, i) => {
            const el = textElementForFg(fg)
            const on = element === el
            return (
              <Tooltip key={fg} content={TEXT_NAMES[i]} describe={false}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={TEXT_NAMES[i]}
                  className={styles.swatch}
                  data-on={on || undefined}
                  onClick={() => {
                    const e = appStore.getState().editor
                    e.setChoice({ ...e.choice, fg })
                    appStore.getState().editor.setElement(el, 'palette')
                  }}
                >
                  <Glyph char={65} attr={textElementAttr(el)} />
                </button>
              </Tooltip>
            )
          })}
        </span>
      </Labelled>
      <OptionSegment
        k="textEnter"
        label="Enter"
        options={[
          { value: 'newline', label: 'New line' },
          { value: 'exit', label: 'Exit', tooltip: "Leaves Text mode, like ZZT's editor" },
        ]}
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// View controls
// ---------------------------------------------------------------------------

export function ViewSwitch() {
  const mode = useStore((s) => s.view.centerMode)
  const key = useFirstKeyLabel('view.boardOrMap')
  const runOr = useCommandOr()
  return (
    <Segmented className={styles.seg}
      aria-label="Board or world map"
      size="sm"
      value={mode}
      options={[
        { value: 'board', label: 'Board', tooltip: key ? `Board view · ${key}` : 'Board view' },
        { value: 'map', label: 'Map', icon: <MapIcon size={14} />, tooltip: key ? `World map · ${key}` : 'World map' },
      ]}
      onChange={(v) => {
        if (v === appStore.getState().view.centerMode) return
        runOr('view.boardOrMap', () => appStore.getState().view.setCenterMode(v))
      }}
    />
  )
}

function useOverlay<K extends keyof OverlayFlags>(k: K): OverlayFlags[K] {
  return useStore((s) => s.view.overlays[k])
}

export function OverlaysButton() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement | null>(null)
  return (
    <>
      <Tooltip content="Overlays" shortcut="O" describe={false}>
        <button ref={ref} type="button" className={styles.overlaysButton} aria-haspopup="dialog" aria-expanded={open} aria-label="Overlays" onClick={() => setOpen((o) => !o)}>
          <EyeIcon size={16} aria-hidden="true" />
          <ChevronDownIcon size={12} aria-hidden="true" />
        </button>
      </Tooltip>
      <OverlaysPopover open={open} anchor={ref} onClose={() => setOpen(false)} />
    </>
  )
}

export interface OverlaysPopoverProps {
  readonly open: boolean
  readonly anchor: RefObject<HTMLElement | null> | HTMLElement | null
  readonly onClose: () => void
}

/** §5.3: 300 w popover, a switch and a one-line description per overlay. */
export function OverlaysPopover({ open, anchor, onClose }: OverlaysPopoverProps) {
  const overlays = useStoreShallow((s) => s.view.overlays)
  const zoom = useStore((s) => s.view.zoomStep)
  const dpr = useDevicePixelRatio()
  const gridDisabled = cssScale(zoom, dpr) < 2
  const allHidden = overlays.statsUnder && overlays.colouredEmpties && overlays.objectNames && overlays.passageDestinations && overlays.statMarkers
  return (
    <Popover open={open} anchor={anchor} onClose={onClose} width={300} title="Overlays" placement="bottom-end">
      <div className={styles.overlayList}>
        <OverlayRow
          name={HIDDEN_THINGS_INFO.name}
          letter={HIDDEN_THINGS_INFO.letter}
          description={HIDDEN_THINGS_INFO.description}
          checked={allHidden}
          onChange={() => appStore.getState().view.toggleOverlay('hidden')}
        />
        {OVERLAY_INFO.map((o) => {
          const k = o.key as Exclude<keyof OverlayFlags, 'blink'>
          return (
            <OverlayRow
              key={o.key}
              name={o.name}
              letter={o.letter}
              description={o.key === 'grid' && gridDisabled ? 'Shows at 2× zoom and above.' : o.description}
              checked={overlays[k] === true}
              disabled={o.key === 'grid' && gridDisabled}
              onChange={() => appStore.getState().view.toggleOverlay(o.key)}
            />
          )
        })}
        <div className={styles.overlayRow}>
          <span className={styles.overlayText}>
            <span className={styles.overlayName}>
              {BLINK_INFO.name} <kbd className={styles.leaderKey}>O {BLINK_INFO.letter}</kbd>
            </span>
            <span className={styles.overlayDesc}>{BLINK_INFO.description}</span>
          </span>
        </div>
        <Segmented
          aria-label="Blink"
          size="sm"
          fullWidth
          value={overlays.blink}
          options={[
            { value: 'animate', label: 'Animate' },
            { value: 'still', label: 'Still' },
            { value: 'bright', label: 'Bright' },
          ]}
          onChange={(v) => appStore.getState().view.setOverlays({ blink: v })}
        />
      </div>
    </Popover>
  )
}

function OverlayRow({ name, letter, description, checked, disabled, onChange }: { name: string; letter: string; description: string; checked: boolean; disabled?: boolean; onChange: () => void }) {
  return (
    <Switch
      checked={checked}
      disabled={disabled}
      onChange={() => onChange()}
      rowClassName={styles.overlaySwitch}
      label={
        <span className={styles.overlayName}>
          {name} <kbd className={styles.leaderKey}>O {letter}</kbd>
        </span>
      }
      description={description}
    />
  )
}

export function GridToggle() {
  const grid = useOverlay('grid')
  const zoom = useStore((s) => s.view.zoomStep)
  const dpr = useDevicePixelRatio()
  const gridKey = useFirstKeyLabel('view.grid')
  const overlayKey = useFirstKeyLabel('view.overlay.grid')
  const key = gridKey || overlayKey
  const runOr = useCommandOr()
  const disabled = cssScale(zoom, dpr) < 2
  return (
    <IconButton
      icon={<GridIcon />}
      label="Grid"
      size="md"
      pressed={grid}
      shortcut={key || undefined}
      disabled={disabled}
      disabledReason="The grid shows at 2× zoom and above"
      onClick={() => runOr('view.grid', () => appStore.getState().view.toggleOverlay('grid'))}
    />
  )
}

export function ZoomControl() {
  const zoom = useStore((s) => s.view.zoomStep)
  const fit = useStore((s) => s.view.fit)
  const dpr = useDevicePixelRatio()
  const steps = useMemo(() => zoomSteps(dpr), [dpr])
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement | null>(null)
  const runOr = useCommandOr()
  const inKey = useFirstKeyLabel('view.zoomIn')
  const outKey = useFirstKeyLabel('view.zoomOut')
  const fitKey = useFirstKeyLabel('view.zoomFit')
  const label = zoomLabel(zoom, dpr)
  const min = steps[0]
  const max = steps[steps.length - 1]

  const items: MenuEntry[] = steps.map((s) => ({
    id: `zoom-${s}`,
    label: zoomLabel(s, dpr),
    checked: !fit && s === zoom,
    radio: true,
    onSelect: () => appStore.getState().view.setZoom(s),
  }))
  items.push({ type: 'separator', id: 'sep' }, { id: 'zoom-fit', label: 'Fit', checked: fit, radio: true, ...(fitKey ? { shortcut: fitKey } : {}), onSelect: () => runOr('view.zoomFit', () => appStore.getState().view.fitZoom()) })

  return (
    <span className={styles.zoom} role="group" aria-label="Zoom">
      <IconButton
        icon={<MinusIcon />}
        label="Zoom out"
        shortcut={outKey || undefined}
        disabled={zoom <= min}
        disabledReason="Smallest zoom"
        onClick={() => runOr('view.zoomOut', () => appStore.getState().view.setZoom(stepZoom(zoom, -1, dpr)))}
      />
      <button ref={ref} type="button" className={styles.zoomValue} aria-haspopup="menu" aria-expanded={open} aria-label={`Zoom ${label}${fit ? ' (fit)' : ''}. Choose a zoom`} onClick={() => setOpen((o) => !o)}>
        {label}
        <ChevronDownIcon size={12} aria-hidden="true" />
      </button>
      <Menu open={open} anchor={ref} items={items} onClose={() => setOpen(false)} minWidth={140} aria-label="Zoom" placement="bottom-end" />
      <IconButton
        icon={<PlusIcon />}
        label="Zoom in"
        shortcut={inKey || undefined}
        disabled={zoom >= max}
        disabledReason="Largest zoom"
        onClick={() => runOr('view.zoomIn', () => appStore.getState().view.setZoom(stepZoom(zoom, 1, dpr)))}
      />
      <Tooltip content="Fit the board in the window" shortcut={fitKey || undefined} describe={false}>
        <button type="button" className={styles.fit} aria-pressed={fit} onClick={() => runOr('view.zoomFit', () => appStore.getState().view.fitZoom())}>
          <FitIcon size={14} aria-hidden="true" />
          Fit
        </button>
      </Tooltip>
    </span>
  )
}
