/**
 * Editor banners of the files package (UI-SPEC §15.3, §15.5): open result
 * ("Opened with 3 problems ZZT may trip on. [Review]"), older file layout,
 * protected world, read-only tab ("[Edit here instead]"), storage full,
 * "Allow access to CASTLE.ZZT to save in place". Floating under the
 * CenterHeader, centred in the canvas column (never over the docks or the
 * Code panel, bb-10); each can be dismissed.
 */

import { useLayoutEffect, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { BlockerIcon, CloseIcon, InfoIcon, WarningIcon } from '../icons'
import { Button, IconButton } from '../primitives'
import { useRunCommand } from '../input'
import { getState, useStore, useStoreShallow } from '../../state/store'
import type { FileNotice } from '../../state/slices/files'
import { bstrToUnicode } from '../../core/cp437'
import styles from './files.module.css'

export function noticeText(n: FileNotice, worldName: string): string {
  const name = worldName || 'This world'
  switch (n.kind) {
    case 'problems':
      return `Opened with ${n.count ?? 1} problem${(n.count ?? 1) === 1 ? '' : 's'} ZZT may trip on.`
    case 'legacy':
      return 'Older ZZT file layout (before version 3.2). ZZT 3.2 still loads it; a clean save writes the 3.2 layout.'
    case 'protected':
      return "This world was protected from ZZT's own editor. You can edit it here; the protection stays unless you remove it in World settings."
    case 'readonly':
      return `${name} is open in another tab. It is read-only here.`
    case 'storageFull':
      return 'Browser storage is full — autosave paused. Save a .ZZT now.'
    case 'allowAccess':
      return `Allow access to ${n.message || 'the file'} to save in place.`
    case 'storageMemory':
      return "This browser isn't letting the editor keep worlds (a private window?). Your work lasts only until this tab closes, so save .ZZT files."
  }
}

/** The command that opens Settings › Storage (shell's settings.open.<section>). */
export const STORAGE_SETTINGS_COMMAND = 'settings.open.storage'

/**
 * Banner / Home "Manage storage": Settings › Storage (stored worlds, sizes,
 * delete). Opens the dialog directly when the shell command isn't registered.
 */
export function openStorageSettings(run: (id: string) => boolean): void {
  if (run(STORAGE_SETTINGS_COMMAND)) return
  getState().view.openDialog({ id: 'settings', kind: 'settings', props: { section: 'storage' } })
}

const ICONS: Record<FileNotice['tone'], ReactNode> = {
  info: <InfoIcon />,
  warning: <WarningIcon />,
  block: <BlockerIcon />,
}

/** Where the banners go: centred in the canvas column, never over the docks or the Code panel (bb-10). */
export interface NoticesBox {
  /** Centre x of the column (viewport px). */
  readonly centre: number
  /** Room for the banners: the column width less a margin on each side. */
  readonly room: number
  /** Top (viewport px), or null to anchor at the bottom (the maximised Code panel fills the column; its tabs are at the top). */
  readonly top: number | null
  /** Bottom offset from the viewport bottom when anchored at the bottom. */
  readonly bottom: number
}

const NOTICE_MARGIN = 16

/** The banners' box for the centre well's rectangle (null: unknown, CSS centres on the window). */
export function noticesBox(rect: { left: number; top: number; width: number; bottom: number }, viewportHeight: number, codeMaximized: boolean): NoticesBox | null {
  if (!(rect.width > 0)) return null
  return {
    centre: Math.round(rect.left + rect.width / 2),
    room: Math.max(0, Math.round(rect.width - 2 * NOTICE_MARGIN)),
    top: codeMaximized ? null : Math.round(rect.top + 8),
    bottom: Math.max(0, Math.round(viewportHeight - rect.bottom + 8)),
  }
}

/** The centre well (board, world map, or the maximised Code panel): AppShell's [data-region] on the centre column. */
function findWell(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-region="board"], [data-region="code"]')
}

/** Measures the centre well and follows its size (docks, Code panel, window). */
function useNoticesBox(active: boolean): NoticesBox | null {
  const [box, setBox] = useState<NoticesBox | null>(null)
  // Re-measure when the layout around the well changes (docks, Code panel, centre view).
  const layout = useStore((s) => s.view.layout)
  const code = useStore((s) => (s.code.panelOpen ? (s.code.maximized ? 2 : 1) : 0))
  const centerMode = useStore((s) => s.view.centerMode)
  useLayoutEffect(() => {
    if (!active || typeof document === 'undefined' || typeof window === 'undefined') return
    let frame = 0
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (cb: () => void) => window.setTimeout(cb, 16)
    const caf = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : (id: number) => window.clearTimeout(id)
    const measure = (): void => {
      const well = findWell()
      const next = well ? noticesBox(well.getBoundingClientRect(), window.innerHeight, well.getAttribute('data-region') === 'code') : null
      setBox((prev) =>
        prev && next && prev.centre === next.centre && prev.room === next.room && prev.top === next.top && prev.bottom === next.bottom ? prev : next,
      )
    }
    const schedule = (): void => {
      if (frame) return
      frame = raf(() => {
        frame = 0
        measure()
      })
    }
    measure()
    // Dock slide transitions: measure again once they are done.
    schedule()
    const well = findWell()
    const ro = typeof ResizeObserver !== 'undefined' && well ? new ResizeObserver(schedule) : null
    if (ro && well) ro.observe(well)
    window.addEventListener('resize', schedule)
    return () => {
      if (frame) caf(frame)
      ro?.disconnect()
      window.removeEventListener('resize', schedule)
    }
  }, [active, layout, code, centerMode])
  return active ? box : null
}

function boxStyle(box: NoticesBox | null): CSSProperties | undefined {
  if (!box) return undefined
  const vars: Record<string, string> = {
    '--notices-centre': `${box.centre}px`,
    '--notices-room': `${box.room}px`,
  }
  if (box.top === null) vars['--notices-bottom'] = `${box.bottom}px`
  else vars['--notices-top'] = `${box.top}px`
  return vars as CSSProperties
}

export function FileNotices() {
  const notices = useStoreShallow((s) => s.files.notices.filter((n) => n.kind !== 'storageMemory'))
  const onEditor = useStore((s) => s.view.screen === 'editor')
  const worldName = useStore((s) => bstrToUnicode(s.doc.world.info.name))
  const run = useRunCommand()
  const box = useNoticesBox(onEditor && notices.length > 0)
  if (!onEditor || notices.length === 0) return null

  const act = (n: FileNotice): ReactNode => {
    const files = () => getState().files
    switch (n.action) {
      case 'review':
        return (
          <Button size="sm" onClick={() => getState().view.openDrawer('problems')}>
            Review
          </Button>
        )
      case 'takeLock':
        return (
          <Button size="sm" variant="primary" onClick={() => void files().takeLock()}>
            Edit here instead
          </Button>
        )
      case 'save':
        return (
          <>
            <Button size="sm" variant="primary" onClick={() => run('file.save')}>
              Save
            </Button>
            {/* Settings › Storage lists the stored worlds with their sizes (ba-1: never Home, which leaves this world). */}
            <Button size="sm" onClick={() => openStorageSettings(run)}>
              Manage storage
            </Button>
          </>
        )
      case 'allowAccess':
        return (
          <Button size="sm" variant="primary" onClick={() => void files().allowAccess()}>
            Allow
          </Button>
        )
      default:
        return null
    }
  }

  return (
    <div className={styles.notices} data-testid="FileNotices" data-anchor={box?.top === null ? 'bottom' : undefined} style={boxStyle(box)}>
      {notices.map((n) => (
        <div key={n.id} className={[styles.notice, styles[n.tone]].join(' ')} role={n.tone === 'block' ? 'alert' : 'status'}>
          {ICONS[n.tone]}
          <span className={styles.noticeText}>{noticeText(n, worldName)}</span>
          <span className={styles.noticeActions}>
            {act(n)}
            {n.kind !== 'readonly' && n.kind !== 'storageFull' && (
              <IconButton icon={<CloseIcon />} label="Dismiss" size="sm" onClick={() => getState().files.dismissNotice(n.id)} />
            )}
          </span>
        </div>
      ))}
    </div>
  )
}
