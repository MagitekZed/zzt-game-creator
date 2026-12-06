// @vitest-environment jsdom
/**
 * r4-1: a lazy chunk that fails to load (a new deploy replaced the hashed
 * files, or the tab is offline) is reported as such, with Reload: React.lazy
 * and the browser both keep the failure, so "Try again" could never recover.
 * Vite's 'vite:preloadError' and escaped chunk rejections get one sticky
 * Reload toast; a failed dialog chunk closes the dialog with that toast; the
 * '?' help search tries again after a failure.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { lazy, Suspense, type ReactNode } from 'react'
import { installGlobalErrorToasts } from '../../../app/bootstrap'
import { CommandRegistry, CommandRegistryContext } from '../../../state/commands'
import { appStore } from '../../../state/store'
import { CHUNK_ERROR_TOAST_ID, installChunkErrorToasts, isChunkLoadError, showChunkErrorToast } from '../chunkErrors'
import { RegionBoundary } from '../RegionBoundary'

// The Settings dialog's chunk "fails to download" (DialogHost loads it lazily, r4-2).
vi.mock('../SettingsDialog', () => {
  throw new TypeError('Failed to fetch dynamically imported module: https://example.test/assets/SettingsDialog-x.js')
})

const CHUNK_ERROR = () => new TypeError('Failed to fetch dynamically imported module: https://example.test/assets/WorldMap-x.js')

beforeEach(() => {
  appStore.setState((s) => ({ view: { ...s.view, dialogs: [], toasts: [], screen: 'editor' } }))
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function failingChunk() {
  return lazy(() => Promise.reject(CHUNK_ERROR()))
}

function Boom(): ReactNode {
  throw new Error('render bug')
}

describe('isChunkLoadError', () => {
  it('knows the messages Chrome, Firefox, Safari and Vite give for a failed lazy chunk', () => {
    expect(isChunkLoadError(CHUNK_ERROR())).toBe(true)
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module: https://x/a.js'))).toBe(true)
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/a.css'))).toBe(true)
    expect(isChunkLoadError(new Error('render bug'))).toBe(false)
    expect(isChunkLoadError(undefined)).toBe(false)
    // Wrapped by a loader (Error.cause).
    expect(isChunkLoadError(new Error('Loading the module failed', { cause: CHUNK_ERROR() }))).toBe(true)
  })
})

describe('RegionBoundary and failed chunks (r4-1)', () => {
  it('says the part could not be loaded and offers Reload, not a Try again that can never work', async () => {
    const Chunk = failingChunk()
    render(
      <RegionBoundary name="The world map">
        <Suspense fallback={<span>Loading…</span>}>
          <Chunk />
        </Suspense>
      </RegionBoundary>,
    )
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/The world map couldn't be loaded\. ZZT Game Creator was updated, or you are offline\. Reload/)
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('keeps Try again for an ordinary render error, and shows an extra way out (Back to editor)', () => {
    const back = vi.fn()
    render(
      <RegionBoundary name="The playtest" fill action={{ label: 'Back to editor', onClick: back }}>
        <Boom />
      </RegionBoundary>,
    )
    expect(screen.getByRole('alert').textContent).toMatch(/The playtest hit a problem/)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back to editor' }))
    expect(back).toHaveBeenCalledTimes(1)
  })
})

describe('Reload toast (vite:preloadError, escaped rejections)', () => {
  it("'vite:preloadError' shows one sticky Reload toast however often it fires", () => {
    const stop = installChunkErrorToasts(appStore, window)
    window.dispatchEvent(new Event('vite:preloadError'))
    window.dispatchEvent(new Event('vite:preloadError'))
    const toasts = appStore.getState().view.toasts.filter((t) => t.id === CHUNK_ERROR_TOAST_ID)
    expect(toasts).toHaveLength(1)
    expect(toasts[0]).toMatchObject({ kind: 'error', durationMs: null })
    expect(toasts[0].actions?.map((a) => a.label)).toEqual(['Reload'])
    stop()
    appStore.getState().view.dismissToast(CHUNK_ERROR_TOAST_ID)
    window.dispatchEvent(new Event('vite:preloadError'))
    expect(appStore.getState().view.toasts).toEqual([])
  })

  it('an escaped chunk rejection gets the Reload toast, not "Something went wrong"', () => {
    const stop = installGlobalErrorToasts(appStore, window)
    const ev = new Event('unhandledrejection') as Event & { reason?: unknown }
    ev.reason = CHUNK_ERROR()
    window.dispatchEvent(ev)
    expect(appStore.getState().view.toasts.map((t) => t.id)).toEqual([CHUNK_ERROR_TOAST_ID])
    stop()
  })

  it('showChunkErrorToast replaces its own toast', () => {
    showChunkErrorToast(appStore)
    showChunkErrorToast(appStore)
    expect(appStore.getState().view.toasts).toHaveLength(1)
  })
})

describe('DialogHost: a dialog whose chunk fails to load (r4-1, r4-2)', () => {
  it('is closed (no invisible modal keeps the keyboard) and the Reload toast explains why', async () => {
    const { DialogHost } = await import('../DialogHost')
    const registry = new CommandRegistry({ getState: appStore.getState, platform: 'other' })
    render(
      <CommandRegistryContext.Provider value={registry}>
        <DialogHost />
      </CommandRegistryContext.Provider>,
    )
    act(() => void appStore.getState().view.openDialog({ id: 'settings', kind: 'settings', props: {} }))
    await vi.waitFor(() => expect(appStore.getState().view.dialogs).toEqual([]))
    expect(appStore.getState().view.toasts.map((t) => t.id)).toEqual([CHUNK_ERROR_TOAST_ID])
  })
})

describe("'?' help search", () => {
  it('tries again after a failed load instead of keeping the rejected promise', async () => {
    vi.resetModules()
    vi.doMock('../../help/search', () => {
      throw CHUNK_ERROR()
    })
    const first = await import('../helpSearch')
    await expect(first.loadHelpSearch()).rejects.toSatisfy(isChunkLoadError)
    vi.doUnmock('../../help/search')
    vi.resetModules()
    // A second call (the next palette open) imports again; here the same module instance retries.
    const again = first.loadHelpSearch()
    await expect(again).resolves.toBeDefined()
    expect(first.helpSearchApi()).not.toBeNull()
  })
})
