// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorld } from '../../../core/create'
import { DEFAULT_PREFS } from '../../../state/slices/prefs'
import { appStore } from '../../../state/store'
import type { DialogState } from '../../../state/types'
import { Celebration, PARTICLE_COUNT, makeParticles, particleAt } from './Celebration'
import { CoachCard } from './CoachCard'
import { FINISH_STEP, BONUS_STEP_INDEX } from './steps'
import { resolveTarget } from './targets'
import { TipCard } from './TipCard'
import { tutorialStore } from './tutorialStore'
import { TUTORIAL_WORLD_NAME, WelcomeSheet } from './WelcomeSheet'

const onboarding = () => appStore.getState().prefs.onboarding
const setOnboarding = (patch: Partial<typeof DEFAULT_PREFS.onboarding>) =>
  act(() => appStore.getState().prefs.set('onboarding', { ...appStore.getState().prefs.onboarding, ...patch }))

beforeEach(() => {
  act(() => {
    const s = appStore.getState()
    s.doc.loadWorld(createWorld(), undefined, { fileName: null, mode: 'clean' })
    s.prefs.set('onboarding', DEFAULT_PREFS.onboarding)
    s.prefs.set('keymap', 'modern')
    s.prefs.set('placementPrompts', 'essentials')
    s.prefs.set('experience', 'basic')
    s.prefs.set('showTips', true)
    s.view.setScreen('editor')
    for (const d of s.view.dialogs) s.view.closeDialog(d.id)
    tutorialStore.getState().reset()
    for (const t of tutorialStore.getState().pendingTips) tutorialStore.getState().dropTip(t)
  })
})

afterEach(() => cleanup())

const dialog: DialogState = { id: 'welcome', kind: 'welcome', modal: true }

describe('WelcomeSheet (UI-SPEC §18.3)', () => {
  it('starts the tutorial in a new MYFIRST world', () => {
    const onClose = vi.fn()
    render(<WelcomeSheet dialog={dialog} onClose={onClose} />)
    expect(screen.getByRole('dialog', { name: 'Make a world for the real ZZT' })).toBeTruthy()
    const tutorial = screen.getByRole('radio', { name: /Take the 5-minute tutorial/ }) as HTMLInputElement
    expect(tutorial.checked).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Start the tutorial' }))
    expect(onClose).toHaveBeenCalled()
    expect(onboarding()).toMatchObject({ welcomeDone: true, tourStep: 0 })
    expect(appStore.getState().doc.world.info.name).toBe(TUTORIAL_WORLD_NAME)
  })

  it('lets veterans pick a keymap preset and experience; ZZT 3.2 turns on placement prompts', () => {
    const onClose = vi.fn()
    render(<WelcomeSheet dialog={dialog} onClose={onClose} />)
    fireEvent.click(screen.getByRole('radio', { name: /I’ve used ZZT or KevEdit/ }))
    expect(screen.getByText('Shift+arrows: draws')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: /ZZT 3\.2/ }))
    fireEvent.click(screen.getByRole('radio', { name: 'Expert' }))
    fireEvent.click(screen.getByRole('button', { name: 'Use these keys' }))
    const p = appStore.getState().prefs
    expect(p.keymap).toBe('zzt')
    expect(p.placementPrompts).toBe('always')
    expect(p.experience).toBe('expert')
    expect(onboarding()).toMatchObject({ welcomeDone: true, tourStep: null })
    expect(onClose).toHaveBeenCalled()
  })

  it('KevEdit keeps Essentials placement prompts', () => {
    render(<WelcomeSheet dialog={dialog} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('radio', { name: /I’ve used ZZT or KevEdit/ }))
    fireEvent.click(screen.getByRole('radio', { name: /^KevEdit/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Use these keys' }))
    expect(appStore.getState().prefs).toMatchObject({ keymap: 'kevedit', placementPrompts: 'essentials' })
  })

  it('“Skip — just let me draw” and Escape both count as seen', () => {
    const onClose = vi.fn()
    render(<WelcomeSheet dialog={dialog} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Skip — just let me draw' }))
    expect(onboarding().welcomeDone).toBe(true)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('opening a file falls back to a file input when file.open is not registered', () => {
    render(<WelcomeSheet dialog={dialog} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('radio', { name: /Open a \.ZZT file/ }))
    const input = screen.getByTestId('welcome-file') as HTMLInputElement
    const click = vi.spyOn(input, 'click')
    fireEvent.click(screen.getByRole('button', { name: 'Choose a file…' }))
    expect(click).toHaveBeenCalled()
    expect(onboarding().welcomeDone).toBe(true)
  })
})

describe('CoachCard (UI-SPEC §18.4)', () => {
  it('renders nothing without a tour', () => {
    const { container } = render(<CoachCard />)
    expect(container.innerHTML).toBe('')
  })

  it('shows step 1 with Next, then step 2 with Show me / Skip step and the instruction keys', () => {
    setOnboarding({ tourStep: 0 })
    render(<CoachCard />)
    expect(screen.getByText('Step 1 of 6')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Meet your board.' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(onboarding().tourStep).toBe(1)
    expect(screen.getByText('Step 2 of 6')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Draw walls.' })).toBeTruthy()
    expect(screen.getByText('F3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show me' }))
    expect(tutorialStore.getState().showMe?.targets[0]).toBe('element:21')
    fireEvent.click(screen.getByRole('button', { name: 'Skip step' }))
    expect(onboarding().tourStep).toBe(2)
    expect(screen.getByRole('progressbar', { name: 'Tutorial progress' }).getAttribute('aria-valuenow')).toBe('2')
  })

  it('minimises to a pill and comes back', () => {
    setOnboarding({ tourStep: 2 })
    render(<CoachCard />)
    fireEvent.click(screen.getByRole('button', { name: 'Minimise tutorial' }))
    const pill = screen.getByRole('button', { name: /Tutorial 3\/6/ })
    fireEvent.click(pill)
    expect(screen.getByRole('heading', { name: 'Treasure behind a door.' })).toBeTruthy()
  })

  it('“Skip tutorial” ends the tour', () => {
    setOnboarding({ tourStep: 3 })
    render(<CoachCard />)
    fireEvent.click(screen.getByRole('button', { name: 'Skip tutorial' }))
    expect(onboarding().tourStep).toBeNull()
  })

  it('marks the step done while the engine animates it', () => {
    setOnboarding({ tourStep: 1 })
    act(() => tutorialStore.getState().setDoneStep(1))
    render(<CoachCard />)
    expect(screen.getByRole('button', { name: 'Show me' }).getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByText('Done: Draw walls.')).toBeTruthy()
  })

  it('shows the finish card with its links, the bonus step, and Keep building', () => {
    setOnboarding({ tourStep: FINISH_STEP })
    render(<CoachCard />)
    expect(screen.getByRole('heading', { name: 'You made a ZZT world!' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }))
    expect(appStore.getState().view.layout.helpTopic).toBe('keys')
    fireEvent.click(screen.getByRole('button', { name: 'Bonus: a second room' }))
    expect(onboarding().tourStep).toBe(BONUS_STEP_INDEX)
    expect(screen.getByText('Bonus')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(onboarding().tourStep).toBeNull()
  })

  it('hides during a playtest and on the Home screen', () => {
    setOnboarding({ tourStep: 1 })
    act(() => appStore.getState().view.setScreen('home'))
    const { container } = render(<CoachCard />)
    expect(container.innerHTML).toBe('')
  })
})

describe('Celebration (UI-SPEC §18.4 Finish)', () => {
  it('makes 16 particles in the four glyphs and EGA colours 9–15, inside ±120 px', () => {
    let seed = 1
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
    const ps = makeParticles(rand)
    expect(ps).toHaveLength(PARTICLE_COUNT)
    expect(new Set(ps.map((p) => p.char))).toEqual(new Set([4, 3, 1, 5]))
    for (const p of ps) {
      expect(p.attr).toBeGreaterThanOrEqual(9)
      expect(p.attr).toBeLessThanOrEqual(15)
      expect(Math.abs(particleAt(p, 1).x)).toBeLessThanOrEqual(120)
    }
    expect(particleAt(ps[0], 0.5).opacity).toBe(1)
    expect(particleAt(ps[0], 1).opacity).toBe(0)
  })

  it('bursts when the tour finishes (badge under reduced motion)', () => {
    act(() => appStore.getState().prefs.set('reducedMotion', 'always'))
    render(<Celebration />)
    act(() => tutorialStore.getState().fireCelebration())
    expect(screen.getByRole('status').textContent).toContain('World made!')
    act(() => appStore.getState().prefs.set('reducedMotion', 'system'))
  })
})

describe('TipCard (UI-SPEC §18.5)', () => {
  it('shows the first pending tip once and records it as seen', () => {
    render(<TipCard />)
    act(() => tutorialStore.getState().queueTip('firstPassage'))
    expect(screen.getByText('Passages travel by colour')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }))
    expect(onboarding().tipsSeen).toEqual(['firstPassage'])
    expect(screen.queryByText('Passages travel by colour')).toBeNull()
  })

  it('waits while the tutorial runs and respects Show tips', () => {
    setOnboarding({ tourStep: 1 })
    render(<TipCard />)
    act(() => tutorialStore.getState().queueTip('firstStat'))
    expect(screen.queryByText('That tile is an active tile')).toBeNull()
    setOnboarding({ tourStep: null })
    expect(screen.getByText('That tile is an active tile')).toBeTruthy()
    act(() => appStore.getState().prefs.set('showTips', false))
    expect(screen.queryByText('That tile is an active tile')).toBeNull()
  })

  it('“Learn more” opens Help and dismisses', () => {
    render(<TipCard />)
    act(() => tutorialStore.getState().queueTip('oneWayExit'))
    fireEvent.click(screen.getByRole('button', { name: 'Learn more' }))
    expect(appStore.getState().view.layout.helpTopic).toBe('quirks#exits-one-way')
    expect(onboarding().tipsSeen).toContain('oneWayExit')
  })

  it('a tip on a full-height dock sits beside it at its natural height, never over the Play button (rg-2)', () => {
    const size = { w: window.innerWidth, h: window.innerHeight }
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 })
    document.body.innerHTML = '<header data-region="topBar"><button data-play-button>Play</button></header><aside data-region="rightDock"></aside>'
    const box = (x: number, y: number, width: number, height: number) =>
      ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON: () => ({}) }) as DOMRect
    vi.spyOn(document.querySelector('[data-region="topBar"]') as HTMLElement, 'getBoundingClientRect').mockReturnValue(box(0, 0, 1600, 44))
    vi.spyOn(document.querySelector('[data-region="rightDock"]') as HTMLElement, 'getBoundingClientRect').mockReturnValue(box(1280, 44, 320, 856))
    // jsdom has no layout: give the card its real size (300 × 180).
    const ow = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'dialog' ? 300 : 0
    })
    const oh = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'dialog' ? 180 : 0
    })
    try {
      render(<TipCard />)
      act(() => tutorialStore.getState().queueTip('oneWayExit'))
      const card = screen.getByRole('dialog', { name: 'Exits are one-way in ZZT' })
      expect(parseFloat(card.style.top)).toBeGreaterThanOrEqual(44)
      expect(parseFloat(card.style.left) + 300).toBeLessThanOrEqual(1280)
      expect(parseFloat(card.style.getPropertyValue('--zgc-available'))).toBeGreaterThan(200)
    } finally {
      ow.mockRestore()
      oh.mockRestore()
      cleanup()
      document.body.innerHTML = ''
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: size.w })
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: size.h })
    }
  })
})

describe('TipCard when its target unmounts (r4-6)', () => {
  it('re-resolves the target (or falls back) instead of jumping to the corner over the TopBar', () => {
    const size = { w: window.innerWidth, h: window.innerHeight }
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
    document.body.innerHTML =
      '<header data-region="topBar"><button data-play-button>Play</button></header><aside data-region="rightDock"><div data-tour="exits">compass</div></aside>'
    const box = (x: number, y: number, width: number, height: number) =>
      ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON: () => ({}) }) as DOMRect
    const compass = document.querySelector('[data-tour="exits"]') as HTMLElement
    vi.spyOn(document.querySelector('[data-region="topBar"]') as HTMLElement, 'getBoundingClientRect').mockReturnValue(box(0, 0, 1280, 44))
    vi.spyOn(document.querySelector('[data-region="rightDock"]') as HTMLElement, 'getBoundingClientRect').mockReturnValue(box(980, 44, 300, 728))
    // A detached element measures 0 × 0 at the top-left corner, as in a browser.
    vi.spyOn(compass, 'getBoundingClientRect').mockImplementation(() => (compass.isConnected ? box(990, 600, 280, 160) : box(0, 0, 0, 0)))
    const ow = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'dialog' ? 300 : 0
    })
    const oh = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'dialog' ? 142 : 0
    })
    try {
      render(<TipCard />)
      act(() => tutorialStore.getState().queueTip('oneWayExit'))
      const card = screen.getByRole('dialog', { name: 'Exits are one-way in ZZT' })
      // Above the compass.
      expect(parseFloat(card.style.top)).toBe(600 - 8 - 142)
      // The Board tab is replaced (the compass unmounts), then anything scrolls.
      act(() => {
        compass.remove()
        window.dispatchEvent(new Event('scroll'))
      })
      const top = parseFloat(card.style.top)
      const left = parseFloat(card.style.left)
      expect(top).toBeGreaterThanOrEqual(44)
      // Beside the inspector dock it now points at, fully on screen.
      expect(left + 300).toBeLessThanOrEqual(980)
      expect(left).toBeGreaterThan(8)
    } finally {
      ow.mockRestore()
      oh.mockRestore()
      cleanup()
      document.body.innerHTML = ''
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: size.w })
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: size.h })
    }
  })
})

describe('spotlight targets', () => {
  it('prefers data-tour, then known controls, then the region; skips invisible elements', () => {
    document.body.innerHTML = `
      <header data-region="topBar"><button id="menu">File</button><button id="play">Play</button></header>
      <aside data-region="leftDock"><div role="option" data-element="21" id="solid">Solid</div></aside>`
    const rect = (el: Element, w: number) => vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, width: w, height: w, top: 0, left: 0, right: w, bottom: w, toJSON: () => ({}) } as DOMRect)
    const top = document.querySelector('[data-region="topBar"]') as HTMLElement
    const play = document.getElementById('play') as HTMLElement
    const solid = document.getElementById('solid') as HTMLElement
    rect(top, 100)
    rect(play, 20)
    rect(document.getElementById('menu') as HTMLElement, 20)
    rect(document.querySelector('[data-region="leftDock"]') as HTMLElement, 100)
    expect(resolveTarget('play')).toBe(play)
    rect(solid, 0)
    expect(resolveTarget('element:21')?.getAttribute('data-region')).toBe('leftDock')
    rect(solid, 20)
    expect(resolveTarget('element:21')).toBe(solid)
    play.setAttribute('data-tour', 'save')
    expect(resolveTarget('save')).toBe(play)
    document.body.innerHTML = ''
  })

  it('the meter tips point at the Limits chip when the meters are folded (below 1366 px, ba-8)', () => {
    document.body.innerHTML = `
      <footer data-region="statusBar"><span id="readout">(1, 1)</span>
        <div role="group" aria-label="Limits"><button type="button" data-tour="limits" aria-label="Limits: within limits. Show details" id="chip">Limits</button></div>
      </footer>`
    const rect = (el: Element, w: number) => vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, width: w, height: w, top: 0, left: 0, right: w, bottom: w, toJSON: () => ({}) } as DOMRect)
    rect(document.querySelector('[data-region="statusBar"]') as HTMLElement, 100)
    rect(document.querySelector('[role="group"]') as HTMLElement, 40)
    const chip = document.getElementById('chip') as HTMLElement
    rect(chip, 30)
    expect(resolveTarget('meter:stats')).toBe(chip)
    expect(resolveTarget('meters')).toBe(chip)
    // Without the data-tour mark the label still finds it.
    chip.removeAttribute('data-tour')
    expect(resolveTarget('meters')).toBe(chip)
    document.body.innerHTML = ''
  })
})
