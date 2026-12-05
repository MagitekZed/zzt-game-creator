/**
 * Shell-local UI state (WP1): transient popovers the shell's commands open
 * (board switcher, palette go-to mode, dock flyouts below 1280 px, the
 * narrow-window banner). Not part of the app store: none of it is document
 * or view state other packages read.
 */

import { useStore as useZustandStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

/** Base mode of the command palette: commands (Ctrl+K) or go-to (Ctrl+P: boards, @objects, :labels). */
export type PaletteBaseMode = 'commands' | 'goto'

export type SettingsSection = 'general' | 'keyboard' | 'editing' | 'view' | 'code' | 'validation' | 'playtest' | 'storage'

export interface ShellUiState {
  readonly switcherOpen: boolean
  readonly paletteMode: PaletteBaseMode
  /** Dock opened as an overlay flyout (< 1280 px). */
  readonly flyout: 'left' | 'right' | null
  readonly narrowBannerDismissed: boolean
  openSwitcher(): void
  closeSwitcher(): void
  setPaletteMode(m: PaletteBaseMode): void
  setFlyout(f: 'left' | 'right' | null): void
  dismissNarrowBanner(): void
}

export function createShellStore() {
  return createStore<ShellUiState>()((set) => ({
    switcherOpen: false,
    paletteMode: 'commands',
    flyout: null,
    narrowBannerDismissed: false,
    openSwitcher: () => set({ switcherOpen: true }),
    closeSwitcher: () => set({ switcherOpen: false }),
    setPaletteMode: (paletteMode) => set({ paletteMode }),
    setFlyout: (flyout) => set({ flyout }),
    dismissNarrowBanner: () => set({ narrowBannerDismissed: true }),
  }))
}

export const shellStore = createShellStore()

export function useShell<U>(selector: (s: ShellUiState) => U): U {
  return useZustandStore(shellStore, selector)
}
