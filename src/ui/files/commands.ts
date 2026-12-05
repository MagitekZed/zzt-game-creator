/**
 * WP8 Files & persistence: command registrations (BUILD-PLAN §5 row WP8;
 * keys per UI-SPEC §20.1 (global chords, every preset) and §20.2 (board
 * letters: ZZT N / L / S / Q, KevEdit n / l / s)).
 *
 * Single letters on 'global' commands fire only in Board scope (the
 * registry's rule), so typing in fields and lists never triggers them.
 */

import type { Command, CommandContext, CommandRegistry } from '../../state/commands'
import { keys } from '../../state/keymaps'
import type { SaveMode } from '../../core/format'

function onEditor(ctx: CommandContext): boolean {
  return ctx.get().view.screen === 'editor'
}

/**
 * Writing commands need the tab lock: a read-only tab (the world is edited in
 * another tab) must not overwrite the file with its stale copy (§15.3).
 * file.save stays enabled so Ctrl+S explains why (the slice refuses with a
 * toast offering "Edit here instead").
 */
function canWrite(ctx: CommandContext): boolean {
  return onEditor(ctx) && ctx.get().files.lock === 'owner'
}

function hasStoredWorld(ctx: CommandContext): boolean {
  return onEditor(ctx) && ctx.get().files.currentKey !== null
}

function saveMode(mode: SaveMode, title: string, description: string): Command {
  return {
    id: mode === 'preserve' ? 'file.saveModePreserve' : 'file.saveModeClean',
    title,
    category: 'File',
    scope: 'global',
    keys: {},
    description,
    keywords: ['save mode', mode],
    enabled: onEditor,
    checked: (ctx) => ctx.get().files.saveMode === mode,
    run: (ctx) => ctx.get().files.setSaveMode(mode),
  }
}

export function fileCommands(): Command[] {
  return [
    {
      id: 'file.new',
      title: 'New world…',
      category: 'File',
      scope: 'global',
      keys: { modern: keys('Ctrl+Alt+N'), zzt: keys('Ctrl+Alt+N', 'N'), kevedit: keys('Ctrl+Alt+N', 'N') },
      keywords: ['create', 'world', 'start'],
      description: 'Start a new world. The current one stays in Recent worlds.',
      run: (ctx) => {
        ctx.get().view.openDialog({ kind: 'newWorld' })
      },
    },
    {
      id: 'file.open',
      title: 'Open…',
      category: 'File',
      scope: 'global',
      keys: { modern: keys('Ctrl+O'), zzt: keys('Ctrl+O', 'L'), kevedit: keys('Ctrl+O', 'L') },
      keywords: ['load', 'zzt', 'brd', 'sav', 'file'],
      description: 'Open a .ZZT world, a .BRD board or a .SAV saved game.',
      run: (ctx) => ctx.get().files.openPicker(),
    },
    {
      id: 'file.openRecent',
      title: 'Open recent world',
      category: 'File',
      scope: 'global',
      keys: {},
      palette: false,
      description: 'args: the stored world id (Home / Open recent menu).',
      enabled: (ctx) => ctx.get().files.recent.length > 0,
      run: (ctx) => (typeof ctx.args === 'string' ? ctx.get().files.openRecent(ctx.args) : false),
    },
    {
      id: 'file.save',
      title: 'Save',
      category: 'File',
      scope: 'global',
      keys: { modern: keys('Ctrl+S'), zzt: keys('Ctrl+S', 'S'), kevedit: keys('Ctrl+S', 'S') },
      keywords: ['write', 'zzt', 'download'],
      description: 'Write the .ZZT file (in place when it is linked; otherwise asks where, or downloads).',
      enabled: onEditor,
      run: (ctx) => ctx.get().files.save(),
    },
    {
      id: 'file.exportAs',
      title: 'Export as…',
      category: 'File',
      scope: 'global',
      keys: { modern: keys('Ctrl+Shift+S') },
      keywords: ['save as', 'rename', 'download'],
      description: 'Save under another name or location.',
      enabled: canWrite,
      run: (ctx) => ctx.get().files.saveAs(),
    },
    {
      id: 'file.exportClean',
      title: 'Export clean copy…',
      category: 'File',
      scope: 'global',
      keys: {},
      keywords: ['canonical', 'tidy', 'normalise'],
      description: 'Write a separate canonical .ZZT with every tidy-up applied.',
      enabled: canWrite,
      run: (ctx) => ctx.get().files.exportClean(),
    },
    saveMode('preserve', 'Save mode: Preserve', 'Untouched bytes stay identical to the file you opened.'),
    saveMode('clean', 'Save mode: Clean', 'Write the canonical ZZT 3.2 layout with tidy-ups applied.'),
    {
      id: 'file.importBrd',
      title: 'Import board (.BRD)…',
      category: 'File',
      scope: 'global',
      keys: {},
      keywords: ['brd', 'board', 'transfer'],
      enabled: onEditor,
      run: (ctx) => ctx.get().files.pickBrd(),
    },
    {
      id: 'file.exportBrd',
      title: 'Export board (.BRD)…',
      category: 'File',
      scope: 'global',
      keys: {},
      keywords: ['brd', 'board', 'transfer'],
      enabled: (ctx) => onEditor(ctx) && ctx.get().doc.world.boards[ctx.get().editor.boardIndex]?.parseError === undefined,
      run: (ctx) => ctx.get().files.exportBrd(ctx.get().editor.boardIndex),
    },
    {
      id: 'file.versionHistory',
      title: 'Version history…',
      category: 'File',
      scope: 'global',
      keys: {},
      keywords: ['snapshots', 'restore', 'backup', 'autosave'],
      enabled: hasStoredWorld,
      run: (ctx) => {
        ctx.get().view.openDialog({ kind: 'versionHistory' })
      },
    },
    {
      id: 'file.close',
      title: 'Close world',
      category: 'File',
      scope: 'global',
      keys: { modern: [], zzt: keys('Q'), kevedit: [] },
      keywords: ['home', 'quit'],
      description: 'Back to Home. The world stays in Recent worlds.',
      enabled: onEditor,
      run: (ctx) => ctx.get().files.requestClose(),
    },
  ]
}

export function registerCommands(registry: CommandRegistry): void {
  registry.registerAll(fileCommands())
}
