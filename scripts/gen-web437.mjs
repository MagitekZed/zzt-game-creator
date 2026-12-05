#!/usr/bin/env node
/**
 * Generates the "ZGC CP437" web font (src/ui/fonts/ZgcCp437-8x16.ttf) from
 * pcface's IBM VGA 8x16 bitmaps. Used for the ZZT-OOP code editor and DOM
 * CP437 text (docs/UI-SPEC.md §3.4: 16 px, line-height 20).
 *
 * Input:  node_modules/pcface/out/oldschool-vga-8x16/fontlist.js, a plain
 *         browser script that only declares
 *         `const PC_FACE_OLDSCHOOL_VGA_8X16_FONT_LIST = [[16 row bytes], ...256]`
 *         (bit 7 = leftmost pixel). It is evaluated with node:vm in an empty
 *         context, like scripts/gen-font.mjs does for the EGA font.
 * Mapping: one glyph per CP437 byte, mapped to the Unicode code point given by
 *         src/core/cp437.ts CP437_TO_UNICODE (imported directly; Node >= 22.18
 *         strips TypeScript types natively) and cross-checked against the copy
 *         of the table kept in this script. The input aliases accepted by
 *         cp437.ts (β -> ß, µ, Ω, ∈, ϕ, ∅) map to the same glyphs. Tab, LF and
 *         CR map to an empty full-width glyph so they never draw ink.
 * Outlines: each horizontal run of lit pixels is a rectangle contour; runs that
 *         repeat on consecutive rows are merged into one taller rectangle.
 * Metrics: unitsPerEm 1024, cell 8x16 px with 1 px = 64 units, so the advance
 *         is 512 and at 16 px font-size one font pixel is exactly one CSS px.
 *         Baseline under row 11: ascender 768, descender -256 (hhea, typo and
 *         win metrics all agree, USE_TYPO_METRICS set), line gap 0. The
 *         content area is exactly the 16 px cell, so line-height 20px adds
 *         2 px above and below and the cell is centred in the line.
 * Output: TrueType (glyf/loca outlines). opentype.js builds the font and its
 *         head/hhea/OS/2/name/cmap/post/hmtx tables, but it can only write CFF
 *         ('OTTO') outlines, and CFF rasterizers (DirectWrite, FreeType's Adobe
 *         engine) apply stem darkening at small sizes, which smears a pixel font
 *         by ~1 px. So the CFF table is replaced with glyf/loca built from the
 *         same rectangles and maxp is rewritten as version 1.0. A gasp table
 *         asks for unsmoothed (aliased) rendering where the platform honours
 *         it. Byte-for-byte reproducible (head.created/modified pinned).
 *
 * Licence of the data: the "IBM VGA 8x16" font of the Ultimate Oldschool PC
 * Font Pack by VileR (https://int10h.org/oldschool-pc-fonts/), CC BY-SA 4.0;
 * pcface (Susam Pal) offers its oldschool bitmap arrays under GPL-3.0 or
 * CC BY-SA 4.0, and we use the CC BY-SA 4.0 option. The generated font is an
 * adaptation distributed under CC BY-SA 4.0 (src/ui/fonts/LICENSE-ZgcCp437.txt).
 *
 * Usage: node scripts/gen-web437.mjs [--check]
 *   --check  exit 1 if the committed font differs from what would be generated.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import vm from 'node:vm'
import opentype from 'opentype.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pcfaceDir = join(root, 'node_modules', 'pcface')
const input = join(pcfaceDir, 'out', 'oldschool-vga-8x16', 'fontlist.js')
const cp437Path = join(root, 'src', 'core', 'cp437.ts')
const output = join(root, 'src', 'ui', 'fonts', 'ZgcCp437-8x16.ttf')

const GLYPHS = 256
const CELL_W = 8
const CELL_H = 16
const LIST_NAME = 'PC_FACE_OLDSCHOOL_VGA_8X16_FONT_LIST'

const UNITS_PER_EM = 1024
const PX = 64 // font units per bitmap pixel
const ADVANCE = CELL_W * PX // 512
const BASELINE_ROW = 12 // rows 0..11 sit above the baseline
const ASCENDER = BASELINE_ROW * PX // 768
const DESCENDER = -(CELL_H - BASELINE_ROW) * PX // -256
// Fixed creation date (Unix seconds, 2026-01-01T00:00:00Z) so the output is reproducible.
const CREATED_UNIX = 1767225600

function fail(message) {
  console.error(`gen-web437: ${message}`)
  process.exit(1)
}

// ---------------------------------------------------------------------------
// CP437 -> Unicode table (copy of src/core/cp437.ts, cross-checked below)
// ---------------------------------------------------------------------------

/* prettier-ignore */
const LOW = [
  0x2400, 0x263a, 0x263b, 0x2665, 0x2666, 0x2663, 0x2660, 0x2022,
  0x25d8, 0x25cb, 0x25d9, 0x2642, 0x2640, 0x266a, 0x266b, 0x263c,
  0x25ba, 0x25c4, 0x2195, 0x203c, 0x00b6, 0x00a7, 0x25ac, 0x21a8,
  0x2191, 0x2193, 0x2192, 0x2190, 0x221f, 0x2194, 0x25b2, 0x25bc,
]
/* prettier-ignore */
const HIGH = [
  0x00c7, 0x00fc, 0x00e9, 0x00e2, 0x00e4, 0x00e0, 0x00e5, 0x00e7,
  0x00ea, 0x00eb, 0x00e8, 0x00ef, 0x00ee, 0x00ec, 0x00c4, 0x00c5,
  0x00c9, 0x00e6, 0x00c6, 0x00f4, 0x00f6, 0x00f2, 0x00fb, 0x00f9,
  0x00ff, 0x00d6, 0x00dc, 0x00a2, 0x00a3, 0x00a5, 0x20a7, 0x0192,
  0x00e1, 0x00ed, 0x00f3, 0x00fa, 0x00f1, 0x00d1, 0x00aa, 0x00ba,
  0x00bf, 0x2310, 0x00ac, 0x00bd, 0x00bc, 0x00a1, 0x00ab, 0x00bb,
  0x2591, 0x2592, 0x2593, 0x2502, 0x2524, 0x2561, 0x2562, 0x2556,
  0x2555, 0x2563, 0x2551, 0x2557, 0x255d, 0x255c, 0x255b, 0x2510,
  0x2514, 0x2534, 0x252c, 0x251c, 0x2500, 0x253c, 0x255e, 0x255f,
  0x255a, 0x2554, 0x2569, 0x2566, 0x2560, 0x2550, 0x256c, 0x2567,
  0x2568, 0x2564, 0x2565, 0x2559, 0x2558, 0x2552, 0x2553, 0x256b,
  0x256a, 0x2518, 0x250c, 0x2588, 0x2584, 0x258c, 0x2590, 0x2580,
  0x03b1, 0x00df, 0x0393, 0x03c0, 0x03a3, 0x03c3, 0x00b5, 0x03c4,
  0x03a6, 0x0398, 0x03a9, 0x03b4, 0x221e, 0x03c6, 0x03b5, 0x2229,
  0x2261, 0x00b1, 0x2265, 0x2264, 0x2320, 0x2321, 0x00f7, 0x2248,
  0x00b0, 0x2219, 0x00b7, 0x221a, 0x207f, 0x00b2, 0x25a0, 0x00a0,
]
const LOCAL_TABLE = [...LOW]
for (let b = 0x20; b <= 0x7e; b++) LOCAL_TABLE.push(b)
LOCAL_TABLE.push(0x2302)
LOCAL_TABLE.push(...HIGH)

/** Extra input aliases accepted by cp437.ts unicodeToBstr (INPUT_ALIASES). */
const ALIASES = [
  [0x03b2, 0xe1], // β -> ß
  [0x03bc, 0xe6], // μ -> µ
  [0x2126, 0xea], // Ω (ohm) -> Ω
  [0x2208, 0xee], // ∈ -> ε
  [0x03d5, 0xed], // ϕ -> φ
  [0x2205, 0xed], // ∅ -> φ
]

/** Control characters that must never draw a CP437 glyph ('\t', '\n', '\r'). */
const BLANK_CONTROLS = [0x09, 0x0a, 0x0d]

async function loadCoreTable() {
  let table
  try {
    const mod = await import(pathToFileURL(cp437Path).href)
    table = mod.CP437_TO_UNICODE
  } catch (e) {
    fail(`could not import ${cp437Path} (needs Node >= 22.18 for TypeScript stripping): ${e instanceof Error ? e.message : String(e)}`)
  }
  if (!Array.isArray(table) || table.length !== GLYPHS) fail('CP437_TO_UNICODE must have 256 entries')
  const cps = table.map((s, b) => {
    if (typeof s !== 'string' || [...s].length !== 1) fail(`CP437_TO_UNICODE[${b}] is not one character`)
    return s.codePointAt(0)
  })
  const mismatch = cps.findIndex((cp, b) => cp !== LOCAL_TABLE[b])
  if (mismatch >= 0) {
    fail(`cp437.ts and this script disagree at byte 0x${mismatch.toString(16)}: U+${cps[mismatch].toString(16)} vs U+${LOCAL_TABLE[mismatch].toString(16)}`)
  }
  if (new Set(cps).size !== GLYPHS) fail('CP437_TO_UNICODE is not injective')
  return cps
}

// ---------------------------------------------------------------------------
// Bitmaps
// ---------------------------------------------------------------------------

function loadBitmaps() {
  if (!existsSync(input)) fail(`missing ${input} (devDependency pcface not installed?)`)
  const source = readFileSync(input, 'utf8')
  const sandbox = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false } })
  let list
  try {
    list = vm.runInContext(`${source}\n;${LIST_NAME}`, sandbox, { filename: 'fontlist.js', timeout: 1000 })
  } catch (e) {
    fail(`could not evaluate ${input}: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (!Array.isArray(list) || list.length !== GLYPHS) fail(`expected ${GLYPHS} glyphs, got ${Array.isArray(list) ? list.length : typeof list}`)
  const bytes = new Uint8Array(GLYPHS * CELL_H)
  list.forEach((glyph, ch) => {
    if (!Array.isArray(glyph) || glyph.length !== CELL_H) fail(`glyph ${ch}: expected ${CELL_H} rows`)
    glyph.forEach((row, r) => {
      if (!Number.isInteger(row) || row < 0 || row > 255) fail(`glyph ${ch} row ${r}: not a byte (${row})`)
      bytes[ch * CELL_H + r] = row
    })
  })
  const g = (ch) => Array.from(bytes.subarray(ch * CELL_H, (ch + 1) * CELL_H))
  if (g(0).some((b) => b !== 0)) fail('glyph 0 should be blank')
  if (g(32).some((b) => b !== 0)) fail('glyph 32 (space) should be blank')
  if (g(219).some((b) => b !== 0xff)) fail('glyph 219 (full block) should be solid')
  if (g(2).join(',') !== [0, 0, 0x7e, 0xff, 0xdb, 0xff, 0xff, 0xc3, 0xe7, 0xff, 0xff, 0x7e, 0, 0, 0, 0].join(',')) fail('glyph 2 (smiley) mismatch')
  // 'A' sits on the baseline: its last lit row is row 11.
  const a = g(65)
  if (a[BASELINE_ROW - 1] === 0 || a[BASELINE_ROW] !== 0) fail('glyph 65 (A) does not end on row 11; baseline assumption broken')
  return bytes
}

/** Rectangles [col, row, width, height] covering the lit pixels of one glyph. */
function glyphRects(rows) {
  const rects = []
  /** Open rectangles keyed by "col:width" from the previous row. */
  let open = new Map()
  for (let r = 0; r <= rows.length; r++) {
    const bits = r < rows.length ? rows[r] : 0
    const next = new Map()
    let c = 0
    while (c < CELL_W) {
      if (bits & (0x80 >> c)) {
        const start = c
        while (c < CELL_W && bits & (0x80 >> c)) c++
        const key = `${start}:${c - start}`
        const prev = open.get(key)
        if (prev) {
          prev[3]++
          open.delete(key)
          next.set(key, prev)
        } else {
          const rect = [start, r, c - start, 1]
          rects.push(rect)
          next.set(key, rect)
        }
      } else c++
    }
    open = next
  }
  return rects
}

/**
 * Contours (arrays of [x, y] on-curve points in font units, y up) for a set
 * of pixel rectangles. TrueType winding: outer contours clockwise.
 */
function rectContours(rects) {
  return rects.map(([col, row, w, h]) => {
    const x0 = col * PX
    const x1 = (col + w) * PX
    const yTop = ASCENDER - row * PX
    const yBottom = ASCENDER - (row + h) * PX
    return [
      [x0, yBottom],
      [x0, yTop],
      [x1, yTop],
      [x1, yBottom],
    ]
  })
}

function notdefContours() {
  // Hollow box, rows 2..13, cols 1..6: outer clockwise, inner counter-clockwise.
  const ox0 = 1 * PX, ox1 = 7 * PX, oyT = ASCENDER - 2 * PX, oyB = ASCENDER - 14 * PX
  const ix0 = 2 * PX, ix1 = 6 * PX, iyT = ASCENDER - 3 * PX, iyB = ASCENDER - 13 * PX
  return [
    [[ox0, oyB], [ox0, oyT], [ox1, oyT], [ox1, oyB]],
    [[ix0, iyB], [ix1, iyB], [ix1, iyT], [ix0, iyT]],
  ]
}

/** An opentype.js Path for the same contours (opentype.js needs it for metrics). */
function contoursToPath(contours) {
  const path = new opentype.Path()
  for (const c of contours) {
    path.moveTo(c[0][0], c[0][1])
    for (let i = 1; i < c.length; i++) path.lineTo(c[i][0], c[i][1])
    path.close()
  }
  return path
}

// ---------------------------------------------------------------------------
// Font assembly
// ---------------------------------------------------------------------------

function hex4(cp) {
  return cp.toString(16).toUpperCase().padStart(4, '0')
}

function buildFont(bitmaps, cps) {
  const aliasesByByte = new Map()
  for (const [cp, b] of ALIASES) {
    if (cps.includes(cp)) fail(`alias U+${hex4(cp)} collides with the main table`)
    aliasesByByte.set(b, [...(aliasesByByte.get(b) ?? []), cp])
  }
  const contours = [notdefContours()]
  const glyphs = [
    new opentype.Glyph({ name: '.notdef', advanceWidth: ADVANCE, path: contoursToPath(contours[0]) }),
  ]
  for (let b = 0; b < GLYPHS; b++) {
    const rows = Array.from(bitmaps.subarray(b * CELL_H, (b + 1) * CELL_H))
    const cp = cps[b]
    const unicodes = [cp, ...(aliasesByByte.get(b) ?? [])]
    const glyphContours = rectContours(glyphRects(rows))
    contours.push(glyphContours)
    glyphs.push(
      new opentype.Glyph({
        name: cp === 0x20 ? 'space' : `uni${hex4(cp)}`,
        unicode: cp,
        unicodes,
        advanceWidth: ADVANCE,
        path: contoursToPath(glyphContours),
      }),
    )
  }
  for (const cp of BLANK_CONTROLS) if (cps.includes(cp)) fail(`control U+${hex4(cp)} collides with the main table`)
  contours.push([])
  glyphs.push(
    new opentype.Glyph({
      name: 'blankctrl',
      unicode: BLANK_CONTROLS[0],
      unicodes: BLANK_CONTROLS,
      advanceWidth: ADVANCE,
      path: new opentype.Path(),
    }),
  )

  const font = new opentype.Font({
    familyName: 'ZGC CP437',
    styleName: 'Regular',
    unitsPerEm: UNITS_PER_EM,
    ascender: ASCENDER,
    descender: DESCENDER,
    designer: 'VileR (IBM VGA 8x16 bitmaps, The Ultimate Oldschool PC Font Pack)',
    designerURL: 'https://int10h.org/oldschool-pc-fonts/',
    manufacturer: 'ZZT Game Creator',
    copyright:
      'IBM VGA 8x16 bitmaps (c) VileR, The Ultimate Oldschool PC Font Pack, CC BY-SA 4.0; bitmap arrays via pcface by Susam Pal (CC BY-SA 4.0 option). Outline conversion by ZZT Game Creator.',
    description: 'CP437 VGA 8x16 web font for ZZT Game Creator, generated by scripts/gen-web437.mjs.',
    license: 'Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)',
    licenseURL: 'https://creativecommons.org/licenses/by-sa/4.0/',
    version: 'Version 1.000',
    createdTimestamp: CREATED_UNIX,
    weightClass: 400,
    widthClass: 5,
    // bProportion 9 = monospaced.
    panose: [2, 0, 5, 9, 0, 0, 0, 0, 0, 0],
    tables: {
      os2: {
        usWinAscent: ASCENDER,
        usWinDescent: -DESCENDER,
        sTypoAscender: ASCENDER,
        sTypoDescender: DESCENDER,
        sTypoLineGap: 0,
        fsSelection: 0x40 | 0x80, // REGULAR | USE_TYPO_METRICS
        achVendID: 'ZGC ',
      },
      post: {
        isFixedPitch: 1,
        underlinePosition: DESCENDER + 2 * PX - PX / 2, // centre of row 13 ('_')
        underlineThickness: PX,
      },
    },
    glyphs,
  })
  return { font, contours }
}

// ---------------------------------------------------------------------------
// TrueType assembly: opentype.js tables + our glyf/loca/maxp
// ---------------------------------------------------------------------------

function readTables(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const numTables = view.getUint16(4)
  const tables = new Map()
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16
    const tag = String.fromCharCode(...bytes.subarray(rec, rec + 4))
    const offset = view.getUint32(rec + 8)
    const length = view.getUint32(rec + 12)
    tables.set(tag, bytes.slice(offset, offset + length))
  }
  return tables
}

/** One simple TrueType glyph: on-curve points only, int16 deltas, no instructions. */
function encodeGlyph(contours) {
  if (contours.length === 0) return new Uint8Array(0)
  const pts = contours.flat()
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  const size = 10 + 2 * contours.length + 2 + pts.length + 4 * pts.length
  const out = new Uint8Array(size + ((4 - (size % 4)) % 4)) // keep glyph offsets 4-aligned
  const v = new DataView(out.buffer)
  let o = 0
  v.setInt16(o, contours.length); o += 2
  v.setInt16(o, Math.min(...xs)); o += 2
  v.setInt16(o, Math.min(...ys)); o += 2
  v.setInt16(o, Math.max(...xs)); o += 2
  v.setInt16(o, Math.max(...ys)); o += 2
  let end = -1
  for (const c of contours) {
    end += c.length
    v.setUint16(o, end); o += 2
  }
  v.setUint16(o, 0); o += 2 // instructionLength
  for (let i = 0; i < pts.length; i++) out[o++] = 0x01 // ON_CURVE; x and y as int16 deltas
  let prev = 0
  for (const x of xs) { v.setInt16(o, x - prev); o += 2; prev = x }
  prev = 0
  for (const y of ys) { v.setInt16(o, y - prev); o += 2; prev = y }
  return out
}

function buildGlyfLoca(contours) {
  const parts = contours.map(encodeGlyph)
  const total = parts.reduce((n, p) => n + p.length, 0)
  const glyf = new Uint8Array(total)
  const loca = new Uint8Array((parts.length + 1) * 4) // long offsets (head.indexToLocFormat = 1)
  const lv = new DataView(loca.buffer)
  let off = 0
  parts.forEach((p, i) => {
    lv.setUint32(i * 4, off)
    glyf.set(p, off)
    off += p.length
  })
  lv.setUint32(parts.length * 4, off)
  return { glyf, loca }
}

function buildMaxp(contours) {
  const out = new Uint8Array(32)
  const v = new DataView(out.buffer)
  const maxPoints = Math.max(0, ...contours.map((c) => c.reduce((n, k) => n + k.length, 0)))
  const maxContours = Math.max(0, ...contours.map((c) => c.length))
  v.setUint32(0, 0x00010000)
  v.setUint16(4, contours.length)
  v.setUint16(6, maxPoints)
  v.setUint16(8, maxContours)
  v.setUint16(10, 0) // maxCompositePoints
  v.setUint16(12, 0) // maxCompositeContours
  v.setUint16(14, 2) // maxZones
  // maxTwilightPoints .. maxComponentDepth: 0
  return out
}

/**
 * gasp v1 with one range (all sizes) and no flags: no grid-fitting, no
 * grey-scale smoothing. Windows (DirectWrite/Skia) then renders the font
 * aliased, so pixels stay hard-edged instead of getting ClearType's ~1/3 px
 * horizontal spill. macOS ignores gasp; its grey-scale AA of these
 * pixel-aligned outlines is already exact at 16 px.
 */
function buildGasp() {
  const out = new Uint8Array(8)
  const v = new DataView(out.buffer)
  v.setUint16(0, 1) // version
  v.setUint16(2, 1) // numRanges
  v.setUint16(4, 0xffff) // rangeMaxPPEM
  v.setUint16(6, 0x0000) // rangeGaspBehavior
  return out
}

function checksum(bytes) {
  let sum = 0
  for (let i = 0; i < bytes.length; i += 4) {
    const word = ((bytes[i] << 24) | ((bytes[i + 1] ?? 0) << 16) | ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0)) >>> 0
    sum = (sum + word) >>> 0
  }
  return sum
}

function toTrueType(otfBytes, contours) {
  const src = readTables(otfBytes)
  if (!src.has('CFF ')) fail('opentype.js did not write a CFF table (format changed?)')
  const head = src.get('head').slice()
  const hv = new DataView(head.buffer)
  if (hv.getUint32(12) !== 0x5f0f3cf5) fail('bad head table')
  for (let k = 0; k < 8; k++) head[28 + k] = head[20 + k] // modified := created (reproducible)
  hv.setUint32(8, 0) // checkSumAdjustment, set below
  hv.setInt16(50, 1) // indexToLocFormat: long
  hv.setInt16(52, 0) // glyphDataFormat
  const { glyf, loca } = buildGlyfLoca(contours)
  const tables = new Map([
    ['OS/2', src.get('OS/2')],
    ['cmap', src.get('cmap')],
    ['gasp', buildGasp()],
    ['glyf', glyf],
    ['head', head],
    ['hhea', src.get('hhea')],
    ['hmtx', src.get('hmtx')],
    ['loca', loca],
    ['maxp', buildMaxp(contours)],
    ['name', src.get('name')],
    ['post', src.get('post')],
  ])
  for (const [tag, t] of tables) if (!t) fail(`missing ${tag} table`)
  const tags = [...tables.keys()].sort()
  const numTables = tags.length
  let entrySelector = 0
  while (1 << (entrySelector + 1) <= numTables) entrySelector++
  const searchRange = (1 << entrySelector) * 16
  const headerSize = 12 + 16 * numTables
  let size = headerSize
  const offsets = new Map()
  for (const tag of tags) {
    offsets.set(tag, size)
    size += (tables.get(tag).length + 3) & ~3
  }
  const out = new Uint8Array(size)
  const v = new DataView(out.buffer)
  v.setUint32(0, 0x00010000)
  v.setUint16(4, numTables)
  v.setUint16(6, searchRange)
  v.setUint16(8, entrySelector)
  v.setUint16(10, numTables * 16 - searchRange)
  tags.forEach((tag, i) => {
    const t = tables.get(tag)
    const rec = 12 + i * 16
    for (let k = 0; k < 4; k++) out[rec + k] = tag.charCodeAt(k)
    v.setUint32(rec + 4, checksum(t))
    v.setUint32(rec + 8, offsets.get(tag))
    v.setUint32(rec + 12, t.length)
    out.set(t, offsets.get(tag))
  })
  v.setUint32(offsets.get('head') + 8, (0xb1b0afba - checksum(out)) >>> 0)
  return out
}

// ---------------------------------------------------------------------------

const cps = await loadCoreTable()
const bitmaps = loadBitmaps()
const { font, contours } = buildFont(bitmaps, cps)
if (contours.length !== font.glyphs.length) fail('glyph/contour count mismatch')
const bytes = toTrueType(new Uint8Array(font.toArrayBuffer()), contours)

// Round-trip sanity check: parse the result and verify the cmap, metrics and outlines.
const parsed = opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
if (parsed.outlinesFormat !== 'truetype') fail(`expected TrueType outlines, got ${parsed.outlinesFormat}`)
if (parsed.unitsPerEm !== UNITS_PER_EM) fail('unitsPerEm mismatch after round trip')
if (parsed.ascender !== ASCENDER || parsed.descender !== DESCENDER) fail('ascender/descender mismatch after round trip')
for (const [b, cp] of [[0x02, 0x263b], [0x41, 0x41], [0xdb, 0x2588], [0xb0, 0x2591], [0xff, 0x00a0], [0x7f, 0x2302]]) {
  const glyph = parsed.charToGlyph(String.fromCodePoint(cp))
  if (!glyph || glyph.index === 0) fail(`U+${hex4(cp)} (CP437 0x${b.toString(16)}) has no glyph after round trip`)
  if (glyph.index !== b + 1) fail(`U+${hex4(cp)} maps to glyph ${glyph.index}, expected ${b + 1}`)
  if (glyph.advanceWidth !== ADVANCE) fail(`U+${hex4(cp)} advance ${glyph.advanceWidth}, expected ${ADVANCE}`)
}
const block = parsed.charToGlyph('\u2588').getBoundingBox()
if (block.x1 !== 0 || block.x2 !== ADVANCE || block.y1 !== DESCENDER || block.y2 !== ASCENDER) {
  fail(`full block bbox ${JSON.stringify(block)} does not fill the cell`)
}

const sha256 = createHash('sha256').update(bytes).digest('hex')
if (process.argv.includes('--check')) {
  const current = existsSync(output) ? readFileSync(output) : Buffer.alloc(0)
  if (!Buffer.from(bytes).equals(current)) fail(`${output} is out of date; run node scripts/gen-web437.mjs`)
  console.log(`gen-web437: ${output} is up to date (sha256 ${sha256})`)
} else {
  mkdirSync(dirname(output), { recursive: true })
  writeFileSync(output, bytes)
  console.log(`gen-web437: wrote ${output} (${bytes.length} bytes, ${parsed.glyphs.length} glyphs, sha256 ${sha256})`)
}
