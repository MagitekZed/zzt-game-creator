import { describe, expect, it } from 'vitest'
import { findReferences, worldFlagRefs } from './references'
import { boardWith, demoWorld, prog, worldWith } from './testWorld'
import { E } from '../elements'

describe('findReferences on DEMO.ZZT', () => {
  it('board 11 (Objects): names, labels and resolved sends', () => {
    const refs = findReferences(demoWorld(), 11)
    expect([...refs.names.entries()]).toEqual([
      ['SHOOTER', [2]],
      ['STARTHROW', [3]],
      ['MOVER', [4]],
      ['IDLER', [5]],
      ['AN', [6, 7, 8]],
    ])
    expect(refs.objects.find((o) => o.statIndex === 6)).toMatchObject({ name: 'AN', title: 'An Object', element: E.OBJECT, codeOwner: 6 })
    expect(refs.labels.get(2)?.map((l) => l.name)).toEqual(['LOOP'])
    expect(refs.labels.get(6)?.map((l) => l.name)).toEqual(['TOUCH', 'X1', 'X2'])
    const loop = refs.sites.find((s) => s.statIndex === 2)
    expect(loop).toMatchObject({ kind: 'send', word: 'LOOP', target: null, label: 'LOOP', resolved: true })
    expect(loop?.recipients.map((r) => r.statIndex)).toEqual([2])
    const links = refs.sites.filter((s) => s.statIndex === 6 && s.kind === 'hyperlink')
    expect(links.map((s) => [s.label, s.resolved])).toEqual([
      ['x1', true],
      ['x2', true],
    ])
    expect(refs.sites.every((s) => s.resolved)).toBe(true)
  })
  it('board 5 (Creatures): the dummy object', () => {
    const refs = findReferences(demoWorld(), 5)
    expect([...refs.names.keys()]).toEqual(['DUMMY'])
    expect(refs.sites).toEqual([])
  })
  it('board 2 (Items): the scroll is named after the first word of its @ line', () => {
    const refs = findReferences(demoWorld(), 2)
    expect(refs.objects).toEqual([{ statIndex: 2, name: 'THIS', title: 'This is a scroll', element: E.SCROLL, codeOwner: 2 }])
  })
  it('the demo world uses no flags', () => {
    expect(findReferences(demoWorld(), 0).flags.size).toBe(0)
  })
  it('returns empty references for boards without code or out of range', () => {
    const refs = findReferences(demoWorld(), 3)
    expect(refs.objects).toEqual([])
    expect(findReferences(demoWorld(), 99).sites).toEqual([])
  })
})

describe('findReferences on a synthetic board (OopSend / OopIterateStat, 03 §10)', () => {
  const board = boardWith([
    { code: prog('@alice', '#send bob:hi', '#others:wave', '#nobody:x', '#zap bob:hi', '#restore all:hi', '#bind bob', '!BOB:hi;Hi', '!bob:hi;lower', '#if lit then set lamp') },
    { code: prog('@bob', '#end', ':hi', "'hi", ':wave') },
    { code: prog('@bob', '#end', ':wave') },
    { bindIndex: 1 },
  ])
  const world = worldWith([board, boardWith([{ code: prog('#set lit', '#clear lamp') }])], ['PRESET'])
  const refs = findReferences(world, 1)
  const site = (statIndex: number, word: string) => refs.sites.find((s) => s.statIndex === statIndex && s.word === word)

  it('names map to every stat (bound stats share the name)', () => {
    expect([...refs.names.entries()]).toEqual([
      ['ALICE', [1, 4]],
      ['BOB', [2, 3]],
    ])
    expect(refs.objects.find((o) => o.statIndex === 4)?.codeOwner).toBe(1)
  })
  it('resolves targeted sends to every object with the label', () => {
    expect(site(1, 'BOB:HI')?.recipients.map((r) => r.statIndex)).toEqual([2])
    expect(site(1, 'OTHERS:WAVE')?.recipients.map((r) => r.statIndex)).toEqual([2, 3])
    expect(site(1, 'NOBODY:X')).toMatchObject({ kind: 'jump', resolved: false, recipients: [] })
  })
  it('#zap finds active labels, #restore zapped ones, #bind the first named object', () => {
    expect(refs.sites.find((s) => s.statIndex === 1 && s.kind === 'zap')).toMatchObject({ resolved: true })
    expect(refs.sites.find((s) => s.statIndex === 1 && s.kind === 'restore')?.recipients.map((r) => r.statIndex)).toEqual([2])
    expect(refs.sites.find((s) => s.statIndex === 1 && s.kind === 'bind')).toMatchObject({ resolved: true, recipients: [{ statIndex: 2, position: 0 }] })
  })
  it('hyperlink targets are case-sensitive', () => {
    const links = refs.sites.filter((s) => s.statIndex === 1 && s.kind === 'hyperlink')
    expect(links.map((s) => [s.word, s.resolved])).toEqual([
      ['BOB:hi', true],
      ['bob:hi', false],
    ])
  })
  it('a bound stat runs the shared sends as itself', () => {
    expect(refs.sites.filter((s) => s.statIndex === 4).length).toBe(refs.sites.filter((s) => s.statIndex === 1).length)
    expect(site(4, 'OTHERS:WAVE')?.codeOwner).toBe(1)
  })
  it('lists flags across the world with set/clear/test sites and presets', () => {
    expect([...refs.flags.keys()]).toEqual(['LAMP', 'LIT', 'PRESET'])
    expect(refs.flags.get('LIT')).toMatchObject({ set: true, tested: true, cleared: false, preset: false })
    expect(refs.flags.get('LIT')?.sites.map((s) => [s.boardIndex, s.use])).toEqual([
      [1, 'test'],
      [2, 'set'],
    ])
    expect(refs.flags.get('LAMP')).toMatchObject({ set: true, cleared: true })
    expect(refs.flags.get('PRESET')).toMatchObject({ preset: true, set: true, sites: [] })
    expect([...worldFlagRefs(world).keys()]).toEqual(['LAMP', 'LIT', 'PRESET'])
  })
})
