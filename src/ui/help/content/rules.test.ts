/**
 * Catalogue rows of validator rules whose levels or explanations were corrected
 * against the engine source (official-worlds review, 2026-12-06). Each row must
 * say what the validator now does.
 */

import { describe, expect, it } from 'vitest'
import { findRule } from './rules'

const row = (id: string): { level: string; explanation: string } => {
  const r = findRule(id)
  expect(r, id).toBeDefined()
  return { level: r?.level ?? '', explanation: r?.explanation ?? '' }
}

describe('rule catalogue rows follow the validator', () => {
  it('W-NAME-3: the W list shows the description instead of the FILE NAME; a warning only for a world about to be saved so', () => {
    const r = row('W-NAME-3')
    expect(r.level).toBe('warning')
    expect(r.explanation).toMatch(/instead of the file name/)
    expect(r.explanation).toMatch(/\.HI/)
    expect(r.explanation).toMatch(/official world itself, only good to know/)
    expect(r.explanation).toMatch(/playtest .* not affected/)
  })

  it('B-INFO-1: does not claim ZZT’s editor never makes an untitled board (Clear board does)', () => {
    const r = row('B-INFO-1')
    expect(r.level).toBe('warning')
    expect(r.explanation).toMatch(/Clear board/)
    expect(r.explanation).not.toMatch(/never creates/)
  })

  it('B-INFO-6 and S-POS-2: a saved message shows again only through its timer, and only in one situation', () => {
    expect(row('B-INFO-6').level).toBe('tidy')
    expect(row('B-INFO-6').explanation).toMatch(/only if the player arrives after leaving some board in the middle of its message/)
    expect(row('S-POS-2').level).toBe('tidy')
    expect(row('S-POS-2').explanation).toMatch(/harmless/)
  })

  it('S-STACK-1: the stat left behind becomes the restored Under (a creature comes alive)', () => {
    const r = row('S-STACK-1')
    expect(r.level).toBe('warning')
    expect(r.explanation).toMatch(/becomes whatever that tile is/)
    expect(r.explanation).toMatch(/comes alive as that creature/)
  })

  it('P-PASS-4/5: title-screen passages are skipped unless play can reach board 0', () => {
    expect(row('P-PASS-4').level).toBe('warning')
    expect(row('P-PASS-4').explanation).toMatch(/title screen are skipped unless play can reach it/)
    expect(row('P-PASS-5').level).toBe('info')
    expect(row('P-PASS-5').explanation).toMatch(/title-screen passages/)
  })
})
