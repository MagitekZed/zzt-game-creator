/**
 * The validator (DESIGN §3.9): diagnostics for every statically checkable
 * rule of docs/research/04-limits-and-quirks.md §12, one-click and automatic
 * fixes, the save gate, and the size/stat/memory meters.
 */

export { validateWorld, validateBoard, canSave } from './validate'
export type { CanSaveResult } from './validate'
export { applyFix, autoFixAll } from './fixes'
export { boardBudget, worldBudget, worldFileBytes, estimateMemory } from './budget'
export { normalizeLineEndings } from './code'
export { OFFICIAL_WORLD_NAMES, CONDITION_WORDS } from './world'
export {
  MEMORY_PROFILES,
  DEFAULT_MEMORY_FREE_BYTES,
  DEFAULT_BOARD_SIZE_WARN_BYTES,
  DEFAULT_STAT_COUNT_WARN,
  STRONG_WARN_FILE_BYTES,
} from './types'
export type {
  Diagnostic,
  DiagnosticLocation,
  FixId,
  Severity,
  ValidateOptions,
  BoardBudget,
  WorldBudget,
  MemoryProfile,
} from './types'
