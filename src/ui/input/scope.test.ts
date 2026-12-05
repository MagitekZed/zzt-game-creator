import { describe, expect, it } from 'vitest'
import { isModalityKey, resolveScope } from './scope'
import type { ScopeInput } from './scope'
import type { KeyEventLike } from '../../state/commands'

const base: ScopeInput = { modalOpen: false, playtestActive: false, domScopes: [], editable: false }
const ev = (key: string, init: Partial<KeyEventLike> = {}): KeyEventLike => ({ key, code: key, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...init })

describe('resolveScope (§4.1 priority)', () => {
  it('defaults to board when nothing claims focus', () => {
    expect(resolveScope(base)).toBe('board')
  })

  it('modal dialog beats everything, then playtest', () => {
    expect(resolveScope({ ...base, modalOpen: true, playtestActive: true, domScopes: ['code'], editable: true })).toBe('dialog')
    expect(resolveScope({ ...base, playtestActive: true, domScopes: ['popover'] })).toBe('playtest')
  })

  it('popover > code > text > list > atlas > board regardless of nesting order', () => {
    expect(resolveScope({ ...base, domScopes: ['list', 'popover'] })).toBe('popover')
    expect(resolveScope({ ...base, domScopes: ['code'], editable: true })).toBe('code')
    expect(resolveScope({ ...base, domScopes: ['list'], editable: true })).toBe('text')
    expect(resolveScope({ ...base, domScopes: ['board', 'list'] })).toBe('list')
    expect(resolveScope({ ...base, domScopes: ['atlas'] })).toBe('atlas')
    expect(resolveScope({ ...base, domScopes: ['board'] })).toBe('board')
  })

  it('an editable target is text scope (code editors stay code)', () => {
    expect(resolveScope({ ...base, editable: true })).toBe('text')
    expect(resolveScope({ ...base, editable: true, domScopes: ['code', 'board'] })).toBe('code')
  })

  it('key layers add their scope (F-menu popover while focus stays on the board)', () => {
    expect(resolveScope({ ...base, domScopes: ['board'], layerScopes: ['popover'] })).toBe('popover')
  })

  it('data-scope="global" opts a region out of board keys; unknown scopes are ignored', () => {
    expect(resolveScope({ ...base, domScopes: ['global'] })).toBe('global')
    expect(resolveScope({ ...base, domScopes: ['sidebar'] })).toBe('board')
  })

  it('with no board on screen (Home) a would-be board scope is global; other scopes stay', () => {
    expect(resolveScope({ ...base, noBoard: true })).toBe('global')
    expect(resolveScope({ ...base, domScopes: ['board'], noBoard: true })).toBe('global')
    expect(resolveScope({ ...base, editable: true, noBoard: true })).toBe('text')
    expect(resolveScope({ ...base, modalOpen: true, noBoard: true })).toBe('dialog')
  })
})

describe('isModalityKey (§4.2)', () => {
  it('arrows, numpad 8/4/6/2, Tab, Enter and F1–F4 switch to keyboard modality', () => {
    for (const k of ['ArrowUp', 'ArrowLeft', 'Tab', 'Enter', 'F1', 'F4']) expect(isModalityKey(ev(k))).toBe(true)
    expect(isModalityKey(ev('8', { code: 'Numpad8' }))).toBe(true)
  })

  it('Space, letters, chords and F5 do not', () => {
    expect(isModalityKey(ev(' '))).toBe(false)
    expect(isModalityKey(ev('b'))).toBe(false)
    expect(isModalityKey(ev('F5'))).toBe(false)
    expect(isModalityKey(ev('ArrowUp', { ctrlKey: true }))).toBe(false)
  })
})
