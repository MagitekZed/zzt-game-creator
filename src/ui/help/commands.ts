/**
 * WP11 Help & onboarding commands (BUILD-PLAN §5, UI-SPEC §2.4 Help menu,
 * §18.1, §20):
 *
 *   help.open            Help drawer (toggle)   Modern Shift+H · ZZT H · KevEdit h
 *   help.context         Context help           Shift+F1 (all presets)
 *   help.elements        Element reference
 *   help.oopTutorial     ZZT-OOP tutorial
 *   help.oopReference    ZZT-OOP reference
 *   help.shortcuts       Keyboard shortcuts (keyboard map for the active preset)
 *   help.restartTutorial Restart tutorial
 *   help.licences        Licences & credits
 */

import { getElement } from '../../core/elements'
import { tileIndex } from '../../core/model'
import type { Command, CommandContext, CommandRegistry } from '../../state/commands'
import { keys } from '../../state/keymaps'
import { lastMoved, pointerStore } from '../../state/slices/pointer'
import type { RootState } from '../../state/store'
import type { CellPos } from '../../state/types'
import { focusBoard } from '../input'
import { TUTORIAL_WORLD_NAME, startTourState, tutorialStore } from './onboarding/tutorialStore'

/**
 * The cell context help explains (UI-SPEC §18.1 "Shift+F1 on the canvas
 * (element at cursor/hover)"): the hovered cell when the mouse moved last,
 * else the keyboard cursor.
 */
export function contextCell(s: RootState, pointer = pointerStore.getState()): CellPos {
  if (lastMoved(pointer) === 'pointer' && pointer.hover) return pointer.hover
  return s.editor.cursor
}

/** Help topic for Shift+F1: the element under the context cell (or the inspected tile). */
export function contextTopic(s: RootState, pointer = pointerStore.getState()): string {
  if (s.view.screen !== 'editor' || s.view.centerMode !== 'board') return s.view.layout.helpTopic ?? 'start'
  const board = s.doc.world.boards[s.editor.boardIndex]
  if (!board) return 'elements'
  const cell = contextCell(s, pointer)
  const i = tileIndex(cell.x, cell.y)
  if (i < 0) return 'elements'
  const id = board.elements[i]
  return getElement(id).defined ? `element:${id}` : 'elements'
}

function open(topic: string) {
  return (ctx: CommandContext): void => {
    ctx.get().view.openHelp(topic)
  }
}

export function registerCommands(registry: CommandRegistry): void {
  const commands: Command[] = [
    {
      id: 'help.open',
      title: 'Help',
      category: 'Help',
      scope: 'global',
      description: 'Open or close the Help drawer.',
      keywords: ['manual', 'documentation', 'guide'],
      keys: { modern: keys('Shift+H'), zzt: keys('H', 'Shift+H'), kevedit: keys('H') },
      checked: (ctx) => ctx.get().view.layout.helpOpen,
      run: (ctx) => {
        const v = ctx.get().view
        if (v.layout.helpOpen) {
          v.closeHelp()
          focusBoard()
        } else {
          v.openHelp()
        }
      },
    },
    {
      id: 'help.context',
      title: 'Help on this',
      category: 'Help',
      scope: 'global',
      description: 'Explain the element under the cursor (or the mouse).',
      keywords: ['context help', 'what is this', 'explain'],
      keys: { modern: keys('Shift+F1') },
      run: (ctx) => {
        const s = ctx.get()
        s.view.openHelp(contextTopic(s))
      },
    },
    {
      id: 'help.elements',
      title: 'Element reference',
      category: 'Help',
      scope: 'global',
      keywords: ['elements', 'items', 'creatures', 'terrain'],
      keys: {},
      run: open('elements'),
    },
    {
      id: 'help.oopTutorial',
      title: 'ZZT-OOP tutorial',
      category: 'Help',
      scope: 'global',
      keywords: ['program', 'code', 'object', 'learn'],
      keys: {},
      run: open('oop:tutorial'),
    },
    {
      id: 'help.oopReference',
      title: 'ZZT-OOP reference',
      category: 'Help',
      scope: 'global',
      keywords: ['program', 'code', 'commands', 'manual'],
      keys: {},
      run: open('oop:reference'),
    },
    {
      id: 'help.shortcuts',
      title: 'Keyboard shortcuts',
      category: 'Help',
      scope: 'global',
      keywords: ['keys', 'keymap', 'hotkeys'],
      keys: {},
      run: open('keys'),
    },
    {
      id: 'help.restartTutorial',
      title: 'Restart tutorial',
      category: 'Help',
      scope: 'global',
      keywords: ['tour', 'onboarding', 'learn'],
      keys: {},
      run: (ctx) => {
        // From Home there is no open world: create MYFIRST and tour that (UI-SPEC §18.3,
        // as the Welcome sheet does), never the detached last world, which the tour would edit.
        if (ctx.get().view.screen !== 'editor') ctx.get().files.newWorld({ name: TUTORIAL_WORLD_NAME })
        const s = ctx.get()
        tutorialStore.getState().reset()
        s.prefs.set('onboarding', startTourState(s.prefs.onboarding))
        if (ctx.get().view.screen !== 'editor') ctx.get().view.setScreen('editor')
      },
    },
    {
      id: 'help.licences',
      title: 'Licences & credits',
      category: 'Help',
      scope: 'global',
      keywords: ['about', 'credits', 'license', 'copyright'],
      keys: {},
      run: open('about'),
    },
  ]
  registry.registerAll(commands)
}
