/**
 * Input that has not reached the document yet (st-9): the Code panel pushes
 * typing to the store 300 ms after the last keystroke (or on blur), so a
 * chord that does not move focus (Ctrl+S, Ctrl+Enter) would otherwise save or
 * play the document without the last characters on screen.
 *
 * UI that buffers input registers a flusher while it is mounted; save, save
 * as, export and play call `flushPendingInput()` before they read
 * doc.world. Flushing writes through the normal doc API (one undoable
 * change), so nothing here bypasses history or the read-only lock.
 */

type Flusher = () => void

const flushers = new Set<Flusher>()

/** Register a flusher (e.g. the code editor's controller.flush); returns the unregister function. */
export function registerPendingInput(flush: Flusher): () => void {
  flushers.add(flush)
  return () => {
    flushers.delete(flush)
  }
}

/** Push every registered buffer's pending input into the document now. Errors are logged, never thrown. */
export function flushPendingInput(): void {
  for (const f of [...flushers]) {
    try {
      f()
    } catch (e) {
      console.error('flushPendingInput: a flusher failed', e)
    }
  }
}
