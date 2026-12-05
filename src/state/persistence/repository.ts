/**
 * WorldRepository: the stored worlds of this browser (UI-SPEC §15.1, §15.5)
 * on top of a KvStore. Pure data access; no store or DOM dependencies.
 */

import type { World } from '../../core/model'
import type { SaveMode } from '../../core/format'
import { bstrToUnicode } from '../../core/cp437'
import { worldFileBytes } from '../../core/validate'
import { renderBoardThumbnail } from '../../render/thumbnail'
import type { EditorMeta } from '../types'
import type { KvOp, KvStore } from './kv'
import type { SnapshotSummary, StoredDoc, StoredThumb, WorldSummary } from './types'

/** Default size of the version-history ring per world (UI-SPEC §15.5; Settings › Storage). */
export const DEFAULT_SNAPSHOTS_KEPT = 20

const SNAPSHOT_SEP = '|'

/** Display name of a world (Unicode). */
export function worldDisplayName(world: World): string {
  return bstrToUnicode(world.info.name)
}

/** Thumbnail of the starting board (falls back to board 0); null if it cannot be rendered. */
export function startBoardThumb(world: World): StoredThumb | null {
  const n = world.boards.length
  if (n === 0) return null
  const start = world.info.currentBoard >= 0 && world.info.currentBoard < n ? world.info.currentBoard : 0
  try {
    const t = renderBoardThumbnail(world.boards[start])
    return { width: t.width, height: t.height, data: t.data }
  } catch {
    return null
  }
}

export function thumbOf(world: World, boardIndex: number): StoredThumb | null {
  const b = world.boards[boardIndex]
  if (!b) return null
  try {
    const t = renderBoardThumbnail(b)
    return { width: t.width, height: t.height, data: t.data }
  } catch {
    return null
  }
}

function safeSize(world: World): number {
  try {
    return worldFileBytes(world)
  } catch {
    return 0
  }
}

export interface SummaryInput {
  readonly id: string
  readonly world: World
  readonly fileName: string | null
  readonly editedAt: number
  readonly savedAt: number | null
  readonly source: 'file' | 'browser'
  readonly unsaved: boolean
  readonly saveMode: SaveMode
}

/** Builds the light Home-screen record for a world. */
export function summarize(input: SummaryInput): WorldSummary {
  return {
    id: input.id,
    name: worldDisplayName(input.world),
    fileName: input.fileName,
    editedAt: input.editedAt,
    savedAt: input.savedAt,
    boardCount: input.world.boards.length,
    source: input.source,
    unsaved: input.unsaved,
    saveMode: input.saveMode,
    thumb: startBoardThumb(input.world),
    sizeBytes: safeSize(input.world),
  }
}

/** Snapshot ids sort by time within a world: `${key}|${time padded to 15 digits}`. */
export function snapshotId(worldKey: string, at: number, seq = 0): string {
  return `${worldKey}${SNAPSHOT_SEP}${String(at).padStart(15, '0')}${seq > 0 ? `-${seq}` : ''}`
}

export class WorldRepository {
  readonly kv: KvStore
  /** Snapshots kept per world (read on every insert so Settings changes apply). */
  private readonly snapshotsKept: () => number

  constructor(kv: KvStore, opts: { snapshotsKept?: () => number } = {}) {
    this.kv = kv
    this.snapshotsKept = opts.snapshotsKept ?? (() => DEFAULT_SNAPSHOTS_KEPT)
  }

  /** Every stored world, most recently edited first. */
  async listSummaries(): Promise<WorldSummary[]> {
    const all = await this.kv.getAll<WorldSummary>('summaries')
    return all.filter((s) => s && typeof s.id === 'string').sort((a, b) => b.editedAt - a.editedAt)
  }

  getSummary(id: string): Promise<WorldSummary | undefined> {
    return this.kv.get<WorldSummary>('summaries', id)
  }

  async loadDoc(id: string): Promise<StoredDoc | null> {
    const [world, meta] = await Promise.all([this.kv.get<World>('worlds', id), this.kv.get<EditorMeta>('metas', id)])
    if (!world || !meta) return null
    return { world, meta }
  }

  /** Writes the world (optional), its metadata (optional) and its summary in one transaction. */
  saveDoc(id: string, parts: { readonly world?: World; readonly meta?: EditorMeta; readonly summary: WorldSummary }): Promise<void> {
    const ops: KvOp[] = [{ type: 'put', store: 'summaries', key: id, value: parts.summary }]
    if (parts.world) ops.push({ type: 'put', store: 'worlds', key: id, value: parts.world })
    if (parts.meta) ops.push({ type: 'put', store: 'metas', key: id, value: parts.meta })
    return this.kv.batch(ops)
  }

  async updateSummary(id: string, patch: Partial<Omit<WorldSummary, 'id'>>): Promise<WorldSummary | undefined> {
    const s = await this.getSummary(id)
    if (!s) return undefined
    const next = { ...s, ...patch }
    await this.kv.put('summaries', id, next)
    return next
  }

  /** Deletes the world, its metadata, file handle and every snapshot. */
  async deleteWorld(id: string): Promise<void> {
    const snaps = await this.kv.keys('snapshots', `${id}${SNAPSHOT_SEP}`)
    const ops: KvOp[] = [
      { type: 'delete', store: 'summaries', key: id },
      { type: 'delete', store: 'worlds', key: id },
      { type: 'delete', store: 'metas', key: id },
      { type: 'delete', store: 'handles', key: id },
    ]
    for (const k of snaps) {
      ops.push({ type: 'delete', store: 'snapshots', key: k })
      ops.push({ type: 'delete', store: 'snapshotWorlds', key: k })
    }
    await this.kv.batch(ops)
  }

  async getHandle(id: string): Promise<FileSystemFileHandle | null> {
    try {
      return (await this.kv.get<FileSystemFileHandle>('handles', id)) ?? null
    } catch {
      return null
    }
  }

  async setHandle(id: string, handle: FileSystemFileHandle | null): Promise<void> {
    if (handle) await this.kv.put('handles', id, handle)
    else await this.kv.delete('handles', id)
  }

  /** Snapshots of a world, newest first. */
  async listSnapshots(worldKey: string): Promise<SnapshotSummary[]> {
    const all = await this.kv.getAll<SnapshotSummary>('snapshots', `${worldKey}${SNAPSHOT_SEP}`)
    return all.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1))
  }

  async getSnapshotWorld(id: string): Promise<World | null> {
    return (await this.kv.get<World>('snapshotWorlds', id)) ?? null
  }

  /** The newest snapshot taken when the world was written to a file. */
  async lastSavedSnapshot(worldKey: string): Promise<SnapshotSummary | null> {
    const list = await this.listSnapshots(worldKey)
    return list.find((s) => s.savedToFile === true) ?? null
  }

  /**
   * Adds a snapshot and trims the ring to `snapshotsKept` (oldest first; the
   * newest saved-to-file snapshot is always kept so "last saved" stays
   * reachable).
   */
  async addSnapshot(
    worldKey: string,
    world: World,
    reason: string,
    opts: { readonly at?: number; readonly savedToFile?: boolean } = {},
  ): Promise<SnapshotSummary> {
    const at = opts.at ?? Date.now()
    const existing = await this.listSnapshots(worldKey)
    let id = snapshotId(worldKey, at)
    for (let seq = 1; existing.some((s) => s.id === id); seq++) id = snapshotId(worldKey, at, seq)
    const summary: SnapshotSummary = {
      id,
      worldKey,
      at,
      reason,
      boardCount: world.boards.length,
      thumb: startBoardThumb(world),
      ...(opts.savedToFile ? { savedToFile: true } : {}),
    }
    const ops: KvOp[] = [
      { type: 'put', store: 'snapshots', key: id, value: summary },
      { type: 'put', store: 'snapshotWorlds', key: id, value: world },
    ]
    const keep = Math.max(1, Math.trunc(this.snapshotsKept()))
    const all = [summary, ...existing].sort((a, b) => b.at - a.at)
    if (all.length > keep) {
      const newestSaved = all.find((s) => s.savedToFile === true)
      const kept = new Set(all.slice(0, keep).map((s) => s.id))
      if (newestSaved && !kept.has(newestSaved.id)) {
        // Keep the last saved version: drop one more of the others instead.
        const others = all.slice(0, keep).filter((s) => s.id !== summary.id)
        const drop = others[others.length - 1]
        if (drop) kept.delete(drop.id)
        kept.add(newestSaved.id)
      }
      for (const s of all) {
        if (kept.has(s.id)) continue
        ops.push({ type: 'delete', store: 'snapshots', key: s.id })
        ops.push({ type: 'delete', store: 'snapshotWorlds', key: s.id })
      }
    }
    await this.kv.batch(ops)
    return summary
  }
}
