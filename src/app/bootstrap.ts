/**
 * App start-up (called once from src/main.tsx before the first render):
 * registers every command, keeps the registry in sync with the user's key
 * rebindings, and opens a fresh ZZT world (core createWorld) so the editor
 * is usable immediately. WP8 may later replace the initial world with a
 * recovered autosave from its own start-up code.
 */

import { createWorld } from '../core/create'
import type { CommandRegistry } from '../state/commands'
import { commandRegistry } from '../state/commands'
import { appStore } from '../state/store'
import type { AppStore } from '../state/store'
import { registerAll } from './registerAll'

export interface BootstrapOptions {
  readonly registry?: CommandRegistry
  readonly store?: AppStore
}

const booted = new WeakSet<CommandRegistry>()

/** Idempotent per registry. Returns a function that stops the key-override sync. */
export function bootstrap(opts: BootstrapOptions = {}): () => void {
  const registry = opts.registry ?? commandRegistry
  const store = opts.store ?? appStore
  if (booted.has(registry)) return () => {}
  booted.add(registry)

  registerAll(registry)
  const stopSync = store.subscribe((s) => s.prefs.keyOverrides, (o) => registry.setOverrides(o), { fireImmediately: true })
  store.getState().doc.loadWorld(createWorld(), undefined, { fileName: null, mode: 'clean' })
  return stopSync
}
