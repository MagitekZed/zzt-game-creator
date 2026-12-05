/**
 * WP6 Code commands (BUILD-PLAN §5 row WP6, UI-SPEC §20.3).
 *
 * `code.toggle` (Ctrl+E) is global; the rest are Code-scope keys (they fire
 * while focus is in the Code panel, ahead of global chords such as Ctrl+F or
 * F8) and are also in the command palette. Keys are the same in every
 * preset: the Code scope has no preset differences (§20.3).
 */

import type { Command, CommandContext, CommandRegistry } from '../../state/commands'
import { keys } from '../../state/keymaps'
import { programRefAt } from '../../state/slices/code'
import { boardPrograms } from '../../core/oop/context'
import { focusBoard } from '../input/focus'
import { getActiveCodeEditor } from './editorBridge'
import type { CodeEditorApi } from './editorBridge'

function editorReady(ctx: CommandContext): boolean {
  return ctx.get().code.panelOpen && getActiveCodeEditor() !== null
}

/** `{ boardIndex, statIndex, name? }` args (board context menu, Inspector): the object to find references to. */
export interface StatRefArgs {
  readonly boardIndex: number
  readonly statIndex: number
  /** Display name from the caller; the stat's own @name (engine word) wins. */
  readonly name?: string
}

/** Reads StatRefArgs from a command context; null when the args aren't a stat on an existing board. */
export function statRefArgs(ctx: CommandContext): StatRefArgs | null {
  const a = ctx.args
  if (!a || typeof a !== 'object') return null
  const { boardIndex, statIndex, name } = a as Record<string, unknown>
  if (typeof boardIndex !== 'number' || typeof statIndex !== 'number' || !Number.isInteger(boardIndex) || !Number.isInteger(statIndex)) return null
  const board = ctx.get().doc.world.boards[boardIndex]
  if (!board || statIndex < 1 || !board.stats[statIndex]) return null
  return { boardIndex, statIndex, ...(typeof name === 'string' ? { name } : {}) }
}

/**
 * The @name ZZT looks the stat up by (OopIterateStat: the word after '@' at
 * byte 0 of its effective code, upper-case); null when the object has none.
 * The caller's name is used only when the board's stats can't be analysed.
 */
export function statRefName(ctx: CommandContext, a: StatRefArgs): string | null {
  const board = ctx.get().doc.world.boards[a.boardIndex]
  if (!board) return null
  if (board.parseError === undefined) return boardPrograms(board)[a.statIndex]?.name || null
  const fallback = a.name?.trim().split(/\s+/)[0] ?? ''
  return fallback ? fallback.toUpperCase() : null
}

/**
 * "Find references to @name" for an object outside the editor (UI-SPEC §4.7,
 * §10.1): shows its @name in BottomDrawer › References. No editor needed.
 */
function findStatReferences(ctx: CommandContext, a: StatRefArgs): boolean {
  const s = ctx.get()
  const word = statRefName(ctx, a)
  if (!word) {
    s.view.showHud({ text: 'This object has no @name, so nothing can send to it by name', kind: 'info' })
    return false
  }
  s.code.showReferences({ kind: 'name', word, boardIndex: a.boardIndex, scope: 'board' }, null)
  return true
}

/** A Code-scope command acting on the mounted editor. */
function codeCommand(id: string, title: string, key: string | null, run: (api: CodeEditorApi, ctx: CommandContext) => boolean | void, extra: Partial<Command> = {}): Command {
  return {
    id,
    title,
    category: 'Code',
    scope: 'code',
    keys: { modern: key ? keys(key) : [] },
    enabled: editorReady,
    run: (ctx) => {
      const api = getActiveCodeEditor()
      if (!api) return false
      return run(api, ctx)
    },
    ...extra,
  }
}

export function codeCommands(): Command[] {
  return [
    {
      id: 'code.toggle',
      title: 'Open or close code (inspected object or scroll)',
      category: 'Code',
      scope: 'global',
      keys: { modern: keys('Ctrl+E') },
      description: 'Opens the program of the inspected object or scroll; closes the Code panel when it is open.',
      keywords: ['program', 'zzt-oop', 'edit code', 'object', 'scroll'],
      run: (ctx) => {
        const s = ctx.get()
        if (s.code.panelOpen) {
          s.code.closePanel()
          focusBoard()
          return
        }
        const ins = s.editor.inspected
        const fromInspected = ins ? programRefAt(s.doc.world, ins.boardIndex, ins.x, ins.y, ins.statIndex) : null
        const atCursor = programRefAt(s.doc.world, s.editor.boardIndex, s.editor.cursor.x, s.editor.cursor.y)
        const ref = fromInspected ?? atCursor
        if (ref) {
          s.code.openCode(ref)
          return
        }
        if (s.code.buffers.length > 0) {
          s.code.setActive(Math.max(0, s.code.active))
          return
        }
        s.view.showHud({ text: 'Select an object or scroll first (Enter on it, or Ctrl+click), then press Ctrl+E', kind: 'info' })
      },
      checked: (ctx) => ctx.get().code.panelOpen,
    },
    codeCommand('code.maximize', 'Maximise the code panel', 'Alt+M', (_a, ctx) => ctx.get().code.toggle('maximized'), {
      checked: (ctx) => ctx.get().code.maximized,
    }),
    codeCommand('code.nextBuffer', 'Next open program', 'Alt+PgDn', (_a, ctx) => ctx.get().code.cycleBuffer(1), {
      enabled: (ctx) => editorReady(ctx) && ctx.get().code.buffers.length > 1,
    }),
    codeCommand('code.prevBuffer', 'Previous open program', 'Alt+PgUp', (_a, ctx) => ctx.get().code.cycleBuffer(-1), {
      enabled: (ctx) => editorReady(ctx) && ctx.get().code.buffers.length > 1,
    }),
    codeCommand('code.closeBuffer', 'Close this program', 'Alt+W', (_a, ctx) => {
      const c = ctx.get().code
      c.closeBuffer(c.active)
      if (!ctx.get().code.panelOpen) focusBoard()
    }),
    codeCommand('code.playMusic', 'Play the #play line (or stop)', 'Alt+P', (a) => a.playMusic(), { keywords: ['music', 'sound', 'play'] }),
    codeCommand('code.textPreview', 'Text window preview', 'Alt+V', (_a, ctx) => ctx.get().code.toggle('previewOpen'), {
      checked: (ctx) => ctx.get().code.previewOpen,
    }),
    // With { boardIndex, statIndex[, name] } args (board context menu, Inspector) it works in every scope, editor or not.
    codeCommand('code.findReferences', 'Find all references', 'Shift+F12', (a) => a.findReferences(), {
      enabled: (ctx) => (ctx.args !== undefined && statRefArgs(ctx) !== null) || editorReady(ctx),
      run: (ctx) => {
        const target = statRefArgs(ctx)
        if (target) return findStatReferences(ctx, target)
        const api = getActiveCodeEditor()
        if (!api || !ctx.get().code.panelOpen) return false
        return api.findReferences()
      },
    }),
    codeCommand('code.rename', 'Rename label or @name', 'F2', (a) => a.rename()),
    codeCommand('code.labelPick', 'Go to label…', 'Alt+L', (a) => a.labelPick()),
    codeCommand('code.insertChar', 'Insert a CP437 character…', 'Alt+A', (a) => a.insertChar(), { keywords: ['symbol', 'glyph', 'cp437', 'character'] }),
    codeCommand('code.gotoDefinition', 'Go to label or definition', 'Alt+G', (a) => a.gotoDefinition()),
    codeCommand('code.quickFix', 'Quick fix', 'Ctrl+.', (a) => a.quickFix()),
    // F8 / Shift+F8 belong to problems.next / problems.prev (WP9), which delegate here in the Code scope.
    codeCommand('code.nextProblem', 'Next problem in this program', null, (a) => a.controller.nextDiagnostic(1)),
    codeCommand('code.prevProblem', 'Previous problem in this program', null, (a) => a.controller.nextDiagnostic(-1)),
    codeCommand('code.helpOnToken', 'Help on the command at the caret', 'F1', (a) => a.helpOnToken()),
    codeCommand('code.find', 'Find / replace in this program', 'Ctrl+F', (a) => a.controller.openSearch()),
    // Editing chords that board commands also use: keep them for the editor while it has focus (§20.3).
    codeCommand('code.moveLineUp', 'Move line up', 'Alt+Up', (a) => a.controller.moveLine(-1), { repeat: true }),
    codeCommand('code.moveLineDown', 'Move line down', 'Alt+Down', (a) => a.controller.moveLine(1), { repeat: true }),
    codeCommand('code.selectNextOccurrence', 'Select next occurrence', 'Ctrl+D', (a) => a.controller.selectNextOccurrence(), { palette: false }),
    codeCommand('code.outline', 'Program outline', null, (_a, ctx) => ctx.get().code.toggle('outlineOpen'), {
      checked: (ctx) => ctx.get().code.outlineOpen,
    }),
    codeCommand('code.followSelection', 'Follow selection (Ctrl+click retargets the program)', null, (_a, ctx) => ctx.get().code.toggle('followSelection'), {
      enabled: (ctx) => ctx.get().code.panelOpen,
      checked: (ctx) => ctx.get().code.followSelection,
    }),
  ]
}

export function registerCommands(registry: CommandRegistry): void {
  registry.registerAll(codeCommands())
}
