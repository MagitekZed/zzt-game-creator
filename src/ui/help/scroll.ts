/** Help drawer scrolling (a leaf module). */

/**
 * Scroll only the help's own content to `target` (its top below the sticky
 * breadcrumb, via scroll-margin-top). scrollIntoView would also scroll every
 * scrollable ancestor, the fixed AppShell included (bb-14).
 */
export function scrollWithin(root: HTMLElement, target: HTMLElement): void {
  const style = typeof getComputedStyle === 'function' ? getComputedStyle(target) : null
  const margin = parseFloat(style?.scrollMarginTop ?? '') || 0
  root.scrollTop += target.getBoundingClientRect().top - root.getBoundingClientRect().top - margin
}
