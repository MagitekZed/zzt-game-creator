/**
 * DialogHost (BUILD-PLAN §6): renders `view.dialogs` by kind, topmost last.
 * Every dialog component takes `{ dialog, onClose }` (onClose =
 * view.closeDialog(dialog.id)). `confirm` uses WP0b's ConfirmDialog through
 * an adapter reading `dialog.props`:
 *
 *   view.openDialog({ kind: 'confirm', props: {
 *     title, message?, confirmLabel?, cancelLabel?, tone?: 'default' | 'danger',
 *     onConfirm?: () => void, onCancel?: () => void,
 *     confirmCommand?: string, confirmArgs?: unknown } })
 *
 * Kinds without a component here (e.g. WP6's RenameDialog) are rendered by
 * their owners.
 *
 * Every kind except `confirm` is its own lazy chunk (r4-2): none is needed
 * for the first paint. They load from their leaf modules (never a package
 * barrel, which would pull them back into the entry) inside a Suspense with
 * a small "Loading…" card. A chunk that fails to load (a new deploy, or
 * offline) closes the dialog with the Reload toast (r4-1). jsdom tests that
 * open a dialog through DialogHost wait for it with findBy*.
 */

import { lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { useCommandRegistry } from '../../state/commands'
import { appStore, useStore } from '../../state/store'
import type { DialogState } from '../../state/types'
import { ConfirmDialog } from '../primitives'
import { isChunkLoadError, showChunkErrorToast } from './chunkErrors'
import { RegionBoundary } from './RegionBoundary'
import styles from './DialogHost.module.css'

export interface DialogComponentProps {
  readonly dialog: DialogState
  readonly onClose: () => void
}

type DialogComponent = ComponentType<DialogComponentProps>

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined
}

/** `confirm` → WP0b ConfirmDialog. */
export function ConfirmDialogAdapter({ dialog, onClose }: DialogComponentProps) {
  const registry = useCommandRegistry()
  const p = dialog.props ?? {}
  const onConfirm = typeof p.onConfirm === 'function' ? (p.onConfirm as () => void) : undefined
  const onCancel = typeof p.onCancel === 'function' ? (p.onCancel as () => void) : undefined
  const command = str(p.confirmCommand)
  return (
    <ConfirmDialog
      open
      title={(p.title as ReactNode) ?? 'Are you sure?'}
      message={(p.message as ReactNode) ?? undefined}
      confirmLabel={str(p.confirmLabel)}
      cancelLabel={str(p.cancelLabel)}
      tone={p.tone === 'danger' ? 'danger' : 'default'}
      onConfirm={() => {
        onClose()
        onConfirm?.()
        if (command) registry.run(command, { source: 'button', ...(p.confirmArgs !== undefined ? { args: p.confirmArgs } : {}) })
      }}
      onCancel={() => {
        onClose()
        onCancel?.()
      }}
    />
  )
}

/** A dialog component loaded on first use from its leaf module. */
function lazyDialog(load: () => Promise<ComponentType<never>>): DialogComponent {
  return lazy(() => load().then((C) => ({ default: C as DialogComponent })))
}

const SettingsDialog = lazyDialog(() => import('./SettingsDialog').then((m) => m.SettingsDialog))
const ShortcutSheet = lazyDialog(() => import('./ShortcutSheet').then((m) => m.ShortcutSheet))
const WorldSettingsDialog = lazyDialog(() => import('../boards/WorldSettingsDialog').then((m) => m.WorldSettingsDialog))
const loadBoardDialogs = () => import('../boards/BoardDialogs')
const DeleteBoardDialog = lazyDialog(() => loadBoardDialogs().then((m) => m.DeleteBoardDialog))
const ClearBoardDialog = lazyDialog(() => loadBoardDialogs().then((m) => m.ClearBoardDialog))
const TransferDialog = lazyDialog(() => loadBoardDialogs().then((m) => m.TransferDialog))
const BrdImportDialog = lazyDialog(() => loadBoardDialogs().then((m) => m.BrdImportDialog))
const NewWorldDialog = lazyDialog(() => import('../files/NewWorldDialog').then((m) => m.NewWorldDialog))
const SaveAsDialog = lazyDialog(() => import('../files/SaveAsDialog').then((m) => m.SaveAsDialog))
const SavDialog = lazyDialog(() => import('../files/SavDialog').then((m) => m.SavDialog))
const VersionHistoryDialog = lazyDialog(() => import('../files/VersionHistoryDialog').then((m) => m.VersionHistoryDialog))
const ExportGateDialog = lazyDialog(() => import('../validation/ExportGateDialog').then((m) => m.ExportGateDialog))
const PlayWithDialog = lazyDialog(() => import('../playtest/PlayWithDialog').then((m) => m.PlayWithDialog))
const WelcomeSheet = lazyDialog(() => import('../help/onboarding/WelcomeSheet').then((m) => m.WelcomeSheet))

/** Kind → component (BUILD-PLAN §6 "Dialogs"); every kind but `confirm` is a lazy chunk (r4-2). */
export const DIALOG_COMPONENTS: Readonly<Record<string, DialogComponent>> = {
  confirm: ConfirmDialogAdapter,
  settings: SettingsDialog,
  shortcutSheet: ShortcutSheet,
  worldSettings: WorldSettingsDialog,
  deleteBoard: DeleteBoardDialog,
  clearBoard: ClearBoardDialog,
  transfer: TransferDialog,
  brdImport: BrdImportDialog,
  newWorld: NewWorldDialog,
  saveAs: SaveAsDialog,
  sav: SavDialog,
  versionHistory: VersionHistoryDialog,
  exportGate: ExportGateDialog,
  playWith: PlayWithDialog,
  welcome: WelcomeSheet,
}

/** Shown while a dialog's chunk downloads (usually a few ms; long only on a slow network). */
function DialogLoading() {
  return (
    <div className={styles.loading} role="status" aria-busy="true" data-testid="DialogLoading">
      Loading…
    </div>
  )
}

export function DialogHost() {
  const dialogs = useStore((s) => s.view.dialogs)
  return (
    <>
      {dialogs.map((d) => {
        const C = DIALOG_COMPONENTS[d.kind]
        if (!C) return null
        const close = () => appStore.getState().view.closeDialog(d.id)
        return (
          <RegionBoundary
            key={d.id}
            name="This dialog"
            compact
            onError={(error) => {
              // Never leave an invisible modal behind (it would keep the keyboard in dialog scope).
              close()
              if (isChunkLoadError(error)) showChunkErrorToast(appStore)
              else appStore.getState().view.toast({ kind: 'error', message: 'That dialog hit a problem and was closed. Your world is safe.' })
            }}
          >
            <Suspense fallback={<DialogLoading />}>
              <C dialog={d} onClose={close} />
            </Suspense>
          </RegionBoundary>
        )
      })}
    </>
  )
}
