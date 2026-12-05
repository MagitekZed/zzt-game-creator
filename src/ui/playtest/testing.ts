/**
 * Test helpers for the playtest UI (not used by app code): a fake
 * PlaytestSession with an event emitter.
 */

import type { KeyStroke, PlaytestStartPayload } from '../../playtest/protocol'
import type { PlaytestSessionEvent, PlaytestSessionEventMap, PlaytestSessionListener } from '../../playtest/session'
import type { PlaytestCapabilities } from '../../state/slices/playtest'
import type { SessionLike } from './host'

export class FakeSession implements SessionLike {
  isEngineReady = false
  capabilities: PlaytestCapabilities | null = null
  runId = 0
  mounted: { container: unknown; baseUrl: string } | null = null
  starts: PlaytestStartPayload[] = []
  stops = 0
  destroyed = false
  pressed: KeyStroke[] = []
  typed: KeyStroke[][] = []
  volumes: number[] = []
  focusCalls = 0
  files: Record<string, Uint8Array> = {}
  /** When set, listFiles never answers. */
  hangFiles = false
  private readonly listeners = new Map<string, Set<(e: never) => void>>()

  mount(container: HTMLElement, baseUrl: string): void {
    this.mounted = { container, baseUrl }
  }
  start(payload: PlaytestStartPayload): void {
    this.starts.push(payload)
    this.runId++
    this.isEngineReady = false
    this.capabilities = null
  }
  stop(): void {
    this.stops++
    this.isEngineReady = false
  }
  destroy(): void {
    this.destroyed = true
  }
  pressKey(stroke: KeyStroke): boolean {
    this.pressed.push(stroke)
    return this.isEngineReady
  }
  typeKeys(strokes: readonly KeyStroke[], onProgress?: (d: number, t: number) => void): Promise<void> {
    this.typed.push([...strokes])
    onProgress?.(strokes.length, strokes.length)
    return Promise.resolve()
  }
  getFile(name: string): Promise<Uint8Array | null> {
    return Promise.resolve(this.files[name.toUpperCase()] ?? null)
  }
  listFiles(): Promise<readonly string[]> {
    if (this.hangFiles) return new Promise(() => {})
    return Promise.resolve(Object.keys(this.files).sort())
  }
  setVolume(volume: number): boolean {
    this.volumes.push(volume)
    return true
  }
  focus(): void {
    this.focusCalls++
  }
  on<K extends PlaytestSessionEvent>(type: K, listener: PlaytestSessionListener<K>): () => void {
    let set = this.listeners.get(type)
    if (!set) this.listeners.set(type, (set = new Set()))
    set.add(listener as (e: never) => void)
    return () => set.delete(listener as (e: never) => void)
  }
  emit<K extends PlaytestSessionEvent>(type: K, event: Omit<PlaytestSessionEventMap[K], 'runId'> & { runId?: number }): void {
    if (type === 'ready') {
      this.isEngineReady = true
      const e = event as unknown as PlaytestCapabilities
      this.capabilities = { canInjectKeys: e.canInjectKeys, canReadScreen: e.canReadScreen }
    }
    const full = { runId: this.runId, ...event } as PlaytestSessionEventMap[K]
    for (const l of [...(this.listeners.get(type) ?? [])]) (l as PlaytestSessionListener<K>)(full)
  }
}
