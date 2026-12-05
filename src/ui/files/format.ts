/**
 * Plain-language time and size wording for the Home screen and dialogs.
 */

/** "just now", "3 min ago", "2 h ago", "yesterday", "4 days ago", or a date. */
export function relativeTime(t: number, now: number = Date.now()): string {
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.floor(h / 24)
  if (d === 1) return 'yesterday'
  if (d < 7) return `${d} days ago`
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' })
}

/** "14:32" */
export function clockTime(t: number): string {
  const d = new Date(t)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** "12 boards · edited 3 h ago · saved yesterday" (§15.1 card meta). */
export function recentMeta(e: { readonly boardCount: number; readonly editedAt: number; readonly savedAt: number | null; readonly unsaved: boolean }, now: number = Date.now()): string {
  const parts = [`${e.boardCount} board${e.boardCount === 1 ? '' : 's'}`, `edited ${relativeTime(e.editedAt, now)}`]
  if (e.savedAt === null) parts.push('not saved to a file yet')
  else parts.push(`saved ${relativeTime(e.savedAt, now)}${e.unsaved ? ', changed since' : ''}`)
  return parts.join(' · ')
}
