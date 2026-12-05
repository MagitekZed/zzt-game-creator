/**
 * Keyboard navigation of the element palette's grid view (UI-SPEC §9.1: "A
 * grid view toggle shows 36×44 tiles, 6 columns"). Each group (header) is its
 * own grid, so ↑/↓ cross group boundaries at the same column.
 */

/** Grid view columns. */
export const GRID_COLUMNS = 6

/**
 * Grid view arrow keys (§9.1 grid of 6 columns; each group is its own grid):
 * ↓/↑ move one row, crossing into the next/previous group at the same column.
 * `lens` = entries per group. Returns the new flat index, or 'top' when ↑
 * leaves the first row of the first group.
 */
export function gridStep(lens: readonly number[], cur: number, dir: 1 | -1, cols: number = GRID_COLUMNS): number | 'top' {
  let g = 0
  let start = 0
  while (g < lens.length - 1 && cur >= start + lens[g]) {
    start += lens[g]
    g++
  }
  const len = lens[g] ?? 0
  const p = cur - start
  const col = p % cols
  if (dir === 1) {
    if (p + cols < len) return cur + cols
    if (p < Math.floor((len - 1) / cols) * cols) return start + len - 1 // a shorter last row below
    const next = lens[g + 1]
    return next ? start + len + Math.min(col, next - 1) : cur
  }
  if (p - cols >= 0) return cur - cols
  const prev = lens[g - 1]
  if (!prev) return 'top'
  return start - prev + Math.min(Math.floor((prev - 1) / cols) * cols + col, prev - 1)
}
