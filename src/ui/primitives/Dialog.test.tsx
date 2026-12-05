// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Button } from './Button'
import { ConfirmDialog } from './ConfirmDialog'
import { Dialog, type DialogCloseReason } from './Dialog'
import { MenuButton } from './MenuButton'

afterEach(cleanup)

function Harness({ onClose }: { onClose?: (r: DialogCloseReason) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>Open settings</button>
      <Dialog
        open={open}
        title="World settings"
        description="Name and starting inventory."
        onClose={(r) => {
          onClose?.(r)
          setOpen(false)
        }}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary">Save</Button>
          </>
        }
      >
        <label>
          Name <input aria-label="World name" />
        </label>
        <MenuButton label="Preset" items={[{ id: 'a', label: 'Alpha' }, { id: 'b', label: 'Beta' }]} />
      </Dialog>
    </>
  )
}

function tab(shift = false) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey: shift })
}

describe('Dialog (UI-SPEC §23: modal, focus trapped, Esc closes)', () => {
  it('is a labelled modal dialog that focuses its first field', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Open settings' }))
    const dialog = screen.getByRole('dialog', { name: 'World settings' })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.getAttribute('aria-describedby')).toBeTruthy()
    expect(document.getElementById(dialog.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Name and starting inventory.')
    expect(document.activeElement).toBe(screen.getByLabelText('World name'))
  })

  it('traps Tab and Shift+Tab inside the panel', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Open settings' }))
    const close = screen.getByRole('button', { name: 'Close' })
    const save = screen.getByRole('button', { name: 'Save' })
    save.focus()
    tab()
    expect(document.activeElement).toBe(close) // wrapped from last to first
    tab(true)
    expect(document.activeElement).toBe(save) // wrapped from first to last
  })

  it('pulls focus back when it escapes to the page behind', () => {
    render(<Harness />)
    const opener = screen.getByRole('button', { name: 'Open settings' })
    fireEvent.click(opener)
    opener.focus()
    const dialog = screen.getByRole('dialog')
    expect(dialog.contains(document.activeElement)).toBe(true)
  })

  it('lets focus into a menu opened from inside the dialog, and Escape closes the menu first', () => {
    const onClose = vi.fn()
    render(<Harness onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open settings' }))
    fireEvent.click(screen.getByRole('button', { name: 'Preset' }))
    const item = screen.getByRole('menuitem', { name: 'Alpha' })
    expect(document.activeElement).toBe(item)
    fireEvent.keyDown(item, { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'Preset' }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('menu')).toBeNull() // closing layers are aria-hidden during their exit animation
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledWith('escape')
  })

  it('closes on Escape and returns focus to the opener', async () => {
    const onClose = vi.fn()
    render(<Harness onClose={onClose} />)
    const opener = screen.getByRole('button', { name: 'Open settings' })
    opener.focus()
    fireEvent.click(opener)
    fireEvent.keyDown(screen.getByLabelText('World name'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledWith('escape')
    expect(document.activeElement).toBe(opener)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('closes on a scrim click, not on a click inside', () => {
    const onClose = vi.fn()
    render(<Harness onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open settings' }))
    const field = screen.getByLabelText('World name')
    fireEvent.pointerDown(field)
    fireEvent.click(field)
    expect(onClose).not.toHaveBeenCalled()
    const scrim = document.querySelector('[data-zgc-layer="dialog"] > [aria-hidden="true"]') as HTMLElement
    fireEvent.pointerDown(scrim)
    fireEvent.click(scrim)
    expect(onClose).toHaveBeenCalledWith('scrim')
  })
})

describe('ConfirmDialog', () => {
  it('is an alertdialog; danger focuses Cancel; Escape cancels; confirm confirms', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(
      <ConfirmDialog
        open
        tone="danger"
        title="Delete board 3?"
        message="Passages that lead here will point nowhere."
        confirmLabel="Delete board"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )
    const dialog = screen.getByRole('alertdialog', { name: 'Delete board 3?' })
    expect(dialog).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Delete board' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('focuses the confirm button by default', () => {
    render(<ConfirmDialog open title="Clear history?" confirmLabel="Clear" onConfirm={() => {}} onCancel={() => {}} />)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Clear' }))
  })
})
