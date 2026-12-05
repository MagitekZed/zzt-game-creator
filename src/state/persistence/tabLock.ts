/**
 * One editing tab per stored world (UI-SPEC §15.3 "Multi-tab"): a
 * BroadcastChannel lock. A tab that opens a world another tab already edits
 * becomes read-only ("CASTLE is open in another tab. [Edit here instead]");
 * taking the lock makes the other tab read-only after it has flushed its
 * autosave, so the taker can reload the latest version.
 *
 * Protocol (messages on channel 'zgc-world-locks'):
 * - query {key, from, since}: "I just opened key"; owners answer owned.
 * - owned {key, from, to, since}: "I own key since `since`"; the receiver
 *   yields if the owner's claim is older (ties: smaller tab id wins).
 * - take {key, from}: "I take key"; the owner flushes, goes read-only and
 *   answers yielded.
 * - yielded {key, from, to}.
 */

export interface ChannelLike {
  postMessage(message: unknown): void
  onmessage: ((ev: { data: unknown }) => void) | null
  close(): void
}

export type ChannelFactory = (name: string) => ChannelLike | null

export type LockState = 'owner' | 'readonly'

type LockMessage =
  | { readonly t: 'query'; readonly key: string; readonly from: string; readonly since: number }
  | { readonly t: 'owned'; readonly key: string; readonly from: string; readonly to: string; readonly since: number }
  | { readonly t: 'take'; readonly key: string; readonly from: string }
  | { readonly t: 'yielded'; readonly key: string; readonly from: string; readonly to: string }

export const LOCK_CHANNEL = 'zgc-world-locks'
/** How long `take` waits for the old owner to flush before going ahead. */
export const TAKE_TIMEOUT_MS = 1500

function isMessage(v: unknown): v is LockMessage {
  return typeof v === 'object' && v !== null && typeof (v as { t?: unknown }).t === 'string' && typeof (v as { key?: unknown }).key === 'string'
}

export function defaultChannelFactory(name: string): ChannelLike | null {
  if (typeof BroadcastChannel === 'undefined') return null
  try {
    return new BroadcastChannel(name) as unknown as ChannelLike
  } catch {
    return null
  }
}

export interface TabLockOptions {
  readonly tabId: string
  readonly channel: ChannelFactory
  /** Called whenever this tab's state for its current key changes. */
  readonly onChange: (key: string, state: LockState) => void
  /** Called before this tab yields the lock (flush the autosave). */
  readonly beforeYield?: (key: string) => Promise<void>
  readonly now?: () => number
}

export class TabLock {
  private readonly opts: TabLockOptions
  private readonly channel: ChannelLike | null
  private key: string | null = null
  private state: LockState = 'owner'
  private since = 0
  private pendingTake: { key: string; resolve: () => void; timer: ReturnType<typeof setTimeout> } | null = null

  constructor(opts: TabLockOptions) {
    this.opts = opts
    this.channel = opts.channel(LOCK_CHANNEL)
    if (this.channel) {
      this.channel.onmessage = (ev) => this.receive(ev.data)
      // Node (tests): never keep the process alive for the lock channel.
      ;(this.channel as { unref?: () => void }).unref?.()
    }
  }

  get currentKey(): string | null {
    return this.key
  }

  get currentState(): LockState {
    return this.state
  }

  private now(): number {
    return (this.opts.now ?? Date.now)()
  }

  private post(m: LockMessage): void {
    try {
      this.channel?.postMessage(m)
    } catch {
      // Channel closed: locking is best effort.
    }
  }

  private setState(state: LockState): void {
    if (this.state === state) return
    this.state = state
    if (this.key) this.opts.onChange(this.key, state)
  }

  /** This tab opened `key` (or null: no world open). Starts as owner; flips to read-only if another tab answers. */
  claim(key: string | null): void {
    this.key = key
    this.state = 'owner'
    this.since = this.now()
    if (key) {
      this.opts.onChange(key, 'owner')
      this.post({ t: 'query', key, from: this.opts.tabId, since: this.since })
    }
  }

  /** Take the lock from the other tab; resolves once it yielded (or after a timeout). */
  take(): Promise<void> {
    const key = this.key
    if (!key) return Promise.resolve()
    this.since = this.now()
    return new Promise<void>((resolve) => {
      if (this.pendingTake) {
        clearTimeout(this.pendingTake.timer)
        this.pendingTake.resolve()
      }
      const timer = setTimeout(() => this.finishTake(), this.channel ? TAKE_TIMEOUT_MS : 0)
      this.pendingTake = { key, resolve, timer }
      this.post({ t: 'take', key, from: this.opts.tabId })
    })
  }

  private finishTake(): void {
    const p = this.pendingTake
    if (!p) return
    this.pendingTake = null
    clearTimeout(p.timer)
    if (this.key === p.key) this.setState('owner')
    p.resolve()
  }

  private wins(otherSince: number, otherId: string): boolean {
    return this.since < otherSince || (this.since === otherSince && this.opts.tabId < otherId)
  }

  private receive(data: unknown): void {
    if (!isMessage(data) || data.from === this.opts.tabId) return
    const me = this.opts.tabId
    if (data.key !== this.key) return
    switch (data.t) {
      case 'query':
        if (this.state === 'owner') {
          this.post({ t: 'owned', key: data.key, from: me, to: data.from, since: this.since })
          // Two tabs claiming at once: the older claim keeps it.
          if (!this.wins(data.since, data.from)) this.setState('readonly')
        }
        break
      case 'owned':
        if (data.to === me && this.state === 'owner' && !this.wins(data.since, data.from)) this.setState('readonly')
        break
      case 'take': {
        const key = data.key
        const yieldNow = (): void => {
          this.setState('readonly')
          this.post({ t: 'yielded', key, from: me, to: data.from })
        }
        if (this.state === 'owner' && this.opts.beforeYield) {
          this.opts.beforeYield(key).then(yieldNow, yieldNow)
        } else {
          yieldNow()
        }
        break
      }
      case 'yielded':
        if (data.to === me && this.pendingTake?.key === data.key) this.finishTake()
        break
    }
  }

  close(): void {
    if (this.pendingTake) this.finishTake()
    this.channel?.close()
  }
}

/** An in-process channel hub for tests: every channel of a hub sees the others' messages (async, like BroadcastChannel). */
export function createChannelHub(): ChannelFactory {
  const members = new Set<ChannelLike>()
  return () => {
    const ch: ChannelLike = {
      onmessage: null,
      postMessage(message: unknown) {
        for (const m of members) {
          if (m !== ch) queueMicrotask(() => m.onmessage?.({ data: message }))
        }
      },
      close() {
        members.delete(ch)
      },
    }
    members.add(ch)
    return ch
  }
}
