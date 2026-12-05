// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NumberField, evaluateNumberInput, formatNumberValue, parseNumberInput, type NumberFieldProps } from './NumberField'

afterEach(cleanup)

describe('parseNumberInput (decimal or $hex, UI-SPEC §3.7)', () => {
  it('accepts decimal and $hex / 0x hex in any case, signed, with spaces', () => {
    expect(parseNumberInput('12')).toBe(12)
    expect(parseNumberInput(' 007 ')).toBe(7)
    expect(parseNumberInput('-3')).toBe(-3)
    expect(parseNumberInput('+9')).toBe(9)
    expect(parseNumberInput('$0C')).toBe(12)
    expect(parseNumberInput('$ff')).toBe(255)
    expect(parseNumberInput('$1F')).toBe(31)
    expect(parseNumberInput('0x1f')).toBe(31)
    expect(parseNumberInput('0X7F')).toBe(127)
    expect(parseNumberInput('-$10')).toBe(-16)
    expect(parseNumberInput('$0')).toBe(0)
  })

  it('rejects everything else', () => {
    for (const bad of ['', ' ', '$', '0x', '1.5', '12a', 'abc', '$G1', '1e3', '--1', '$-1', '1 2', '½']) {
      expect(parseNumberInput(bad), JSON.stringify(bad)).toBeNull()
    }
  })

  it('formats decimal and padded upper-case hex', () => {
    expect(formatNumberValue(12)).toBe('12')
    expect(formatNumberValue(12, 'hex')).toBe('$0C')
    expect(formatNumberValue(255, 'hex')).toBe('$FF')
    expect(formatNumberValue(300, 'hex', 2)).toBe('$12C')
    expect(formatNumberValue(5, 'hex', 4)).toBe('$0005')
    expect(formatNumberValue(-16, 'hex')).toBe('-$10')
  })

  it('clamps or rejects out-of-range values', () => {
    expect(evaluateNumberInput('300', { min: 0, max: 255 })).toEqual({ ok: true, value: 255 })
    expect(evaluateNumberInput('-1', { min: 0, max: 255 })).toEqual({ ok: true, value: 0 })
    expect(evaluateNumberInput('$100', { min: 0, max: 255, clamp: false, format: 'hex' })).toEqual({
      ok: false,
      message: 'Must be between $00 and $FF.',
    })
    expect(evaluateNumberInput('x')).toMatchObject({ ok: false })
  })
})

function Field(props: Partial<NumberFieldProps> & { onCommit?: (v: number) => void }) {
  const { onCommit, ...rest } = props
  const [v, setV] = useState(props.value ?? 12)
  return (
    <NumberField
      aria-label="Colour"
      min={0}
      max={255}
      {...rest}
      value={v}
      onChange={(n) => {
        onCommit?.(n)
        setV(n)
      }}
    />
  )
}

describe('NumberField', () => {
  it('is a spinbutton showing the value in the chosen format', () => {
    render(<Field format="hex" />)
    const input = screen.getByRole('spinbutton', { name: 'Colour' }) as HTMLInputElement
    expect(input.value).toBe('$0C')
    expect(input.getAttribute('aria-valuenow')).toBe('12')
    expect(input.getAttribute('aria-valuemin')).toBe('0')
    expect(input.getAttribute('aria-valuemax')).toBe('255')
    expect(input.getAttribute('aria-valuetext')).toBe('12 ($0C)')
  })

  it('commits $hex on Enter and decimal on blur', () => {
    const onCommit = vi.fn()
    render(<Field onCommit={onCommit} />)
    const input = screen.getByRole('spinbutton') as HTMLInputElement
    fireEvent.change(input, { target: { value: '$1F' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onCommit).toHaveBeenLastCalledWith(31)
    expect(input.value).toBe('31')
    fireEvent.change(input, { target: { value: '200' } })
    fireEvent.blur(input)
    expect(onCommit).toHaveBeenLastCalledWith(200)
    expect(input.value).toBe('200')
  })

  it('shows an error caption for junk on Enter, and reverts it on blur', () => {
    const onCommit = vi.fn()
    render(<Field onCommit={onCommit} />)
    const input = screen.getByRole('spinbutton') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'zz' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onCommit).not.toHaveBeenCalled()
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const caption = document.getElementById(input.getAttribute('aria-describedby') ?? '')
    expect(caption?.textContent).toMatch(/whole number/)
    fireEvent.blur(input)
    expect(input.value).toBe('12')
    expect(input.getAttribute('aria-invalid')).toBeNull()
  })

  it('Escape reverts a draft (and is consumed), otherwise lets Escape through', () => {
    const outer = vi.fn()
    render(
      <div onKeyDown={(e) => outer(e.key)}>
        <Field />
      </div>,
    )
    const input = screen.getByRole('spinbutton') as HTMLInputElement
    fireEvent.change(input, { target: { value: '99' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(input.value).toBe('12')
    expect(outer).not.toHaveBeenCalled()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(outer).toHaveBeenCalledWith('Escape')
  })

  it('steps with arrows (Shift / PageUp = large step) and clamps to the range', () => {
    const onCommit = vi.fn()
    render(<Field value={250} onCommit={onCommit} />)
    const input = screen.getByRole('spinbutton') as HTMLInputElement
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(input.value).toBe('251')
    fireEvent.keyDown(input, { key: 'ArrowUp', shiftKey: true })
    expect(input.value).toBe('255')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(input.value).toBe('254')
    fireEvent.keyDown(input, { key: 'PageDown' })
    expect(input.value).toBe('244')
    fireEvent.change(input, { target: { value: '999' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(input.value).toBe('255')
    expect(onCommit.mock.calls.map((c) => c[0])).toEqual([251, 255, 254, 244, 255])
  })

  it('rejects out-of-range input with a caption when clamp is off', () => {
    render(<Field clamp={false} format="hex" />)
    const input = screen.getByRole('spinbutton') as HTMLInputElement
    fireEvent.change(input, { target: { value: '$100' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByText('Must be between $00 and $FF.')).toBeTruthy()
  })

  it('stepper buttons step and disable at the bounds', () => {
    render(<Field value={254} stepper />)
    const inc = screen.getByRole('button', { name: 'Increase' }) as HTMLButtonElement
    fireEvent.click(inc)
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('255')
    expect(inc.disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Decrease' }))
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('254')
  })
})
