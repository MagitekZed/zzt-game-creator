/**
 * New world (UI-SPEC §15.2; dialog 520 w; Ctrl+Alt+N, ZZT N, KevEdit n):
 * world name (= file stem), starting point cards with thumbnails, "Write
 * the world name on the title screen". Create opens board 1 at Fit with
 * Pencil + Solid wall in yellow; the current world stays in Recent worlds
 * (autosaved), so there is no confirmation.
 */

import { useMemo, useRef, useState } from 'react'
import { Button, Dialog } from '../primitives'
import type { DialogState } from '../../state/types'
import { getState, useStore } from '../../state/store'
import { selectIsExpert } from '../../state/selectors'
import { checkWorldName, filterNameInput } from '../../state/persistence/naming'
import { buildNewWorld } from '../../state/persistence/templates'
import type { StartingPoint } from '../../state/persistence/templates'
import { startBoardThumb } from '../../state/persistence/repository'
import { WorldNameField } from './WorldNameField'
import { WorldThumb } from './WorldThumb'
import styles from './dialogs.module.css'

export interface FilesDialogProps {
  readonly dialog: DialogState
  readonly onClose: () => void
}

interface StartOption {
  readonly value: StartingPoint
  readonly title: string
  readonly text: string
  readonly expert?: boolean
}

const START_OPTIONS: readonly StartOption[] = [
  { value: 'titleAndBoard', title: 'Title screen + first board', text: 'Play starts on board 1' },
  { value: 'starter', title: 'Starter adventure', text: '3 linked rooms, key, door, lion, a talking object' },
  { value: 'blank', title: 'Blank', text: 'Title screen only', expert: true },
]

export function NewWorldDialog({ dialog, onClose }: FilesDialogProps) {
  const initial = typeof dialog.props?.name === 'string' ? filterNameInput(dialog.props.name).value : ''
  const [name, setName] = useState(initial)
  const [start, setStart] = useState<StartingPoint>('titleAndBoard')
  const [writeName, setWriteName] = useState(true)
  const expert = useStore(selectIsExpert)
  const worldOpen = useStore((s) => s.view.screen === 'editor' && s.files.currentKey !== null)
  const nameRef = useRef<HTMLInputElement | null>(null)
  const check = checkWorldName(name)
  const options = START_OPTIONS.filter((o) => !o.expert || expert)

  const thumbs = useMemo(() => {
    const preview = name || 'WORLD'
    const out: Partial<Record<StartingPoint, ReturnType<typeof startBoardThumb>>> = {}
    for (const o of START_OPTIONS) out[o.value] = startBoardThumb(buildNewWorld({ name: preview, start: o.value, writeNameOnTitle: writeName }))
    return out
  }, [name, writeName])

  const create = (): void => {
    if (!check.ok) return
    onClose()
    getState().files.newWorld({ name, start, writeNameOnTitle: writeName })
  }

  return (
    <Dialog
      open
      title="New world"
      description={worldOpen ? 'Your current world stays in Recent worlds; it is autosaved in this browser.' : undefined}
      width={520}
      onClose={onClose}
      initialFocus={nameRef}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="lg" disabled={!check.ok} disabledReason="Type a world name first" onClick={create}>
            Create world
          </Button>
        </>
      }
    >
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault()
          create()
        }}
      >
        <WorldNameField value={name} onChange={setName} inputRef={nameRef} error={name.length > 0 && !check.ok ? (check.error ?? null) : null} />
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Starting point</legend>
          <div className={styles.cards} role="radiogroup" aria-label="Starting point" data-scope="global">
            {options.map((o) => (
              <label key={o.value} className={styles.card}>
                <input type="radio" name="zgc-new-world-start" value={o.value} checked={start === o.value} onChange={() => setStart(o.value)} />
                <WorldThumb thumb={thumbs[o.value] ?? null} width={120} height={50} />
                <span className={styles.cardTitle}>{o.title}</span>
                <span>{o.text}</span>
                {o.expert && <span className={styles.cardBadge}>Expert</span>}
              </label>
            ))}
          </div>
        </fieldset>
        <label className={styles.check}>
          <input type="checkbox" checked={writeName} onChange={(e) => setWriteName(e.target.checked)} />
          Write the world name on the title screen
        </label>
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}
