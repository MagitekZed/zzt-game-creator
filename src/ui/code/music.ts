/**
 * `#play` preview (UI-SPEC §11.8): which music one Alt+P plays, and a
 * player that drives src/editor/musicPreview (WebAudio square wave, ZZT's
 * frequency and drum tables) and reports the note being played.
 *
 * Queue semantics (SOUNDS.PAS SoundQueue, 03 §14.5, lint L103): `#play` does
 * not end the turn, so consecutive `#play` lines up to the next turn-ending
 * instruction are queued together; a line that would push the queue past 127
 * notes is dropped whole.
 */

import type { OopOp, Program } from '../../core/oop/analyze'
import { resolveLabel } from '../../core/oop/analyze'
import { SOUND_MAX_EVENTS, TICK_SECONDS, parsePlay } from '../../core/oop/play'
import type { PlayNote } from '../../core/oop/play'
import { createMusicPreview } from '../../editor/musicPreview'
import type { MusicPreview, MusicPreviewOptions } from '../../editor/musicPreview'

export interface MusicSegment {
  /** 0-based program line. */
  readonly line: number
  /** Offsets of the music text (after `#play`). */
  readonly from: number
  readonly to: number
  readonly notes: readonly PlayNote[]
  /** True when the queue was full and ZZT drops this whole line (L103). */
  readonly dropped: boolean
}

function endsTurn(program: Program, op: OopOp): boolean {
  if (op.conditional) return false
  if (op.type === 'move' || op.type === 'end') return true
  if (op.type !== 'command') return false
  if (op.failed) return true
  switch (op.command) {
    case 'GO':
    case 'SHOOT':
    case 'THROWSTAR':
    case 'IDLE':
    case 'END':
    case 'DIE':
    case 'BECOME':
    case 'RESTART':
      return true
    default:
      break
  }
  if (op.send && (op.command === 'SEND' || op.command === null) && (op.send.target === null || op.send.target === 'SELF')) {
    return op.send.label === 'RESTART' || resolveLabel(program, op.send.label) !== undefined
  }
  return false
}

/** The music Alt+P plays from `line`: that `#play` line and the ones queued with it. Empty when the line has no #play. */
export function musicQueueAt(program: Program, line: number): MusicSegment[] {
  const ops = program.ops
  const start = ops.findIndex((op) => op.line === line && op.type === 'command' && op.music !== undefined)
  if (start < 0) return []
  const out: MusicSegment[] = []
  let queued = 0
  for (let k = start; k < ops.length; k++) {
    const op = ops[k] as OopOp
    if (op.type === 'command' && op.music) {
      const notes = parsePlay(op.music.text)
      const n = Math.min(notes.length, SOUND_MAX_EVENTS)
      const dropped = queued > 0 && n > 0 && queued + n > SOUND_MAX_EVENTS
      if (!dropped) queued += n
      out.push({ line: op.line, from: op.music.from, to: op.music.to, notes, dropped })
    }
    if (endsTurn(program, op)) break
  }
  return out
}

/** The 0-based lines that hold a `#play` command. */
export function playLines(program: Program): Set<number> {
  const out = new Set<number>()
  for (const op of program.ops) if (op.type === 'command' && op.music) out.add(op.line)
  return out
}

export interface PlayingNote {
  /** Offsets of the note token in the program text. */
  readonly from: number
  readonly to: number
}

export interface MusicState {
  readonly playing: boolean
  /** Lines being played (their ▶ becomes ■). */
  readonly lines: readonly number[]
  readonly note: PlayingNote | null
  /** Segments ZZT would drop (struck through while playing). */
  readonly dropped: readonly { from: number; to: number }[]
}

const IDLE: MusicState = Object.freeze({ playing: false, lines: [], note: null, dropped: [] })

/**
 * The one music player of the app (only one tune plays at a time). Audio
 * starts only from a user gesture (Alt+P, a click), per §23.
 */
export class MusicPlayer {
  private preview: MusicPreview | null = null
  private volume = 0.2
  private timers: ReturnType<typeof setTimeout>[] = []
  private state: MusicState = IDLE
  private readonly listeners = new Set<(s: MusicState) => void>()
  /** Set when the browser could not play audio. */
  unavailable = false

  constructor(private readonly options: Omit<MusicPreviewOptions, 'volume'> = {}) {}

  get current(): MusicState {
    return this.state
  }

  subscribe(fn: (s: MusicState) => void): () => void {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  /** Output volume 0..1 (Settings › Code › #play volume). */
  setVolume(v: number): void {
    const next = Math.max(0, Math.min(1, v))
    if (next === this.volume) return
    this.volume = next
    this.preview?.dispose()
    this.preview = null
  }

  /** Plays the queued segments; returns the length in seconds (0 when nothing plays). */
  play(segments: readonly MusicSegment[]): number {
    this.stop()
    const notes: PlayNote[] = []
    const marks: Array<{ at: number; note: PlayingNote }> = []
    let t = 0
    for (const seg of segments) {
      if (seg.dropped) continue
      for (const n of seg.notes) {
        notes.push(n)
        marks.push({ at: t, note: { from: seg.from + n.from, to: seg.from + n.to } })
        t += n.durationTicks * TICK_SECONDS
      }
    }
    if (notes.length === 0 || this.volume <= 0) {
      if (notes.length > 0) this.emit({ ...IDLE })
      return 0
    }
    this.preview ??= createMusicPreview({ ...this.options, volume: this.volume })
    let length = 0
    try {
      length = this.preview.play(notes)
    } catch {
      // No WebAudio in this browser (or it refused to start): stay silent.
      this.unavailable = true
      return 0
    }
    const lines = [...new Set(segments.map((s) => s.line))]
    const dropped = segments.filter((s) => s.dropped).map((s) => ({ from: s.from, to: s.to }))
    this.emit({ playing: true, lines, note: marks[0]?.note ?? null, dropped })
    for (const m of marks.slice(1)) this.timers.push(setTimeout(() => this.emit({ ...this.state, note: m.note }), m.at * 1000))
    this.timers.push(setTimeout(() => this.finish(), length * 1000 + 40))
    return length
  }

  stop(): void {
    for (const t of this.timers) clearTimeout(t)
    this.timers = []
    this.preview?.stop()
    if (this.state.playing) this.emit(IDLE)
  }

  dispose(): void {
    this.stop()
    this.preview?.dispose()
    this.preview = null
  }

  private finish(): void {
    for (const t of this.timers) clearTimeout(t)
    this.timers = []
    this.emit(IDLE)
  }

  private emit(s: MusicState): void {
    this.state = s
    for (const l of this.listeners) l(s)
  }
}

let shared: MusicPlayer | null = null

/** The app's music player. */
export function musicPlayer(): MusicPlayer {
  shared ??= new MusicPlayer()
  return shared
}

/** Tests: replace the shared player. */
export function setMusicPlayerForTests(p: MusicPlayer | null): void {
  shared?.dispose()
  shared = p
}
