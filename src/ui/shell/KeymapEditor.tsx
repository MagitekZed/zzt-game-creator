/**
 * Settings › Keyboard rebinding table (UI-SPEC §20 end, §21): every command
 * per scope with the active preset's binding; "Change" captures the next key
 * (Esc cancels; browser-reserved chords are refused); conflicts are shown
 * with a --warn highlight and can be resolved by taking the key; each
 * command can be reset, and the whole preset reset. Rebindings persist in
 * prefs.keyOverrides (the registry follows them).
 */

import { useEffect, useMemo, useState } from 'react'
import { keySignature, useCommandRegistry } from '../../state/commands'
import type { Command, KeySpec } from '../../state/commands'
import { formatKeySpec, keymapPresetInfo } from '../../state/keymaps'
import type { KeymapPreset, Scope } from '../../state/types'
import { appStore, useStore } from '../../state/store'
import { pushKeyLayer } from '../input/layers'
import { useRegistryVersion } from '../input/useCommand'
import { Button, Input, Segmented } from '../primitives'
import { SearchIcon, WarningIcon } from './icons'
import { KeyChords } from './KeyChord'
import { bindingConflicts, defaultKeys, reservedReason, sameKeys, specFromEvent } from './keyCapture'
import { bestScore } from './palette'
import styles from './KeymapEditor.module.css'

const SCOPE_LABELS: Readonly<Record<Scope, string>> = {
  global: 'Everywhere',
  board: 'Board',
  code: 'Code',
  list: 'Lists',
  text: 'Text fields',
  popover: 'Menus',
  dialog: 'Dialogs',
  atlas: 'World map',
  playtest: 'Playtest',
}

type ScopeFilter = 'all' | 'global' | 'board' | 'code' | 'other'

function scopeGroup(s: Scope): ScopeFilter {
  return s === 'global' || s === 'board' || s === 'code' ? s : 'other'
}

interface Pending {
  readonly id: string
  readonly spec: KeySpec
  readonly conflicts: readonly string[]
}

export function KeymapEditor() {
  const registry = useCommandRegistry()
  const version = useRegistryVersion()
  const preset = useStore((s) => s.prefs.keymap)
  const overrides = useStore((s) => s.prefs.keyOverrides[s.prefs.keymap])
  const [filter, setFilter] = useState<ScopeFilter>('all')
  const [query, setQuery] = useState('')
  const [capturing, setCapturing] = useState<string | null>(null)
  const [message, setMessage] = useState<{ id: string; text: string } | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)

  const conflicted = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const c of registry.conflicts(preset)) for (const id of c.ids) map.set(id, [...(map.get(id) ?? []), ...c.ids.filter((x) => x !== id)])
    return map
  }, [registry, preset, version, overrides])

  const commands = useMemo(() => {
    const q = query.trim()
    return registry
      .all()
      .filter((c) => c.palette !== false || registry.keysFor(c.id, preset).length > 0)
      .filter((c) => filter === 'all' || scopeGroup(c.scope) === filter)
      .filter((c) => q === '' || bestScore(q, [c.title, c.category, c.id, ...registry.keysFor(c.id, preset).map((s) => formatKeySpec(s))]) >= 0)
      .sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title))
    // version / overrides: re-read keys when commands or bindings change.
  }, [registry, preset, filter, query, version, overrides])

  const titleOf = (id: string): string => registry.get(id)?.title ?? id

  const apply = (id: string, spec: KeySpec, takeFrom: readonly string[]) => {
    const p = appStore.getState().prefs
    for (const other of takeFrom) {
      const remaining = registry.keysFor(other, preset).filter((s) => keySignature(s) !== keySignature(spec))
      p.bind(other, remaining, preset)
    }
    p.bind(id, [spec], preset)
    setPending(null)
    setMessage(null)
  }

  // Capture the next key while a row is listening (a key layer sees keys before every command).
  useEffect(() => {
    if (!capturing) return
    const id = capturing
    return pushKeyLayer({
      id: 'keymap-capture',
      scope: 'dialog',
      onKeyDown: (ev) => {
        if (ev.key === 'Escape' && !ev.ctrlKey && !ev.altKey && !ev.shiftKey && !ev.metaKey) {
          setCapturing(null)
          setMessage(null)
          return true
        }
        const spec = specFromEvent(ev)
        if (!spec) return false
        const reserved = reservedReason(spec)
        if (reserved) {
          setMessage({ id, text: `${formatKeySpec(spec, registry.platform)}: ${reserved} Try another key.` })
          return true
        }
        setCapturing(null)
        const conflicts = bindingConflicts(registry, id, spec, preset)
        if (conflicts.length > 0) setPending({ id, spec, conflicts })
        else apply(id, spec, [])
        return true
      },
      close: () => setCapturing(null),
    })
  }, [capturing, preset])

  const info = keymapPresetInfo(preset)

  return (
    <div className={styles.editor}>
      <div className={styles.toolbar}>
        <Input aria-label="Search commands" placeholder="Search commands or keys" leading={<SearchIcon />} value={query} onChange={(e) => setQuery(e.target.value)} fieldClassName={styles.search} />
        <Segmented className={styles.seg}
          aria-label="Scope"
          size="sm"
          value={filter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'global', label: 'Everywhere' },
            { value: 'board', label: 'Board' },
            { value: 'code', label: 'Code' },
            { value: 'other', label: 'Other' },
          ]}
          onChange={setFilter}
        />
      </div>
      <div className={styles.tableWrap}>
        <table className={styles.table} aria-label={`Key bindings for the ${info.label} preset`}>
          <thead>
            <tr>
              <th scope="col">Command</th>
              <th scope="col">Where</th>
              <th scope="col">Keys</th>
              <th scope="col">
                <span className="zgc-sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {commands.map((c: Command) => {
              const keys = registry.keysFor(c.id, preset)
              const modified = overrides !== undefined && c.id in overrides && !sameKeys(keys, defaultKeys(registry, c.id, preset))
              const clash = conflicted.get(c.id)
              const isCapturing = capturing === c.id
              const isPending = pending?.id === c.id
              const msg = message?.id === c.id ? message.text : null
              return (
                <tr key={c.id} data-conflict={clash ? true : undefined} data-capturing={isCapturing || undefined}>
                  <td>
                    <span className={styles.title}>{c.title}</span>
                    <span className={styles.category}>{c.category}</span>
                    {clash && (
                      <span className={styles.conflict}>
                        <WarningIcon size={12} aria-hidden="true" /> Same key as {clash.map(titleOf).join(', ')}
                      </span>
                    )}
                    {msg && <span className={styles.conflict}>{msg}</span>}
                    {isPending && pending && (
                      <span className={styles.pending} role="alert">
                        {formatKeySpec(pending.spec, registry.platform)} is used by {pending.conflicts.map(titleOf).join(', ')}.
                        <Button size="sm" variant="primary" onClick={() => apply(pending.id, pending.spec, pending.conflicts)}>
                          Use it here
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => apply(pending.id, pending.spec, [])}>
                          Keep both
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setPending(null)}>
                          Cancel
                        </Button>
                      </span>
                    )}
                  </td>
                  <td className={styles.scope}>{SCOPE_LABELS[c.scope]}</td>
                  <td className={styles.keys}>
                    {isCapturing ? (
                      <span className={styles.listening} aria-live="assertive">
                        Press a key… (Esc cancels)
                      </span>
                    ) : keys.length > 0 ? (
                      <KeyChords specs={keys} platform={registry.platform} max={3} />
                    ) : (
                      <span className={styles.unbound}>—</span>
                    )}
                    {modified && <span className={styles.modified}>changed</span>}
                  </td>
                  <td className={styles.actions}>
                    <Button
                      size="sm"
                      variant={isCapturing ? 'primary' : 'ghost'}
                      aria-label={`Change the keys of ${c.title}`}
                      onClick={() => {
                        setPending(null)
                        setMessage(null)
                        setCapturing(isCapturing ? null : c.id)
                      }}
                    >
                      {isCapturing ? 'Listening' : 'Change'}
                    </Button>
                    {keys.length > 0 && (
                      <Button size="sm" variant="ghost" aria-label={`Remove the keys of ${c.title}`} onClick={() => appStore.getState().prefs.bind(c.id, [], preset)}>
                        Clear
                      </Button>
                    )}
                    {modified && (
                      <Button size="sm" variant="ghost" aria-label={`Reset the keys of ${c.title}`} onClick={() => appStore.getState().prefs.resetBinding(c.id, preset)}>
                        Reset
                      </Button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {commands.length === 0 && <p className={styles.empty}>No commands match '{query.trim()}'.</p>}
      </div>
      <div className={styles.footer}>
        <span className={styles.footerNote}>{conflicted.size > 0 ? `${conflicted.size} commands share a key — the first one wins.` : `No conflicts in ${info.label}.`}</span>
        <Button size="sm" variant="secondary" disabled={overrides === undefined} disabledReason="Nothing changed in this preset" onClick={() => appStore.getState().prefs.resetKeymap(preset as KeymapPreset)}>
          Reset all {info.label} keys
        </Button>
      </div>
    </div>
  )
}
