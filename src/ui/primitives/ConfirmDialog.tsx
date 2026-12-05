import { useRef, type ReactNode } from 'react'
import { Button } from './Button'
import { Dialog } from './Dialog'

export interface ConfirmDialogProps {
  open: boolean
  title: ReactNode
  /** The consequence, in plain words (e.g. "Deletes the copy stored in this browser."). */
  message?: ReactNode
  /** Extra content under the message (e.g. a checkbox). */
  children?: ReactNode
  /** Verb naming the action ("Delete board"). Default "Confirm". */
  confirmLabel?: string
  cancelLabel?: string
  /** 'danger' uses the destructive button and focuses Cancel first. */
  tone?: 'default' | 'danger'
  onConfirm: () => void
  /** Cancel button, Escape and the × button. */
  onCancel: () => void
  confirmDisabled?: boolean
  confirmDisabledReason?: string
  /** Shows a spinner on the confirm button. */
  busy?: boolean
  icon?: ReactNode
  /** Default 440. */
  width?: number | string
}

/**
 * Yes/no confirmation (role="alertdialog"). Escape and × cancel; the scrim
 * does not dismiss it. Danger confirmations focus Cancel first so Enter
 * never destroys data by accident.
 */
export function ConfirmDialog({
  open,
  title,
  message,
  children,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'default',
  onConfirm,
  onCancel,
  confirmDisabled,
  confirmDisabledReason,
  busy,
  icon,
  width = 440,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement | null>(null)
  const confirmRef = useRef<HTMLButtonElement | null>(null)
  return (
    <Dialog
      open={open}
      role="alertdialog"
      title={title}
      description={message}
      icon={icon}
      width={width}
      closeOnScrim={false}
      initialFocus={tone === 'danger' ? cancelRef : confirmRef}
      onClose={() => onCancel()}
      padded={children !== undefined}
      footer={
        <>
          <Button ref={cancelRef} size="lg" variant="secondary" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            ref={confirmRef}
            size="lg"
            variant={tone === 'danger' ? 'danger' : 'primary'}
            disabled={confirmDisabled}
            disabledReason={confirmDisabledReason}
            loading={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  )
}
