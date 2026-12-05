/**
 * Crash detection (UI-SPEC §15.5): every tab keeps a heartbeat record in
 * localStorage (`zgc.session.<tabId>`: world key, last beat, cleanExit) and
 * marks it clean on `pagehide`. On launch, a record that is not clean and
 * whose heartbeat stopped means that tab crashed or was killed; if its world
 * has changes never written to a file, Home shows the recovery banner.
 *
 * localStorage (not sessionStorage) so a crashed tab is still visible from
 * a new tab; per-tab keys so tabs never overwrite each other.
 */

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
  key(index: number): string | null
  readonly length: number
}

export interface SessionRecord {
  readonly key: string | null
  readonly beat: number
  readonly clean: boolean
}

export const SESSION_PREFIX = 'zgc.session.'
export const LAST_WORLD_KEY = 'zgc.lastWorld'
export const HEARTBEAT_MS = 5000
/** A heartbeat older than this belongs to a tab that is gone. */
export const STALE_MS = 15000

function read(storage: StorageLike, k: string): SessionRecord | null {
  try {
    const raw = storage.getItem(k)
    if (!raw) return null
    const v = JSON.parse(raw) as Partial<SessionRecord>
    if (typeof v.beat !== 'number') return null
    return { key: typeof v.key === 'string' ? v.key : null, beat: v.beat, clean: v.clean === true }
  } catch {
    return null
  }
}

function safeSet(storage: StorageLike, k: string, v: string): void {
  try {
    storage.setItem(k, v)
  } catch {
    // Storage full or disabled: crash detection is best effort.
  }
}

/**
 * Finds sessions that ended without a clean exit (heartbeat older than
 * `staleMs`) and returns their world keys, newest first. Stale records
 * (crashed or clean) are removed so each crash is reported once.
 */
export function collectCrashedSessions(storage: StorageLike, now: number, staleMs: number = STALE_MS): { key: string; beat: number }[] {
  const found: { key: string; beat: number }[] = []
  const keys: string[] = []
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i)
    if (k && k.startsWith(SESSION_PREFIX)) keys.push(k)
  }
  for (const k of keys) {
    const rec = read(storage, k)
    if (!rec) {
      storage.removeItem(k)
      continue
    }
    if (now - rec.beat < staleMs) continue // another live tab
    if (!rec.clean && rec.key) found.push({ key: rec.key, beat: rec.beat })
    storage.removeItem(k)
  }
  return found.sort((a, b) => b.beat - a.beat)
}

export function readLastWorld(storage: StorageLike | null): string | null {
  try {
    return storage?.getItem(LAST_WORLD_KEY) ?? null
  } catch {
    return null
  }
}

/** This tab's heartbeat. */
export class SessionTracker {
  private readonly storage: StorageLike
  private readonly tabId: string
  private readonly now: () => number
  private worldKey: string | null = null
  private clean = false
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(storage: StorageLike, tabId: string, now: () => number = Date.now) {
    this.storage = storage
    this.tabId = tabId
    this.now = now
  }

  private get recordKey(): string {
    return `${SESSION_PREFIX}${this.tabId}`
  }

  beat(): void {
    const rec: SessionRecord = { key: this.worldKey, beat: this.now(), clean: this.clean }
    safeSet(this.storage, this.recordKey, JSON.stringify(rec))
  }

  start(intervalMs: number = HEARTBEAT_MS): void {
    this.clean = false
    this.beat()
    if (this.timer === null) {
      this.timer = setInterval(() => this.beat(), intervalMs)
      // Node (tests): the heartbeat never keeps the process alive.
      ;(this.timer as { unref?: () => void }).unref?.()
    }
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer)
    this.timer = null
  }

  /** The world this tab has open (null on Home). Also remembered for the Continue card. */
  setWorld(key: string | null): void {
    this.worldKey = key
    if (key) safeSet(this.storage, LAST_WORLD_KEY, key)
    this.beat()
  }

  /** pagehide: the tab is closing (or entering the back/forward cache) normally. */
  markClean(): void {
    this.clean = true
    this.beat()
  }

  /** pageshow after the back/forward cache: running again. */
  resume(): void {
    this.clean = false
    this.beat()
  }
}

/** localStorage when usable, else null. */
export function defaultSessionStorage(): StorageLike | null {
  try {
    const s = globalThis.localStorage
    if (!s) return null
    const probe = 'zgc.probe'
    s.setItem(probe, '1')
    s.removeItem(probe)
    return s
  } catch {
    return null
  }
}
