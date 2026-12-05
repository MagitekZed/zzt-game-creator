import { describe, expect, it } from 'vitest'
import { parsePlay, playDurationTicks, scanPlay, speakerFrequency, SOUND_DRUM_TABLE, SOUND_FREQ_TABLE, TICK_SECONDS } from './play'

// 03 §14.3 table (Hz). The C of octaves 3, 4 and 6 is 255/511/2047 when SoundInitFreqTable's
// Exp/Ln arithmetic is done in IEEE double (exactly 256/512/2048 would need exact arithmetic).
const FREQS: Record<number, number[]> = {
  1: [64, 67, 71, 76, 80, 85, 90, 95, 101, 107, 114, 120],
  2: [128, 135, 143, 152, 161, 170, 181, 191, 203, 215, 228, 241],
  3: [255, 271, 287, 304, 322, 341, 362, 383, 406, 430, 456, 483],
  4: [511, 542, 574, 608, 645, 683, 724, 767, 812, 861, 912, 966],
  5: [1024, 1084, 1149, 1217, 1290, 1366, 1448, 1534, 1625, 1722, 1824, 1933],
  6: [2047, 2169, 2298, 2435, 2580, 2733, 2896, 3068, 3250, 3444, 3649, 3866],
}

describe('SoundFreqTable (SOUNDS.PAS SoundInitFreqTable, 03 §14.3)', () => {
  it('matches the research table for octaves 1-6', () => {
    for (let octave = 1; octave <= 6; octave++) {
      for (let tone = 0; tone < 12; tone++) expect(SOUND_FREQ_TABLE[octave * 16 + tone]).toBe(FREQS[octave]?.[tone])
    }
  })
  it('leaves the slots 12..15 of every octave (and 0..15) unfilled', () => {
    for (const i of [0, 15, 28, 29, 30, 31, 47, 60, 108]) expect(SOUND_FREQ_TABLE[i]).toBe(0)
  })
  it('wraps word overflow for octaves above 10', () => {
    expect(SOUND_FREQ_TABLE[11 * 16]).toBe((32 * 2 ** 11) & 0xffff)
  })
})

describe('parsePlay (SOUNDS.PAS SoundParse, 03 §14.1)', () => {
  it('starts at octave 3 and duration 1 (T)', () => {
    expect(parsePlay('c')).toEqual([
      { kind: 'note', frequencyHz: 255, noteByte: 0x30, octave: 3, tone: 0, durationByte: 1, durationTicks: 1, duration: 1, from: 0, to: 1 },
    ])
    expect(parsePlay('a')[0]?.frequencyHz).toBe(430)
  })

  it.each([
    ['t', 1, 1, 0, 0],
    ['s', 2, 3, 0, 1],
    ['i', 4, 6, 1, 2],
    ['q', 8, 12, 2, 4],
    ['h', 16, 24, 5, 8],
    ['w', 32, 48, 10, 16],
  ])('duration %s: plain %i, dotted %i, triplet %i, dotted triplet %i (03 §14.2)', (letter, plain, dotted, triplet, dottedTriplet) => {
    expect(parsePlay(`${letter}c`)[0]?.duration).toBe(plain)
    expect(parsePlay(`${letter}.c`)[0]?.duration).toBe(dotted)
    expect(parsePlay(`${letter}3c`)[0]?.duration).toBe(triplet)
    expect(parsePlay(`${letter}.3c`)[0]?.duration).toBe(dottedTriplet)
  })

  it('modifiers are persistent until the next duration letter (q.cde all dotted)', () => {
    expect(parsePlay('q.cde').map((n) => n.duration)).toEqual([12, 12, 12])
    expect(parsePlay('q.cqd').map((n) => n.duration)).toEqual([12, 8])
    expect(parsePlay('w.3c')[0]?.duration).toBe(16)
  })

  it('duration 0 plays 256 ticks; durations above 255 wrap', () => {
    const t3 = parsePlay('t3c')[0]
    expect(t3).toMatchObject({ duration: 0, durationByte: 0, durationTicks: 256 })
    const w5 = parsePlay('w.....c')[0]
    expect(w5).toMatchObject({ duration: 243, durationTicks: 243 })
    const w6 = parsePlay('w......c')[0]
    expect(w6).toMatchObject({ duration: 364, durationByte: 108, durationTicks: 108 })
  })

  it('+ and - change the octave within 1..6', () => {
    expect(parsePlay('+a')[0]).toMatchObject({ octave: 4, frequencyHz: 861 })
    expect(parsePlay('-a')[0]).toMatchObject({ octave: 2, frequencyHz: 215 })
    expect(parsePlay('+++++a')[0]).toMatchObject({ octave: 6, frequencyHz: 3444 })
    expect(parsePlay('------a')[0]).toMatchObject({ octave: 1, frequencyHz: 107 })
  })

  it('reads one accidental right after the note', () => {
    expect(parsePlay('c#')[0]).toMatchObject({ tone: 1, frequencyHz: 271, to: 2 })
    expect(parsePlay('d!')[0]).toMatchObject({ tone: 1, frequencyHz: 271 })
    expect(parsePlay('c##').length).toBe(1)
    expect(parsePlay('c #').map((n) => n.tone)).toEqual([0])
  })

  it('C! and B# index unfilled slots (frequency 0, silent)', () => {
    expect(parsePlay('c!')[0]).toMatchObject({ kind: 'note', tone: -1, noteByte: 47, frequencyHz: 0 })
    expect(parsePlay('b#')[0]).toMatchObject({ kind: 'note', tone: 12, noteByte: 60, frequencyHz: 0 })
  })

  it('X is a rest and digits except 3 are drums', () => {
    expect(parsePlay('qx')[0]).toMatchObject({ kind: 'rest', durationTicks: 8 })
    expect(parsePlay('i0124').map((n) => [n.kind, n.drum])).toEqual([
      ['drum', 0],
      ['drum', 1],
      ['drum', 2],
      ['drum', 4],
    ])
    expect(parsePlay('q3x')[0]?.duration).toBe(2)
    expect(parsePlay('3').length).toBe(0)
  })

  it('ignores everything else and reports it', () => {
    const scan = scanPlay('c z;d')
    expect(scan.notes.map((n) => n.tone)).toEqual([0, 2])
    expect(scan.events.filter((e) => e.kind === 'ignored').map((e) => e.from)).toEqual([2, 3])
    expect(scan.byteLength).toBe(4)
  })

  it('is case-insensitive', () => {
    expect(parsePlay('QC')).toEqual(parsePlay('qc'))
  })

  it('classifies characters for highlighting', () => {
    expect(scanPlay('q.+c#x3 9').tokens.map((t) => t.kind)).toEqual(['duration', 'modifier', 'octave', 'note', 'rest', 'modifier', 'drum'])
  })

  it('reports + above 6 and - below 1', () => {
    expect(scanPlay('++++c').events.filter((e) => e.kind === 'octaveClamped').map((e) => e.from)).toEqual([3])
  })

  it('sums durations', () => {
    expect(playDurationTicks(parsePlay('qcdx'))).toBe(24)
    expect(TICK_SECONDS).toBeCloseTo(0.0549, 4)
  })
})

describe('SoundDrumTable (SOUNDS.PAS SoundInitDrumTable, 03 §14.4)', () => {
  it('drum 0 is one 3200 Hz entry', () => {
    expect(SOUND_DRUM_TABLE[0]).toEqual([3200])
  })
  it('drums 1, 2, 6 and 7 follow their formulas', () => {
    expect(SOUND_DRUM_TABLE[1]).toEqual(Array.from({ length: 14 }, (_, k) => (k + 1) * 100 + 1000))
    expect(SOUND_DRUM_TABLE[2]).toEqual(Array.from({ length: 14 }, (_, k) => ((k + 1) % 2) * 1600 + 1600 + ((k + 1) % 4) * 1600))
    expect(SOUND_DRUM_TABLE[2]?.slice(0, 4)).toEqual([4800, 4800, 8000, 1600])
    expect(SOUND_DRUM_TABLE[6]?.slice(0, 6)).toEqual([2200, 1760, 1760, 1320, 2640, 880])
    expect(SOUND_DRUM_TABLE[7]?.[0]).toBe(688)
    expect(SOUND_DRUM_TABLE[7]?.[13]).toBe(532)
  })
  it('drum 3 exists but is silent (14 zero entries)', () => {
    expect(SOUND_DRUM_TABLE[3]).toEqual(new Array(14).fill(0))
  })
  it('random drums stay in their ranges', () => {
    for (const f of SOUND_DRUM_TABLE[4] ?? []) expect(f >= 500 && f < 5500).toBe(true)
    SOUND_DRUM_TABLE[5]?.forEach((f, k) => (k % 2 === 0 ? expect(f).toBe(1600) : expect(f >= 800 && f < 2400).toBe(true)))
    SOUND_DRUM_TABLE[8]?.forEach((f, k) => {
      const i = k + 1
      expect(f <= i * 20 + 1200 && f > i * 20 + 1200 - i * 40).toBe(true)
    })
    for (const f of SOUND_DRUM_TABLE[9] ?? []) expect(f >= 220 && f < 660).toBe(true)
    expect(SOUND_DRUM_TABLE.slice(1).every((d) => d.length === 14)).toBe(true)
  })
})

describe('speakerFrequency (TP CRT Sound)', () => {
  it('uses the PIT divisor 1193181 div Hz', () => {
    expect(speakerFrequency(430)).toBeCloseTo(1193181 / 2774, 6)
  })
  it('ignores frequencies below 19 Hz (silence)', () => {
    expect(speakerFrequency(0)).toBe(0)
    expect(speakerFrequency(18)).toBe(0)
    expect(speakerFrequency(19)).toBeGreaterThan(0)
  })
})
