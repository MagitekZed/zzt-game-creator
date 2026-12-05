/** Focus helpers shared by Dialog, Popover and Menu. */

const FOCUSABLE = [
  'a[href]',
  'area[href]',
  'button',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  'iframe',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]',
].join(',')

function isDisabled(el: HTMLElement): boolean {
  return (
    'disabled' in el && (el as HTMLButtonElement).disabled === true
  )
}

/** Elements in `root` reachable with Tab, in DOM order (tabIndex >= 0, enabled, not hidden/inert). */
export function getTabbables(root: Element): HTMLElement[] {
  const out: HTMLElement[] = []
  for (const el of root.querySelectorAll<HTMLElement>(FOCUSABLE)) {
    if (el.tabIndex < 0 || isDisabled(el)) continue
    if (el.closest('[hidden],[inert],[aria-hidden="true"]')) continue
    out.push(el)
  }
  return out
}

/** Focuses `preferred`, else the first tabbable in `root`, else `root` itself. */
export function focusInitial(root: HTMLElement, preferred?: HTMLElement | null): void {
  const target = preferred ?? getTabbables(root)[0] ?? root
  target.focus({ preventScroll: true })
}

/** The element that currently has focus, or null when focus is on <body>. */
export function activeElement(): HTMLElement | null {
  if (typeof document === 'undefined') return null
  const el = document.activeElement
  return el instanceof HTMLElement && el !== document.body ? el : null
}

/** Moves focus back to `el` if it is still in the document. */
export function restoreFocus(el: HTMLElement | null): void {
  if (el && el.isConnected) el.focus({ preventScroll: true })
}
