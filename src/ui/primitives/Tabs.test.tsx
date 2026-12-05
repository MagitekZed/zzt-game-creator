// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Segmented } from './Segmented'
import { TabPanel, Tabs, getTabId, getTabPanelId } from './Tabs'

afterEach(cleanup)

type Right = 'tile' | 'board' | 'stats'

function RightDockTabs({ activation, onChange }: { activation?: 'automatic' | 'manual'; onChange?: (v: Right) => void }) {
  const [tab, setTab] = useState<Right>('tile')
  return (
    <>
      <Tabs<Right>
        id="rightdock"
        aria-label="Inspector"
        value={tab}
        activation={activation}
        onChange={(v) => {
          onChange?.(v)
          setTab(v)
        }}
        items={[
          { id: 'tile', label: 'Tile' },
          { id: 'board', label: 'Board' },
          { id: 'stats', label: 'Stats' },
        ]}
      />
      {(['tile', 'board', 'stats'] as const).map((v) => (
        <TabPanel key={v} tabsId="rightdock" value={v} selected={tab === v}>
          {v} panel
        </TabPanel>
      ))}
    </>
  )
}

describe('Tabs (WAI-ARIA tabs, UI-SPEC §3.7)', () => {
  it('renders a tablist with linked tabs and panels', () => {
    render(<RightDockTabs />)
    const list = screen.getByRole('tablist', { name: 'Inspector' })
    expect(list).toBeTruthy()
    const tile = screen.getByRole('tab', { name: 'Tile' })
    expect(tile.getAttribute('aria-selected')).toBe('true')
    expect(tile.id).toBe(getTabId('rightdock', 'tile'))
    expect(tile.getAttribute('aria-controls')).toBe(getTabPanelId('rightdock', 'tile'))
    expect(tile.tabIndex).toBe(0)
    expect(screen.getByRole('tab', { name: 'Board' }).tabIndex).toBe(-1)
    const panel = screen.getByRole('tabpanel', { name: 'Tile' })
    expect(panel.textContent).toBe('tile panel')
    expect(screen.queryByText('board panel')).toBeNull()
  })

  it('arrow keys move focus and select (automatic activation), wrapping; Home/End jump', () => {
    render(<RightDockTabs />)
    const tile = screen.getByRole('tab', { name: 'Tile' })
    tile.focus()
    fireEvent.keyDown(tile, { key: 'ArrowRight' })
    const board = screen.getByRole('tab', { name: 'Board' })
    expect(document.activeElement).toBe(board)
    expect(board.getAttribute('aria-selected')).toBe('true')
    expect(board.tabIndex).toBe(0)
    expect(screen.getByRole('tabpanel').textContent).toBe('board panel')
    fireEvent.keyDown(board, { key: 'End' })
    expect(screen.getByRole('tab', { name: 'Stats' }).getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(tile)
    expect(tile.getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(tile, { key: 'ArrowLeft' })
    expect(screen.getByRole('tab', { name: 'Stats' }).getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Home' })
    expect(tile.getAttribute('aria-selected')).toBe('true')
  })

  it('manual activation moves focus only; Enter or Space selects', () => {
    const onChange = vi.fn()
    render(<RightDockTabs activation="manual" onChange={onChange} />)
    const tile = screen.getByRole('tab', { name: 'Tile' })
    tile.focus()
    fireEvent.keyDown(tile, { key: 'ArrowRight' })
    const board = screen.getByRole('tab', { name: 'Board' })
    expect(document.activeElement).toBe(board)
    expect(board.getAttribute('aria-selected')).toBe('false')
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.keyDown(board, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith('board')
    expect(board.getAttribute('aria-selected')).toBe('true')
  })

  it('skips disabled tabs', () => {
    const onChange = vi.fn()
    render(
      <Tabs
        id="t"
        value="a"
        onChange={onChange}
        items={[
          { id: 'a', label: 'A' },
          { id: 'b', label: 'B', disabled: true },
          { id: 'c', label: 'C' },
        ]}
      />,
    )
    const a = screen.getByRole('tab', { name: 'A' })
    a.focus()
    fireEvent.keyDown(a, { key: 'ArrowRight' })
    expect(onChange).toHaveBeenCalledWith('c')
    fireEvent.click(screen.getByRole('tab', { name: 'B' }))
    expect(onChange).not.toHaveBeenCalledWith('b')
  })
})

describe('Segmented (radiogroup)', () => {
  function ViewSwitch({ onChange }: { onChange?: (v: string) => void }) {
    const [v, setV] = useState<'board' | 'map'>('board')
    return (
      <Segmented
        aria-label="Center view"
        value={v}
        onChange={(n) => {
          onChange?.(n)
          setV(n)
        }}
        options={[
          { value: 'board', label: 'Board' },
          { value: 'map', label: 'Map' },
        ]}
      />
    )
  }

  it('exposes radios with roving tabindex', () => {
    render(<ViewSwitch />)
    expect(screen.getByRole('radiogroup', { name: 'Center view' })).toBeTruthy()
    const board = screen.getByRole('radio', { name: 'Board' })
    const map = screen.getByRole('radio', { name: 'Map' })
    expect(board.getAttribute('aria-checked')).toBe('true')
    expect(map.getAttribute('aria-checked')).toBe('false')
    expect(board.tabIndex).toBe(0)
    expect(map.tabIndex).toBe(-1)
  })

  it('arrow keys move focus and select (wrapping); click selects', () => {
    const onChange = vi.fn()
    render(<ViewSwitch onChange={onChange} />)
    const board = screen.getByRole('radio', { name: 'Board' })
    board.focus()
    fireEvent.keyDown(board, { key: 'ArrowRight' })
    const map = screen.getByRole('radio', { name: 'Map' })
    expect(document.activeElement).toBe(map)
    expect(map.getAttribute('aria-checked')).toBe('true')
    expect(map.tabIndex).toBe(0)
    fireEvent.keyDown(map, { key: 'ArrowDown' })
    expect(board.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(map)
    expect(onChange.mock.calls).toEqual([['map'], ['board'], ['map']])
  })
})
