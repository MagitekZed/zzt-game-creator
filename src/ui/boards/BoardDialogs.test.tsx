// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EXIT_EAST, EXIT_WEST } from '../../core/model'
import type { World } from '../../core/model'
import { E } from '../../core/elements'
import { createBoard } from '../../core/create'
import { serializeBrd } from '../../core/format'
import { setExit } from '../../core/ops'
import { appStore } from '../../state/store'
import { withStat, withTile, worldWithBoards } from '../../state/testUtils'
import type { DialogState } from '../../state/types'
import { BrdImportDialog, ClearBoardDialog, DeleteBoardDialog, TransferDialog, leadsHereText } from './BoardDialogs'
import { boardTitleText } from './names'

function load(world: World): void {
  const s = appStore.getState()
  for (const d of s.view.dialogs) s.view.closeDialog(d.id)
  s.doc.loadWorld(world, undefined, { fileName: null, mode: 'clean' })
}

const get = () => appStore.getState()
const dialog = (kind: string, props: Record<string, unknown>): DialogState => ({ id: 'd1', kind, modal: true, props })

function linkedWorld(): World {
  let w = worldWithBoards(4)
  const a = setExit(w, 1, EXIT_EAST, 2, { reciprocal: true })
  if (a.ok) w = a.world
  w = withStat(withTile(w, 3, 10, 10, E.PASSAGE, 0x1f), 3, { x: 10, y: 10, p3: 2, cycle: 0 })
  return w
}

beforeEach(() => load(linkedWorld()))
afterEach(cleanup)

describe('DeleteBoardDialog', () => {
  it('lists the links that will be cut and deletes with Cancel focused first', () => {
    const onClose = vi.fn()
    render(<DeleteBoardDialog dialog={dialog('deleteBoard', { boardIndex: 2 })} onClose={onClose} />)
    expect(screen.getByRole('alertdialog', { name: "Delete board 2 'Board 2'?" })).toBeTruthy()
    expect(screen.getByText(/1 passage and 1 exit lead here/)).toBeTruthy()
    const list = screen.getByRole('list', { name: 'Links that will be cut' })
    expect(list.textContent).toMatch(/1 · Board 1 — east exit/)
    expect(list.textContent).toMatch(/3 · Board 3 — passage at \(10, 10\)/)
    expect(document.activeElement?.textContent).toBe('Cancel')
    fireEvent.click(screen.getByRole('button', { name: 'Delete board' }))
    expect(onClose).toHaveBeenCalled()
    expect(get().doc.world.boards).toHaveLength(3)
    expect(get().doc.world.boards[1].info.exits[EXIT_EAST]).toBe(0)
  })

  it('refuses the title screen', () => {
    render(<DeleteBoardDialog dialog={dialog('deleteBoard', { boardIndex: 0 })} onClose={() => {}} />)
    expect(screen.getByText("The title screen can't be deleted")).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Delete board' }).getAttribute('aria-disabled')).toBe('true')
  })
})

describe('ClearBoardDialog', () => {
  it('clears the board keeping its settings unless asked', () => {
    const onClose = vi.fn()
    render(<ClearBoardDialog dialog={dialog('clearBoard', { boardIndex: 3 })} onClose={onClose} />)
    expect(screen.getByText(/Removes every tile and 1 stat\. The player returns to \(30,12\)\. Title and settings are kept\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox'))
    expect(screen.getByText(/Title and settings are reset too/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear board' }))
    expect(onClose).toHaveBeenCalled()
    expect(get().doc.world.boards[3].stats).toHaveLength(1)
    expect(boardTitleText(get().doc.world.boards[3])).toBe('')
  })
})

describe('.BRD transfer', () => {
  it('imports a .BRD handed in as bytes, as a new board or replacing one', () => {
    const bytes = serializeBrd({ ...createBoard('Lake'), info: { ...createBoard('Lake').info, exits: [0, 0, 5, 0] } }, 'clean')
    const onClose = vi.fn()
    render(<BrdImportDialog dialog={dialog('brdImport', { bytes, name: 'LAKE.BRD', boardIndex: 1 })} onClose={onClose} />)
    expect(screen.getByText('LAKE.BRD')).toBeTruthy()
    expect(screen.getByText(/'Lake' · 0 stats/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add as new board' }))
    expect(onClose).toHaveBeenCalled()
    const w = get().doc.world
    expect(w.boards).toHaveLength(5)
    expect(boardTitleText(w.boards[4])).toBe('Lake')
    expect(w.boards[4].info.exits[EXIT_WEST]).toBe(0)
  })

  it('reports a file that is not a board', () => {
    render(<BrdImportDialog dialog={dialog('brdImport', { bytes: new Uint8Array([7]), name: 'X.BRD' })} onClose={() => {}} />)
    expect(screen.getByRole('alert').textContent).toMatch(/2-byte length/)
    expect(screen.getByRole('button', { name: 'Add as new board' }).getAttribute('aria-disabled')).toBe('true')
  })

  it('exports a board as STEM.BRD through a download link', async () => {
    const created: string[] = []
    const urlApi = URL as unknown as { createObjectURL?: (b: Blob) => string; revokeObjectURL?: (u: string) => void }
    const prevCreate = urlApi.createObjectURL
    const prevRevoke = urlApi.revokeObjectURL
    urlApi.createObjectURL = () => 'blob:test'
    urlApi.revokeObjectURL = () => {}
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      created.push(this.download)
    })
    try {
      const onClose = vi.fn()
      render(<TransferDialog dialog={dialog('transfer', { tab: 'export', boardIndex: 1 })} onClose={onClose} />)
      const name = screen.getByRole('textbox', { name: 'File name' }) as HTMLInputElement
      expect(name.value).toBe('BOARD-1')
      fireEvent.change(name, { target: { value: 'my cave!' } })
      expect((screen.getByRole('textbox', { name: 'File name' }) as HTMLInputElement).value).toBe('MYCAVE')
      fireEvent.click(screen.getByRole('button', { name: 'Download MYCAVE.BRD' }))
      await waitFor(() => expect(created).toEqual(['MYCAVE.BRD']))
      expect(onClose).toHaveBeenCalled()
      expect(get().view.toasts.at(-1)?.message).toMatch(/Exported board 1 as MYCAVE\.BRD/)
    } finally {
      click.mockRestore()
      urlApi.createObjectURL = prevCreate
      urlApi.revokeObjectURL = prevRevoke
    }
  })

  it('switches between the Import and Export tabs', () => {
    render(<TransferDialog dialog={dialog('transfer', { tab: 'import', boardIndex: 2 })} onClose={() => {}} />)
    expect(screen.getByRole('tab', { name: 'Import' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByText(/Replace board 2 'Board 2'/)).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Export' }))
    expect(screen.getByRole('textbox', { name: 'File name' })).toBeTruthy()
  })
})

describe('leadsHereText (ba-14)', () => {
  it('agrees the verb with the total', () => {
    expect(leadsHereText(0, 1)).toBe('1 exit leads here.')
    expect(leadsHereText(1, 0)).toBe('1 passage leads here.')
    expect(leadsHereText(1, 1)).toBe('1 passage and 1 exit lead here.')
    expect(leadsHereText(0, 2)).toBe('2 exits lead here.')
    expect(leadsHereText(0, 0)).toBe('No exits or passages lead here.')
  })
})
