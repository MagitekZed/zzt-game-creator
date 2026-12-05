/**
 * WP10 Playtest commands (BUILD-PLAN §5; UI-SPEC §17.1, §20.1, §20.4).
 *
 * Editor side (scope 'global', same keys in every preset):
 * - playtest.board   Ctrl+Enter, F5, Alt+T — play this board; while a test
 *                    runs it toggles back to the editor.
 * - playtest.world   Ctrl+Shift+Enter — play from the world's starting board.
 * - playtest.cursor  Alt+Enter — play this board from the keyboard cursor.
 * - playtest.with    Play with… (dialog, menus/palette only).
 *
 * Playtest side (scope 'playtest': the dispatcher's scope while a test runs,
 * where global commands never fire): Ctrl+Enter / Alt+T return to the editor,
 * F5 restarts. Keys typed while the GAME has focus never reach this window:
 * the playtest page forwards those three as `zgc:hotkey` (PlaytestHost).
 * These two are matched in the bubble phase so they do not show up as key
 * conflicts with playtest.board (same keys, other scope) in Settings ›
 * Keyboard; nothing in the overlay handles those keys itself.
 */

import type { Command, CommandContext, CommandRegistry, KeySpec } from '../../state/commands'
import { keys } from '../../state/keymaps'
import { PLAY_WITH_DIALOG_KIND, cursorOnPlayer } from '../../state/slices/playtest'
import type { PlayWithDialogProps, PlaytestKind } from '../../state/slices/playtest'

/** The same keys in all three presets (§20.1 lists them as global for every preset). */
function allPresets(...specs: string[]): { modern: KeySpec[]; zzt: KeySpec[]; kevedit: KeySpec[] } {
  return { modern: keys(...specs), zzt: keys(...specs), kevedit: keys(...specs) }
}

function canStart(ctx: CommandContext): boolean {
  const s = ctx.get()
  return s.view.screen === 'editor' && s.doc.world.boards.length > 0
}

function idle(ctx: CommandContext): boolean {
  return ctx.get().playtest.status === 'idle'
}

function startCommand(ctx: CommandContext, kind: PlaytestKind): boolean {
  if (!idle(ctx)) return false
  ctx.get().playtest.start(kind)
  return true
}

export const PLAYTEST_COMMANDS: readonly Command[] = [
  {
    id: 'playtest.board',
    title: 'Play this board',
    category: 'Board',
    scope: 'global',
    description: 'Runs this board in the real ZZT 3.2. Press Ctrl+Enter again to come back.',
    keywords: ['playtest', 'test', 'run', 'zzt', 'back to editor'],
    keys: allPresets('Ctrl+Enter', 'F5', 'Alt+T'),
    enabled: (ctx) => !idle(ctx) || canStart(ctx),
    run(ctx) {
      const pt = ctx.get().playtest
      if (pt.status !== 'idle') {
        pt.stop()
        return true
      }
      return startCommand(ctx, 'board')
    },
  },
  {
    id: 'playtest.world',
    title: 'Play world from start',
    category: 'World',
    scope: 'global',
    description: "Runs the world in ZZT from its starting board, as a player would.",
    keywords: ['playtest', 'test', 'run', 'zzt', 'start'],
    keys: allPresets('Ctrl+Shift+Enter'),
    enabled: (ctx) => idle(ctx) && canStart(ctx),
    run: (ctx) => startCommand(ctx, 'world'),
  },
  {
    id: 'playtest.cursor',
    title: 'Play from cursor',
    category: 'Board',
    scope: 'global',
    description: 'Runs this board with the player moved to the keyboard cursor (for this test only).',
    keywords: ['playtest', 'test', 'run', 'zzt', 'here'],
    keys: allPresets('Alt+Enter'),
    enabled: (ctx) => idle(ctx) && canStart(ctx) && !cursorOnPlayer(ctx.get()),
    run: (ctx) => startCommand(ctx, 'cursor'),
  },
  {
    id: 'playtest.with',
    title: 'Play with…',
    category: 'World',
    scope: 'global',
    description: 'Choose where play starts, the starting inventory, keys and flags for one test.',
    keywords: ['playtest', 'test', 'inventory', 'cheat', 'options'],
    keys: {},
    enabled: (ctx) => idle(ctx) && canStart(ctx),
    run(ctx) {
      const props: PlayWithDialogProps = { mode: 'setup', kind: 'board' }
      ctx.get().view.openDialog({ kind: PLAY_WITH_DIALOG_KIND, props: props as unknown as Readonly<Record<string, unknown>> })
    },
  },
  {
    id: 'playtest.restart',
    title: 'Restart playtest',
    category: 'Playtest',
    scope: 'playtest',
    phase: 'bubble',
    description: 'Starts this test again from the beginning in a fresh ZZT.',
    palette: false,
    keys: allPresets('F5'),
    enabled: (ctx) => {
      const pt = ctx.get().playtest
      return pt.status !== 'idle' && !pt.stopping && pt.run !== null
    },
    run(ctx) {
      ctx.get().playtest.restart()
    },
  },
  {
    id: 'playtest.stop',
    title: 'Back to editor',
    category: 'Playtest',
    scope: 'playtest',
    phase: 'bubble',
    description: 'Ends the test and returns to the editor exactly as you left it.',
    palette: false,
    keys: allPresets('Ctrl+Enter', 'Alt+T'),
    enabled: (ctx) => !idle(ctx),
    run(ctx) {
      ctx.get().playtest.stop()
    },
  },
]

export function registerCommands(registry: CommandRegistry): void {
  registry.registerAll(PLAYTEST_COMMANDS)
}
