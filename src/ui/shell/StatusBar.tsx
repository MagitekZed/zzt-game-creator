/**
 * StatusBar (UI-SPEC §2.7, 28 h): mode chips · readout (§5.4) · hint (tool
 * hint; HUD messages echo here) · autosave text · limit meters (§14.2) +
 * MeterPopover · zoom · keymap preset chip (→ Settings › Keyboard).
 *
 * The readout and the hint change with the pointer, so they are written
 * imperatively from store subscriptions (no React renders on hover).
 */

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { keymapPresetInfo } from '../../state/keymaps'
import { lastMoved, pointerStore } from '../../state/slices/pointer'
import { appStore, useStore } from '../../state/store'
import { DEFAULT_HUD_MS } from '../../state/slices/view'
import { toolPreviewStore } from '../tools'
import type { ToolId } from '../../state/types'
import { Button, Meter, Popover, Tooltip, useDevicePixelRatio } from '../primitives'
import type { MeterLevel } from '../primitives'
import { PALETTE_RGB } from '../../core/elements'
import { BlockerIcon, SpinnerIcon, WarningIcon } from './icons'
import { openSettings } from './commands'
import { useDelayedFlag } from './hooks'
import { meterMode } from './layout'
import {
  METER_COPY,
  METER_KEYS,
  METER_LABELS,
  boardBreakdown,
  boardLabel,
  fallbackMeters,
  formatBytes,
  meterDisplay,
  meterUiLevel,
  meterValueText,
  topCodeObjects,
  worstLevel,
} from './meters'
import type { MeterKey } from './meters'
import { ModeChips } from './ModeChip'
import { describeCell } from './readout'
import type { ReadoutPart } from './readout'
import { clockTime, clockTimeSeconds } from './worldStatus'
import { zoomLabel } from './zoom'
import styles from './StatusBar.module.css'

export interface StatusBarProps {
  readonly width?: number
}

export function StatusBar({ width = 1920 }: StatusBarProps) {
  const screen = useStore((s) => s.view.screen)
  const editing = screen === 'editor'
  return (
    <div className={styles.bar} data-testid="StatusBar">
      {editing && (
        <>
          <ModeChips max={2} />
          <CursorReadout width={width} />
          <StatusHint />
        </>
      )}
      <span className={styles.spacer} />
      <AutosaveIndicator />
      {editing && (
        <>
          <LimitMeters mode={meterMode(width)} />
          <ZoomReadout />
        </>
      )}
      <KeymapChip />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Readout (imperative)
// ---------------------------------------------------------------------------

function renderParts(el: HTMLElement, parts: readonly ReadoutPart[], maxDrop: number): void {
  const doc = el.ownerDocument
  const frag = doc.createDocumentFragment()
  for (const p of parts) {
    if (p.drop !== undefined && p.drop <= maxDrop) continue
    const span = doc.createElement('span')
    if (p.kind === 'swatch' && p.attr !== undefined) {
      span.className = styles.swatch
      span.style.background = PALETTE_RGB[(p.attr >> 4) & 7]
      span.style.color = PALETTE_RGB[p.attr & 15]
      span.textContent = '■'
    } else {
      span.className = p.kind === 'value' ? styles.value : styles.dim
      span.textContent = p.text
    }
    frag.appendChild(span)
  }
  el.replaceChildren(frag)
}

/** §5.4 readout of whichever moved last: the mouse hover cell or the keyboard cursor (§4.2). */
export function CursorReadout({ width = 1920 }: { width?: number }) {
  const ref = useRef<HTMLSpanElement | null>(null)
  const maxDrop = width < 1280 ? 2 : width < 1440 ? 1 : 0
  useEffect(() => {
    let frame = 0
    const draw = (): void => {
      frame = 0
      const el = ref.current
      if (!el) return
      const s = appStore.getState()
      const p = pointerStore.getState()
      const cell = lastMoved(p) === 'pointer' && p.hover !== null ? p.hover : s.editor.cursor
      renderParts(el, describeCell(s.doc.world, s.editor.boardIndex, cell.x, cell.y, { expert: s.prefs.experience === 'expert' }), maxDrop)
    }
    const schedule = (): void => {
      if (frame !== 0) return
      frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(draw) : (setTimeout(draw, 16) as unknown as number)
    }
    draw()
    const offs = [
      pointerStore.subscribe((s) => s.hover, schedule),
      pointerStore.subscribe((s) => s.lastKeyTs, schedule),
      appStore.subscribe((s) => s.editor.cursor, schedule),
      appStore.subscribe((s) => s.editor.boardIndex, schedule),
      appStore.subscribe((s) => s.doc.world, schedule),
      appStore.subscribe((s) => s.prefs.experience, schedule),
    ]
    return () => {
      offs.forEach((off) => off())
      if (frame !== 0 && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
    }
  }, [maxDrop])
  return <span ref={ref} className={styles.readout} aria-hidden="true" data-testid="CursorReadout" />
}

const DEFAULT_HINTS: Readonly<Record<ToolId, string>> = {
  pencil: 'Click to paint · Alt pick · Shift+click line',
  eraser: 'Click to erase · Shift+click erases a line',
  line: 'Drag a line · Shift snaps to 45°',
  rect: 'Drag corner to corner · Shift makes a square',
  fill: 'Click to fill · Shift+click fills every match',
  select: 'Drag to select · Shift adds · Alt subtracts · double-click selects alike',
  eyedropper: 'Click to pick up a tile',
  text: 'Click to place the caret, then type',
  hand: 'Drag to pan',
}

/** Tool hint (WP3's toolPreviewStore.hint, else a default) or the current HUD message. */
export function StatusHint() {
  const ref = useRef<HTMLSpanElement | null>(null)
  useEffect(() => {
    const draw = (): void => {
      const el = ref.current
      if (!el) return
      const s = appStore.getState()
      const hud = s.view.hud
      const text = hud ? hud.text : toolPreviewStore.getState().hint || DEFAULT_HINTS[s.editor.tool]
      const kind = hud ? hud.kind : 'hint'
      // The tool preview notifies on every hovered cell: touch the DOM only when the hint changes (BUILD-PLAN §3).
      if (el.textContent !== text) el.textContent = text
      if (el.dataset.kind !== kind) el.dataset.kind = kind
    }
    draw()
    const offs = [
      toolPreviewStore.subscribe(draw),
      appStore.subscribe((s) => s.view.hud, draw),
      appStore.subscribe((s) => s.editor.tool, draw),
    ]
    return () => offs.forEach((off) => off())
  }, [])
  return <span ref={ref} className={styles.hint} data-testid="StatusHint" />
}

// ---------------------------------------------------------------------------
// Autosave, zoom, keymap
// ---------------------------------------------------------------------------

export function AutosaveIndicator() {
  const state = useStore((s) => s.files.autosave.state)
  const at = useStore((s) => s.files.autosave.at)
  const savedAt = useStore((s) => s.files.savedAt)
  const inSync = useStore((s) => s.files.savedRev === s.doc.rev)
  const busy = state === 'pending' || state === 'writing'
  const showSpinner = useDelayedFlag(busy, 300)
  if (state === 'error') {
    return (
      <span className={styles.autosaveError} role="status">
        <WarningIcon size={14} aria-hidden="true" />
        Browser storage is full — save to a file now
      </span>
    )
  }
  if (busy && showSpinner) {
    return (
      <span className={styles.autosave} role="status">
        <SpinnerIcon size={12} className={styles.spin} aria-hidden="true" />
        Autosaving…
      </span>
    )
  }
  // "Saved to file" while the file matches the document; after further edits, the autosave time.
  if (inSync && savedAt !== null) return <span className={styles.autosave}>Saved to file {clockTime(savedAt)}</span>
  if (at !== null) return <span className={styles.autosave}>Autosaved {clockTimeSeconds(at)}</span>
  return null
}

function ZoomReadout() {
  const zoom = useStore((s) => s.view.zoomStep)
  const fit = useStore((s) => s.view.fit)
  const dpr = useDevicePixelRatio()
  return (
    <span className={styles.zoom} title="Board zoom">
      {zoomLabel(zoom, dpr)}
      {fit ? ' · Fit' : ''}
    </span>
  )
}

function KeymapChip() {
  const preset = useStore((s) => s.prefs.keymap)
  const info = keymapPresetInfo(preset)
  return (
    <Tooltip content="Keyboard preset — change it in Settings › Keyboard" describe={false}>
      <button type="button" className={styles.keymap} aria-label={`Keyboard preset: ${info.label}. Open keyboard settings`} onClick={() => openSettings({ get: appStore.getState }, 'keyboard')}>
        {info.label}
      </button>
    </Tooltip>
  )
}

// ---------------------------------------------------------------------------
// Limit meters (§14.2)
// ---------------------------------------------------------------------------

/** validation.meters once the validator reported, else meters computed with core. */
export function useMeters() {
  const reported = useStore((s) => s.validation.rev >= 0)
  const meters = useStore((s) => s.validation.meters)
  const world = useStore((s) => s.doc.world)
  const boardIndex = useStore((s) => s.editor.boardIndex)
  const thresholds = useStore((s) => s.prefs.meterThresholds)
  const fallback = useMemo(() => (reported ? null : fallbackMeters(world, boardIndex, thresholds)), [reported, world, boardIndex, thresholds])
  return fallback ?? meters
}

const LEVEL_WORD: Readonly<Record<MeterLevel, string>> = { normal: 'within limits', warn: 'close to a limit', block: 'over a limit' }

export function LimitMeters({ mode = 'full' }: { mode?: 'full' | 'compact' | 'chip' }) {
  const meters = useMeters()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement | null>(null)
  const toggle = () => setOpen((o) => !o)
  const worst = worstLevel(meters)

  return (
    <div ref={ref} className={styles.meters} role="group" aria-label="Limits">
      {mode === 'chip' ? (
        <button type="button" className={styles.limitsChip} data-level={worst} data-tour="limits" aria-haspopup="dialog" aria-expanded={open} aria-label={`Limits: ${LEVEL_WORD[worst]}. Show details`} onClick={toggle}>
          {worst === 'block' ? <BlockerIcon size={12} aria-hidden="true" /> : worst === 'warn' ? <WarningIcon size={12} aria-hidden="true" /> : null}
          Limits
        </button>
      ) : (
        METER_KEYS.map((k) => (
          <Meter
            key={k}
            label={METER_LABELS[k]}
            value={meters[k].value}
            max={meters[k].max}
            level={meterUiLevel(k, meters[k])}
            display={meterDisplay(k, meters[k])}
            valueText={meterValueText(k, meters[k])}
            compact={mode === 'compact'}
            tooltip={k === 'stats' ? '+ player = 151' : undefined}
            onClick={toggle}
          />
        ))
      )}
      <MeterPopover open={open} anchor={ref} onClose={() => setOpen(false)} />
    </div>
  )
}

export interface MeterPopoverProps {
  readonly open: boolean
  readonly anchor: RefObject<HTMLElement | null>
  readonly onClose: () => void
}

/** §14.2: every meter with plain-language copy, the board bytes breakdown and the biggest programs. */
export function MeterPopover({ open, anchor, onClose }: MeterPopoverProps) {
  return (
    <Popover open={open} anchor={anchor} onClose={onClose} width={320} title="Limits" placement="top-end">
      {open && <MeterDetails onClose={onClose} />}
    </Popover>
  )
}

function MeterDetails({ onClose }: { onClose: () => void }) {
  const meters = useMeters()
  const world = useStore((s) => s.doc.world)
  const boardIndex = useStore((s) => s.editor.boardIndex)
  const board = world.boards[boardIndex]
  const breakdown = useMemo(() => (board ? boardBreakdown(board) : null), [board])
  const top = useMemo(() => (board ? topCodeObjects(board) : []), [board])
  const bytesLevel = meterUiLevel('bytes', meters.bytes)

  const locate = (statIndex: number, x: number, y: number) => {
    const s = appStore.getState()
    s.view.locate({ boardIndex, x, y, statIndex })
    appStore.getState().code.openCode({ boardIndex, statIndex })
    onClose()
  }

  return (
    <div className={styles.details}>
      {METER_KEYS.map((k: MeterKey) => (
        <section key={k} className={styles.detail}>
          <div className={styles.detailHead}>
            <span className={styles.detailLabel}>{k === 'bytes' || k === 'stats' ? `${METER_LABELS[k]} · board ${boardLabel(world, boardIndex)}` : METER_LABELS[k]}</span>
            <span className={styles.detailValue} data-level={meterUiLevel(k, meters[k])}>
              {k === 'bytes' ? `${meters.bytes.value.toLocaleString('en-US')} / ${meters.bytes.max.toLocaleString('en-US')}` : meterDisplay(k, meters[k])}
            </span>
          </div>
          <p className={styles.copy}>{METER_COPY[k]}</p>
          {k === 'bytes' && breakdown && (
            <p className={styles.breakdown}>
              {breakdown.base} base · {breakdown.runs.toLocaleString('en-US')} runs × 3 = {breakdown.runBytes.toLocaleString('en-US')} · {breakdown.stats} stats × 33 ={' '}
              {breakdown.statBytes.toLocaleString('en-US')} · code {breakdown.code.toLocaleString('en-US')}
            </p>
          )}
          {k === 'bytes' && top.length > 0 && (
            <ul className={styles.top} aria-label="Biggest programs on this board">
              {top.map((o) => (
                <li key={o.statIndex}>
                  <button type="button" className={styles.link} onClick={() => locate(o.statIndex, o.x, o.y)}>
                    {o.name} ({o.x}, {o.y})
                  </button>
                  <span className={styles.dim}>{formatBytes(o.bytes)}</span>
                </li>
              ))}
            </ul>
          )}
          {k === 'bytes' && bytesLevel !== 'normal' && (
            <p className={styles.growth}>To shrink it: shorten long text, let identical objects share one program (#bind), or move part of the board to a new board.</p>
          )}
        </section>
      ))}
      <section className={styles.detail}>
        <div className={styles.detailHead}>
          <span className={styles.detailLabel}>World</span>
          <span className={styles.detailValue}>{formatBytes(meters.worldBytes)}</span>
        </div>
        <p className={styles.copy}>{METER_COPY.world}</p>
      </section>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          onClose()
          openSettings({ get: appStore.getState }, 'validation')
        }}
      >
        Change warning thresholds…
      </Button>
    </div>
  )
}

/** Clears the HUD message after its lifetime (§3.7: refusals 1600 ms, others 2000 ms). */
export function HudController() {
  const hud = useStore((s) => s.view.hud)
  useEffect(() => {
    if (!hud) return
    const ms = hud.durationMs ?? (hud.kind === 'refusal' ? 1600 : DEFAULT_HUD_MS)
    const t = setTimeout(() => {
      if (appStore.getState().view.hud === hud) appStore.getState().view.clearHud()
    }, ms)
    return () => clearTimeout(t)
  }, [hud])
  return null
}
