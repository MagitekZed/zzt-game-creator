import { describe, expect, it } from 'vitest'
import { codeActionsAt, editDistance, fallThroughFix, lineHash, problemsFor, suppressionKey, suppressionsFor } from './problems'
import type { TextEdit } from './problems'
import { LF_GLYPH, NUL_GLYPH } from './codeText'

function apply(text: string, edits: readonly TextEdit[]): string {
  let out = text
  for (const e of [...edits].sort((a, b) => b.from - a.from)) out = out.slice(0, e.from) + e.insert + out.slice(e.to)
  return out
}

describe('problemsFor', () => {
  it('reports lint problems with plain titles and offsets in the text', () => {
    const text = '@a\n#end\n:touch\n#opne'
    const ps = problemsFor(text)
    const bad = ps.find((p) => p.rule === 'L30')
    expect(bad).toBeDefined()
    expect(text.slice(bad?.from, bad?.to)).toBe('opne')
    expect(bad?.line).toBe(3)
    expect(bad?.title).toBe('Bad command')
    expect(bad?.severity).toBe('error')
  })

  it('offers a near command, a near label and a label stub for a bad command', () => {
    const text = '@a\n#end\n:touch\n#ned\n#tuoch'
    const ps = problemsFor(text)
    const ned = ps.find((p) => p.rule === 'L30' && text.slice(p.from, p.to) === 'ned')
    expect(ned?.fixes.map((f) => f.label)).toContain('Change to #end')
    const tuoch = ps.find((p) => p.rule === 'L30' && text.slice(p.from, p.to) === 'tuoch')
    const near = tuoch?.fixes.find((f) => f.id === 'near:TOUCH')
    expect(near).toBeDefined()
    expect(apply(text, near?.edits ?? [])).toBe('@a\n#end\n:touch\n#ned\n#touch')
    const stub = tuoch?.fixes.find((f) => f.id === 'stub')
    expect(apply(text, stub?.edits ?? [])).toBe(`${text}\n:tuoch\n#end`)
  })

  it('upper-cases hyperlink targets (L82) and fixes the ALLIGNED spelling (L46)', () => {
    const text = '@a\n#end\n:touch\n!self:x;Go\nOK\n#end\n:x\n#if aligned #end\n#end'
    const ps = problemsFor(text)
    const l82 = ps.find((p) => p.rule === 'L82')
    expect(apply(text, l82?.fixes[0]?.edits ?? [])).toContain('!SELF:x;Go')
    const l46 = ps.find((p) => p.rule === 'L46')
    expect(apply(text, l46?.fixes[0]?.edits ?? [])).toContain('#if alligned #end')
  })

  it('offers "Ignore on this line" only for warnings and style', () => {
    const ps = problemsFor('@a\n#end\n:touch\n#opne\n#go i')
    expect(ps.find((p) => p.rule === 'L30')?.fixes.some((f) => f.ignore)).toBe(false)
    const warn = ps.find((p) => p.severity !== 'error')
    expect(warn?.fixes.some((f) => f.ignore?.rule === warn.rule)).toBe(true)
  })

  it('reports LF bytes with a CR conversion (CR LF loses the LF, a lone LF becomes CR)', () => {
    const text = `@a\n${LF_GLYPH}#end\n:x${LF_GLYPH}y`
    const ps = problemsFor(text).filter((p) => p.rule === 'L01')
    expect(ps).toHaveLength(2)
    expect(apply(text, ps[0]?.fixes[0]?.edits ?? [])).toBe(`@a\n#end\n:x${LF_GLYPH}y`)
    expect(apply(text, ps[1]?.fixes[0]?.edits ?? [])).toBe(`@a\n${LF_GLYPH}#end\n:x\ny`)
    expect(apply(text, ps[0]?.fixes.find((f) => f.id === 'lf-all')?.edits ?? [])).toBe('@a\n#end\n:x\ny')
  })

  it('reports NUL bytes as errors and characters CP437 cannot store', () => {
    const ps = problemsFor(`Hi${NUL_GLYPH}there 😀`)
    expect(ps.find((p) => p.rule === 'L02')?.severity).toBe('error')
    expect(ps.find((p) => p.rule === 'CP437')?.message).toContain('😀')
  })

  it('applies suppressions from editor metadata keys', () => {
    const text = '@a\n#end\n:touch\n#go i'
    const warn = problemsFor(text).find((p) => p.severity === 'warning')
    expect(warn).toBeDefined()
    const lineText = text.split('\n')[warn?.line ?? 0] ?? ''
    const keys = [suppressionKey('pabcdefgh.5', warn?.rule ?? '', lineText)]
    expect(keys[0]).toMatch(/^oop:pabcdefgh\.5:/)
    const sup = suppressionsFor(text, keys, 'pabcdefgh.5')
    expect(sup).toEqual([{ rule: warn?.rule, line: warn?.line }])
    expect(problemsFor(text, { suppressions: sup }).some((p) => p.rule === warn?.rule && p.line === warn?.line)).toBe(false)
    // Another program's keys (also one without identity, named by position) do not apply.
    expect(suppressionsFor(text, keys, 'pabcdefgh.6')).toEqual([])
    expect(suppressionsFor(text, keys, '2:5')).toEqual([])
    expect(lineHash('abc')).toBe(lineHash('abc'))
    expect(lineHash('abc')).not.toBe(lineHash('abd'))
  })
})

describe('code actions', () => {
  it('offers "Add #end before this label" when code runs into a label', () => {
    const text = '@a\n#end\n:touch\nHello\n:shot\nOuch\n#end'
    const fix = fallThroughFix(text, 4)
    expect(apply(text, fix?.edits ?? [])).toBe('@a\n#end\n:touch\nHello\n#end\n:shot\nOuch\n#end')
    expect(fallThroughFix(text, 2)).toBeNull()
    expect(fallThroughFix('@a\n:touch\n:shot\n#end', 2)).toBeNull()
  })

  it('collects fixes at the caret', () => {
    const text = '@a\n#end\n:touch\n#ned'
    const ps = problemsFor(text)
    const actions = codeActionsAt(text, text.length - 1, ps)
    expect(actions.some((a) => a.fix.label === 'Change to #end')).toBe(true)
  })

  it('editDistance', () => {
    expect(editDistance('OPNE', 'OPEN')).toBe(1)
    expect(editDistance('NED', 'END')).toBe(1)
    expect(editDistance('END', 'END')).toBe(0)
    expect(editDistance('A', 'ABCDEF')).toBe(5)
  })
})
