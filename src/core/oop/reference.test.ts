/**
 * Differential test: an independent, literal transcription of OopExecute's
 * per-line dispatch (OOP.PAS:554-822, OopReadChar/OopReadWord/OopReadValue/
 * OopParseDirection/OopParseTile/OopCheckCondition) compared with the
 * analyzer's op list. Every guard is taken in the direction that keeps the
 * line running (#if true, #try blocked, #give/#take failed), sends never jump,
 * and a runtime error (OopError: DataPos := -1) stops the line, so the
 * reference visits every instruction the analyzer must classify.
 */
import { describe, expect, it } from 'vitest'
import { analyzeCode } from './analyze'
import { parsePlay } from './play'
import { makeRng } from '../format/testUtils'

type RefEvent = string

const COLOURS = ['BLUE', 'GREEN', 'CYAN', 'RED', 'PURPLE', 'YELLOW', 'WHITE']
const ELEMENTS = [
  'EMPTY', '', '', 'MONITOR', 'PLAYER', 'AMMO', 'TORCH', 'GEM', 'KEY', 'DOOR', 'SCROLL', 'PASSAGE', 'DUPLICATOR', 'BOMB',
  'ENERGIZER', 'STAR', 'CLOCKWISE', 'COUNTER', 'BULLET', 'WATER', 'FOREST', 'SOLID', 'NORMAL', 'BREAKABLE', 'BOULDER',
  'SLIDERNS', 'SLIDEREW', 'FAKE', 'INVISIBLE', 'BLINKWALL', 'TRANSPORTER', 'LINE', 'RICOCHET', '', 'BEAR', 'RUFFIAN',
  'OBJECT', 'SLIME', 'SHARK', 'SPINNINGGUN', 'PUSHER', 'LION', 'TIGER', '', 'HEAD', 'SEGMENT',
]

/** Runs one line of `code` starting at `start` the way OopExecute does; returns the instructions it meets. */
function referenceLine(code: string, start: number): RefEvent[] {
  let position = start
  let ch = 0
  let word = ''
  let value = -1
  const events: RefEvent[] = []
  const readChar = (): void => {
    if (position >= 0 && position < code.length) {
      ch = code.charCodeAt(position)
      position++
    } else ch = 0
  }
  const up = (c: number): number => (c >= 0x61 && c <= 0x7a ? c - 0x20 : c)
  const readWord = (): void => {
    word = ''
    do readChar()
    while (ch === 0x20)
    ch = up(ch)
    if (ch < 0x30 || ch > 0x39) {
      while ((ch >= 0x41 && ch <= 0x5a) || ch === 0x3a || (ch >= 0x30 && ch <= 0x39) || ch === 0x5f) {
        if (word.length < 20) word += String.fromCharCode(ch)
        readChar()
        ch = up(ch)
      }
    }
    if (position > 0) position--
  }
  const readValue = (): void => {
    let s = ''
    do readChar()
    while (ch === 0x20)
    while (ch >= 0x30 && ch <= 0x39) {
      if (s.length < 20) s += String.fromCharCode(ch)
      readChar()
    }
    if (position > 0) position--
    value = s === '' ? -1 : Number(s)
  }
  /** OopParseDirection: returns [ok, zero]. */
  const parseDirection = (): [boolean, boolean] => {
    switch (word) {
      case 'N': case 'NORTH': case 'S': case 'SOUTH': case 'E': case 'EAST': case 'W': case 'WEST':
      case 'SEEK': case 'FLOW': case 'RND': case 'RNDNS': case 'RNDNE':
        return [true, false]
      case 'I': case 'IDLE':
        return [true, true]
      case 'CW': case 'CCW': case 'RNDP': case 'OPP':
        readWord()
        return parseDirection()
      default:
        return [false, true]
    }
  }
  const parseTile = (): boolean => {
    readWord()
    if (COLOURS.includes(word)) readWord()
    return ELEMENTS.includes(word)
  }
  /** OopCheckCondition with every test true; false = runtime error. */
  const checkCondition = (): boolean => {
    if (word === 'NOT') {
      readWord()
      return checkCondition()
    }
    if (word === 'BLOCKED') {
      readWord()
      return parseDirection()[0]
    }
    if (word === 'ANY') return parseTile()
    return true
  }
  /** OopChar after a read (a function, so TypeScript does not narrow the mutable variable). */
  const oopChar = (): number => ch
  const lineEnd = code.indexOf('\r', start) < 0 ? code.length : code.indexOf('\r', start)

  // ReadInstruction
  for (let guard = 0; guard < 1000; guard++) {
    if (position > lineEnd) return events // the previous instruction consumed the CR
    readChar()
    if (ch === 0x3a || ch === 0x27 || ch === 0x40) return events
    if (ch === 0x2f || ch === 0x3f) {
      readWord()
      if (!parseDirection()[0]) {
        events.push('move!')
        return events
      }
      events.push('move')
      readChar()
      if (oopChar() !== 0x0d) position--
      if (oopChar() === 0x0d || oopChar() === 0) return events
      continue
    }
    if (ch === 0x23) {
      // ReadCommand
      let redispatch = false
      for (;;) {
        readWord()
        if (word === 'THEN') readWord()
        if (word.length === 0) {
          redispatch = true
          break
        }
        const cmd = word
        let stop = false
        let again = false
        switch (cmd) {
          case 'GO': case 'WALK': case 'SHOOT': case 'THROWSTAR':
            readWord()
            stop = !parseDirection()[0]
            break
          case 'TRY':
            readWord()
            if (parseDirection()[0]) again = true
            else stop = true
            break
          case 'SET': case 'CLEAR': case 'SEND': case 'ZAP': case 'RESTORE': case 'BIND':
            readWord()
            break
          case 'IF':
            readWord()
            if (checkCondition()) again = true
            else stop = true
            break
          case 'GIVE': case 'TAKE':
            readWord()
            if (['HEALTH', 'AMMO', 'GEMS', 'TORCHES', 'SCORE', 'TIME'].includes(word)) {
              readValue()
              if (value > 0) again = true
            }
            break
          case 'BECOME':
            stop = !parseTile()
            break
          case 'PUT': {
            readWord()
            const [ok, zero] = parseDirection()
            stop = !ok || zero || !parseTile()
            break
          }
          case 'CHANGE':
            stop = !parseTile() || !parseTile()
            break
          case 'PLAY':
            events.push(`#${cmd}`)
            return events
          case 'CYCLE': case 'CHAR':
            readValue()
            break
          default:
            break
        }
        events.push(stop ? `#${cmd}!` : `#${cmd}`)
        if (stop) return events
        if (!again) return events // lineFinished: OopSkipLine
      }
      if (redispatch) continue
    }
    if (ch === 0x0d) {
      events.push('blank')
      return events
    }
    if (ch === 0) {
      events.push('end')
      return events
    }
    events.push('text')
    return events
  }
  return events
}

function analyzerLine(code: string, lineIndex: number): RefEvent[] {
  const line = analyzeCode(code).lines[lineIndex]
  if (!line) return []
  return line.ops.map((op) => {
    if (op.type === 'move') return op.direction.valid ? 'move' : 'move!'
    if (op.type === 'command') return `#${op.word.word}${op.failed ? '!' : ''}`
    return op.type
  })
}

const PIECES = [
  '#', '#', '/', '?', ':', "'", '@', '!', '$', ' ', '  ', '0', '3', '-', '_', 'go', 'n', 'seek', 'cw', 'opp', 'rndp', 'i',
  'if', 'not', 'any', 'blocked', 'then', 'red', 'gem', 'object', 'blink_wall', 'put', 'change', 'become', 'give',
  'take', 'gems', 'time', 'send', 'zap', 'restore', 'bind', 'try', 'walk', 'shoot', 'all:', 'touch', 'restart', 'play',
  'set', 'clear', 'flag', 'lock', 'end', 'die', 'char', 'cycle', 'abcdefghijklmnopqrstuvwxyz', '\x82', '5', '12',
]

const STARTS = ['#', '/', '?', '#if x', '#if not blocked', '#try', '#take gems 5', '#give ammo', '#if any', '/n', '#then', '# ', '']

describe('analyzer vs a literal transcription of OopExecute (OOP.PAS:554-822)', () => {
  it('the transcription itself follows the source on known lines', () => {
    expect(referenceLine('@x\r#if x go n\r', 3)).toEqual(['#IF', '#GO'])
  })
  it('agrees on every instruction of 20000 random lines', () => {
    const rng = makeRng(0x0bad)
    let multi = 0
    const kinds = new Set<string>()
    for (let round = 0; round < 20000; round++) {
      let line = STARTS[rng.int(0, STARTS.length - 1)] ?? ''
      const n = rng.int(1, 12)
      for (let i = 0; i < n; i++) line += (rng.int(0, 2) === 0 ? '' : ' ') + (PIECES[rng.int(0, PIECES.length - 1)] ?? '')
      if (rng.int(0, 1) === 0) line = line.trimStart()
      const code = `@x\r${line}\r`
      if (line.startsWith('\r')) continue
      const ref = referenceLine(code, 3)
      expect(analyzerLine(code, 1), JSON.stringify(line)).toEqual(ref)
      if (ref.length > 1) multi++
      for (const e of ref) kinds.add(e.replace(/^#[A-Z_:0-9]+(!?)$/, '#cmd$1'))
    }
    // the generator exercises re-dispatch, guards and every instruction kind
    expect(multi).toBeGreaterThan(300)
    expect([...kinds].sort()).toEqual(['#cmd', '#cmd!', 'blank', 'move', 'move!', 'text'])
  })
})

/** Literal transcription of SOUNDS.PAS SoundParse (lines 223-339) producing the output bytes. */
function referenceSoundParse(text: string): number[] {
  let input = text.slice(0, 255)
  const out: number[] = []
  let octave = 3
  let duration = 1
  const int16 = (v: number): number => ((v & 0xffff) << 16) >> 16
  const emit = (a: number, b: number): void => {
    // output: string (255): concatenation beyond 255 characters is truncated
    if (out.length < 255) out.push(a & 0xff)
    if (out.length < 255) out.push(b & 0xff)
  }
  while (input.length !== 0) {
    const c = input[0]?.toUpperCase() ?? ''
    if (c === 'T') duration = 1
    else if (c === 'S') duration = 2
    else if (c === 'I') duration = 4
    else if (c === 'Q') duration = 8
    else if (c === 'H') duration = 16
    else if (c === 'W') duration = 32
    else if (c === '.') duration = Math.trunc(int16(duration * 3) / 2)
    else if (c === '3') duration = Math.trunc(duration / 3)
    else if (c === '+') octave = octave < 6 ? octave + 1 : octave
    else if (c === '-') octave = octave > 1 ? octave - 1 : octave
    else if (c >= 'A' && c <= 'G') {
      let tone = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[c] ?? 0
      input = input.slice(1)
      const acc = input[0] ?? ''
      if (acc === '!') {
        tone--
        input = input.slice(1)
      } else if (acc === '#') {
        tone++
        input = input.slice(1)
      }
      emit(octave * 16 + tone, duration)
      continue
    } else if (c === 'X') emit(0, duration)
    else if (c >= '0' && c <= '9') emit(0xf0 + c.charCodeAt(0) - 0x30, duration)
    input = input.slice(1)
  }
  return out
}

describe('parsePlay vs a literal transcription of SoundParse (SOUNDS.PAS:223-339)', () => {
  it('produces the same byte pairs for 5000 random music strings (only complete pairs are played)', () => {
    const rng = makeRng(0x5eed)
    const alphabet = 'tsiqhw.3+-cdefgabx0124567899#! ?zTCX'
    for (let round = 0; round < 5000; round++) {
      let text = ''
      const n = rng.int(0, round % 10 === 0 ? 400 : 40)
      for (let i = 0; i < n; i++) text += alphabet[rng.int(0, alphabet.length - 1)] ?? ''
      const bytes = referenceSoundParse(text)
      const pairs: number[] = []
      for (let i = 0; i + 1 < bytes.length; i += 2) pairs.push(bytes[i] ?? -1, bytes[i + 1] ?? -1)
      const ours = parsePlay(text).flatMap((n) => [
        n.kind === 'rest' ? 0 : n.kind === 'drum' ? 0xf0 + (n.drum ?? 0) : (n.noteByte ?? -1),
        n.durationByte,
      ])
      expect(ours, text).toEqual(pairs)
    }
  })
})
