import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HLP_FILES, findLabelLine, hlpDoc, hlpHeadingSection, hlpLabelSection, isHlpFileName, parseHlp } from './index'
import type { HlpFileName } from './index'
import { ZZT_VIEW_COLS, ZZT_VIEW_HEADER_ROWS, zztViewCells, zztViewLineAtRow, zztViewRowOfLine } from './zztView'

const FILES = Object.keys(HLP_FILES) as HlpFileName[]

describe('parseHlp (TXTWIND.PAS TextWindowDrawLine markup)', () => {
  it('classifies $, !, :, text and blank lines', () => {
    const doc = parseHlp('$Title\r\n\r\n!ov;Overview.\r\n!-lang;Language\r\n:ov;Overview here\r\nplain text\r\n:nosemi\r\n!nosemi')
    expect(doc.lines.map((l) => l.kind)).toEqual(['centred', 'blank', 'link', 'link', 'label', 'text', 'label', 'link'])
    expect(doc.lines[0].text).toBe('Title')
    expect(doc.lines[2]).toMatchObject({ target: 'ov', text: 'Overview.' })
    expect(doc.lines[2].file).toBeUndefined()
    expect(doc.lines[3]).toMatchObject({ target: '-lang', file: 'LANG', text: 'Language' })
    expect(doc.lines[4]).toMatchObject({ target: 'ov', text: 'Overview here' })
    // Without ';' ZZT shows the whole line (Pos(';') = 0 → textOffset 1).
    expect(doc.lines[6].text).toBe(':nosemi')
    expect(doc.lines[7].text).toBe('!nosemi')
  })

  it('cuts a link target to 20 characters before looking for ";" (string[20])', () => {
    const doc = parseHlp('!abcdefghijklmnopqrstuvwxyz;Text')
    expect(doc.lines[0].target).toBe('abcdefghijklmnopqrst')
    expect(doc.lines[0].text).toBe('Text')
  })

  it('reads an @title first line and stops at a line that is exactly @', () => {
    const doc = parseHlp('@Guard\nHello\n@\nnot shown')
    expect(doc.title).toBe('Guard')
    expect(doc.lines.map((l) => l.raw)).toEqual(['Hello'])
  })

  it('finds labels like TextWindowSelect: case-insensitive prefix of ":" + target', () => {
    const doc = parseHlp(':Ov;Overview.\n:flags;Flag manipulation:\n:set;#SET')
    expect(findLabelLine(doc, 'ov')).toBe(0)
    expect(findLabelLine(doc, 'FLAGS')).toBe(1)
    expect(findLabelLine(doc, 'se')).toBe(2)
    expect(findLabelLine(doc, 'missing')).toBe(-1)
    expect(findLabelLine(doc, '')).toBe(-1)
  })
})

describe('the bundled ZZT help files', () => {
  it('are the Reconstruction’s DOC/*.HLP text, verbatim (when the reference checkout is present)', () => {
    const dir = join(process.cwd(), 'reference', 'reconstruction-of-zzt', 'DOC')
    if (!existsSync(dir)) return
    for (const f of FILES) {
      const original = readFileSync(join(dir, `${f}.HLP`), 'latin1').replace(/\r\n/g, '\n').replace(/\n$/, '')
      expect(HLP_FILES[f].source, f).toBe(original)
    }
  })

  it('every link reaches an existing file or label', () => {
    for (const f of FILES) {
      const doc = hlpDoc(f)
      for (const line of doc.lines) {
        if (line.kind !== 'link') continue
        if (line.file !== undefined) expect(isHlpFileName(line.file), `${f}: ${line.raw}`).toBe(true)
        else if ((line.target ?? '') !== '') expect(findLabelLine(doc, line.target ?? ''), `${f}: ${line.raw}`).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('extracts element sections by label and by heading', () => {
    const lions = hlpLabelSection(hlpDoc('CREATURE'), 'lions')
    expect(lions[0].text).toBe('Lions:')
    expect(lions.some((l) => l.text.includes('Lions can not shoot'))).toBe(true)
    expect(lions.some((l) => l.text.startsWith('Tigers'))).toBe(false)
    const water = hlpHeadingSection(hlpDoc('TERRAIN'), 'Water')
    expect(water[0].kind).toBe('centred')
    expect(water.some((l) => l.text.includes('Sharks are the only kind'))).toBe(true)
    expect(water.some((l) => l.text === 'Forest')).toBe(false)
    expect(hlpHeadingSection(hlpDoc('TERRAIN'), 'Solid and Normal Walls').length).toBeGreaterThan(1)
  })
})

describe('zztViewCells (ZZT text window)', () => {
  const doc = parseHlp('$Head\n!ov;Over\n:ov;Lbl\ntext')
  const view = zztViewCells(doc.lines, 'Title', 1)
  const cell = (x: number, y: number) => {
    const v = view.cells[y * view.cols + x]
    return { ch: v & 0xff, attr: v >> 8 }
  }

  it('draws the frame strings of TextWindowInit(5, 3, 50, 18)', () => {
    expect(view.cols).toBe(ZZT_VIEW_COLS)
    expect(view.rows).toBe(ZZT_VIEW_HEADER_ROWS + doc.lines.length + 2)
    expect(cell(0, 0)).toEqual({ ch: 198, attr: 0x0f })
    expect(cell(1, 0)).toEqual({ ch: 209, attr: 0x0f })
    expect(cell(2, 0).ch).toBe(205)
    expect(cell(48, 0).ch).toBe(181)
    expect(cell(1, 2).ch).toBe(198)
    expect(cell(1, 4)).toEqual({ ch: 179, attr: 0x0f })
    expect(cell(0, view.rows - 1).ch).toBe(198)
    expect(cell(1, view.rows - 1).ch).toBe(207)
    // Dotted separators before the first and after the last line.
    expect(cell(6, 3)).toEqual({ ch: 7, attr: 0x1e })
    expect(cell(6, view.rows - 2).ch).toBe(7)
  })

  it('centres the title and $ lines, adds ► to links and » « to the selected line', () => {
    const titleX = Math.trunc((50 - 5) / 2)
    expect(cell(titleX, 1)).toEqual({ ch: 'T'.charCodeAt(0), attr: 0x1e })
    const headX = Math.trunc((50 - '$Head'.length) / 2)
    expect(cell(headX, zztViewRowOfLine(0))).toEqual({ ch: 'H'.charCodeAt(0), attr: 0x1f })
    const linkRow = zztViewRowOfLine(1)
    expect(cell(6, linkRow)).toEqual({ ch: 16, attr: 0x1d })
    expect(cell(9, linkRow)).toEqual({ ch: 'O'.charCodeAt(0), attr: 0x1f })
    expect(cell(2, linkRow)).toEqual({ ch: 175, attr: 0x1c })
    expect(cell(46, linkRow)).toEqual({ ch: 174, attr: 0x1c })
    expect(cell(4, zztViewRowOfLine(2))).toEqual({ ch: 'L'.charCodeAt(0), attr: 0x1f })
    expect(cell(4, zztViewRowOfLine(3))).toEqual({ ch: 't'.charCodeAt(0), attr: 0x1e })
  })

  it('maps rows back to lines', () => {
    expect(zztViewLineAtRow(zztViewRowOfLine(2), 4)).toBe(2)
    expect(zztViewLineAtRow(0, 4)).toBe(-1)
    expect(zztViewLineAtRow(zztViewRowOfLine(4), 4)).toBe(-1)
  })
})
