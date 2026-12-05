/**
 * WP9 Validation commands (BUILD-PLAN §5): world.validate, problems.open,
 * problems.next (F8), problems.prev (Shift+F8), problems.fixAllTidy,
 * edit.findInWorld (Ctrl+Shift+F). Keys are the same in every preset
 * (UI-SPEC §20.1).
 */

import type { CommandContext, CommandRegistry } from '../../state/commands'
import { keys } from '../../state/keymaps'
import type { RootState } from '../../state/store'
import { headlineCounts } from '../../state/validation'
import { requestPanelFocus } from './focusRequests'

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

function visibleDiagnostics(s: RootState) {
  const ignored = new Set(s.doc.meta.ignoredDiagnostics)
  const v = s.validation
  return [...v.world, ...Object.values(v.byBoard).flat(), ...Object.values(v.oop).flat()].filter((d) => !ignored.has(d.id))
}

function tidyCount(s: RootState): number {
  let n = 0
  for (const d of s.validation.world) if (d.level === 'tidy' && d.fixId !== undefined) n++
  for (const list of Object.values(s.validation.byBoard)) for (const d of list) if (d.level === 'tidy' && d.fixId !== undefined) n++
  return n
}

function step(registry: CommandRegistry, ctx: CommandContext, dir: 1 | -1): boolean {
  // In code, F8 / Shift+F8 walk the program's own diagnostics (WP6's code.nextProblem / code.prevProblem,
  // which carry no key of their own so the key has exactly one binding).
  if (ctx.scope === 'code') {
    const id = dir > 0 ? 'code.nextProblem' : 'code.prevProblem'
    return registry.has(id) && registry.run(id, { source: ctx.source, scope: 'code', preset: ctx.preset })
  }
  const s = ctx.get()
  const d = s.validation.step(dir)
  if (!d) {
    s.view.showHud({ text: 'No problems.', kind: 'info' })
    return true
  }
  ctx.get().view.showHud({ text: d.title, kind: d.level === 'blocker' || d.level === 'error' ? 'warning' : 'info', why: d.rule })
  return true
}

export function registerCommands(registry: CommandRegistry): void {
  registry.register({
    id: 'world.validate',
    title: 'Validate now',
    category: 'World',
    scope: 'global',
    keys: {},
    description: 'Check the whole world against ZZT’s limits and rules now.',
    keywords: ['check', 'problems', 'errors', 'validate'],
    run: async ({ get }) => {
      await get().validation.validateNow()
      const s = get()
      const c = headlineCounts(visibleDiagnostics(s))
      const total = c.blocker + c.error + c.warning
      if (total === 0) {
        s.view.toast({ kind: 'success', message: 'No problems. ZZT will load this world.' })
        return
      }
      const parts = [
        c.blocker > 0 ? plural(c.blocker, 'blocker') : '',
        c.error > 0 ? plural(c.error, 'error') : '',
        c.warning > 0 ? plural(c.warning, 'warning') : '',
      ].filter(Boolean)
      s.view.openDrawer('problems')
      s.view.toast({ kind: c.blocker > 0 ? 'warning' : 'info', message: `Checked the world: ${parts.join(', ')}.` })
    },
  })

  registry.register({
    id: 'problems.open',
    title: 'Problems',
    category: 'World',
    scope: 'global',
    keys: {},
    description: 'Open the Problems list in the bottom drawer.',
    keywords: ['errors', 'warnings', 'blockers', 'validation'],
    run: ({ get }) => {
      get().view.openDrawer('problems')
      requestPanelFocus('problems')
    },
  })

  registry.register({
    id: 'problems.next',
    title: 'Next problem',
    category: 'World',
    scope: 'global',
    keys: { modern: keys('F8') },
    description: 'Go to the next problem: switches board, moves the cursor and flashes it.',
    run: (ctx) => step(registry, ctx, 1),
  })

  registry.register({
    id: 'problems.prev',
    title: 'Previous problem',
    category: 'World',
    scope: 'global',
    keys: { modern: keys('Shift+F8') },
    description: 'Go to the previous problem.',
    run: (ctx) => step(registry, ctx, -1),
  })

  registry.register({
    id: 'problems.fixAllTidy',
    title: 'Apply all tidy-ups',
    category: 'World',
    scope: 'global',
    keys: {},
    description: 'Apply every tidy-up (values with exactly one correct form) as one undoable change.',
    keywords: ['autofix', 'normalise', 'clean'],
    enabled: ({ get }) => tidyCount(get()) > 0,
    run: ({ get }) => {
      get().validation.applyAllTidyUps()
    },
  })

  registry.register({
    id: 'edit.findInWorld',
    title: 'Find in world…',
    category: 'Edit',
    scope: 'global',
    keys: { modern: keys('Ctrl+Shift+F') },
    description: 'Search code text, @names, :labels, flags and elements on every board.',
    keywords: ['search', 'find', 'grep'],
    run: ({ get }) => {
      get().view.openDrawer('find')
      requestPanelFocus('find')
    },
  })
}
