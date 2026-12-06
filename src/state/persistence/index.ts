/**
 * Persistence (WP8): IndexedDB storage of worlds, autosave, version
 * history, crash recovery, multi-tab lock, File System Access helpers.
 */

export { MemoryKv, openIndexedDb, isQuotaError, STORE_NAMES, DB_NAME, DB_VERSION } from './kv'
export type { KvStore, KvOp, StoreName } from './kv'
export { WorldRepository, DEFAULT_SNAPSHOTS_KEPT, summarize, snapshotId, startBoardThumb, thumbOf, worldDisplayName } from './repository'
export type { SummaryInput } from './repository'
export type { SnapshotSummary, StoredDoc, StoredThumb, WorldSummary } from './types'
export { AutosaveService, AUTOSAVE_DEBOUNCE_MS, AUTOSAVE_MAX_WAIT_MS, SNAPSHOT_EVERY_MS, DESTRUCTIVE_LABEL, isUnsaved, worldToStore } from './autosave'
export type { AutosaveOptions, AutosaveListener } from './autosave'
export { TabLock, createChannelHub, defaultChannelFactory, LOCK_CHANNEL, TAKE_TIMEOUT_MS } from './tabLock'
export type { ChannelFactory, ChannelLike, LockState, TabLockOptions } from './tabLock'
export { SessionTracker, collectCrashedSessions, collectSessions, forgetSession, readLastWorld, defaultSessionStorage, SESSION_PREFIX, LAST_WORLD_KEY, HEARTBEAT_MS, STALE_MS } from './session'
export type { CollectedSessions, SessionCandidate, SessionRecord, StorageLike } from './session'
export {
  supportsFileSystemAccess,
  pickFileToOpen,
  pickWithInput,
  pickSaveLocation,
  queryPermission,
  ensurePermission,
  writeToHandle,
  downloadBytes,
  readFileBytes,
  isAbortError,
} from './fileAccess'
export type { FsFileHandle, PickedFile } from './fileAccess'
export {
  WORLD_NAME_MAX,
  checkWorldName,
  dropMessage,
  fileKind,
  filterNameInput,
  firstBytesHex,
  isValidStem,
  sanitizeStem,
  stemOf,
  upcase,
  worldFileName,
} from './naming'
export type { FileKind, NameCheck, NameInputResult } from './naming'
export { buildNewWorld, writeCentred } from './templates'
export type { StartingPoint, TemplateOptions } from './templates'
export { analyzeOpen, boardsRewritten, hasLegacyHeader, isProtectedWorld, seriousIssues } from './openWorld'
export type { OpenAnalysis, TruncatedBoard } from './openWorld'
export { prepareSave, saveBlockers, formatSize } from './saveFlow'
export type { PreparedSave, SaveRequest } from './saveFlow'
export { startPersistence, stopPersistence, getPersistence, newWorldKey } from './runtime'
export type { PersistenceDeps, PersistenceRuntime } from './runtime'
