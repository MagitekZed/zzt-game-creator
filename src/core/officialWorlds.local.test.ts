/**
 * Local-only acceptance tests against the official ZZT 3.2 (Registered) worlds
 * (Museum of ZZT archive, unpacked into reference/zzt-32-registered/files).
 *
 * LICENCE: Epic's 1997 licence allows passing that archive on only complete and
 * unaltered, and forbids derivative works. These tests therefore READ the files
 * at run time and assert only on metadata (sizes, counts, rule IDs, locations):
 * never copy their bytes, boards, text or programs into src/, public/, docs/,
 * fixtures or snapshots. reference/ is gitignored; on machines without it
 * (CI) every test here is skipped.
 *
 * DEMO.ZZT is the control: it is the same file as src/core/__fixtures__/DEMO.ZZT
 * and public/samples/DEMO.ZZT (see format/demo.test.ts).
 *
 * The expected findings pin the official-worlds review of 2026-12-06 (03
 * §16.2 rows 18–22 of its verification log, 04 rows 46–51, 01 row 25). They
 * are identified only by rule ID, board index, stat index and (for lint)
 * program line: never by a world's text.
 */

import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { World } from './model'
import { bytesEqual } from './bytes'
import { E } from './elements'
import { ISSUE, parseWorld, serializeWorld } from './format'
import type { FormatIssue } from './format'
import { semanticWorld } from './format/testUtils'
import { autoFixAll, canSave, validateWorld } from './validate'
import type { Diagnostic, ValidateOptions } from './validate'
import { boardPrograms, lintStat } from './oop'

function referenceDir(): string {
  try {
    return fileURLToPath(new URL('../../reference/zzt-32-registered/files/', import.meta.url))
  } catch {
    return resolve(process.cwd(), 'reference/zzt-32-registered/files')
  }
}

const DIR = referenceDir()
const HAVE_ARCHIVE = existsSync(DIR)

interface ExpectedWorld {
  readonly stem: string
  readonly bytes: number
  readonly boards: number
  /** Σ stats over all boards, the player / monitor included. */
  readonly stats: number
  /** Objects and scrolls that own a non-empty program (what the app lints). */
  readonly programs: number
  /** Parser issues as `code@board#stat` (severity in brackets). */
  readonly issues: readonly string[]
  /**
   * Every finding at warning level (validator `warn`, lint `warning`), sorted, as
   * `rule@B<board>#<stat>` (validator; `-` = no board or stat) or
   * `rule@B<board>#<stat>:<line>` (lint; 1-based program line). Each one was
   * checked against the engine source as a real quirk of the world.
   */
  readonly warnings: readonly string[]
  /**
   * Findings checked by key at any level: the levels reported there, [] when
   * there is none. Pins the review's false positives (gone, or down to style or
   * info) and its true positives below warning level.
   */
  readonly levels: Readonly<Record<string, readonly Level[]>>
}

/** Validator and lint severities, named as the app's Problems levels (state/validation/levels.ts). */
type Level = 'blocker' | 'error' | 'warning' | 'tidy' | 'info' | 'style'
const CORE_LEVEL: Readonly<Record<Diagnostic['severity'], Level>> = { block: 'blocker', autofix: 'tidy', warn: 'warning', info: 'info' }

/** Opened from its own file (STEM.ZZT): W-NAME-3 only explains the official name (04 W-NAME-3, row 47). */
const OFFICIAL_NAME_INFO = { 'W-NAME-3@B-#-': ['info'] } as const

const WORLDS: readonly ExpectedWorld[] = [
  {
    stem: 'TOWN',
    bytes: 73_959,
    boards: 34,
    stats: 791,
    programs: 67,
    // Board 17 was saved while a message flashed: its message-timer stat at (0,0) is kept. Harmless and written by
    // ZZT itself, so info, not a "problems" banner on open (01 §4.7, 04 S-POS-2).
    issues: [`${ISSUE.STAT_MESSAGE_TIMER}@17#1 [info]`],
    warnings: [
      'L58@B29#3:9', // five objects share the name: only the first one with the label is zapped
      'L64@B31#1:17', // the zap's target name matches no object
      'L65@B32#5:9',
      'P-EXIT-2@B28#-',
      'P-EXIT-2@B33#-',
      'P-EXIT-2@B8#-',
      'P-EXIT-2@B8#-',
      'P-PASS-4@B20#3',
      'P-PASS-4@B21#37',
    ],
    levels: {
      ...OFFICIAL_NAME_INFO,
      'P-PASS-4@B0#1': [], // the title screen's passage: play never enters board 0 (04 P-PASS-4)
      'L58@B31#1:17': [], // no object has the name: L64's case only
      'L91@B20#2:11': ['style'],
    },
  },
  {
    stem: 'CAVES',
    bytes: 80_376,
    boards: 42,
    stats: 972,
    programs: 82,
    issues: [],
    warnings: ['L103@B41#1:11', 'L65@B23#57:5', 'P-EXIT-2@B6#-', 'P-PASS-4@B14#2'],
    levels: {
      ...OFFICIAL_NAME_INFO,
      'L69@B41#1:3': [], // the path runs #endgame (OOP.PAS:695-696)
      'L91@B9#3:15': ['style'],
    },
  },
  {
    stem: 'DUNGEONS',
    bytes: 71_378,
    boards: 28,
    stats: 906,
    programs: 92,
    issues: [],
    warnings: [
      'B-INFO-1@B7#-',
      'L64@B1#17:19',
      'P-EXIT-2@B25#-',
      'P-PASS-4@B4#17',
      'S-STACK-1@B23#21',
      'S-STACK-1@B23#22',
      'S-STACK-1@B23#23',
      'S-STACK-1@B23#24',
      'S-STACK-1@B23#25',
      'S-STACK-1@B23#26',
      'S-STACK-1@B23#27',
      'S-STACK-1@B23#28',
    ],
    levels: {
      ...OFFICIAL_NAME_INFO,
      'L65@B23#2:9': [], // the receiving stat opens with #bind to the sender's code (OOP.PAS:791-799)
      'L91@B1#17:19': [], // counted loop: the send falls through once every copy is zapped
      'L91@B18#15:18': [],
    },
  },
  {
    stem: 'CITY',
    bytes: 63_943,
    boards: 30,
    stats: 694,
    programs: 121,
    issues: [],
    warnings: [
      'L69@B9#27:7', // another object sends to it while it is locked
      'P-PASS-4@B23#2',
      'P-PASS-4@B26#1',
      'P-PASS-4@B4#1',
      'P-PASS-4@B7#36',
      'S-STACK-1@B17#64',
      'S-STACK-1@B17#65',
      'S-STACK-1@B17#66',
      'S-STACK-1@B17#67',
      'S-STACK-1@B17#69',
      'S-STACK-1@B17#70',
      'S-STACK-1@B17#71',
      'S-STACK-1@B17#72',
    ],
    levels: {
      ...OFFICIAL_NAME_INFO,
      // One object has the name and it comes after the sender, which has no label named after it.
      'L58@B9#1:30': [],
      'L58@B9#1:31': [],
      'L58@B9#1:41': [],
      'L58@B9#1:42': [],
      'L65@B9#1:29': [], // the target holds the label zapped and this program restores it
      'L69@B12#14:3': ['style'], // deliberate one-shot locks: nothing else sends to them
      'L69@B22#1:15': ['style'],
      'L91@B22#8:64': [], // counted loop
    },
  },
  {
    stem: 'TOUR',
    bytes: 33_941,
    boards: 12,
    stats: 413,
    programs: 60,
    issues: [],
    warnings: [
      'L64@B11#17:21',
      // Board numbers past the last of 12 boards: BoardOpen falls back to the current board.
      'P-EXIT-1@B3#-',
      'P-EXIT-1@B9#-',
      'P-EXIT-1@B9#-',
      'P-EXIT-2@B4#-',
      'P-EXIT-2@B8#-',
      'P-PASS-2@B4#83',
      'P-PASS-4@B11#29',
    ],
    levels: {
      ...OFFICIAL_NAME_INFO,
      'L54@B11#17:3': [], // #change from an element to itself only recolours (OOP.PAS:426-431)
      'L91@B0#36:13': [], // counted loops
      'L91@B11#17:21': [],
    },
  },
  { stem: 'DEMO', bytes: 26_465, boards: 16, stats: 306, programs: 9, issues: [], warnings: [], levels: { ...OFFICIAL_NAME_INFO } },
]

/** A slow path: the app re-runs validation and lint on every edit. */
const SLOW_MS = 2_000

function fileOf(stem: string): string {
  return resolve(DIR, `${stem}.ZZT`)
}

function issueKeys(issues: readonly FormatIssue[]): string[] {
  return issues.map((i) => `${i.code}@${i.board ?? '-'}#${i.stat ?? '-'} [${i.severity}]`)
}

/** Rule and location only: messages may quote the world's own text, which stays out of test output. */
function diagKeys(diags: readonly Diagnostic[]): string[] {
  return diags.map((d) => `${d.rule}@B${d.location.board ?? '-'}#${d.location.stat ?? '-'}`)
}

/**
 * The validator options the app uses for a world opened from STEM.ZZT with default
 * Settings (state/validation/options.ts validateOptionsFor): fileStem from the file
 * name, memory target "MS-DOS 6.22 plain" (391,650 bytes), meter thresholds 19,000
 * bytes / 140 stats, expert off. All but fileStem are the core defaults.
 */
function appOptions(stem: string): ValidateOptions {
  return { fileStem: stem, memoryFreeBytes: 391_650, boardSizeWarnBytes: 19_000, statCountWarn: 140, expert: false }
}

/**
 * Lint every program the app lints (state/validation/analyse.ts lintTargets:
 * objects and scrolls owning non-empty code). Returns every finding as
 * `rule@B#stat:line` with its level, the ERROR findings, and the number of
 * programs linted.
 */
function lintAll(world: World): { findings: Finding[]; errors: string[]; programs: number } {
  const findings: Finding[] = []
  let programs = 0
  world.boards.forEach((board, bi) => {
    if (board.parseError !== undefined) return
    for (const p of boardPrograms(board)) {
      if (p.owner !== p.statIndex || p.code.length === 0) continue
      if (p.element !== E.OBJECT && p.element !== E.SCROLL) continue
      programs++
      for (const d of lintStat(world, bi, p.statIndex)) findings.push({ key: `${d.rule}@B${bi}#${p.statIndex}:${d.line + 1}`, level: d.severity })
    }
  })
  return { findings, errors: findings.filter((f) => f.level === 'error').map((f) => f.key), programs }
}

interface Finding {
  readonly key: string
  readonly level: Level
}

/** Validator and lint findings as the app shows them for a world opened from STEM.ZZT (rule and location only). */
function allFindings(world: World, stem: string): Finding[] {
  const validator = validateWorld(world, appOptions(stem)).map((d) => ({ key: diagKeys([d])[0], level: CORE_LEVEL[d.severity] }))
  return [...validator, ...lintAll(world).findings]
}

describe.skipIf(!HAVE_ARCHIVE)('official ZZT 3.2 worlds (local reference archive)', () => {
  for (const w of WORLDS) {
    describe.skipIf(!existsSync(fileOf(w.stem)))(`${w.stem}.ZZT`, () => {
      const read = (): Uint8Array => new Uint8Array(readFileSync(fileOf(w.stem)))

      it('parses with the expected boards, stats and parser issues', () => {
        const bytes = read()
        expect(bytes.length).toBe(w.bytes)
        const { world, issues } = parseWorld(bytes)
        expect(world.headerFormat).toBe('zzt32')
        expect(world.info.name).toBe(w.stem)
        expect(world.boards).toHaveLength(w.boards)
        expect(world.trailing).toBeUndefined()
        expect(world.boards.flatMap((b, i) => (b.parseError !== undefined ? [i] : []))).toEqual([])
        expect(world.boards.every((b) => b.raw?.surplus.length === 0)).toBe(true)
        expect(world.boards.reduce((n, b) => n + b.stats.length, 0)).toBe(w.stats)
        expect(issueKeys(issues)).toEqual(w.issues)
      })

      it('re-saves byte-identical in preserve mode', () => {
        const bytes = read()
        const out = serializeWorld(parseWorld(bytes).world, { mode: 'preserve' })
        expect(out.length).toBe(bytes.length)
        expect(bytesEqual(out, bytes)).toBe(true)
      })

      it('clean export re-parses to the same semantic model (only junk bytes canonicalised)', () => {
        const bytes = read()
        const { world, issues } = parseWorld(bytes)
        const clean = serializeWorld(world, { mode: 'clean' })
        // ZZT's own RLE is canonical and no board has surplus bytes, so only junk fields change, never the length.
        expect(clean.length).toBe(bytes.length)
        const again = parseWorld(clean)
        expect(issueKeys(again.issues)).toEqual(issueKeys(issues))
        expect(semanticWorld(again.world)).toEqual(semanticWorld(world))
        expect(bytesEqual(serializeWorld(again.world, { mode: 'clean' }), clean)).toBe(true)
      })

      it('has no blockers and no lint errors where the app looks, and runs well under 2 s', () => {
        const started = performance.now()
        const { world } = parseWorld(read())
        const opts = appOptions(w.stem)
        const diags = validateWorld(world, opts)
        const lint = lintAll(world)
        const elapsed = performance.now() - started

        expect(diagKeys(diags.filter((d) => d.severity === 'block'))).toEqual([])
        expect(canSave(world, opts).ok).toBe(true)
        // What a clean export or playtest writes (autofixes applied) must pass the save gate too.
        expect(diagKeys(canSave(autoFixAll(world, opts), opts).blocking)).toEqual([])
        expect(lint.programs).toBe(w.programs)
        expect(lint.errors).toEqual([])
        expect(elapsed).toBeLessThan(SLOW_MS)
      })

      it('reports exactly the reviewed warnings, and the reviewed false positives are gone or below warning level', () => {
        const found = allFindings(parseWorld(read()).world, w.stem)
        expect(found.filter((f) => f.level === 'warning').map((f) => f.key).sort()).toEqual([...w.warnings].sort())
        const levels = Object.fromEntries(Object.keys(w.levels).map((k) => [k, found.filter((f) => f.key === k).map((f) => f.level)]))
        expect(levels).toEqual(w.levels)
      })
    })
  }
})
