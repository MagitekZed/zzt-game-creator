/**
 * WP7 Boards & map commands (BUILD-PLAN §5; UI-SPEC §2.4 Board/World menus,
 * §13, §20.2). Keys per preset:
 *
 * | Command | Modern | ZZT 3.2 | KevEdit |
 * |---|---|---|---|
 * | board.prev / board.next | PgUp / PgDn | same | same |
 * | board.last | ` | ` | ` |
 * | board.clear | Shift+Z | Z | z |
 * | board.transfer | Shift+T | T | t |
 * | world.settings | Shift+W | — (menu) | w |
 *
 * Everything else is reached from menus, the Boards tab, the map and the
 * command palette. Extra IDs (allowed by §5): board.addEmpty,
 * board.addLinked{North,South,West,East}, board.setStart.
 */

import { EXIT_EAST, EXIT_NORTH, EXIT_SOUTH, EXIT_WEST, MAX_BOARDS } from '../../core/model'
import type { Command, CommandContext, CommandRegistry } from '../../state/commands'
import { keys } from '../../state/keymaps'
import {
  DIR_LABELS,
  DIR_NAMES,
  addLinkedBoard,
  addNewBoard,
  duplicateBoardAt,
  firstFreeSide,
  makeExitsTwoWay,
  pickFile,
  setStartingBoard,
} from './boardOps'
import type { NewBoardKind, OpOutcome } from './boardOps'
import { requestRename } from './boardsUi'
import type { WorldSettingsSection } from './WorldSettingsDialog'

/** Focus the world map's canvas (after view.map switched the centre view). */
function focusMap(): void {
  if (typeof document === 'undefined') return
  document.querySelector<HTMLElement>('[data-scope="atlas"]')?.focus({ preventScroll: true })
}

function current(ctx: CommandContext): number {
  return ctx.get().editor.boardIndex
}

function boardCount(ctx: CommandContext): number {
  return ctx.get().doc.world.boards.length
}

function canAdd(ctx: CommandContext): boolean {
  return boardCount(ctx) < MAX_BOARDS
}

function editable(ctx: CommandContext, i = current(ctx)): boolean {
  const b = ctx.get().doc.world.boards[i]
  return b !== undefined && b.parseError === undefined
}

/** `args` may carry a board index (`{ boardIndex }` or a number) for list/map invocations. */
function argBoard(ctx: CommandContext): number {
  const a = ctx.args
  if (typeof a === 'number' && Number.isInteger(a)) return a
  if (a && typeof a === 'object' && 'boardIndex' in a && typeof a.boardIndex === 'number') return a.boardIndex
  return current(ctx)
}

function argDir(ctx: CommandContext): number | null {
  const a = ctx.args
  const pick = (v: unknown): number | null => {
    if (typeof v === 'number' && v >= 0 && v <= 3) return v
    if (typeof v === 'string') {
      const i = (DIR_NAMES as readonly string[]).indexOf(v.toLowerCase())
      return i >= 0 ? i : null
    }
    return null
  }
  if (a && typeof a === 'object' && 'dir' in a) return pick(a.dir)
  return pick(a)
}

function argKind(ctx: CommandContext): NewBoardKind {
  const a = ctx.args
  return a && typeof a === 'object' && 'kind' in a && a.kind === 'empty' ? 'empty' : 'walls'
}

/** A new board gets its inline rename in the Boards tab (§13.2). */
function renameNew(out: OpOutcome): boolean {
  if (out.ok) requestRename(out.value)
  return out.ok
}

function openWorldSettings(ctx: CommandContext, section: WorldSettingsSection): void {
  ctx.get().view.openDialog({ kind: 'worldSettings', props: { section } })
}

/** Ask for a .BRD file, then let the user choose Add / Replace (BrdImportDialog). */
async function importBrd(ctx: CommandContext): Promise<void> {
  const file = await pickFile('.brd,.BRD')
  if (!file) return
  ctx.get().view.openDialog({ kind: 'brdImport', props: { file, boardIndex: argBoard(ctx) } })
}

function linkedCommand(dir: number): Command {
  return {
    id: `board.addLinked${DIR_LABELS[dir]}`,
    title: `Add board to the ${DIR_NAMES[dir]}`,
    category: 'Board',
    scope: 'global',
    keys: {},
    keywords: ['linked', 'exit', 'new board', DIR_NAMES[dir]],
    description: `Creates a ZZT default board linked both ways to the ${DIR_NAMES[dir]} of the current board.`,
    enabled: (ctx) => canAdd(ctx) && current(ctx) !== 0 && editable(ctx) && (ctx.get().doc.world.boards[current(ctx)]?.info.exits[dir] ?? 0) === 0,
    run: (ctx) => renameNew(addLinkedBoard(ctx.get, current(ctx), dir)),
  }
}

export function boardsCommands(): Command[] {
  return [
    {
      id: 'board.prev',
      title: 'Previous board',
      category: 'Board',
      scope: 'board',
      keys: { modern: keys('PageUp') },
      repeat: true,
      enabled: (ctx) => current(ctx) > 0,
      run: (ctx) => ctx.get().editor.switchBoard(current(ctx) - 1, { via: 'nav' }),
    },
    {
      id: 'board.next',
      title: 'Next board',
      category: 'Board',
      scope: 'board',
      keys: { modern: keys('PageDown') },
      repeat: true,
      enabled: (ctx) => current(ctx) < boardCount(ctx) - 1,
      run: (ctx) => ctx.get().editor.switchBoard(current(ctx) + 1, { via: 'nav' }),
    },
    {
      id: 'board.last',
      title: 'Last-visited board',
      category: 'Board',
      scope: 'board',
      keys: { modern: keys('`') },
      keywords: ['back', 'previous', 'toggle'],
      enabled: (ctx) => {
        const last = ctx.get().editor.lastBoardIndex
        return last !== null && last < boardCount(ctx)
      },
      run: (ctx) => ctx.get().editor.goLastBoard(),
    },
    {
      id: 'board.add',
      title: 'Add board',
      category: 'Board',
      scope: 'global',
      keys: {},
      keywords: ['new board', 'insert', 'create'],
      description: "Inserts a ZZT default board (yellow border, player at 30,12) after the current board. args: { kind: 'empty' } for no walls.",
      enabled: canAdd,
      run: (ctx) => renameNew(addNewBoard(ctx.get, { kind: argKind(ctx), after: argBoard(ctx) })),
    },
    {
      id: 'board.addEmpty',
      title: 'Add empty board (no walls)',
      category: 'Board',
      scope: 'global',
      keys: {},
      keywords: ['new board', 'blank'],
      enabled: canAdd,
      run: (ctx) => renameNew(addNewBoard(ctx.get, { kind: 'empty', after: argBoard(ctx) })),
    },
    {
      id: 'board.addLinked',
      title: 'Add linked board',
      category: 'Board',
      scope: 'global',
      keys: {},
      keywords: ['new board', 'exit', 'neighbour'],
      description: "args: { dir: 'north' | 'south' | 'west' | 'east' }; without it, the first side without an exit (east, south, west, north).",
      enabled: (ctx) => canAdd(ctx) && current(ctx) !== 0 && editable(ctx),
      run: (ctx) => {
        const s = ctx.get()
        const from = current(ctx)
        const dir = argDir(ctx) ?? firstFreeSide(s.doc.world.boards[from])
        if (dir === null) {
          s.view.showHud({ text: `Board ${from} already has an exit on every side.`, kind: 'refusal' })
          return true
        }
        return renameNew(addLinkedBoard(ctx.get, from, dir))
      },
    },
    ...[EXIT_NORTH, EXIT_SOUTH, EXIT_WEST, EXIT_EAST].map(linkedCommand),
    {
      id: 'board.duplicate',
      title: 'Duplicate board',
      category: 'Board',
      scope: 'global',
      keys: {},
      keywords: ['copy board', 'clone'],
      enabled: canAdd,
      run: (ctx) => duplicateBoardAt(ctx.get, argBoard(ctx)).ok,
    },
    {
      id: 'board.delete',
      title: 'Delete board…',
      category: 'Board',
      scope: 'global',
      keys: {},
      keywords: ['remove board'],
      enabled: (ctx) => argBoard(ctx) !== 0,
      run: (ctx) => {
        ctx.get().view.openDialog({ kind: 'deleteBoard', props: { boardIndex: argBoard(ctx) } })
      },
    },
    {
      id: 'board.clear',
      title: 'Clear board…',
      category: 'Board',
      scope: 'board',
      keys: { modern: keys('Shift+Z'), zzt: keys('Z'), kevedit: keys('Z') },
      keywords: ['erase all', 'wipe', 'reset board'],
      enabled: (ctx) => editable(ctx, argBoard(ctx)),
      run: (ctx) => {
        ctx.get().view.openDialog({ kind: 'clearBoard', props: { boardIndex: argBoard(ctx) } })
      },
    },
    {
      id: 'board.transfer',
      title: 'Transfer board (.BRD)…',
      category: 'Board',
      scope: 'board',
      keys: { modern: keys('Shift+T'), zzt: keys('T'), kevedit: keys('T') },
      keywords: ['brd', 'import', 'export'],
      run: (ctx) => {
        ctx.get().view.openDialog({ kind: 'transfer', props: { tab: 'import', boardIndex: argBoard(ctx) } })
      },
    },
    {
      id: 'board.import',
      title: 'Import board (.BRD)…',
      category: 'Board',
      scope: 'global',
      keys: {},
      keywords: ['brd', 'load board'],
      run: (ctx) => importBrd(ctx),
    },
    {
      id: 'board.export',
      title: 'Export board (.BRD)…',
      category: 'Board',
      scope: 'global',
      keys: {},
      keywords: ['brd', 'save board', 'download'],
      run: (ctx) => {
        ctx.get().view.openDialog({ kind: 'transfer', props: { tab: 'export', boardIndex: argBoard(ctx) } })
      },
    },
    {
      id: 'board.makeExitsTwoWay',
      title: 'Make all exits two-way',
      category: 'Board',
      scope: 'global',
      keys: {},
      keywords: ['one-way', 'reciprocal', 'exits', 'link back'],
      enabled: (ctx) => {
        const i = argBoard(ctx)
        const b = ctx.get().doc.world.boards[i]
        return i !== 0 && b !== undefined && b.info.exits.some((e) => e !== 0)
      },
      run: (ctx) => makeExitsTwoWay(ctx.get, argBoard(ctx)).ok,
    },
    {
      id: 'board.setStart',
      title: 'Set as starting board',
      category: 'Board',
      scope: 'global',
      keys: {},
      keywords: ['start', 'first board', 'begin'],
      enabled: (ctx) => ctx.get().doc.world.info.currentBoard !== argBoard(ctx),
      run: (ctx) => setStartingBoard(ctx.get, argBoard(ctx)).ok,
    },
    {
      id: 'world.settings',
      title: 'World settings…',
      category: 'World',
      scope: 'board',
      keys: { modern: keys('Shift+W'), zzt: [], kevedit: keys('W') },
      keywords: ['world name', 'starting board', 'inventory', 'flags'],
      run: (ctx) => openWorldSettings(ctx, 'general'),
    },
    {
      id: 'world.inventory',
      title: 'Starting inventory…',
      category: 'World',
      scope: 'global',
      keys: {},
      keywords: ['health', 'ammo', 'gems', 'torches', 'score', 'keys'],
      run: (ctx) => openWorldSettings(ctx, 'inventory'),
    },
    {
      id: 'world.flags',
      title: 'Flags…',
      category: 'World',
      scope: 'global',
      keys: {},
      keywords: ['set', 'clear', 'variables'],
      run: (ctx) => openWorldSettings(ctx, 'flags'),
    },
    {
      id: 'view.map',
      title: 'World map',
      category: 'View',
      scope: 'global',
      keys: {},
      keywords: ['atlas', 'overview', 'board links'],
      checked: (ctx) => ctx.get().view.centerMode === 'map',
      run: (ctx) => {
        ctx.get().view.setCenterMode('map')
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => focusMap())
      },
    },
  ]
}

export function registerCommands(registry: CommandRegistry): void {
  registry.registerAll(boardsCommands())
}
