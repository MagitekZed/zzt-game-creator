/**
 * A tiny external store for values that change on every keystroke or caret
 * move (status line, outline highlight, preview), so only the components
 * that show them re-render.
 */

import { useSyncExternalStore } from 'react'

export interface Signal<T> {
  get(): T
  set(v: T): void
  subscribe(fn: () => void): () => void
}

export function createSignal<T>(initial: T, equals: (a: T, b: T) => boolean = Object.is): Signal<T> {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(v) {
      if (equals(value, v)) return
      value = v
      for (const l of [...listeners]) l()
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
  }
}

export function useSignal<T>(s: Signal<T>): T {
  return useSyncExternalStore(s.subscribe, s.get, s.get)
}

/** Shallow equality for flat records. */
export function shallowEqual<T extends object>(a: T, b: T): boolean {
  if (a === b) return true
  const ka = Object.keys(a) as (keyof T)[]
  if (ka.length !== Object.keys(b).length) return false
  return ka.every((k) => Object.is(a[k], b[k]))
}
