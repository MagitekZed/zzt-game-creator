// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Switch } from './Switch'

afterEach(cleanup)

function Overlay({ disabled, onChange }: { disabled?: boolean; onChange?: (v: boolean) => void }) {
  const [on, setOn] = useState(false)
  return (
    <Switch
      checked={on}
      disabled={disabled}
      label="Stat markers"
      description="Top-left triangle on tiles that have a stat"
      onChange={(v) => {
        onChange?.(v)
        setOn(v)
      }}
    />
  )
}

describe('Switch (UI-SPEC §3.7)', () => {
  it('is a labelled, described role="switch" button', () => {
    render(<Overlay />)
    const sw = screen.getByRole('switch', { name: 'Stat markers' })
    expect(sw.tagName).toBe('BUTTON')
    expect(sw.getAttribute('aria-checked')).toBe('false')
    const desc = document.getElementById(sw.getAttribute('aria-describedby') ?? '')
    expect(desc?.textContent).toBe('Top-left triangle on tiles that have a stat')
  })

  it('toggles on click (Space/Enter activate the native button) and on label click', () => {
    const onChange = vi.fn()
    render(<Overlay onChange={onChange} />)
    const sw = screen.getByRole('switch')
    fireEvent.click(sw)
    expect(sw.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByText('Stat markers'))
    expect(sw.getAttribute('aria-checked')).toBe('false')
    expect(onChange.mock.calls).toEqual([[true], [false]])
  })

  it('stays focusable but inert when disabled', () => {
    const onChange = vi.fn()
    render(<Overlay disabled onChange={onChange} />)
    const sw = screen.getByRole('switch')
    expect(sw.getAttribute('aria-disabled')).toBe('true')
    sw.focus()
    expect(document.activeElement).toBe(sw)
    fireEvent.click(sw)
    fireEvent.click(screen.getByText('Stat markers'))
    expect(onChange).not.toHaveBeenCalled()
    expect(sw.getAttribute('aria-checked')).toBe('false')
  })

  it('works without a visible label via aria-label', () => {
    render(<Switch checked aria-label="Grid" onChange={() => {}} />)
    expect(screen.getByRole('switch', { name: 'Grid' }).getAttribute('aria-checked')).toBe('true')
  })
})
