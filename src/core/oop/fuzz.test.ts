import { describe, expect, it } from 'vitest'
import { analyzeCode } from './analyze'
import { lintCode } from './lint'
import { completeAt } from './complete'
import { hoverAt } from './hover'
import { demoWorld, boardWith, prog, worldWith } from './testWorld'
import { makeRng } from '../format/testUtils'

const PIECES = [
  '#', '/', '?', ':', "'", '@', '!', '$', ';', ' ', '  ', '\r', '\t', '0', '3', '7', '-', '+', '.',
  'go', 'n', 'seek', 'cw', 'opp', 'i', 'if', 'not', 'any', 'blocked', 'then', 'red', 'gem', 'object', 'put',
  'change', 'become', 'give', 'take', 'gems', 'time', 'send', 'zap', 'restore', 'bind', 'all', 'others', 'self',
  'touch', 'restart', 'play', 'q', 'c#', 'x', 'set', 'clear', 'flag', 'lock', 'end', 'die', 'char', 'cycle',
  'abcdefghijklmnopqrstuvwxyz', '\x00', '\x82', 'BOB', 'bob:',
]

function randomProgram(rng: ReturnType<typeof makeRng>): string {
  let s = ''
  const n = rng.int(0, 60)
  for (let i = 0; i < n; i++) s += PIECES[rng.int(0, PIECES.length - 1)] ?? ''
  return s
}

describe('robustness (any byte string is a program ZZT can load)', () => {
  it('analysis, lint, completion and hover never throw and keep their invariants', () => {
    const rng = makeRng(0x200)
    const board = boardWith([{ code: prog('@bob', '#end', ':touch') }, { code: prog('@me', '#end') }])
    const ctx = { world: worldWith([board]), boardIndex: 1, statIndex: 2 }
    for (let round = 0; round < 300; round++) {
      const code = randomProgram(rng)
      const p = analyzeCode(code)
      let end = 0
      for (const t of p.tokens) {
        expect(t.from).toBeGreaterThanOrEqual(end)
        expect(t.to).toBeGreaterThan(t.from)
        expect(t.to).toBeLessThanOrEqual(code.length)
        expect(code.slice(t.from, t.to)).not.toContain('\r')
        end = t.to
      }
      for (const d of lintCode(code, round % 2 === 0 ? ctx : {})) {
        expect(d.from).toBeGreaterThanOrEqual(0)
        expect(d.to).toBeGreaterThanOrEqual(d.from)
        expect(d.to).toBeLessThanOrEqual(code.length)
        expect(d.message.length).toBeGreaterThan(0)
      }
      for (let off = 0; off <= code.length; off++) {
        const c = completeAt(code, off, ctx)
        if (c) {
          expect(c.from).toBeLessThanOrEqual(off)
          expect(c.to).toBeGreaterThanOrEqual(off)
        }
        hoverAt(code, off, ctx)
      }
    }
  })
  it('completion and hover work at every offset of every DEMO.ZZT program', () => {
    const world = demoWorld()
    world.boards.forEach((board, b) =>
      board.stats.forEach((s, i) => {
        for (let off = 0; off <= s.code.length; off++) {
          completeAt(s.code, off, { world, boardIndex: b, statIndex: i })
          hoverAt(s.code, off, { world, boardIndex: b, statIndex: i })
        }
      }),
    )
  })
})
