/**
 * Playtest slice (src/state/slices/playtest.ts): build from the current
 * document, pre-flight, state machine, options, driver calls, and the
 * guarantee that stop() always returns to 'idle'.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseWorld } from '../../core/format'
import { E } from '../../core/elements'
import type { World } from '../../core/model'
import { PAUSED_NOTE } from '../../core/playtest'
import { KEYS } from '../../playtest/keys'
import type { KeyStroke } from '../../playtest/protocol'
import {
  DEFAULT_PLAYTEST_OPTIONS,
  PLAY_WITH_DIALOG_KIND,
  STOP_GRACE_MS,
  ZETA_BLINK_SECONDS,
  coreBuildOptions,
  effectivePlaytestOptions,
  hasOverrides,
  installPlaytestDriver,
  isDirectionKey,
} from '../../state/slices/playtest'
import type { PlaytestDriver, PreflightDialogProps } from '../../state/slices/playtest'
import type { AppStore } from '../../state/store'
import { storeWith, withStat, withTile, worldWithBoards } from '../../state/testUtils'
import { preflightStore } from '../../state/validation/preflight'
import type { PlaytestOptions } from '../../state/types'

let uninstall: (() => void) | null = null

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 })
})

afterEach(() => {
  uninstall?.()
  uninstall = null
  vi.useRealTimers()
})

function headerOf(bytes: Uint8Array): World {
  const r = parseWorld(bytes)
  if (!r.world) throw new Error('unparseable test copy')
  return r.world
}

class FakeDriver implements PlaytestDriver {
  stopCalls = 0
  pendingDone: (() => void) | null = null
  autoFinish = true
  typed: KeyStroke[][] = []
  pressed: KeyStroke[] = []
  volumes: number[] = []
  focusCalls = 0
  copied: string[] = []
  typeResolve: (() => void) | null = null
  typeProgress: ((d: number, t: number) => void) | null = null

  stopRun(done: () => void): void {
    this.stopCalls++
    if (this.autoFinish) done()
    else this.pendingDone = done
  }
  typeKeys(strokes: readonly KeyStroke[], onProgress: (d: number, t: number) => void): Promise<void> {
    this.typed.push([...strokes])
    this.typeProgress = onProgress
    return new Promise<void>((resolve) => {
      this.typeResolve = resolve
    })
  }
  pressKey(stroke: KeyStroke): boolean {
    this.pressed.push(stroke)
    return true
  }
  setVolume(v: number): void {
    this.volumes.push(v)
  }
  focusGame(): void {
    this.focusCalls++
  }
  copyText(text: string): void {
    this.copied.push(text)
  }
}

function install(d: PlaytestDriver): void {
  uninstall = installPlaytestDriver(d)
}

function threeBoards(): AppStore {
  const store = storeWith(worldWithBoards(3))
  store.getState().editor.switchBoard(1)
  return store
}

describe('start(): builds the test copy from the current document', () => {
  it('Play this board: CurrentBoard = this board, stem ZGCTEST, document untouched', () => {
    const store = threeBoards()
    const before = store.getState().doc
    expect(store.getState().playtest.start('board')).toBe('started')
    const pt = store.getState().playtest
    expect(pt.status).toBe('booting')
    expect(pt.step).toBe('start')
    expect(pt.origin).toEqual({ kind: 'board', boardIndex: 1 })
    expect(pt.run).not.toBeNull()
    const payload = pt.run!.payload
    expect(payload.stem).toBe('ZGCTEST')
    expect(new TextDecoder().decode(payload.cfgBytes)).toBe('*ZGCTEST\r\nREGISTERED\r\n')
    expect(payload.autoPlay).toBe(true)
    expect(payload.pDelayMs).toBe(1000)
    expect(payload.blink).toBe(ZETA_BLINK_SECONDS)
    const copy = headerOf(payload.worldBytes)
    expect(copy.info.currentBoard).toBe(1)
    expect(copy.info.isSave).toBe(0)
    expect(pt.run!.notes[0]).toBe(PAUSED_NOTE)
    // The document is never touched.
    const after = store.getState().doc
    expect(after.world).toBe(before.world)
    expect(after.rev).toBe(before.rev)
    expect(store.getState().history.past).toHaveLength(0)
  })

  it('Play world from start uses the header start board', () => {
    const store = threeBoards()
    store.getState().doc.apply('start', (w) => ({ ...w, info: { ...w.info, currentBoard: 2 } }))
    store.getState().playtest.start('world')
    const pt = store.getState().playtest
    expect(pt.origin).toEqual({ kind: 'world', boardIndex: 2 })
    expect(headerOf(pt.run!.payload.worldBytes).info.currentBoard).toBe(2)
  })

  it('Play from cursor moves the player in the copy only', () => {
    const store = threeBoards()
    store.getState().editor.setCursor(10, 5)
    const before = store.getState().doc.world.boards[1].stats[0]
    store.getState().playtest.start('cursor')
    const pt = store.getState().playtest
    expect(pt.origin).toEqual({ kind: 'cursor', boardIndex: 1, x: 10, y: 5 })
    const copy = headerOf(pt.run!.payload.worldBytes)
    expect(copy.boards[1].stats[0]).toMatchObject({ x: 10, y: 5 })
    expect(store.getState().doc.world.boards[1].stats[0]).toBe(before)
  })

  it('applies overrides and run options', () => {
    const store = threeBoards()
    const options: PlaytestOptions = {
      ...DEFAULT_PLAYTEST_OPTIONS,
      autoP: false,
      delayMs: 2000,
      hideEditor: false,
      blink: false,
      volume: 0.5,
      overrides: { health: 250, ammo: 7, keys: [true, false, false, false, false, false, true], flags: ['DOOR'] },
    }
    store.getState().playtest.start('board', { options })
    const pt = store.getState().playtest
    expect(pt.options).toBe(options)
    const p = pt.run!.payload
    expect(p.autoPlay).toBe(false)
    expect(p.pDelayMs).toBe(2000)
    expect(p.volume).toBe(0.5)
    expect(p.blink).toBe(0)
    expect(new TextDecoder().decode(p.cfgBytes)).toBe('ZGCTEST\r\nREGISTERED\r\n')
    const info = headerOf(p.worldBytes).info
    expect(info.health).toBe(250)
    expect(info.ammo).toBe(7)
    expect(info.keys).toEqual([1, 0, 0, 0, 0, 0, 1])
    expect(info.flags[0]).toBe('DOOR')
  })

  it('a second start while a run is active is refused', () => {
    const store = threeBoards()
    store.getState().playtest.start('board')
    const run = store.getState().playtest.run
    expect(store.getState().playtest.start('world')).toBe('busy')
    expect(store.getState().playtest.run).toBe(run)
  })
})

describe('pre-flight (§17.1 soft gate)', () => {
  /** A world whose board 1 has an invalid element ID (E-ID-1): a Blocker that "Play anyway" may override. */
  function blockedStore(): AppStore {
    const store = storeWith(withTile(worldWithBoards(2), 1, 5, 5, 200, 0x0f))
    store.getState().editor.switchBoard(1)
    return store
  }

  it("Blockers keep the status idle and go to WP9's PreflightSheet; Play anyway starts the test", () => {
    const store = blockedStore()
    const unmount = preflightStore.getState().mount()
    try {
      expect(store.getState().playtest.start('board')).toBe('blocked')
      expect(store.getState().playtest.status).toBe('idle')
      const req = preflightStore.getState().request
      expect(req?.kind).toBe('board')
      expect(req?.blockers.some((d) => d.rule === 'E-ID-1')).toBe(true)
      preflightStore.getState().playAnyway()
      const pt = store.getState().playtest
      expect(pt.status).toBe('booting')
      expect(pt.run!.playAnyway).toBe(true)
      expect(pt.run!.notes.some((n) => n.startsWith('ZZT may crash'))).toBe(true)
    } finally {
      preflightStore.getState().close()
      unmount()
    }
  })

  it('"Play anyway" is only marked when Blockers were really ignored', () => {
    const store = threeBoards()
    expect(store.getState().playtest.start('board', { allowBlocked: true })).toBe('started')
    expect(store.getState().playtest.run!.playAnyway).toBe(false)
  })

  it('Play with… asks the sheet "with your settings"', () => {
    const store = blockedStore()
    const unmount = preflightStore.getState().mount()
    try {
      store.getState().playtest.start('board', { options: DEFAULT_PLAYTEST_OPTIONS, from: 'playWith' })
      expect(preflightStore.getState().request?.kind).toBe('with')
    } finally {
      preflightStore.getState().close()
      unmount()
    }
  })

  it('without a mounted sheet the pre-flight falls back to a toast with the same choices', () => {
    const store = blockedStore()
    expect(store.getState().playtest.start('board')).toBe('blocked')
    const toast = store.getState().view.toasts.at(-1)
    expect(toast?.actions?.map((a) => a.label)).toEqual(['Fix first', 'Play anyway'])
    toast?.actions?.[1].run?.()
    expect(store.getState().playtest.status).toBe('booting')
  })

  it("rules ZZT cannot start at all: Play anyway ends in WP10's sheet without Play anyway", () => {
    const store = threeBoards()
    store.getState().doc.apply('bad start', (w) => ({ ...w, info: { ...w.info, currentBoard: 50 } }))
    expect(store.getState().playtest.start('world', { allowBlocked: true })).toBe('blocked')
    expect(store.getState().playtest.status).toBe('idle')
    const d = store.getState().view.dialogs.at(-1)
    expect(d?.kind).toBe(PLAY_WITH_DIALOG_KIND)
    const props = d?.props as unknown as PreflightDialogProps
    expect(props.mode).toBe('preflight')
    expect(props.canPlayAnyway).toBe(false)
    expect(props.blockers.some((x) => x.rule === 'W-HDR-2')).toBe(true)
  })

  it("problems only the test copy has (invalid test options) open WP10's sheet", () => {
    const store = threeBoards()
    const options: PlaytestOptions = { ...DEFAULT_PLAYTEST_OPTIONS, overrides: { flags: ['1BAD'] } }
    expect(store.getState().playtest.start('board', { options })).toBe('blocked')
    const props = store.getState().view.dialogs.at(-1)?.props as unknown as PreflightDialogProps
    expect(props.blockers[0].rule).toBe('PT-FLAGS')
    expect(props.canPlayAnyway).toBe(false)
    expect(props.options).toBe(options)
  })

  it('a build that throws leaves the status idle and shows an error toast', () => {
    const store = threeBoards()
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    // Force a failure: a world whose boards array is not iterable makes the builder throw.
    store.setState((s) => ({ doc: { ...s.doc, world: { ...s.doc.world, boards: null as unknown as World['boards'] } } }))
    expect(store.getState().playtest.start('world')).toBe('failed')
    expect(store.getState().playtest.status).toBe('idle')
    expect(store.getState().view.toasts.at(-1)?.kind).toBe('error')
    spy.mockRestore()
  })
})

describe('session events', () => {
  it('ready → countdown, started → playing; stale runs are ignored', () => {
    const store = threeBoards()
    store.getState().playtest.start('board')
    const id = store.getState().playtest.run!.id
    store.getState().playtest.engineReady(id + 1, { canInjectKeys: true, canReadScreen: true })
    expect(store.getState().playtest.step).toBe('start')
    store.getState().playtest.engineReady(id, { canInjectKeys: true, canReadScreen: true })
    expect(store.getState().playtest.status).toBe('booting')
    expect(store.getState().playtest.step).toBe('pressP')
    expect(store.getState().playtest.pressPAt).toBe(1_000_000 + 1000)
    store.getState().playtest.engineStarted(id, true)
    expect(store.getState().playtest.status).toBe('running')
    expect(store.getState().playtest.step).toBe('playing')
    expect(store.getState().playtest.confirmed).toBe(true)
  })

  it('without key injection (or auto-P off) the player presses P on the title screen', () => {
    const store = threeBoards()
    store.getState().playtest.start('board')
    const id = store.getState().playtest.run!.id
    store.getState().playtest.engineReady(id, { canInjectKeys: false, canReadScreen: true })
    expect(store.getState().playtest.status).toBe('running')
    expect(store.getState().playtest.step).toBe('title')
    // The page then reports that it cannot inject P: a warning, not a failure.
    store.getState().playtest.engineError(id, 'This Zeta build cannot inject keys', false)
    expect(store.getState().playtest.status).toBe('running')
    expect(store.getState().playtest.warning).toContain('cannot inject')
  })

  it('on the title screen, P typed in the game (or the Press P button) starts play', () => {
    const store = threeBoards()
    const d = new FakeDriver()
    install(d)
    store.getState().playtest.start('board', { options: { ...DEFAULT_PLAYTEST_OPTIONS, autoP: false } })
    const id = store.getState().playtest.run!.id
    store.getState().playtest.engineReady(id, { canInjectKeys: true, canReadScreen: true })
    expect(store.getState().playtest.step).toBe('title')
    store.getState().playtest.markGameKey(id, 'w')
    expect(store.getState().playtest.step).toBe('title')
    store.getState().playtest.markGameKey(id, 'p')
    expect(store.getState().playtest.step).toBe('playing')
    expect(store.getState().playtest.gameKeyPressed).toBe(false)

    store.getState().playtest.restart()
    const id2 = store.getState().playtest.run!.id
    store.getState().playtest.engineReady(id2, { canInjectKeys: true, canReadScreen: true })
    expect(store.getState().playtest.pressP()).toBe(true)
    expect(d.pressed).toEqual([KEYS.P])
    expect(store.getState().playtest.step).toBe('playing')
  })

  it('a fatal error shows the error state; stop() returns to idle', () => {
    const store = threeBoards()
    store.getState().playtest.start('board')
    const id = store.getState().playtest.run!.id
    store.getState().playtest.engineError(id, 'The ZZT engine did not finish loading within 30 s.', true)
    expect(store.getState().playtest.status).toBe('error')
    expect(store.getState().playtest.error).toContain('30 s')
    store.getState().playtest.stop()
    expect(store.getState().playtest.status).toBe('idle')
    expect(store.getState().playtest.run).toBeNull()
  })

  it('focus and first game key are tracked per run', () => {
    const store = threeBoards()
    store.getState().playtest.start('board')
    const id = store.getState().playtest.run!.id
    store.getState().playtest.setFocusLost(id, true)
    expect(store.getState().playtest.focusLost).toBe(true)
    // Keys before play started do not count (the coach chip is about the paused start).
    store.getState().playtest.markGameKey(id, 'ArrowUp')
    expect(store.getState().playtest.gameKeyPressed).toBe(false)
    store.getState().playtest.engineReady(id, { canInjectKeys: true, canReadScreen: true })
    store.getState().playtest.engineStarted(id, true)
    // ZZT starts paused and only a direction unpauses it: other keys leave "Type it" disabled (bb-4).
    store.getState().playtest.markGameKey(id, 't')
    store.getState().playtest.markGameKey(id, 'Enter')
    expect(store.getState().playtest.gameKeyPressed).toBe(false)
    store.getState().playtest.markGameKey(id, 'ArrowUp')
    expect(store.getState().playtest.gameKeyPressed).toBe(true)
    store.getState().playtest.restart()
    expect(store.getState().playtest.focusLost).toBe(false)
    expect(store.getState().playtest.gameKeyPressed).toBe(false)
  })

  it('the screen-read paused state (zgc:paused) follows re-pauses that key events miss (bb-4)', () => {
    const store = threeBoards()
    store.getState().playtest.start('board')
    const id = store.getState().playtest.run!.id
    store.getState().playtest.engineReady(id, { canInjectKeys: true, canReadScreen: true })
    store.getState().playtest.engineStarted(id, true)
    expect(store.getState().playtest.gamePaused).toBeNull()
    store.getState().playtest.setGamePaused(id, true)
    expect(store.getState().playtest.gamePaused).toBe(true)
    // Unpausing (a direction, typed or injected) also counts as the first game key.
    store.getState().playtest.setGamePaused(id, false)
    expect(store.getState().playtest.gamePaused).toBe(false)
    expect(store.getState().playtest.gameKeyPressed).toBe(true)
    // P during play, a passage or a zap pause again.
    store.getState().playtest.setGamePaused(id, true)
    expect(store.getState().playtest.gamePaused).toBe(true)
    // Other runs' events are ignored; a restart forgets the state.
    store.getState().playtest.setGamePaused(id + 1000, false)
    expect(store.getState().playtest.gamePaused).toBe(true)
    store.getState().playtest.restart()
    expect(store.getState().playtest.gamePaused).toBeNull()
  })
})

describe('game state read from the screen (r3-3, r3-4)', () => {
  function playing(store: AppStore): number {
    store.getState().playtest.start('board')
    const id = store.getState().playtest.run!.id
    store.getState().playtest.engineReady(id, { canInjectKeys: true, canReadScreen: true })
    store.getState().playtest.engineStarted(id, true)
    return id
  }

  it('a prompt or window ("busy") counts as paused; unpaused play is the first game key', () => {
    const store = threeBoards()
    const id = playing(store)
    store.getState().playtest.setGameState(id, 'paused')
    expect(store.getState().playtest).toMatchObject({ gameState: 'paused', gamePaused: true, step: 'playing' })
    store.getState().playtest.setGameState(id, 'playing')
    expect(store.getState().playtest).toMatchObject({ gameState: 'playing', gamePaused: false, gameKeyPressed: true })
    store.getState().playtest.setGameState(id, 'busy')
    expect(store.getState().playtest).toMatchObject({ gameState: 'busy', gamePaused: true, step: 'playing' })
  })

  it('back on the title screen after the game ends: step "title" (Press P) again, and P starts the next game', () => {
    const store = threeBoards()
    const id = playing(store)
    store.getState().playtest.setGameState(id, 'playing')
    // "End this game?" → Y: ZZT returns to its title screen.
    store.getState().playtest.setGameState(id, 'busy')
    store.getState().playtest.setGameState(id, 'title')
    expect(store.getState().playtest).toMatchObject({ status: 'running', step: 'title', gameState: 'title', gamePaused: null, gameKeyPressed: false })
    // A window over the title screen (W, H, A…) keeps the title step.
    store.getState().playtest.setGameState(id, 'busy')
    expect(store.getState().playtest.step).toBe('title')
    store.getState().playtest.setGameState(id, 'title')
    // P: play starts paused.
    store.getState().playtest.markGameKey(id, 'p')
    expect(store.getState().playtest.step).toBe('playing')
    store.getState().playtest.setGameState(id, 'paused')
    expect(store.getState().playtest).toMatchObject({ step: 'playing', gameState: 'paused', gamePaused: true })
  })

  it('a paused game seen on screen while the bar still shows the title screen moves to playing', () => {
    const store = threeBoards()
    store.getState().playtest.start('board', { options: { ...DEFAULT_PLAYTEST_OPTIONS, autoP: false } })
    const id = store.getState().playtest.run!.id
    store.getState().playtest.engineReady(id, { canInjectKeys: true, canReadScreen: true })
    expect(store.getState().playtest.step).toBe('title')
    store.getState().playtest.setGameState(id, 'paused')
    expect(store.getState().playtest.step).toBe('playing')
  })

  it('Type it is refused while a prompt is open or the game has ended (keys would answer "End this game?")', () => {
    const store = threeBoards()
    const d = new FakeDriver()
    install(d)
    const id = playing(store)
    store.getState().playtest.setGameState(id, 'busy')
    store.getState().playtest.injectCheat('KEYS')
    expect(d.typed).toHaveLength(0)
    expect(store.getState().view.toasts.at(-1)?.message).toMatch(/asking a question/)
    store.getState().playtest.setGameState(id, 'title')
    store.getState().playtest.injectCheat('KEYS')
    expect(d.typed).toHaveLength(0)
    store.getState().playtest.markGameKey(id, 'P')
    store.getState().playtest.setGameState(id, 'playing')
    store.getState().playtest.injectCheat('KEYS')
    expect(d.typed).toHaveLength(1)
  })
})

describe('isDirectionKey', () => {
  it('matches the keys ZZT reads as a direction (INPUT.PAS: arrows and 8 4 6 2)', () => {
    for (const k of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '8', '4', '6', '2']) expect(isDirectionKey(k)).toBe(true)
    for (const k of ['t', 'T', 'p', ' ', 'Enter', '5', undefined]) expect(isDirectionKey(k)).toBe(false)
  })
})

describe('restart() and stop()', () => {
  it('restart starts a new run with the same copy and the current volume', () => {
    const store = threeBoards()
    store.getState().playtest.start('board')
    const first = store.getState().playtest.run!
    store.getState().playtest.setOptions({ volume: 0.6 })
    store.getState().playtest.restart()
    const second = store.getState().playtest.run!
    expect(second.id).toBe(first.id + 1)
    expect(second.payload.worldBytes).toBe(first.payload.worldBytes)
    expect(second.payload.volume).toBe(0.6)
    expect(store.getState().playtest.status).toBe('booting')
    expect(store.getState().playtest.step).toBe('start')
  })

  it('restart and stop do nothing when idle', () => {
    const store = threeBoards()
    store.getState().playtest.restart()
    store.getState().playtest.stop()
    expect(store.getState().playtest.status).toBe('idle')
    expect(store.getState().playtest.run).toBeNull()
  })

  it('with a driver, stop waits for it (saved games) and then returns to idle', () => {
    const store = threeBoards()
    const d = new FakeDriver()
    d.autoFinish = false
    install(d)
    store.getState().playtest.start('board')
    store.getState().playtest.stop()
    expect(d.stopCalls).toBe(1)
    expect(store.getState().playtest.stopping).toBe(true)
    expect(store.getState().playtest.status).not.toBe('idle')
    // A second stop while stopping is ignored.
    store.getState().playtest.stop()
    expect(d.stopCalls).toBe(1)
    d.pendingDone?.()
    expect(store.getState().playtest.status).toBe('idle')
    expect(store.getState().playtest.stopping).toBe(false)
  })

  it('a driver that never answers cannot keep the playtest scope: idle after the grace period', () => {
    const store = threeBoards()
    const d = new FakeDriver()
    d.autoFinish = false
    install(d)
    store.getState().playtest.start('board')
    store.getState().playtest.stop()
    vi.advanceTimersByTime(STOP_GRACE_MS)
    expect(store.getState().playtest.status).toBe('idle')
    // A late answer is harmless.
    d.pendingDone?.()
    expect(store.getState().playtest.status).toBe('idle')
  })

  it('a driver that throws still returns to idle', () => {
    const store = threeBoards()
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    install({ ...new FakeDriver(), stopRun: () => { throw new Error('boom') } } as unknown as PlaytestDriver)
    store.getState().playtest.start('board')
    store.getState().playtest.stop()
    expect(store.getState().playtest.status).toBe('idle')
    spy.mockRestore()
  })
})

describe('options', () => {
  it('quick plays use Settings › Playtest unless the world remembers Play with… options', () => {
    const store = threeBoards()
    store.getState().prefs.set('playtest', { ...store.getState().prefs.playtest, delayMs: 1500, autoP: false })
    let o = effectivePlaytestOptions(store.getState())
    expect(o.delayMs).toBe(1500)
    expect(o.autoP).toBe(false)
    expect(hasOverrides(o.overrides)).toBe(false)

    const chosen: PlaytestOptions = { ...DEFAULT_PLAYTEST_OPTIONS, remember: true, overrides: { health: 300 } }
    store.getState().playtest.setOptions(chosen)
    expect(store.getState().doc.meta.playtestOptions).toEqual(chosen)
    o = effectivePlaytestOptions(store.getState())
    expect(o.overrides.health).toBe(300)
    // Meta changes are not undoable document changes.
    expect(store.getState().history.past).toHaveLength(0)

    // Remember off forgets them.
    store.getState().playtest.setOptions({ ...chosen, remember: false })
    expect(store.getState().doc.meta.playtestOptions).toBeNull()
  })

  it('volume is a global preference, applied to the running game', () => {
    const store = threeBoards()
    const d = new FakeDriver()
    install(d)
    store.getState().playtest.start('board')
    store.getState().playtest.setOptions({ volume: 0.35 })
    expect(store.getState().prefs.playtest.volume).toBe(0.35)
    expect(store.getState().playtest.options.volume).toBe(0.35)
    expect(d.volumes).toEqual([0.35])
  })

  it('coreBuildOptions maps origins and overrides to buildPlaytest options', () => {
    const o: PlaytestOptions = { ...DEFAULT_PLAYTEST_OPTIONS, overrides: { gems: 3, keys: [false, true, false, false, false, false, false] } }
    expect(coreBuildOptions({ kind: 'world', boardIndex: 4 }, o, false, false)).toEqual({
      inventory: { gems: 3, keys: [0, 1, 0, 0, 0, 0, 0] },
      hideEditor: true,
      expert: false,
      allowBlocked: false,
    })
    expect(coreBuildOptions({ kind: 'cursor', boardIndex: 2, x: 3, y: 4 }, DEFAULT_PLAYTEST_OPTIONS, true, true)).toEqual({
      startBoard: 2,
      startAt: { x: 3, y: 4 },
      hideEditor: true,
      expert: true,
      allowBlocked: true,
    })
  })
})

describe('injectCheat() and pressP()', () => {
  function running(store: AppStore, canInjectKeys: boolean): number {
    store.getState().playtest.start('board')
    const id = store.getState().playtest.run!.id
    store.getState().playtest.engineReady(id, { canInjectKeys, canReadScreen: true })
    store.getState().playtest.engineStarted(id, true)
    return id
  }

  it('types ? HEALTH Enter with progress, then gives the game the keyboard back', async () => {
    const store = threeBoards()
    const d = new FakeDriver()
    install(d)
    running(store, true)
    store.getState().playtest.injectCheat('HEALTH')
    expect(d.typed).toHaveLength(1)
    expect(d.typed[0][0]).toEqual(KEYS.QUESTION)
    expect(d.typed[0].at(-1)).toEqual(KEYS.ENTER)
    expect(d.typed[0]).toHaveLength(8)
    expect(store.getState().playtest.cheat).toEqual({ text: 'HEALTH', delivered: 0, total: 8 })
    // One command at a time.
    store.getState().playtest.injectCheat('AMMO')
    expect(d.typed).toHaveLength(1)
    d.typeProgress?.(3, 8)
    expect(store.getState().playtest.cheat?.delivered).toBe(3)
    d.typeResolve?.()
    await vi.waitFor(() => expect(store.getState().playtest.cheat).toBeNull())
    expect(d.focusCalls).toBe(1)
  })

  it('without key injection it copies the text and explains what to type', () => {
    const store = threeBoards()
    const d = new FakeDriver()
    install(d)
    running(store, false)
    store.getState().playtest.injectCheat('AMMO')
    expect(d.typed).toHaveLength(0)
    expect(d.copied).toEqual(['AMMO'])
    expect(store.getState().view.toasts.at(-1)?.message).toContain('Press ? in the game, then type AMMO')
  })

  it('refuses commands longer than the 11-character prompt', () => {
    const store = threeBoards()
    const d = new FakeDriver()
    install(d)
    running(store, true)
    store.getState().playtest.injectCheat('+AVERYLONGFLAG')
    expect(d.typed).toHaveLength(0)
    expect(store.getState().view.toasts.at(-1)?.kind).toBe('warning')
  })

  it('pressP injects P through the driver', () => {
    const store = threeBoards()
    const d = new FakeDriver()
    install(d)
    expect(store.getState().playtest.pressP()).toBe(false)
    running(store, true)
    expect(store.getState().playtest.pressP()).toBe(true)
    expect(d.pressed).toEqual([KEYS.P])
  })
})

describe('cursor start on a stat', () => {
  it('removing a stat at the cursor is noted (for this test only)', () => {
    const store = storeWith(withStat(withTile(worldWithBoards(2), 1, 20, 10, E.LION, 0x0c), 1, { x: 20, y: 10, cycle: 2 }))
    store.getState().editor.switchBoard(1)
    store.getState().editor.setCursor(20, 10)
    expect(store.getState().playtest.start('cursor')).toBe('started')
    const notes = store.getState().playtest.run!.notes
    expect(notes.some((n) => /removed for this test only/.test(n))).toBe(true)
    expect(store.getState().doc.world.boards[1].stats).toHaveLength(2)
  })
})
