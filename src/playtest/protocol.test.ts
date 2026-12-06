import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  PLAYTEST_GAME_STATES,
  PLAYTEST_STEM_PATTERN,
  isHostToPageMessage,
  isKeyStroke,
  isPageToHostMessage,
  isUint8Array,
  readWorldName,
  startPayloadProblems,
  type PlaytestStartPayload,
} from './protocol'

const DEMO = new Uint8Array(readFileSync(new URL('../core/__fixtures__/DEMO.ZZT', import.meta.url)))

/** A 512-byte header-only "world" whose Name (offset 29, 05 B.3.3) is `name`. */
function worldNamed(name: string, size = 512): Uint8Array {
  const bytes = new Uint8Array(size)
  bytes[0] = 0xff
  bytes[1] = 0xff
  bytes[29] = name.length
  for (let i = 0; i < name.length; i++) bytes[30 + i] = name.charCodeAt(i)
  return bytes
}

function payload(overrides: Partial<PlaytestStartPayload> = {}): PlaytestStartPayload {
  return {
    worldBytes: worldNamed('ZGCTEST'),
    stem: 'ZGCTEST',
    cfgBytes: new TextEncoder().encode('*ZGCTEST\r\nREGISTERED\r\n'),
    autoPlay: true,
    pDelayMs: 2000,
    ...overrides,
  }
}

describe('isUint8Array', () => {
  it('accepts Uint8Array and rejects other views and arrays', () => {
    expect(isUint8Array(new Uint8Array(2))).toBe(true)
    expect(isUint8Array(new Uint8ClampedArray(2))).toBe(false)
    expect(isUint8Array(new Int8Array(2))).toBe(false)
    expect(isUint8Array([1, 2])).toBe(false)
    expect(isUint8Array(new ArrayBuffer(2))).toBe(false)
    expect(isUint8Array(null)).toBe(false)
  })

  it('accepts Node Buffers (Uint8Array subclass)', () => {
    expect(isUint8Array(Buffer.from([1]))).toBe(true)
  })
})

describe('isKeyStroke', () => {
  it('requires byte codes, not both zero', () => {
    expect(isKeyStroke({ charCode: 112, scanCode: 0x19 })).toBe(true)
    expect(isKeyStroke({ charCode: 0, scanCode: 0x48 })).toBe(true) // arrow: extended key
    expect(isKeyStroke({ charCode: 0, scanCode: 0 })).toBe(false)
    expect(isKeyStroke({ charCode: 256, scanCode: 1 })).toBe(false)
    expect(isKeyStroke({ charCode: 1.5, scanCode: 1 })).toBe(false)
    expect(isKeyStroke({ charCode: -1, scanCode: 1 })).toBe(false)
    expect(isKeyStroke({ charCode: '1', scanCode: 1 })).toBe(false)
    expect(isKeyStroke(null)).toBe(false)
  })
})

describe('isHostToPageMessage', () => {
  it('accepts every well-formed host message', () => {
    expect(isHostToPageMessage({ type: 'zgc:start', ...payload() })).toBe(true)
    expect(isHostToPageMessage({ type: 'zgc:start', ...payload({ volume: 0, blink: -1 }) })).toBe(true)
    expect(isHostToPageMessage({ type: 'zgc:getFile', requestId: 1, name: 'SAVED.SAV' })).toBe(true)
    expect(isHostToPageMessage({ type: 'zgc:listFiles', requestId: 0 })).toBe(true)
    expect(isHostToPageMessage({ type: 'zgc:key', charCode: 112, scanCode: 25 })).toBe(true)
    expect(isHostToPageMessage({ type: 'zgc:key', charCode: 112, scanCode: 25, requestId: 4 })).toBe(true)
    expect(isHostToPageMessage({ type: 'zgc:setVolume', volume: 0.5 })).toBe(true)
    expect(isHostToPageMessage({ type: 'zgc:focus' })).toBe(true)
  })

  it('rejects malformed start messages', () => {
    const bad: Record<string, unknown>[] = [
      { ...payload(), worldBytes: [1, 2, 3] },
      { ...payload(), cfgBytes: 'ZGCTEST' },
      { ...payload(), stem: 'TOOLONGNAME' },
      { ...payload(), stem: 'ZGC.TEST' },
      { ...payload(), stem: '' },
      { ...payload(), autoPlay: 'yes' },
      { ...payload(), pDelayMs: -1 },
      { ...payload(), pDelayMs: Number.NaN },
      { ...payload(), pDelayMs: 60_001 },
      { ...payload(), volume: 1.5 },
      { ...payload(), blink: Number.POSITIVE_INFINITY },
    ]
    for (const p of bad) expect(isHostToPageMessage({ type: 'zgc:start', ...p })).toBe(false)
  })

  it('rejects other malformed messages and page messages', () => {
    expect(isHostToPageMessage({ type: 'zgc:getFile', requestId: 1, name: '' })).toBe(false)
    expect(isHostToPageMessage({ type: 'zgc:getFile', requestId: -1, name: 'A' })).toBe(false)
    expect(isHostToPageMessage({ type: 'zgc:getFile', requestId: 1.5, name: 'A' })).toBe(false)
    expect(isHostToPageMessage({ type: 'zgc:listFiles' })).toBe(false)
    expect(isHostToPageMessage({ type: 'zgc:key', charCode: 0, scanCode: 0 })).toBe(false)
    expect(isHostToPageMessage({ type: 'zgc:key', charCode: 112, scanCode: 25, requestId: 'x' })).toBe(false)
    expect(isHostToPageMessage({ type: 'zgc:setVolume', volume: -0.1 })).toBe(false)
    expect(isHostToPageMessage({ type: 'zgc:ready', canInjectKeys: true, canReadScreen: true })).toBe(false)
    expect(isHostToPageMessage({ type: 'zgc:unknown' })).toBe(false)
    expect(isHostToPageMessage('zzt_tick')).toBe(false) // Zeta's own main-loop message
    expect(isHostToPageMessage(null)).toBe(false)
    expect(isHostToPageMessage(undefined)).toBe(false)
  })
})

describe('isPageToHostMessage', () => {
  it('accepts every well-formed page message', () => {
    expect(isPageToHostMessage({ type: 'zgc:hello' })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:ready', canInjectKeys: true, canReadScreen: false })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:keyDone', requestId: 9 })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:hotkey', action: 'return' })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:hotkey', action: 'restart' })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:started', confirmed: true })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:started', confirmed: false })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:error', message: 'boom' })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:file', requestId: 3, data: new Uint8Array(4) })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:file', requestId: 3, data: null })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:fileList', requestId: 3, names: ['ZZT.EXE'] })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:fileList', requestId: 3, names: [] })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:focus-lost' })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:focus-gained' })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:paused', paused: false, state: 'playing' })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:paused', paused: true, state: 'paused' })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:paused', paused: true, state: 'title' })).toBe(true)
    expect(isPageToHostMessage({ type: 'zgc:paused', paused: true, state: 'busy' })).toBe(true)
  })

  it('zgc:paused carries the game state, and paused is true exactly when it is not play (r3-3)', () => {
    expect(PLAYTEST_GAME_STATES).toEqual(['playing', 'paused', 'title', 'busy'])
    // The bb-4 shape without a state no longer passes: a prompt must not read as play.
    expect(isPageToHostMessage({ type: 'zgc:paused', paused: false })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:paused', paused: true })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:paused', paused: false, state: 'busy' })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:paused', paused: false, state: 'title' })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:paused', paused: true, state: 'playing' })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:paused', paused: 'no', state: 'playing' })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:paused', paused: true, state: 'prompt' })).toBe(false)
  })

  it('rejects malformed page messages and host messages', () => {
    expect(isPageToHostMessage({ type: 'zgc:started' })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:ready' })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:ready', canInjectKeys: 1, canReadScreen: true })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:keyDone' })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:hotkey', action: 'quit' })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:error' })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:file', requestId: 3 })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:file', requestId: 3, data: [1, 2] })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:fileList', requestId: 3, names: [1] })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:fileList', requestId: 'x', names: [] })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:start', ...payload() })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:key', charCode: 1, scanCode: 1 })).toBe(false)
    expect(isPageToHostMessage('zzt_tick')).toBe(false)
    expect(isPageToHostMessage(42)).toBe(false)
  })
})

describe('readWorldName (header Name at offset 29, 05 B.3.3)', () => {
  it('reads the official demo world name', () => {
    expect(readWorldName(DEMO)).toBe('DEMO')
  })

  it('returns null for short files and impossible length bytes', () => {
    expect(readWorldName(new Uint8Array(511))).toBeNull()
    const bad = worldNamed('X')
    bad[29] = 21
    expect(readWorldName(bad)).toBeNull()
  })

  it('reads up to 20 characters, bytes kept as-is', () => {
    expect(readWorldName(worldNamed('ABCDEFGHIJKLMNOPQRST'))).toBe('ABCDEFGHIJKLMNOPQRST')
    const w = worldNamed('A')
    w[30] = 0xe9
    expect(readWorldName(w)).toBe('é')
  })
})

describe('startPayloadProblems', () => {
  it('accepts a payload whose header Name equals the stem', () => {
    expect(startPayloadProblems(payload())).toEqual([])
    expect(startPayloadProblems(payload({ worldBytes: DEMO, stem: 'DEMO' }))).toEqual([])
  })

  it('compares Name and stem ignoring ASCII case only (Zeta VFS ignoreCase "upper")', () => {
    expect(startPayloadProblems(payload({ worldBytes: worldNamed('zgctest') }))).toEqual([])
    expect(startPayloadProblems(payload({ worldBytes: worldNamed('ZGCTEST'), stem: 'zgcTest' }))).toEqual([])
    // U+00DF would upper-case to "SS" with Unicode rules; DOS names do not.
    const sharpS = worldNamed('X')
    sharpS[30] = 0xdf
    expect(startPayloadProblems(payload({ worldBytes: sharpS, stem: 'SS' }))).toHaveLength(1)
  })

  it('rejects a Name that differs from the stem: P reloads by Name (GAME.PAS GameTitleLoop)', () => {
    const problems = startPayloadProblems(payload({ worldBytes: DEMO }))
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(/Name "DEMO" must equal the stem "ZGCTEST"/)
    expect(startPayloadProblems(payload({ worldBytes: worldNamed('') }))).toHaveLength(1)
  })

  it('rejects invalid header Name lengths', () => {
    const w = worldNamed('ZGCTEST')
    w[29] = 30
    expect(startPayloadProblems(payload({ worldBytes: w }))[0]).toMatch(/length byte is 30/)
  })

  it('reports structural problems', () => {
    expect(startPayloadProblems(payload({ worldBytes: new Uint8Array(100) }))[0]).toMatch(/at least 512/)
    expect(startPayloadProblems(payload({ stem: 'ZGC TEST' }))[0]).toMatch(/stem/)
    expect(startPayloadProblems(payload({ stem: 'ABCDEFGHI' }))[0]).toMatch(/stem/)
    expect(startPayloadProblems(payload({ pDelayMs: -5 }))[0]).toMatch(/pDelayMs/)
    expect(startPayloadProblems(payload({ volume: 2 }))[0]).toMatch(/volume/)
    expect(startPayloadProblems(payload({ blink: Number.NaN }))[0]).toMatch(/blink/)
  })
})

describe('PLAYTEST_STEM_PATTERN', () => {
  it('allows 1-8 DOS-safe characters', () => {
    for (const ok of ['ZGCTEST', 'A', '12345678', 'MY_WORLD', 'A-B']) expect(PLAYTEST_STEM_PATTERN.test(ok)).toBe(true)
    for (const bad of ['', '123456789', 'A.B', 'A B', 'ÄBC', 'A/B']) expect(PLAYTEST_STEM_PATTERN.test(bad)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Adversarial checks (verifier)
// ---------------------------------------------------------------------------

function setI16(bytes: Uint8Array, at: number, value: number): void {
  const v = value & 0xffff
  bytes[at] = v & 0xff
  bytes[at + 1] = v >> 8
}

describe('startPayloadProblems: header the reload depends on (GAME.PAS WorldLoad, BoardOpen)', () => {
  it('requires the ZZT 3.2 marker -1, read as a signed int16', () => {
    const old = worldNamed('ZGCTEST')
    setI16(old, 0, 3) // pre-3.2 layout: first int16 is BoardCount, Name would be at offset 27
    expect(startPayloadProblems(payload({ worldBytes: old }))[0]).toMatch(/format marker -1/)
    const newer = worldNamed('ZGCTEST')
    setI16(newer, 0, -2) // "You need a newer version of ZZT!"
    expect(startPayloadProblems(payload({ worldBytes: newer }))[0]).toMatch(/starts with -2/)
  })

  it('requires BoardCount 0..100 (MAX_BOARD), read as a signed int16', () => {
    const w = worldNamed('ZGCTEST')
    setI16(w, 2, 100)
    expect(startPayloadProblems(payload({ worldBytes: w }))).toEqual([])
    setI16(w, 2, 101)
    expect(startPayloadProblems(payload({ worldBytes: w }))[0]).toMatch(/BoardCount is 101/)
    setI16(w, 2, -1)
    expect(startPayloadProblems(payload({ worldBytes: w }))[0]).toMatch(/BoardCount is -1/)
  })

  it('requires CurrentBoard (offset 17) between 0 and BoardCount', () => {
    const w = worldNamed('ZGCTEST')
    setI16(w, 2, 5)
    setI16(w, 17, 5)
    expect(startPayloadProblems(payload({ worldBytes: w }))).toEqual([])
    setI16(w, 17, 6)
    expect(startPayloadProblems(payload({ worldBytes: w }))[0]).toMatch(/CurrentBoard is 6/)
    setI16(w, 17, 0x8000)
    expect(startPayloadProblems(payload({ worldBytes: w }))[0]).toMatch(/CurrentBoard is -32768/)
  })

  it('accepts the official demo world header (BoardCount 15, CurrentBoard 0)', () => {
    expect(DEMO[2]).toBe(15)
    expect(startPayloadProblems(payload({ worldBytes: DEMO, stem: 'demo' }))).toEqual([])
  })

  it('reports the header before the Name, and only once structure is valid', () => {
    const w = worldNamed('OTHER')
    setI16(w, 0, 0)
    const problems = startPayloadProblems(payload({ worldBytes: w }))
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(/marker/)
  })
})

describe('guard boundaries', () => {
  it('accepts the inclusive limits of start fields and rejects just past them', () => {
    const ok = { type: 'zgc:start', ...payload() }
    expect(isHostToPageMessage({ ...ok, pDelayMs: 0 })).toBe(true)
    expect(isHostToPageMessage({ ...ok, pDelayMs: 60_000 })).toBe(true)
    expect(isHostToPageMessage({ ...ok, pDelayMs: 60_001 })).toBe(false)
    expect(isHostToPageMessage({ ...ok, pDelayMs: Number.POSITIVE_INFINITY })).toBe(false)
    expect(isHostToPageMessage({ ...ok, volume: 0 })).toBe(true)
    expect(isHostToPageMessage({ ...ok, volume: 1 })).toBe(true)
    expect(isHostToPageMessage({ ...ok, volume: -0.01 })).toBe(false)
    expect(isHostToPageMessage({ ...ok, blink: -1 })).toBe(true)
    expect(isHostToPageMessage({ ...ok, blink: Number.NEGATIVE_INFINITY })).toBe(false)
    expect(isHostToPageMessage({ ...ok, stem: '12345678' })).toBe(true)
    expect(isHostToPageMessage({ ...ok, worldBytes: new Int8Array(512) })).toBe(false)
    expect(isHostToPageMessage({ ...ok, cfgBytes: new Uint8Array(0) })).toBe(true)
  })

  it('checks key bytes and request ids strictly', () => {
    expect(isKeyStroke({ charCode: 255, scanCode: 0 })).toBe(true)
    expect(isKeyStroke({ charCode: 0, scanCode: 255 })).toBe(true)
    expect(isKeyStroke({ charCode: 1.5, scanCode: 2 })).toBe(false)
    expect(isKeyStroke({ charCode: Number.NaN, scanCode: 2 })).toBe(false)
    expect(isKeyStroke({ charCode: '1', scanCode: 2 })).toBe(false)
    expect(isKeyStroke({ charCode: -1, scanCode: 2 })).toBe(false)
    expect(isHostToPageMessage({ type: 'zgc:key', charCode: 1, scanCode: 2, requestId: 0 })).toBe(true)
    expect(isHostToPageMessage({ type: 'zgc:key', charCode: 1, scanCode: 2, requestId: 1.5 })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:keyDone', requestId: Number.MAX_SAFE_INTEGER + 1 })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:file', requestId: 1, data: new Int8Array(2) })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:file', requestId: 1 })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:fileList', requestId: 1, names: ['A', 2] })).toBe(false)
    expect(isPageToHostMessage({ type: 'zgc:hotkey', action: 'quit' })).toBe(false)
  })
})
