/**
 * World header edits (01 §3.3-§3.5; 04 W-NAME, W-HDR-2, O-FLAG).
 */

import { describe, expect, it } from 'vitest'
import type { World } from '../model'
import { createBoard, createWorld } from '../create'
import { setFlags, setStartBoard, setWorldName } from './world'

function threeBoards(): World {
  const w = createWorld()
  return { ...w, boards: [...w.boards, createBoard('A'), createBoard('B')] }
}

describe('setWorldName (W-NAME: the file stem ZZT reloads by)', () => {
  it('upper-cases and accepts 1..8 characters of A-Z 0-9 -', () => {
    const r = setWorldName(createWorld(), 'my-wld2')
    expect(r.ok && r.world.info.name).toBe('MY-WLD2')
  })

  it('rejects empty, long and DOS-unfriendly names', () => {
    for (const name of ['', 'TOOLONGNM', 'MY WORLD', 'A_B', 'CAFÉ', 'A.ZZT']) {
      const r = setWorldName(createWorld(), name)
      expect(r.ok).toBe(false)
    }
  })

  it('warns about official world names', () => {
    const r = setWorldName(createWorld(), 'town')
    expect(r.ok && r.warnings.length).toBe(1)
  })
})

describe('setStartBoard (W-HDR-2)', () => {
  it('accepts existing boards, warns for the title screen, rejects others', () => {
    const r = setStartBoard(threeBoards(), 2)
    expect(r.ok && r.world.info.currentBoard).toBe(2)
    const t = setStartBoard(threeBoards(), 0)
    expect(t.ok && t.warnings).toEqual(['Play will start on the title screen (board 0).'])
    expect(setStartBoard(threeBoards(), 3).ok).toBe(false)
    expect(setStartBoard(threeBoards(), -1).ok).toBe(false)
  })
})

describe('setFlags (01 §3.5, O-FLAG-2)', () => {
  it('upper-cases, keeps slot order and pads to 10 slots', () => {
    const r = setFlags(createWorld(), ['door_open', '', 'KEY:1'])
    expect(r.ok && r.world.info.flags).toEqual(['DOOR_OPEN', '', 'KEY:1', '', '', '', '', '', '', ''])
  })

  it('rejects flags ZZT-OOP could never name, duplicates, and more than 10', () => {
    const bad = setFlags(createWorld(), ['9LIVES', 'TWENTY_ONE_CHARACTERS', 'HAS SPACE', 'OK', 'ok'])
    expect(bad.ok).toBe(false)
    expect(!bad.ok && bad.errors).toHaveLength(4)
    expect(setFlags(createWorld(), Array.from({ length: 11 }, (_, i) => `F${i}`)).ok).toBe(false)
  })

  it('warns about condition words and SECRET', () => {
    const r = setFlags(createWorld(), ['ALLIGNED', 'SECRET'])
    expect(r.ok && r.warnings).toHaveLength(2)
  })
})
