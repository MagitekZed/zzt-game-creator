/**
 * The CP437 picker for Text mode (UI-SPEC §7.8 Alt+A): WP3's text mode asks
 * for it through `textModeStore.pickerOpen`; WP2 mounts WP4's
 * CP437PickerPopover next to the text caret and types the picked character
 * with WP3's insertPickedCharacter.
 */

import { useMemo } from 'react'
import { useStore as useVanillaStore } from 'zustand'
import { appStore, useStore } from '../../state/store'
import { textElementAttr } from '../../core/elements'
import { textElementForFg } from '../../state/slices/editor'
import { CP437PickerPopover } from '../palette'
import type { VirtualAnchor } from '../primitives'
import { insertPickedCharacter, textModeStore } from '../tools'
import { focusBoard } from '../input'
import { boardUiStore } from './boardUiStore'

function caretAnchor(): VirtualAnchor | null {
  const g = boardUiStore.getState().geometry
  if (!g) return null
  const e = appStore.getState().editor
  const c = e.textCaret ?? e.cursor
  const x = g.boardClientX + (c.x - 1) * g.cellW
  const y = g.boardClientY + (c.y - 1) * g.cellH
  return { getBoundingClientRect: () => ({ x, y, width: g.cellW, height: g.cellH }) }
}

export function TextCharPicker() {
  const open = useVanillaStore(textModeStore, (s) => s.pickerOpen)
  const fg = useStore((s) => s.editor.choice.fg)
  const anchor = useMemo(() => (open ? caretAnchor() : null), [open])
  return (
    <CP437PickerPopover
      open={open}
      anchor={anchor}
      value={null}
      attr={textElementAttr(textElementForFg(fg))}
      title="Insert character"
      onPick={(code) => {
        insertPickedCharacter(appStore.getState, code)
      }}
      onClose={() => {
        textModeStore.getState().closePicker()
        focusBoard()
      }}
    />
  )
}
