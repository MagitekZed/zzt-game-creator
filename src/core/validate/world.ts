/**
 * World-level rules of docs/research/04-limits-and-quirks.md §12: board
 * count, header fields, world name versus file name, preset flags and the
 * memory budget (04 §3, §8.4).
 */

import { FLAG_CAPACITY, MAX_BOARDS, MAX_FLAG, WORLD_HEADER_SIZE, WORLD_NAME_CAPACITY } from '../model'
import type { ByteString, World } from '../model'
import { KEY_NAMES } from '../model'
import { bytesToBStr } from '../bytes'
import { estimateMemory, worldFileBytes } from './budget'
import { diag, fmtBytes, plural } from './util'
import type { Diagnostic, ResolvedOptions } from './types'
import { STRONG_WARN_FILE_BYTES } from './types'

/** Upper-cases ASCII a–z only, like Turbo Pascal UpCase (ZZT's prompts, OopReadWord). */
export function upcaseAscii(s: string): string {
  return s.replace(/[a-z]/g, (c) => c.toUpperCase())
}

/** Base names that ZZT's "W" list describes specially and whose .HI files they share (ZZT.PAS L130–144; 04 W-NAME-3). */
export const OFFICIAL_WORLD_NAMES: readonly string[] = Object.freeze(['TOWN', 'DEMO', 'CAVES', 'DUNGEONS', 'CITY', 'BEST', 'TOUR'])

/** What ZZT's own file prompt accepts (GAME.PAS SidebarPromptString, PROMPT_ALPHANUM L591–597). */
const PROMPT_NAME = /^[A-Z0-9-]*$/
/** Characters DOS allows in an 8.3 base name (besides bytes 128..255). */
const DOS_NAME_CHARS = /^[A-Z0-9!#$%&'()@^_`{}~\-\x80-\xff]*$/

/** Words OopCheckCondition reads as conditions, so a flag with that name can never be tested (OOP.PAS L449–469; 04 O-FLAG-3). */
export const CONDITION_WORDS: readonly string[] = Object.freeze(['NOT', 'ALLIGNED', 'CONTACT', 'BLOCKED', 'ENERGIZED', 'ANY'])

// TWorldInfo offsets (01 §1.1), relative to the info start (4 for -1 headers, 2 for legacy).
const WI_NAME = 25
const WI_FLAGS = 46
const WI_UNK_PAD = 261
const WI_SIZE = 275

/** The original header bytes the preserve writer would reuse, with the info offset, or undefined (format/world.ts serializeHeader). */
export function preservedHeader(world: World): { raw: Uint8Array; info: number } | undefined {
  const raw = world.rawHeader
  if (raw === undefined || raw.length < WORLD_HEADER_SIZE) return undefined
  const marker = (raw[0] as number) | ((raw[1] as number) << 8)
  const format: World['headerFormat'] = marker === 0xffff ? 'zzt32' : 'legacy'
  if (format !== world.headerFormat) return undefined
  return { raw, info: format === 'legacy' ? 2 : 4 }
}

/**
 * A string[N] field whose raw length byte exceeds N and that the preserve
 * writer would keep (it keeps the original bytes when they decode to the model
 * value; format/pstring.ts patchPString).
 */
function rawStringOverCapacity(raw: Uint8Array, offset: number, capacity: number, value: ByteString): number | undefined {
  const len = raw[offset] as number
  if (len <= capacity) return undefined
  const decoded = bytesToBStr(raw.subarray(offset + 1, offset + 1 + capacity))
  return decoded === value ? len : undefined
}

/**
 * Number of non-zero header bytes that ZZT never reads (TWorldInfo.unkPad and the padding after
 * World.Info) in the preserved header. ZZT's own save writes unkPad back as it loaded it and
 * zero-fills only the padding after World.Info (WorldSave, GAME.PAS L780-788).
 */
export function headerJunkCount(world: World): number {
  const h = preservedHeader(world)
  if (h === undefined) return 0
  let n = 0
  for (let k = h.info + WI_UNK_PAD; k < WORLD_HEADER_SIZE; k++) if ((h.raw[k] as number) !== 0) n++
  return n
}

export function checkWorld(world: World, opts: ResolvedOptions): Diagnostic[] {
  const out: Diagnostic[] = []
  const add = (d: Diagnostic): void => {
    out.push(d)
  }
  const n = world.boards.length
  const info = world.info

  // W-BC-1: `for boardId := 0 to World.BoardCount` with BoardData/BoardLen[0..MAX_BOARD] and no check (GAME.PAS WorldLoad L743).
  if (n === 0) {
    add(
      diag(
        'W-BC-1',
        'block',
        'The world has no boards.',
        'Every ZZT world needs at least board 0, the title screen. With a negative board count ZZT reads no boards at all and then opens stale memory as the title screen (GAME.PAS WorldLoad).',
        {},
      ),
    )
  } else if (n > MAX_BOARDS) {
    add(
      diag(
        'W-BC-1',
        'block',
        `The world has ${n} boards; ZZT holds at most ${MAX_BOARDS}.`,
        `ZZT keeps board pointers in fixed arrays of ${MAX_BOARDS} entries and loads boards without checking the count, so boards past ${MAX_BOARDS - 1} overwrite the board-length table and the header data in memory (GAME.PAS WorldLoad). Delete or merge boards.`,
        {},
      ),
    )
  }

  // W-HDR-1: WorldLoad treats a first int16 >= 0 as the pre-3.2 header layout (GAME.PAS L720–732); WorldSave always writes -1.
  if (world.headerFormat === 'legacy') {
    add(
      diag(
        'W-HDR-1',
        'autofix',
        'The header uses the pre-3.2 layout (no -1 format marker).',
        'ZZT 3.2 still loads this older layout, but writes every world with the -1 marker. Clean export always writes the 3.2 layout; preserve mode keeps the old one until you convert it.',
        {},
        'world-header-zzt32',
      ),
    )
  }

  // W-HDR-2: Play runs BoardChange(World.Info.CurrentBoard) (GAME.PAS GameTitleLoop L1629–1645); BoardOpen's fallback re-uses the same bad value (L222–225).
  if (n > 0 && (info.currentBoard < 0 || info.currentBoard >= n)) {
    add(
      diag(
        'W-HDR-2',
        'block',
        `The starting board is ${info.currentBoard}, but the world has boards 0..${n - 1}.`,
        'When the player presses P, ZZT opens the starting board. For a board that does not exist its fallback picks the same bad number again and reads an unloaded board pointer, so the game starts on garbage or crashes (a negative number is not caught at all).',
        {},
        'world-start-board',
      ),
    )
  } else if (n > 0 && info.currentBoard === 0) {
    const d = diag(
      'W-HDR-2',
      'warn',
      'The game starts on the title screen (starting board 0).',
      'The header\'s starting board is where play begins after P is pressed. With 0 the player starts on the title screen board itself; ZZT\'s own editor sets this to whichever board was open when the world was saved.',
      {},
    )
    if (n > 1) d.fixId = 'world-start-board'
    add(d)
  }

  // W-HDR-3: IsSave makes P reload <Name>.ZZT and makes ZZT's editor refuse the file (GAME.PAS L1636–1638, EDITOR.PAS L620–624).
  if (info.isSave !== 0) {
    add(
      diag(
        'W-HDR-3',
        'autofix',
        `The world is marked as a saved game (IsSave = ${info.isSave}).`,
        'A .ZZT must have IsSave = 0. With it set, ZZT\'s built-in editor refuses to open the file ("Can not edit a saved game!"), and pressing P reloads the world from disk by name before play starts.',
        {},
        'world-is-save-zero',
      ),
    )
  }

  // W-HDR-5: header counters are the starting inventory (GAME.PAS WorldCreate L337–351).
  if (info.health <= 0) {
    add(
      diag(
        'W-HDR-5',
        'warn',
        `Starting health is ${info.health}.`,
        'The header holds the player\'s starting inventory. ElementPlayerTick shows "Game over" as soon as health is 0 or less, so the game ends on the first tick (ELEMENTS.PAS L1340–1350).',
        {},
      ),
    )
  }
  const counters: Array<[string, number, string]> = [
    ['ammo', info.ammo, 'Shooting is blocked only when ammo is exactly 0, so negative ammo lets the player shoot without limit (ELEMENTS.PAS L1362).'],
    ['gems', info.gems, 'Negative counters show as negative numbers in the sidebar, and #take on them always fails.'],
    ['torches', info.torches, 'Negative counters show as negative numbers in the sidebar, and #take on them always fails.'],
    ['score', info.score, 'Negative counters show as negative numbers in the sidebar, and #take on them always fails.'],
  ]
  for (const [name, value, why] of counters) {
    if (value < 0) {
      add(diag('W-HDR-5', 'warn', `Starting ${name} is negative (${value}).`, `The header holds the player's starting inventory. ${why}`, {}))
    }
  }
  const badKeys = info.keys.map((k, i) => ({ k, i })).filter(({ k }) => k !== 0 && k !== 1)
  if (badKeys.length > 0) {
    add(
      diag(
        'W-HDR-5',
        'autofix',
        `Key flags hold values other than 0/1 (${badKeys.map(({ k, i }) => `${KEY_NAMES[i] ?? i} = ${k}`).join(', ')}).`,
        'Keys are boolean bytes; ZZT itself only writes 0 or 1. How Turbo Pascal code treats other values is unverified, so they are written as 1 (held).',
        {},
        'world-keys-boolean',
      ),
    )
  }

  // W-HDR-6: lit torch / energizer time at start (ELEMENTS.PAS ElementPlayerTick L1459–1479).
  if (info.torchTicks !== 0 || info.energizerTicks !== 0) {
    const parts: string[] = []
    if (info.torchTicks !== 0) parts.push(`torch time ${info.torchTicks}`)
    if (info.energizerTicks !== 0) parts.push(`energizer time ${info.energizerTicks}`)
    add(
      diag(
        'W-HDR-6',
        'warn',
        `The game starts with ${parts.join(' and ')}.`,
        'These header counters are the remaining ticks of a lit torch and of an energizer. Non-zero values mean the player starts with a torch already burning or energized; ZZT writes them only into saved games.',
        {},
        'world-ticks-zero',
      ),
    )
  }

  // W-HDR-7: runtime timers (SOUNDS.PAS SoundHasTimeElapsed L156–178; BoardEnter resets BoardTimeSec).
  if (info.boardTimeSec !== 0 || info.boardTimeHsec !== 0) {
    add(
      diag(
        'W-HDR-7',
        'autofix',
        `The time-limit timers are not zero (BoardTimeSec ${info.boardTimeSec}, BoardTimeHsec ${info.boardTimeHsec}).`,
        'These are run-time timers of a game in progress (a wall-clock timestamp and the seconds spent on the current board). A .ZZT should have both at 0.',
        {},
        'world-board-time-zero',
      ),
    )
  }

  // W-HDR-9: WorldSave zero-fills the 512-byte block, then writes World.Info (unk1, unkPad included) as loaded (GAME.PAS L780-788).
  const junk = headerJunkCount(world)
  if (info.unk1 !== 0 || junk > 0) {
    add(
      diag(
        'W-HDR-9',
        'autofix',
        `Unused header bytes are not zero (${info.unk1 !== 0 ? `unk1 = ${info.unk1}` : ''}${info.unk1 !== 0 && junk > 0 ? ', ' : ''}${junk > 0 ? plural(junk, 'padding byte') : ''}).`,
        'ZZT never reads these bytes; its own save writes back unk1 and the unused bytes inside the world settings as it loaded them and zeroes the padding after them (WorldSave). Clean export zeroes them all; preserve mode keeps the original bytes until fixed.',
        {},
        'world-unused-zero',
      ),
    )
  }

  checkName(world, opts, add)
  checkFlags(world, add)

  // W-MEM-1: every board's block stays on the heap, plus the open board's code again and IoTmpBuf (04 §3.5).
  if (n > 0) {
    const est = estimateMemory(world)
    if (est > opts.memoryFreeBytes) {
      add(
        diag(
          'W-MEM-1',
          'warn',
          `Estimated memory need ${fmtBytes(est)} bytes exceeds the target setup's ${fmtBytes(opts.memoryFreeBytes)} free bytes.`,
          'ZZT keeps every board of the world in conventional memory at once, plus a second copy of the current board\'s programs and a 20,000-byte work buffer. When an allocation fails (loading the world, changing boards, duplicating an object, showing a long scroll) ZZT aborts with a runtime error; it has no out-of-memory handler. The estimate excludes text windows. Free memory depends on the DOS setup (04 §3.5).',
          {},
        ),
      )
    }
    const file = worldFileBytes(world)
    if (file > STRONG_WARN_FILE_BYTES) {
      add(
        diag(
          'W-MEM-1',
          'warn',
          `The world file is ${fmtBytes(file)} bytes, above about 420 KB.`,
          'All boards stay in conventional memory while ZZT runs. Measured on real setups, worlds above about 420 KB fail to load or crash on most DOS configurations; under 300 KB runs nearly everywhere (Wiki of ZZT, Memory limits).',
          {},
        ),
      )
    }
  }
  return out
}

function checkName(world: World, opts: ResolvedOptions, add: (d: Diagnostic) => void): void {
  const name = world.info.name
  const h = preservedHeader(world)
  const rawLen = h === undefined ? undefined : rawStringOverCapacity(h.raw, h.info + WI_NAME, WORLD_NAME_CAPACITY, name)
  // A string[20] length byte above 20 makes ZZT read past the field (01 §6.1).
  if (rawLen !== undefined || name.length > WORLD_NAME_CAPACITY) {
    add(
      diag(
        'W-NAME-2',
        'block',
        `The world name field claims ${rawLen ?? name.length} characters; it holds at most ${WORLD_NAME_CAPACITY}.`,
        'Turbo Pascal trusts the length byte, so ZZT would read past the field when it builds the file name to reload (Name + ".ZZT") and when it draws the sidebar.',
        {},
        opts.fileStem !== undefined ? 'world-name-from-file' : 'world-name-field',
      ),
    )
  }
  const reloadExplanation =
    'When ZZT starts with a world (named on the command line or in ZZT.CFG, or the default TOWN) it loads only board 0, and pressing P reloads the whole world from disk by the Name stored in its header. Every later Play after a game has ended reloads by Name too (GAME.PAS GamePlayLoop L1488–1498, L1566; GameTitleLoop L1635–1645). If Name is not the file name, the world fails to start or a different world with that name starts.'
  if (opts.fileStem !== undefined) {
    const stem = upcaseAscii(opts.fileStem)
    if (stem.length === 0 || stem.length > 8 || !DOS_NAME_CHARS.test(stem)) {
      add(
        diag(
          'W-NAME-2',
          'block',
          stem.length === 0
            ? 'The file name is empty.'
            : stem.length > 8
              ? `The file name "${stem}" has ${stem.length} characters; DOS allows 8.`
              : `The file name "${stem}" contains characters DOS does not allow.`,
          `ZZT runs under DOS, whose file names have at most 8 characters before the extension, from A–Z, 0–9 and a few symbols. ${reloadExplanation}`,
          {},
        ),
      )
    } else if (!PROMPT_NAME.test(stem)) {
      add(
        diag(
          'W-NAME-2',
          'warn',
          `The file name "${stem}" uses characters other than A–Z, 0–9 and "-".`,
          'DOS accepts it, but ZZT\'s own file prompts accept only A–Z, 0–9 and "-", so players cannot type this name in ZZT (for example to save over it).',
          {},
        ),
      )
    }
    // The file already has this name (opened from or saved as STEM.ZZT, e.g. the official world itself): only explain it.
    // Choosing an official name is warned about where it is picked (Save As / world-name fields, state/persistence/naming.ts).
    if (OFFICIAL_WORLD_NAMES.includes(stem)) {
      add(officialName(stem, 'info'))
    }
    // Only for a usable file name: rewriting Name to an invalid stem would make an unwritable header (W-NAME-2 blocks it first).
    if (name !== stem && stem.length > 0 && stem.length <= 8 && DOS_NAME_CHARS.test(stem)) {
      add(
        diag(
          'W-NAME-1',
          'autofix',
          `The world's Name is "${name}" but the file is ${stem}.ZZT.`,
          `${reloadExplanation} Saving sets Name to the file name.`,
          {},
          'world-name-from-file',
        ),
      )
    }
    return
  }
  // No file name yet: check Name as the would-be file name.
  if (name === '') {
    add(
      diag(
        'W-NAME-1',
        'warn',
        'The world has no Name.',
        `${reloadExplanation} The Name is set to the file name when you save.`,
        {},
      ),
    )
    return
  }
  const upper = upcaseAscii(name)
  if (upper.length > 8 || !PROMPT_NAME.test(upper)) {
    add(
      diag(
        'W-NAME-2',
        'warn',
        `The world Name "${name}" is not a valid ZZT file name (1–8 characters of A–Z, 0–9, "-").`,
        `${reloadExplanation} Saving replaces Name with the file name.`,
        {},
      ),
    )
  }
  // A world not saved yet whose Name is official: saving it uses that name as the file name (W-NAME-1).
  if (OFFICIAL_WORLD_NAMES.includes(upper)) add(officialName(upper, 'warn'))
}

/**
 * W-NAME-3. ZZT's "W" list replaces these file names with built-in descriptions (ZZT.PAS L130–144; GAME.PAS
 * GameWorldLoad L846–851), and high scores live in Name + '.HI' (EDITOR.PAS HighScoresLoad L943, HighScoresSave
 * L961). The playtest runs a copy named DEFAULT_PLAYTEST_STEM (ZGCTEST), so only a real ZZT install is affected.
 * 'info' once the file has the name (opened from or saved as STEM.ZZT); 'warn' for a world about to be saved under it.
 */
function officialName(stem: string, severity: 'info' | 'warn'): Diagnostic {
  const effect =
    `ZZT's world list ("W") shows the built-in description of the official ${stem} world instead of the file name ${stem}, ` +
    `and in a ZZT install this world keeps its high scores in ${stem}.HI, the official world's high-score file. ` +
    'The in-browser playtest runs a copy named ZGCTEST, so it is not affected.'
  return diag(
    'W-NAME-3',
    severity,
    `${stem} is the name of an official ZZT world.`,
    severity === 'info'
      ? `${effect} That is expected for the official world itself; rename yours if it is a different world.`
      : `Saving uses the world name as the file name (${stem}.ZZT). ${effect} Pick another name unless this is the official world.`,
    {},
  )
}

function checkFlags(world: World, add: (d: Diagnostic) => void): void {
  const flags = world.info.flags
  const h = preservedHeader(world)
  let tooLong = false
  let lower = false
  const seen = new Map<string, number>()
  for (let i = 0; i < MAX_FLAG; i++) {
    const f = flags[i] ?? ''
    const rawLen = h === undefined ? undefined : rawStringOverCapacity(h.raw, h.info + WI_FLAGS + i * (FLAG_CAPACITY + 1), FLAG_CAPACITY, f)
    if (rawLen !== undefined || f.length > FLAG_CAPACITY) tooLong = true
    if (f === '') continue
    if (/[a-z]/.test(f)) lower = true
    const u = upcaseAscii(f)
    const slot = `Preset flag ${i + 1} "${f}"`
    // O-FLAG-2: ZZT-OOP words are A–Z 0–9 : _ and an initial digit reads as an empty word (OOP.PAS OopReadWord L61–79).
    if (!/^[A-Z0-9:_]+$/.test(u)) {
      add(
        diag(
          'O-FLAG-2',
          'warn',
          `${slot} contains characters ZZT-OOP cannot write.`,
          'Flags are compared exactly (OOP.PAS WorldGetFlagPosition). Programs read flag names as ZZT-OOP words (A–Z, 0–9, ":" and "_", upper case), so no #if, #set or #clear can ever name this flag.',
          {},
        ),
      )
    } else if (/^[0-9]/.test(u)) {
      add(
        diag(
          'O-FLAG-2',
          'warn',
          `${slot} starts with a digit.`,
          'A ZZT-OOP word that starts with a digit reads as an empty word (OOP.PAS OopReadWord), so no program can name this flag.',
          {},
        ),
      )
    }
    // O-FLAG-3: #if reads these words as conditions (OOP.PAS OopCheckCondition L449–469).
    if (CONDITION_WORDS.includes(u)) {
      add(
        diag(
          'O-FLAG-3',
          'warn',
          `${slot} is a condition word.`,
          `#if ${u} tests a built-in condition, never a flag, so this flag can only be cleared, not tested.`,
          {},
        ),
      )
    }
    // W-HDR-8 / O-FLAG-4: SECRET locks ZZT's built-in editor (EDITOR.PAS L620–624, L736–749).
    if (u === 'SECRET') {
      add(
        diag(
          'W-HDR-8',
          'info',
          'The SECRET flag is preset: ZZT\'s built-in editor will refuse to open this world.',
          'Loading the world in ZZT\'s editor shows "Can not edit" and replaces it with a blank world; pressing E on the title screen silently starts a blank world. Gameplay is unaffected.',
          {},
        ),
      )
    }
    // WorldGetFlagPosition returns the LAST matching slot and WorldClearFlag clears only that one (OOP.PAS L303–332).
    const prev = seen.get(u)
    if (prev !== undefined) {
      add(
        diag(
          'O-FLAG-2',
          'warn',
          `${slot} repeats preset flag ${prev + 1}.`,
          '#clear removes only one copy of a flag (the last slot), so the other copy keeps the flag set and #if still sees it.',
          {},
        ),
      )
    } else {
      seen.set(u, i)
    }
  }
  if (tooLong) {
    add(
      diag(
        'O-FLAG-2',
        'block',
        `A preset flag is longer than ${FLAG_CAPACITY} characters.`,
        `Each flag slot is a string[${FLAG_CAPACITY}]. ZZT trusts the length byte, so it would read past the slot when comparing flags. The fix cuts the flag to ${FLAG_CAPACITY} characters.`,
        {},
        'flags-truncate',
      ),
    )
  }
  if (lower) {
    add(
      diag(
        'O-FLAG-2',
        'autofix',
        'A preset flag contains lower-case letters.',
        'Flag names are compared exactly, and ZZT-OOP upper-cases every word it reads, so a lower-case flag can never be tested or cleared by a program. The fix upper-cases it.',
        {},
        'flags-upper-case',
      ),
    )
  }
}

/** Info offset helper re-exported for fixes. */
export const WORLD_INFO_LAYOUT = Object.freeze({ name: WI_NAME, flags: WI_FLAGS, unkPad: WI_UNK_PAD, size: WI_SIZE })
