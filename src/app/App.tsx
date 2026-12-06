/**
 * Application root: providers, the single InputDispatcher and the AppShell
 * (UI-SPEC §24.3). Commands and the initial world are set up by
 * `bootstrap()` (src/app/bootstrap.ts) before the first render.
 */

import type { CommandRegistry } from '../state/commands'
import { CommandRegistryContext, commandRegistry } from '../state/commands'
import { InputDispatcher } from '../ui/input'
// The leaf module, not the shell barrel: the barrel re-exports the lazy dialogs (r4-2).
import { AppShell } from '../ui/shell/AppShell'
import { RegionBoundary } from '../ui/shell/RegionBoundary'

export interface AppProps {
  /** Injected registry (tests); defaults to the app registry. */
  readonly registry?: CommandRegistry
}

export function App({ registry = commandRegistry }: AppProps) {
  return (
    <CommandRegistryContext.Provider value={registry}>
      {/* Last resort for the dispatcher too (AppShell also has its own boundary inside). */}
      <RegionBoundary name="The editor">
        <InputDispatcher registry={registry} />
        <AppShell />
      </RegionBoundary>
    </CommandRegistryContext.Provider>
  )
}
