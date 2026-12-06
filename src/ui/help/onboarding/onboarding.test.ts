import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { E } from '../../../core/elements'
import { EXIT_EAST, EXIT_WEST } from '../../../core/model'
import type { World } from '../../../core/model'
import { DEFAULT_PREFS } from '../../../state/slices/prefs'
import { meter, EMPTY_METERS } from '../../../state/slices/validation'
import type { AppStore } from '../../../state/store'
import { storeWith, withStat, withTile, worldWithBoards } from '../../../state/testUtils'
import type { UiDiagnostic } from '../../../state/types'
import { WELCOME_DIALOG_ID, finishStepNow, startTutorialEngine } from './engine'
import {
  BONUS_STEP_INDEX,
  FINISH_STEP,
  NO_EVENTS,
  TOUR_LENGTH,
  TOUR_STEPS,
  countTalkingObjects,
  exitLinks,
  hasMatchingKeyAndDoor,
  isStepDone,
  stepAt,
  tourBaseline,
} from './steps'
import { codeErrorCount, detectTips, tipSnapshot } from './tips'
import type { TipSnapshot } from './tips'
import { advanceTourState, createTutorialStore, markTipSeenState, startTourState } from './tutorialStore'
import type { TutorialStore } from './tutorialStore'

function cr(s: string): string {
  return s.replace(/\n/g, '\r')
}

function walls(w: World, board: number, n: number): World {
  let out = w
  for (let i = 0; i < n; i++) out = withTile(out, board, 2 + i, 3, E.SOLID, 0x0e)
  return out
}

function talkingObject(w: World, board: number, code: string): World {
  return withStat(withTile(w, board, 10, 10, E.OBJECT, 0x0e), board, { x: 10, y: 10, code: cr(code) })
}

function linkEast(w: World, a: number, b: number, back: boolean): World {
  const boards = w.boards.slice()
  boards[a] = { ...boards[a], info: { ...boards[a].info, exits: Object.assign([...boards[a].info.exits], { [EXIT_EAST]: b }) } }
  if (back) boards[b] = { ...boards[b], info: { ...boards[b].info, exits: Object.assign([...boards[b].info.exits], { [EXIT_WEST]: a }) } }
  return { ...w, boards }
}

describe('tour detectors (UI-SPEC §18.4 "Done when")', () => {
  const base = worldWithBoards(2)

  it('walls: at least 8 wall tiles more than when the step started', () => {
    const baseline = tourBaseline(base)
    expect(isStepDone('walls', { world: walls(base, 1, 7), baseline, events: NO_EVENTS })).toBe(false)
    expect(isStepDone('walls', { world: walls(base, 1, 8), baseline, events: NO_EVENTS })).toBe(true)
  })

  it('treasure: a new gem and a key matching a door (key fg & 7 = door bg)', () => {
    const baseline = tourBaseline(base)
    let w = withTile(base, 1, 5, 5, E.GEM, 0x0e)
    w = withTile(w, 1, 6, 5, E.KEY, 0x0c) // red key: 12 mod 8 = 4
    expect(isStepDone('treasure', { world: w, baseline, events: NO_EVENTS })).toBe(false)
    const wrongDoor = withTile(w, 1, 7, 5, E.DOOR, 0x1f) // blue door
    expect(hasMatchingKeyAndDoor(wrongDoor)).toBe(false)
    const door = withTile(w, 1, 7, 5, E.DOOR, 0x4f) // white on red: (0x4f div 16) mod 8 = 4
    expect(hasMatchingKeyAndDoor(door)).toBe(true)
    expect(isStepDone('treasure', { world: door, baseline, events: NO_EVENTS })).toBe(true)
    // Without a new gem it is not done.
    expect(isStepDone('treasure', { world: door, baseline: tourBaseline(door), events: NO_EVENTS })).toBe(false)
    // Black keys and doors (index 0) do not count.
    const black = withTile(withTile(withTile(base, 1, 5, 5, E.GEM, 0x0e), 1, 6, 5, E.KEY, 0x08), 1, 7, 5, E.DOOR, 0x0f)
    expect(hasMatchingKeyAndDoor(black)).toBe(false)
  })

  it('talk: an object with :touch followed by a text line', () => {
    const baseline = tourBaseline(base)
    expect(countTalkingObjects(talkingObject(base, 1, ':touch\n#end\n'))).toBe(0)
    expect(countTalkingObjects(talkingObject(base, 1, '@guard\n#end\n:touch\nHello there!\n'))).toBe(1)
    expect(isStepDone('talk', { world: talkingObject(base, 1, '#end\n:TOUCH\nHi\n'), baseline, events: NO_EVENTS })).toBe(true)
    // ZZT never reaches a label on the first line (03 Q18); a scroll is not an object.
    expect(isStepDone('talk', { world: talkingObject(base, 1, ':touch\nHi\n'), baseline, events: NO_EVENTS })).toBe(false)
    const scroll = withStat(withTile(base, 1, 10, 10, E.SCROLL, 0x0f), 1, { x: 10, y: 10, code: cr('#end\n:touch\nHi\n') })
    expect(countTalkingObjects(scroll)).toBe(0)
  })

  it('play and save come from events', () => {
    const baseline = tourBaseline(base)
    expect(isStepDone('play', { world: base, baseline, events: { playedMs: 4999, saved: false } })).toBe(false)
    expect(isStepDone('play', { world: base, baseline, events: { playedMs: 5000, saved: false } })).toBe(true)
    expect(isStepDone('save', { world: base, baseline, events: { playedMs: 0, saved: true } })).toBe(true)
  })

  it('bonus: a new two-way exit', () => {
    const w3 = worldWithBoards(3)
    const baseline = tourBaseline(w3)
    expect(exitLinks(linkEast(w3, 1, 2, false))).toEqual({ twoWay: 0, oneWay: 1 })
    expect(isStepDone('bonus', { world: linkEast(w3, 1, 2, false), baseline, events: NO_EVENTS })).toBe(false)
    expect(exitLinks(linkEast(w3, 1, 2, true))).toEqual({ twoWay: 2, oneWay: 0 })
    expect(isStepDone('bonus', { world: linkEast(w3, 1, 2, true), baseline, events: NO_EVENTS })).toBe(true)
  })

  it('has six numbered steps, a finish card and a bonus', () => {
    expect(TOUR_LENGTH).toBe(6)
    expect(TOUR_STEPS[0].manual).toBe(true)
    expect(stepAt(FINISH_STEP)).toBeNull()
    expect(stepAt(BONUS_STEP_INDEX)?.id).toBe('bonus')
  })
})

describe('onboarding state transitions', () => {
  const o = DEFAULT_PREFS.onboarding
  it('starts, advances, finishes and records tips', () => {
    const started = startTourState({ ...o, completed: ['tour:walls', 'other'] })
    expect(started).toMatchObject({ tourStep: 0, completed: ['other'] })
    const s1 = advanceTourState(started, 0)
    expect(s1).toMatchObject({ tourStep: 1, completed: ['other', 'tour:board'] })
    expect(advanceTourState(s1, 1, true).completed).toEqual(['other', 'tour:board'])
    const last = advanceTourState({ ...s1, tourStep: 5 }, 5)
    expect(last.tourStep).toBe(FINISH_STEP)
    expect(last.completed).toContain('tour')
    expect(advanceTourState({ ...o, tourStep: BONUS_STEP_INDEX }, BONUS_STEP_INDEX)).toMatchObject({ tourStep: null, completed: ['tour:bonus'] })
    expect(markTipSeenState(o, 'firstStat').tipsSeen).toEqual(['firstStat'])
  })
})

describe('tips (UI-SPEC §18.5)', () => {
  const snap = (p: Partial<TipSnapshot> = {}): TipSnapshot => ({
    worldId: 'w',
    stats: 0,
    passages: 0,
    darkBoards: 0,
    oneWayExits: 0,
    meterRatio: 0,
    codeErrors: 0,
    fileName: null,
    preserve: false,
    ...p,
  })

  it('fires on the first occurrence within the same world', () => {
    expect(detectTips(snap(), snap({ stats: 1 }))).toEqual(['firstStat'])
    expect(detectTips(snap(), snap({ passages: 1, stats: 1 }))).toEqual(['firstStat', 'firstPassage'])
    expect(detectTips(snap(), snap({ darkBoards: 1 }))).toEqual(['firstDark'])
    expect(detectTips(snap(), snap({ oneWayExits: 1 }))).toEqual(['oneWayExit'])
    expect(detectTips(snap(), snap({ meterRatio: 0.8 }))).toEqual(['meter75'])
    expect(detectTips(snap({ meterRatio: 0.8 }), snap({ meterRatio: 0.9 }))).toEqual([])
    expect(detectTips(snap(), snap({ codeErrors: 2 }))).toEqual(['codeError'])
  })

  it('opening an existing file (new world id, preserve mode) fires existingFile, not count tips', () => {
    expect(detectTips(snap({ stats: 0 }), snap({ worldId: 'other', fileName: 'TOWN.ZZT', preserve: true, stats: 40 }))).toEqual(['existingFile'])
    expect(detectTips(snap(), snap({ worldId: 'new' }))).toEqual([])
  })

  it('reads a snapshot from the store', () => {
    const store = storeWith(withStat(withTile(worldWithBoards(2), 1, 5, 5, E.LION, 0x0c), 1, { x: 5, y: 5 }))
    const s = tipSnapshot(store.getState())
    expect(s.stats).toBe(1)
    expect(s.preserve).toBe(false)
  })

  it('counts code errors without the ones the author ignored', () => {
    const d = (id: string, level: string) => ({ id, level }) as unknown as UiDiagnostic
    const oop = { '1:1': [d('e1', 'error'), d('e2', 'error'), d('w1', 'warning')], '2:3': [d('e3', 'error')] }
    expect(codeErrorCount(oop)).toBe(3)
    expect(codeErrorCount(oop, ['e1', 'w1'])).toBe(2)
  })
})

describe('startTutorialEngine', () => {
  let store: AppStore
  let ui: TutorialStore
  let stop: () => void
  let clock = 0

  beforeEach(() => {
    vi.useFakeTimers()
    clock = 1_000_000
    store = storeWith(worldWithBoards(2))
    store.getState().editor.switchBoard(1, { via: 'api' })
    ui = createTutorialStore()
  })

  afterEach(() => {
    stop?.()
    vi.useRealTimers()
  })

  const start = (welcome: number | null = null): void => {
    stop = startTutorialEngine(store, ui, { now: () => clock, welcomeDelayMs: welcome, doneMs: 50, stallMs: 1000 })
  }
  const setStep = (i: number | null): void => store.getState().prefs.set('onboarding', { ...store.getState().prefs.onboarding, tourStep: i })
  const step = (): number | null => store.getState().prefs.onboarding.tourStep

  it('detects committed walls and advances after the done animation', () => {
    start()
    setStep(1)
    store.getState().doc.apply('Walls', (w) => walls(w, 1, 8))
    expect(ui.getState().doneStep).toBe(1)
    expect(step()).toBe(1)
    vi.advanceTimersByTime(60)
    expect(step()).toBe(2)
    expect(ui.getState().doneStep).toBeNull()
    expect(store.getState().prefs.onboarding.completed).toContain('tour:walls')
  })

  it('waits for an open stroke to commit', () => {
    start()
    setStep(1)
    store.getState().doc.begin('Pencil')
    store.getState().doc.update((w) => walls(w, 1, 9))
    expect(ui.getState().doneStep).toBeNull()
    store.getState().doc.commit()
    expect(ui.getState().doneStep).toBe(1)
  })

  it('counts only playtests that ran at least 5 seconds', () => {
    start()
    setStep(4)
    const setStatus = (status: 'idle' | 'booting' | 'running'): void => store.setState((s) => ({ playtest: { ...s.playtest, status } }))
    setStatus('booting')
    clock += 2000
    setStatus('running')
    clock += 3000
    setStatus('idle')
    expect(ui.getState().doneStep).toBeNull()
    setStatus('running')
    clock += 5000
    setStatus('idle')
    expect(ui.getState().doneStep).toBe(4)
  })

  it('completes the save step when files.savedAt changes, then celebrates', () => {
    start()
    setStep(5)
    store.setState((s) => ({ files: { ...s.files, savedAt: 123 } }))
    expect(ui.getState().doneStep).toBe(5)
    vi.advanceTimersByTime(60)
    expect(step()).toBe(FINISH_STEP)
    expect(ui.getState().celebrate).toBe(1)
  })

  it('marks a stalled step after the stall delay', () => {
    start()
    setStep(2)
    expect(ui.getState().stalled).toBe(false)
    vi.advanceTimersByTime(1000)
    expect(ui.getState().stalled).toBe(true)
    setStep(3)
    expect(ui.getState().stalled).toBe(false)
  })

  it('step 1 (Next) and Skip step advance by hand', () => {
    start()
    setStep(0)
    finishStepNow(store, ui, 0, false)
    expect(step()).toBe(1)
    finishStepNow(store, ui, 1, true)
    expect(step()).toBe(2)
    expect(store.getState().prefs.onboarding.completed).toEqual(['tour:board'])
  })

  it('opens the Welcome sheet once on first run and counts the session', () => {
    start(100)
    vi.advanceTimersByTime(100)
    expect(store.getState().view.dialogs.map((d) => d.kind)).toEqual(['welcome'])
    expect(store.getState().prefs.onboarding.sessions).toBe(1)
    // Prefs that arrive later saying the welcome was done close it.
    store.getState().prefs.set('onboarding', { ...store.getState().prefs.onboarding, welcomeDone: true })
    expect(store.getState().view.dialogs.find((d) => d.id === WELCOME_DIALOG_ID)).toBeUndefined()
  })

  it('does not open the Welcome sheet when it was already done', () => {
    store.getState().prefs.set('onboarding', { ...store.getState().prefs.onboarding, welcomeDone: true })
    start(100)
    vi.advanceTimersByTime(100)
    expect(store.getState().view.dialogs).toEqual([])
  })

  it('queues unseen tips while Show tips is on, and none when it is off', () => {
    start()
    store.getState().doc.apply('Lion', (w) => withStat(withTile(w, 1, 5, 5, E.LION, 0x0c), 1, { x: 5, y: 5 }))
    expect(ui.getState().pendingTips).toEqual(['firstStat'])
    store.getState().validation.receive({ rev: store.getState().doc.rev, meters: { ...EMPTY_METERS, stats: meter(120, 150, 140) } })
    expect(ui.getState().pendingTips).toEqual(['firstStat', 'meter75'])
    const diag = { id: 'x', level: 'error', rule: 'L30', severity: 'warn', message: '', explanation: '', location: {}, title: '', fixes: [] } as UiDiagnostic
    store.getState().prefs.set('showTips', false)
    expect(ui.getState().pendingTips).toEqual([])
    store.getState().validation.receive({ rev: store.getState().doc.rev, oop: { '1:1': [diag] } })
    expect(ui.getState().pendingTips).toEqual([])
  })

  it('skips tips already seen', () => {
    store.getState().prefs.set('onboarding', { ...store.getState().prefs.onboarding, tipsSeen: ['firstStat'] })
    start()
    store.getState().doc.apply('Lion', (w) => withStat(withTile(w, 1, 5, 5, E.LION, 0x0c), 1, { x: 5, y: 5 }))
    expect(ui.getState().pendingTips).toEqual([])
  })

  it('stops cleanly', () => {
    start()
    stop()
    setStep(1)
    store.getState().doc.apply('Walls', (w) => walls(w, 1, 8))
    expect(ui.getState().doneStep).toBeNull()
  })
})
