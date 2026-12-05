// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeTopLayer, hasOpenLayers } from './internal/layers'
import { ContextMenu } from './ContextMenu'
import { Menu, type MenuEntry } from './Menu'
import { MenuButton } from './MenuButton'

afterEach(cleanup)

function items(onSelect = vi.fn()): MenuEntry[] {
  return [
    { id: 'new', label: 'New world…', shortcut: 'Ctrl+Alt+N', onSelect: () => onSelect('new') },
    { id: 'open', label: 'Open…', shortcut: 'Ctrl+O', onSelect: () => onSelect('open') },
    { type: 'separator' },
    { id: 'disabled', label: 'Export clean copy…', disabled: true, onSelect: () => onSelect('disabled') },
    {
      id: 'mode',
      label: 'Save mode',
      submenu: [
        { id: 'preserve', label: 'Preserve', checked: true, radio: true, onSelect: () => onSelect('preserve') },
        { id: 'clean', label: 'Clean', checked: false, radio: true, onSelect: () => onSelect('clean') },
      ],
    },
    { id: 'close', label: 'Close world', onSelect: () => onSelect('close') },
  ]
}

function key(k: string, opts: Partial<KeyboardEventInit> = {}) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: k, ...opts })
}

describe('MenuButton + Menu keyboard and ARIA (UI-SPEC §23)', () => {
  it('opens on click with the first item focused and exposes menu roles', () => {
    render(<MenuButton label="File" items={items()} />)
    const trigger = screen.getByRole('button', { name: 'File' })
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(trigger)
    const menu = screen.getByRole('menu', { name: 'File' })
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(trigger.getAttribute('aria-controls')).toBe(menu.id)
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: /New world/ }))
    expect(screen.getByRole('menuitem', { name: /Export clean copy/ }).getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByRole('separator')).toBeTruthy()
    const parent = screen.getByRole('menuitem', { name: /Save mode/ })
    expect(parent.getAttribute('aria-haspopup')).toBe('menu')
    expect(parent.getAttribute('aria-expanded')).toBe('false')
  })

  it('moves with arrows (wrapping, skipping separators and disabled items), Home/End and type-ahead', () => {
    render(<MenuButton label="File" items={items()} />)
    fireEvent.click(screen.getByRole('button', { name: 'File' }))
    const name = () => document.activeElement?.textContent ?? ''
    key('ArrowDown')
    expect(name()).toMatch(/^Open/)
    key('ArrowDown') // skips the separator and the disabled item
    expect(name()).toMatch(/^Save mode/)
    key('ArrowDown')
    expect(name()).toMatch(/^Close world/)
    key('ArrowDown') // wraps
    expect(name()).toMatch(/^New world/)
    key('ArrowUp') // wraps back
    expect(name()).toMatch(/^Close world/)
    key('Home')
    expect(name()).toMatch(/^New world/)
    key('End')
    expect(name()).toMatch(/^Close world/)
    const clock = vi.spyOn(performance, 'now')
    clock.mockReturnValue(10_000)
    key('s')
    expect(name()).toMatch(/^Save mode/)
    clock.mockReturnValue(10_100) // within 600 ms: the buffer grows to "sa"
    key('a')
    expect(name()).toMatch(/^Save mode/)
    clock.mockReturnValue(11_000) // buffer reset
    key('o')
    expect(name()).toMatch(/^Open/)
    clock.mockRestore()
  })

  it('ArrowUp on the trigger opens with the last item focused', () => {
    render(<MenuButton label="File" items={items()} />)
    const trigger = screen.getByRole('button', { name: 'File' })
    trigger.focus()
    fireEvent.keyDown(trigger, { key: 'ArrowUp' })
    expect(document.activeElement?.textContent).toMatch(/^Close world/)
  })

  it('Enter activates the item, closes the menu and returns focus to the trigger', () => {
    const onSelect = vi.fn()
    const onMenuSelect = vi.fn()
    render(<MenuButton label="File" items={items(onSelect)} onSelect={onMenuSelect} />)
    const trigger = screen.getByRole('button', { name: 'File' })
    trigger.focus()
    fireEvent.click(trigger)
    key('ArrowDown')
    key('Enter')
    expect(onSelect).toHaveBeenCalledWith('open')
    expect(onMenuSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'open' }))
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
  })

  it('does not activate disabled items on click', () => {
    const onSelect = vi.fn()
    render(<MenuButton label="File" items={items(onSelect)} />)
    fireEvent.click(screen.getByRole('button', { name: 'File' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Export clean copy/ }))
    expect(onSelect).not.toHaveBeenCalled()
    expect(screen.getByRole('menu')).toBeTruthy()
  })

  it('Escape closes and returns focus to the trigger; Tab closes too', () => {
    render(<MenuButton label="File" items={items()} />)
    const trigger = screen.getByRole('button', { name: 'File' })
    trigger.focus()
    fireEvent.click(trigger)
    key('Escape')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
    fireEvent.click(trigger)
    key('Tab')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
  })

  it('opens submenus with ArrowRight and closes one level with ArrowLeft or Escape', () => {
    const onSelect = vi.fn()
    render(<MenuButton label="File" items={items(onSelect)} />)
    const trigger = screen.getByRole('button', { name: 'File' })
    trigger.focus()
    fireEvent.click(trigger)
    key('s')
    const parent = screen.getByRole('menuitem', { name: /Save mode/ })
    expect(document.activeElement).toBe(parent)
    key('ArrowRight')
    expect(parent.getAttribute('aria-expanded')).toBe('true')
    const sub = screen.getByRole('menu', { name: 'Save mode' })
    const preserve = screen.getByRole('menuitemradio', { name: 'Preserve' })
    expect(preserve.getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('menuitemradio', { name: 'Clean' }).getAttribute('aria-checked')).toBe('false')
    expect(document.activeElement).toBe(preserve)
    expect(sub.contains(document.activeElement)).toBe(true)
    key('ArrowLeft')
    expect(screen.queryByRole('menu', { name: 'Save mode' })).toBeNull()
    expect(document.activeElement).toBe(parent)
    // Escape closes only the submenu (topmost layer), then the menu.
    key('ArrowRight')
    expect(screen.getByRole('menu', { name: 'Save mode' })).toBeTruthy()
    key('Escape')
    expect(screen.queryByRole('menu', { name: 'Save mode' })).toBeNull()
    expect(screen.getByRole('menu', { name: 'File' })).toBeTruthy()
    expect(document.activeElement).toBe(parent)
    // Selecting inside the submenu closes every level.
    key('Enter')
    key('ArrowDown')
    key('Enter')
    expect(onSelect).toHaveBeenCalledWith('clean')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
  })

  it('closes on a press outside, but not on a press inside', () => {
    render(
      <>
        <MenuButton label="File" items={items()} />
        <div data-testid="outside">elsewhere</div>
      </>,
    )
    const trigger = screen.getByRole('button', { name: 'File' })
    fireEvent.click(trigger)
    fireEvent.pointerDown(screen.getByRole('menuitem', { name: /Open/ }))
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    fireEvent.pointerDown(screen.getByTestId('outside'))
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })

  it('exposes closeTopLayer() for the InputDispatcher Esc cascade', () => {
    render(<MenuButton label="File" items={items()} />)
    const trigger = screen.getByRole('button', { name: 'File' })
    fireEvent.click(trigger)
    expect(hasOpenLayers(['menu'])).toBe(true)
    act(() => {
      expect(closeTopLayer()).toBe(true)
    })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(closeTopLayer()).toBe(false)
  })

  it('reports ArrowLeft/ArrowRight out of a root menu for menubars', () => {
    const onNavigateOut = vi.fn()
    function Harness() {
      const [anchor, setAnchor] = useState<HTMLElement | null>(null)
      return (
        <>
          <button ref={setAnchor}>Edit</button>
          <Menu open anchor={anchor} items={items()} onClose={() => {}} onNavigateOut={onNavigateOut} aria-label="Edit" />
        </>
      )
    }
    render(<Harness />)
    key('ArrowRight') // first item has no submenu
    key('ArrowLeft')
    expect(onNavigateOut.mock.calls).toEqual([['right'], ['left']])
  })
})

describe('ContextMenu', () => {
  it('opens at a point with the context-menu width and closes on Escape', () => {
    const onClose = vi.fn()
    render(<ContextMenu position={{ x: 40, y: 50 }} items={items()} onClose={onClose} aria-label="Tile" />)
    const menu = screen.getByRole('menu', { name: 'Tile' })
    expect(menu.style.minWidth).toBe('220px')
    expect(document.activeElement?.textContent).toMatch(/^New world/)
    key('Escape')
    expect(onClose).toHaveBeenCalledWith('escape')
  })
})
