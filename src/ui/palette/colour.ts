/**
 * Colour vocabulary and ZZT colour rules as the brush UI explains them
 * (UI-SPEC §3.2 names, §6.1 table, §6.3 hint line, §6.5 text styles).
 *
 * The rules themselves (what colour a placement gets) live in core
 * (`editorPlacementColor`) and the editor slice (`deriveBrushColour`); this
 * module only classifies them so the picker can dim/lock controls and say
 * what will happen in plain words.
 */

import {
  COLOR_CHOICE_ON_BLACK,
  COLOR_CHOICE_ON_CHOICE,
  COLOR_NAMES,
  COLOR_WHITE_ON_CHOICE,
  E,
  E_TEXT_MAX,
  E_TEXT_MIN,
  getElement,
  isTextElement,
  textElementAttr,
} from '../../core/elements'
import type { Brush, ChoiceColour } from '../../state/types'
import { deriveBrushColour, textElementForFg } from '../../state/slices/editor'

/** UI-SPEC §3.2 display names, index = colour 0..15. */
export const COLOUR_DISPLAY_NAMES: readonly string[] = Object.freeze([
  'Black',
  'Dark blue',
  'Dark green',
  'Dark cyan',
  'Dark red',
  'Dark purple',
  'Brown',
  'Light grey',
  'Dark grey',
  'Blue',
  'Green',
  'Cyan',
  'Red',
  'Purple',
  'Yellow',
  'White',
])

export function colourName(i: number): string {
  return COLOUR_DISPLAY_NAMES[i & 15]
}

/** ZZT-OOP colour word for 9..15 ('RED'), else undefined (dark colours cannot be named in ZZT-OOP). */
export function oopColourWord(i: number): string | undefined {
  return COLOR_NAMES.find((c) => c.color === i)?.word
}

/** `$0C` */
export function hexByte(b: number): string {
  return `$${(b & 0xff).toString(16).toUpperCase().padStart(2, '0')}`
}

/** "Red on black", "Yellow on dark red, blinking". */
export function describeAttr(attr: number): string {
  const fg = colourName(attr & 15)
  const bg = colourName((attr >> 4) & 7).toLowerCase()
  return `${fg} on ${bg}${attr & 0x80 ? ', blinking' : ''}`
}

/** Swatch accessible name / tooltip: "Foreground 12, Red (OOP: RED)". */
export function swatchLabel(kind: 'fg' | 'bg', i: number): string {
  const word = kind === 'fg' ? oopColourWord(i) : undefined
  return `${kind === 'fg' ? 'Foreground' : 'Background'} ${i}, ${colourName(i)}${word ? ` (OOP: ${word})` : ''}`
}

/** Tooltip text "12 · Red (OOP: RED)" (§6.3). */
export function swatchTooltip(i: number): string {
  const word = oopColourWord(i)
  return `${i} · ${colourName(i)}${word ? ` (OOP: ${word})` : ''}`
}

/**
 * How the brush colour follows the choice colour for an element (§6.1):
 * - choiceOnBlack ($FF, ZZT colours on): fg 0–15 used, bg/blink ignored;
 * - whiteOnChoice ($FE, Door/Passage, ZZT colours on): only (fg & 7) used, as the background;
 * - fixed: ZZT's literal colour (lock);
 * - player: always $1F (lock);
 * - text: fg picks the text style; bg/blink ignored;
 * - exact: the choice colour as is (ZZT colours off, Empty, COLOR_CHOICE_ON_CHOICE).
 */
export type ColourRuleKind = 'choiceOnBlack' | 'whiteOnChoice' | 'fixed' | 'player' | 'text' | 'exact'

export type ControlUse = 'used' | 'partial' | 'ignored'

export interface ColourRule {
  readonly kind: ColourRuleKind
  readonly fg: ControlUse
  readonly bg: ControlUse
  readonly blink: ControlUse
  /** Colour is fixed by ZZT (lock icon). */
  readonly locked: boolean
  /** The element's ZZT colour when it has a fixed one. */
  readonly fixedColour?: number
}

export function colourRule(element: number, zztColours: boolean): ColourRule {
  if (element === E.PLAYER) return { kind: 'player', fg: 'ignored', bg: 'ignored', blink: 'ignored', locked: true, fixedColour: getElement(E.PLAYER).color }
  if (isTextElement(element)) return { kind: 'text', fg: 'used', bg: 'ignored', blink: 'ignored', locked: false }
  if (element === E.EMPTY || !zztColours) return { kind: 'exact', fg: 'used', bg: 'used', blink: 'used', locked: false }
  const def = getElement(element).color
  if (def === COLOR_CHOICE_ON_BLACK) return { kind: 'choiceOnBlack', fg: 'used', bg: 'ignored', blink: 'ignored', locked: false }
  if (def === COLOR_WHITE_ON_CHOICE) return { kind: 'whiteOnChoice', fg: 'partial', bg: 'ignored', blink: 'ignored', locked: false }
  if (def === COLOR_CHOICE_ON_CHOICE) return { kind: 'exact', fg: 'used', bg: 'used', blink: 'used', locked: false }
  return { kind: 'fixed', fg: 'ignored', bg: 'ignored', blink: 'ignored', locked: true, fixedColour: def }
}

/** The element has a fixed ZZT colour and the brush uses a different one (ZZT colours off): "custom colour" badge. */
export function isCustomColour(brush: Pick<Brush, 'element' | 'colour'>, zztColours: boolean): boolean {
  if (zztColours || brush.element === E.PLAYER || brush.element === E.EMPTY || isTextElement(brush.element)) return false
  const def = getElement(brush.element).color
  if (def === COLOR_CHOICE_ON_BLACK || def === COLOR_WHITE_ON_CHOICE || def === COLOR_CHOICE_ON_CHOICE) return false
  return brush.colour !== def
}

/** Why a dimmed control is ignored (hover explanation, §6.1). */
export function ignoredReason(rule: ColourRule, control: 'fg' | 'bg' | 'blink', elementName: string): string {
  switch (rule.kind) {
    case 'player':
      return 'The player is always white on blue: ZZT resets it when play starts.'
    case 'fixed':
      return `${elementName} always uses ${hexByte(rule.fixedColour ?? 0)} in ZZT. Turn off ZZT colours (D) to override.`
    case 'text':
      return control === 'fg'
        ? ''
        : 'Text is always white on the style colour (or white on black); only the foreground picks the style.'
    case 'choiceOnBlack':
      return `ZZT places ${elementName} in the chosen colour on black. Turn off ZZT colours (D) for an exact colour.`
    case 'whiteOnChoice':
      return control === 'fg'
        ? `${elementName}s are white on the dark version of the chosen colour.`
        : `ZZT draws ${elementName}s white on the chosen colour's dark version. Turn off ZZT colours (D) for an exact colour.`
    default:
      return ''
  }
}

/**
 * The hint line under the picker (§6.3), e.g.
 * "Door → $6F white on brown (ZZT rule) · D for exact" or
 * "Lion always uses $0C in ZZT · D to override".
 * `dKey` is the active preset's ZZT-colours key label ('' when unbound).
 */
export function colourHint(brush: Pick<Brush, 'element' | 'colour'>, zztColours: boolean, elementName: string, dKey: string): string {
  const rule = colourRule(brush.element, zztColours)
  const d = dKey ? ` · ${dKey}` : ''
  switch (rule.kind) {
    case 'player':
      return 'The player is always white on blue ($1F): ZZT resets it when play starts'
    case 'text':
      return `${elementName} · the character is stored in the colour byte`
    case 'fixed':
      return `${elementName} always uses ${hexByte(rule.fixedColour ?? 0)} in ZZT${d ? `${d} to override` : ''}`
    case 'choiceOnBlack':
    case 'whiteOnChoice':
      return `${elementName} → ${hexByte(brush.colour)} ${describeAttr(brush.colour).toLowerCase()} (ZZT rule)${d ? `${d} for exact` : ''}`
    default:
      if (brush.element === E.EMPTY) return `Hidden colour ${hexByte(brush.colour)}: it affects #put / #change colour matching`
      if (isCustomColour(brush, zztColours)) {
        const def = getElement(brush.element).color
        return `Custom colour: ZZT would use ${hexByte(def)}${d ? `${d} for ZZT colours` : ''}`
      }
      return `Exact colour ${hexByte(brush.colour)}${d ? `${d} for ZZT colours` : ''}`
  }
}

/** Warnings about a brush colour (§6.3: black keys, E-KEY-1; doors with a black background). */
export function colourWarning(brush: Pick<Brush, 'element' | 'colour'>): string | null {
  if (brush.element === E.KEY && (brush.colour & 7) === 0) {
    return 'Black key (ZZT bug): picking it up changes the gem count and shows a garbled name.'
  }
  if (brush.element === E.DOOR && ((brush.colour >> 4) & 7) === 0) {
    return 'Black door (ZZT bug): it is opened by the broken "black key".'
  }
  return null
}

/** Text styles 47..53 (UI-SPEC §6.5 labels). */
export const TEXT_STYLE_LABELS: readonly string[] = Object.freeze([
  'White on blue',
  'White on green',
  'White on cyan',
  'White on red',
  'White on purple',
  'White on brown',
  'White on black',
])

/** The text styles (§6.5): element 47..53, the choice fg that selects it, its label and drawn attribute. */
export interface TextStyle {
  readonly element: number
  readonly fg: number
  readonly attr: number
}

export const TEXT_STYLES: readonly TextStyle[] = Object.freeze(
  Array.from({ length: E_TEXT_MAX - E_TEXT_MIN + 1 }, (_, k) =>
    Object.freeze({ element: E_TEXT_MIN + k, fg: 9 + k, attr: textElementAttr(E_TEXT_MIN + k) }),
  ),
)

/** The brush colour the choice `c` would give the current element (picker previews). */
export function derivedColourFor(brush: Pick<Brush, 'element' | 'char'>, c: ChoiceColour, zztColours: boolean): { element: number; colour: number } {
  if (isTextElement(brush.element)) return { element: textElementForFg(c.fg), colour: brush.char ?? 0x20 }
  return { element: brush.element, colour: deriveBrushColour(brush.element, c, zztColours, brush.char) }
}

/** Simple-view swatch label (§6.3): "Blue door" for white-on-choice elements, else the colour name. */
export function simpleSwatchLabel(element: number, fg: number, zztColours: boolean, elementName: string): string {
  const rule = colourRule(element, zztColours)
  if (rule.kind === 'whiteOnChoice') return `${colourName(fg)} ${elementName.toLowerCase()}`
  if (rule.kind === 'text') return `Text: ${TEXT_STYLE_LABELS[textElementForFg(fg) - E_TEXT_MIN].toLowerCase()}`
  return swatchTooltip(fg)
}
