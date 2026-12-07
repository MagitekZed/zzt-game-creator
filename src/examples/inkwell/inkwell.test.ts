/**
 * Checks for the Inkwell example world (BRIEF §4).
 *
 * Every per-board test name starts with the board tag, so `npx vitest run src/examples -t B07`
 * runs one board. The golden test rewrites public/samples/INKWELL.ZZT when UPDATE_SAMPLES=1.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
import { BOARD_HEIGHT, BOARD_TILES, BOARD_WIDTH, KEY_NAMES, MAX_BOARD_BYTES, MAX_FLAG, MAX_STATS_INCLUDING_PLAYER, tileIndex } from '../../core/model'
import type { Board, Stat } from '../../core/model'
import { E, elementUsesStat, getElement } from '../../core/elements'
import { checkInvariants, passageStats } from '../../core/ops'
import { boardByteSize, parseWorld, serializeWorld } from '../../core/format'
import { validateBoard, validateWorld } from '../../core/validate'
import type { Diagnostic } from '../../core/validate'
import { lintStat } from '../../core/oop'
import { board as kitBoard, program, stat, statElementsOf, tile, zzt } from './kit'
import type { Allowance } from './kit'
import { BOARD_SPECS, EDGE_SPANS, HEADER } from './spec'
import type { EdgeDir } from './spec'
import { BOARD_BUILDERS, BOARD_MODULES, buildInkwell } from './world'

const SAMPLE_PATH = fileURLToPath(new URL('../../../public/samples/INKWELL.ZZT', import.meta.url))
const VALIDATE_OPTS = { fileStem: HEADER.name }
const ENGINE_CITATION = /\b(GAME|ELEMENTS|OOP)\.PAS\b/

const tag = (n: number): string => `B${String(n).padStart(2, '0')}`
const hex = (n: number): string => `$${n.toString(16).toUpperCase().padStart(2, '0')}`

// A board whose builder throws stops the whole file here, with the kit's list of problems.
const world = buildInkwell()
const BOARDS = BOARD_SPECS.map((s) => s.index)

const boardAt = (n: number): Board => world.boards[n] as Board
const allowOf = (n: number): readonly Allowance[] => BOARD_MODULES[n]?.ALLOW ?? []

interface Finding {
  readonly rule: string
  readonly stat: number | undefined
  readonly text: string
}

const isAllowed = (n: number, f: Finding): boolean =>
  allowOf(n).some((a) => a.rule === f.rule && (a.stat === undefined || a.stat === f.stat))

/** ERROR and WARNING lint findings of every object and scroll on board n. */
function lintFindings(n: number): Finding[] {
  const board = boardAt(n)
  const out: Finding[] = []
  board.stats.forEach((s, i) => {
    const element = board.elements[tileIndex(s.x, s.y)]
    if (i === 0 || (element !== E.OBJECT && element !== E.SCROLL)) return
    for (const d of lintStat(world, n, i)) {
      if (d.severity !== 'error' && d.severity !== 'warning') continue
      out.push({ rule: d.rule, stat: i, text: `${d.severity} ${d.rule} stat ${i} (${s.x},${s.y}) line ${d.line + 1}: ${d.message}` })
    }
  })
  return out
}

const asFinding = (d: Diagnostic): Finding => {
  const { board, stat, x, y } = d.location
  const where = [board !== undefined ? tag(board) : 'world', stat !== undefined ? `stat ${stat}` : '', x !== undefined ? `(${x},${y})` : '']
  return { rule: d.rule, stat, text: `${d.severity} ${d.rule} ${where.filter(Boolean).join(' ')}: ${d.message}` }
}

/** BLOCK and WARN validator findings. */
function validatorFindings(diags: readonly Diagnostic[]): Diagnostic[] {
  return diags.filter((d) => d.severity === 'block' || d.severity === 'warn')
}

function boardValidatorFindings(n: number): Finding[] {
  return validatorFindings(validateBoard(world, n, VALIDATE_OPTS)).map(asFinding)
}

const passageColor = (board: Board, s: Stat): number => board.colors[tileIndex(s.x, s.y)] as number

// ---------------------------------------------------------------------------
// Per board
// ---------------------------------------------------------------------------

for (const n of BOARDS) {
  const t = tag(n)
  const spec = BOARD_SPECS[n] as (typeof BOARD_SPECS)[number]

  test(`${t} builds with the kit, the same every time`, () => {
    const build = BOARD_BUILDERS[n] as () => Board
    expect(build()).toEqual(boardAt(n))
  })

  test(`${t} is 60x25 with at most 151 stats`, () => {
    const board = boardAt(n)
    expect(board.elements.length).toBe(BOARD_TILES)
    expect(board.colors.length).toBe(BOARD_TILES)
    expect(BOARD_TILES).toBe(BOARD_WIDTH * BOARD_HEIGHT)
    expect(board.stats.length).toBeGreaterThanOrEqual(1)
    expect(board.stats.length).toBeLessThanOrEqual(MAX_STATS_INCLUDING_PLAYER)
  })

  test(`${t} is at most 20,000 bytes (aim for under 19,000)`, () => {
    expect(boardByteSize(boardAt(n), 'clean')).toBeLessThanOrEqual(MAX_BOARD_BYTES)
  })

  test(`${t} checkInvariants is clean`, () => {
    expect(checkInvariants(boardAt(n)).map((v) => `${v.rule}: ${v.message}`)).toEqual([])
  })

  test(`${t} every statful tile has a stat and every stat sits on its element`, () => {
    const board = boardAt(n)
    const problems: string[] = []
    const statCells = new Set(board.stats.map((s) => tileIndex(s.x, s.y)))
    for (let ti = 0; ti < BOARD_TILES; ti++) {
      const element = board.elements[ti] as number
      if (elementUsesStat(element) && !statCells.has(ti)) {
        problems.push(`(${(ti % BOARD_WIDTH) + 1},${Math.floor(ti / BOARD_WIDTH) + 1}) ${getElement(element).displayName} has no stat`)
      }
    }
    const placedAs = statElementsOf(board)
    if (placedAs === undefined) problems.push('the board was not built by the kit')
    board.stats.forEach((s, i) => {
      const element = board.elements[tileIndex(s.x, s.y)] as number
      const want = i === 0 ? E.PLAYER : placedAs?.[i]
      if (element !== want) problems.push(`stat ${i} at (${s.x},${s.y}) sits on element ${element}, placed as ${want}`)
    })
    expect(problems).toEqual([])
  })

  test(`${t} settings and exits match spec.ts`, () => {
    const board = boardAt(n)
    const player = board.stats[0] as Stat
    expect({
      title: board.title,
      maxShots: board.info.maxShots,
      isDark: board.info.isDark,
      exits: board.info.exits,
      reenterWhenZapped: board.info.reenterWhenZapped,
      timeLimitSec: board.info.timeLimitSec,
      message: board.info.message,
      start: [board.info.startPlayerX, board.info.startPlayerY],
      stat0: [player.x, player.y, player.underElement, player.underColor],
    }).toEqual({
      title: spec.title,
      maxShots: spec.maxShots,
      isDark: spec.dark ? 1 : 0,
      exits: [...spec.exits],
      reenterWhenZapped: spec.reenter ? 1 : 0,
      timeLimitSec: spec.timeLimitSec,
      message: '',
      start: [spec.park.x, spec.park.y],
      stat0: [spec.park.x, spec.park.y, E.EMPTY, 0],
    })
  })

  test(`${t} passages match spec.ts`, () => {
    const board = boardAt(n)
    const order = (a: { x: number; y: number }, b: { x: number; y: number }): number => a.x - b.x || a.y - b.y
    const actual = passageStats(board)
      .map((i) => board.stats[i] as Stat)
      .map((s) => ({ x: s.x, y: s.y, color: passageColor(board, s), to: s.p3 }))
      .sort(order)
    expect(actual).toEqual([...spec.passages].map((p) => ({ ...p })).sort(order))
    const colors = actual.map((p) => p.color)
    expect(new Set(colors).size, 'each passage colour at most once per board').toBe(colors.length)
  })

  test(`${t} objects and scrolls are lint-clean`, () => {
    expect(lintFindings(n).filter((f) => !isAllowed(n, f)).map((f) => f.text)).toEqual([])
  })

  test(`${t} validator gives no block and no warn`, () => {
    expect(boardValidatorFindings(n).filter((f) => !isAllowed(n, f)).map((f) => f.text)).toEqual([])
  })

  test(`${t} allowlist entries cite the engine source and are all used`, () => {
    const findings = [...lintFindings(n), ...boardValidatorFindings(n)]
    const problems: string[] = []
    for (const a of allowOf(n)) {
      const label = `${a.rule}${a.stat !== undefined ? ` stat ${a.stat}` : ''}`
      if (!ENGINE_CITATION.test(a.reason)) problems.push(`${label}: the reason must cite GAME.PAS, ELEMENTS.PAS or OOP.PAS`)
      if (!findings.some((f) => f.rule === a.rule && (a.stat === undefined || a.stat === f.stat))) {
        problems.push(`${label}: matches no finding; remove it`)
      }
    }
    expect(problems).toEqual([])
  })
}

// ---------------------------------------------------------------------------
// Passages and edges between boards (spec §5)
// ---------------------------------------------------------------------------

for (const spec of BOARD_SPECS) {
  for (const p of spec.passages) {
    const name = `${tag(spec.index)} passage (${p.x},${p.y}) ${hex(p.color)} to ${tag(p.to)} resolves`
    test(name, () => {
      const from = boardAt(spec.index)
      const s = from.stats.find((q) => q.x === p.x && q.y === p.y)
      expect(s, 'a stat at the passage position').toBeDefined()
      expect(from.elements[tileIndex(p.x, p.y)], 'a Passage tile').toBe(E.PASSAGE)
      expect([passageColor(from, s as Stat), (s as Stat).p3]).toEqual([p.color, p.to])
      // Arrival: the destination's passage with the same full colour byte (GAME.PAS 1334-1339).
      const to = boardAt(p.to)
      const arrivals = passageStats(to).filter((i) => passageColor(to, to.stats[i] as Stat) === p.color)
      expect(arrivals.length, `${tag(p.to)} has exactly one ${hex(p.color)} passage`).toBe(1)
    })
  }
}

const EXIT_INDEX: Readonly<Record<EdgeDir, number>> = { n: 0, s: 1, w: 2, e: 3 }

/** The edge cell at position k (x for n/s, y for w/e) on the `dir` edge. */
function edgeCell(dir: EdgeDir, k: number): [number, number] {
  if (dir === 'n') return [k, 1]
  if (dir === 's') return [k, BOARD_HEIGHT]
  if (dir === 'w') return [1, k]
  return [BOARD_WIDTH, k]
}

const OPPOSITE: Readonly<Record<EdgeDir, EdgeDir>> = { n: 's', s: 'n', w: 'e', e: 'w' }

for (const span of EDGE_SPANS) {
  const axis = span.dir === 'n' || span.dir === 's' ? 'x' : 'y'
  const name = `${tag(span.from)} ${span.dir} edge to ${tag(span.to)}: ${axis} ${span.first}..${span.last} is floor on both boards`
  test(name, () => {
    const a = boardAt(span.from)
    const b = boardAt(span.to)
    expect(a.info.exits[EXIT_INDEX[span.dir]]).toBe(span.to)
    expect(b.info.exits[EXIT_INDEX[OPPOSITE[span.dir]]]).toBe(span.from)
    const problems: string[] = []
    for (let k = span.first; k <= span.last; k++) {
      for (const [board, dir, label] of [
        [a, span.dir, tag(span.from)],
        [b, OPPOSITE[span.dir], tag(span.to)],
      ] as const) {
        const [x, y] = edgeCell(dir, k)
        const element = board.elements[tileIndex(x, y)] as number
        if (!getElement(element).walkable) problems.push(`${label} (${x},${y}) is ${getElement(element).displayName}`)
      }
    }
    expect(problems).toEqual([])
  })
}

// ---------------------------------------------------------------------------
// Whole world
// ---------------------------------------------------------------------------

test('world: validateWorld gives no block and no warn', () => {
  const findings = validatorFindings(validateWorld(world, VALIDATE_OPTS))
    .map((d) => ({ d, f: asFinding(d) }))
    .filter(({ d, f }) => d.location.board === undefined || !isAllowed(d.location.board, f))
  expect(findings.map(({ f }) => f.text)).toEqual([])
})

test('world: parseWorld(serializeWorld(world)) round-trips', () => {
  const bytes = serializeWorld(world, { mode: 'clean' })
  const parsed = parseWorld(bytes)
  expect(parsed.issues.filter((i) => i.severity !== 'info').map((i) => i.message)).toEqual([])
  expect(parsed.world.boards.length).toBe(world.boards.length)
  expect(serializeWorld(parsed.world, { mode: 'clean' })).toEqual(bytes)
  parsed.world.boards.forEach((b, i) => {
    const src = world.boards[i] as Board
    expect(b.title).toBe(src.title)
    expect(b.info).toEqual(src.info)
    expect(b.stats.map(({ raw: _raw, ...s }) => s)).toEqual(src.stats)
  })
})

test('world: header matches spec §3', () => {
  expect(world.headerFormat).toBe('zzt32')
  expect(world.boards.length).toBe(HEADER.boards)
  expect(world.info).toEqual({
    ammo: 0,
    gems: 0,
    keys: KEY_NAMES.map(() => 0),
    health: HEADER.health,
    currentBoard: HEADER.startBoard,
    torches: 0,
    torchTicks: 0,
    energizerTicks: 0,
    unk1: 0,
    score: 0,
    name: HEADER.name,
    flags: Array.from({ length: MAX_FLAG }, () => ''),
    boardTimeSec: 0,
    boardTimeHsec: 0,
    isSave: 0,
  })
  // BoardCount (the int16 after the -1 marker) = 13.
  const bytes = serializeWorld(world, { mode: 'clean' })
  expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0xff, 0xff, HEADER.boards - 1, 0])
})

// ---------------------------------------------------------------------------
// The kit's own guarantees (not board checks)
// ---------------------------------------------------------------------------

/** A blank 60x25 map with the given characters placed. */
function mapWith(cells: ReadonlyArray<readonly [number, number, string]>): string[] {
  const rows = Array.from({ length: BOARD_HEIGHT }, () => ' '.repeat(BOARD_WIDTH).split(''))
  for (const [x, y, ch] of cells) (rows[y - 1] as string[])[x - 1] = ch
  return rows.map((r) => r.join(''))
}

test('kit: program() and zzt normalise code and reject tabs and non-ASCII', () => {
  expect(program('@a\n#end')).toBe('@a\r#end\r')
  expect(program('@a\r\n#end\r\n')).toBe('@a\r#end\r')
  expect(zzt`
@a
Say \ "hi"
  `).toBe('@a\rSay \\ "hi"\r')
  expect(() => program('@a\n\tx')).toThrow(/tab/)
  expect(() => program('@a\n“hi”')).toThrow(/ASCII/)
})

test('kit: a legend character without a board colour is refused', () => {
  expect(() => kitBoard(0, mapWith([[5, 5, '#']]))).toThrow(/'#' \(E\.SOLID\) has no colour/)
  expect(() => kitBoard(0, mapWith([[5, 5, 'Z']]))).toThrow(/'Z' at \(5,5\) is not in the legend/)
})

test('kit: stat calls check order, the slot at the cell and the parameters', () => {
  const legend = {
    '1': stat(E.OBJECT),
    '2': stat(E.OBJECT),
    r: stat(E.RUFFIAN, { p1: 1 }),
    T: stat(E.TRANSPORTER, { color: 0x0f }),
    y: stat(E.SHARK, { under: tile(E.WATER, 0x19) }),
  }
  const b = kitBoard(0, mapWith([[10, 10, '1'], [11, 10, '2'], [12, 10, 'r'], [14, 10, 'T'], [16, 10, 'y']]), legend)
  const code = zzt`
@keeper
#end
`
  expect(() => b.object(10, 10, { char: 2, color: 0x0e, code })).toThrow(/player\(\) first/)
  expect(b.player()).toBe(0)
  expect(() => b.creature(10, 10)).toThrow(/use the object\(\) call/)
  expect(() => b.object(9, 10, { char: 2, color: 0x0e, code })).toThrow(/not a stat\(\.\.\.\) slot/)
  expect(() => b.object(10, 10, { char: 2, color: 0x0e, code: '#end' })).toThrow(/@name/)
  expect(() => b.creature(14, 10)).toThrow(/needs step/)
  expect(() => b.bind(11, 10, 'keeper', { char: 2, color: 0x0e })).toThrow(/no earlier stat is @keeper/)
  expect(b.object(10, 10, { char: 2, color: 0x0e, code })).toBe(1)
  expect(b.bind(11, 10, 'keeper', { char: 219, color: 0x0f, cycle: 1 })).toBe(2)
  expect(b.creature(12, 10, { p2: 5 })).toBe(3)
  expect(b.creature(14, 10, { step: 's' })).toBe(4)
  expect(b.creature(16, 10)).toBe(5)
  const built0 = b.finish()
  const s = built0.stats
  expect(s[2]?.code).toBe('#bind keeper\r')
  expect([s[3]?.p1, s[3]?.p2, s[3]?.cycle]).toEqual([1, 5, 1]) // ruffian: slot P1, call P2, the element's Cycle
  expect([s[4]?.stepX, s[4]?.stepY, s[4]?.cycle, built0.colors[tileIndex(14, 10)]]).toEqual([0, 1, 2, 0x0f])
  // A shark on water keeps the water's background (GAME.PAS AddStat).
  expect([s[5]?.underElement, s[5]?.underColor, built0.colors[tileIndex(16, 10)]]).toEqual([E.WATER, 0x19, 0x17])
  expect(statElementsOf(built0)).toEqual([E.PLAYER, E.OBJECT, E.OBJECT, E.RUFFIAN, E.TRANSPORTER, E.SHARK])
})

test('kit: passages come from spec.ts', () => {
  const b = kitBoard(1, mapWith([[50, 8, 'P']]), { P: stat(E.PASSAGE) })
  b.player()
  expect(() => b.passage(10, 10)).toThrow(/spec\.ts has no passage there/)
  const i = b.passage(50, 8)
  const done = b.finish()
  const s = done.stats[i] as Stat
  expect([s.p3, s.cycle, done.colors[tileIndex(50, 8)], done.info.maxShots, done.title]).toEqual([2, 0, 0x1f, 0, "Odile's Study"])
  const unfilled = kitBoard(1, mapWith([[50, 8, 'P']]), { P: stat(E.PASSAGE) })
  unfilled.player()
  expect(() => unfilled.finish()).toThrow(/'P' at \(50,8\): no stat placed/)
})

test('kit: finish() reports unfilled text cells and a misplaced player cell', () => {
  const b = kitBoard(0, mapWith([[12, 10, '_'], [13, 10, '_'], [20, 20, '@']]))
  expect(() => b.text(12, 10, 'ABC', E.TEXT_WHITE)).toThrow(/\(14,10\) is ' ' on the map/)
  b.text(12, 10, 'A', E.TEXT_WHITE)
  b.player()
  expect(() => b.finish()).toThrow(/'_' at \(13,10\): no text written[\s\S]*'@' at \(20,20\) is a player cell/)
})

test('world: bytes equal public/samples/INKWELL.ZZT (UPDATE_SAMPLES=1 rewrites it)', () => {
  const bytes = serializeWorld(buildInkwell(), { mode: 'clean' })
  if (process.env.UPDATE_SAMPLES === '1') {
    writeFileSync(SAMPLE_PATH, bytes)
    return
  }
  expect(existsSync(SAMPLE_PATH), `${SAMPLE_PATH} is missing; run with UPDATE_SAMPLES=1`).toBe(true)
  const golden = new Uint8Array(readFileSync(SAMPLE_PATH))
  let first = -1
  for (let i = 0; i < Math.max(golden.length, bytes.length); i++) {
    if (golden[i] !== bytes[i]) {
      first = i
      break
    }
  }
  expect(
    first,
    `INKWELL.ZZT differs from the build (sizes ${golden.length} / ${bytes.length}, first difference at byte ${first}); ` +
      'run the example tests with UPDATE_SAMPLES=1 to rewrite it',
  ).toBe(-1)
})
