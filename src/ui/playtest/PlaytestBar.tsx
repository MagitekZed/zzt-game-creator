/**
 * Playtest top bar (UI-SPEC §17.2, 44 h): "PLAYTEST" chip + what is being
 * tested · status chip · Restart (F5) · volume · emulator zoom · cheat-sheet
 * toggle · Back to editor (Ctrl+Enter, primary).
 */

import { useId, useRef } from 'react'
import type { ChangeEvent } from 'react'
import { formatKeySpec } from '../../state/keymaps'
import { useCommandRegistry } from '../../state/commands'
import { hasOverrides } from '../../state/slices/playtest'
import { useStore, useStoreShallow } from '../../state/store'
import { useCommandKeys, useRunCommand } from '../input'
import { KeyboardIcon, MuteIcon, RestartIcon, VolumeIcon } from '../icons'
import { Badge, Button, IconButton, Kbd, Segmented, Tooltip, toAriaKeyShortcuts } from '../primitives'
import type { SegmentedOption } from '../primitives'
import { describeOverrides, originText, worldDisplayName } from './model'
import type { EmulatorZoom } from './model'
import { StatusChip } from './StatusChip'
import styles from './PlaytestBar.module.css'

export interface PlaytestBarProps {
  readonly zoom: EmulatorZoom
  readonly onZoom: (z: EmulatorZoom) => void
  /** Zooms that would be capped at the current window size. */
  readonly zoomDisabled: ReadonlySet<EmulatorZoom>
  readonly cheatSheetOpen: boolean
  readonly onToggleCheatSheet: () => void
  readonly titleId: string
}

/** Display label and aria-keyshortcuts of a command's first key ('' / undefined when unbound). */
function useFirstKey(id: string): { label: string; aria: string | undefined } {
  const registry = useCommandRegistry()
  const keys = useCommandKeys(id)
  if (keys.length === 0) return { label: '', aria: undefined }
  return { label: formatKeySpec(keys[0], registry.platform), aria: toAriaKeyShortcuts(formatKeySpec(keys[0], 'other')) }
}

function TestTitle({ titleId }: { titleId: string }) {
  const { world, origin, name, overrides, playAnyway } = useStoreShallow((s) => ({
    world: s.doc.world,
    origin: s.playtest.origin,
    name: worldDisplayName(s),
    overrides: s.playtest.options.overrides,
    playAnyway: s.playtest.run?.playAnyway ?? false,
  }))
  const custom = hasOverrides(overrides) ? describeOverrides(overrides) : ''
  return (
    <div className={styles.title}>
      <span className={styles.chip}>Playtest</span>
      <span id={titleId} className={styles.what} title={origin ? `${name} · ${originText(world, origin)}` : name}>
        <span className={styles.world}>{name}</span>
        {origin && <span className={styles.origin}> · {originText(world, origin)}</span>}
      </span>
      {custom !== '' && (
        <Tooltip content={`Started with ${custom}. Your world isn't changed.`}>
          <span tabIndex={0} className={styles.badgeTrigger}>
            <Badge tone="accent">Custom start</Badge>
          </span>
        </Tooltip>
      )}
      {playAnyway && (
        <Tooltip content="This test runs despite Blockers, so ZZT may crash or misbehave. See the notes in the cheat sheet.">
          <span tabIndex={0} className={styles.badgeTrigger}>
            <Badge tone="block">Blockers ignored</Badge>
          </span>
        </Tooltip>
      )}
    </div>
  )
}

function VolumeControl() {
  const volume = useStore((s) => s.playtest.options.volume)
  const setOptions = useStore((s) => s.playtest.setOptions)
  const lastAudible = useRef(volume > 0 ? volume : 0.2)
  const sliderId = useId()
  const pct = Math.round(volume * 100)
  const onSlide = (e: ChangeEvent<HTMLInputElement>) => {
    const v = Math.min(100, Math.max(0, Number(e.target.value))) / 100
    if (v > 0) lastAudible.current = v
    setOptions({ volume: v })
  }
  const muted = volume === 0
  return (
    <div className={styles.volume}>
      <IconButton
        icon={muted ? <MuteIcon /> : <VolumeIcon />}
        label={muted ? 'Unmute' : 'Mute'}
        size="md"
        onClick={() => setOptions({ volume: muted ? lastAudible.current : 0 })}
      />
      <label className="zgc-sr-only" htmlFor={sliderId}>
        Game volume
      </label>
      <input
        id={sliderId}
        className={styles.slider}
        type="range"
        min={0}
        max={100}
        step={5}
        value={pct}
        onChange={onSlide}
        aria-valuetext={`${pct}%`}
        style={{ ['--fill' as string]: `${pct}%` }}
      />
      <span className={styles.pct} aria-hidden="true">
        {pct}%
      </span>
    </div>
  )
}

export function PlaytestBar({ zoom, onZoom, zoomDisabled, cheatSheetOpen, onToggleCheatSheet, titleId }: PlaytestBarProps) {
  const run = useRunCommand()
  const restartKey = useFirstKey('playtest.restart')
  const backKey = useFirstKey('playtest.stop')
  const canRestart = useStore((s) => s.playtest.run !== null && !s.playtest.stopping)
  const zoomOptions: SegmentedOption<EmulatorZoom>[] = [
    { value: '1x', label: '1×', disabled: zoomDisabled.has('1x'), tooltip: 'Actual size (640 × 350)' },
    { value: '2x', label: '2×', disabled: zoomDisabled.has('2x'), tooltip: zoomDisabled.has('2x') ? 'Needs a larger window' : 'Double size' },
    { value: 'fit', label: 'Fit', tooltip: 'Largest sharp size that fits' },
  ]
  return (
    <div className={styles.bar}>
      <TestTitle titleId={titleId} />
      <StatusChip />
      <div className={styles.actions}>
        <Button
          variant="ghost"
          icon={<RestartIcon />}
          iconEnd={restartKey.label ? <Kbd quiet combo={restartKey.label} /> : undefined}
          aria-keyshortcuts={restartKey.aria}
          disabled={!canRestart}
          onClick={() => run('playtest.restart')}
        >
          Restart
        </Button>
        <VolumeControl />
        <Segmented<EmulatorZoom> size="sm" aria-label="Game size" value={zoom} options={zoomOptions} onChange={onZoom} />
        <IconButton
          icon={<KeyboardIcon />}
          label={cheatSheetOpen ? 'Hide cheat sheet' : 'Show cheat sheet'}
          pressed={cheatSheetOpen}
          onClick={onToggleCheatSheet}
        />
        <Button
          variant="primary"
          iconEnd={backKey.label ? <Kbd className={styles.primaryKbd} combo={backKey.label} /> : undefined}
          aria-keyshortcuts={backKey.aria}
          onClick={() => run('playtest.stop')}
          data-playtest-back=""
        >
          Back to editor
        </Button>
      </div>
    </div>
  )
}
