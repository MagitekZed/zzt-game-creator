import { useEffect, useRef, useState } from 'react'
import { bstrToUnicode, unicodeToBstr } from '../../../core/cp437'
import { boardBudget } from '../../../core/validate'
import { appStore, useStore } from '../../../state/store'
import { selectIsEditLocked } from '../../../state/selectors'
import { Badge, Button, IconButton, Input, Meter, NumberField, Switch, cx } from '../../primitives'
import { EyeIcon, EyeOffIcon, LocateIcon } from '../../icons'
import { useRunCommand } from '../../input'
import { BoardThumb } from '../widgets/BoardThumb'
import { ProblemStrip } from '../tile/ProblemStrip'
import { Section } from '../tile/Sections'
import { boardLabel, fmtInt } from '../logic/format'
import { boardLevelProblems } from '../logic/diagnostics'
import { BOARD_TITLE_MAX, setBoardInfo, setBoardTitle } from '../logic/worldEdit'
import { applyBoard } from '../actions'
import { useBoardProblems, useFirstCommand, useIsExpert } from '../hooks'
import { ExitCompass } from './ExitCompass'
import shared from '../Inspector.module.css'
import styles from './board.module.css'

/** Compact byte count for the meter: '826', '14.9k'. */
export function fmtK(n: number): string {
  return n < 1000 ? String(n) : `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`
}

/** "1:05" */
export function mmss(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/** Title counter level (§10.3): warn above 42 characters, the 50-character field is the hard cap. */
export function titleLevel(len: number): 'ok' | 'warn' | 'block' {
  return len > BOARD_TITLE_MAX ? 'block' : len > 42 ? 'warn' : 'ok'
}

export interface BoardInfoPanelProps {
  /** Board to show; default the current board. */
  boardIndex?: number
}

/**
 * Board tab (UI-SPEC §10.3): title, shooting, darkness, re-enter when
 * zapped, time limit, exits (ExitCompass), leftover message, player start,
 * size meters and board actions, each with plain-language notes.
 */
export function BoardInfoPanel({ boardIndex: explicit }: BoardInfoPanelProps) {
  const current = useStore((s) => s.editor.boardIndex)
  const boardIndex = explicit ?? current
  const board = useStore((s) => s.doc.world.boards[boardIndex])
  const startBoard = useStore((s) => s.doc.world.info.currentBoard)
  const darkPreview = useStore((s) => s.view.overlays.darkPreview)
  const thresholds = useStore((s) => s.prefs.meterThresholds)
  const expert = useIsExpert()
  const problems = useBoardProblems(boardIndex)
  const locked = useStore(selectIsEditLocked)
  const run = useRunCommand()
  const duplicateId = useFirstCommand(['board.duplicate'])
  const exportId = useFirstCommand(['board.export', 'file.exportBrd'])
  const importId = useFirstCommand(['board.import', 'file.importBrd'])
  const clearId = useFirstCommand(['board.clear'])
  const deleteId = useFirstCommand(['board.delete'])
  const lastShots = useRef(255)
  const [draft, setDraft] = useState<string | null>(null)
  const [unmappable, setUnmappable] = useState<string[]>([])

  useEffect(() => {
    setDraft(null)
    setUnmappable([])
  }, [boardIndex])

  if (!board) return null
  const info = board.info
  if (info.maxShots > 0) lastShots.current = info.maxShots
  // Opaque board (parse error, banner below) or a read-only tab (§15.3 Multi-tab).
  const opaque = board.parseError !== undefined
  const readOnly = opaque || locked
  const titleText = draft ?? bstrToUnicode(board.title)
  const tLevel = titleLevel(board.title.length)
  const budget = boardBudget(board, { boardSizeWarnBytes: thresholds.bytes, statCountWarn: thresholds.stats })
  const set = (label: string, patch: Parameters<typeof setBoardInfo>[1], key?: string) =>
    applyBoard(label, boardIndex, (b) => setBoardInfo(b, patch), key ? { coalesceKey: `board:${boardIndex}:${key}` } : {})
  const boardProblems = boardLevelProblems(problems)
  const isCurrent = boardIndex === current

  return (
    <div className={shared.panel}>
      <div className={styles.head}>
        <BoardThumb boardIndex={boardIndex} width={48} height={35} />
        <div className={styles.headText}>
          <h2 className={styles.headTitle}>{boardLabel(board, boardIndex)}</h2>
          <div className={`${shared.row} ${shared.wrap}`}>
            {boardIndex === 0 && <Badge tone="neutral">TITLE</Badge>}
            {boardIndex === startBoard && <Badge tone="accent">START</Badge>}
            {info.isDark !== 0 && <Badge tone="info">DARK</Badge>}
          </div>
        </div>
      </div>
      {opaque && (
        <div className={`${shared.banner} ${shared.banner_info}`} role="note">
          <span className={shared.bannerText}>This board could not be decoded and is read-only; it is saved back byte for byte.</span>
        </div>
      )}
      <ProblemStrip problems={boardProblems} disabled={readOnly} />
      <fieldset className={shared.fieldset} disabled={readOnly}>
        <Section title="Board">
          <Input
            label="Title"
            value={titleText}
            maxLength={BOARD_TITLE_MAX}
            disabled={readOnly}
            trailing={
              <span className={cx(styles.counter, tLevel === 'warn' && styles.counterWarn, tLevel === 'block' && styles.counterBlock)} aria-label={`${board.title.length} of ${BOARD_TITLE_MAX} characters`}>
                {board.title.length} / {BOARD_TITLE_MAX}
              </span>
            }
            hint={
              unmappable.length > 0
                ? `ZZT cannot show ${unmappable.join(' ')}; stored as ?.`
                : board.title === ''
                  ? 'Untitled. Only editors show titles; players never see them.'
                  : tLevel === 'warn'
                    ? "ZZT's editor allowed 34; long titles are cut in some lists."
                    : 'Only editors show this; players never see board titles.'
            }
            error={unmappable.length > 0 ? `ZZT cannot show ${unmappable.join(' ')}; stored as ?.` : undefined}
            onChange={(e) => {
              const v = e.target.value
              setDraft(v)
              const r = unicodeToBstr(v)
              setUnmappable(r.unmappable)
              applyBoard('Board title', boardIndex, (b) => setBoardTitle(b, r.value), { coalesceKey: `board:${boardIndex}:title` })
            }}
            onBlur={() => setDraft(null)}
          />
          <div className={shared.field}>
            <Switch
              checked={info.maxShots > 0}
              label="Player can shoot"
              disabled={readOnly}
              onChange={(on) => set(on ? 'Allow shooting' : 'No shooting', { maxShots: on ? lastShots.current || 255 : 0 })}
            />
            {info.maxShots > 0 && (
              <NumberField
                label="Bullets on screen at once"
                value={info.maxShots}
                min={1}
                max={255}
                stepper
                disabled={readOnly}
                hint={info.maxShots === 255 ? '255 (no limit)' : `At most ${info.maxShots} of the player's bullets fly at once.`}
                onChange={(v) => set(`Max shots ${v}`, { maxShots: v }, 'shots')}
              />
            )}
            {expert && (
              <NumberField label="MaxShots (raw)" value={info.maxShots} min={0} max={255} disabled={readOnly} onChange={(v) => set(`Max shots ${v}`, { maxShots: v }, 'shots')} />
            )}
          </div>
          <div className={shared.field}>
            <div className={shared.row}>
              <div className={shared.grow}>
                <Switch checked={info.isDark !== 0} label="Dark room" disabled={readOnly} onChange={(on) => set(on ? 'Dark room' : 'Lit room', { isDark: on ? 1 : 0 })} />
              </div>
              <IconButton
                size="sm"
                icon={darkPreview ? <EyeIcon size={14} /> : <EyeOffIcon size={14} />}
                label="Preview darkness on the board"
                shortcut="O D"
                pressed={darkPreview}
                onClick={() => appStore.getState().view.toggleOverlay('darkPreview')}
              />
            </div>
            <p className={shared.caption}>Players need a torch. Only the player, torches and passages show in the dark.</p>
            {boardIndex === 0 && info.isDark !== 0 && (
              <p className={`${shared.caption} ${shared.caption_warning}`}>Board 0 is the title screen: players see it dark behind ZZT's menu.</p>
            )}
          </div>
          <div className={shared.field}>
            <Switch
              checked={info.reenterWhenZapped !== 0}
              label="Return to entrance when hurt"
              disabled={readOnly}
              onChange={(on) => set(on ? 'Re-enter when zapped' : 'Stay when zapped', { reenterWhenZapped: on ? 1 : 0 })}
            />
            <p className={shared.caption}>When hurt, the player jumps back to where they entered this board.</p>
          </div>
          <div className={shared.field}>
            <NumberField
              label="Time limit"
              value={info.timeLimitSec}
              min={0}
              max={32767}
              stepper
              suffix="s"
              disabled={readOnly}
              hint={info.timeLimitSec === 0 ? '0 = none' : `${mmss(info.timeLimitSec)}`}
              onChange={(v) => set(`Time limit ${v} s`, { timeLimitSec: v }, 'time')}
            />
            {info.timeLimitSec > 0 && <p className={shared.caption}>At 10 s left ZZT warns. At 0 the player loses 10 health and the timer restarts.</p>}
          </div>
        </Section>

        <Section title="Exits">
          <ExitCompass boardIndex={boardIndex} disabled={readOnly} />
        </Section>

        {info.message !== '' && (
          <Section title="Leftover message">
            <p className={styles.message}>{bstrToUnicode(info.message)}</p>
            <div className={shared.row}>
              <p className={`${shared.caption} ${shared.grow}`}>Saved while a message was on screen; ZZT never shows it again.</p>
              <Button size="sm" variant="secondary" disabled={readOnly} onClick={() => set('Clear board message', { message: '' })}>
                Clear
              </Button>
            </div>
          </Section>
        )}

        <Section title="Player start">
          <div className={shared.row}>
            <span className={`${shared.value} ${shared.grow}`}>
              ({info.startPlayerX}, {info.startPlayerY})
            </span>
            <Button
              size="sm"
              variant="ghost"
              icon={<LocateIcon size={14} aria-hidden="true" />}
              onClick={() => appStore.getState().view.locate({ boardIndex, x: info.startPlayerX, y: info.startPlayerY, inspect: false })}
            >
              Locate
            </Button>
          </div>
          <p className={shared.caption}>Where the player re-appears when hurt with “Return to entrance” on; ZZT updates it each time the board is entered.</p>
        </Section>

        <Section title="Size">
          <div className={styles.meters}>
            <Meter
              label="Bytes"
              value={budget.bytes}
              max={budget.maxBytes}
              warnAt={budget.warnBytes}
              blockAt={budget.maxBytes + 1}
              display={`${fmtInt(budget.bytes)} / ${fmtInt(budget.maxBytes)}`}
              className={styles.wideMeter}
              valueText={`${fmtInt(budget.bytes)} of ${fmtInt(budget.maxBytes)} bytes`}
            />
            <Meter
              label="Stats"
              value={budget.stats - 1}
              max={budget.maxStats - 1}
              warnAt={budget.warnStats - 1}
              blockAt={budget.maxStats}
              display={`${budget.stats - 1} / ${budget.maxStats - 1} (+ player)`}
              className={styles.wideMeter}
              valueText={`${budget.stats - 1} of ${budget.maxStats - 1} active tiles, plus the player`}
            />
          </div>
          <p className={shared.caption}>
            {/* B-SIZE-1: WorldLoad reads any length (GAME.PAS); BoardClose copies the board into IoTmpBuf, array[0..19999] (GAMEVARS.PAS). */}
            A board must fit in 20,000 bytes: ZZT loads a bigger one, but overruns its 20,000-byte buffer the first time it leaves or saves that board, which usually crashes the game. A board holds 150 active tiles plus the player.
          </p>
        </Section>

        {isCurrent && (duplicateId || exportId || importId || clearId || deleteId) && (
          <Section title="Actions">
            <div className={styles.actions}>
              {duplicateId && (
                <Button size="sm" variant="secondary" onClick={() => run(duplicateId)}>
                  Duplicate
                </Button>
              )}
              {exportId && (
                <Button size="sm" variant="secondary" onClick={() => run(exportId)}>
                  Export .BRD
                </Button>
              )}
              {importId && (
                <Button size="sm" variant="secondary" disabled={readOnly} onClick={() => run(importId)}>
                  Import .BRD…
                </Button>
              )}
              {clearId && (
                <Button size="sm" variant="secondary" disabled={readOnly} onClick={() => run(clearId)}>
                  Clear board…
                </Button>
              )}
              {deleteId && (
                <Button size="sm" variant="danger" disabled={boardIndex === 0} disabledReason={boardIndex === 0 ? 'The title screen cannot be deleted.' : undefined} onClick={() => run(deleteId)}>
                  Delete board…
                </Button>
              )}
            </div>
          </Section>
        )}
      </fieldset>
    </div>
  )
}
