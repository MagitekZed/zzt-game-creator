import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPendingInput, registerPendingInput } from './pendingInput'
import { storeWith } from './testUtils'

describe('pendingInput (st-9: save and play include the last ≤300 ms of typing)', () => {
  const unregister: Array<() => void> = []
  afterEach(() => {
    for (const u of unregister.splice(0)) u()
  })

  it('calls every registered flusher until it is unregistered; a failing flusher does not stop the others', () => {
    const a = vi.fn()
    const bad = vi.fn(() => {
      throw new Error('boom')
    })
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    unregister.push(registerPendingInput(bad))
    const offA = registerPendingInput(a)
    flushPendingInput()
    expect(a).toHaveBeenCalledTimes(1)
    expect(bad).toHaveBeenCalledTimes(1)
    offA()
    flushPendingInput()
    expect(a).toHaveBeenCalledTimes(1)
    err.mockRestore()
  })

  it('playtest.start flushes pending input before it reads the document', () => {
    const store = storeWith()
    const seen: number[] = []
    unregister.push(registerPendingInput(() => seen.push(store.getState().doc.rev)))
    store.getState().playtest.start('world')
    expect(seen).toHaveLength(1)
  })

  it('files.save flushes pending input first', async () => {
    const store = storeWith()
    store.setState((s) => ({ view: { ...s.view, screen: 'editor' } }))
    const flush = vi.fn()
    unregister.push(registerPendingInput(flush))
    await store.getState().files.save()
    expect(flush).toHaveBeenCalled()
  })
})
