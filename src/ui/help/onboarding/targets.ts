/**
 * Spotlight / anchor targets for the tutorial and tips. Other packages can
 * mark an element precisely with `data-tour="<id>"` (e.g. the Play button
 * `data-tour="play"`, an element palette row `data-tour="element:21"`);
 * otherwise we fall back to command buttons and region containers, so the
 * ring always lands somewhere sensible.
 */

export type TargetId =
  | 'board'
  | 'palette'
  | 'play'
  | 'save'
  | 'exits'
  | 'boards'
  | 'code'
  | 'inspector'
  | 'meters'
  | 'meter:stats'
  | 'world-chip'
  | 'coach-keys'
  | `element:${number}`

/**
 * CSS selectors tried in order for each target. A `text:<selector>|<text>`
 * entry matches elements of <selector> whose trimmed text equals <text>.
 */
/** The status bar's Limits chip (the meters folded below 1366 px). */
const LIMITS_CHIP = ['[data-region="statusBar"] [data-tour="limits"]', '[data-region="statusBar"] button[aria-label^="Limits"]']

export function targetSelectors(id: TargetId): string[] {
  const own = `[data-tour="${id}"]`
  if (id.startsWith('element:')) {
    const n = id.slice(8)
    return [own, `[data-element-id="${n}"]`, `[data-region="leftDock"] [data-element="${n}"]`, '[data-region="leftDock"]']
  }
  switch (id) {
    case 'board':
      return [own, '[data-region="board"]']
    case 'palette':
      return [own, '[data-region="leftDock"]']
    case 'play':
      return [own, '[data-command="playtest.board"]', '[data-region="topBar"] [aria-label^="Play"]', 'text:[data-region="topBar"] button|Play', '[data-region="topBar"]']
    case 'save':
      return [own, '[data-command="file.save"]', '[data-tour="world-chip"]', '[data-region="topBar"] button[aria-label^="World "]', '[data-region="topBar"]']
    case 'exits':
      return [own, '[data-region="rightDock"]']
    case 'boards':
      return [own, '[data-region="leftDock"]']
    case 'code':
      return [own, '[data-region="code"]', '[data-region="rightDock"]']
    case 'inspector':
      return [own, '[data-region="rightDock"]']
    // Below 1366 px the meters fold into one Limits chip (§14.2): point at it, not the whole bar (ba-8).
    case 'meters':
      return [own, '[data-meter]', '[data-region="statusBar"] [role="meter"]', ...LIMITS_CHIP, '[data-region="statusBar"]']
    case 'meter:stats':
      return [own, '[data-meter="stats"]', '[data-region="statusBar"] [role="meter"][aria-label="Stats"]', ...LIMITS_CHIP, '[data-region="statusBar"]']
    case 'world-chip':
      return [own, '[data-region="topBar"] button[aria-label^="World "]', '[data-region="topBar"]']
    case 'coach-keys':
      return [own]
    default:
      return [own]
  }
}

function visible(el: Element): boolean {
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

/** The first matching, visible element for a target, or null. */
export function resolveTarget(id: TargetId, root: ParentNode | null = typeof document === 'undefined' ? null : document): HTMLElement | null {
  if (!root) return null
  for (const entry of targetSelectors(id)) {
    const text = entry.startsWith('text:') ? entry.slice(entry.indexOf('|') + 1) : null
    const sel = text === null ? entry : entry.slice(5, entry.indexOf('|'))
    for (const el of root.querySelectorAll<HTMLElement>(sel)) {
      if ((text === null || el.textContent?.trim() === text) && visible(el)) return el
    }
  }
  return null
}
