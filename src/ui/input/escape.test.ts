import { afterEach, describe, expect, it, vi } from 'vitest'
import { storeWith, withTile } from '../../state/testUtils'
import { rectSelection } from '../../state/slices/editor'
import type { PromptState, Scope } from '../../state/types'
import { ESC_HINT, runEscapeCascade } from './escape'
import type { EscapeEnv } from './escape'
import { clearKeyLayers, closeTopTransient, pushKeyLayer } from './layers'

afterEach(() => clearKeyLayers())

function envFor(store: ReturnType<typeof storeWith>, overrides: Partial<EscapeEnv> = {}, scope: Scope = 'board'): EscapeEnv {
  return {
    get: store.getState,
    scope,
    closeTransient: closeTopTransient,
    cancelGesture: () => false,
    region: () => 'board',
    focusBoard: () => true,
    ...overrides,
  }
}

describe('Esc cascade (§4.3)', () => {
  it('does one thing per press, in order', () => {
    const store = storeWith()
    const close = vi.fn()
    pushKeyLayer({ id: 'ctx', close })
    store.getState().editor.setLeader('O')
    store.getState().editor.setShapeAnchor({ x: 3, y: 3, tool: 'line' })
    store.getState().editor.setSelection(rectSelection({ x: 2, y: 2 }, { x: 4, y: 4 }))
    store.getState().editor.setMode('text')
    const env = envFor(store)

    expect(runEscapeCascade(env)).toBe('transient')
    expect(close).toHaveBeenCalledOnce()
    expect(runEscapeCascade(env)).toBe('transient')
    expect(store.getState().editor.leader).toBeNull()
    expect(runEscapeCascade(env)).toBe('gesture')
    expect(store.getState().editor.shapeAnchor).toBeNull()
    expect(runEscapeCascade(env)).toBe('selection')
    expect(store.getState().editor.selection).toBeNull()
    expect(runEscapeCascade(env)).toBe('mode')
    expect(store.getState().editor.mode).toBe('normal')
    expect(runEscapeCascade(env)).toBe('hint')
    expect(store.getState().view.hud?.text).toBe(ESC_HINT)
  })

  it('cancels a pointer gesture through the editor service before anything else on the board', () => {
    const store = storeWith()
    store.getState().editor.setSelection(rectSelection({ x: 2, y: 2 }, { x: 4, y: 4 }))
    const cancelGesture = vi.fn(() => true)
    expect(runEscapeCascade(envFor(store, { cancelGesture }))).toBe('gesture')
    expect(store.getState().editor.selection).not.toBeNull()
  })

  it('closes the command palette as a transient', () => {
    const store = storeWith()
    store.getState().view.openPalette()
    expect(runEscapeCascade(envFor(store))).toBe('transient')
    expect(store.getState().view.paletteOpen).toBe(false)
  })

  it('cancels a placement prompt from any scope (inspector field)', () => {
    const store = storeWith()
    store.getState().doc.begin('Place')
    store.setState((s) => ({ editor: { ...s.editor, placementPrompt: { ref: { boardIndex: 0, x: 5, y: 5 }, element: 41, fields: ['p1'], step: 0 } } }))
    expect(runEscapeCascade(envFor(store, { region: () => 'rightDock' }, 'text'))).toBe('gesture')
    expect(store.getState().editor.placementPrompt).toBeNull()
    expect(store.getState().doc.txn).toBeNull()
  })

  it('keeps an Essentials passage with its destination (the popover prompt); cancels it in Always mode (§10.4)', () => {
    const passagePrompt: PromptState = { ref: { boardIndex: 0, x: 5, y: 5 }, element: 11, fields: ['board'], step: 0 }
    const store = storeWith()
    store.getState().prefs.set('placementPrompts', 'essentials')
    store.getState().doc.begin('Place')
    store.getState().doc.update((w) => withTile(w, 0, 5, 5, 11, 0x1f))
    store.setState((s) => ({ editor: { ...s.editor, placementPrompt: passagePrompt } }))
    expect(runEscapeCascade(envFor(store))).toBe('gesture')
    expect(store.getState().editor.placementPrompt).toBeNull()
    expect(store.getState().doc.txn).toBeNull()
    expect(store.getState().history.past.length).toBe(1) // committed, not cancelled

    const zzt = storeWith()
    zzt.getState().prefs.set('placementPrompts', 'always')
    zzt.getState().doc.begin('Place')
    zzt.getState().doc.update((w) => withTile(w, 0, 5, 5, 11, 0x1f))
    zzt.setState((s) => ({ editor: { ...s.editor, placementPrompt: passagePrompt } }))
    expect(runEscapeCascade(envFor(zzt))).toBe('gesture')
    expect(zzt.getState().editor.placementPrompt).toBeNull()
    expect(zzt.getState().history.past.length).toBe(0)
    expect(zzt.getState().doc.world.boards[0].elements[(5 - 1) * 60 + (5 - 1)]).not.toBe(11)
  })

  it('focus in unscoped chrome (scope resolves to board) still returns to the board (review fix)', () => {
    const store = storeWith()
    const focusBoard = vi.fn(() => true)
    expect(runEscapeCascade(envFor(store, { region: () => 'toolRail', focusBoard }, 'board'))).toBe('focus')
    expect(focusBoard).toHaveBeenCalledOnce()
    // Already on the board: the hint.
    expect(runEscapeCascade(envFor(store, { region: () => 'board', focusBoard }, 'board'))).toBe('hint')
  })

  it('outside the board: board steps are skipped, drawers close, focus returns', () => {
    const store = storeWith()
    store.getState().editor.setSelection(rectSelection({ x: 2, y: 2 }, { x: 4, y: 4 }))
    store.getState().view.openDrawer('problems')
    const focusBoard = vi.fn(() => true)
    expect(runEscapeCascade(envFor(store, { region: () => 'drawer', focusBoard }, 'list'))).toBe('drawer')
    expect(store.getState().view.layout.drawer.open).toBe(false)
    expect(focusBoard).toHaveBeenCalled()
    expect(store.getState().editor.selection).not.toBeNull()

    store.getState().view.openHelp('tools')
    expect(runEscapeCascade(envFor(store, { region: () => 'help', focusBoard }, 'list'))).toBe('drawer')
    expect(store.getState().view.layout.helpOpen).toBe(false)

    expect(runEscapeCascade(envFor(store, { region: () => 'rightDock', focusBoard }, 'text'))).toBe('focus')
  })
})
