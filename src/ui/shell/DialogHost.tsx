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
 */

import type { ComponentType, ReactNode } from 'react'
import { useCommandRegistry } from '../../state/commands'
import { appStore, useStore } from '../../state/store'
import type { DialogState } from '../../state/types'
import { ClearBoardDialog, BrdImportDialog, DeleteBoardDialog, TransferDialog } from '../boards/BoardDialogs'
import { WorldSettingsDialog } from '../boards/WorldSettingsDialog'
import { NewWorldDialog, SavDialog, SaveAsDialog, VersionHistoryDialog } from '../files'
import { WelcomeSheet } from '../help/onboarding/WelcomeSheet'
import { PlayWithDialog } from '../playtest/PlayWithDialog'
import { ExportGateDialog } from '../validation'
import { ConfirmDialog } from '../primitives'
import { RegionBoundary } from './RegionBoundary'
import { SettingsDialog } from './SettingsDialog'
import { ShortcutSheet } from './ShortcutSheet'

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

/** Kind → component (BUILD-PLAN §6 "Dialogs"). */
export const DIALOG_COMPONENTS: Readonly<Record<string, DialogComponent>> = {
  confirm: ConfirmDialogAdapter,
  settings: SettingsDialog as DialogComponent,
  shortcutSheet: ShortcutSheet as DialogComponent,
  worldSettings: WorldSettingsDialog as DialogComponent,
  deleteBoard: DeleteBoardDialog as DialogComponent,
  clearBoard: ClearBoardDialog as DialogComponent,
  transfer: TransferDialog as DialogComponent,
  brdImport: BrdImportDialog as DialogComponent,
  newWorld: NewWorldDialog as DialogComponent,
  saveAs: SaveAsDialog as DialogComponent,
  sav: SavDialog as DialogComponent,
  versionHistory: VersionHistoryDialog as DialogComponent,
  exportGate: ExportGateDialog as DialogComponent,
  playWith: PlayWithDialog as DialogComponent,
  welcome: WelcomeSheet as DialogComponent,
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
            onError={() => {
              // Never leave an invisible modal behind (it would keep the keyboard in dialog scope).
              close()
              appStore.getState().view.toast({ kind: 'error', message: 'That dialog hit a problem and was closed. Your world is safe.' })
            }}
          >
            <C dialog={d} onClose={close} />
          </RegionBoundary>
        )
      })}
    </>
  )
}
