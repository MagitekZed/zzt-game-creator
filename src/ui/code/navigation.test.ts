import { describe, expect, it, vi } from 'vitest'
import { E } from '../../core/elements'
import type { World } from '../../core/model'
import { analyzeCode } from '../../core/oop/analyze'
import { withStat, withTile, worldWithBoards } from '../../state/testUtils'
import { codeToText } from './codeText'
import { definitionAt, labelLineContaining, labelPickItems, outlineOf, referenceQueryAt } from './navigation'
import { runReferences } from './references'
import { applyRename, planRename, renameSummary } from './rename'
import { MusicPlayer, musicQueueAt, playLines } from './music'
import type { AudioContextLike } from '../../editor/musicPreview'
import { programCode } from './session'

const GUARD = ['@guard', '#end', ':touch', '#send door:open', '#send open', 'Hello', '#end', ':open', '#set haskey', '#end'].join('\r') + '\r'
const DOOR = ['@door', '#end', ':open', '#if haskey #die', '#end'].join('\r') + '\r'
const FAN = ['@fan', '#end', ':touch', '#send all:open', '!DOOR:open;Open the door', 'x', '#end'].join('\r') + '\r'

/** Board 1: @guard (stat 1), @door (stat 2), @fan (stat 3). Board 2: another @door. */
function world(): World {
  let w = worldWithBoards(3)
  const put = (b: number, x: number, code: string): void => {
    w = withTile(w, b, x, 5, E.OBJECT, 0x0f)
    w = withStat(w, b, { x, y: 5, code })
  }
  put(1, 10, GUARD)
  put(1, 12, DOOR)
  put(1, 14, FAN)
  put(2, 10, DOOR)
  return w
}
const ctx = (w: World, statIndex = 1) => ({ world: w, boardIndex: 1, statIndex })
const text = codeToText(GUARD)
const pos = (needle: string, delta = 0) => text.indexOf(needle) + delta

describe('definitionAt (Ctrl+click, Alt+G)', () => {
  const w = world()
  it('jumps to a label in this program', () => {
    expect(definitionAt(text, pos('#send open', 7), ctx(w))).toEqual({ line: 7 })
  })
  it('opens another object at its label for target:label', () => {
    expect(definitionAt(text, pos('door:open', 6), ctx(w))).toEqual({ ref: { boardIndex: 1, statIndex: 2 }, line: 2 })
  })
  it('opens the target object on its name', () => {
    expect(definitionAt(text, pos('door:open', 1), ctx(w))).toEqual({ ref: { boardIndex: 1, statIndex: 2 }, line: 0 })
  })
  it('returns null elsewhere', () => {
    expect(definitionAt(text, pos('Hello', 1), ctx(w))).toBeNull()
  })
})

describe('find references (Shift+F12)', () => {
  const w = world()
  it('derives the query at the caret', () => {
    expect(referenceQueryAt(text, pos('\n:open', 3), ctx(w))).toMatchObject({ kind: 'label', word: 'OPEN', statIndex: 1 })
    expect(referenceQueryAt(text, pos('door:open', 6), ctx(w))).toMatchObject({ kind: 'label', word: 'OPEN', statIndex: 2 })
    expect(referenceQueryAt(text, pos('door:open', 1), ctx(w))).toMatchObject({ kind: 'name', word: 'DOOR' })
    expect(referenceQueryAt(text, 2, ctx(w))).toMatchObject({ kind: 'name', word: 'GUARD' })
    expect(referenceQueryAt(text, pos('haskey', 2), ctx(w))).toMatchObject({ kind: 'flag', word: 'HASKEY' })
  })

  it('lists the label definition and every send that reaches it, grouped by object', () => {
    const r = runReferences(w, { kind: 'label', word: 'OPEN', boardIndex: 1, statIndex: 2, scope: 'board' })
    expect(r.what).toBe('label :OPEN')
    const byStat = Object.fromEntries(r.groups.map((g) => [g.statIndex, g.rows.map((row) => `${row.kind}@${row.line}`)]))
    expect(byStat).toEqual({ 1: ['send@3'], 2: ['definition@2'], 3: ['send@3', 'hyperlink@4'] })
    const send = r.groups.find((g) => g.statIndex === 1)?.rows[0]
    expect(send?.text.slice(send.col, send.colTo)).toBe('open')
  })

  it('world scope finds the word on every board', () => {
    const r = runReferences(w, { kind: 'name', word: 'DOOR', boardIndex: 1, scope: 'world' })
    expect(r.groups.map((g) => `${g.boardIndex}:${g.statIndex}`)).toEqual(['1:1', '1:2', '1:3', '2:1'])
  })

  it('flags are world-wide', () => {
    const r = runReferences(w, { kind: 'flag', word: 'HASKEY', boardIndex: 1, scope: 'board' })
    expect(r.groups.flatMap((g) => g.rows.map((row) => row.kind)).sort()).toEqual(['set', 'test', 'test'])
  })
})

describe('rename (F2)', () => {
  it('renames a label, its sends and hyperlinks, but leaves broadcasts alone', () => {
    const w = world()
    const plan = planRename(w, { kind: 'label', boardIndex: 1, statIndex: 2, word: 'OPEN' }, 'unlock')
    expect(plan.error).toBeNull()
    expect(plan.skipped).toBe(1) // #send all:open also reaches @guard's :open
    expect(renameSummary(plan)).toBe('Change 3 occurrences in 3 objects')
    const next = applyRename(w, plan)
    expect(programCode(next, { boardIndex: 1, statIndex: 2 })).toContain(':unlock\r')
    expect(programCode(next, { boardIndex: 1, statIndex: 1 })).toContain('#send door:unlock\r')
    expect(programCode(next, { boardIndex: 1, statIndex: 1 })).toContain('#send open\r')
    expect(programCode(next, { boardIndex: 1, statIndex: 3 })).toContain('!DOOR:unlock;Open the door')
    expect(programCode(next, { boardIndex: 1, statIndex: 3 })).toContain('#send all:open')
    expect(programCode(next, { boardIndex: 2, statIndex: 1 })).toBe(DOOR)
  })

  it('renames an object and every target on the board', () => {
    const w = world()
    const plan = planRename(w, { kind: 'name', boardIndex: 1, word: 'DOOR' }, 'Gate')
    const next = applyRename(w, plan)
    expect(programCode(next, { boardIndex: 1, statIndex: 2 }).startsWith('@Gate\r')).toBe(true)
    expect(programCode(next, { boardIndex: 1, statIndex: 1 })).toContain('#send Gate:open')
    expect(programCode(next, { boardIndex: 1, statIndex: 3 })).toContain('!GATE:open;')
  })

  it('validates the new name', () => {
    const w = world()
    const req = { kind: 'label' as const, boardIndex: 1, statIndex: 2, word: 'OPEN' }
    expect(planRename(w, req, '').error).toBeTruthy()
    expect(planRename(w, req, 'open').error).toBeTruthy()
    expect(planRename(w, req, 'two words').error).toBeTruthy()
    expect(planRename(w, req, 'restart').error).toBeTruthy()
    expect(planRename(w, { kind: 'name', boardIndex: 1, word: 'DOOR' }, 'all').error).toBeTruthy()
    expect(planRename(w, req, 'end').warnings.length).toBeGreaterThan(0)
  })
})

describe('outline and quick pick', () => {
  const w = world()
  it('lists name, events with incoming counts, labels, sends and flags', () => {
    const o = outlineOf(codeToText(DOOR), ctx(w, 2))
    expect(o.name?.text).toBe('DOOR')
    expect(o.labels.map((l) => [l.name, l.incoming])).toEqual([['OPEN', 3]])
    expect(o.flags.map((f) => [f.text, f.use])).toEqual([['HASKEY', 'test']])
    const g = outlineOf(text, ctx(w))
    expect(g.events.map((e) => e.name)).toEqual(['TOUCH'])
    expect(g.sends.map((s) => s.text)).toContain('DOOR:OPEN')
  })
  it('quick pick lists labels; the outline highlights the label section of a line', () => {
    expect(labelPickItems(text).map((l) => l.name)).toEqual(['TOUCH', 'OPEN'])
    expect(labelLineContaining(text, 5)).toBe(2)
    expect(labelLineContaining(text, 0)).toBeNull()
  })
})

describe('#play queue (§11.8)', () => {
  it('queues consecutive #play lines up to the turn end and drops a line past 127 notes', () => {
    const many = 'c'.repeat(100)
    const p = analyzeCode(['#play cde', '#play ' + many, '#play ' + many, '/i', '#play g'].join('\r') + '\r')
    const q = musicQueueAt(p, 0)
    expect(q.map((s) => [s.line, s.notes.length, s.dropped])).toEqual([
      [0, 3, false],
      [1, 100, false],
      [2, 100, true],
    ])
    expect(musicQueueAt(p, 3)).toEqual([])
    expect([...playLines(p)]).toEqual([0, 1, 2, 4])
  })

  it('plays through an injected audio context and reports notes until it ends', () => {
    vi.useFakeTimers()
    const param = () => ({ value: 0, setValueAtTime: () => undefined, cancelScheduledValues: () => undefined })
    const node = () => ({ connect: () => undefined, disconnect: () => undefined })
    const fake: AudioContextLike = {
      currentTime: 0,
      destination: node(),
      createOscillator: () => ({ ...node(), type: '', frequency: param(), start: () => undefined, stop: () => undefined, onended: null }),
      createGain: () => ({ ...node(), gain: param() }),
    }
    const player = new MusicPlayer({ createContext: () => fake })
    const states: boolean[] = []
    player.subscribe((s) => states.push(s.playing))
    const p = analyzeCode('#play qcd\r')
    const len = player.play(musicQueueAt(p, 0))
    expect(len).toBeGreaterThan(0)
    expect(player.current.note).toEqual({ from: 7, to: 8 })
    vi.advanceTimersByTime(len * 1000 + 100)
    expect(player.current.playing).toBe(false)
    expect(states).toEqual([true, true, false])
    vi.useRealTimers()
  })
})
