#!/usr/bin/env node
/**
 * Cross-checks src/core/elements.ts against the Reconstruction of ZZT source.
 *
 * Parses (with regexes) from reference/reconstruction-of-zzt/SRC:
 *   - ELEMENTS.PAS  InitElementDefs (default loop + every ElementDefs[n].Field := value),
 *                   InitElementsEditor, EditorPatterns, InitEditorStatSettings
 *   - GAMEVARS.PAS  E_* / COLOR_* / CATEGORY_* / MAX_ELEMENT constants
 *   - GAME.PAS      ColorNames
 * and compares them with the values exported by src/core/elements.ts, which is
 * imported directly (Node >= 22.18 / 23.6 strips TypeScript types natively;
 * elements.ts deliberately has no runtime imports).
 *
 * Prints every mismatch and exits 1 if there is any; exits 2 if the reference
 * sources are missing (reference/ is gitignored, so this runs locally only).
 *
 * Usage: node scripts/check-elements.mjs
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const srcDir = join(root, 'reference', 'reconstruction-of-zzt', 'SRC')
const elementsTs = join(root, 'src', 'core', 'elements.ts')

const files = ['ELEMENTS.PAS', 'GAMEVARS.PAS', 'GAME.PAS']
for (const f of files) {
  if (!existsSync(join(srcDir, f))) {
    console.error(`check-elements: ${join(srcDir, f)} not found (reference/ is local-only). Nothing checked.`)
    process.exit(2)
  }
}
const readPas = (f) => readFileSync(join(srcDir, f), 'latin1')
const elementsPas = readPas('ELEMENTS.PAS')
const gamevarsPas = readPas('GAMEVARS.PAS')
const gamePas = readPas('GAME.PAS')

let mod
try {
  mod = await import(pathToFileURL(elementsTs).href)
} catch (err) {
  console.error(`check-elements: cannot import ${elementsTs}: ${err instanceof Error ? err.message : String(err)}`)
  console.error('Node >= 22.18 (or >= 23.6) is required for built-in TypeScript type stripping.')
  process.exit(2)
}

const mismatches = []
let checks = 0
function expectEq(what, actual, expected) {
  checks++
  if (actual !== expected) mismatches.push(`${what}: elements.ts has ${fmt(actual)}, Pascal source has ${fmt(expected)}`)
}
function fmt(v) {
  if (typeof v === 'number') return `${v} ($${(v & 0xffff).toString(16).toUpperCase()})`
  return JSON.stringify(v)
}

// ---------------------------------------------------------------------------
// Pascal helpers
// ---------------------------------------------------------------------------

/** Strip { … } comments (none of the parsed blocks contain braces inside strings). */
function stripComments(text) {
  return text.replace(/\{[^}]*\}/g, '')
}

/** The text between `procedure <name>;` and the next `procedure ` / `function ` / final `begin end.`. */
function procedureBody(text, name) {
  const start = text.search(new RegExp(`^procedure\\s+${name}\\s*;`, 'm'))
  if (start < 0) throw new Error(`procedure ${name} not found`)
  const rest = text.slice(start + 1)
  const next = rest.search(/^(procedure|function)\s+\w+/m)
  return stripComments(next < 0 ? rest : rest.slice(0, next))
}

/** Constants `NAME = value;` from a Pascal const section. */
function parseConsts(text) {
  const consts = new Map()
  const re = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*([^;]+);/gm
  for (const m of stripComments(text).matchAll(re)) consts.set(m[1], m[2].trim())
  // resolve aliases (E_TEXT_MIN = E_TEXT_BLUE)
  const resolved = new Map()
  for (const [k] of consts) resolved.set(k, evalConst(k, consts, 0))
  return resolved
}
function evalConst(name, consts, depth) {
  if (depth > 10) throw new Error(`constant loop at ${name}`)
  const raw = consts.get(name)
  if (raw === undefined) throw new Error(`unknown constant ${name}`)
  const lit = parseNumber(raw)
  if (lit !== undefined) return lit
  if (/^[A-Z][A-Z0-9_]*$/.test(raw)) return evalConst(raw, consts, depth + 1)
  return raw
}
function parseNumber(raw) {
  const s = raw.trim()
  if (/^-?\d+$/.test(s)) return Number.parseInt(s, 10)
  if (/^\$[0-9A-Fa-f]+$/.test(s)) return Number.parseInt(s.slice(1), 16)
  return undefined
}

/** A Pascal string expression made of 'quoted' parts and #nnn chars, concatenated without '+'. */
function parsePascalString(raw) {
  const s = raw.trim()
  let out = ''
  let i = 0
  while (i < s.length) {
    if (s[i] === "'") {
      i++
      for (;;) {
        if (i >= s.length) throw new Error(`unterminated string: ${raw}`)
        if (s[i] === "'") {
          if (s[i + 1] === "'") {
            out += "'"
            i += 2
            continue
          }
          i++
          break
        }
        out += s[i++]
      }
    } else if (s[i] === '#') {
      const m = /^#(\d+)/.exec(s.slice(i))
      if (!m) throw new Error(`bad char literal: ${raw}`)
      out += String.fromCharCode(Number.parseInt(m[1], 10))
      i += m[0].length
    } else if (/\s/.test(s[i])) {
      i++
    } else {
      return undefined
    }
  }
  return out
}

const gamevars = parseConsts(gamevarsPas.slice(0, gamevarsPas.search(/^\s*implementation/m)))

/** Evaluate the right-hand side of an assignment. */
function evalValue(raw) {
  const s = raw.trim()
  const n = parseNumber(s)
  if (n !== undefined) return n
  if (/^(true|false)$/i.test(s)) return s.toLowerCase() === 'true'
  if (s.startsWith("'") || s.startsWith('#')) {
    const str = parsePascalString(s)
    if (str !== undefined) return str
  }
  if (gamevars.has(s)) return gamevars.get(s)
  return { ident: s } // a procedure name such as ElementLionTick
}

/** `<prefix>Field := value;` assignments. Values may contain ';' inside quotes. */
const ASSIGN_VALUE = `((?:'(?:[^']|'')*'|#\\d+|[^;'])+)`

// ---------------------------------------------------------------------------
// InitElementDefs
// ---------------------------------------------------------------------------

const FIELD_MAP = {
  Character: 'char',
  Color: 'color',
  Destructible: 'destructible',
  Pushable: 'pushable',
  VisibleInDark: 'visibleInDark',
  PlaceableOnTop: 'placeableOnTop',
  Walkable: 'walkable',
  HasDrawProc: 'hasDrawProc',
  Cycle: 'cycle',
  EditorCategory: 'editorCategory',
  EditorShortcut: 'editorShortcut',
  Name: 'name',
  CategoryName: 'categoryName',
  Param1Name: 'param1Name',
  Param2Name: 'param2Name',
  ParamBulletTypeName: 'paramBulletTypeName',
  ParamBoardName: 'paramBoardName',
  ParamDirName: 'paramDirName',
  ParamTextName: 'paramTextName',
  ScoreValue: 'scoreValue',
}
const PROC_FIELDS = new Set(['TickProc', 'DrawProc', 'TouchProc'])

/** Convert a Pascal field value to the elements.ts representation. */
function toTs(field, value) {
  if (field === 'Character') {
    if (typeof value !== 'string' || value.length !== 1) throw new Error(`Character value ${JSON.stringify(value)}`)
    return value.charCodeAt(0)
  }
  if (field === 'EditorShortcut') {
    if (typeof value !== 'string' || value.length !== 1) throw new Error(`EditorShortcut value ${JSON.stringify(value)}`)
    return value === '\0' ? '' : value
  }
  return value
}

const initDefs = procedureBody(elementsPas, 'InitElementDefs')
const MAX_ELEMENT = gamevars.get('MAX_ELEMENT')
expectEq('MAX_ELEMENT (ELEMENTS.length - 1)', mod.ELEMENTS.length - 1, MAX_ELEMENT)
expectEq('MAX_ELEMENT_ID', mod.MAX_ELEMENT_ID, MAX_ELEMENT)

// Default loop: `with ElementDefs[i] do begin ... end;`
const defaultBlock = /with\s+ElementDefs\[i\]\s+do\s+begin([\s\S]*?)\bend;/.exec(initDefs)
if (!defaultBlock) throw new Error('InitElementDefs default loop not found')
const defaults = {}
let defaultDrawProc = false
for (const m of defaultBlock[1].matchAll(new RegExp(`(\\w+)\\s*:=\\s*${ASSIGN_VALUE};`, 'g'))) {
  const field = m[1]
  if (PROC_FIELDS.has(field)) continue
  if (!(field in FIELD_MAP)) throw new Error(`unmapped default field ${field}`)
  defaults[field] = toTs(field, evalValue(m[2]))
}
for (const field of Object.keys(FIELD_MAP)) {
  if (!(field in defaults)) mismatches.push(`default loop: field ${field} not assigned (parser problem?)`)
}

/** Expected defs, built the way InitElementDefs does it. */
function buildExpected(bodies) {
  const defs = []
  const drawProcSet = []
  for (let id = 0; id <= MAX_ELEMENT; id++) {
    const d = {}
    for (const [pas, ts] of Object.entries(FIELD_MAP)) d[ts] = defaults[pas]
    defs.push(d)
    drawProcSet.push(defaultDrawProc)
  }
  let assignments = 0
  for (const body of bodies) {
    const re = new RegExp(`ElementDefs\\[(\\d+)\\]\\.(\\w+)\\s*:=\\s*${ASSIGN_VALUE};`, 'g')
    for (const m of body.matchAll(re)) {
      const id = Number.parseInt(m[1], 10)
      const field = m[2]
      assignments++
      if (id < 0 || id > MAX_ELEMENT) throw new Error(`ElementDefs[${id}] out of range`)
      if (field === 'DrawProc') {
        drawProcSet[id] = true
        continue
      }
      if (PROC_FIELDS.has(field)) continue
      const ts = FIELD_MAP[field]
      if (!ts) throw new Error(`unmapped field ElementDefs[${id}].${field}`)
      defs[id][ts] = toTs(field, evalValue(m[3]))
    }
  }
  return { defs, drawProcSet, assignments }
}

function compareTable(label, tsTable, expected) {
  for (let id = 0; id <= MAX_ELEMENT; id++) {
    const ts = tsTable[id]
    if (!ts) {
      mismatches.push(`${label}[${id}] missing`)
      continue
    }
    expectEq(`${label}[${id}].id`, ts.id, id)
    for (const key of Object.values(FIELD_MAP)) {
      expectEq(`${label}[${id}].${key}`, ts[key], expected.defs[id][key])
    }
    // Every DrawProc assignment comes with HasDrawProc := true, and vice versa.
    expectEq(`${label}[${id}] DrawProc assigned <=> hasDrawProc`, ts.hasDrawProc, expected.drawProcSet[id])
  }
}

const gameExpected = buildExpected([initDefs])
if (gameExpected.assignments < 300) mismatches.push(`only ${gameExpected.assignments} ElementDefs assignments parsed (parser problem?)`)
compareTable('ELEMENTS', mod.ELEMENTS, gameExpected)

const editorExpected = buildExpected([initDefs, procedureBody(elementsPas, 'InitElementsEditor')])
compareTable('ELEMENTS_EDITOR', mod.ELEMENTS_EDITOR, editorExpected)

// EditorPatterns (set at the end of InitElementDefs)
const patternCount = /EditorPatternCount\s*:=\s*(\d+)\s*;/.exec(initDefs)
const patterns = [...initDefs.matchAll(/EditorPatterns\[(\d+)\]\s*:=\s*(\w+)\s*;/g)]
expectEq('EDITOR_PATTERNS.length', mod.EDITOR_PATTERNS.length, patternCount ? Number.parseInt(patternCount[1], 10) : -1)
for (const m of patterns) {
  const slot = Number.parseInt(m[1], 10)
  expectEq(`EDITOR_PATTERNS[${slot - 1}] (EditorPatterns[${slot}] = ${m[2]})`, mod.EDITOR_PATTERNS[slot - 1], gamevars.get(m[2]))
}

// ---------------------------------------------------------------------------
// InitEditorStatSettings
// ---------------------------------------------------------------------------

const statSettings = procedureBody(elementsPas, 'InitEditorStatSettings')
const statDefaultBlock = /with\s+World\.EditorStatSettings\[i\]\s+do\s+begin([\s\S]*?)\bend;/.exec(statSettings)
if (!statDefaultBlock) throw new Error('InitEditorStatSettings default loop not found')
const SETTING_MAP = { P1: 'p1', P2: 'p2', P3: 'p3', StepX: 'stepX', StepY: 'stepY' }
const settingDefaults = {}
for (const m of statDefaultBlock[1].matchAll(/(\w+)\s*:=\s*([^;]+);/g)) {
  const key = SETTING_MAP[m[1]]
  if (!key) throw new Error(`unmapped editor stat setting ${m[1]}`)
  settingDefaults[key] = evalValue(m[2])
}
const expectedSettings = Array.from({ length: MAX_ELEMENT + 1 }, () => ({ ...settingDefaults }))
for (const m of statSettings.matchAll(/World\.EditorStatSettings\[(\w+)\]\.(\w+)\s*:=\s*([^;]+);/g)) {
  const id = /^\d+$/.test(m[1]) ? Number.parseInt(m[1], 10) : gamevars.get(m[1])
  const key = SETTING_MAP[m[2]]
  if (typeof id !== 'number' || !key) throw new Error(`bad editor stat setting ${m[0]}`)
  expectedSettings[id][key] = evalValue(m[3])
}
expectEq('EDITOR_STAT_DEFAULTS.length', mod.EDITOR_STAT_DEFAULTS.length, MAX_ELEMENT + 1)
for (let id = 0; id <= MAX_ELEMENT; id++) {
  for (const key of Object.values(SETTING_MAP)) {
    expectEq(`EDITOR_STAT_DEFAULTS[${id}].${key}`, mod.EDITOR_STAT_DEFAULTS[id]?.[key], expectedSettings[id][key])
  }
}

// ---------------------------------------------------------------------------
// GAMEVARS.PAS constants
// ---------------------------------------------------------------------------

const elementConsts = [...gamevars].filter(([k]) => k.startsWith('E_') && k !== 'E_TEXT_MIN')
const constById = new Map(elementConsts.map(([k, v]) => [v, k]))
for (let id = 0; id <= MAX_ELEMENT; id++) {
  expectEq(`ELEMENTS[${id}].constName`, mod.ELEMENTS[id]?.constName, constById.get(id) ?? '')
}
for (const [name, value] of elementConsts) expectEq(`E.${name.slice(2)}`, mod.E[name.slice(2)], value)
expectEq('number of E keys', Object.keys(mod.E).length, elementConsts.length)
expectEq('E_TEXT_MIN', mod.E_TEXT_MIN, gamevars.get('E_TEXT_MIN'))
for (const name of ['COLOR_SPECIAL_MIN', 'COLOR_CHOICE_ON_BLACK', 'COLOR_WHITE_ON_CHOICE', 'COLOR_CHOICE_ON_CHOICE', 'CATEGORY_ITEM', 'CATEGORY_CREATURE', 'CATEGORY_TERRAIN']) {
  expectEq(name, mod[name], gamevars.get(name))
}

// ---------------------------------------------------------------------------
// GAME.PAS ColorNames
// ---------------------------------------------------------------------------

const colorNamesDecl = /ColorNames\s*:\s*array\s*\[\s*1\s*\.\.\s*7\s*\]\s*of\s*string\[\d+\]\s*=\s*\(([^)]*)\)/.exec(gamePas)
if (!colorNamesDecl) throw new Error('ColorNames not found in GAME.PAS')
const colorNames = [...colorNamesDecl[1].matchAll(/'([^']*)'/g)].map((m) => m[1])
expectEq('COLOR_NAMES.length', mod.COLOR_NAMES.length, colorNames.length)
colorNames.forEach((name, i) => {
  expectEq(`COLOR_NAMES[${i}].name`, mod.COLOR_NAMES[i]?.name, name)
  expectEq(`COLOR_NAMES[${i}].index`, mod.COLOR_NAMES[i]?.index, i + 1)
  // OopParseTile: tile.Color := i + $08
  expectEq(`COLOR_NAMES[${i}].color`, mod.COLOR_NAMES[i]?.color, i + 1 + 8)
  // OopStringToWord keeps A-Z/0-9 and upper-cases a-z
  expectEq(`COLOR_NAMES[${i}].word`, mod.COLOR_NAMES[i]?.word, name.toUpperCase().replace(/[^A-Z0-9]/g, ''))
})

// ---------------------------------------------------------------------------

if (mismatches.length > 0) {
  console.error(`check-elements: ${mismatches.length} mismatch(es) in ${checks} checks:`)
  for (const m of mismatches) console.error(`  - ${m}`)
  process.exit(1)
}
console.log(
  `check-elements: OK, ${checks} checks, 0 mismatches ` +
    `(${gameExpected.assignments} ElementDefs assignments parsed from InitElementDefs).`,
)
