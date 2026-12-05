/**
 * WP8-local modal messages (driven by `files.prompt`): unreadable files
 * (§19 "This doesn't look like a ZZT world", Super ZZT), boards cut short
 * ("[Open readable boards] [Cancel]"), Close world and Delete from this
 * browser confirmations. Built on the WP0b Dialog / ConfirmDialog.
 */

import { Button, ConfirmDialog, Dialog } from '../primitives'
import { OctagonAlertIcon } from '../icons'
import { getState, useStore } from '../../state/store'
import type { FilesPrompt } from '../../state/slices/files'
import styles from './files.module.css'

function bytes(n: number | null): string {
  return n === null ? '?' : `${n.toLocaleString('en-US')} B`
}

export function truncatedTitle(p: Extract<FilesPrompt, { kind: 'truncated' }>): string {
  if (p.boards.length === 1) {
    const b = p.boards[0]
    return b.expected !== null ? `Board ${b.index} is cut short (expected ${bytes(b.expected)}, found ${bytes(b.found)}).` : `Board ${b.index} is cut short.`
  }
  return `${p.boards.length} boards are cut short.`
}

export function FilesPromptHost() {
  const prompt = useStore((s) => s.files.prompt)
  if (!prompt) return null
  const close = () => getState().files.closePrompt()

  switch (prompt.kind) {
    case 'error':
      return (
        <Dialog
          open
          role="alertdialog"
          icon={<OctagonAlertIcon />}
          title={prompt.title}
          onClose={close}
          width={480}
          footer={
            <>
              <Button onClick={close}>Close</Button>
              {prompt.retry === 'open' && (
                <Button
                  variant="primary"
                  onClick={() => {
                    close()
                    void getState().files.openPicker()
                  }}
                >
                  Choose another file
                </Button>
              )}
            </>
          }
        >
          <p className={styles.prose}>{prompt.message}</p>
          {prompt.detail && (
            <details className={styles.detail}>
              <summary>Details</summary>
              <p>{prompt.detail}</p>
            </details>
          )}
        </Dialog>
      )
    case 'truncated':
      return (
        <Dialog
          open
          role="alertdialog"
          title={truncatedTitle(prompt)}
          onClose={close}
          width={520}
          footer={
            <>
              <Button onClick={close}>Cancel</Button>
              <Button variant="primary" onClick={() => getState().files.confirmTruncatedOpen()}>
                Open readable boards
              </Button>
            </>
          }
        >
          <p className={styles.prose}>
            {prompt.fileName} ends before all of its boards. The readable boards open normally. The cut-short {prompt.boards.length === 1 ? 'board is' : 'boards are'} kept
            exactly as {prompt.boards.length === 1 ? 'it is' : 'they are'} (shown hatched, can't be edited), so saving never loses {prompt.boards.length === 1 ? 'its' : 'their'} bytes.
          </p>
          {prompt.boards.length > 1 && (
            <ul className={styles.boardList}>
              {prompt.boards.map((b) => (
                <li key={b.index}>
                  Board {b.index}
                  {b.title ? ` '${b.title}'` : ''}
                  {b.expected !== null ? `: expected ${bytes(b.expected)}, found ${bytes(b.found)}` : ''}
                </li>
              ))}
            </ul>
          )}
        </Dialog>
      )
    case 'close':
      return (
        <ConfirmDialog
          open
          title={`Close ${prompt.name || 'this world'}?`}
          message="It stays in Recent worlds: your work is autosaved in this browser. Save writes the .ZZT file."
          confirmLabel="Close world"
          onConfirm={() => void getState().files.closeWorld()}
          onCancel={close}
        />
      )
    case 'delete':
      return (
        <ConfirmDialog
          open
          tone="danger"
          title={`Delete ${prompt.name} from this browser?`}
          message="Deletes the copy stored in this browser, with its version history. Files on disk are untouched."
          confirmLabel="Delete"
          onConfirm={() => void getState().files.deleteRecent(prompt.id)}
          onCancel={close}
        />
      )
  }
}
