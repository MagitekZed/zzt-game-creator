import { describe, expect, it } from 'vitest'
import { createMusicPreview } from './musicPreview'
import type { AudioContextLike, AudioNodeLike, AudioParamLike, GainNodeLike, OscillatorNodeLike } from './musicPreview'
import { parsePlay, speakerFrequency, SOUND_DRUM_TABLE, TICK_SECONDS } from '../core/oop/play'

interface Event {
  readonly value: number
  readonly time: number
}

class FakeParam implements AudioParamLike {
  value = 0
  events: Event[] = []
  setValueAtTime(value: number, time: number): void {
    this.events.push({ value, time })
  }
  cancelScheduledValues(): void {
    this.events = []
  }
}

class FakeNode implements AudioNodeLike {
  connected: AudioNodeLike[] = []
  disconnected = false
  connect(destination: AudioNodeLike): void {
    this.connected.push(destination)
  }
  disconnect(): void {
    this.disconnected = true
  }
}

class FakeOscillator extends FakeNode implements OscillatorNodeLike {
  type = 'sine'
  readonly frequency = new FakeParam()
  startedAt: number | undefined
  stoppedAt: number | undefined
  onended: (() => void) | null = null
  start(when?: number): void {
    this.startedAt = when
  }
  stop(when?: number): void {
    this.stoppedAt = when ?? -1
  }
}

class FakeGain extends FakeNode implements GainNodeLike {
  readonly gain = new FakeParam()
}

class FakeContext implements AudioContextLike {
  currentTime = 10
  readonly destination = new FakeNode()
  oscillators: FakeOscillator[] = []
  gains: FakeGain[] = []
  resumed = 0
  closed = false
  createOscillator(): FakeOscillator {
    const o = new FakeOscillator()
    this.oscillators.push(o)
    return o
  }
  createGain(): FakeGain {
    const g = new FakeGain()
    this.gains.push(g)
    return g
  }
  resume(): Promise<void> {
    this.resumed++
    return Promise.resolve()
  }
  close(): Promise<void> {
    this.closed = true
    return Promise.resolve()
  }
}

function setup(): { ctx: FakeContext; preview: ReturnType<typeof createMusicPreview> } {
  const ctx = new FakeContext()
  return { ctx, preview: createMusicPreview({ createContext: () => ctx, volume: 0.5 }) }
}

describe('createMusicPreview (SOUNDS.PAS SoundTimerHandler / SoundPlayDrum)', () => {
  it('plays notes as a square wave at the PC speaker frequency for their tick duration', () => {
    const { ctx, preview } = setup()
    const seconds = preview.play(parsePlay('qca'))
    expect(seconds).toBeCloseTo(16 * TICK_SECONDS, 9)
    const osc = ctx.oscillators[0] as FakeOscillator
    const gain = ctx.gains[0] as FakeGain
    expect(osc.type).toBe('square')
    expect(osc.connected).toEqual([gain])
    expect(gain.connected).toEqual([ctx.destination])
    const start = osc.startedAt ?? 0
    expect(start).toBeGreaterThan(ctx.currentTime)
    expect(osc.frequency.events).toEqual([
      { value: speakerFrequency(255), time: start },
      { value: speakerFrequency(430), time: start + 8 * TICK_SECONDS },
    ])
    expect(gain.gain.events.at(-1)).toEqual({ value: 0, time: start + 16 * TICK_SECONDS })
    expect(gain.gain.events.filter((e) => e.value === 0.5).map((e) => e.time)).toEqual([start, start + 8 * TICK_SECONDS])
    expect(osc.stoppedAt).toBeGreaterThan(start + 16 * TICK_SECONDS - 1e-9)
    expect(ctx.resumed).toBe(1)
  })

  it('rests and unfilled notes (B#, C!) are silent', () => {
    const { ctx, preview } = setup()
    preview.play(parsePlay('ixb#'))
    const gain = ctx.gains[0] as FakeGain
    expect(gain.gain.events.every((e) => e.value === 0)).toBe(true)
    expect((ctx.oscillators[0] as FakeOscillator).frequency.events).toEqual([])
  })

  it('drums sweep through their table 1 ms per entry, then stay silent', () => {
    const { ctx, preview } = setup()
    preview.play(parsePlay('q1'))
    const osc = ctx.oscillators[0] as FakeOscillator
    const start = osc.startedAt ?? 0
    const table = SOUND_DRUM_TABLE[1] ?? []
    expect(osc.frequency.events.map((e) => Math.round(e.value))).toEqual(table.map((hz) => Math.round(speakerFrequency(hz))))
    osc.frequency.events.forEach((e, i) => expect(e.time).toBeCloseTo(start + i * 0.001, 9))
    const gain = ctx.gains[0] as FakeGain
    expect(gain.gain.events).toContainEqual({ value: 0, time: start + table.length * 0.001 })
  })

  it('stop() silences and releases the voice; playing reflects the state', () => {
    const { ctx, preview } = setup()
    expect(preview.playing).toBe(false)
    preview.play(parsePlay('wc'))
    expect(preview.playing).toBe(true)
    preview.stop()
    expect(preview.playing).toBe(false)
    const osc = ctx.oscillators[0] as FakeOscillator
    expect(osc.disconnected).toBe(true)
    expect((ctx.gains[0] as FakeGain).gain.value).toBe(0)
  })

  it('a new play replaces the current one, and the end of playback clears playing', () => {
    const { ctx, preview } = setup()
    preview.play(parsePlay('wc'))
    preview.playText('wd')
    expect(ctx.oscillators.length).toBe(2)
    expect((ctx.oscillators[0] as FakeOscillator).disconnected).toBe(true)
    const second = ctx.oscillators[1] as FakeOscillator
    second.onended?.()
    expect(preview.playing).toBe(false)
  })

  it('does nothing for empty music and closes the context on dispose', () => {
    const { ctx, preview } = setup()
    expect(preview.play([])).toBe(0)
    expect(ctx.oscillators.length).toBe(0)
    preview.playText('c')
    preview.dispose()
    expect(ctx.closed).toBe(true)
    expect(preview.playing).toBe(false)
  })

  it('playText plays only what ZZT keeps: 255 characters, 127 events (SoundParse result is a string[255])', () => {
    const { ctx, preview } = setup()
    const seconds = preview.playText(`t${'c'.repeat(200)}`)
    expect(seconds).toBeCloseTo(127 * TICK_SECONDS, 9)
    expect((ctx.oscillators[0] as FakeOscillator).frequency.events.length).toBe(127)
  })

  it('reports missing WebAudio clearly', () => {
    expect(() => createMusicPreview().play(parsePlay('c'))).toThrow(/WebAudio/)
  })
})
