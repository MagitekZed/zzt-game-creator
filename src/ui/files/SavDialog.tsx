/**
 * Opening a .SAV (UI-SPEC §15.3): "This is a saved game, not a world…
 * Open a copy as a world?" [Open as world] asks for a name, clears IsSave and
 * offers the tidy-ups S-POS-2 (the message-timer stat a save can contain)
 * and S-CODE-4 (programs saved mid-run), via core applyFix.
 *
 * dialog.props: { world: World, issues: FormatIssue[], fileName: string }
 */

import { useMemo, useRef, useState } from 'react'
import type { World } from '../../core/model'
import { Button, Dialog } from '../primitives'
import { getState } from '../../state/store'
import { checkWorldName, sanitizeStem } from '../../state/persistence/naming'
import { savTidyCount } from '../../state/slices/files'
import { WorldNameField } from './WorldNameField'
import type { FilesDialogProps } from './NewWorldDialog'
import styles from './dialogs.module.css'

function isWorld(v: unknown): v is World {
  return typeof v === 'object' && v !== null && Array.isArray((v as World).boards) && typeof (v as World).info === 'object'
}

export function SavDialog({ dialog, onClose }: FilesDialogProps) {
  const world = isWorld(dialog.props?.world) ? dialog.props.world : null
  const fileName = typeof dialog.props?.fileName === 'string' ? dialog.props.fileName : 'the saved game'
  const [name, setName] = useState(() => sanitizeStem(fileName.replace(/\.[^.]*$/, ''), 'SAVED'))
  const [tidy, setTidy] = useState(true)
  const nameRef = useRef<HTMLInputElement | null>(null)
  const check = checkWorldName(name)
  const tidyCount = useMemo(() => (world ? savTidyCount(world) : 0), [world])

  const open = (): void => {
    if (!world || !check.ok) return
    onClose()
    getState().files.openSavAsWorld(world, name, { tidyUps: tidy })
  }

  return (
    <Dialog
      open
      title="This is a saved game, not a world"
      description={`${fileName} contains a game in progress (player position, bullets in flight, inventory). Open a copy as a world?`}
      width={480}
      onClose={onClose}
      initialFocus={nameRef}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="lg" disabled={!world || !check.ok} disabledReason="Type a world name first" onClick={open}>
            Open as world
          </Button>
        </>
      }
    >
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault()
          open()
        }}
      >
        <WorldNameField value={name} onChange={setName} inputRef={nameRef} label="Name for the copy" error={name.length > 0 && !check.ok ? (check.error ?? null) : null} />
        <div>
          <label className={styles.check}>
            <input type="checkbox" checked={tidy} onChange={(e) => setTidy(e.target.checked)} disabled={tidyCount === 0} />
            Tidy it up for editing{tidyCount > 0 ? ` (${tidyCount})` : ''}
          </label>
          <p className={styles.checkHint}>
            {tidyCount > 0
              ? 'Removes the leftover message timer a save can contain and makes objects start their programs from the top, as in a fresh world.'
              : 'Nothing to tidy: no leftover message timer, and every object starts its program from the top.'}
          </p>
        </div>
        <p className={styles.note}>The saved game file is not changed. Saving writes a new world file named after the copy.</p>
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}
