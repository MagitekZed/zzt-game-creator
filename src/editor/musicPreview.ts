/**
 * PC-speaker preview for `#play` music with WebAudio.
 *
 * ZZT plays music from its timer interrupt (SOUNDS.PAS › SoundTimerHandler):
 * each note sounds `Sound(SoundFreqTable[note])` for its duration in timer
 * ticks (about 54.9 ms each); a rest is `NoSound`; a drum plays its
 * `SoundDrumTable` entries for 1 ms each (`Delay(1)`) and is then silent for
 * the rest of its duration. The PC speaker is a square wave whose frequency is
 * 1193181 / (1193181 div Hz). This module reproduces that with one square
 * oscillator whose frequency and gain are scheduled ahead of time.
 */

import type { ByteString } from '../core/model'
import { parsePlay, speakerFrequency, SOUND_DRUM_TABLE, TICK_SECONDS } from '../core/oop/play'
import type { PlayNote } from '../core/oop/play'

/** The parts of WebAudio this module uses (a real AudioContext satisfies them). */
export interface AudioParamLike {
  value: number
  setValueAtTime(value: number, time: number): unknown
  cancelScheduledValues(time: number): unknown
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike): unknown
  disconnect(): void
}

export interface OscillatorNodeLike extends AudioNodeLike {
  type: string
  readonly frequency: AudioParamLike
  start(when?: number): void
  stop(when?: number): void
  onended: (() => void) | null
}

export interface GainNodeLike extends AudioNodeLike {
  readonly gain: AudioParamLike
}

export interface AudioContextLike {
  readonly currentTime: number
  readonly destination: AudioNodeLike
  createOscillator(): OscillatorNodeLike
  createGain(): GainNodeLike
  resume?(): Promise<void>
  close?(): Promise<void>
}

export interface MusicPreviewOptions {
  /** Creates the audio context on first use (default: `new AudioContext()`). Tests inject a fake. */
  readonly createContext?: () => AudioContextLike
  /** Output gain 0..1 (default 0.12: a full-scale square wave is loud). */
  readonly volume?: number
  /** Seconds per duration unit (default one PC timer tick, 65536 / 1193182 s). */
  readonly tickSeconds?: number
}

export interface MusicPreview {
  /** Plays the notes from now, replacing anything playing. Returns the length in seconds. */
  play(notes: readonly PlayNote[]): number
  /** Parses `#play` music (the text after `#play`) and plays it. */
  playText(text: ByteString): number
  /** Stops immediately. */
  stop(): void
  /** True from play() until the music ends or stop() is called. */
  readonly playing: boolean
  /** Stops and closes the audio context. */
  dispose(): void
}

/** Length of a drum's 1 ms steps (`Delay(1)` in SoundPlayDrum). */
const DRUM_STEP_SECONDS = 0.001
/** Scheduling lead so the first event is not in the past. */
const START_LEAD_SECONDS = 0.03

function defaultContext(): AudioContextLike {
  const Ctor = (globalThis as { AudioContext?: new () => unknown }).AudioContext
  if (!Ctor) throw new Error('WebAudio is not available in this environment')
  return new Ctor() as AudioContextLike
}

/** Creates a music previewer. The audio context is created lazily on the first play (after a user gesture). */
export function createMusicPreview(options: MusicPreviewOptions = {}): MusicPreview {
  const volume = Math.max(0, Math.min(1, options.volume ?? 0.12))
  const tick = options.tickSeconds ?? TICK_SECONDS
  let ctx: AudioContextLike | undefined
  let voice: { osc: OscillatorNodeLike; gain: GainNodeLike } | undefined

  const context = (): AudioContextLike => {
    ctx ??= (options.createContext ?? defaultContext)()
    return ctx
  }

  const release = (v: { osc: OscillatorNodeLike; gain: GainNodeLike }): void => {
    v.osc.onended = null
    try {
      v.osc.stop()
    } catch {
      // already stopped
    }
    v.osc.disconnect()
    v.gain.disconnect()
  }

  const stop = (): void => {
    if (!voice) return
    const v = voice
    voice = undefined
    v.gain.gain.cancelScheduledValues(0)
    v.gain.gain.value = 0
    release(v)
  }

  const play = (notes: readonly PlayNote[]): number => {
    stop()
    if (notes.length === 0) return 0
    const ac = context()
    void ac.resume?.()
    const osc = ac.createOscillator()
    osc.type = 'square'
    const gain = ac.createGain()
    gain.gain.value = 0
    osc.connect(gain)
    gain.connect(ac.destination)
    const start = ac.currentTime + START_LEAD_SECONDS
    let t = start
    const sound = (hz: number, at: number): void => {
      const f = speakerFrequency(hz)
      if (f > 0) {
        osc.frequency.setValueAtTime(f, at)
        gain.gain.setValueAtTime(volume, at)
      } else {
        gain.gain.setValueAtTime(0, at)
      }
    }
    gain.gain.setValueAtTime(0, t)
    for (const n of notes) {
      const duration = n.durationTicks * tick
      if (n.kind === 'note') {
        sound(n.frequencyHz ?? 0, t)
      } else if (n.kind === 'rest') {
        gain.gain.setValueAtTime(0, t)
      } else {
        const steps = SOUND_DRUM_TABLE[n.drum ?? 0] ?? []
        steps.forEach((hz, i) => sound(hz, t + i * DRUM_STEP_SECONDS))
        gain.gain.setValueAtTime(0, t + Math.min(steps.length * DRUM_STEP_SECONDS, duration))
      }
      t += duration
    }
    gain.gain.setValueAtTime(0, t)
    const v = { osc, gain }
    voice = v
    osc.onended = () => {
      if (voice === v) {
        voice = undefined
        release(v)
      }
    }
    osc.start(start)
    osc.stop(t + 0.01)
    return t - start
  }

  return {
    play,
    playText: (text: ByteString) => play(parsePlay(text)),
    stop,
    get playing() {
      return voice !== undefined
    },
    dispose: () => {
      stop()
      void ctx?.close?.()
      ctx = undefined
    },
  }
}
