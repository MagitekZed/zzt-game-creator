/**
 * Byte-level code rules (04 §8.1–8.2: O-CODE-1..4, O-NAME-1). ZZT-OOP
 * language lint is core/oop's job.
 */

import { describe, expect, it } from 'vitest'
import type { Board, World } from '../model'
import { E } from '../elements'
import { normalizeLineEndings, validateWorld } from './index'
import { baseWorld, expectFixed, expectNoRule, expectRule, mapBoard, withStat } from './testUtils'

const withCode = (code: string, element: number = E.OBJECT): World =>
  mapBoard(baseWorld(), 1, (b: Board) => withStat(b, 5, 5, element, 0x0e, { code }))

const codeOf = (w: World): string => w.boards[1]?.stats[1]?.code ?? ''

describe('O-CODE-1 CR-only line endings (OOP.PAS OopSkipLine; labels found as #13":")', () => {
  it('auto-fixes Windows line endings', () => {
    const w = withCode('@door\r\n:touch\r\n#end\r\n')
    const d = expectRule(w, 'O-CODE-1', 'autofix')
    expect(d.location).toMatchObject({ board: 1, stat: 1, x: 5, y: 5 })
    expect(codeOf(expectFixed(w, d))).toBe('@door\r:touch\r#end\r')
  })
  it('auto-fixes Unix line endings when the code has no CR at all', () => {
    const w = withCode('@door\n:touch\n#end\n')
    expect(codeOf(expectFixed(w, expectRule(w, 'O-CODE-1', 'autofix')))).toBe('@door\r:touch\r#end\r')
  })
  it('normalizeLineEndings keeps CR-only code and lone LF characters inside CR code', () => {
    expect(normalizeLineEndings('a\rb\r')).toBe('a\rb\r')
    expect(normalizeLineEndings('a\nb\r')).toBe('a\nb\r')
    expect(normalizeLineEndings('a\r\nb\n')).toBe('a\rb\n')
  })
})

describe('O-CODE-2 trailing CR (GAME.PAS CopyStatDataToTextWindow)', () => {
  it('auto-fixes code without a final CR', () => {
    const w = withCode('@door\r#end')
    expect(codeOf(expectFixed(w, expectRule(w, 'O-CODE-2', 'autofix')))).toBe('@door\r#end\r')
  })
  it('does not double up with O-CODE-1 when CRLF already ends the code', () => {
    expectNoRule(withCode('#end\r\n'), 'O-CODE-2')
  })
})

describe('O-CODE-3 program size', () => {
  it('blocks code longer than DataLen can hold (int16)', () => {
    expectRule(withCode(`${'x'.repeat(33_000)}\r`), 'O-CODE-3', 'block')
  })
})

describe('O-CODE-4 NUL and LF bytes (OOP.PAS OopReadChar returns #0 at end of data)', () => {
  it('blocks NUL bytes and strips them', () => {
    const w = withCode('#end\r\0:touch\r')
    expect(codeOf(expectFixed(w, expectRule(w, 'O-CODE-4', 'block')))).toBe('#end\r:touch\r')
  })
  it('warns on lone LF bytes in CR-terminated code', () => {
    const w = withCode('Line one\nstill one\r#end\r')
    const d = expectRule(w, 'O-CODE-4', 'warn')
    expect(codeOf(expectFixed(w, d))).toBe('Line one\rstill one\r#end\r')
    expectNoRule(w, 'O-CODE-1')
  })
})

describe('O-NAME-1 @name only at byte 0 (OOP.PAS OopIterateStat)', () => {
  it('warns on an @ line after the first line', () => {
    expectRule(withCode('#end\r@door\r'), 'O-NAME-1', 'warn')
    expectNoRule(withCode('@door\r#end\r'), 'O-NAME-1')
  })
})

describe('bound stats', () => {
  it('checks code only on its owner', () => {
    let w = withCode('#end')
    w = mapBoard(w, 1, (b) => withStat(b, 6, 5, E.OBJECT, 0x0e, { bindIndex: 1 }))
    expect(validateWorld(w).filter((d) => d.rule === 'O-CODE-2').map((d) => d.location.stat)).toEqual([1])
  })
})
