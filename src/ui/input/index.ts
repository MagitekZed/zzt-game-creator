/**
 * Input infrastructure (WP0a, C3): the InputDispatcher, focus scopes and
 * regions, key layers, the Esc cascade and command hooks.
 */

export { InputDispatcher, useInputDispatcher, useKeyLayer } from './InputDispatcher'
export type { InputDispatcherProps } from './InputDispatcher'
export { createKeyDispatcher, resolveEventTarget } from './dispatcher'
export type { DispatchEnv, DispatchEvent, KeyDispatcher, ResolvedTarget } from './dispatcher'
export {
  EMPTY_TARGET,
  SCOPE_PRIORITY,
  describeTarget,
  isActivationControl,
  isEditableElement,
  isModalityKey,
  isScope,
  resolveScope,
  scopeProps,
} from './scope'
export type { ScopeInput, TargetInfo } from './scope'
export { clearKeyLayers, closeTopTransient, keyLayers, layerScopes, pushKeyLayer, topKeyLayer } from './layers'
export type { KeyLayer } from './layers'
export { REGION_CYCLE, currentRegion, cycleRegion, focusBoard, focusRegion, regionProps } from './focus'
export type { Region } from './focus'
export { ESC_HINT, defaultEscapeEnv, runEscapeCascade } from './escape'
export type { EscapeEnv, EscapeStep } from './escape'
export { useCommandChecked, useCommandEnabled, useCommandKeyLabel, useCommandKeys, useRegistryVersion, useRunCommand } from './useCommand'
