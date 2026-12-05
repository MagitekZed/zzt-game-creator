/**
 * Whether this environment can draw on a canvas: false without a DOM and
 * under jsdom (tests), where `getContext` is not implemented and logs an
 * error. Every canvas in the app checks this one function (q-11) and skips
 * drawing quietly when it is false.
 */
export function canUseCanvas(): boolean {
  if (typeof document === 'undefined') return false
  return typeof navigator === 'undefined' || !/jsdom/i.test(navigator.userAgent)
}
