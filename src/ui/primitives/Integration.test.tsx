// @vitest-environment jsdom
/**
 * Cross-cutting contracts other WPs rely on: focus scopes seen by the WP0a
 * InputDispatcher, stacking of floating layers above dialogs/overlays,
 * aria-keyshortcuts spelling, and meter semantics.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode, useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { describeTarget, resolveScope } from '../input/scope'
import { Dialog } from './Dialog'
import { Drawer } from './Drawer'
import { regionProps } from '../input/focus'
import { floatingZIndex, pushZFloor } from './internal/layers'
import { toAriaKeyShortcuts } from './Kbd'
import { Menu } from './Menu'
import { MenuButton } from './MenuButton'
import { Meter } from './Meter'
import { Popover } from './Popover'
import { ResizeHandle } from './ResizeHandle'
import { Segmented } from './Segmented'
import { Tabs } from './Tabs'
import { toToastItem } from './Toasts'
import { Tooltip } from './Tooltip'
import type { Toast } from '../../state/types'

afterEach(cleanup)

/** The scope the WP0a dispatcher resolves for the focused element (no modal in the store, no key layers). */
function scopeOfFocus(): string {
  const info = describeTarget(document.activeElement)
  return resolveScope({ modalOpen: false, playtestActive: false, domScopes: info.domScopes, editable: info.editable })
}

describe('focus scopes for the InputDispatcher (UI-SPEC §4.1)', () => {
  it('a focused menu item is in the popover scope, not the board', () => {
    render(<MenuButton label="File" items={[{ id: 'a', label: 'Alpha' }]} />)
    fireEvent.click(screen.getByRole('button', { name: 'File' }))
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Alpha' }))
    expect(scopeOfFocus()).toBe('popover')
  })

  it('focus inside a popover is in the popover scope', () => {
    function P() {
      const ref = useRef<HTMLButtonElement | null>(null)
      return (
        <>
          <button ref={ref}>Overlays</button>
          <Popover open anchor={ref} aria-label="Overlays" onClose={() => {}}>
            <button>Grid</button>
          </Popover>
        </>
      )
    }
    render(<P />)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Grid' }))
    expect(scopeOfFocus()).toBe('popover')
  })

  it('focus inside a Dialog primitive is in the dialog scope even if the store has no dialog entry', () => {
    render(
      <Dialog open title="Rename" onClose={() => {}}>
        <button>Inside</button>
      </Dialog>,
    )
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Inside' }))
    expect(scopeOfFocus()).toBe('dialog')
  })

  it('arrow-key widgets (tabs, segmented, resize handle) opt out of the board scope', () => {
    render(
      <>
        <Tabs id="dock" value="tile" items={[{ id: 'tile', label: 'Tile' }, { id: 'board', label: 'Board' }]} onChange={() => {}} aria-label="Inspector" />
        <Segmented value="board" options={[{ value: 'board', label: 'Board' }, { value: 'map', label: 'Map' }]} onChange={() => {}} aria-label="View" />
        <ResizeHandle edge="right" size={264} min={200} max={400} onResize={() => {}} aria-label="Resize left dock" />
        <button>Plain chrome button</button>
      </>,
    )
    for (const el of [screen.getByRole('tab', { name: 'Tile' }), screen.getByRole('radio', { name: 'Board' }), screen.getByRole('separator')]) {
      el.focus()
      expect(scopeOfFocus(), el.getAttribute('role') ?? '').toBe('global')
    }
    screen.getByRole('button', { name: 'Plain chrome button' }).focus()
    expect(scopeOfFocus()).toBe('board') // WP0a default for plain chrome stays intact
  })
})

describe('stacking of floating layers (§3.5 z-layers)', () => {
  it('menus and tooltips opened inside a dialog stack above it', () => {
    function D() {
      const [open, setOpen] = useState(true)
      return (
        <Dialog open={open} title="Settings" onClose={() => setOpen(false)}>
          <MenuButton label="Preset" items={[{ id: 'm', label: 'Modern' }]} />
        </Dialog>
      )
    }
    render(<D />)
    fireEvent.click(screen.getByRole('button', { name: 'Preset' }))
    const menu = screen.getByRole('menu')
    expect(Number(menu.style.zIndex)).toBeGreaterThan(60)
    expect(floatingZIndex('tooltip')).toBeGreaterThan(Number(menu.style.zIndex))
  })

  it('a tooltip shown on keyboard focus inside a dialog stacks above it', () => {
    render(
      <Dialog open title="Export" onClose={() => {}}>
        <Tooltip content="Writes a .ZZT file">
          <button>Export</button>
        </Tooltip>
      </Dialog>,
    )
    fireEvent.keyDown(document.body, { key: 'Tab' })
    const button = screen.getByRole('button', { name: 'Export' })
    fireEvent.focus(button)
    expect(Number(screen.getByRole('tooltip').style.zIndex)).toBe(62)
  })

  it('keeps the stylesheet z-index without a dialog, and honours pushZFloor (playtest overlay)', () => {
    const anchor = document.createElement('button')
    document.body.appendChild(anchor)
    const { unmount } = render(<Menu open anchor={anchor} items={[{ id: 'a', label: 'A' }]} onClose={() => {}} aria-label="M" />)
    expect(screen.getByRole('menu').style.zIndex).toBe('')
    unmount()
    expect(floatingZIndex('menu')).toBeUndefined()
    const pop = pushZFloor(70)
    expect(floatingZIndex('menu')).toBe(71)
    expect(floatingZIndex('tooltip')).toBe(72)
    expect(floatingZIndex('dialog')).toBeUndefined()
    pop()
    pop() // idempotent
    expect(floatingZIndex('popover')).toBeUndefined()
    anchor.remove()
  })
})

describe('aria-keyshortcuts spelling', () => {
  it('uses ARIA key names', () => {
    expect(toAriaKeyShortcuts('Ctrl+Shift+K')).toBe('Control+Shift+K')
    expect(toAriaKeyShortcuts(['Shift', '1'])).toBe('Shift+1')
    expect(toAriaKeyShortcuts('Esc')).toBe('Escape')
    expect(toAriaKeyShortcuts('Ctrl++')).toBe('Control+Plus')
    expect(toAriaKeyShortcuts('Alt+Enter')).toBe('Alt+Enter')
    expect(toAriaKeyShortcuts('')).toBeUndefined()
    expect(toAriaKeyShortcuts(undefined)).toBeUndefined()
  })

  it('menu items expose them', () => {
    const anchor = document.createElement('button')
    document.body.appendChild(anchor)
    render(<Menu open anchor={anchor} items={[{ id: 's', label: 'Save', shortcut: 'Ctrl+S' }]} onClose={() => {}} aria-label="File" />)
    expect(screen.getByRole('menuitem', { name: /Save/ }).getAttribute('aria-keyshortcuts')).toBe('Control+S')
    anchor.remove()
  })
})

describe('Meter semantics', () => {
  it('keeps the details button outside role="meter" (its children are presentational)', () => {
    const onClick = vi.fn()
    render(<Meter label="BYTES" value={100} max={20000} onClick={onClick} />)
    const meter = screen.getByRole('meter', { name: 'BYTES' })
    const button = screen.getByRole('button', { name: /BYTES: 100 of 20000/ })
    expect(meter.contains(button)).toBe(false)
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})

describe('toToastItem (view slice → <Toasts>)', () => {
  it('accepts the store Toast type and maps the first runnable action', () => {
    const run = vi.fn()
    const store: Toast = { id: 't1', kind: 'success', message: 'Board deleted', actions: [{ label: 'Undo', commandId: 'edit.undo' }], durationMs: 6000, ts: 0 }
    const item = toToastItem(store, run)
    expect(item).toMatchObject({ id: 't1', kind: 'success', message: 'Board deleted', duration: 6000 })
    item.action?.onAction()
    expect(run).toHaveBeenCalledWith('edit.undo', undefined)
    const cb = vi.fn()
    const sticky = toToastItem({ id: 't2', kind: 'error', message: 'Save failed', actions: [{ label: 'Retry', run: cb }], durationMs: null })
    expect(sticky.duration).toBeNull()
    sticky.action?.onAction()
    expect(cb).toHaveBeenCalledTimes(1)
    // A command action without a runner is dropped rather than rendered as a dead button.
    expect(toToastItem({ id: 't3', message: 'x', actions: [{ label: 'Go', commandId: 'a.b' }] }).action).toBeUndefined()
  })
})

describe('Drawer root attributes', () => {
  it('forwards WP0a region/scope props to the region element', () => {
    render(
      <Drawer open side="bottom" size={240} title="Problems" {...regionProps('bottomDrawer')} data-scope="list">
        x
      </Drawer>,
    )
    const region = screen.getByRole('region', { name: 'Problems' })
    expect(region.getAttribute('data-region')).toBe('bottomDrawer')
    expect(region.getAttribute('data-scope')).toBe('list')
  })
})

describe('menus opened inside a popover (review ba-1)', () => {
  it("a MenuButton in a Popover opens its menu; the popover does not take the focus move as 'focus-out'", () => {
    const onClose = vi.fn()
    const onSelect = vi.fn()
    function Find() {
      const anchor = useRef<HTMLButtonElement | null>(null)
      return (
        <>
          <button ref={anchor} type="button">
            Find
          </button>
          <Popover open anchor={anchor} onClose={onClose} title="Find on board">
            <MenuButton label="Any element" items={[{ id: 'lion', label: 'Lion' }]} onSelect={onSelect} />
          </Popover>
        </>
      )
    }
    render(<Find />)
    const trigger = screen.getByRole('button', { name: 'Any element' })
    trigger.focus()
    fireEvent.click(trigger)
    const item = screen.getByRole('menuitem', { name: 'Lion' })
    expect(document.activeElement).toBe(item)
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(item)
    expect(onSelect).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Find on board' })).toBeTruthy()
  })
})

describe('focus management under StrictMode (review bb-5)', () => {
  it("a popover opened from the keyboard stays open through StrictMode's effect re-run, and returns focus when it unmounts", async () => {
    const onClose = vi.fn()
    render(
      <>
        <button type="button">Board</button>
        <button type="button" data-testid="play">
          Play
        </button>
      </>,
    )
    const board = screen.getByRole('button', { name: 'Board' })
    board.focus()
    const anchor = screen.getByTestId('play')
    const sheet = render(
      <StrictMode>
        <Popover open anchor={anchor} onClose={onClose} title="ZZT may crash during this test">
          <button type="button">Fix first</button>
        </Popover>
      </StrictMode>,
    )
    await Promise.resolve()
    expect(onClose).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Fix first' }))
    sheet.unmount()
    await Promise.resolve()
    expect(document.activeElement).toBe(board)
  })
})
