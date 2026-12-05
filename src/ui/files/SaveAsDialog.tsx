/**
 * Save as / Export as (Ctrl+Shift+S) and Export clean copy (UI-SPEC §15.4;
 * dialog 480 w): name field, mode Preserve / Clean, destination "Choose
 * location…" (File System Access) or Download. A name chosen in the OS
 * dialog that ZZT can't load is not written: "ZZT can't load 'My
 * Castle.zzt'. Names must be 1–8 letters, digits or '-'. [Choose again]".
 *
 * dialog.props: { purpose?: 'saveAs' | 'exportClean', reason?: string }
 */

import { useRef, useState } from 'react'
import type { SaveMode } from '../../core/format'
import { bstrToUnicode } from '../../core/cp437'
import { Button, Dialog, Segmented } from '../primitives'
import { DownloadIcon, SaveIcon } from '../icons'
import { getState, useStore } from '../../state/store'
import { checkWorldName, filterNameInput } from '../../state/persistence/naming'
import { supportsFileSystemAccess } from '../../state/persistence/fileAccess'
import type { SaveOutcome } from '../../state/slices/files'
import { WorldNameField } from './WorldNameField'
import type { FilesDialogProps } from './NewWorldDialog'
import styles from './dialogs.module.css'

export function invalidFileNameMessage(fileName: string): string {
  return `ZZT can't load '${fileName}'. Names must be 1–8 letters, digits or '-'.`
}

export function SaveAsDialog({ dialog, onClose }: FilesDialogProps) {
  const purpose = dialog.props?.purpose === 'exportClean' ? 'exportClean' : 'saveAs'
  const reason = typeof dialog.props?.reason === 'string' ? dialog.props.reason : null
  const worldName = useStore((s) => bstrToUnicode(s.doc.world.info.name))
  const currentMode = useStore((s) => s.files.saveMode)
  const [name, setName] = useState(() => filterNameInput(worldName).value)
  const [mode, setMode] = useState<SaveMode>(purpose === 'exportClean' ? 'clean' : currentMode)
  const fsAccess = supportsFileSystemAccess()
  const [destination, setDestination] = useState<'picker' | 'download'>(fsAccess ? 'picker' : 'download')
  const [error, setError] = useState<string | null>(null)
  const [invalidFile, setInvalidFile] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const nameRef = useRef<HTMLInputElement | null>(null)
  const check = checkWorldName(name)

  const submit = async (): Promise<void> => {
    if (!check.ok || busy) return
    setBusy(true)
    setError(null)
    setInvalidFile(null)
    let r: SaveOutcome
    try {
      const files = getState().files
      r = purpose === 'exportClean' ? await files.exportClean({ name, destination }) : await files.saveAs({ name, mode, destination })
    } finally {
      setBusy(false)
    }
    if (r.status === 'saved' || r.status === 'blocked') onClose()
    else if (r.status === 'invalidName') setInvalidFile(r.fileName ?? '')
    else if (r.status === 'failed' && r.message && r.message !== 'permission') setError(r.message)
  }

  const title = purpose === 'exportClean' ? 'Export clean copy' : 'Save as'
  const primary =
    destination === 'download'
      ? purpose === 'exportClean'
        ? 'Download clean copy'
        : 'Download .ZZT'
      : purpose === 'exportClean'
        ? 'Export…'
        : 'Save…'

  return (
    <Dialog
      open
      title={title}
      description={
        purpose === 'exportClean'
          ? 'Writes a separate, canonical file with every tidy-up applied. Your world and its file stay as they are.'
          : (reason ?? 'ZZT loads worlds by file name, so the file is named after the world.')
      }
      width={480}
      onClose={onClose}
      initialFocus={nameRef}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            size="lg"
            icon={destination === 'download' ? <DownloadIcon /> : <SaveIcon />}
            disabled={!check.ok}
            disabledReason="Type a world name first"
            loading={busy}
            onClick={() => void submit()}
          >
            {primary}
          </Button>
        </>
      }
    >
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <WorldNameField
          value={name}
          onChange={(v) => {
            setName(v)
            setInvalidFile(null)
          }}
          inputRef={nameRef}
          label={purpose === 'exportClean' ? 'File name' : 'World name'}
          error={name.length > 0 && !check.ok ? (check.error ?? null) : null}
        />
        {purpose === 'saveAs' ? (
          <div className={styles.fieldset} role="group" aria-labelledby="zgc-saveas-mode">
            <span id="zgc-saveas-mode" className={styles.legend}>
              Save mode
            </span>
            <Segmented<SaveMode>
              aria-labelledby="zgc-saveas-mode"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'preserve', label: 'Preserve', tooltip: 'Untouched bytes stay identical to the file you opened' },
                { value: 'clean', label: 'Clean', tooltip: 'Canonical ZZT 3.2 layout; applies tidy-ups' },
              ]}
            />
            <p className={styles.note}>
              {mode === 'preserve' ? 'Preserve: untouched bytes stay identical to the original file.' : 'Clean: the canonical ZZT 3.2 layout, with tidy-ups applied.'}
            </p>
          </div>
        ) : null}
        {fsAccess && (
          <div className={styles.fieldset} role="radiogroup" aria-labelledby="zgc-saveas-dest">
            <span id="zgc-saveas-dest" className={styles.legend}>
              Destination
            </span>
            <div className={styles.radioRow}>
              <label className={styles.check}>
                <input type="radio" name="zgc-saveas-dest" checked={destination === 'picker'} onChange={() => setDestination('picker')} />
                Choose location…
              </label>
              <label className={styles.check}>
                <input type="radio" name="zgc-saveas-dest" checked={destination === 'download'} onChange={() => setDestination('download')} />
                Download
              </label>
            </div>
          </div>
        )}
        {invalidFile !== null && (
          <div className={styles.error} role="alert">
            {invalidFileNameMessage(invalidFile)}{' '}
            <Button size="sm" onClick={() => void submit()}>
              Choose again
            </Button>
          </div>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}
