/**
 * WP9 validation services (UI-SPEC §14, C6): the analyser behind the
 * diagnostics feed, the FixRegistry, the export gate and playtest
 * pre-flight checks, edit-time guard data, Problems list model and Find in
 * world. Pure modules except service.ts (store-bound) and preflight.ts (a
 * vanilla store).
 *
 * For other packages:
 * - Export gate (WP8): `if (!passExportGate(getState, { action: 'save', fileName, retry, exportAnyway })) return`
 *   (`proceed` / `proceedCommand` still work as the fallback for both).
 * - Playtest pre-flight (WP1/WP10): `if (guardPlaytest(getState, { kind: 'board', onPlay })) onPlay()`.
 * - Canvas markers (WP2): `selectBoardMarkers(s, boardIndex)`.
 * - Board dots (WP7): `selectBoardSummaries(s)`; Inspector strip / Stats rows
 *   (WP5): `selectCellDiagnostics`, `selectStatDiagnostics`, fixes via
 *   `getState().validation.applyFix(id, fixId)`.
 * - Meter popover (WP1): `boardBytesBreakdown(board)`, `formatBreakdown`.
 * - Guards (WP3/WP7): `selectEditGuards(s)`, `GUARD_COPY`.
 */

export { LEVEL_ORDER, LEVEL_RANK, LEVEL_WORDS, levelOfCore, levelOfOop, worstLevel, isIgnorableLevel } from './levels'
export type { LevelWords } from './levels'
export { hashString, messageShape, coreDiagnosticBaseId, oopDiagnosticBaseId, lintOwnerField, dedupeIds } from './ids'
export {
  RULE_SCOPES,
  ruleScope,
  statField,
  programField,
  parseIdentityField,
  entryIdentity,
  identityPresent,
  isParkedEntry,
  withEntryIdentity,
  migrateLegacyKeys,
} from './identityKeys'
export type { RuleScope } from './identityKeys'
export { validateOptionsFor, fileStemOf, memoryFreeBytesFor, optionsKey } from './options'
export {
  CORE_FIX_LABELS,
  UI_FIXES,
  isCoreFixId,
  isDirectFix,
  applyDirectFixes,
  fixOrder,
  fixesFor,
  getUiFix,
  runFix,
  applyCoreFix,
  addMatchingPassage,
  passageForFinding,
  strandedPassage,
  passageToThisBoard,
  nearestFreeCell,
  worldSettingsFocusFor,
} from './fixes'
export type { UiFix, FixContext, WorldSettingsFocus } from './fixes'
export { mapCoreDiagnostics, mapOopDiagnostics, titleFor, boardTitle, locationCaption, objectName, lineStarts, lineText } from './mapping'
export {
  meter,
  EMPTY_METERS,
  DEFAULT_THRESHOLDS,
  computeMeters,
  sameMeters,
  boardBytes,
  boardBytesBreakdown,
  formatBreakdown,
} from './meters'
export type { BoardBytesBreakdown, ProgramSize } from './meters'
export {
  AnalysisCache,
  analyseBoard,
  analyseBoardLint,
  analyseWorldLevel,
  lineSuppressedDiagnostics,
  flagCount,
  flagsKeyOf,
  lintTargets,
  oopKey,
  oopKeyBoard,
  reuseIfSame,
  signature,
  withoutLintOwned,
  worldBytesOf,
} from './analyse'
export {
  lineHash,
  programOwner,
  suppressionKey,
  suppressionsFor,
  boardSuppressionKey,
  codeSuppressions,
  programEditorText,
  parseLintId,
  ignoredLintSuppressions,
  ignoredIdsOnLine,
  lintBaseId,
  entryBaseId,
  suppressionKeysForLintId,
  suppressedPrograms,
} from './suppressions'
export type { ProgramOwner } from './suppressions'
export { PARKED_IGNORE_NOTE, parkedEntries, parkedIgnoreDiagnostics } from './parked'
export type { ParkedOptions } from './parked'
export {
  inspectorRequestStore,
  requestInspectorField,
  hasInspectorFieldRequest,
  takeInspectorFieldRequest,
} from './inspectorRequest'
export type { InspectorField, InspectorFieldRequest, InspectorRequestState } from './inspectorRequest'
export { createValidationService } from './service'
export type { ValidationService, ValidationServiceOptions, ValidationTimers } from './service'
export {
  DEFAULT_PROBLEMS_FILTER,
  allDiagnostics,
  buildProblemsModel,
  compareDiagnostics,
  emptyCounts,
  groupLabel,
  headlineCounts,
  matchesQuery,
  stepProblem,
} from './problems'
export type { ProblemsFilter, ProblemsScope, ProblemGroup, ProblemsModel, ProblemsModelOptions, ValidationLists } from './problems'
export { canLocate, exitEdge, locateDiagnostic, locateTargetFor } from './locate'
export { checkBlockers, checkStateBlockers, worldBlockers, passExportGate, guardPlaytest, playableAnyway, readExportGateProps, gateContinuation, gateOverride } from './gate'
export type { GateCheck, ExportAction, ExportGateProps, PlaytestGuardRequest } from './gate'
export { preflightStore } from './preflight'
export type { PreflightKind, PreflightRequest, PreflightState } from './preflight'
export {
  GUARD_COPY,
  boardDiagnostics,
  findDiagnostic,
  selectBoardMarkers,
  selectBoardSummaries,
  selectCellDiagnostics,
  selectEditGuards,
  selectStatDiagnostics,
} from './guards'
export type { BoardSummary, CellMarker, EditGuards } from './guards'
export { FIND_KINDS, FIND_KIND_LABELS, clipPreview, elementsMatching, findInWorld, parseFindText } from './find'
export type { FindKind, FindOutput, FindQuery, FindResult } from './find'
