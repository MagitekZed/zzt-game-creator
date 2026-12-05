/**
 * Which-key popup for the `O` overlay leader (UI-SPEC §5.3, §22): after the
 * leader has been armed for 250 ms, a panel at the bottom-centre of the
 * canvas lists every `O` + key binding with its label and on/off state
 * (from the registry, so rebinding is reflected). The dispatcher fires the
 * next key and disarms; Esc or any unlisted key just disarms.
 */

import { useEffect, useMemo, useState } from 'react'
import { useCommandRegistry } from '../../state/commands'
import { formatKeySpec } from '../../state/keymaps'
import { useStore } from '../../state/store'
import { MOTION_MS } from '../styles/tokens'
import { useRegistryVersion } from '../input/useCommand'
import styles from './WhichKey.module.css'

interface LeaderRow {
  readonly id: string
  readonly key: string
  readonly label: string
  readonly checked: boolean | null
}

export function WhichKey() {
  const armed = useStore((s) => s.editor.leader === 'O')
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!armed) {
      setVisible(false)
      return
    }
    const t = setTimeout(() => setVisible(true), MOTION_MS.whichKeyDelay)
    return () => clearTimeout(t)
  }, [armed])
  if (!armed || !visible) return null
  return <WhichKeyPanel />
}

function WhichKeyPanel() {
  const registry = useCommandRegistry()
  const version = useRegistryVersion()
  const preset = useStore((s) => s.prefs.keymap)
  const overlays = useStore((s) => s.view.overlays)
  const rows: LeaderRow[] = useMemo(() => {
    const out: LeaderRow[] = []
    for (const cmd of registry.all()) {
      const spec = registry.keysFor(cmd.id, preset).find((k) => k.leader === 'O')
      if (!spec) continue
      out.push({
        id: cmd.id,
        key: formatKeySpec({ ...spec, leader: undefined }, registry.platform),
        label: cmd.title.replace(/^Overlay:\s*/, ''),
        checked: cmd.checked ? registry.isChecked(cmd.id) : null,
      })
    }
    return out.sort((a, b) => a.key.localeCompare(b.key))
    // overlays: refresh the on/off column.
  }, [registry, version, preset, overlays])

  return (
    <div className={styles.panel} role="dialog" aria-label="Overlay keys" aria-live="polite">
      <div className={styles.head}>
        <kbd className={styles.leader}>O</kbd> then a key · Esc cancels
      </div>
      <ul className={styles.grid}>
        {rows.map((r) => (
          <li key={r.id} className={styles.row}>
            <kbd className={styles.key}>{r.key}</kbd>
            <span className={styles.label}>{r.label}</span>
            {r.checked !== null && (
              <span className={styles.state} data-on={r.checked || undefined}>
                {r.checked ? 'on' : 'off'}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
