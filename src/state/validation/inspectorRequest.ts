/**
 * "Open this field in the Inspector" requests from fixes that need an editor
 * decision (e.g. P-PASS-2 "Choose destination…" → the passage's Leads to
 * picker). The fix locates and inspects the stat, then leaves a request
 * here; the Inspector field takes it (once) when it shows that stat. A
 * vanilla store, so components subscribe with a hook and services read it
 * synchronously.
 */

import { createStore } from 'zustand/vanilla'

/** Fields a request can name: stat parameters as core names them. */
export type InspectorField = 'p3'

export interface InspectorFieldRequest {
  readonly boardIndex: number
  readonly statIndex: number
  readonly field: InspectorField
  /** Increases with every request (a repeated request for the same field is new). */
  readonly nonce: number
}

export interface InspectorRequestState {
  readonly request: InspectorFieldRequest | null
}

export const inspectorRequestStore = createStore<InspectorRequestState>()(() => ({ request: null }))

let nonce = 0

/** Ask the Inspector to open `field` of the stat (after the caller inspected it). */
export function requestInspectorField(boardIndex: number, statIndex: number, field: InspectorField): void {
  nonce++
  inspectorRequestStore.setState({ request: { boardIndex, statIndex, field, nonce } })
}

/** True when a request for this field of this stat is pending. */
export function hasInspectorFieldRequest(boardIndex: number, statIndex: number, field: InspectorField): boolean {
  const r = inspectorRequestStore.getState().request
  return r !== null && r.boardIndex === boardIndex && r.statIndex === statIndex && r.field === field
}

/** Takes a pending request for this field of this stat: true once per request. */
export function takeInspectorFieldRequest(boardIndex: number, statIndex: number, field: InspectorField): boolean {
  if (!hasInspectorFieldRequest(boardIndex, statIndex, field)) return false
  inspectorRequestStore.setState({ request: null })
  return true
}
