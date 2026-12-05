/**
 * Shortcut sheet (UI-SPEC §18.1): modal 960×640, preset switcher on top,
 * search, three columns of key groups — generated from the CommandRegistry
 * for the chosen preset (the user's rebindings included). Dialog kind
 * 'shortcutSheet' (view.shortcutSheet, `?`).
 */

import { useMemo, useState } from 'react'
import { useCommandRegistry } from '../../state/commands'
import { KEYMAP_PRESETS } from '../../state/keymaps'
import type { DialogState, KeymapPreset } from '../../state/types'
import { useStore } from '../../state/store'
import { useRegistryVersion } from '../input/useCommand'
import { Button, Dialog, Input, Segmented } from '../primitives'
import { SearchIcon } from './icons'
import { KeyChords } from './KeyChord'
import { balanceColumns, shortcutGroups } from './shortcuts'
import { openSettings } from './commands'
import { appStore } from '../../state/store'
import styles from './ShortcutSheet.module.css'

export interface ShortcutSheetProps {
  readonly dialog?: DialogState
  readonly onClose: () => void
}

export function ShortcutSheet({ onClose }: ShortcutSheetProps) {
  const registry = useCommandRegistry()
  const version = useRegistryVersion()
  const active = useStore((s) => s.prefs.keymap)
  const [preset, setPreset] = useState<KeymapPreset>(active)
  const [query, setQuery] = useState('')
  const groups = useMemo(() => shortcutGroups(registry, preset, query), [registry, preset, query, version])
  const columns = useMemo(() => balanceColumns(groups, 3), [groups])

  return (
    <Dialog
      open
      onClose={onClose}
      title="Keyboard shortcuts"
      width={960}
      height={640}
      padded={false}
      bodyClassName={styles.body}
      footerStart={<span className={styles.note}>Esc never quits. Undo is Ctrl+Z. Single letters work when the board has focus.</span>}
      footer={
        <Button
          variant="secondary"
          size="lg"
          onClick={() => {
            onClose()
            openSettings({ get: appStore.getState }, 'keyboard')
          }}
        >
          Change keys…
        </Button>
      }
    >
      <div className={styles.toolbar}>
        <Segmented className={styles.seg}
          aria-label="Keymap preset"
          value={preset}
          options={KEYMAP_PRESETS.map((p) => ({ value: p.id, label: p.id === active ? `${p.label} (yours)` : p.label, tooltip: p.description }))}
          onChange={setPreset}
        />
        <Input
          aria-label="Search shortcuts"
          placeholder="Search shortcuts"
          leading={<SearchIcon />}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          fieldClassName={styles.search}
        />
      </div>
      {groups.length === 0 ? (
        <p className={styles.empty}>No shortcuts match '{query.trim()}'.</p>
      ) : (
        <div className={styles.columns}>
          {columns.map((col, i) => (
            <div key={i} className={styles.column}>
              {col.map((g) => (
                <section key={g.category} className={styles.group} aria-labelledby={`sc-${g.category}`}>
                  <h3 id={`sc-${g.category}`} className={styles.groupTitle}>
                    {g.category}
                  </h3>
                  <dl className={styles.rows}>
                    {g.rows.map((r) => (
                      <div key={r.id} className={styles.row}>
                        <dt className={styles.title}>{r.title}</dt>
                        <dd className={styles.keys}>
                          <KeyChords specs={r.keys} platform={registry.platform} max={2} />
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          ))}
        </div>
      )}
    </Dialog>
  )
}
