/**
 * Board-level rules of docs/research/04-limits-and-quirks.md §12 (entry
 * point checkBoard): board block integrity, size, RLE, board settings, stat
 * count, element IDs, special elements, keys/doors, stat-less statted tiles,
 * the title screen and darkness. Stat rules live in stats.ts, code-byte rules
 * in code.ts, passages and exits in links.ts. ZZT-OOP language lint lives in
 * core/oop.
 *
 * Each check cites the Pascal routine (Reconstruction of ZZT, commit ef32f44)
 * or the 04 section it implements.
 */

import {
  BOARD_INFO_SIZE,
  BOARD_MESSAGE_CAPACITY,
  BOARD_TILES,
  BOARD_TITLE_CAPACITY,
  BOARD_WIDTH,
  MAX_BOARD_BYTES,
  MAX_STAT,
  inBoard,
  tileIndex,
} from '../model'
import type { Board, Stat } from '../model'
import { E, keyColorIndex, doorColorIndex } from '../elements'
import { bytesEqual, bytesToBStr } from '../bytes'
import { decodeRle } from '../format'
import { checkCode } from './code'
import { checkExits, checkPassages } from './links'
import { checkCentipedes, checkPlayer, checkStatPosition, checkUnder } from './stats'
import type { BoardCheckContext, Diagnostic, DiagnosticLocation, FixId, ResolvedOptions, Severity } from './types'
import {
  INT16_MAX,
  at,
  cleanBoardSize,
  diag,
  elementLabel,
  elementUsesStatSafe,
  fmtBytes,
  hex2,
  missingStatEffect,
  plural,
  statGrid,
  statHasPointerJunk,
  statlessSeverity,
  STATS_MINUS_ONE,
} from './util'
import type { AddDiagnostic as Add } from './util'

/** TBoardInfo offsets (01 §1.1): Message string[58] at +7, unkPad at +70..+85. */
const BI_MESSAGE = 7
const BI_UNK_PAD = 70

export function checkBoard(ctx: BoardCheckContext): Diagnostic[] {
  const { world, index: bi, opts } = ctx
  const board = world.boards[bi]
  if (board === undefined) throw new RangeError(`board ${bi} does not exist (the world has boards 0..${world.boards.length - 1})`)
  const out: Diagnostic[] = []
  const add = (
    rule: string,
    severity: Severity,
    message: string,
    explanation: string,
    location: Omit<DiagnosticLocation, 'board'> = {},
    fixId?: FixId,
  ): void => {
    out.push(diag(rule, severity, message, explanation, { board: bi, ...location }, fixId))
  }
  const expertSeverity: Severity = opts.expert ? 'warn' : 'block'

  // W-BC-3: an undecodable block is written back verbatim; ZZT's BoardOpen has no end check and reads past it (GAME.PAS BoardOpen L230–264).
  if (board.parseError !== undefined) {
    add(
      'W-BC-3',
      'block',
      `Board ${bi} is damaged: ${board.parseError}`,
      'ZZT reads a board without checking where its data ends, so a board cut short makes it read past the end into other memory and load garbage tiles and stats (or crash). The editor keeps such a board read-only and byte for byte. The fix replaces it with what could be decoded (the missing part becomes empty).',
      {},
      'board-use-decoded',
    )
    const size = cleanBoardSize(board)
    if (size > MAX_BOARD_BYTES) {
      add('B-SIZE-1', 'block', `Board ${bi} is ${fmtBytes(size)} bytes; ZZT's limit is ${fmtBytes(MAX_BOARD_BYTES)}.`, SIZE_EXPLANATION)
    }
    return out
  }

  const n = board.stats.length
  const grid = statGrid(board)
  const tileOf = (x: number, y: number): number => board.elements[tileIndex(x, y)] as number

  checkSize(board, opts, add)
  checkInfo(board, bi, add)

  // S-CNT: GAME.PAS BoardOpen `for ix := 0 to Board.StatCount`; Stats[0..MAX_STAT+1]; AddStat `if Board.StatCount < MAX_STAT`.
  if (n === 0) {
    add(
      'S-CNT-1',
      'block',
      'The board has no stats, not even the player (StatCount -1).',
      'ZZT loads no stat for this board, so stat 0 (the player) keeps the stale record of the previously loaded board: its position, pointers and all. Movement, the camera and every creature use that garbage position.',
    )
  } else if (n > MAX_STAT + 2) {
    add(
      'S-CNT-2',
      'block',
      `The board has ${n} stats; ZZT's stat array holds ${MAX_STAT + 2}.`,
      'Loading this board writes the extra stats past the end of Board.Stats, over the board settings and whatever follows in memory (GAMEVARS.PAS TBoard).',
    )
  } else if (n === MAX_STAT + 2) {
    add(
      'S-CNT-3',
      expertSeverity,
      `The board has ${n} stats; ZZT itself never creates more than ${MAX_STAT + 1}.`,
      'The extra stat fits in memory, but every AddStat on this board fails. Firing a bullet, any message and spreading slime then overwrite fields of the last stat (for example turning the last object into a locked object walking in the bullet\'s direction), and #put of statted kinds erases tiles instead (04 §5.1).',
    )
  } else if (n - 1 >= opts.statCountWarn) {
    add(
      'S-CNT-4',
      'warn',
      `The board uses ${n - 1} of ${MAX_STAT} stats (plus the player).`,
      `During play ZZT needs free stat slots: one for every bullet and star in flight, one for any message on screen, and one for every duplicated creature, spreading slime or #put creature. At ${MAX_STAT} stats AddStat silently fails and shots and messages overwrite fields of the last stat instead (04 §5.1). Leave headroom.`,
    )
  }

  checkTiles(board, grid.lowest, expertSeverity, add)

  // --- stats -----------------------------------------------------------------
  let pointerJunk = 0
  board.stats.forEach((s, i) => {
    if (statHasPointerJunk(s) && i > 0) pointerJunk++
    const loc = { stat: i, x: s.x, y: s.y }
    if (i === 0) {
      checkPlayer(bi, s, tileOf, expertSeverity, add)
    } else {
      checkStatPosition(board, s, i, grid, tileOf, expertSeverity, add)
    }
    checkUnder(s, i, grid.count, expertSeverity, add)
    // S-CODE-2: BoardOpen `Data := Board.Stats[-DataLen].Data` with no range check (GAME.PAS L261–263; 01 §4.8).
    if (s.bindIndex > 0 && s.bindIndex >= i) {
      add(
        'S-CODE-2',
        'block',
        i === 0
          ? `The player's stat is bound to stat ${s.bindIndex} (#bind).`
          : `Stat ${i} is bound to stat ${s.bindIndex}${s.bindIndex === i ? ', itself' : s.bindIndex >= n ? ', which does not exist' : ', which comes later'}.`,
        s.bindIndex === i
          ? 'A bound stat shares the code of an earlier stat (DataLen = -k). Bound to itself, it keeps a junk pointer and a negative length: it runs no code, and when it is removed ZZT frees a bogus 65 KB block, corrupting memory.'
          : 'A bound stat shares the code of an earlier stat (DataLen = -k). ZZT resolves binds while loading stats in order, so a later stat\'s slot still holds the previous board\'s pointer: the stat runs garbage code, and freeing it later corrupts memory. The fix gives it no code.',
        loc,
        'stat-unbind',
      )
    }
  })

  // S-CODE-5: ZZT writes live heap pointers into Data; junk could equal a later stat's buffer in BoardClose's bind detection (01 §4.7).
  if (pointerJunk > 0) {
    add(
      'S-CODE-5',
      'autofix',
      `${plural(pointerJunk, 'stat')} on this board ${pointerJunk === 1 ? 'carries' : 'carry'} leftover memory pointers.`,
      'ZZT saves the memory address of each program in the stat record. Nothing reads it, but for a stat without code ZZT keeps it as a pointer, and BoardClose compares these pointers to detect #bind, so a stale value could in principle capture another stat\'s code. Clean export writes zeros; preserve mode keeps the original bytes until fixed.',
      {},
      'board-stat-pointers-zero',
    )
  }

  checkCentipedes(board, add)
  checkCode(board, add)
  checkPassages(ctx, board, add)
  checkExits(ctx, board, add)

  // R-TITLE-3: every stat on board 0 ticks while the title screen is shown (GAME.PAS GamePlayLoop L1570–1577).
  if (bi === 0) {
    const active = board.stats.filter((s, i) => i > 0 && s.cycle !== 0 && inBoard(s.x, s.y)).length
    if (active > 0) {
      add(
        'R-TITLE-3',
        'info',
        `${plural(active, 'stat')} on the title screen run while the title is shown.`,
        'ZZT ticks every stat on board 0 while the title screen waits for a key: objects run their programs (and can set flags that persist into the game), creatures move and duplicators duplicate.',
      )
    }
  }
  // R-DARK-2 (heuristic): a dark board with no torch anywhere in the world and none in the starting inventory.
  if (bi !== 0 && board.info.isDark !== 0) {
    const t = ctx.torchContext()
    if (t.startTorches <= 0 && !t.anySource) {
      add(
        'R-DARK-2',
        'warn',
        'The board is dark, but the world has no torches.',
        'On a dark board only the player, torches and passages are visible until a torch is lit (GAME.PAS BoardDrawTile). The player starts with no torches and no board has a torch to pick up or a program that mentions one.',
      )
    }
  }
  return out
}

const SIZE_EXPLANATION =
  'ZZT copies a board into a fixed 20,000-byte buffer (IoTmpBuf) every time it leaves or saves the board, with no size check (GAME.PAS BoardClose). The board still loads, but the first board change or save writes past the buffer and corrupts other boards in memory, usually crashing the game. Only code can make a board this large.'

function checkSize(board: Board, opts: ResolvedOptions, add: Add): void {
  const size = cleanBoardSize(board)
  if (size > MAX_BOARD_BYTES) {
    // B-SIZE-1: TIoTmpBuf = array[0..19999] (GAMEVARS.PAS L149); BoardClose has no bounds check.
    let biggest = -1
    board.stats.forEach((s, i) => {
      if (s.bindIndex <= 0 && s.code.length > 0 && (biggest < 0 || s.code.length > (board.stats[biggest] as Stat).code.length)) biggest = i
    })
    const big = biggest >= 0 ? (board.stats[biggest] as Stat) : undefined
    add(
      'B-SIZE-1',
      'block',
      `The board is ${fmtBytes(size)} bytes; ZZT's limit is ${fmtBytes(MAX_BOARD_BYTES)}.`,
      SIZE_EXPLANATION + (big ? ` The largest program here is stat ${biggest} at ${at(big.x, big.y)} (${fmtBytes(big.code.length)} bytes).` : ''),
      big ? { stat: biggest, x: big.x, y: big.y } : {},
    )
  } else if (size > opts.boardSizeWarnBytes) {
    // B-SIZE-2: run-time growth (AddStat L911–914, ElementDuplicatorTick, bombs, messages).
    add(
      'B-SIZE-2',
      'warn',
      `The board is ${fmtBytes(size)} of ${fmtBytes(MAX_BOARD_BYTES)} bytes.`,
      'Boards grow during play: every bullet, star, message or duplicated creature adds 33 bytes, a duplicated object also copies its whole program, and tiles changed by bombs or animations add 3 bytes per run. If play pushes the board past 20,000 bytes, ZZT corrupts memory the next time the player leaves it or saves.',
    )
  }
  // B-SIZE-2 (second part): a duplicator copying a stat with code (ELEMENTS.PAS ElementDuplicatorTick L981–988 → AddStat copies Data).
  board.stats.forEach((s, i) => {
    if (i === 0 || !inBoard(s.x, s.y) || board.elements[tileIndex(s.x, s.y)] !== E.DUPLICATOR) return
    const sx = s.x + s.stepX
    const sy = s.y + s.stepY
    if (!inBoard(sx, sy) || (s.stepX === 0 && s.stepY === 0)) return
    const src = statGrid(board).lowest[tileIndex(sx, sy)] as number
    if (src <= 0) return
    const code = codeLength(board, src)
    if (code === 0) return
    add(
      'B-SIZE-2',
      'warn',
      `The duplicator at ${at(s.x, s.y)} copies a stat with ${fmtBytes(code)} bytes of code.`,
      `ZZT's duplicator gives every copy its own copy of the program (AddStat), and the board saves each copy separately. Every duplication adds ${fmtBytes(33 + code)} bytes to this board, which can quickly pass the 20,000-byte limit and corrupt memory.`,
      { stat: i, x: s.x, y: s.y },
    )
  })
}

/** Length of the code stat `i` runs (resolving binds; 0 for invalid binds). */
function codeLength(board: Board, i: number): number {
  let j = i
  for (let guard = 0; guard <= board.stats.length; guard++) {
    const s = board.stats[j]
    if (s === undefined) return 0
    if (s.bindIndex <= 0) return s.code.length
    if (s.bindIndex >= j) return 0
    j = s.bindIndex
  }
  return 0
}

function rawStringTooLong(raw: Uint8Array | undefined, offset: number, capacity: number, value: string): number | undefined {
  if (raw === undefined || raw.length < offset + 1 + capacity) return undefined
  const len = raw[offset] as number
  if (len <= capacity) return undefined
  return bytesToBStr(raw.subarray(offset + 1, offset + 1 + capacity)) === value ? len : undefined
}

function checkInfo(board: Board, bi: number, add: Add): void {
  const info = board.info
  const raw = board.raw

  // B-INFO-1: TBoard.Name is string[50]; ZZT's editor accepts 34 characters, KevEdit 42 (04 §4.4).
  const titleRawLen = rawStringTooLong(raw?.title, 0, BOARD_TITLE_CAPACITY, board.title)
  if (titleRawLen !== undefined || board.title.length > BOARD_TITLE_CAPACITY) {
    add(
      'B-INFO-1',
      'block',
      `The board title is ${titleRawLen ?? board.title.length} characters long; the field holds ${BOARD_TITLE_CAPACITY}.`,
      'Turbo Pascal trusts the length byte, so ZZT would read past the 50-character field whenever it shows the title (board lists, passages in its editor). The fix cuts it to 50 characters.',
      {},
      'board-title-truncate',
    )
  } else if (board.title.length > 42) {
    add(
      'B-INFO-1',
      'warn',
      `The board title has ${board.title.length} characters; editors show at most 42.`,
      'The title is only shown in editors\' board lists, never during play. ZZT\'s own editor lets you type 34 characters and KevEdit 42; longer titles display poorly there.',
    )
  } else if (board.title === '') {
    add(
      'B-INFO-1',
      'warn',
      'The board has no title.',
      'Titles are never shown in play, only in board lists (passage and exit destinations, the board switcher), here and in ZZT\'s own editor, whose board lists show an untitled board as a blank line. ZZT\'s editor insists on a title only for a new board: its Clear board command leaves the board untitled (EDITOR.PAS L762–767 → GAME.PAS BoardCreate L282), and so does an empty answer to its "New title for board" prompt (EDITOR.PAS L301–303).',
    )
  }

  // B-INFO-3/5: booleans; ZZT writes only 0/1 (01 §6.1, §6.2).
  if ((info.isDark !== 0 && info.isDark !== 1) || (info.reenterWhenZapped !== 0 && info.reenterWhenZapped !== 1)) {
    add(
      'B-INFO-3',
      'autofix',
      `Board flags hold values other than 0/1 (dark ${info.isDark}, re-enter when zapped ${info.reenterWhenZapped}).`,
      'These are boolean bytes; ZZT only ever writes 0 or 1, and how its code treats other values is unverified. The fix writes 1 for any non-zero value.',
      {},
      'board-booleans',
    )
  }
  // B-INFO-3 / R-TITLE-2: BoardDrawTile darkens board 0 too (GAME.PAS L371–376).
  if (bi === 0 && info.isDark !== 0) {
    add(
      'B-INFO-3',
      'warn',
      'The title screen is dark.',
      'On a dark board ZZT shows only the player, torches, passages and a lit torch\'s circle; everything else is drawn as ░ blocks. The title screen has no player to carry a torch, so it shows almost entirely dark.',
    )
  }

  // B-INFO-6: Message is string[58], shown only by a message-timer stat (ELEMENTS.PAS ElementMessageTimerTick L62–78).
  const msgRawLen = rawStringTooLong(raw?.info, BI_MESSAGE, BOARD_MESSAGE_CAPACITY, info.message)
  if (msgRawLen !== undefined || info.message.length > BOARD_MESSAGE_CAPACITY) {
    add(
      'B-INFO-6',
      'block',
      `The board message is ${msgRawLen ?? info.message.length} characters long; the field holds ${BOARD_MESSAGE_CAPACITY}.`,
      'ZZT trusts the length byte and would read past the field when it shows the message. The message is run-time state anyway; the fix clears it.',
      {},
      'board-message-clear',
    )
  } else if (info.message !== '') {
    // When the stored message actually shows: a saved timer (S-POS-2) ticks by the element in tile (0,0), which BoardOpen
    // never reloads (GAME.PAS L216–268), so only if a timer left there by another board's message is still in place.
    const hasTimer = board.stats.some((s, i) => i > 0 && s.x === 0 && s.y === 0)
    add(
      'B-INFO-6',
      'autofix',
      'The board has a leftover flashing message.',
      hasTimer
        ? 'This is the text of a message that was on screen when the board was saved, together with its message-timer stat at (0,0). ' +
            'That timer shows the text again only if tile (0,0), which loading a board never resets, still holds a message timer when the player arrives: ' +
            'that happens after leaving a board while its message was flashing (ElementMessageTimerTick; GAME.PAS DisplayMessage, BoardOpen). ' +
            'Then the text flashes for the timer\'s remaining time; otherwise the timer stays inert and the next message replaces both. ' +
            (bi === 0 ? 'On the title screen ZZT removes the timer before it ever ticks (GamePlayLoop L1503–1506). ' : '') +
            'World files should leave it empty.'
        : 'This is the text of a message that was on screen when the board was saved. Only a message-timer stat at (0,0) displays it ' +
            '(ElementMessageTimerTick), and this board has none, so ZZT never shows it; the next message replaces it. World files should leave it empty.',
      {},
      'board-message-clear',
    )
  }

  // B-INFO-7: BoardEnter rewrites StartPlayerX/Y on every entry; only a restored .SAV uses the stored value (GAME.PAS L1309–1310).
  const p = board.stats[0]
  if (p !== undefined && inBoard(p.x, p.y) && (info.startPlayerX !== p.x || info.startPlayerY !== p.y)) {
    add(
      'B-INFO-7',
      'autofix',
      `The stored player start ${at(info.startPlayerX, info.startPlayerY)} differs from the player's position ${at(p.x, p.y)}.`,
      'ZZT overwrites the start position with the player\'s position every time the board is entered; "re-enter when zapped" sends the player there. The stored value matters only when restoring a saved game, so it should equal the player\'s position.',
      {},
      'board-start-position',
    )
  }

  // B-INFO-8: TimeLimitSec is an int16; > 0 enables the limit (ELEMENTS.PAS ElementPlayerTick L1481–1493).
  if (!Number.isInteger(info.timeLimitSec) || info.timeLimitSec < -0x8000 || info.timeLimitSec > INT16_MAX) {
    add(
      'B-INFO-8',
      'block',
      `The time limit ${info.timeLimitSec} does not fit ZZT's 16-bit field.`,
      'The time limit is stored as a signed 16-bit number (-32768..32767); other values would be written wrapped around.',
    )
  } else if (info.timeLimitSec < 0) {
    add(
      'B-INFO-8',
      'warn',
      `The time limit is negative (${info.timeLimitSec}).`,
      'A time limit of 0 or less means no limit. Use 0 for "no limit" and 1..32767 seconds otherwise.',
    )
  }

  // B-INFO-9: unkPad is ignored; ZZT-written files carry stale bytes there (01 §6.2).
  if (raw !== undefined && raw.info.length >= BOARD_INFO_SIZE) {
    let junk = 0
    for (let k = BI_UNK_PAD; k < BOARD_INFO_SIZE; k++) if ((raw.info[k] as number) !== 0) junk++
    if (junk > 0) {
      add(
        'B-INFO-9',
        'autofix',
        `${plural(junk, 'unused board-settings byte')} ${junk === 1 ? 'is' : 'are'} not zero.`,
        'ZZT never reads the 16 padding bytes at the end of the board settings. Clean export writes zeros; preserve mode keeps the original bytes until fixed.',
        {},
        'board-unused-zero',
      )
    }
  }

  // B-RLE-2: Count 0 means 256 to BoardOpen; ZZT never writes it, some editors crash on it (04 §4.3).
  if (raw !== undefined && raw.rle.length > 0) {
    let zero = false
    for (let k = 0; k < raw.rle.length; k += 3) {
      if (raw.rle[k] === 0) {
        zero = true
        break
      }
    }
    if (zero) {
      const dec = decodeRle(raw.rle, 0)
      if (!dec.truncated && bytesEqual(dec.elements, board.elements) && bytesEqual(dec.colors, board.colors)) {
        add(
          'B-RLE-2',
          'autofix',
          `The original tile data uses ${plural(dec.zeroCountRuns, 'run')} with count 0.`,
          'ZZT reads a run count of 0 as 256 tiles, but its own encoder never writes it and some old external editors crash on it. Preserve mode re-uses the original tile bytes; the fix re-encodes them exactly as ZZT would.',
          {},
          'board-rle-recode',
        )
      }
    }
  }
}

function checkTiles(board: Board, lowest: Int16Array, expertSeverity: Severity, add: Add): void {
  let badCount = 0
  let firstBad = -1
  const badIds = new Set<number>()
  let undefCount = 0
  let firstUndef = -1
  let edgeCount = 0
  let firstEdge = -1
  for (let ti = 0; ti < BOARD_TILES; ti++) {
    const e = board.elements[ti] as number
    const x = (ti % BOARD_WIDTH) + 1
    const y = Math.floor(ti / BOARD_WIDTH) + 1
    // E-ID-1: ElementDefs[0..MAX_ELEMENT], range checks off: garbage procedure pointers (04 §6.1).
    if (e > 53) {
      if (firstBad < 0) firstBad = ti
      badCount++
      badIds.add(e)
      continue
    }
    if (e === 46) {
      if (firstUndef < 0) firstUndef = ti
      undefCount++
      continue
    }
    const s = lowest[ti] as number
    const loc = { x, y }
    if (s < 0 && elementUsesStatSafe(e)) {
      if (e === E.PLAYER) {
        // S-PLR-DUP fake player: BlinkWallTick / ConveyorTick reach MoveStat(-1) and DamageStat(-1) (ELEMENTS.PAS L482–491, L837–855).
        add(
          'S-PLR-DUP',
          'warn',
          `A Player tile without a stat at ${at(x, y)} (a "fake player").`,
          missingStatEffect(E.PLAYER),
          loc,
          'tile-erase',
        )
      } else if (e === E.MONITOR) {
        // E-SPEC: element 3 without a stat is an invisible solid tile.
        add(
          'E-SPEC',
          'warn',
          `A Monitor tile at ${at(x, y)}.`,
          'Element 3 is the title screen\'s internal "player". Without a stat it is an invisible solid wall that ZZT-OOP cannot name; ZZT\'s editor cannot place it.',
          loc,
          'tile-erase',
        )
      } else {
        const rule = e === E.PASSAGE ? 'P-PASS-1' : 'S-PAIR'
        add(
          rule,
          statlessSeverity(e, expertSeverity),
          `${elementLabel(e)} at ${at(x, y)} has no stat.`,
          `${STATS_MINUS_ONE} ${missingStatEffect(e)} The fix adds a stat the way ZZT's editor does.`,
          loc,
          'stat-add',
        )
      }
    }
    if (e === E.MESSAGE_TIMER) {
      // E-SPEC: ElementMessageTimerTick acts only at X = 0 (ELEMENTS.PAS L65–75).
      add(
        'E-SPEC',
        expertSeverity,
        `A Message timer tile at ${at(x, y)}.`,
        'Element 2 is ZZT\'s internal message timer, which lives off the board at (0,0). In the playfield it is an invisible wall; a stat on it does nothing. ZZT\'s editor cannot place it.',
        loc,
        'tile-erase',
      )
    } else if (e === E.BOARD_EDGE) {
      if (firstEdge < 0) firstEdge = ti
      edgeCount++
    } else if ((e === E.STAR || e === E.BULLET) && s >= 0) {
      // E-SPEC: stars and bullets are run-time objects (BoardShoot); they act from the first tick.
      add(
        'E-SPEC',
        'warn',
        `A ${elementLabel(e).toLowerCase()} is placed at ${at(x, y)}.`,
        `${e === E.STAR ? 'Stars' : 'Bullets'} are normally created only by shooting. A placed one starts moving and hurting things as soon as the board is played, and it uses a stat slot.`,
        { ...loc, stat: s },
      )
    } else if (e === E.KEY && keyColorIndex(board.colors[ti] as number) === 0) {
      // E-KEY-1: key index Color mod 8 reads Keys[0] = high byte of Gems (ELEMENTS.PAS ElementKeyTouch L1042–1058).
      add(
        'E-KEY-1',
        'warn',
        `The key at ${at(x, y)} is a "black key" (colour $${hex2(board.colors[ti] as number)}).`,
        'ZZT picks the key from the colour (colour mod 8). Index 0 has no key slot: picking it up writes into the high byte of the gem counter (adding 256 gems when the player has fewer than 256) and shows a garbled colour name. A known glitch, sometimes used on purpose.',
        loc,
      )
    } else if (e === E.DOOR && doorColorIndex(board.colors[ti] as number) === 0) {
      add(
        'E-KEY-1',
        'warn',
        `The door at ${at(x, y)} is a "black door" (colour $${hex2(board.colors[ti] as number)}).`,
        'ZZT picks the key a door needs from its background colour. Index 0 has no key slot: the door opens only when the gem counter is 256 or more (or negative), and opening it clears the high byte of the gem count; the message shows a garbled colour name (ElementDoorTouch).',
        loc,
      )
    }
  }
  if (badCount > 0) {
    const x = (firstBad % BOARD_WIDTH) + 1
    const y = Math.floor(firstBad / BOARD_WIDTH) + 1
    add(
      'E-ID-1',
      'block',
      `${plural(badCount, 'tile')} use${badCount === 1 ? 's' : ''} element ${[...badIds].sort((a, b) => a - b).join(', ')}, beyond ZZT's 0..53 (first at ${at(x, y)}).`,
      'ZZT looks up every tile in its element table without a range check. An ID above 53 reads past the table, so drawing, touching or ticking the tile jumps to a random address: a crash.',
      { x, y },
    )
  }
  if (undefCount > 0) {
    const x = (firstUndef % BOARD_WIDTH) + 1
    const y = Math.floor(firstUndef / BOARD_WIDTH) + 1
    add(
      'E-ID-2',
      'warn',
      `${plural(undefCount, 'tile')} use${undefCount === 1 ? 's' : ''} element 46, which ZZT never defines (first at ${at(x, y)}).`,
      'Element 46 keeps only the default definition (ELEMENTS.PAS InitElementDefs): an invisible solid wall with no name, so ZZT-OOP cannot refer to it.',
      { x, y },
    )
  }
  if (edgeCount > 0) {
    const x = (firstEdge % BOARD_WIDTH) + 1
    const y = Math.floor(firstEdge / BOARD_WIDTH) + 1
    // E-SPEC: ElementBoardEdgeTouch (ELEMENTS.PAS L1214–1258) uses the toucher's direction and stat 0's position.
    add(
      'E-SPEC',
      'warn',
      `${plural(edgeCount, 'board-edge tile')} inside the playfield (first at ${at(x, y)}).`,
      'Touching a board-edge tile leaves the board through the exit in the direction the player was moving, entering the next board at the player\'s row or column; with no exit set it is a solid wall. It also stops transporter searches and joins Line walls. A known trick, but easy to place by accident.',
      { x, y },
    )
  }
}
