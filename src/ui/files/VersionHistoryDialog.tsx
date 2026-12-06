/**
 * File › Version history (UI-SPEC §15.5; dialog 720 × 520): the snapshot
 * ring of the open world (every 5 minutes of editing, before destructive
 * operations, at every file write), newest first, with the starting-board
 * thumbnail; the selected version previews every board. Actions: Restore
 * as new world · Restore here (undoable) · Download .ZZT.
 */

import { useEffect, useState } from 'react'
import type { KeyboardEvent } from 'react'
import type { World } from '../../core/model'
import { bstrToUnicode } from '../../core/cp437'
import { Button, Dialog } from '../primitives'
import { HistoryIcon } from '../icons'
import { getState, useStore } from '../../state/store'
import { selectIsEditLocked } from '../../state/selectors'
import { getPersistence } from '../../state/persistence/runtime'
import { thumbOf } from '../../state/persistence/repository'
import type { StoredThumb } from '../../state/persistence/types'
import { clockTime, relativeTime } from './format'
import { WorldThumb } from './WorldThumb'
import type { FilesDialogProps } from './NewWorldDialog'
import styles from './dialogs.module.css'

interface Preview {
  readonly id: string
  readonly world: World
  readonly thumbs: readonly (StoredThumb | null)[]
}

export function VersionHistoryDialog({ onClose }: FilesDialogProps) {
  const snapshots = useStore((s) => s.files.snapshots)
  const hasWorld = useStore((s) => s.files.currentKey !== null)
  // A read-only tab (§15.3 Multi-tab) can't change the document: Restore here would be refused.
  const locked = useStore(selectIsEditLocked)
  const [selected, setSelected] = useState<string | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void getState().files.refreshSnapshots()
  }, [])

  const current = selected && snapshots.some((s) => s.id === selected) ? selected : (snapshots[0]?.id ?? null)

  useEffect(() => {
    if (!current) {
      setPreview(null)
      return
    }
    let alive = true
    void (async () => {
      const repo = await getPersistence()?.repo()
      const world = repo ? await repo.getSnapshotWorld(current) : null
      if (!alive || !world) return
      setPreview({ id: current, world, thumbs: world.boards.map((_, i) => thumbOf(world, i)) })
    })()
    return () => {
      alive = false
    }
  }, [current])

  const snap = snapshots.find((s) => s.id === current) ?? null
  const ready = preview !== null && preview.id === current && !busy

  const restore = async (mode: 'here' | 'new'): Promise<void> => {
    if (!current) return
    setBusy(true)
    try {
      await getState().files.restoreSnapshot(current, mode)
    } finally {
      setBusy(false)
    }
    onClose()
  }

  const onListKey = (e: KeyboardEvent<HTMLUListElement>): void => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || snapshots.length === 0) return
    e.preventDefault()
    const i = Math.max(0, snapshots.findIndex((s) => s.id === current))
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? snapshots.length - 1 : Math.min(snapshots.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))
    setSelected(snapshots[next].id)
    const el = e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')[next]
    el?.focus()
  }

  return (
    <Dialog
      open
      title="Version history"
      description="Kept in this browser: every 5 minutes of editing, before big changes and at every save."
      icon={<HistoryIcon />}
      width={720}
      height={520}
      padded={false}
      onClose={onClose}
      footer={
        <>
          <Button disabled={!ready} disabledReason="Choose a version first" onClick={() => current && void getState().files.downloadSnapshot(current)}>
            Download .ZZT
          </Button>
          <Button disabled={!ready} disabledReason="Choose a version first" onClick={() => void restore('new')}>
            Restore as new world
          </Button>
          <Button
            variant="primary"
            disabled={!ready || !hasWorld || locked}
            disabledReason={locked ? 'Read-only: this world is open in another tab. Choose "Edit here instead" first, or restore it as a new world.' : 'Choose a version first'}
            onClick={() => void restore('here')}
          >
            Restore here
          </Button>
        </>
      }
    >
      {snapshots.length === 0 ? (
        <div className={styles.empty}>No versions yet. They are taken every 5 minutes while you edit, before big changes such as deleting a board, and whenever you save.</div>
      ) : (
        <div className={styles.history}>
          <ul className={styles.versions} role="listbox" aria-label="Versions" onKeyDown={onListKey}>
            {snapshots.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={s.id === current}
                  tabIndex={s.id === current ? 0 : -1}
                  className={styles.version}
                  onClick={() => setSelected(s.id)}
                >
                  <WorldThumb thumb={s.thumb} width={60} height={25} />
                  <span className={styles.versionText}>
                    <span className={styles.versionTime}>
                      {clockTime(s.at)} · {relativeTime(s.at)}
                    </span>
                    <span className={styles.versionReason} title={s.reason}>
                      {s.reason} · {s.boardCount} board{s.boardCount === 1 ? '' : 's'}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className={styles.preview} aria-live="polite">
            {snap && (
              <p className={styles.previewHead}>
                {new Date(snap.at).toLocaleString()} · {snap.reason}
              </p>
            )}
            {preview && preview.id === current ? (
              <ul className={styles.previewGrid} aria-label="Boards in this version">
                {preview.world.boards.map((b, i) => {
                  const title = i === 0 ? 'Title screen' : bstrToUnicode(b.title) || 'Untitled'
                  return (
                    <li key={i} className={styles.previewItem}>
                      <WorldThumb thumb={preview.thumbs[i] ?? null} width={120} height={50} label={`Board ${i}: ${title}`} />
                      <span title={title}>
                        {i} · {title}
                      </span>
                    </li>
                  )
                })}
              </ul>
            ) : null}
          </div>
        </div>
      )}
    </Dialog>
  )
}
