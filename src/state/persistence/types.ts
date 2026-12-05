/**
 * Records kept in browser storage (UI-SPEC §15.5, WP8). Editor metadata
 * lives here, never in the .ZZT (UI-SPEC §25.14).
 *
 * Stores (see db.ts):
 * - `summaries`: one light WorldSummary per stored world (Home cards, Recent list);
 * - `worlds`: the World object per world key (raw bytes kept, so preserve
 *   mode survives a reload);
 * - `metas`: the EditorMeta per world key (written separately: cursor moves
 *   change meta often, the world rarely);
 * - `snapshots` / `snapshotWorlds`: the version-history ring per world
 *   (keys `${worldKey}|${time}`);
 * - `handles`: File System Access handles per world key.
 */

import type { World } from '../../core/model'
import type { SaveMode } from '../../core/format'
import type { EditorMeta } from '../types'

/** A 60 × 25 RGBA thumbnail (src/render renderBoardThumbnail), structured-clone friendly. */
export interface StoredThumb {
  readonly width: number
  readonly height: number
  readonly data: Uint8ClampedArray
}

/** One stored world as the Home screen lists it (UI-SPEC §15.1 recent worlds). */
export interface WorldSummary {
  /** Storage key (stable across sessions). */
  readonly id: string
  /** World name for display (Unicode), e.g. 'CASTLE'; '' when unnamed. */
  readonly name: string
  /** File name the world was opened from or last written to, e.g. 'CASTLE.ZZT'. */
  readonly fileName: string | null
  readonly editedAt: number
  /** Last successful file write / download; null = never written. */
  readonly savedAt: number | null
  readonly boardCount: number
  /** Linked to a file handle on disk, or only stored in this browser. */
  readonly source: 'file' | 'browser'
  /** Changes since the last file write (or never written). */
  readonly unsaved: boolean
  readonly saveMode: SaveMode
  /** Starting board thumbnail. */
  readonly thumb: StoredThumb | null
  /** Size of the world as ZZT would load it (bytes, clean layout). */
  readonly sizeBytes: number
}

export interface SnapshotSummary {
  /** `${worldKey}|${at padded}` */
  readonly id: string
  readonly worldKey: string
  readonly at: number
  /** 'Autosave', 'Before Delete board', 'Saved to file', … */
  readonly reason: string
  readonly boardCount: number
  readonly thumb: StoredThumb | null
  /** Saved-to-file snapshots are what "Open last saved file" / "Discard" go back to. */
  readonly savedToFile?: boolean
}

export interface StoredDoc {
  readonly world: World
  readonly meta: EditorMeta
}
