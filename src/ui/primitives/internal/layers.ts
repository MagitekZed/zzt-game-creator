/**
 * The stack of open floating layers (tooltips, popovers, menus, dialogs).
 *
 * One document-level Escape listener closes only the TOPMOST layer
 * (UI-SPEC §4.3 step 1), and one capture-phase pointerdown listener closes
 * every non-modal layer the press landed outside of, from the top down,
 * stopping at the first layer that contains the target or is modal. Dialog
 * focus traps use isInLayerAbove() so focus may enter menus opened from the
 * dialog.
 *
 * Integration with the InputDispatcher (WP0a): the dispatcher's capture
 * phase runs first, then this document-level bubble listener (which
 * preventDefault()s a handled Escape), then the dispatcher's bubble-phase
 * Esc cascade, which skips defaultPrevented events. So open layers close
 * before the cascade runs. closeTopLayer() is also exported for callers that
 * need to close the topmost layer programmatically.
 * Layer DOM roots carry data-zgc-layer="<kind>" plus a WP0a focus scope
 * (data-scope="popover" for menus/popovers, "dialog" for dialogs) so the
 * dispatcher never runs board keys (arrows, letters) while focus is inside.
 */

import { Z_LAYERS } from '../../styles/tokens'

export type LayerKind = 'tooltip' | 'popover' | 'menu' | 'dialog'
export type DismissReason = 'escape' | 'outside' | 'programmatic'

export interface LayerOptions {
  kind: LayerKind
  /** Elements that count as "inside" (the floating element and its anchor/trigger). */
  getElements: () => ReadonlyArray<Element | null | undefined>
  onDismiss: (reason: DismissReason) => void
  /** Default true. */
  closeOnEscape?: boolean
  /** Default true (false for modal dialogs, which handle their scrim themselves). */
  closeOnOutsidePress?: boolean
  /** Modal layers stop outside presses from reaching the layers below. */
  modal?: boolean
}

interface Layer extends Required<Omit<LayerOptions, 'getElements' | 'onDismiss'>> {
  id: number
  getElements: LayerOptions['getElements']
  onDismiss: LayerOptions['onDismiss']
}

export interface LayerHandle {
  readonly id: number
  /** Replaces the callbacks/options (call on every render with fresh closures). */
  update(options: Partial<LayerOptions>): void
  remove(): void
}

const stack: Layer[] = []
let nextId = 1
let installed = false

function contains(layer: Layer, target: Node | null): boolean {
  if (!target) return false
  return layer.getElements().some((el) => el != null && el.contains(target))
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return
  for (let i = stack.length - 1; i >= 0; i--) {
    const layer = stack[i]
    if (!layer.closeOnEscape) {
      if (layer.modal) return
      continue
    }
    e.preventDefault()
    e.stopPropagation()
    layer.onDismiss('escape')
    return
  }
}

function onPointerDown(e: PointerEvent): void {
  const target = e.target instanceof Node ? e.target : null
  const toDismiss: Layer[] = []
  for (let i = stack.length - 1; i >= 0; i--) {
    const layer = stack[i]
    if (contains(layer, target)) break
    if (layer.modal) break
    if (layer.closeOnOutsidePress) toDismiss.push(layer)
  }
  for (const layer of toDismiss) layer.onDismiss('outside')
}

function install(): void {
  if (installed || typeof document === 'undefined') return
  document.addEventListener('keydown', onKeyDown)
  document.addEventListener('pointerdown', onPointerDown, true)
  installed = true
}

function uninstall(): void {
  if (!installed || stack.length > 0) return
  document.removeEventListener('keydown', onKeyDown)
  document.removeEventListener('pointerdown', onPointerDown, true)
  installed = false
}

/** Registers an open layer on top of the stack. */
export function pushLayer(options: LayerOptions): LayerHandle {
  const layer: Layer = {
    id: nextId++,
    kind: options.kind,
    getElements: options.getElements,
    onDismiss: options.onDismiss,
    closeOnEscape: options.closeOnEscape ?? true,
    closeOnOutsidePress: options.closeOnOutsidePress ?? true,
    modal: options.modal ?? false,
  }
  stack.push(layer)
  install()
  return {
    id: layer.id,
    update(patch) {
      if (patch.kind !== undefined) layer.kind = patch.kind
      if (patch.getElements !== undefined) layer.getElements = patch.getElements
      if (patch.onDismiss !== undefined) layer.onDismiss = patch.onDismiss
      if (patch.closeOnEscape !== undefined) layer.closeOnEscape = patch.closeOnEscape
      if (patch.closeOnOutsidePress !== undefined) layer.closeOnOutsidePress = patch.closeOnOutsidePress
      if (patch.modal !== undefined) layer.modal = patch.modal
    },
    remove() {
      const i = stack.indexOf(layer)
      if (i >= 0) stack.splice(i, 1)
      uninstall()
    },
  }
}

/** True when `target` is inside a layer registered after (above) layer `id`. */
export function isInLayerAbove(id: number, target: Node | null): boolean {
  const i = stack.findIndex((l) => l.id === id)
  if (i < 0) return false
  for (let j = i + 1; j < stack.length; j++) if (contains(stack[j], target)) return true
  return false
}

/** True when layer `id` is the topmost modal layer (or there is no modal above it). */
export function isTopModal(id: number): boolean {
  for (let i = stack.length - 1; i >= 0; i--) {
    if (stack[i].modal) return stack[i].id === id
  }
  return false
}

// ── Stacking ─────────────────────────────────────────────────────────────
// Floating layers are portalled to <body> with the §3.5 z-layers (menus and
// popovers 40, tooltips 50). Opened from inside something that sits higher
// (a dialog at 60, the playtest overlay at 70), they must still stack above
// it, so they get an inline z-index just above the highest open "floor".

const Z_DIALOG = Z_LAYERS.dialog
const floors: number[] = []

/**
 * Registers a full-window surface at z-index `z` (e.g. the playtest overlay,
 * 70) so menus, popovers and tooltips opened while it is up stack above it.
 * Open modal dialogs count automatically. Returns the unregister function.
 */
export function pushZFloor(z: number): () => void {
  floors.push(z)
  let done = false
  return () => {
    if (done) return
    done = true
    const i = floors.indexOf(z)
    if (i >= 0) floors.splice(i, 1)
  }
}

/**
 * Inline z-index for a floating layer of `kind`, or undefined to keep the
 * stylesheet's §3.5 value. Above the highest floor: +1 for popovers/menus,
 * +2 for tooltips (tooltips stay above menus). Dialogs never get one (a
 * dialog opened from a dialog is later in the DOM, so it is on top).
 */
export function floatingZIndex(kind: LayerKind): number | undefined {
  if (kind === 'dialog') return undefined
  let floor = -Infinity
  for (const f of floors) if (f > floor) floor = f
  if (stack.some((l) => l.kind === 'dialog') && Z_DIALOG > floor) floor = Z_DIALOG
  if (floor === -Infinity) return undefined
  return floor + (kind === 'tooltip' ? 2 : 1)
}

/** The kind of the topmost open layer, if any. */
export function topLayerKind(): LayerKind | undefined {
  return stack[stack.length - 1]?.kind
}

/** True if any layer (optionally of the given kinds) is open. */
export function hasOpenLayers(kinds?: readonly LayerKind[]): boolean {
  return kinds ? stack.some((l) => kinds.includes(l.kind)) : stack.length > 0
}

/**
 * Closes the topmost layer that closes on Escape (UI-SPEC §4.3 step 1).
 * Modal dialogs are included. @returns true if a layer was asked to close.
 */
export function closeTopLayer(reason: DismissReason = 'escape'): boolean {
  for (let i = stack.length - 1; i >= 0; i--) {
    const layer = stack[i]
    if (layer.closeOnEscape) {
      layer.onDismiss(reason)
      return true
    }
    if (layer.modal) return false
  }
  return false
}
