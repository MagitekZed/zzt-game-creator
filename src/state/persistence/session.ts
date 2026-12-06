/**
 * Crash detection (UI-SPEC §15.5): every tab keeps a heartbeat record in
 * localStorage (`zgc.session.<tabId>`: world key, last beat, cleanExit) and
 * marks it clean on `pagehide`. On launch, a record that is not clean and
 * whose heartbeat stopped means that tab crashed or was killed; if its world
 * has changes never written to a file, Home shows the recovery banner.
 *
 * localStorage (not sessionStorage) so a crashed tab is still visible from
 * a new tab; per-tab keys so tabs never overwrite each other.
 *
 * Browsers throttle hidden tabs (Chrome runs chained timers of a tab hidden
 * for 5 minutes about once a minute) and may freeze them, so a live
 * background tab's heartbeat can be minutes old. Records therefore say
 * whether the tab was hidden; a hidden record gets a much longer staleness
 * window, and the runtime also asks over the tab-lock channel whether a live
 * tab still has the world open before reporting a crash (st-12).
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
  /** The tab was hidden (or frozen) at its last beat: its timers may be throttled. */
  readonly hidden?: boolean
}

export const SESSION_PREFIX = 'zgc.session.'
export const LAST_WORLD_KEY = 'zgc.lastWorld'
export const HEARTBEAT_MS = 5000
/** A visible tab's heartbeat older than this belongs to a tab that is gone (well above one missed beat or a long task). */
export const STALE_MS = 30_000
/** A hidden tab's heartbeat older than this: far beyond Chrome's once-a-minute throttling of background timers. */
export const HIDDEN_STALE_MS = 10 * 60_000

function read(storage: StorageLike, k: string): SessionRecord | null {
  try {
    const raw = storage.getItem(k)
    if (!raw) return null
    const v = JSON.parse(raw) as Partial<SessionRecord>
    if (typeof v.beat !== 'number') return null
    return { key: typeof v.key === 'string' ? v.key : null, beat: v.beat, clean: v.clean === true, hidden: v.hidden === true }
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

/** A recent heartbeat record of a tab that has not exited cleanly: alive, or crashed moments ago. */
export interface SessionCandidate {
  /** The world it had open. */
  readonly key: string
  readonly beat: number
  /** Its tab id (`zgc.session.<tabId>`): ask it with TabLock.probeTab, and `forgetSession` it when it doesn't answer. */
  readonly tabId: string
}

export interface CollectedSessions {
  /** Heartbeat stopped without a clean exit: crashed or killed (records removed). Newest first. */
  readonly crashed: { key: string; beat: number }[]
  /**
   * Not clean and still recent, so maybe alive (records kept). A tab id is
   * new on every page load: if the tab doesn't answer, it crashed (r3-6:
   * "Aw, Snap" → Reload within seconds, a session restore within minutes),
   * so the caller reports it now and forgets the record, never later.
   */
  readonly maybe: SessionCandidate[]
}

/**
 * Sorts the heartbeat records: sessions that ended without a clean exit
 * (heartbeat older than `staleMs`, or `hiddenStaleMs` for a tab that was
 * hidden) are `crashed`, newest first; recent records that are not clean are
 * `maybe` (the caller asks their tabs). Stale records (crashed or clean) are
 * removed so each crash is reported once (a live tab rewrites its record on
 * its next beat). The caller still checks over the tab-lock channel whether a
 * live tab has the world open.
 */
export function collectSessions(
  storage: StorageLike,
  now: number,
  staleMs: number = STALE_MS,
  hiddenStaleMs: number = HIDDEN_STALE_MS,
): CollectedSessions {
  const crashed: { key: string; beat: number }[] = []
  const maybe: SessionCandidate[] = []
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
    if (now - rec.beat < (rec.hidden ? Math.max(staleMs, hiddenStaleMs) : staleMs)) {
      // Another live tab (maybe throttled), or one that crashed moments ago.
      if (!rec.clean && rec.key) maybe.push({ key: rec.key, beat: rec.beat, tabId: k.slice(SESSION_PREFIX.length) })
      continue
    }
    if (!rec.clean && rec.key) crashed.push({ key: rec.key, beat: rec.beat })
    storage.removeItem(k)
  }
  return { crashed: crashed.sort((a, b) => b.beat - a.beat), maybe: maybe.sort((a, b) => b.beat - a.beat) }
}

/** The stale crashed sessions only (see `collectSessions`). */
export function collectCrashedSessions(
  storage: StorageLike,
  now: number,
  staleMs: number = STALE_MS,
  hiddenStaleMs: number = HIDDEN_STALE_MS,
): { key: string; beat: number }[] {
  return collectSessions(storage, now, staleMs, hiddenStaleMs).crashed
}

/** Removes the heartbeat record of tab `tabId` (it crashed and has been reported). */
export function forgetSession(storage: StorageLike, tabId: string): void {
  try {
    storage.removeItem(`${SESSION_PREFIX}${tabId}`)
  } catch {
    // Best effort.
  }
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
  private hidden = false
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
    const rec: SessionRecord = { key: this.worldKey, beat: this.now(), clean: this.clean, ...(this.hidden ? { hidden: true } : {}) }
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

  /** visibilitychange / freeze / resume: a hidden or frozen tab's timers may be throttled, so its record says so. */
  setHidden(hidden: boolean): void {
    if (this.hidden === hidden) return
    this.hidden = hidden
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
