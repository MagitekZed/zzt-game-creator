/**
 * Zip archives dropped or picked instead of a .ZZT (UI-SPEC §15.3, §19). The
 * Home screen links to Epic's archive, which downloads as a .zip; opening it
 * explains how to get at the worlds instead of a generic "not a ZZT file".
 * Every archive here is synthetic (built below); no real archive is read.
 */

import { describe, expect, it } from 'vitest'
import { dropMessage, fileKind } from './naming'
import { analyzeOpen, isZipBytes, zipEntryNames, zipOpenMessage } from './openWorld'
import { demoBytes } from './testUtils'

/**
 * A minimal zip archive listing `names` (APPNOTE 4.3): each entry is a local
 * header with 3 stored bytes, then the central directory and its end record.
 * CRCs are left 0, since only the directory is read. Names are UTF-8 (general
 * purpose bit 11) unless `utf8: false`, when each char code is one byte.
 */
function zipOf(names: readonly string[], opts: { utf8?: boolean; comment?: string } = {}): Uint8Array {
  const utf8 = opts.utf8 ?? true
  const out: number[] = []
  const dir: number[] = []
  const u16 = (a: number[], v: number): void => {
    a.push(v & 0xff, (v >>> 8) & 0xff)
  }
  const u32 = (a: number[], v: number): void => {
    u16(a, v & 0xffff)
    u16(a, v >>> 16)
  }
  const flags = utf8 ? 0x0800 : 0
  for (const n of names) {
    const name = utf8 ? Array.from(new TextEncoder().encode(n)) : Array.from(n, (c) => c.charCodeAt(0))
    const data = n.endsWith('/') ? [] : [1, 2, 3]
    const at = out.length
    // Local file header (4.3.7): signature, version, flags, method, time+date, crc, sizes, name and extra lengths.
    u32(out, 0x04034b50)
    u16(out, 20)
    u16(out, flags)
    u16(out, 0)
    u32(out, 0)
    u32(out, 0)
    u32(out, data.length)
    u32(out, data.length)
    u16(out, name.length)
    u16(out, 0)
    out.push(...name, ...data)
    // Central directory header (4.3.12): as above plus comment length, disk, attributes and the local header offset.
    u32(dir, 0x02014b50)
    u16(dir, 20)
    u16(dir, 20)
    u16(dir, flags)
    u16(dir, 0)
    u32(dir, 0)
    u32(dir, 0)
    u32(dir, data.length)
    u32(dir, data.length)
    u16(dir, name.length)
    u16(dir, 0)
    u16(dir, 0)
    u16(dir, 0)
    u16(dir, 0)
    u32(dir, 0)
    u32(dir, at)
    dir.push(...name)
  }
  const dirAt = out.length
  out.push(...dir)
  const comment = Array.from(opts.comment ?? '', (c) => c.charCodeAt(0))
  // End of central directory (4.3.16).
  u32(out, 0x06054b50)
  u16(out, 0)
  u16(out, 0)
  u16(out, names.length)
  u16(out, names.length)
  u32(out, dir.length)
  u32(out, dirAt)
  u16(out, comment.length)
  out.push(...comment)
  return new Uint8Array(out)
}

const ARCHIVE = zipOf(['ZZT/', 'ZZT/CAVES.ZZT', 'ZZT/README.TXT', 'ZZT/TOWN.ZZT', 'ZZT/ZZT.EXE'])

describe('zip archives: kind and drop veil (§15.3)', () => {
  it('knows .zip by extension, in any case', () => {
    expect(fileKind('zzt.zip')).toBe('zip')
    expect(fileKind('GAMES.ZIP')).toBe('zip')
    expect(fileKind('zzt.zip.part')).toBeNull()
  })

  it('says to unzip first on the drop veil', () => {
    expect(dropMessage(['zzt.zip'], false)).toEqual({ text: 'A zip archive: unzip it first, then open a .ZZT file from it', name: 'zzt.zip', ok: false })
    expect(dropMessage(['GAMES.ZIP'], true).ok).toBe(false)
    // Anything else keeps the generic text.
    expect(dropMessage(['photo.png'], true).text).toBe('Not a ZZT file (.zzt, .brd, .sav)')
  })
})

describe('zip archives: reading the directory', () => {
  it('recognises the local header signature PK\\x03\\x04', () => {
    expect(isZipBytes(ARCHIVE)).toBe(true)
    expect(isZipBytes(new Uint8Array([0x50, 0x4b, 0x03]))).toBe(false)
    expect(isZipBytes(new Uint8Array([0x50, 0x4b, 0x05, 0x06]))).toBe(false)
    expect(isZipBytes(demoBytes())).toBe(false)
  })

  it('lists file names, cut to the name, with folders left out', () => {
    expect(zipEntryNames(ARCHIVE)).toEqual(['CAVES.ZZT', 'README.TXT', 'TOWN.ZZT', 'ZZT.EXE'])
    expect(zipEntryNames(zipOf([]))).toEqual([])
  })

  it('decodes UTF-8 names (bit 11) and CP437 names', () => {
    expect(zipEntryNames(zipOf(['ÄRGER.ZZT']))).toEqual(['ÄRGER.ZZT'])
    expect(zipEntryNames(zipOf(['\x8eRGER.ZZT'], { utf8: false }))).toEqual(['ÄRGER.ZZT'])
  })

  it('finds the end record behind an archive comment', () => {
    expect(zipEntryNames(zipOf(['CASTLE.ZZT'], { comment: 'made by hand' }))).toEqual(['CASTLE.ZZT'])
  })

  it('returns null when there is no readable directory', () => {
    expect(zipEntryNames(ARCHIVE.slice(0, ARCHIVE.length - 30))).toBeNull()
    expect(zipEntryNames(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0]))).toBeNull()
    expect(zipEntryNames(demoBytes())).toBeNull()
    expect(zipEntryNames(new Uint8Array(0))).toBeNull()
    // An end record pointing past the file.
    const bad = zipOf(['CASTLE.ZZT'])
    bad[bad.length - 6] = 0xff
    expect(zipEntryNames(bad)).toBeNull()
  })
})

describe('zip archives: opening (§19)', () => {
  it("names TOWN.ZZT when the archive holds it, instead of \"isn't a ZZT file\"", () => {
    const a = analyzeOpen('zzt.zip', ARCHIVE)
    expect(a).toEqual({
      kind: 'error',
      title: 'This is a zip archive',
      message: 'zzt.zip is a zip archive. Unzip it first, then open TOWN.ZZT or another .ZZT file from it.',
    })
  })

  it('names the world a fan archive holds', () => {
    expect(zipOpenMessage('castle.zip', zipOf(['CASTLE.ZZT', 'CASTLE.TXT']))).toBe('castle.zip is a zip archive. Unzip it first, then open CASTLE.ZZT from it.')
    expect(zipOpenMessage('two.zip', zipOf(['B.TXT', 'ONE.ZZT', 'TWO.ZZT']))).toBe('two.zip is a zip archive. Unzip it first, then open ONE.ZZT or another .ZZT file from it.')
    expect(zipOpenMessage('boards.zip', zipOf(['CAVE.BRD']))).toBe('boards.zip is a zip archive. Unzip it first, then open CAVE.BRD from it.')
    expect(zipOpenMessage('pics.zip', zipOf(['PHOTO.PNG']))).toBe('pics.zip is a zip archive with no ZZT files in it (.ZZT, .BRD or .SAV).')
  })

  it('falls back to any .ZZT file when the directory is unreadable', () => {
    expect(analyzeOpen('zzt.zip', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0]))).toMatchObject({
      kind: 'error',
      message: 'zzt.zip is a zip archive. Unzip it first, then open a .ZZT file from it.',
    })
    // Named .zip but not one: still explained as a zip (the name is all the user sees).
    expect(analyzeOpen('zzt.zip', new Uint8Array(600))).toMatchObject({ kind: 'error', title: 'This is a zip archive' })
  })

  it('catches a misnamed zip by its bytes, whatever the extension', () => {
    for (const name of ['TOWN.ZZT', 'GAME.SAV', 'CAVE.BRD', 'download', 'zzt (1).bin']) {
      expect(analyzeOpen(name, ARCHIVE), name).toMatchObject({
        kind: 'error',
        title: 'This is a zip archive',
        message: `${name} is a zip archive. Unzip it first, then open TOWN.ZZT or another .ZZT file from it.`,
      })
    }
  })

  it('leaves real worlds and other files alone', () => {
    expect(analyzeOpen('DEMO.ZZT', demoBytes()).kind).toBe('world')
    expect(analyzeOpen('photo.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toMatchObject({ kind: 'error', title: 'Not a ZZT file' })
  })
})
