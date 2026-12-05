/**
 * Shortcut sheet data (UI-SPEC §18.1, §20), pure: every command that has
 * keys in a preset, grouped by category, generated from the registry so it
 * always matches the active bindings (including the user's rebindings).
 */

import type { CommandRegistry, KeySpec } from '../../state/commands'
import { formatKeySpec } from '../../state/keymaps'
import type { KeymapPreset } from '../../state/types'
import { bestScore } from './palette'

export interface ShortcutRow {
  readonly id: string
  readonly title: string
  readonly keys: readonly KeySpec[]
}

export interface ShortcutGroup {
  readonly category: string
  readonly rows: readonly ShortcutRow[]
}

/** Category order on the sheet; unknown categories follow alphabetically. */
export const CATEGORY_ORDER: readonly string[] = ['File', 'Edit', 'View', 'Tools', 'Draw', 'Selection', 'Brush', 'Board', 'Cursor', 'World', 'Code', 'Playtest', 'Help', 'Settings']

function categoryRank(c: string): number {
  const i = CATEGORY_ORDER.indexOf(c)
  return i < 0 ? CATEGORY_ORDER.length : i
}

/** Commands with keys in `preset`, grouped; `query` filters by title, category or key label. */
export function shortcutGroups(registry: CommandRegistry, preset: KeymapPreset, query = ''): ShortcutGroup[] {
  const byCat = new Map<string, ShortcutRow[]>()
  const q = query.trim()
  for (const cmd of registry.all()) {
    const specs = registry.keysFor(cmd.id, preset)
    if (specs.length === 0) continue
    if (q !== '') {
      const keyText = specs.map((s) => formatKeySpec(s, registry.platform)).join(' ')
      if (bestScore(q, [cmd.title, cmd.category, keyText]) < 0) continue
    }
    const list = byCat.get(cmd.category) ?? []
    list.push({ id: cmd.id, title: cmd.title, keys: specs })
    byCat.set(cmd.category, list)
  }
  return [...byCat.entries()]
    .sort(([a], [b]) => categoryRank(a) - categoryRank(b) || a.localeCompare(b))
    .map(([category, rows]) => ({ category, rows }))
}

/** Split groups into `n` columns with similar row counts (keeps groups whole, in order). */
export function balanceColumns<T extends { readonly rows: readonly unknown[] }>(groups: readonly T[], n: number): T[][] {
  const cols: T[][] = Array.from({ length: n }, () => [])
  const total = groups.reduce((sum, g) => sum + g.rows.length + 2, 0)
  const target = total / n
  let col = 0
  let filled = 0
  for (const g of groups) {
    const size = g.rows.length + 2
    if (col < n - 1 && filled > 0 && filled + size / 2 > target * (col + 1)) col++
    cols[col].push(g)
    filled += size
  }
  return cols
}
