/**
 * Settings dialog (UI-SPEC §21; Ctrl+, · 720×560, left nav): General (incl.
 * UI scale) · Keyboard (preset + KeymapEditor) · Editing · View · Code ·
 * Validation · Playtest · Storage (incl. the stored worlds, with sizes and
 * Delete). Every control writes prefs immediately (prefs persist
 * in localStorage). Dialog kind 'settings'; `dialog.props.section` opens a
 * section directly (StatusBar preset chip → Keyboard).
 */

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useCommandRegistry } from '../../state/commands'
import { KEYMAP_PRESETS } from '../../state/keymaps'
import type { PrefsState } from '../../state/slices/prefs'
import { DEFAULT_PREFS } from '../../state/slices/prefs'
import { appStore, useStore, useStoreShallow } from '../../state/store'
import type { DialogState, OverlayFlags } from '../../state/types'
import { DEFAULT_OVERLAYS } from '../../state/slices/view'
import { useRegistryVersion, useRunCommand } from '../input/useCommand'
import { Button, Dialog, NumberField, Segmented, Switch } from '../primitives'
import { KeymapEditor } from './KeymapEditor'
import { OVERLAY_INFO } from './overlayInfo'
import { blinkFromPrefs } from './persistence'
import type { SettingsSection } from './shellStore'
import styles from './SettingsDialog.module.css'

const SECTIONS: readonly { readonly id: SettingsSection; readonly label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'keyboard', label: 'Keyboard' },
  { id: 'editing', label: 'Editing' },
  { id: 'view', label: 'View' },
  { id: 'code', label: 'Code' },
  { id: 'validation', label: 'Validation' },
  { id: 'playtest', label: 'Playtest' },
  { id: 'storage', label: 'Storage' },
]

function isSection(v: unknown): v is SettingsSection {
  return typeof v === 'string' && SECTIONS.some((s) => s.id === v)
}

function setPref<K extends keyof PrefsState>(k: K, v: PrefsState[K]): void {
  appStore.getState().prefs.set(k, v)
}

function usePref<K extends keyof PrefsState>(k: K): PrefsState[K] {
  return useStore((s) => s.prefs[k])
}

function Row({ label, description, children }: { label: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <div className={styles.rowText}>
        <span className={styles.rowLabel}>{label}</span>
        {description && <span className={styles.rowDesc}>{description}</span>}
      </div>
      <div className={styles.rowControl}>{children}</div>
    </div>
  )
}

function Toggle({ k, label, description }: { k: 'showTips' | 'announceCursor' | 'zztCursor' | 'cursorFollowsClicks' | 'inspectorFollowsCursor' | 'openCodeAfterPlacing' | 'stayOnEyedropper' | 'fillHoverPreview' | 'openDoorway' | 'rulers' | 'boardSwitchCrossfade' | 'showStyleLint' | 'allowRiskyExports' | 'promptOnClose'; label: string; description?: string }) {
  const v = usePref(k)
  return <Switch checked={v} onChange={(c) => setPref(k, c)} label={label} description={description} rowClassName={styles.switchRow} />
}

function Choice<K extends keyof PrefsState>({ k, label, description, options }: { k: K; label: string; description?: ReactNode; options: readonly { value: PrefsState[K] & string; label: string; tooltip?: string }[] }) {
  const v = usePref(k) as PrefsState[K] & string
  return (
    <Row label={label} description={description}>
      <Segmented className={styles.seg} aria-label={label} size="sm" value={v} options={options.map((o) => ({ value: o.value, label: o.label, ...(o.tooltip ? { tooltip: o.tooltip } : {}) }))} onChange={(x) => setPref(k, x as PrefsState[K])} />
    </Row>
  )
}

function Heading({ children }: { children: ReactNode }) {
  return <h3 className={styles.heading}>{children}</h3>
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

function General() {
  const registry = useCommandRegistry()
  useRegistryVersion()
  const run = useRunCommand()
  const experience = usePref('experience')
  return (
    <>
      <Choice
        k="experience"
        label="Experience"
        description={experience === 'expert' ? 'Raw fields, rule IDs, stat numbers, unsafe elements and overrides are shown.' : 'Plain language first; advanced fields stay folded away.'}
        options={[
          { value: 'basic', label: 'Basic' },
          { value: 'expert', label: 'Expert' },
        ]}
      />
      <Choice
        k="hoverCard"
        label="Hover card"
        description="Details about the tile under the mouse after a short rest."
        options={[
          { value: 'auto', label: 'Auto', tooltip: 'On in Basic, off in Expert' },
          { value: 'on', label: 'On' },
          { value: 'off', label: 'Off' },
        ]}
      />
      <UiScale />
      <Toggle k="showTips" label="Show tips" description="One-time hints the first time you meet something new." />
      <Toggle k="announceCursor" label="Announce the cursor tile" description="Screen readers read the tile under the keyboard cursor." />
      {registry.has('help.restartTutorial') && (
        <Row label="Tutorial" description="Start the 5-minute tour again.">
          <Button size="sm" variant="secondary" onClick={() => run('help.restartTutorial', undefined, 'button')}>
            Restart tutorial
          </Button>
        </Row>
      )}
    </>
  )
}

/** §21 General: UI scale 100 / 112.5 / 125 % (text scaling; board zoom is independent). */
export const UI_SCALE_OPTIONS: readonly { readonly value: number; readonly label: string }[] = [
  { value: 1, label: '100%' },
  { value: 1.125, label: '112.5%' },
  { value: 1.25, label: '125%' },
]

function UiScale() {
  const scale = usePref('uiScale')
  return (
    <Row label="UI scale" description="Text size of the editor's panels. Board zoom is separate.">
      <Segmented
        className={styles.seg}
        aria-label="UI scale"
        size="sm"
        value={String(scale)}
        options={UI_SCALE_OPTIONS.map((o) => ({ value: String(o.value), label: o.label }))}
        onChange={(v) => setPref('uiScale', Number(v))}
      />
    </Row>
  )
}

function Keyboard() {
  // Subscribed, so the description follows the chosen preset.
  const keymap = usePref('keymap')
  return (
    <>
      <Choice
        k="keymap"
        label="Preset"
        description={KEYMAP_PRESETS.find((p) => p.id === keymap)?.description}
        options={KEYMAP_PRESETS.map((p) => ({ value: p.id, label: p.label, tooltip: p.description }))}
      />
      <Toggle k="zztCursor" label="ZZT cursor (┼)" description="Draw the keyboard cursor like ZZT's editor, blinking." />
      <Toggle k="cursorFollowsClicks" label="Cursor follows clicks" description="The keyboard cursor moves to the last cell a tool touched." />
      <Toggle k="inspectorFollowsCursor" label="Inspector follows the keyboard cursor" />
      <Heading>Keys</Heading>
      <KeymapEditor />
    </>
  )
}

function Editing() {
  return (
    <>
      <Choice
        k="rightButton"
        label="Right mouse button"
        options={[
          { value: 'menu', label: 'Context menu' },
          { value: 'erase', label: 'Erase' },
          { value: 'pick', label: 'Pick tile', tooltip: 'Like zedit2. Shift+right-click still opens the menu.' },
        ]}
      />
      <Choice
        k="eraseLeaves"
        label="Erase leaves"
        description="ZZT keeps the old colour byte on erased tiles; it only matters for #put and #change."
        options={[
          { value: 'keep', label: 'Colour kept (ZZT)' },
          { value: 'zero', label: 'Empty $00' },
        ]}
      />
      <Choice
        k="placementPrompts"
        label="Placement prompts"
        description="Ask for settings when placing creatures, passages and objects."
        options={[
          { value: 'never', label: 'Never' },
          { value: 'essentials', label: 'Essentials' },
          { value: 'always', label: 'Always (ZZT)' },
        ]}
      />
      <Toggle k="openCodeAfterPlacing" label="Open code after placing an object or scroll" />
      <Toggle k="stayOnEyedropper" label="Stay on the eyedropper after a pick" />
      <Toggle k="fillHoverPreview" label="Fill hover preview" description="Tint the area a fill would cover before you click." />
      <Choice
        k="addMatchingPassage"
        label="Add matching passage"
        description="Offer to add the return passage on the destination board."
        options={[
          { value: 'auto', label: 'Auto', tooltip: 'On in Basic, off in Expert' },
          { value: 'on', label: 'On' },
          { value: 'off', label: 'Off' },
        ]}
      />
      <Toggle k="openDoorway" label="Open a doorway for new linked boards" />
    </>
  )
}

/** What Auto means right now, so the setting shown matches the board (ba-5). */
function BlinkNote() {
  const blink = usePref('blink')
  const reducedMotion = usePref('reducedMotion')
  const auto = blink === 'auto' ? ` Auto: ${blinkFromPrefs({ blink, reducedMotion }) === 'still' ? 'still, because motion is reduced' : 'animating'}.` : ''
  return <>{`Animate like ZZT, or keep blinking text still.${auto} O B changes it for this session.`}</>
}

function View() {
  const defaults = usePref('defaultOverlays')
  const expert = useStore((s) => s.prefs.experience === 'expert')
  const setDefault = (k: Exclude<keyof OverlayFlags, 'blink'>, on: boolean) => setPref('defaultOverlays', { ...defaults, [k]: on })
  return (
    <>
      <Choice
        k="blink"
        label="Blink"
        description={<BlinkNote />}
        options={[
          { value: 'auto', label: 'Auto', tooltip: 'Still under reduced motion, else Animate' },
          { value: 'animate', label: 'Animate' },
          { value: 'still', label: 'Still' },
        ]}
      />
      <Toggle k="rulers" label="Rulers at 2× and above" />
      <Toggle k="boardSwitchCrossfade" label="Board-switch crossfade" />
      <Choice
        k="reducedMotion"
        label="Reduced motion"
        options={[
          { value: 'system', label: 'Follow system' },
          { value: 'always', label: 'Always' },
          { value: 'never', label: 'Never' },
        ]}
      />
      <Heading>Default overlays</Heading>
      <p className={styles.note}>Which overlays are on when the editor starts.</p>
      {OVERLAY_INFO.filter((o) => o.key !== 'rulers').map((o) => {
        const k = o.key as Exclude<keyof OverlayFlags, 'blink'>
        // Stats under tiles defaults to on in Expert mode (§5.3).
        const on = defaults[k] ?? (k === 'statsUnder' ? expert : DEFAULT_OVERLAYS[k])
        return <Switch key={o.key} checked={on} onChange={(c) => setDefault(k, c)} label={o.name} description={o.description} rowClassName={styles.switchRow} />
      })}
    </>
  )
}

function Code() {
  const expert = useStore((s) => s.prefs.experience === 'expert')
  const volume = usePref('playVolume')
  return (
    <>
      <Choice
        k="codeFont"
        label="Code font"
        options={[
          { value: 'vga', label: 'DOS VGA 8×16' },
          { value: 'modern', label: 'Modern' },
        ]}
      />
      <Row label="#play volume" description="Preview volume for music in code.">
        <NumberField aria-label="#play volume" value={Math.round(volume * 100)} min={0} max={100} step={5} suffix="%" onChange={(v) => setPref('playVolume', v / 100)} stepper />
      </Row>
      {expert && <Toggle k="showStyleLint" label="Show STYLE lint" description="Style notes in the Problems list (Expert)." />}
    </>
  )
}

function Validation() {
  const t = usePref('meterThresholds')
  const expert = useStore((s) => s.prefs.experience === 'expert')
  const set = (patch: Partial<PrefsState['meterThresholds']>) => setPref('meterThresholds', { ...t, ...patch })
  return (
    <>
      <Heading>Meter warnings</Heading>
      <Row label="Board bytes warn at" description="ZZT's limit is 20,000.">
        <NumberField aria-label="Board bytes warn at" value={t.bytes} min={1000} max={20000} step={500} largeStep={1000} onChange={(v) => set({ bytes: v })} />
      </Row>
      <Row label="Stats warn at" description="ZZT's limit is 150 plus the player.">
        <NumberField aria-label="Stats warn at" value={t.stats} min={1} max={150} onChange={(v) => set({ stats: v })} />
      </Row>
      <Row label="Boards warn at" description="ZZT's limit is 101 including the title screen.">
        <NumberField aria-label="Boards warn at" value={t.boards} min={1} max={101} onChange={(v) => set({ boards: v })} />
      </Row>
      <Row label="Flags warn at" description="ZZT holds 10 flags at once.">
        <NumberField aria-label="Flags warn at" value={t.flags} min={1} max={10} onChange={(v) => set({ flags: v })} />
      </Row>
      <Button size="sm" variant="ghost" onClick={() => setPref('meterThresholds', DEFAULT_PREFS.meterThresholds)}>
        Reset thresholds
      </Button>
      <Choice
        k="memoryProfile"
        label="Memory target"
        description="The DOS setup the world-size warning assumes."
        options={[
          { value: 'dos622', label: 'MS-DOS 6.22' },
          { value: 'himem', label: 'HIMEM/EMM386' },
          { value: 'dosbox', label: 'DOSBox' },
          { value: 'zeta', label: 'Zeta' },
        ]}
      />
      {expert && <Toggle k="allowRiskyExports" label="Allow risky exports" description="Lets Expert mode save past overridable blockers, after a confirmation." />}
    </>
  )
}

function Playtest() {
  const p = usePref('playtest')
  const set = (patch: Partial<PrefsState['playtest']>) => setPref('playtest', { ...p, ...patch })
  return (
    <>
      <Switch checked={p.autoP} onChange={(c) => set({ autoP: c })} label="Press P automatically" description="ZZT starts paused on the title; the test presses P for you." rowClassName={styles.switchRow} />
      <Row label="Delay before P">
        <NumberField aria-label="Delay before P" value={p.delayMs} min={600} max={3000} step={100} suffix="ms" disabled={!p.autoP} onChange={(v) => set({ delayMs: v })} />
      </Row>
      <Row label="Volume">
        <NumberField aria-label="Playtest volume" value={Math.round(p.volume * 100)} min={0} max={100} step={5} suffix="%" onChange={(v) => set({ volume: v / 100 })} stepper />
      </Row>
      <Switch checked={p.hideEditor} onChange={(c) => set({ hideEditor: c })} label="Hide ZZT's built-in editor" description="So E in the test doesn't open ZZT's own editor." rowClassName={styles.switchRow} />
      <Switch checked={p.rememberOverrides} onChange={(c) => set({ rememberOverrides: c })} label="Remember Play with… choices" description="Per world." rowClassName={styles.switchRow} />
    </>
  )
}

/** '84 KB' / '912 bytes'. */
export function storedSize(bytes: number): string {
  if (bytes < 1024) return `${bytes.toLocaleString('en-US')} bytes`
  return `${Math.round(bytes / 1024).toLocaleString('en-US')} KB`
}

/** §21 Storage: "Manage stored worlds (sizes, delete)". Delete asks first (files.requestDelete). */
function StoredWorlds() {
  const recent = useStoreShallow((s) => s.files.recent)
  const currentKey = useStore((s) => s.files.currentKey)
  const storage = useStore((s) => s.files.storage)
  useEffect(() => {
    void appStore.getState().files.refreshRecent()
  }, [])
  // Every recent world has a copy stored here (also those linked to a file).
  const stored = recent
  // The deleted row takes its Delete… button with it: keep focus in the dialog (ba-10).
  const listRef = useRef<HTMLUListElement | null>(null)
  const emptyRef = useRef<HTMLParagraphElement | null>(null)
  const pending = useRef<{ id: string; index: number } | null>(null)
  useEffect(() => {
    const p = pending.current
    if (!p || stored.some((r) => r.id === p.id)) return
    pending.current = null
    if (typeof document === 'undefined') return
    const active = document.activeElement
    if (active && active !== document.body && active.isConnected) return
    const buttons = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>(':scope > li button') ?? [])
    const next = buttons[Math.min(p.index, buttons.length - 1)] ?? emptyRef.current
    next?.focus()
  }, [stored])
  return (
    <>
      <Heading>Stored worlds</Heading>
      <p className={styles.note}>
        {storage === 'memory'
          ? "This browser isn't keeping worlds between visits (a private window?): save .ZZT files."
          : 'Worlds kept in this browser. Deleting one does not touch .ZZT files on your computer.'}
      </p>
      {stored.length === 0 ? (
        <p ref={emptyRef} className={styles.empty} tabIndex={-1}>
          No worlds are stored in this browser yet.
        </p>
      ) : (
        <ul ref={listRef} className={styles.worlds} aria-label="Stored worlds">
          {stored.map((r, index) => {
            const open = r.id === currentKey
            const name = r.fileName ?? `${r.name || 'UNTITLED'}.ZZT`
            return (
              <li key={r.id} className={styles.world}>
                <span className={styles.worldName}>{name}</span>
                <span className={styles.worldSize}>{storedSize(r.sizeBytes)}</span>
                <span className={styles.worldMeta}>
                  {r.boardCount} board{r.boardCount === 1 ? '' : 's'}
                  {open ? ' · open now' : ''}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={open}
                  aria-label={open ? `${name} is open; close it to delete it` : `Delete ${name} from this browser`}
                  onClick={() => {
                    pending.current = { id: r.id, index }
                    appStore.getState().files.requestDelete(r.id)
                  }}
                >
                  Delete…
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

function Storage() {
  const kept = usePref('snapshotsKept')
  return (
    <>
      <Row label="Snapshots kept" description="Automatic copies in Version history, per world.">
        <NumberField aria-label="Snapshots kept" value={kept} min={1} max={100} onChange={(v) => setPref('snapshotsKept', v)} stepper />
      </Row>
      <Toggle k="promptOnClose" label="Ask before closing the tab with changes not saved to a file" description="Your work is autosaved in this browser either way." />
      <StoredWorlds />
    </>
  )
}

const BODIES: Readonly<Record<SettingsSection, () => ReactNode>> = {
  general: General,
  keyboard: Keyboard,
  editing: Editing,
  view: View,
  code: Code,
  validation: Validation,
  playtest: Playtest,
  storage: Storage,
}

export interface SettingsDialogProps {
  readonly dialog?: DialogState
  readonly onClose: () => void
}

export function SettingsDialog({ dialog, onClose }: SettingsDialogProps) {
  const requested = dialog?.props?.section
  const initial: SettingsSection = isSection(requested) ? requested : 'general'
  const [section, setSection] = useState<SettingsSection>(initial)
  const navRefs = useRef<Array<HTMLButtonElement | null>>([])
  const Body = BODIES[section]

  const onNavKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    let next = -1
    if (e.key === 'ArrowDown') next = (i + 1) % SECTIONS.length
    else if (e.key === 'ArrowUp') next = (i - 1 + SECTIONS.length) % SECTIONS.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = SECTIONS.length - 1
    if (next < 0) return
    e.preventDefault()
    setSection(SECTIONS[next].id)
    navRefs.current[next]?.focus()
  }

  return (
    <Dialog open onClose={onClose} title="Settings" width={720} height={560} padded={false} bodyClassName={styles.body}>
      <div className={styles.layout}>
        <div role="tablist" aria-orientation="vertical" aria-label="Settings sections" className={styles.nav}>
          {SECTIONS.map((s, i) => (
            <button
              key={s.id}
              ref={(el) => {
                navRefs.current[i] = el
              }}
              type="button"
              role="tab"
              id={`settings-tab-${s.id}`}
              aria-selected={section === s.id}
              aria-controls={`settings-panel-${s.id}`}
              tabIndex={section === s.id ? 0 : -1}
              className={styles.navItem}
              onClick={() => setSection(s.id)}
              onKeyDown={(e) => onNavKey(e, i)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={`settings-panel-${section}`} aria-labelledby={`settings-tab-${section}`} className={styles.panel} tabIndex={0}>
          <h3 className={styles.sectionTitle}>{SECTIONS.find((s) => s.id === section)?.label}</h3>
          <Body />
        </div>
      </div>
    </Dialog>
  )
}
