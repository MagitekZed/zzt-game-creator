/**
 * Mode chips (UI-SPEC §4.4): 18 h pills, 11/700 uppercase, in the StatusBar
 * and under the ToolRail. `DRAW` (filled accent with a pulsing dot), `TEXT`
 * (+ the text colour swatch), `SEL 12×6` (outlined), `FLOAT` (warn outline),
 * `LINE` / `RECT` (shape anchor), `PLACING Lion`, and `O…` while the overlay
 * leader is armed.
 */

import { getElement, textElementAttr } from '../../core/elements'
import { textElementForFg } from '../../state/slices/editor'
import type { RootState } from '../../state/store'
import { useStoreShallow } from '../../state/store'
import { PALETTE_RGB } from '../../core/elements'
import styles from './ModeChip.module.css'

export type ModeChipKind = 'leader' | 'prompt' | 'float' | 'anchor' | 'text' | 'draw' | 'selection'

export interface ModeChipInfo {
  readonly kind: ModeChipKind
  readonly label: string
  /** Screen-reader wording ("Draw mode on"). */
  readonly spoken: string
  /** Text mode: the text style's attribute. */
  readonly attr?: number
}

/** The chips for the current editor state, most specific first. */
export function modeChips(s: RootState): ModeChipInfo[] {
  const e = s.editor
  const out: ModeChipInfo[] = []
  if (e.leader === 'O') out.push({ kind: 'leader', label: 'O…', spoken: 'Overlay keys: press a letter' })
  if (e.placementPrompt) {
    const name = getElement(e.placementPrompt.element).displayName
    out.push({ kind: 'prompt', label: `Placing ${name}`, spoken: `Placing ${name}` })
  }
  if (e.float) out.push({ kind: 'float', label: 'Float', spoken: 'Floating selection' })
  if (e.shapeAnchor) {
    const label = e.shapeAnchor.tool === 'line' ? 'Line' : e.shapeAnchor.tool === 'rect' ? 'Rect' : 'Corner'
    out.push({ kind: 'anchor', label, spoken: `${label} anchor set` })
  }
  if (e.mode === 'text') {
    // The colour typing actually uses: the text element for the choice fg (§6.5, tools' currentTextElement).
    const attr = textElementAttr(textElementForFg(e.choice.fg))
    out.push({ kind: 'text', label: 'Text', spoken: 'Text mode on', attr })
  } else if (e.mode === 'draw') {
    out.push({ kind: 'draw', label: 'Draw', spoken: 'Draw mode on' })
  }
  if (e.selection?.bounds && !e.float) {
    const { w, h } = e.selection.bounds
    out.push({ kind: 'selection', label: `Sel ${w}×${h}`, spoken: `Selection ${w} by ${h}, ${e.selection.count} cells` })
  }
  return out
}

const SEP = '|'

function chipKey(c: ModeChipInfo): string {
  return [c.kind, c.label, c.attr ?? ''].join(SEP)
}

export function ModeChips({ max = 3, vertical }: { max?: number; vertical?: boolean }) {
  const keys = useStoreShallow((s) => modeChips(s).slice(0, max).map(chipKey))
  if (keys.length === 0) return null
  return (
    <span className={vertical ? styles.column : styles.row}>
      {keys.map((k) => {
        const [kind, label, attr] = k.split(SEP)
        return <ModeChip key={k} kind={kind as ModeChipKind} label={label} attr={attr === '' ? undefined : Number(attr)} />
      })}
    </span>
  )
}

export function ModeChip({ kind, label, attr }: { kind: ModeChipKind; label: string; attr?: number }) {
  return (
    <span className={styles.chip} data-kind={kind}>
      {kind === 'draw' && <span className={styles.dot} aria-hidden="true" />}
      {kind === 'text' && attr !== undefined && (
        <span
          className={styles.swatch}
          aria-hidden="true"
          style={{ background: PALETTE_RGB[(attr >> 4) & 7], color: PALETTE_RGB[attr & 15] }}
        >
          A
        </span>
      )}
      {label}
    </span>
  )
}
