import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Board, Stat, World } from '../../core/model'
import { E } from '../../core/elements'
import { withStat, withTile, worldWithBoards } from '../testUtils'
import { ensureIdentity } from '../identity'
import { createDefaultMeta } from '../slices/doc'
import { mapDiagnosticBoard, mapSuppressionBoard } from '../slices/historyMeta'
import { remapDiagnosticId, remapSuppressionKey, deleteMap } from '../../ui/boards/indexMap'
import {
  RULE_SCOPES,
  boardIdentityMap,
  copiedEntries,
  entryIdentity,
  isParkedEntry,
  migrateLegacyKeys,
  ruleScope,
  withEntryIdentity,
} from './identityKeys'
import { parkedEntries, parkedIgnoreDiagnostics } from './parked'
import { coreDiagnosticBaseId } from './ids'

function world(): World {
  let w = worldWithBoards(3)
  w = withStat(withTile(w, 1, 10, 5, E.OBJECT, 0x0f), 1, { x: 10, y: 5, code: '@a\r#send x\r' })
  w = withStat(withTile(w, 1, 12, 5, E.OBJECT, 0x0f), 1, { x: 12, y: 5, code: '', bindIndex: 1 })
  w = withStat(withTile(w, 1, 14, 5, E.TRANSPORTER, 0x0f), 1, { x: 14, y: 5, stepX: 2 })
  return ensureIdentity(null, w)
}

const st = (w: World, b: number, i: number): Stat => (w.boards[b] as Board).stats[i] as Stat

describe('rule scopes', () => {
  it('every validator rule core/validate can report has a scope in the table (new rules cannot drift)', () => {
    const dir = resolve(process.cwd(), 'src/core/validate')
    const rules = new Set<string>()
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.ts') || f.endsWith('.test.ts') || f === 'testUtils.ts') continue
      for (const m of readFileSync(resolve(dir, f), 'utf8').matchAll(/'([A-Z]-[A-Z]+-(?:[0-9]+[a-z]?|DUP))'/g)) rules.add(m[1] as string)
    }
    expect(rules.size).toBeGreaterThan(50)
    for (const r of rules) {
      const hit = RULE_SCOPES.filter(([p]) => r.startsWith(p))
      expect(hit.length, `${r} has no scope`).toBeGreaterThan(0)
    }
    // Spot checks of the documented choices.
    expect(ruleScope('O-CODE-1')).toBe('program')
    expect(ruleScope('S-STEP-1')).toBe('stat')
    expect(ruleScope('S-ORPHAN-1')).toBe('stat')
    expect(ruleScope('P-PASS-3')).toBe('stat')
    expect(ruleScope('P-EXIT-2')).toBe('position')
    expect(ruleScope('B-SIZE-2')).toBe('stat')
    expect(ruleScope('E-SPEC')).toBe('stat')
    expect(ruleScope('E-ID-2')).toBe('stat')
    expect(ruleScope('E-ID-1')).toBe('position')
    expect(ruleScope('B-SIZE-1')).toBe('board')
    expect(ruleScope('B-INFO-1')).toBe('position')
  })

  it('validator IDs: stat and program rules at a stat >= 1 by identity; the player, board, world and tile findings by position', () => {
    const w = world()
    const v = (rule: string, location: { board?: number; stat?: number; x?: number; y?: number }) =>
      coreDiagnosticBaseId({ rule, severity: 'warn', message: 'm 1', explanation: '', location }, w)
    expect(v('S-STEP-1', { board: 1, stat: 3, x: 14, y: 5 })).toBe(`v|S-STEP-1|warn|s${st(w, 1, 3).id}`)
    expect(v('O-CODE-1', { board: 1, stat: 2, x: 12, y: 5 })).toBe(`v|O-CODE-1|warn|p${st(w, 1, 1).pid}`) // a member: its program
    expect(v('S-PLR-4', { board: 1, stat: 0, x: 30, y: 12 })).toBe('v|S-PLR-4|warn|1|0|30,12')
    // vp0-2: findings about one stat (a duplicator, a placed star / bullet, a stat on element 46) follow it by identity.
    expect(v('B-SIZE-2', { board: 1, stat: 3, x: 14, y: 5 })).toBe(`v|B-SIZE-2|warn|s${st(w, 1, 3).id}`)
    expect(v('E-SPEC', { board: 1, stat: 3, x: 14, y: 5 })).toBe(`v|E-SPEC|warn|s${st(w, 1, 3).id}`)
    expect(v('E-ID-2', { board: 1, stat: 3, x: 14, y: 5 })).toBe(`v|E-ID-2|warn|s${st(w, 1, 3).id}`)
    // ...the same rules about a tile or the whole board stay positional.
    expect(v('E-SPEC', { board: 1, x: 3, y: 4 })).toBe('v|E-SPEC|warn|1|-|3,4')
    expect(v('B-SIZE-2', { board: 1 })).toMatch(/^v\|B-SIZE-2\|warn\|1\|-\|-,-\|/)
    // B-SIZE-1 is about the board: its stat and cell (the largest program) are not part of the ID.
    expect(v('B-SIZE-1', { board: 1, stat: 1, x: 10, y: 5 })).toBe('v|B-SIZE-1|warn|1|-|-,-')
    // A positional rule never keeps a stat index >= 1 (nothing renumbers it); the player's 0 stays.
    expect(v('R-TEST-1', { board: 1, stat: 2, x: 12, y: 5 })).toBe('v|R-TEST-1|warn|1|-|12,5')
    expect(v('O-FLAG-2', {})).toMatch(/^v\|O-FLAG-2\|warn\|w\|-\|-,-\|/)
    // Without a world (or identity): positional, as before.
    expect(coreDiagnosticBaseId({ rule: 'S-STEP-1', severity: 'warn', message: '', explanation: '', location: { board: 1, stat: 3, x: 14, y: 5 } })).toBe('v|S-STEP-1|warn|1|3|14,5')
  })
})

describe('identity keys', () => {
  it('entryIdentity names the field; positional entries have none; board remappers leave identity keys alone', () => {
    expect(entryIdentity('o|L65|pab.1|h')).toBe('pab.1')
    expect(entryIdentity('o|L65|pab.1|h#2')).toBe('pab.1')
    expect(entryIdentity('v|S-STEP-1|warn|sab.2')).toBe('sab.2')
    expect(entryIdentity('v|S-STEP-1|warn|sab.2#3')).toBe('sab.2')
    expect(entryIdentity('oop:pab.1:L65:h')).toBe('pab.1')
    expect(entryIdentity('o|L65|1|1|10,5|h')).toBeNull()
    expect(entryIdentity('v|P-EXIT-2|warn|1|-|-,-|x')).toBeNull()
    expect(entryIdentity('oop:1:1:L65:h')).toBeNull()
    const map = deleteMap(0)
    for (const k of ['o|L65|pab.1|h', 'v|S-STEP-1|warn|sab.2#3']) {
      expect(remapDiagnosticId(k, map)).toBe(k)
      expect(mapDiagnosticBoard(k, () => null)).toBe(k)
    }
    expect(remapSuppressionKey('oop:pab.1:L65:h', map)).toBe('oop:pab.1:L65:h')
    expect(mapSuppressionBoard('oop:pab.1:L65:h', () => null)).toBe('oop:pab.1:L65:h')
  })

  it('withEntryIdentity / copiedEntries / boardIdentityMap rename entries for a copy of a board', () => {
    const w = world()
    const pid = st(w, 1, 1).pid as string
    const sid = st(w, 1, 3).id as string
    expect(withEntryIdentity(`o|L65|p${pid}|h#2`, new Map([[`p${pid}`, 'pzz.9']]))).toBe('o|L65|pzz.9|h#2')
    expect(withEntryIdentity(`oop:p${pid}:L65:h`, new Map([[`p${pid}`, 'pzz.9']]))).toBe('oop:pzz.9:L65:h')
    const copy = ensureIdentity(w, { ...w, boards: [...w.boards, { ...(w.boards[1] as Board), stats: (w.boards[1] as Board).stats.map(({ id: _i, pid: _p, ...s }) => s) }] })
    const map = boardIdentityMap(copy.boards[1] as Board, copy.boards[3] as Board)
    const meta = { ignoredDiagnostics: [`o|L65|p${pid}|h`, `v|S-STEP-1|warn|s${sid}`, 'v|P-EXIT-2|warn|1|-|-,-|x'], suppressions: [`oop:p${pid}:L65:h`] }
    const c = copiedEntries(meta, map)
    expect(c.ignoredDiagnostics).toEqual([`o|L65|p${st(copy, 3, 1).pid}|h`, `v|S-STEP-1|warn|s${st(copy, 3, 3).id}`])
    expect(c.suppressions).toEqual([`oop:p${st(copy, 3, 1).pid}:L65:h`])
  })

  it('parkedEntries lists the identity entries whose stat or program is absent', () => {
    const w = world()
    const pid = st(w, 1, 1).pid as string
    const meta = { ...createDefaultMeta(), ignoredDiagnostics: [`o|L65|p${pid}|h`, 'o|L65|pgone.1|h', 'v|P-EXIT-2|warn|2|-|-,-|x'], suppressions: [`oop:p${pid}:L65:h`] }
    expect(parkedEntries(w, meta.ignoredDiagnostics, meta.suppressions)).toEqual(['o|L65|pgone.1|h'])
    expect(isParkedEntry('o|L65|pgone.1|h', w)).toBe(true)
    expect(isParkedEntry(`o|L65|p${pid}|h`, w)).toBe(false)
    expect(parkedEntries(w, meta.ignoredDiagnostics, [], new Set(['pgone.1']))).toEqual([])
    const rows = parkedIgnoreDiagnostics(w, ['o|L65|pgone.1|h', 'o|L65|pgone.1|h#2', 'v|S-STEP-1|warn|sgone.2'], ['oop:pgone.1:L46:k'])
    expect(rows.map((r) => r.id)).toEqual(['o|L65|pgone.1|h', 'v|S-STEP-1|warn|sgone.2', 'oop:pgone.1:L46:k'])
    expect(rows.every((r) => r.parked && r.title.endsWith('(no longer in the world)'))).toBe(true)
  })
})

describe('migration of stored legacy keys', () => {
  it('converts every legacy form exactly by position; stale and parked keys become orphans; idempotent', () => {
    const w = world()
    const pid = st(w, 1, 1).pid as string
    const tsid = st(w, 1, 3).id as string
    const meta = {
      ...createDefaultMeta(),
      ignoredDiagnostics: [
        'o|L65|1|1|10,5|h', // lint of the owner at its cell
        'o|L65|1|1|10,5|h#2',
        'o|L65|1|1|11,5|h', // stale cell: orphan
        'o|L65|1|2|12,5|h', // names a bound member: never one of the program's own; orphan
        'o|L65|1|@19,13~abc~6|19,13|h', // parked (Stage 5)
        'o|L65|1|@19,13~abc|19,13|h', // parked before ~stat was kept
        'v|S-STEP-1|warn|1|3|14,5', // stat rule
        'v|S-STEP-1|warn|1|3|14,5#2',
        'v|O-CODE-1|warn|1|2|12,5', // program rule on a member: its program
        'v|S-STEP-1|warn|1|3|99,5', // stale cell: orphan
        'v|S-PLR-4|warn|1|0|30,12', // the player: positional
        'v|P-EXIT-2|warn|1|-|-,-|xyz', // a board finding: positional
        'v|W-HDR-2|warn|w|-|-,-|q', // world
        'v|E-SPEC|warn|1|3|14,5', // a stat finding stored positionally before vp0-2: by identity
        'v|B-SIZE-1|block|1|1|10,5', // the board size: board only
        'v|B-SIZE-1|block|1|-|-,-|abc#2',
        'v|R-TEST-1|warn|1|2|12,5', // positional naming a stat index: its cell
      ],
      suppressions: ['oop:1:1:L65:k', 'oop:1:2:L65:k', 'oop:1:@19,13~abc~6:L65:k', 'oop:9:1:L65:k'],
    }
    const m = migrateLegacyKeys(meta, w)
    const ids = m.ignoredDiagnostics
    expect(ids[0]).toBe(`o|L65|p${pid}|h`)
    expect(ids[1]).toBe(`o|L65|p${pid}|h#2`)
    for (const k of ids.slice(2, 6)) {
      expect(k).toMatch(/^o\|L65\|p[0-9a-z]+\.[0-9a-z]+\|h$/)
      expect(k).not.toBe(`o|L65|p${pid}|h`)
      expect(isParkedEntry(k, w)).toBe(true)
    }
    // Entries of one legacy parked program share one orphan identity.
    expect(ids[4]?.split('|')[2]).toBe(m.suppressions[2]?.split(':')[1])
    expect(ids[6]).toBe(`v|S-STEP-1|warn|s${tsid}`)
    expect(ids[7]).toBe(`v|S-STEP-1|warn|s${tsid}#2`)
    expect(ids[8]).toBe(`v|O-CODE-1|warn|p${pid}`)
    expect(ids[9]).toMatch(/^v\|S-STEP-1\|warn\|s[0-9a-z]+\.[0-9a-z]+$/)
    expect(ids.slice(10)).toEqual([
      'v|S-PLR-4|warn|1|0|30,12',
      'v|P-EXIT-2|warn|1|-|-,-|xyz',
      'v|W-HDR-2|warn|w|-|-,-|q',
      `v|E-SPEC|warn|s${tsid}`,
      'v|B-SIZE-1|block|1|-|-,-',
      'v|B-SIZE-1|block|1|-|-,-#2',
      'v|R-TEST-1|warn|1|-|12,5',
    ])
    expect(m.suppressions[0]).toBe(`oop:p${pid}:L65:k`)
    expect(m.suppressions.slice(1).every((k) => isParkedEntry(k, w))).toBe(true)
    expect(migrateLegacyKeys(m, w)).toBe(m)
    const plain = createDefaultMeta()
    expect(migrateLegacyKeys(plain, w)).toBe(plain)
  })
})
