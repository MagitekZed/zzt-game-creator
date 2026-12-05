/**
 * ColourPicker (UI-SPEC §6.3): edits the choice colour; the brush colour is
 * re-derived by the editor slice with ZZT's rules (§6.1).
 *
 * - Header: COLOUR, the brush colour byte (`$4E`), its name, Swap and Matrix.
 * - Simple view (Basic default): seven 28×28 swatches for colours 9–15, each
 *   drawing the brush glyph as it would be placed ("Blue door" for doors).
 * - Full view (Expert default): FG 2×8, BG 1×8, Blink chip, recent colours.
 * - Controls the active ZZT rule ignores are dimmed to 40% with a hover
 *   explanation; fixed-colour elements show a lock.
 * - Hint line (what will be placed and why) and colour warnings (black key).
 */

import type { CSSProperties } from 'react'
import { appStore, useStore, useStoreShallow } from '../../state/store'
import { choiceFromByte, choiceToByte } from '../../state/slices/editor'
import type { Brush, ChoiceColour } from '../../state/types'
import { Glyph, IconButton, Tooltip, cx } from '../primitives'
import type { GlyphBlinkMode } from '../primitives'
import { GridIcon, LockIcon, TwoWayIcon, WarningIcon } from '../icons'
import { useRunCommand } from '../input'
import { elementLabel } from './catalog'
import type { ColourRule } from './colour'
import {
  colourHint,
  colourRule,
  colourWarning,
  derivedColourFor,
  describeAttr,
  hexByte,
  ignoredReason,
  simpleSwatchLabel,
  swatchLabel,
  swatchTooltip,
} from './colour'
import { brushGlyph, swatchGlyph } from './glyphs'
import { useBlinkMode, useFirstKey, useIsExpert, useRadioNav } from './hooks'
import { paletteStore, usePaletteStore } from './paletteStore'
import styles from './ColourPicker.module.css'

const SIMPLE_COLOURS = [9, 10, 11, 12, 13, 14, 15]
const FG_COLOURS = Array.from({ length: 16 }, (_, i) => i)
const BG_COLOURS = Array.from({ length: 8 }, (_, i) => i)

export function egaStyle(i: number): CSSProperties {
  return { background: `var(--ega-${i & 15})` }
}

/** Set the choice colour from a picker control (also recorded in the recent colours). */
export function pickChoice(c: ChoiceColour): void {
  appStore.getState().editor.setChoice(c)
  paletteStore.getState().pushRecentColour(choiceToByte(c))
}

export interface ColourPickerProps {
  /** Opens the colour matrix anchored at the Matrix button (default: request it from the matrix host). */
  onOpenMatrix?: (anchor: HTMLElement) => void
}

export function ColourPicker({ onOpenMatrix }: ColourPickerProps) {
  const { brush, choice, zzt } = useStoreShallow((s) => ({ brush: s.editor.brush, choice: s.editor.choice, zzt: s.editor.zztColours }))
  const expert = useIsExpert()
  const view = usePaletteStore((s) => s.colourView) ?? (expert ? 'full' : 'simple')
  const recent = usePaletteStore((s) => s.recentColours)
  const blink = useBlinkMode()
  const run = useRunCommand()
  const swapKey = useFirstKey('brush.swapColours')
  const matrixKey = useFirstKey('brush.colourMatrix')
  const blinkKey = useFirstKey('brush.toggleBlink')
  const dKey = useFirstKey('brush.toggleZztColours')
  const name = elementLabel(brush.element)
  const rule = colourRule(brush.element, zzt)
  const placed = brushGlyph(brush)
  const hint = colourHint(brush, zzt, name, dKey)
  const warning = colourWarning(brush)

  return (
    <div className={styles.picker}>
      <div className={styles.header}>
        <span className={styles.overline}>Colour</span>
        <span className={styles.hex} title={describeAttr(placed.attr)}>
          {hexByte(brush.colour)}
        </span>
        <span className={styles.srOnly}>{describeAttr(placed.attr)}</span>
        {rule.locked && (
          <Tooltip content={ignoredReason(rule, 'fg', name)}>
            <span className={styles.lock} aria-label="Colour fixed by ZZT" role="img" tabIndex={0}>
              <LockIcon size={14} />
            </span>
          </Tooltip>
        )}
        <button type="button" className={styles.link} onClick={() => paletteStore.getState().setColourView(view === 'simple' ? 'full' : 'simple')}>
          {view === 'simple' ? 'More colours ▸' : '◂ Simple'}
        </button>
        <span className={styles.spacer} />
        <IconButton icon={<TwoWayIcon />} label="Swap foreground and background" shortcut={swapKey || undefined} size="sm" onClick={() => run('brush.swapColours')} />
        <IconButton
          icon={<GridIcon />}
          label="Colour matrix"
          shortcut={matrixKey || undefined}
          size="sm"
          onClick={(e) => {
            if (onOpenMatrix) onOpenMatrix(e.currentTarget)
            else paletteStore.getState().requestMatrix('mouse', e.currentTarget)
          }}
        />
      </div>

      {view === 'simple' ? (
        <SimpleSwatches brush={brush} rule={rule} choice={choice} zzt={zzt} name={name} blink={blink} />
      ) : (
        <FullSwatches rule={rule} choice={choice} name={name} recent={recent} blinkKey={blinkKey} />
      )}

      <p className={styles.hint} data-testid="colour-hint">
        {hint}
      </p>
      {warning && (
        <p className={styles.warning} role="note">
          <WarningIcon size={14} aria-hidden="true" /> {warning}
        </p>
      )}
    </div>
  )
}

interface SimpleProps {
  brush: Brush
  rule: ColourRule
  choice: ChoiceColour
  zzt: boolean
  name: string
  blink: GlyphBlinkMode
}

function SimpleSwatches({ brush, rule, choice, zzt, name, blink }: SimpleProps) {
  const nav = useRadioNav(SIMPLE_COLOURS.length, SIMPLE_COLOURS.length, (i) => pickChoice({ fg: SIMPLE_COLOURS[i], bg: 0, blink: false }))
  const ignored = rule.fg === 'ignored'
  const selectedIndex = SIMPLE_COLOURS.indexOf(choice.fg)
  return (
    <div
      role="radiogroup"
      aria-label="Colour"
      data-scope="global"
      className={cx(styles.simple, ignored && styles.dim)}
      title={ignored ? ignoredReason(rule, 'fg', name) : undefined}
    >
      {SIMPLE_COLOURS.map((fg, i) => {
        const c = { fg, bg: 0, blink: false }
        const d = derivedColourFor(brush, c, zzt)
        const g = swatchGlyph(brush, d.element, d.colour)
        const label = simpleSwatchLabel(brush.element, fg, zzt, name)
        const checked = choice.fg === fg
        return (
          <Tooltip key={fg} content={label} describe={false}>
            <button
              ref={nav.ref(i)}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={label}
              tabIndex={checked || (selectedIndex < 0 && i === 0) ? 0 : -1}
              className={cx(styles.simpleSwatch, checked && styles.checked)}
              style={egaStyle((g.attr >> 4) & 7)}
              onClick={() => pickChoice(c)}
              onKeyDown={(e) => nav.onKeyDown(e, i)}
            >
              <Glyph char={g.char} attr={g.attr} scale={2} blink={blink} />
            </button>
          </Tooltip>
        )
      })}
    </div>
  )
}

interface FullProps {
  rule: ColourRule
  choice: ChoiceColour
  name: string
  recent: readonly number[]
  blinkKey: string
}

function FullSwatches({ rule, choice, name, recent, blinkKey }: FullProps) {
  const fgNav = useRadioNav(16, 8, (i) => pickChoice({ ...choice, fg: i }))
  const bgNav = useRadioNav(8, 8, (i) => pickChoice({ ...choice, bg: i }))
  const fgNote = rule.fg !== 'used' ? ignoredReason(rule, 'fg', name) : undefined
  const bgDim = rule.bg === 'ignored'
  const blinkDim = rule.blink === 'ignored'
  return (
    <div className={styles.full}>
      <div className={styles.rowLabel} aria-hidden="true">
        FG
      </div>
      <div role="radiogroup" aria-label="Foreground" data-scope="global" className={cx(styles.fgGrid, rule.fg === 'ignored' && styles.dim)} title={fgNote || undefined}>
        {FG_COLOURS.map((i) => {
          const checked = choice.fg === i
          return (
            <button
              key={i}
              ref={fgNav.ref(i)}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={swatchLabel('fg', i)}
              title={swatchTooltip(i)}
              tabIndex={checked ? 0 : -1}
              className={cx(styles.swatch, checked && styles.selected)}
              style={egaStyle(i)}
              onClick={() => pickChoice({ ...choice, fg: i })}
              onKeyDown={(e) => fgNav.onKeyDown(e, i)}
            >
              {checked && (
                <span className={styles.tag} aria-hidden="true">
                  F
                </span>
              )}
            </button>
          )
        })}
      </div>
      <div className={styles.rowLabel} aria-hidden="true">
        BG
      </div>
      <div className={styles.bgRow}>
        <div role="radiogroup" aria-label="Background" data-scope="global" className={cx(styles.bgGrid, bgDim && styles.dim)} title={bgDim ? ignoredReason(rule, 'bg', name) : undefined}>
          {BG_COLOURS.map((i) => {
            const checked = choice.bg === i
            return (
              <button
                key={i}
                ref={bgNav.ref(i)}
                type="button"
                role="radio"
                aria-checked={checked}
                aria-label={swatchLabel('bg', i)}
                title={swatchTooltip(i)}
                tabIndex={checked ? 0 : -1}
                className={cx(styles.swatch, checked && styles.selected)}
                style={egaStyle(i)}
                onClick={() => pickChoice({ ...choice, bg: i })}
                onKeyDown={(e) => bgNav.onKeyDown(e, i)}
              >
                {checked && (
                  <span className={styles.tag} aria-hidden="true">
                    B
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <Tooltip content={blinkDim ? ignoredReason(rule, 'blink', name) : 'Blink: the glyph flashes (colour bit 7)'} shortcut={blinkKey || undefined}>
          <button type="button" aria-pressed={choice.blink} className={cx(styles.chip, choice.blink && styles.chipOn, blinkDim && styles.dim)} onClick={() => pickChoice({ ...choice, blink: !choice.blink })}>
            Blink
          </button>
        </Tooltip>
      </div>
      {recent.length > 0 && (
        <>
          <div className={styles.rowLabel} aria-hidden="true">
            Recent
          </div>
          <div className={styles.recent} role="group" aria-label="Recent colours">
            {recent.map((a) => (
              <button
                key={a}
                type="button"
                className={styles.recentSwatch}
                style={egaStyle((a >> 4) & 7)}
                aria-label={`${hexByte(a)}, ${describeAttr(a)}`}
                title={`${hexByte(a)} · ${describeAttr(a)}`}
                onClick={() => pickChoice(choiceFromByte(a))}
              >
                <span className={styles.recentFg} style={egaStyle(a & 15)} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/** The fg/bg pair chip used by the collapsed brush strip and the MiniToolbelt. */
export function ColourPair({ onClick, className }: { onClick: (anchor: HTMLElement) => void; className?: string }) {
  const choice = useStore((s) => s.editor.choice)
  const attr = choiceToByte(choice)
  return (
    <Tooltip content={`Colour ${hexByte(attr)} · ${describeAttr(attr)}`} describe={false}>
      <button type="button" className={cx(styles.pair, className)} aria-label={`Colour ${describeAttr(attr)}. Open the colour matrix`} onClick={(e) => onClick(e.currentTarget)}>
        <span className={styles.pairBg} style={egaStyle(choice.bg)} />
        <span className={styles.pairFg} style={egaStyle(choice.fg)} />
      </button>
    </Tooltip>
  )
}
