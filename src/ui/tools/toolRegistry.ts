/**
 * The nine tool modules (UI-SPEC §7), each wrapped with the shared pointer
 * behaviour (tools/common.ts). WP2's CanvasInputController calls
 * `getToolModule(editor.tool)`.
 */

import type { ToolId } from '../../state/types'
import type { ToolModule } from './types'
import { toolPreviewStore } from './types'
import type { GetState } from './shared'
import { setToolSwitchedHook } from './shared'
import { withCommon } from './tools/common'
import { eraserCore } from './tools/eraser'
import { eyedropperCore } from './tools/eyedropper'
import { fillCore } from './tools/fill'
import { handCore } from './tools/hand'
import { lineCore } from './tools/line'
import { pencilCore } from './tools/pencil'
import { rectCore } from './tools/rect'
import { selectCore } from './tools/select'
import { textCore } from './tools/text'

const CORES: Readonly<Record<ToolId, ToolModule>> = {
  select: selectCore,
  pencil: pencilCore,
  eraser: eraserCore,
  line: lineCore,
  rect: rectCore,
  fill: fillCore,
  eyedropper: eyedropperCore,
  text: textCore,
  hand: handCore,
}

const MODULES: Readonly<Record<ToolId, ToolModule>> = Object.freeze(
  Object.fromEntries((Object.keys(CORES) as ToolId[]).map((id) => [id, withCommon(CORES[id], { eraser: () => eraserCore })])) as Record<ToolId, ToolModule>,
)

/** The module implementing a tool. */
export function getToolModule(id: ToolId): ToolModule | undefined {
  return MODULES[id]
}

/** Mirror the active tool's StatusBar hint into toolPreviewStore (tool switches, mode changes). */
export function publishToolHint(get: GetState): void {
  const m = getToolModule(get().editor.tool)
  if (m) toolPreviewStore.getState().setHint(m.hint({ getState: get }))
}

setToolSwitchedHook(publishToolHint)

/** Cancel every tool's pointer gesture (tool switch, focus loss). */
export function cancelAllToolGestures(ctx: Parameters<ToolModule['onCancel']>[0]): void {
  for (const m of Object.values(MODULES)) m.onCancel(ctx)
}
