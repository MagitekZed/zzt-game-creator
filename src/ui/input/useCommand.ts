/**
 * React helpers over the CommandRegistry for menus, buttons, tooltips and the
 * palette: enabled/checked state, effective keys for the active preset, and a
 * runner.
 */

import { useCallback, useSyncExternalStore } from 'react'
import type { CommandContext, CommandSource, KeySpec } from '../../state/commands'
import { useCommandRegistry } from '../../state/commands'
import { formatKeys } from '../../state/keymaps'
import { appStore, useStore } from '../../state/store'
import type { RootState } from '../../state/store'

/** Re-renders when commands are registered or keys rebound. */
export function useRegistryVersion(): number {
  const registry = useCommandRegistry()
  return useSyncExternalStore(
    (cb) => registry.subscribe(cb),
    () => registry.version(),
    () => registry.version(),
  )
}

function contextFor(s: RootState, source: CommandSource): CommandContext {
  return { get: () => s, source, scope: 'global', preset: s.prefs.keymap }
}

export function useCommandEnabled(id: string): boolean {
  const registry = useCommandRegistry()
  useRegistryVersion()
  return useStore((s) => {
    const cmd = registry.get(id)
    if (!cmd) return false
    return cmd.enabled ? cmd.enabled(contextFor(s, 'menu')) : true
  })
}

export function useCommandChecked(id: string): boolean {
  const registry = useCommandRegistry()
  useRegistryVersion()
  return useStore((s) => {
    const cmd = registry.get(id)
    return cmd?.checked ? cmd.checked(contextFor(s, 'menu')) : false
  })
}

/** Effective keys of a command for the active preset. */
export function useCommandKeys(id: string): readonly KeySpec[] {
  const registry = useCommandRegistry()
  useRegistryVersion()
  const preset = useStore((s) => s.prefs.keymap)
  return registry.keysFor(id, preset)
}

/** 'Ctrl+K' style label of a command's keys for the active preset ('' when unbound). */
export function useCommandKeyLabel(id: string): string {
  const registry = useCommandRegistry()
  return formatKeys(useCommandKeys(id), registry.platform)
}

/** Returns `run(id, args?, source?)`. */
export function useRunCommand(): (id: string, args?: unknown, source?: CommandSource) => boolean {
  const registry = useCommandRegistry()
  return useCallback(
    (id: string, args?: unknown, source: CommandSource = 'button') =>
      registry.run(id, { source, preset: appStore.getState().prefs.keymap, ...(args !== undefined ? { args } : {}) }),
    [registry],
  )
}
