/**
 * `#play` music notation, exactly as SOUNDS.PAS › SoundParse reads it, plus the
 * engine's frequency and drum tables (docs/research/03-zzt-oop.md §14).
 *
 * Timing: one duration unit is one INT 1Ch timer tick (65536 / 1193182 s,
 * about 54.9 ms); `SoundDurationMultiplier` is always 1 (SOUNDS.PAS:351).
 */

import type { ByteString } from '../model'
import { upCase } from './lexer'

/** The PC's programmable interval timer input clock in Hz (TP CRT `Sound` divides 1193181 = $1234DD by the frequency). */
export const PIT_CLOCK_HZ = 1193181
/** Seconds per timer tick at the BIOS default rate (65536 PIT counts per INT 08h/1Ch). */
export const TICK_SECONDS = 65536 / 1193182

/**
 * `SoundFreqTable[1..255]` (SOUNDS.PAS › SoundInitFreqTable): for octave 1..15
 * and tone 0..11, `Trunc(32 * 2^octave * 2^(tone/12))` computed by repeated
 * multiplication; index = octave * 16 + tone; every other slot is 0 (never
 * filled). Computed here in IEEE double, the way emulators do: the C of
 * octaves 3, 4 and 6 come out 255, 511 and 2047 (exactly 256/512/2048 in exact
 * arithmetic; Turbo Pascal's 6-byte Real may round either way, 03 §14.3,
 * UNVERIFIED). The table is a `word` array, so values are kept modulo 65536.
 */
export const SOUND_FREQ_TABLE: readonly number[] = (() => {
  const table = new Array<number>(256).fill(0)
  const freqC1 = 32.0
  const ln2 = Math.log(2.0)
  const noteStep = Math.exp(ln2 / 12.0)
  for (let octave = 1; octave <= 15; octave++) {
    let noteBase = Math.exp(octave * ln2) * freqC1
    for (let note = 0; note <= 11; note++) {
      table[octave * 16 + note] = Math.trunc(noteBase) & 0xffff
      noteBase *= noteStep
    }
  }
  return Object.freeze(table)
})()

/**
 * Turbo Pascal's `Random(range)` with the default `RandSeed = 0`: the drum
 * tables are built in the Sounds unit initialisation, before ZZT.PAS calls
 * `Randomize` (ZZT.PAS:146). Linear congruential generator
 * `seed := seed * $08088405 + 1`, result = high word of seed * range div 65536.
 * Best effort (the exact TP runtime routine is not in the Reconstruction);
 * results can differ by at most 1 Hz from the real tables.
 */
function makeTurboPascalRandom(): (range: number) => number {
  let seed = 0
  return (range: number): number => {
    seed = (Math.imul(seed, 0x08088405) + 1) >>> 0
    return Math.floor(((seed >>> 16) * range) / 65536)
  }
}

/**
 * `SoundDrumTable[0..9]` (SOUNDS.PAS › SoundInitDrumTable): the frequencies a
 * drum plays for 1 ms each (`Len` entries). Drum 3 exists in the table (14
 * zero entries) but `#play` can never select it: '3' is the triplet modifier.
 */
export const SOUND_DRUM_TABLE: readonly (readonly number[])[] = (() => {
  const random = makeTurboPascalRandom()
  const data: number[][] = Array.from({ length: 10 }, () => new Array<number>(17).fill(0))
  const len = [1, 14, 14, 14, 14, 14, 14, 14, 14, 14]
  const d = (drum: number): number[] => data[drum] as number[]
  d(0)[1] = 3200
  for (let i = 1; i <= 14; i++) d(1)[i] = i * 100 + 1000
  for (let i = 1; i <= 16; i++) d(2)[i] = (i % 2) * 1600 + 1600 + (i % 4) * 1600
  for (let i = 1; i <= 14; i++) d(4)[i] = random(5000) + 500
  for (let i = 1; i <= 8; i++) {
    d(5)[i * 2 - 1] = 1600
    d(5)[i * 2] = random(1600) + 800
  }
  for (let i = 1; i <= 14; i++) d(6)[i] = (i % 2) * 880 + 880 + (i % 3) * 440
  for (let i = 1; i <= 14; i++) d(7)[i] = 700 - i * 12
  for (let i = 1; i <= 14; i++) d(8)[i] = i * 20 + 1200 - random(i * 40)
  for (let i = 1; i <= 14; i++) d(9)[i] = random(440) + 220
  return Object.freeze(data.map((row, drum) => Object.freeze(row.slice(1, 1 + (len[drum] ?? 0)))))
})()

/** One event of the parsed music, in the order SoundParse emits its byte pairs. */
export interface PlayNote {
  readonly kind: 'note' | 'rest' | 'drum'
  /**
   * For notes: `SoundFreqTable[noteByte]`. 0 for `C!` and `B#` (and C! in
   * octave 1), which index slots that are never filled: Turbo Pascal's
   * `Sound` ignores frequencies below 19 Hz, so these play as silence
   * (UNVERIFIED, 03 §14.3).
   */
  readonly frequencyHz?: number
  /** For drums: 0..9 except 3. */
  readonly drum?: number
  /** For notes: the byte SoundParse writes, `octave * 16 + tone` (tone -1..12). */
  readonly noteByte?: number
  readonly octave?: number
  /** For notes: 0..11 for C..B, -1 for C flat, 12 for B sharp. */
  readonly tone?: number
  /** `Chr(noteDuration)`: the duration byte (noteDuration modulo 256). */
  readonly durationByte: number
  /** Timer ticks the event lasts: the duration byte, or 256 when it is 0 (03 §14.2). */
  readonly durationTicks: number
  /** The unreduced `noteDuration` value (may exceed 255). */
  readonly duration: number
  /** Offsets within the parsed text: the note letter (with accidental), 'x' or the drum digit. */
  readonly from: number
  readonly to: number
}

export type PlayTokenKind = 'note' | 'rest' | 'drum' | 'duration' | 'modifier' | 'octave' | 'ignored'

/** A classified character run of the music text (for highlighting). */
export interface PlayToken {
  readonly kind: PlayTokenKind
  readonly from: number
  readonly to: number
}

/** Things the linter reports about a music string (03 L100-L105). */
export interface PlayEvent {
  readonly kind: 'octaveClamped' | 'triplet' | 'ignored'
  readonly from: number
  readonly to: number
}

export interface PlayScan {
  readonly notes: readonly PlayNote[]
  readonly tokens: readonly PlayToken[]
  readonly events: readonly PlayEvent[]
  /** Length of `SoundParse`'s result in bytes (2 per event, before the 255-character string limit). */
  readonly byteLength: number
}

const DURATION_LETTERS: Readonly<Record<string, number>> = { T: 1, S: 2, I: 4, Q: 8, H: 16, W: 32 }

function toInt16(v: number): number {
  return (v << 16) >> 16
}
const NOTE_TONES: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/**
 * Parses `#play` music exactly like `SoundParse` (SOUNDS.PAS:223-339): every
 * line starts at octave 3 and duration 1; T S I Q H W set the duration; '.'
 * multiplies it by 3 div 2 and '3' divides it by 3 (both persistent); '+'/'-'
 * change the octave within 1..6; A-G play a note, immediately followed by an
 * optional '#' (+1) or '!' (-1); X is a rest; digits other than 3 are drums;
 * everything else is skipped.
 */
export function scanPlay(text: ByteString): PlayScan {
  const notes: PlayNote[] = []
  const tokens: PlayToken[] = []
  const events: PlayEvent[] = []
  let octave = 3
  let duration = 1
  let i = 0
  const durationOf = (): { durationByte: number; durationTicks: number; duration: number } => {
    const durationByte = duration & 0xff
    return { durationByte, durationTicks: durationByte === 0 ? 256 : durationByte, duration }
  }
  while (i < text.length) {
    const ch = String.fromCharCode(upCase(text.charCodeAt(i)))
    const from = i
    const letterDuration = DURATION_LETTERS[ch]
    const tone = NOTE_TONES[ch]
    if (letterDuration !== undefined) {
      duration = letterDuration
      tokens.push({ kind: 'duration', from, to: ++i })
    } else if (ch === '.') {
      // `(noteDuration * 3) div 2` in 16-bit integer arithmetic (range checks off: it wraps).
      duration = Math.trunc(toInt16(duration * 3) / 2)
      tokens.push({ kind: 'modifier', from, to: ++i })
    } else if (ch === '3') {
      // '3' is matched before the drum range '0'..'9' (SoundParse case order).
      duration = Math.trunc(duration / 3)
      tokens.push({ kind: 'modifier', from, to: ++i })
      events.push({ kind: 'triplet', from, to: i })
    } else if (ch === '+' || ch === '-') {
      const before = octave
      if (ch === '+' && octave < 6) octave++
      if (ch === '-' && octave > 1) octave--
      tokens.push({ kind: 'octave', from, to: ++i })
      if (octave === before) events.push({ kind: 'octaveClamped', from, to: i })
    } else if (tone !== undefined) {
      let t = tone
      i++
      const next = i < text.length ? text[i] : ''
      if (next === '!') {
        t--
        i++
      } else if (next === '#') {
        t++
        i++
      }
      const noteByte = (octave * 16 + t) & 0xff
      notes.push({ kind: 'note', frequencyHz: SOUND_FREQ_TABLE[noteByte] ?? 0, noteByte, octave, tone: t, ...durationOf(), from, to: i })
      tokens.push({ kind: 'note', from, to: i })
    } else if (ch === 'X') {
      i++
      notes.push({ kind: 'rest', ...durationOf(), from, to: i })
      tokens.push({ kind: 'rest', from, to: i })
    } else if (ch >= '0' && ch <= '9') {
      i++
      notes.push({ kind: 'drum', drum: ch.charCodeAt(0) - 0x30, ...durationOf(), from, to: i })
      tokens.push({ kind: 'drum', from, to: i })
    } else {
      i++
      if (ch !== ' ') {
        tokens.push({ kind: 'ignored', from, to: i })
        events.push({ kind: 'ignored', from, to: i })
      }
    }
  }
  return { notes, tokens, events, byteLength: notes.length * 2 }
}

/**
 * `SoundParse`'s result holds at most 127 events: it is a 255-character Pascal
 * string with 2 bytes per event, so a 128th event keeps only its first byte and
 * `SoundTimerHandler` stops before it (`SoundBufferPos >= Length(SoundBuffer)`,
 * SOUNDS.PAS:199, 326-333; 03 §14.5).
 */
export const SOUND_MAX_EVENTS = 127
/** `SoundParse(input: string)` receives at most 255 characters (OopReadLineToEnd, 03 §1.5). */
const SOUND_INPUT_MAX = 255

/**
 * The notes, rests and drums ZZT actually plays for a `#play` argument, in
 * order (SoundParse; 03 §14): only the first 255 characters are read and at
 * most 127 events are kept. `scanPlay` reports everything, for linting.
 */
export function parsePlay(text: ByteString): PlayNote[] {
  return scanPlay(text.slice(0, SOUND_INPUT_MAX)).notes.slice(0, SOUND_MAX_EVENTS)
}

/** Total length of the parsed music in timer ticks. */
export function playDurationTicks(notes: readonly PlayNote[]): number {
  return notes.reduce((sum, n) => sum + n.durationTicks, 0)
}

/**
 * The frequency the PC speaker actually produces for a requested `Sound(hz)`:
 * TP CRT programs PIT channel 2 with divisor `1193181 div hz`, and ignores
 * requests below 19 Hz (no sound). Returns 0 for silence.
 */
export function speakerFrequency(hz: number): number {
  if (hz <= 18) return 0
  const divisor = Math.floor(PIT_CLOCK_HZ / hz)
  return divisor > 0 ? PIT_CLOCK_HZ / divisor : 0
}
