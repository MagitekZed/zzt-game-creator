/**
 * ToolRail (UI-SPEC §2.6): Select · Pencil, Eraser, Line, Rectangle, Fill,
 * Eyedropper, Text · Hand. 36×36 buttons, groups split by a hairline; the
 * active preset's key in the corner; tooltip "Pencil — B · Shift+click draws
 * a straight line". A toolbar with roving focus (↑/↓, Home/End). Below the
 * tools: the mode chips, and — when the LeftDock is hidden — the brush chip
 * (MiniToolbelt host). Below 1280 px the docks open as flyouts from here.
 */

import { Fragment, useRef, useState, type ComponentType, type KeyboardEvent } from 'react'
import * as paletteModule from '../palette'
import { useCommandRegistry } from '../../state/commands'
import type { KeySpec } from '../../state/commands'
import { formatKeySpec } from '../../state/keymaps'
import { appStore, useStore } from '../../state/store'
import type { ToolId } from '../../state/types'
import { TOOL_RAIL_ORDER } from '../../state/types'
import { useRegistryVersion, useRunCommand } from '../input/useCommand'
import { Glyph, IconButton, Tooltip } from '../primitives'
import { getElement, isTextElement } from '../../core/elements'
import { CP437_TO_UNICODE } from '../../core/cp437'
import { renderTile } from './glyphs'
import { PanelLeftIcon, PanelRightIcon, TOOL_ICONS } from './icons'
import { ModeChips } from './ModeChip'
import { shellStore, useShell } from './shellStore'
import styles from './ToolRail.module.css'

export const TOOL_NAMES: Readonly<Record<ToolId, string>> = {
  select: 'Select',
  pencil: 'Pencil',
  eraser: 'Eraser',
  line: 'Straight line',
  rect: 'Rectangle',
  fill: 'Fill',
  eyedropper: 'Eyedropper',
  text: 'Text',
  hand: 'Hand',
}

const TOOL_TIPS: Readonly<Record<ToolId, string>> = {
  select: 'Shift adds · Alt subtracts · double-click selects alike',
  pencil: 'Shift+click draws a straight line',
  eraser: 'Shift+click erases a straight line',
  line: 'Shift snaps to 0/45/90°',
  rect: 'Press again for outline / filled',
  fill: 'Press again for the match mode',
  eyedropper: 'Or hold Alt with any paint tool',
  text: 'Or F4 at the keyboard cursor',
  hand: 'Or hold Space and drag, or drag with the middle button',
}

/** Groups on the rail (§2.6): Select · paint tools · Hand. */
const GROUP_START: ReadonlySet<ToolId> = new Set(['pencil', 'hand'])

/** Compact corner label of a key ('B', '⇧1'). */
export function cornerLabel(spec: KeySpec | undefined): string | undefined {
  if (!spec) return undefined
  if (spec.ctrl || spec.alt || spec.meta || spec.leader) return undefined
  const base = formatKeySpec({ ...spec, shift: false })
  return spec.shift ? `⇧${base}` : base
}

/** Run tool.<id> (WP3) or, until it is registered, set the tool directly. */
export function useSelectTool(): (t: ToolId) => void {
  const registry = useCommandRegistry()
  const run = useRunCommand()
  return (t) => {
    const id = `tool.${t}`
    if (registry.has(id) && run(id, undefined, 'button')) return
    appStore.getState().editor.setTool(t)
  }
}

export interface ToolRailProps {
  /** LeftDock hidden (collapsed / squeezed by the Code panel): show the brush chip. */
  readonly showBrushChip?: boolean
  /** Docks are flyouts (< 1280 px): show the dock toggles. */
  readonly flyouts?: boolean
}

export function ToolRail({ showBrushChip, flyouts }: ToolRailProps) {
  const registry = useCommandRegistry()
  useRegistryVersion()
  const tool = useStore((s) => s.editor.tool)
  const rectFilled = useStore((s) => s.editor.toolOptions.rectFilled)
  const preset = useStore((s) => s.prefs.keymap)
  const select = useSelectTool()
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const [focusIdx, setFocusIdx] = useState(-1)
  const tabStop = focusIdx >= 0 ? focusIdx : Math.max(0, TOOL_RAIL_ORDER.indexOf(tool))

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    let next = -1
    if (e.key === 'ArrowDown') next = (i + 1) % TOOL_RAIL_ORDER.length
    else if (e.key === 'ArrowUp') next = (i - 1 + TOOL_RAIL_ORDER.length) % TOOL_RAIL_ORDER.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = TOOL_RAIL_ORDER.length - 1
    if (next < 0) return
    e.preventDefault()
    setFocusIdx(next)
    refs.current[next]?.focus()
  }

  return (
    <div className={styles.rail} data-testid="ToolRail">
      <div role="toolbar" aria-label="Tools" aria-orientation="vertical" className={styles.tools}>
        {TOOL_RAIL_ORDER.map((t, i) => {
          const specs = registry.keysFor(`tool.${t}`, preset)
          const keyLabels = specs.map((s) => formatKeySpec(s, registry.platform))
          const Icon = t === 'rect' && rectFilled ? TOOL_ICONS.rectFilled : TOOL_ICONS[t]
          const name = t === 'rect' ? `Rectangle (${rectFilled ? 'filled' : 'outline'})` : TOOL_NAMES[t]
          const tip = `${name}${keyLabels.length ? ` — ${keyLabels.join(' · ')}` : ''} · ${TOOL_TIPS[t]}`
          return (
            <Fragment key={t}>
              {GROUP_START.has(t) && <span className={styles.divider} role="separator" aria-orientation="horizontal" />}
              <IconButton
                ref={(el) => {
                  refs.current[i] = el
                }}
                variant="rail"
                icon={<Icon />}
                label={TOOL_NAMES[t]}
                tooltip={tip}
                pressed={tool === t}
                cornerKey={cornerLabel(specs[0])}
                tabIndex={i === tabStop ? 0 : -1}
                aria-keyshortcuts={keyLabels.join(' ') || undefined}
                onClick={() => select(t)}
                onKeyDown={(e) => onKeyDown(e, i)}
                onFocus={() => setFocusIdx(i)}
              />
            </Fragment>
          )
        })}
      </div>
      <div className={styles.chips}>
        <ModeChips vertical max={2} />
      </div>
      <div className={styles.bottom}>
        {showBrushChip && <BrushHost />}
        {flyouts && <FlyoutToggles />}
      </div>
    </div>
  )
}

/** WP4's MiniToolbelt (brush chip, fg/bg pair, palette flyout) when it exists; else the shell's brush chip. */
function BrushHost() {
  const MiniToolbelt = (paletteModule as unknown as Record<string, unknown>).MiniToolbelt as ComponentType | undefined
  return MiniToolbelt ? <MiniToolbelt /> : <BrushChip />
}

/** MiniToolbelt brush chip (§2.1): the brush glyph; click shows the LeftDock again. */
function BrushChip() {
  const element = useStore((s) => s.editor.brush.element)
  const colour = useStore((s) => s.editor.brush.colour)
  const name = getElement(element).displayName || `Element ${element}`
  const { char, attr } = renderTile(element, colour)
  return (
    <Tooltip content={`Brush: ${name}${isTextElement(element) ? ` '${CP437_TO_UNICODE[colour] ?? ''}'` : ''} — click to show the brush panel`} side="right">
      <button
        type="button"
        className={styles.brush}
        aria-label={`Brush: ${name}. Show the brush panel`}
        onClick={() => {
          const s = appStore.getState()
          // Collapsed by the user: show it again. Squeezed by the Code panel: open it as a flyout over the canvas.
          if (s.view.layout.leftCollapsed) s.view.setLayout({ leftCollapsed: false })
          else shellStore.getState().setFlyout(shellStore.getState().flyout === 'left' ? null : 'left')
        }}
      >
        <Glyph char={char} attr={attr} scale={2} />
      </button>
    </Tooltip>
  )
}

function FlyoutToggles() {
  const flyout = useShell((s) => s.flyout)
  const toggle = (f: 'left' | 'right') => {
    const l = appStore.getState().view.layout
    // A collapsed dock would only show its collapsed tab inside the flyout.
    if (f === 'right' && l.rightCollapsed) appStore.getState().view.setLayout({ rightCollapsed: false })
    if (f === 'left' && l.leftCollapsed) appStore.getState().view.setLayout({ leftCollapsed: false })
    shellStore.getState().setFlyout(flyout === f ? null : f)
  }
  return (
    <>
      <IconButton variant="rail" icon={<PanelLeftIcon />} label="Elements, boards and brush" pressed={flyout === 'left'} onClick={() => toggle('left')} />
      <IconButton variant="rail" icon={<PanelRightIcon />} label="Inspector" pressed={flyout === 'right'} onClick={() => toggle('right')} />
    </>
  )
}
