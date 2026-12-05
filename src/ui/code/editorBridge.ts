/**
 * The mounted Code panel's editor, for commands (code.playMusic,
 * code.rename, …). The panel registers itself while mounted; commands are
 * disabled when nothing is registered.
 */

import type { CodeBufferRef } from '../../state/slices/code'
import type { CodeEditorController } from './controller'

export interface CodeEditorApi {
  readonly controller: CodeEditorController
  ref(): CodeBufferRef | null
  playMusic(): void
  findReferences(): boolean
  rename(): boolean
  labelPick(): void
  insertChar(): void
  quickFix(): void
  helpOnToken(): void
  gotoDefinition(): boolean
}

let active: CodeEditorApi | null = null
const listeners = new Set<() => void>()

export function setActiveCodeEditor(api: CodeEditorApi | null): void {
  if (active === api) return
  active = api
  for (const l of listeners) l()
}

export function getActiveCodeEditor(): CodeEditorApi | null {
  return active
}

export function subscribeActiveCodeEditor(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
