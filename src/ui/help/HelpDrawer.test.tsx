// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { CommandRegistry, CommandRegistryContext } from '../../state/commands'
import { keys } from '../../state/keymaps'
import { appStore } from '../../state/store'
import { DEFAULT_PREFS } from '../../state/slices/prefs'
import { createWorld } from '../../core/create'
import { TUTORIAL_WORLD_NAME } from './onboarding/tutorialStore'
import { ElementFactsCard } from './ElementFactsCard'
import { GlossaryTerm } from './GlossaryTerm'
import { HelpDrawer } from './HelpDrawer'
import { registerCommands } from './commands'

function renderDrawer() {
  const registry = new CommandRegistry({ getState: appStore.getState, platform: 'other' })
  registerCommands(registry)
  registry.register({ id: 'tool.pencil', title: 'Pencil', category: 'Tools', scope: 'board', keys: { modern: keys('B', 'Shift+1'), zzt: keys('Shift+1') }, run: () => {} })
  return render(
    <CommandRegistryContext.Provider value={registry}>
      <HelpDrawer />
    </CommandRegistryContext.Provider>,
  )
}

const topic = () => appStore.getState().view.layout.helpTopic

beforeEach(() => {
  act(() => {
    appStore.getState().view.closeHelp()
    appStore.getState().view.setLayout({ helpTopic: null })
  })
})

afterEach(() => cleanup())

describe('HelpDrawer', () => {
  it('renders nothing while closed and a labelled region when open', () => {
    const { container } = renderDrawer()
    expect(container.innerHTML).toBe('')
    act(() => appStore.getState().view.openHelp('start'))
    const region = screen.getByRole('region', { name: 'Help' })
    expect(region.getAttribute('data-region')).toBe('help')
    expect(region.getAttribute('data-scope')).toBe('global')
    expect(screen.getByRole('heading', { name: 'Getting started' })).toBeTruthy()
  })

  it('navigates with the nav column and goes back', () => {
    renderDrawer()
    act(() => appStore.getState().view.openHelp('start'))
    const nav = screen.getByRole('navigation', { name: 'Help topics' })
    fireEvent.click(within(nav).getByRole('button', { name: 'Limits explained' }))
    expect(topic()).toBe('limits')
    expect(screen.getByRole('heading', { name: 'Limits explained' })).toBeTruthy()
    expect(within(nav).getByRole('button', { name: 'Limits explained' }).getAttribute('aria-current')).toBe('page')
    fireEvent.click(within(nav).getByRole('button', { name: 'Glossary' }))
    expect(topic()).toBe('glossary')
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(topic()).toBe('limits')
  })

  it('renders ZZT help files and follows their links', () => {
    renderDrawer()
    act(() => appStore.getState().view.openHelp('oop:lang'))
    expect(screen.getByRole('heading', { name: 'ZZT-OOP language' })).toBeTruthy()
    expect(screen.getByText(/MIT License/)).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: /Tutorial\./ })[0])
    expect(topic()).toBe('oop:tutorial')
    expect(screen.getByText(/@BadGuy/)).toBeTruthy()
  })

  it('shows the help file as ZZT’s text window on request', () => {
    renderDrawer()
    act(() => appStore.getState().view.openHelp('elements:items'))
    fireEvent.click(screen.getByRole('switch', { name: 'View as in ZZT' }))
    const canvas = screen.getByRole('img', { name: /shown as ZZT’s text window/ })
    expect(canvas.tagName).toBe('CANVAS')
    // The nav column hides to make room for the 392 px window.
    expect(screen.queryByRole('navigation', { name: 'Help topics' })).toBeNull()
    fireEvent.keyDown(canvas, { key: 'ArrowDown' })
    expect(canvas.getAttribute('data-selected-line')).toBe('1')
  })

  it('searches across topics and opens a result', () => {
    renderDrawer()
    act(() => appStore.getState().view.openHelp('start'))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search help' }), { target: { value: 'lion' } })
    const result = screen.getAllByRole('button', { name: /Lion/ })[0]
    fireEvent.click(result)
    expect(topic()).toBe(`element:${E.LION}`)
    expect(screen.getByRole('region', { name: 'Engine facts: Lion' })).toBeTruthy()
    expect(screen.getByText('From ZZT’s help')).toBeTruthy()
  })

  it('Enter in search opens the best hit; Escape clears the query first', () => {
    renderDrawer()
    act(() => appStore.getState().view.openHelp('start'))
    const input = screen.getByRole('searchbox', { name: 'Search help' })
    fireEvent.change(input, { target: { value: 'B-SIZE-1' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(topic()).toBe('rules#B-SIZE-1')
    fireEvent.change(input, { target: { value: 'gem' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect((input as HTMLInputElement).value).toBe('')
    expect(appStore.getState().view.layout.helpOpen).toBe(true)
  })

  it('lists registry keys for the active preset and previews other presets', () => {
    renderDrawer()
    act(() => appStore.getState().view.openHelp('keys'))
    expect(screen.getByRole('heading', { name: 'Keyboard map' })).toBeTruthy()
    expect(screen.getByText('Pencil')).toBeTruthy()
    expect(screen.getByText('Help on this')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'ZZT 3.2' }))
    expect(screen.getByText('Help on this')).toBeTruthy()
    // Pencil has no plain-letter key in the ZZT 3.2 preset, only Shift+1.
    expect(screen.queryByText('B')).toBeNull()
  })

  it('a flashed entry scrolls the help content only, never its ancestors (bb-14)', () => {
    const proto = Element.prototype as { scrollIntoView?: unknown }
    const had = Object.prototype.hasOwnProperty.call(proto, 'scrollIntoView')
    const saved = proto.scrollIntoView
    let calls = 0
    proto.scrollIntoView = () => {
      calls++
    }
    try {
      renderDrawer()
      act(() => appStore.getState().view.openHelp('rule:B-SIZE-1'))
      expect(document.querySelector('[data-anchor="B-SIZE-1"]')).toBeTruthy()
      expect(calls).toBe(0)
    } finally {
      if (had) proto.scrollIntoView = saved
      else delete proto.scrollIntoView
    }
  })

  it('shows the rule page at a bare rule id and the about page with the notices', () => {
    renderDrawer()
    act(() => appStore.getState().view.openHelp('L30'))
    expect(screen.getByRole('heading', { name: 'Engine rules' })).toBeTruthy()
    expect(screen.getByText('Bad command')).toBeTruthy()
    act(() => appStore.getState().view.openHelp('licences'))
    expect(screen.getByRole('heading', { name: 'About & licences' })).toBeTruthy()
    expect(screen.getAllByText(/Adrian Siekierka/).length).toBeGreaterThan(0)
  })
})

describe('Getting started › Start the tutorial (r4-9)', () => {
  afterEach(() => {
    act(() => {
      appStore.getState().prefs.set('onboarding', DEFAULT_PREFS.onboarding)
      appStore.getState().view.setScreen('editor')
    })
  })

  it('on Home runs help.restartTutorial: creates MYFIRST, opens the editor and starts the tour there (xp-5)', () => {
    act(() => {
      const s = appStore.getState()
      s.doc.loadWorld(createWorld(), undefined, { fileName: 'OTHER.ZZT', mode: 'clean' })
      s.prefs.set('onboarding', DEFAULT_PREFS.onboarding)
      s.view.setScreen('home')
      s.view.openHelp('start')
    })
    renderDrawer()
    fireEvent.click(screen.getByRole('button', { name: 'Start the tutorial' }))
    const s = appStore.getState()
    expect(s.view.screen).toBe('editor')
    expect(s.doc.world.info.name).toBe(TUTORIAL_WORLD_NAME)
    expect(s.prefs.onboarding.tourStep).toBe(0)
  })
})

describe('ElementFactsCard and GlossaryTerm', () => {
  it('shows engine facts from core', () => {
    render(<ElementFactsCard elementId={E.DUPLICATOR} />)
    const card = screen.getByRole('region', { name: 'Engine facts: Duplicator' })
    expect(within(card).getByText(/Element 12/)).toBeTruthy()
    expect(within(card).getByText('duplicator')).toBeTruthy()
    expect(within(card).getByText(/Duplication rate 0–8/)).toBeTruthy()
    expect(within(card).getByRole('img', { name: /Duplicator glyph/ })).toBeTruthy()
  })

  it('a glossary term opens Help at its entry', () => {
    render(<GlossaryTerm term="stat">stats</GlossaryTerm>)
    fireEvent.click(screen.getByRole('button', { name: 'stats' }))
    expect(appStore.getState().view.layout).toMatchObject({ helpOpen: true, helpTopic: 'glossary#stat' })
  })
})
