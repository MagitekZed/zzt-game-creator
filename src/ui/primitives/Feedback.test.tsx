// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Badge } from './Badge'
import { Button } from './Button'
import { Drawer } from './Drawer'
import { IconButton } from './IconButton'
import { Kbd, splitCombo } from './Kbd'
import { MenuButton } from './MenuButton'
import { Meter, meterLevel } from './Meter'
import { Popover } from './Popover'
import { ResizeHandle, resizeFromDelta } from './ResizeHandle'
import { Toasts, toastDuration, type ToastItem } from './Toasts'
import { Tooltip } from './Tooltip'

afterEach(cleanup)

describe('Tooltip (UI-SPEC §3.7)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('opens after the delay on hover, links aria-describedby, and closes on leave', () => {
    render(
      <Tooltip content="Play this board" shortcut="Ctrl+Enter">
        <button>Play</button>
      </Tooltip>,
    )
    const button = screen.getByRole('button', { name: 'Play' })
    fireEvent.pointerOver(button)
    expect(screen.queryByRole('tooltip')).toBeNull()
    act(() => {
      vi.advanceTimersByTime(399)
    })
    expect(screen.queryByRole('tooltip')).toBeNull()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    const tip = screen.getByRole('tooltip')
    expect(tip.textContent).toContain('Play this board')
    expect(tip.textContent).toContain('Ctrl')
    expect(button.getAttribute('aria-describedby')).toBe(tip.id)
    fireEvent.pointerOut(button)
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(button.getAttribute('aria-describedby')).toBeNull()
  })

  it('opens instantly when another tooltip closed less than 800 ms ago', () => {
    render(
      <>
        <Tooltip content="Undo">
          <button>U</button>
        </Tooltip>
        <Tooltip content="Redo">
          <button>R</button>
        </Tooltip>
      </>,
    )
    fireEvent.pointerOver(screen.getByText('U'))
    act(() => {
      vi.advanceTimersByTime(400)
    })
    fireEvent.pointerOut(screen.getByText('U'))
    fireEvent.pointerOver(screen.getByText('R'))
    expect(screen.getByRole('tooltip').textContent).toBe('Redo')
  })

  it('appears on keyboard focus and Escape dismisses it without moving focus', () => {
    render(
      <Tooltip content="Settings">
        <button>S</button>
      </Tooltip>,
    )
    const button = screen.getByText('S')
    fireEvent.keyDown(document.body, { key: 'Tab' }) // keyboard navigation → :focus-visible
    act(() => {
      button.focus()
    })
    expect(screen.getByRole('tooltip').textContent).toBe('Settings')
    fireEvent.keyDown(button, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(document.activeElement).toBe(button)
  })
})

describe('Button / IconButton', () => {
  it('disabled buttons stay focusable, ignore clicks and explain why', () => {
    vi.useFakeTimers()
    const onClick = vi.fn()
    render(
      <Button disabled disabledReason="Add a board first" onClick={onClick}>
        Delete board
      </Button>,
    )
    const b = screen.getByRole('button', { name: 'Delete board' })
    expect(b.getAttribute('aria-disabled')).toBe('true')
    fireEvent.keyDown(document.body, { key: 'Tab' }) // keyboard navigation → :focus-visible
    act(() => b.focus())
    expect(document.activeElement).toBe(b)
    expect(screen.getByRole('tooltip').textContent).toBe('Add a board first')
    fireEvent.click(b)
    fireEvent.keyDown(b, { key: 'Enter' })
    expect(onClick).not.toHaveBeenCalled()
    vi.useRealTimers()
  })

  it('icon buttons are named, expose aria-keyshortcuts and toggle state', () => {
    render(<IconButton icon={<svg />} label="Grid" shortcut="Ctrl+'" pressed onClick={() => {}} />)
    const b = screen.getByRole('button', { name: 'Grid' })
    expect(b.getAttribute('aria-pressed')).toBe('true')
    expect(b.getAttribute('aria-keyshortcuts')).toBe("Control+'")
  })
})

describe('Kbd', () => {
  it('splits chords, including the + key', () => {
    expect(splitCombo('Ctrl+Shift+K')).toEqual(['Ctrl', 'Shift', 'K'])
    expect(splitCombo('Ctrl++')).toEqual(['Ctrl', '+'])
    expect(splitCombo('+')).toEqual(['+'])
    expect(splitCombo('Shift+F10')).toEqual(['Shift', 'F10'])
  })

  it('renders one keycap per key with friendly names', () => {
    const { container } = render(<Kbd keys={['Control', 'ArrowUp', 'Escape']} />)
    const caps = Array.from(container.querySelectorAll('kbd kbd')).map((k) => k.textContent)
    expect(caps).toEqual(['Ctrl', '↑', 'Esc'])
  })
})

describe('Meter (§14.2)', () => {
  it('computes levels from thresholds', () => {
    expect(meterLevel(100, 150, 140)).toBe('normal')
    expect(meterLevel(140, 150, 140)).toBe('warn')
    expect(meterLevel(150, 150, 140)).toBe('block')
    expect(meterLevel(20000, 20000, 19000, 20001)).toBe('warn')
    expect(meterLevel(20001, 20000, 19000, 20001)).toBe('block')
  })

  it('is a role="meter" with value text, and a button when clickable', () => {
    const onClick = vi.fn()
    render(<Meter label="STATS" value={37} max={150} warnAt={140} valueText="37 of 150 stats" onClick={onClick} />)
    const m = screen.getByRole('meter', { name: 'STATS' })
    expect(m.getAttribute('aria-valuenow')).toBe('37')
    expect(m.getAttribute('aria-valuemax')).toBe('150')
    expect(m.getAttribute('aria-valuetext')).toBe('37 of 150 stats')
    expect(m.getAttribute('data-level')).toBe('normal')
    fireEvent.click(screen.getByRole('button', { name: /STATS: 37 of 150 stats/ }))
    expect(onClick).toHaveBeenCalled()
  })
})

describe('Badge', () => {
  it('renders presets with text and a title (never colour alone)', () => {
    render(<Badge preset="ns" />)
    const b = screen.getByText('NS')
    expect(b.getAttribute('title')).toBe('Non-standard')
  })
})

describe('ResizeHandle', () => {
  it('maps drag deltas to sizes per edge and clamps', () => {
    expect(resizeFromDelta(264, 20, 'right', 220, 360)).toBe(284) // LeftDock: handle on its right edge
    expect(resizeFromDelta(340, 20, 'left', 280, 480)).toBe(320) // RightDock: handle on its left edge
    expect(resizeFromDelta(240, -50, 'top', 160, 576)).toBe(290) // BottomDrawer: handle on its top edge
    expect(resizeFromDelta(264, 500, 'right', 220, 360)).toBe(360)
  })

  it('is a focusable separator resized with arrows, Home/End and reset by double-click', () => {
    function Dock() {
      const [w, setW] = useState(264)
      return <ResizeHandle edge="right" size={w} min={220} max={360} onResize={setW} onReset={() => setW(264)} aria-label="Resize left dock" />
    }
    render(<Dock />)
    const sep = screen.getByRole('separator', { name: 'Resize left dock' })
    expect(sep.getAttribute('aria-orientation')).toBe('vertical')
    fireEvent.keyDown(sep, { key: 'ArrowRight' })
    expect(sep.getAttribute('aria-valuenow')).toBe('272')
    fireEvent.keyDown(sep, { key: 'ArrowLeft', shiftKey: true })
    expect(sep.getAttribute('aria-valuenow')).toBe('240')
    fireEvent.keyDown(sep, { key: 'End' })
    expect(sep.getAttribute('aria-valuenow')).toBe('360')
    fireEvent.doubleClick(sep)
    expect(sep.getAttribute('aria-valuenow')).toBe('264')
  })
})

describe('Toasts (§3.7)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('uses the spec lifetimes', () => {
    expect(toastDuration({ id: 'a', message: 'x' })).toBe(4000)
    expect(toastDuration({ id: 'a', message: 'x', action: { label: 'Undo', onAction: () => {} } })).toBe(6000)
    expect(toastDuration({ id: 'a', message: 'x', kind: 'error' })).toBeNull()
    expect(toastDuration({ id: 'a', message: 'x', duration: 1000 })).toBe(1000)
  })

  function Stack({ initial }: { initial: ToastItem[] }) {
    const [list, setList] = useState(initial)
    return <Toasts toasts={list} onDismiss={(id) => setList((l) => l.filter((t) => t.id !== id))} />
  }

  it('auto-dismisses info toasts, keeps errors, pauses on hover and shows at most 3', () => {
    render(
      <Stack
        initial={[
          { id: '1', message: 'Oldest' },
          { id: '2', message: 'Saved CASTLE.ZZT' },
          { id: '3', message: 'Couldn’t write CASTLE.ZZT', kind: 'error' },
          { id: '4', message: 'Moved Cave to 5', action: { label: 'Undo', onAction: () => {} } },
        ]}
      />,
    )
    const region = screen.getByRole('region', { name: 'Notifications' })
    expect(region.getAttribute('aria-live')).toBe('polite')
    expect(screen.queryByText('Oldest')).toBeNull()
    expect(screen.getByRole('alert').textContent).toContain('Couldn’t write')
    fireEvent.pointerOver(region)
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    expect(screen.getByText('Saved CASTLE.ZZT')).toBeTruthy()
    fireEvent.pointerOut(region)
    act(() => {
      vi.advanceTimersByTime(4000)
    })
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(screen.queryByText('Saved CASTLE.ZZT')).toBeNull()
    // The oldest toast becomes visible once there is room again.
    expect(screen.getByText('Oldest')).toBeTruthy()
    expect(screen.getByText('Moved Cave to 5')).toBeTruthy()
    act(() => {
      vi.advanceTimersByTime(2000) // 6 s total for a toast with an action
    })
    act(() => {
      vi.advanceTimersByTime(200) // exit animation
    })
    expect(screen.queryByText('Moved Cave to 5')).toBeNull()
    expect(screen.getByRole('alert')).toBeTruthy()
  })

  it('later toasts still auto-dismiss after an action button was clicked: the clicked toast leaves under the pointer and focus (br-4)', () => {
    const add: { current: (t: ToastItem) => void } = { current: () => {} }
    function Host() {
      const [list, setList] = useState<ToastItem[]>([{ id: '1', message: 'The copy is new objects', action: { label: 'Copy 2 ignores', onAction: () => {} } }])
      add.current = (t) => setList((l) => [...l, t])
      return <Toasts toasts={list} onDismiss={(id) => setList((l) => l.filter((t) => t.id !== id))} />
    }
    render(<Host />)
    const region = screen.getByRole('region', { name: 'Notifications' })
    const button = screen.getByRole('button', { name: 'Copy 2 ignores' })
    // Pointer and keyboard focus on the action button (a click focuses it), then the click.
    fireEvent.pointerOver(button)
    act(() => button.focus())
    expect(region.contains(document.activeElement)).toBe(true)
    fireEvent.click(button)
    act(() => {
      vi.advanceTimersByTime(200) // exit animation: the clicked toast (and its focused button) is gone
    })
    expect(screen.queryByText('The copy is new objects')).toBeNull()
    expect(region.contains(document.activeElement)).toBe(false)
    // A later toast, with nothing hovered or focused on the stack, goes after its 6 s.
    act(() => add.current({ id: '2', message: "Deleted board 4 'Bears (copy)'.", action: { label: 'Undo', onAction: () => {} } }))
    expect(screen.getByText("Deleted board 4 'Bears (copy)'.")).toBeTruthy()
    act(() => {
      vi.advanceTimersByTime(6000)
    })
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(screen.queryByText("Deleted board 4 'Bears (copy)'.")).toBeNull()
  })

  it('a toast keeps waiting while another toast of the stack keeps the focus after one was dismissed (br-4)', () => {
    function Host() {
      const [list, setList] = useState<ToastItem[]>([
        { id: '1', message: 'First', action: { label: 'Do first', onAction: () => {} } },
        { id: '2', message: 'Second', action: { label: 'Do second', onAction: () => {} } },
      ])
      return <Toasts toasts={list} onDismiss={(id) => setList((l) => l.filter((t) => t.id !== id))} />
    }
    render(<Host />)
    const second = screen.getByRole('button', { name: 'Do second' })
    act(() => screen.getByRole('button', { name: 'Do first' }).focus())
    fireEvent.click(screen.getByRole('button', { name: 'Do first' }))
    // Focus moves on to the other toast's button (Tab): the stack is still in use, so nothing expires.
    act(() => second.focus())
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    expect(screen.getByText('Second')).toBeTruthy()
    act(() => second.blur())
    act(() => {
      vi.advanceTimersByTime(6000)
    })
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(screen.queryByText('Second')).toBeNull()
  })

  it('runs the action and dismisses', () => {
    const onAction = vi.fn()
    render(<Stack initial={[{ id: '1', message: 'Exits on the copy were cleared', action: { label: 'Keep them', onAction } }]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Keep them' }))
    expect(onAction).toHaveBeenCalled()
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(screen.queryByText('Exits on the copy were cleared')).toBeNull()
  })
})

describe('Popover', () => {
  function Overlays() {
    const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
    const [open, setOpen] = useState(false)
    return (
      <>
        <button ref={setAnchor} onClick={() => setOpen((o) => !o)}>
          Overlays
        </button>
        <button>Elsewhere</button>
        <Popover open={open} anchor={anchor} title="Overlays" width={300} onClose={() => setOpen(false)}>
          <button>Stat markers</button>
        </Popover>
      </>
    )
  }

  it('is a labelled non-modal dialog that takes focus, closes on Escape and returns focus', () => {
    render(<Overlays />)
    const trigger = screen.getByRole('button', { name: 'Overlays' })
    trigger.focus()
    fireEvent.click(trigger)
    const pop = screen.getByRole('dialog', { name: 'Overlays' })
    expect(pop.getAttribute('aria-modal')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Stat markers' }))
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('closes on outside press and when focus leaves', () => {
    render(<Overlays />)
    const trigger = screen.getByRole('button', { name: 'Overlays' })
    fireEvent.click(trigger)
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(trigger)
    const inner = screen.getByRole('button', { name: 'Stat markers' })
    fireEvent.blur(inner, { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('Drawer', () => {
  function Help() {
    const [open, setOpen] = useState(true)
    return (
      <div style={{ position: 'relative' }}>
        <Drawer open={open} side="right" size={520} title="Help" onClose={() => setOpen(false)}>
          <MenuButton label="Topics" items={[{ id: 'a', label: 'Elements' }]} />
          <button>Inside</button>
        </Drawer>
      </div>
    )
  }

  it('is a labelled region; Escape inside closes it, but an open menu closes first', async () => {
    render(<Help />)
    const region = screen.getByRole('region', { name: 'Help' })
    fireEvent.click(screen.getByRole('button', { name: 'Topics' }))
    const item = screen.getByRole('menuitem', { name: 'Elements' })
    fireEvent.keyDown(item, { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'Topics' }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByRole('region', { name: 'Help' })).toBe(region)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Inside' }), { key: 'Escape' })
    expect(region.getAttribute('data-state')).toBe('closed')
  })
})
