import type { Ref, RefCallback } from 'react'

/** Assigns `value` to a callback or object ref. */
export function setRef<T>(ref: Ref<T> | undefined, value: T | null): void {
  if (typeof ref === 'function') ref(value)
  else if (ref) (ref as { current: T | null }).current = value
}

/** One callback ref that feeds several refs. */
export function mergeRefs<T>(...refs: ReadonlyArray<Ref<T> | undefined>): RefCallback<T> {
  return (value: T | null) => {
    for (const r of refs) setRef(r, value)
  }
}
