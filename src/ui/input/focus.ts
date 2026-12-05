/**
 * Focus regions (UI-SPEC §4.1): F6 / Shift+F6 cycle Board → RightDock →
 * BottomDrawer → LeftDock → ToolRail → TopBar; Esc returns focus to the
 * board. Regions are marked with `data-region` (see regionProps).
 */

export type Region =
  | 'board'
  | 'rightDock'
  | 'code'
  | 'drawer'
  | 'leftDock'
  | 'toolRail'
  | 'topBar'
  | 'help'
  | 'statusBar'
  | 'centerHeader'
  | (string & {})

/** F6 order (§4.1). The Code panel stands in for the RightDock while open; missing regions are skipped. */
export const REGION_CYCLE: readonly Region[] = Object.freeze(['board', 'rightDock', 'code', 'drawer', 'leftDock', 'toolRail', 'topBar'])

export function regionProps(r: Region): { 'data-region': Region } {
  return { 'data-region': r }
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable]:not([contenteditable="false"])'

function doc(): Document | null {
  return typeof document === 'undefined' ? null : document
}

/** The region containing document.activeElement, or null. */
export function currentRegion(): Region | null {
  const d = doc()
  const el = d?.activeElement
  if (!d || !el || el === d.body) return null
  return el.closest('[data-region]')?.getAttribute('data-region') ?? null
}

/** Marks a region's preferred F6 landing spot (e.g. a drawer's tab list) when it is not its first control. */
export const REGION_ENTRY_ATTR = 'data-region-entry'

/**
 * Where F6 lands inside `root` (§4.1): the [data-region-entry] element (or
 * its first stop) when marked, else the first control Tab would reach,
 * skipping resize handles (role=separator: arrows there resize the panel)
 * and roving items taken out of the tab order (tabindex=-1, e.g. the
 * unselected tabs). Null when nothing inside is focusable.
 */
export function regionEntry(root: Element): HTMLElement | null {
  const entry = root.querySelector<HTMLElement>(`[${REGION_ENTRY_ATTR}]`)
  const scope = entry ?? root
  if (entry?.matches(FOCUSABLE)) return entry
  const all = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE))
  const stop = all.find((el) => el.getAttribute('tabindex') !== '-1' && el.getAttribute('role') !== 'separator')
  return stop ?? all.find((el) => el.getAttribute('role') !== 'separator') ?? all[0] ?? entry ?? null
}

/** Move focus into a region: the region element if focusable, else its entry (see regionEntry). */
export function focusRegion(r: Region): boolean {
  const d = doc()
  if (!d) return false
  const root = d.querySelector<HTMLElement>(`[data-region="${r}"]`)
  if (!root) return false
  let target: HTMLElement = root
  if (!root.matches(FOCUSABLE) && !root.hasAttribute('tabindex')) {
    target = regionEntry(root) ?? root
    if (target === root) root.setAttribute('tabindex', '-1')
  }
  target.focus({ preventScroll: true })
  return d.activeElement === target
}

/** F6 / Shift+F6. Returns the region focused, or null. */
export function cycleRegion(dir: 1 | -1): Region | null {
  const d = doc()
  if (!d) return null
  const present = REGION_CYCLE.filter((r) => d.querySelector(`[data-region="${r}"]`) !== null)
  if (present.length === 0) return null
  const cur = currentRegion()
  let start = cur === null ? -1 : present.indexOf(cur)
  if (start < 0) start = dir > 0 ? -1 : present.length
  for (let k = 1; k <= present.length; k++) {
    const next = present[(((start + dir * k) % present.length) + present.length) % present.length]
    if (focusRegion(next)) return next
  }
  return null
}

export function focusBoard(): boolean {
  return focusRegion('board')
}
