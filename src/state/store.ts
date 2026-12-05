/**
 * The application store (UI-SPEC §24.2, BUILD-PLAN §2.1): ONE Zustand store
 * composed of namespaced slices, with `subscribeWithSelector`.
 *
 *   state.doc.apply(...)  state.editor.setTool('fill')  state.view.toast({...})
 *
 * Each slice lives in src/state/slices/<name>.ts and exports
 * `create<Name>Slice: SliceCreator<NameSlice>` plus its state/action types.
 * Slice creators receive the root `set`/`get` and must update their own
 * namespace immutably: `set((s) => ({ editor: { ...s.editor, ...patch } }))`.
 * Slice modules import from this file with `import type` only (no runtime
 * cycles).
 *
 * React: `useStore(selector)` (select narrowly; never subscribe to cursor or
 * hover state in components). Imperative code: `getState()`, `setState()`,
 * `subscribe(selector, listener)`. The pointer store is separate
 * (src/state/slices/pointer.ts).
 */

import { useStore as useZustandStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { Mutate, StoreApi } from 'zustand/vanilla'
import { subscribeWithSelector } from 'zustand/middleware'
import { useShallow } from 'zustand/react/shallow'
import { createCodeSlice } from './slices/code'
import type { CodeSlice } from './slices/code'
import { createDocSlice } from './slices/doc'
import type { DocSlice } from './slices/doc'
import { createEditorSlice } from './slices/editor'
import type { EditorSlice } from './slices/editor'
import { createFilesSlice } from './slices/files'
import type { FilesSlice } from './slices/files'
import { createHistorySlice } from './slices/history'
import type { HistorySlice } from './slices/history'
import { createPlaytestSlice } from './slices/playtest'
import type { PlaytestSlice } from './slices/playtest'
import { createPrefsSlice } from './slices/prefs'
import type { PrefsSlice } from './slices/prefs'
import { createValidationSlice } from './slices/validation'
import type { ValidationSlice } from './slices/validation'
import { createViewSlice } from './slices/view'
import type { ViewSlice } from './slices/view'

export interface RootState {
  readonly doc: DocSlice
  readonly history: HistorySlice
  readonly editor: EditorSlice
  readonly view: ViewSlice
  readonly code: CodeSlice
  readonly files: FilesSlice
  readonly validation: ValidationSlice
  readonly playtest: PlaytestSlice
  readonly prefs: PrefsSlice
}

export type SliceKey = keyof RootState

/** The store API with the subscribeWithSelector `subscribe(selector, listener, opts)` overload. */
export type AppStore = Mutate<StoreApi<RootState>, [['zustand/subscribeWithSelector', never]]>
export type StoreSet = AppStore['setState']
export type StoreGet = AppStore['getState']

/** A slice creator: builds one namespace of the root state. */
export type SliceCreator<T> = (set: StoreSet, get: StoreGet, api: AppStore) => T

/** Builds a fresh store (the app uses `appStore`; tests make their own). */
export function createAppStore(): AppStore {
  return createStore<RootState>()(
    subscribeWithSelector((set, get, api) => ({
      prefs: createPrefsSlice(set, get, api),
      doc: createDocSlice(set, get, api),
      history: createHistorySlice(set, get, api),
      editor: createEditorSlice(set, get, api),
      view: createViewSlice(set, get, api),
      code: createCodeSlice(set, get, api),
      files: createFilesSlice(set, get, api),
      validation: createValidationSlice(set, get, api),
      playtest: createPlaytestSlice(set, get, api),
    })),
  )
}

/** The application store. */
export const appStore: AppStore = createAppStore()

export const getState: StoreGet = appStore.getState
export const setState: StoreSet = appStore.setState
export const subscribe: AppStore['subscribe'] = appStore.subscribe

/** React hook: `useStore((s) => s.editor.tool)`. Keep selectors narrow and return stable values. */
export function useStore<U>(selector: (s: RootState) => U): U {
  return useZustandStore(appStore, selector)
}

/** React hook for selectors that build objects/arrays: shallow-compared. */
export function useStoreShallow<U>(selector: (s: RootState) => U): U {
  return useZustandStore(appStore, useShallow(selector))
}
