/**
 * React hooks for the inspector. Components select narrowly: a board object
 * (changes only when that board changes), never the keyboard cursor or hover.
 */

import { useMemo } from 'react'
import type { Board, World } from '../../core/model'
import { validateBoard } from '../../core/validate'
import type { Diagnostic } from '../../core/validate'
import { appStore, useStore } from '../../state/store'
import { useCommandRegistry } from '../../state/commands'
import { withoutLintOwned } from '../../state/validation/analyse'
import { useRegistryVersion } from '../input'
import type { ShownProblem } from './logic/diagnostics'
import { fromCore, fromFeed } from './logic/diagnostics'

export function useBoard(boardIndex: number): Board | undefined {
  return useStore((s) => s.doc.world.boards[boardIndex])
}

export function useBoardCount(): number {
  return useStore((s) => s.doc.world.boards.length)
}

export function useIsExpert(): boolean {
  return useStore((s) => s.prefs.experience === 'expert')
}

export function useCurrentBoardIndex(): number {
  return useStore((s) => s.editor.boardIndex)
}

const coreCache = new WeakMap<World, Map<string, readonly ShownProblem[]>>()

/** Core diagnostics of one board as ShownProblems (memoised per world object, board and expert flag). */
export function coreProblems(world: World, boardIndex: number, expert: boolean): readonly ShownProblem[] {
  let byKey = coreCache.get(world)
  if (!byKey) {
    byKey = new Map()
    coreCache.set(world, byKey)
  }
  const key = `${boardIndex}:${expert ? 1 : 0}`
  let list = byKey.get(key)
  if (!list) {
    let diags: readonly Diagnostic[] = []
    try {
      // Like the feed (r2-5): O-NAME-1 is left out for programs lint covers, where L10 reports it.
      diags = boardIndex < world.boards.length ? withoutLintOwned(world.boards[boardIndex], validateBoard(world, boardIndex, { expert })) : []
    } catch {
      diags = []
    }
    list = diags.map(fromCore)
    byKey.set(key, list)
  }
  return list
}

/**
 * Problems of a board: the validation feed (WP9) when it has results for it,
 * else core validateBoard. Ignored diagnostics are left out.
 */
export function useBoardProblems(boardIndex: number): readonly ShownProblem[] {
  const feed = useStore((s) => s.validation.byBoard[boardIndex])
  const ignored = useStore((s) => s.doc.meta.ignoredDiagnostics)
  const world = useStore((s) => s.doc.world)
  const expert = useIsExpert()
  return useMemo(() => {
    if (feed !== undefined) return feed.filter((d) => !ignored.includes(d.id)).map(fromFeed)
    return coreProblems(world, boardIndex, expert)
  }, [feed, ignored, world, boardIndex, expert])
}

/** Whether a command is registered (buttons for other WPs' commands hide until they exist). */
export function useHasCommand(id: string): boolean {
  const registry = useCommandRegistry()
  useRegistryVersion()
  return registry.has(id)
}

/** The first registered id of several alternatives (e.g. 'board.export' or 'file.exportBrd'). */
export function useFirstCommand(ids: readonly string[]): string | null {
  const registry = useCommandRegistry()
  useRegistryVersion()
  return ids.find((id) => registry.has(id)) ?? null
}

export function getStore() {
  return appStore.getState()
}
