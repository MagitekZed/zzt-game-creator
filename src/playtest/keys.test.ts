import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  DEBUG_PROMPT_WIDTH,
  KEYS,
  SCAN,
  ZZT_DEBUG_COMMANDS,
  ZZT_KEY_HELP,
  debugCommandKeys,
  keyStrokeForChar,
  keyStrokesForText,
  zetaKeyStroke,
  zetaScanCode,
} from './keys'
import { isKeyStroke } from './protocol'

describe("Zeta keymap port (zeta.min.js 1.2.0 keymap; 05 B.4.1)", () => {
  it('matches the codes the proven boot sequence uses: K, C, Enter (skip_kc) and P', () => {
    // skip_kc: _zzt_key(107,37), _zzt_key(99,46), _zzt_key(13,28)
    expect(zetaKeyStroke('k')).toEqual({ charCode: 107, scanCode: 37 })
    expect(zetaKeyStroke('c')).toEqual({ charCode: 99, scanCode: 46 })
    expect(zetaKeyStroke('Enter')).toEqual({ charCode: 13, scanCode: 28 })
    // "qwertyuiop" start at 16, so p = 25 = 0x19
    expect(zetaKeyStroke('p')).toEqual({ charCode: 112, scanCode: 0x19 })
    expect(KEYS.P).toEqual({ charCode: 112, scanCode: 0x19 })
  })

  it('agrees with the keymap table embedded in the vendored zeta.min.js', () => {
    const src = readFileSync(new URL('../../public/playtest/zeta/zeta.min.js', import.meta.url), 'utf8')
    expect(src).toContain(
      'ArrowUp:72,ArrowLeft:75,ArrowRight:77,ArrowDown:80,Home:71,End:79,Insert:82,Delete:83,PageUp:73,PageDown:81,Enter:28,Escape:1,Backspace:14,Tab:15',
    )
    expect(src).toContain('d("1234567890",2),d("QWERTYUIOP{}",16),d("qwertyuiop[]",16)')
    expect(src).toContain('d("zxcvbnm,./",44),d("ZXCVBNM<>?",44)')
    expect(src).toContain('g={8:8,9:9,13:13,27:27}')
    expect(src).toContain('n>=70&&n<=83&&(i=0)')
  })

  it('maps rows of letters and digits', () => {
    expect(zetaScanCode('1')).toBe(2)
    expect(zetaScanCode('0')).toBe(11)
    expect(zetaScanCode('q')).toBe(16)
    expect(zetaScanCode('Q')).toBe(16)
    expect(zetaScanCode('a')).toBe(30)
    expect(zetaScanCode('z')).toBe(44)
    expect(zetaScanCode('?')).toBe(53)
    expect(zetaScanCode('|')).toBe(43)
    expect(zetaScanCode(' ')).toBe(57)
    expect(zetaScanCode('F1')).toBe(59)
    expect(zetaScanCode('F10')).toBe(68)
    expect(zetaScanCode('!')).toBe(0) // shifted digits have no entry in Zeta's map
  })

  it('sends charCode 0 for cursor keys (extended keys, scan 70..83)', () => {
    expect(zetaKeyStroke('ArrowUp')).toEqual({ charCode: 0, scanCode: 72 })
    expect(zetaKeyStroke('ArrowLeft')).toEqual({ charCode: 0, scanCode: 75 })
    expect(zetaKeyStroke('ArrowRight')).toEqual({ charCode: 0, scanCode: 77 })
    expect(zetaKeyStroke('ArrowDown')).toEqual({ charCode: 0, scanCode: 80 })
    expect(zetaKeyStroke('Delete')).toEqual({ charCode: 0, scanCode: 83 })
  })

  it('uses the keyCode table for named keys and returns null for unknown ones', () => {
    expect(zetaKeyStroke('Escape')).toEqual({ charCode: 27, scanCode: 1 })
    expect(zetaKeyStroke('Backspace')).toEqual({ charCode: 8, scanCode: 14 })
    expect(zetaKeyStroke('Tab')).toEqual({ charCode: 9, scanCode: 15 })
    expect(zetaKeyStroke('F11')).toBeNull()
    expect(zetaKeyStroke('Shift')).toBeNull()
    expect(zetaKeyStroke('é')).toBeNull()
  })

  it('keeps SCAN and KEYS consistent with the keymap', () => {
    const named: Record<keyof typeof SCAN, string> = {
      ESC: 'Escape',
      BACKSPACE: 'Backspace',
      TAB: 'Tab',
      Q: 'q',
      W: 'w',
      E: 'e',
      R: 'r',
      T: 't',
      Y: 'y',
      P: 'p',
      ENTER: 'Enter',
      A: 'a',
      S: 's',
      F: 'f',
      H: 'h',
      K: 'k',
      PIPE: '|',
      C: 'c',
      B: 'b',
      N: 'n',
      QUESTION: '?',
      SPACE: ' ',
      UP: 'ArrowUp',
      LEFT: 'ArrowLeft',
      RIGHT: 'ArrowRight',
      DOWN: 'ArrowDown',
    }
    for (const [name, key] of Object.entries(named)) {
      expect(SCAN[name as keyof typeof SCAN], name).toBe(zetaScanCode(key))
    }
    const keyNames: Record<keyof typeof KEYS, string> = {
      P: 'p',
      Y: 'y',
      N: 'n',
      Q: 'q',
      W: 'w',
      R: 'r',
      A: 'a',
      S: 's',
      H: 'h',
      T: 't',
      B: 'b',
      F: 'f',
      ESC: 'Escape',
      ENTER: 'Enter',
      BACKSPACE: 'Backspace',
      SPACE: ' ',
      QUESTION: '?',
      PIPE: '|',
      UP: 'ArrowUp',
      DOWN: 'ArrowDown',
      LEFT: 'ArrowLeft',
      RIGHT: 'ArrowRight',
    }
    for (const [name, key] of Object.entries(keyNames)) {
      expect(KEYS[name as keyof typeof KEYS], name).toEqual(zetaKeyStroke(key))
    }
  })
})

describe('typing text', () => {
  it('maps printable ASCII, unknown punctuation gets scan 0 like Zeta', () => {
    expect(keyStrokeForChar('H')).toEqual({ charCode: 72, scanCode: 35 })
    expect(keyStrokeForChar('+')).toEqual({ charCode: 43, scanCode: 13 })
    expect(keyStrokeForChar('-')).toEqual({ charCode: 45, scanCode: 12 })
    expect(keyStrokeForChar('!')).toEqual({ charCode: 33, scanCode: 0 })
    expect(keyStrokeForChar('\n')).toBeNull()
    expect(keyStrokeForChar('ab')).toBeNull()
  })

  it('throws for untypable characters', () => {
    expect(keyStrokesForText('OK')).toHaveLength(2)
    expect(() => keyStrokesForText('café')).toThrow(RangeError)
  })
})

describe('debugCommandKeys (GAME.PAS GameDebugPrompt, ELEMENTS.PAS ElementPlayerTick "?")', () => {
  it('opens the prompt with "?", types the command and presses Enter', () => {
    const keys = debugCommandKeys('HEALTH')
    expect(keys[0]).toEqual(KEYS.QUESTION)
    expect(keys.slice(1, -1).map((k) => String.fromCharCode(k.charCode)).join('')).toBe('HEALTH')
    expect(keys[keys.length - 1]).toEqual(KEYS.ENTER)
    expect(keys.every(isKeyStroke)).toBe(true)
  })

  it('accepts the 11-character prompt width and rejects longer commands', () => {
    expect(DEBUG_PROMPT_WIDTH).toBe(11)
    expect(debugCommandKeys('+ABCDEFGHIJ')).toHaveLength(13)
    expect(() => debugCommandKeys('+ABCDEFGHIJK')).toThrow(RangeError)
    expect(() => debugCommandKeys('')).toThrow(RangeError)
  })
})

describe('cheat-sheet tables', () => {
  it('lists exactly the commands GameDebugPrompt understands', () => {
    // GAME.PAS GameDebugPrompt: HEALTH AMMO KEYS TORCHES TIME GEMS DARK ZAP, plus +/- flags and DEBUG.
    const commands = ZZT_DEBUG_COMMANDS.map((c) => c.command)
    for (const c of ['HEALTH', 'AMMO', 'KEYS', 'TORCHES', 'TIME', 'GEMS', 'DARK', '-DARK', 'ZAP', '+DEBUG', '-DEBUG']) {
      expect(commands).toContain(c)
    }
    expect(new Set(commands).size).toBe(commands.length)
    for (const c of ZZT_DEBUG_COMMANDS) {
      expect(c.command.length).toBeLessThanOrEqual(DEBUG_PROMPT_WIDTH)
      expect(c.source).toMatch(/GameDebugPrompt/)
      expect(() => debugCommandKeys(c.command)).not.toThrow()
    }
  })

  it('cites a Pascal routine for every key and has valid strokes', () => {
    for (const k of ZZT_KEY_HELP) {
      expect(k.source).toMatch(/\.PAS/)
      if (k.stroke !== undefined) expect(isKeyStroke(k.stroke)).toBe(true)
    }
    const labels = ZZT_KEY_HELP.map((k) => `${k.context}:${k.keys}`)
    expect(new Set(labels).size).toBe(labels.length)
  })

  it('has the title, paused, play and prompt keys from the engine', () => {
    const keysIn = (context: string): string[] => ZZT_KEY_HELP.filter((k) => k.context === context).map((k) => k.keys)
    // ElementMonitorTick reacts to Esc A E H N P Q R S W | (N has no handler).
    expect(keysIn('title')).toEqual(['P', 'W', 'R', 'S', 'A', 'H', 'E', '|', 'Q / Esc'])
    // GamePlayLoop paused branch: Esc and directions only.
    expect(keysIn('paused')).toEqual(['Arrows (or 8 4 6 2)', 'Esc'])
    // ElementPlayerTick: T Esc/Q S P B H F ? plus moving and shooting.
    expect(keysIn('play')).toEqual([
      'Arrows (or 8 4 6 2)',
      'Shift + Arrows',
      'Space',
      'T',
      'B',
      'H',
      'F',
      'S',
      'P',
      'Q / Esc',
      '?',
    ])
    expect(keysIn('prompt')).toEqual(['Y', 'N / Esc'])
  })

  it('uses Esc (which also works while paused) for "End this game?" during play', () => {
    const end = ZZT_KEY_HELP.find((k) => k.context === 'play' && k.keys === 'Q / Esc')
    expect(end?.stroke).toEqual(KEYS.ESC)
  })
})
