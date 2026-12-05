/**
 * WP3 Tools & services: public API (UI-SPEC §24.3 WP3).
 *
 * INITIAL STUB by WP0a. WP3 owns this folder: tool modules
 * (pencil, eraser, line, rect, fill, select, eyedropper, text, hand), keyboard
 * drawing, placement prompt, clipboard and selection services. WP3 also
 * installs the editor services the store needs (float ops, Draw-mode
 * plotting, pointer-gesture cancel) with `installEditorServices` from
 * src/state/slices/editor.ts, e.g. from its registerCommands().
 */

import type { ToolId } from '../../state/types'
import type { ToolModule } from './types'

export * from './types'

/** The module implementing a tool (undefined until WP3 lands). */
export function getToolModule(_id: ToolId): ToolModule | undefined {
  return undefined
}
