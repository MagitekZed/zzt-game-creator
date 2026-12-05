/**
 * BrushPanel (UI-SPEC §6.2): the Brush section pinned at the bottom of the
 * LeftDock (≈ 248 h, collapsible to a 40 h strip). Shows the brush preview
 * (glyph at 3×, checkerboard behind Empty, blinking when the colour blinks),
 * the element name and colour line (lock for ZZT's fixed colours, "custom
 * colour" badge when overridden), the template line (stat elements) or the
 * Character field (text), the colour picker, and patterns/slots. Hosts the
 * colour matrix for Shift+K.
 */

import { useRef, useState } from 'react'
import { E, isTextElement } from '../../core/elements'
import { appStore, useStore, useStoreShallow } from '../../state/store'
import { Badge, Glyph, IconButton, Tooltip, cx } from '../primitives'
import { ChevronDownIcon, ChevronUpIcon, LockIcon } from '../icons'
import { useRunCommand } from '../input'
import { elementLabel } from './catalog'
import { colourRule, describeAttr, hexByte, ignoredReason, isCustomColour } from './colour'
import { ColourPair, ColourPicker } from './ColourPicker'
import { MatrixHost } from './ColourMatrix'
import { CP437PickerPopover, describeChar } from './CP437Picker'
import { brushGlyph } from './glyphs'
import { useBlinkMode, useFirstKey, useIsExpert } from './hooks'
import { paletteStore, usePaletteStore } from './paletteStore'
import { PatternSlots } from './PatternSlots'
import { TemplateLine } from './BrushTemplate'
import styles from './BrushPanel.module.css'

/** The brush glyph in a black well (preview 3×, chips 2×, strip 1×). */
export function BrushWell({ scale = 3, className }: { scale?: number; className?: string }) {
  const brush = useStore((s) => s.editor.brush)
  const blink = useBlinkMode()
  const g = brushGlyph(brush)
  const empty = brush.element === E.EMPTY
  return (
    <span className={cx(styles.well, empty && styles.checker, className)} data-scale={scale}>
      {!empty && <Glyph char={g.char} attr={g.attr} scale={scale} blink={blink} label={`${elementLabel(brush.element)}, ${describeAttr(g.attr).toLowerCase()}`} />}
    </span>
  )
}

function CharacterField() {
  const brush = useStore((s) => s.editor.brush)
  const ref = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const code = brush.char ?? brush.colour
  return (
    <>
      <button ref={ref} type="button" className={styles.charField} onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open}>
        Character <span className={styles.mono}>{describeChar(code)}</span> ▸
      </button>
      <CP437PickerPopover
        open={open}
        anchor={ref}
        value={code}
        title="Text character"
        onPick={(c) => {
          const b = appStore.getState().editor.brush
          if (isTextElement(b.element)) appStore.getState().editor.setBrush({ ...b, char: c, colour: c }, 'template')
        }}
        onClose={() => setOpen(false)}
      />
    </>
  )
}

function BrushInfo() {
  const { brush, zzt } = useStoreShallow((s) => ({ brush: s.editor.brush, zzt: s.editor.zztColours }))
  const expert = useIsExpert()
  const armed = usePaletteStore((s) => s.movePlayerArmed)
  const name = elementLabel(brush.element)
  const g = brushGlyph(brush)
  const rule = colourRule(brush.element, zzt)
  const custom = isCustomColour(brush, zzt)
  return (
    <div className={styles.info}>
      <div className={styles.nameRow}>
        <span className={styles.name} data-testid="brush-name">
          {name}
        </span>
        {expert && <span className={styles.id}>#{brush.element}</span>}
        <span className={styles.hex}>{hexByte(brush.colour)}</span>
      </div>
      <div className={styles.colourLine}>
        <span className={styles.colourText}>{isTextElement(brush.element) ? describeAttr(g.attr) : describeAttr(brush.colour)}</span>
        {rule.locked && (
          <Tooltip content={ignoredReason(rule, 'fg', name)}>
            <span className={styles.lock} role="img" aria-label="ZZT colour (fixed)" tabIndex={0}>
              <LockIcon size={12} /> ZZT colour
            </span>
          </Tooltip>
        )}
        {custom && (
          <Badge tone="warn" variant="outline" title="ZZT gives this element a fixed colour; this brush overrides it">
            custom colour
          </Badge>
        )}
      </div>
      {brush.element === E.PLAYER ? (
        <span className={styles.note}>{armed ? 'Click the board to move the player · Esc cancels' : 'Moves the player (each board has exactly one)'}</span>
      ) : isTextElement(brush.element) ? (
        <CharacterField />
      ) : (
        <TemplateLine brush={brush} />
      )}
    </div>
  )
}

export function BrushPanel() {
  const collapsed = useStore((s) => s.view.layout.brushCollapsed)
  const zzt = useStore((s) => s.editor.zztColours)
  const run = useRunCommand()
  const dKey = useFirstKey('brush.toggleZztColours')
  const fallback = useRef<HTMLElement | null>(null)

  const setCollapsed = (b: boolean): void => {
    const s = appStore.getState()
    s.view.setLayout({ brushCollapsed: b })
    s.prefs.set('layout', { ...s.prefs.layout, brushCollapsed: b })
  }

  return (
    <section className={cx(styles.panel, collapsed && styles.collapsed)} aria-label="Brush" data-testid="BrushPanel" ref={fallback}>
      <header className={styles.header}>
        <h2 className={styles.title}>Brush</h2>
        {collapsed ? (
          <span className={styles.strip}>
            <BrushWell scale={1} className={styles.stripWell} />
            <BrushStripName />
            <ColourPair onClick={(el) => paletteStore.getState().requestMatrix('mouse', el)} />
          </span>
        ) : (
          <Tooltip
            content={zzt ? "ZZT colours on: new elements get the colour ZZT's editor would give them" : 'ZZT colours off: elements are placed in exactly the chosen colour'}
            shortcut={dKey || undefined}
          >
            <button type="button" aria-pressed={zzt} className={cx(styles.toggle, zzt && styles.toggleOn)} onClick={() => run('brush.toggleZztColours')}>
              ZZT colours
            </button>
          </Tooltip>
        )}
        <IconButton icon={collapsed ? <ChevronUpIcon /> : <ChevronDownIcon />} label={collapsed ? 'Expand brush' : 'Collapse brush'} size="sm" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)} />
      </header>
      {!collapsed && (
        <div className={styles.body}>
          <div className={styles.top}>
            <BrushWell scale={3} className={styles.preview} />
            <BrushInfo />
          </div>
          <ColourPicker />
          <PatternSlots />
        </div>
      )}
      <MatrixHost fallbackAnchor={fallback} />
    </section>
  )
}

function BrushStripName() {
  const brush = useStore((s) => s.editor.brush)
  return (
    <span className={styles.stripName}>
      {elementLabel(brush.element)} <span className={styles.hex}>{hexByte(brush.colour)}</span>
    </span>
  )
}
