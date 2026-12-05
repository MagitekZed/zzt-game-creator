import { useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { PALETTE_RGB } from '../../../core/elements'
import { Glyph, Popover, Switch, cx } from '../../primitives'
import { colourName, hex2, swatchLabel } from '../logic/format'
import styles from './widgets.module.css'

interface SwatchGroupProps {
  kind: 'Foreground' | 'Background'
  count: number
  value: number
  onChange: (v: number) => void
  /** Receives the checked swatch (the popover's initial focus). */
  checkedRef?: RefObject<HTMLButtonElement | null>
}

/** A row of colour swatches as a radiogroup (§23: "Foreground 12, Red (OOP: RED)"), arrow keys move and select. */
function SwatchGroup({ kind, count, value, onChange, checkedRef }: SwatchGroupProps) {
  const labelId = useId()
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const move = (to: number): void => {
    const v = (to + count) % count
    onChange(v)
    refs.current[v]?.focus()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const delta: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      move(e.key === 'Home' ? 0 : count - 1)
      return
    }
    const d = delta[e.key]
    if (d === undefined) return
    e.preventDefault()
    move(value + d)
  }
  return (
    <div className={styles.pickerGroup}>
      <span id={labelId} className={styles.muted}>
        {kind}
      </span>
      <div role="radiogroup" aria-labelledby={labelId} className={styles.swatchRow} onKeyDown={onKeyDown}>
        {Array.from({ length: count }, (_, i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={i === value}
            aria-label={swatchLabel(kind, i)}
            title={swatchLabel(kind, i)}
            tabIndex={i === value ? 0 : -1}
            className={styles.swatchButton}
            style={{ background: PALETTE_RGB[i] }}
            ref={(el) => {
              refs.current[i] = el
              if (checkedRef && i === value) checkedRef.current = el
            }}
            onClick={() => onChange(i)}
          />
        ))}
      </div>
    </div>
  )
}

export interface ColourFieldProps {
  /** Attribute byte: fg bits 0–3, bg 4–6, blink 7. */
  value: number
  onChange: (byte: number) => void
  label?: string
  /** Glyph previewed in the picker. */
  previewChar?: number
  disabled?: boolean
  className?: string
}

/**
 * Colour field (UI-SPEC §10.1 Appearance): 20×20 swatch + `$0C` + name;
 * opens a compact picker with foreground (16) and background (8) swatch
 * groups and a Blink switch.
 */
export function ColourField({ value, onChange, label = 'Colour', previewChar = 0xdb, disabled, className }: ColourFieldProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement | null>(null)
  // The checked foreground swatch takes focus through Popover's initialFocus (not React autoFocus,
  // which would run before Popover records the trigger as the element to return focus to).
  const swatchRef = useRef<HTMLButtonElement | null>(null)
  const fg = value & 15
  const bg = (value >> 4) & 7
  const blink = (value & 0x80) !== 0
  const set = (nfg: number, nbg: number, nblink: boolean): void => {
    const b = (nblink ? 0x80 : 0) | ((nbg & 7) << 4) | (nfg & 15)
    if (b !== value) onChange(b)
  }
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={cx(styles.colourField, className)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${hex2(value)}, ${colourName(value)}`}
        aria-disabled={disabled || undefined}
        onClick={() => !disabled && setOpen(true)}
      >
        <span aria-hidden="true" style={{ display: 'inline-flex', width: 20, height: 20, background: PALETTE_RGB[bg], alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ width: 10, height: 10, background: PALETTE_RGB[fg], display: 'block' }} />
        </span>
        <span className={styles.pickerIndex}>{hex2(value)}</span>
        <span className={styles.pickerText}>{colourName(value)}</span>
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} width={300} title={label} initialFocus={swatchRef}>
        <div className={styles.list}>
          <div className={styles.preview}>
            <span style={{ background: 'var(--ega-0)', display: 'inline-flex' }}>
              <Glyph char={previewChar} attr={value} scale={2} blink="animate" />
            </span>
            <span>
              <span className={styles.pickerIndex}>{hex2(value)}</span> {colourName(value)}
            </span>
          </div>
          <SwatchGroup kind="Foreground" count={16} value={fg} onChange={(v) => set(v, bg, blink)} checkedRef={swatchRef} />
          <SwatchGroup kind="Background" count={8} value={bg} onChange={(v) => set(fg, v, blink)} />
          <Switch checked={blink} onChange={(v) => set(fg, bg, v)} label="Blink" description="Bit 7: the character blinks in ZZT." />
        </div>
      </Popover>
    </>
  )
}
