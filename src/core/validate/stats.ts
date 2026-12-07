/**
 * Stat rules of 04 §12 (04 §5): the player stat (S-PLR), position and
 * pairing with the tile (S-POS, S-STACK, S-ORPHAN, S-PLR-DUP clones), cycle
 * (S-CYC), step (S-STEP), parameters (S-PARAM), code placement (S-CODE-3/4),
 * Under (S-UNDER) and centipede links (S-CENT).
 */

import { inBoard, tileIndex } from '../model'
import type { Board, Stat } from '../model'
import { E } from '../elements'
import type { Severity } from './types'
import {
  article,
  at,
  elementLabel,
  elementUsesStatSafe,
  fmtBytes,
  isHiddenUnderPlayer,
  missingStatEffect,
  statElement,
  statHasPointerJunk,
  statlessSeverity,
  STATS_MINUS_ONE,
} from './util'
import type { AddDiagnostic as Add } from './util'

/**
 * Elements whose tick or draw reads StepX/StepY (04 S-STEP-1; ELEMENTS.PAS
 * procedures that use Step: Ruffian, CentipedeHead, Bullet, Transporter,
 * BlinkWall, Object, Duplicator, Pusher; segments become heads with their
 * Step). Not the Star: ElementStarTick (L681–684) overwrites Step with
 * CalcDirectionSeek before every use, so a stored star step is never read
 * (04 lists Star as a BLOCK; the source wins).
 */
export const STEP_USERS: ReadonlySet<number> = new Set([
  E.BULLET,
  E.DUPLICATOR,
  E.TRANSPORTER,
  E.PUSHER,
  E.BLINK_WALL,
  E.OBJECT,
  E.RUFFIAN,
  E.CENTIPEDE_HEAD,
  E.CENTIPEDE_SEGMENT,
])
/**
 * STEP_USERS that index the board with their step (Tiles[X + StepX][Y + StepY]
 * or a walk along it), so a step outside -1..1 can reach past the one-tile
 * edge ring (04 S-STEP-1 BLOCK). Not the Transporter: ElementTransporterMove
 * (ELEMENTS.PAS L596–644) only compares its step with the entering mover's
 * delta (`(deltaX = StepX) and (deltaY = StepY)`, and `StepX = -deltaX` for the
 * transporter at the far end) and walks with the mover's delta; its step is
 * otherwise read only by ElementTransporterDraw (L659–667), as a glyph index
 * into its own string constant. A large transporter step therefore never
 * matches and the transporter is inert, but nothing outside the board is
 * read or written (04 lists it as a BLOCK; the source wins).
 */
const STEP_INDEXERS: ReadonlySet<number> = new Set([...STEP_USERS].filter((e) => e !== E.TRANSPORTER))
/** Elements that do nothing with Step (0,0) (04 S-STEP-3). */
const STEP_REQUIRED: ReadonlySet<number> = new Set([E.TRANSPORTER, E.PUSHER, E.DUPLICATOR, E.BLINK_WALL])

const MAX_CYCLE_USEFUL = 420

export function checkPlayer(bi: number, s: Stat, tileOf: (x: number, y: number) => number, expertSeverity: Severity, add: Add): void {
  const loc = { stat: 0, x: s.x, y: s.y }
  // S-PLR-2: Tiles[x][y] indexing has no range check.
  if (!inBoard(s.x, s.y)) {
    add(
      'S-PLR-2',
      'block',
      `The player is at ${at(s.x, s.y)}, outside the 60x25 board.`,
      'ZZT addresses tiles without range checks, so the player would sit on the invisible board edge or on memory outside the tile grid, and moving would corrupt it.',
      loc,
    )
  } else if (tileOf(s.x, s.y) !== E.PLAYER) {
    // S-PLR-3: BoardChange forces the Player tile only when LEAVING a board (GAME.PAS L272–273); MoveStat moves whatever is there.
    add(
      'S-PLR-3',
      'autofix',
      `The player's stat is on ${article(elementLabel(tileOf(s.x, s.y)))} tile at ${at(s.x, s.y)}, not a Player tile.`,
      'The player acts through the tile under stat 0. When the player enters this board through an edge, ZZT moves whatever tile is there to the entry point, so the player stat stands on a non-Player tile, never ticks, and the game is stuck (GAME.PAS MoveStat; game start and passages happen to recover). The fix puts a Player tile ($1F) there.',
      loc,
      'player-tile',
    )
  }
  // S-PLR-4 / R-TITLE-1: the player (and on board 0 the Monitor) ticks only with Cycle <> 0 (GamePlayLoop L1572).
  if (s.cycle === 0) {
    add(
      'S-PLR-4',
      'block',
      bi === 0 ? 'The title screen\'s player stat has cycle 0: ZZT will appear to hang.' : 'The player stat has cycle 0: the player cannot move.',
      bi === 0
        ? 'On the title screen stat 0 is the Monitor, whose tick is the only thing that reads the title keys (ElementMonitorTick). With cycle 0 it never ticks, so no key works and ZZT appears hung.'
        : 'A stat with cycle 0 never ticks. The player could make one move out of the start pause, then nothing: no movement, torches, energizer or time limit. The game is stuck.',
      loc,
      'player-cycle',
    )
  } else if (s.cycle > 1) {
    add(
      'S-PLR-4',
      'warn',
      `The player stat has cycle ${s.cycle} (normally 1).`,
      bi === 0
        ? 'The title-screen keys are read only on the Monitor\'s ticks, so with a cycle above 1 keys are often missed.'
        : `The player then moves only every ${s.cycle} ticks, slower than everything else.`,
      loc,
      'player-cycle',
    )
  } else if (s.cycle < 0) {
    add(
      'S-CYC-2',
      expertSeverity,
      `The player stat has a negative cycle (${s.cycle}).`,
      'Turbo Pascal\'s mod with a negative divisor behaves like its absolute value, so the player ticks every |cycle| ticks; ZZT\'s editor never writes negative cycles (a duplicator with rate 10 or more does).',
      loc,
      'player-cycle',
    )
  }
  // S-PLR-5: fields the player does not use; BoardCreate leaves them stale (01 §4.7).
  const odd: string[] = []
  if (s.stepX !== 0 || s.stepY !== 0) odd.push(`step ${s.stepX},${s.stepY}`)
  if (s.p1 !== 0 || s.p2 !== 0 || s.p3 !== 0) odd.push(`P1-P3 ${s.p1}/${s.p2}/${s.p3}`)
  if (s.follower !== -1 || s.leader !== -1) odd.push(`follower/leader ${s.follower}/${s.leader}`)
  if (s.dataPos !== 0) odd.push(`DataPos ${s.dataPos}`)
  if (s.code !== '' || s.bindIndex !== 0) odd.push(s.bindIndex !== 0 ? `bind ${s.bindIndex}` : `${s.code.length} bytes of code`)
  if (statHasPointerJunk(s)) odd.push('memory pointers')
  if (odd.length > 0) {
    add(
      'S-PLR-5',
      'autofix',
      `The player stat holds leftover values the player does not use (${odd.join(', ')}).`,
      'ZZT leaves stale memory in the player stat\'s unused fields, and nothing reads them while playing. Code on the player never runs. The canonical values are step 0,0, P1-P3 0, follower/leader -1, DataPos 0, no code; clean export and playtest copies use them.',
      loc,
      'player-canonical',
    )
  }
}

/**
 * S-STACK-1: what the stat left behind becomes when `mover` leaves the shared tile first and its saved Under
 * (`under`) comes back. A statted Under (a creature, an object, a passage, …) makes the other stat that element;
 * anything else leaves it an orphan (S-ORPHAN-1).
 */
function stackLeftBehind(mover: number, under: number, stayer: number, tile: number): string {
  const label = elementLabel(under)
  if (elementUsesStatSafe(under)) {
    return under === tile
      ? `if stat ${mover} leaves first, its Under is ${article(label)}, so stat ${stayer} carries on as ${article(label)}`
      : `if stat ${mover} leaves first, its Under is ${article(label)}, so stat ${stayer} starts behaving as ${article(label)}`
  }
  return `if stat ${mover} leaves first, stat ${stayer} is left on ${article(label)} tile as an orphan that does nothing`
}

export function checkStatPosition(
  board: Board,
  s: Stat,
  i: number,
  grid: { lowest: Int16Array; count: Uint8Array },
  tileOf: (x: number, y: number) => number,
  expertSeverity: Severity,
  add: Add,
): void {
  const loc = { stat: i, x: s.x, y: s.y }
  // S-POS-2: DisplayMessage's timer stat lives at (0,0) on the edge ring (GAME.PAS L1149–1161).
  if (s.x === 0 && s.y === 0) {
    add(
      'S-POS-2',
      'autofix',
      `Stat ${i} is a leftover message timer at (0,0).`,
      'ZZT adds this stat while a message flashes at the bottom of the screen and saves it if the board is closed meanwhile. It is harmless: it ticks by the element in tile (0,0), which loading a board never resets, so it stays inert until the next message on this board removes it, unless the player arrives while a timer from another board\'s message is still in that tile; then it flashes the board\'s stored message once more and removes itself (ELEMENTS.PAS ElementMessageTimerTick). The fix removes it and clears the stored message.',
      loc,
      'stat-remove-message-timer',
    )
    return
  }
  // S-POS-1: Tiles[x][y] with x 0..61, y 0..26 and no range checks (GAMEVARS.PAS TBoard).
  if (!inBoard(s.x, s.y)) {
    add(
      'S-POS-1',
      'block',
      `Stat ${i} is at ${at(s.x, s.y)}, outside the 60x25 board.`,
      'ZZT addresses tiles without range checks: the stat sits on the invisible board edge (changing it for every board for the rest of the session) or reads and writes memory outside the tile grid, such as the stat table and board settings.',
      loc,
      'stat-remove',
    )
    return
  }
  const ti = tileIndex(s.x, s.y)
  const tile = tileOf(s.x, s.y)
  const hidden = isHiddenUnderPlayer(board, i)
  // S-STACK-1: GetStatIdAt returns the lowest index (GAME.PAS L971–984).
  if ((grid.lowest[ti] as number) !== i) {
    const first = grid.lowest[ti] as number
    if (hidden) {
      add(
        'S-STACK-1',
        'info',
        `Stat ${i} (${elementLabel(statElement(board, i))}) is under the player at ${at(s.x, s.y)}.`,
        'This is how ZZT leaves a passage the player arrived on: the player stands on it, and the passage tile and its stat come back when the player steps off.',
        loc,
      )
    } else {
      // Each stat ticks as the element on its tile (GamePlayLoop L1573). MoveStat and RemoveStat put the leaving stat's
      // own Under back (GAME.PAS L1006–1027, L945), so the stat left behind becomes whatever that Under is.
      const lower = board.stats[first] as Stat
      add(
        'S-STACK-1',
        'warn',
        `Stats ${first} and ${i} share the tile ${at(s.x, s.y)}.`,
        `ZZT finds stats by position and always gets the lowest index, so stat ${i} still ticks as the tile's element but can never be touched, shot or edited in ZZT's editor. ` +
          `When one of them moves away or is removed, ZZT puts back that stat's saved Under tile, and the one left behind runs as whatever that tile is: ` +
          `${stackLeftBehind(i, s.underElement, first, tile)}; ${stackLeftBehind(first, lower.underElement, i, tile)}.`,
        loc,
      )
    }
  }
  if (tile > 53) return // E-ID-1 reports the tile
  const e = statElement(board, i)
  if (tile === E.PLAYER && !hidden) {
    // S-PLR-DUP clone: ElementPlayerTick with the clone's X/Y moves stat 0 (ELEMENTS.PAS L1391–1400).
    add(
      'S-PLR-DUP',
      'warn',
      `Stat ${i} at ${at(s.x, s.y)} is a player clone.`,
      'A second stat on a Player tile runs the player\'s tick with the same keys: pressing a direction moves the real player to the tile next to the clone, shots come from the clone, and every clone burns torch and energizer time. A known technique; a blink-wall ray hitting a clone hangs the game.',
      loc,
    )
    return
  }
  if (e === E.MONITOR) {
    // S-ORPHAN-2: ElementMonitorTick returns to the title on common keys (ELEMENTS.PAS L1497–1501).
    add(
      'S-ORPHAN-2',
      expertSeverity,
      `Stat ${i} at ${at(s.x, s.y)} is on a Monitor tile.`,
      'A stat on a Monitor runs the title screen\'s key handler during play: pressing Esc, A, E, H, N, P, Q, R, S, W or | (including pause and save) drops the player back to the title screen.',
      loc,
      'stat-remove',
    )
    return
  }
  if (!elementUsesStatSafe(e)) {
    // S-ORPHAN-1: the tick dispatches on the tile element (GAME.PAS GamePlayLoop L1570–1573).
    add(
      'S-ORPHAN-1',
      'warn',
      `Stat ${i} at ${at(s.x, s.y)} is on ${article(elementLabel(e))} tile, which has no behaviour for it.`,
      'ZZT runs a stat through the element on its tile, and this element does nothing with one. The stat still uses a slot, is found by position, is dragged along when the tile is pushed, and restores its Under tile when removed.',
      loc,
      'stat-remove',
    )
    checkStep(s, i, e, add)
    return
  }

  // S-CYC (GamePlayLoop: `if (Cycle <> 0) and (CurrentTick mod Cycle = i mod Cycle)`, L1572).
  if (s.cycle < 0) {
    add(
      'S-CYC-2',
      expertSeverity,
      `Stat ${i} (${elementLabel(e)}) has a negative cycle (${s.cycle}).`,
      'Turbo Pascal\'s mod with a negative divisor behaves like its absolute value, so the stat ticks every |cycle| ticks. ZZT\'s editor never writes negative cycles (a duplicator with rate 10 or more does). The fix sets the element\'s default.',
      loc,
      'stat-cycle-default',
    )
  } else if (s.cycle === 0 && e === E.TRANSPORTER) {
    add(
      'S-CYC-3',
      'block',
      `The transporter at ${at(s.x, s.y)} has cycle 0.`,
      'ZZT draws a transporter by dividing by its cycle (ElementTransporterDraw), so cycle 0 crashes the game with a division by zero as soon as the board is shown, in play and in ZZT\'s editor.',
      loc,
      'stat-cycle-default',
    )
  } else if (s.cycle === 0 && e !== E.PASSAGE) {
    add(
      'S-CYC-1',
      'warn',
      `${elementLabel(e)} stat ${i} at ${at(s.x, s.y)} has cycle 0 and never acts.`,
      'A stat ticks only when its cycle is non-zero. With cycle 0 this element is frozen: it never moves or runs its program. Sometimes intended.',
      loc,
      'stat-cycle-default',
    )
  } else if (s.cycle > MAX_CYCLE_USEFUL) {
    add(
      'S-CYC-6',
      'warn',
      `Stat ${i} (${elementLabel(e)}) has cycle ${s.cycle}.`,
      'ZZT\'s tick counter runs 1..420 and wraps, so a cycle above 420 ticks at most once per wrap, or never.',
      loc,
    )
  }

  checkStep(s, i, e, add)
  checkParams(s, i, e, expertSeverity, add)

  // S-CODE-3: only objects (ElementObjectTick) and scrolls (ElementScrollTouch) run code.
  if (s.bindIndex <= 0 && s.code !== '' && e !== E.OBJECT && e !== E.SCROLL) {
    add(
      'S-CODE-3',
      'warn',
      `${elementLabel(e)} stat ${i} at ${at(s.x, s.y)} holds ${fmtBytes(s.code.length)} bytes of code that never run.`,
      'Only objects and scrolls run programs. Code on any other stat is dead data that still counts toward the board\'s 20,000-byte limit.',
      loc,
    )
  }
  // S-CODE-4: ElementObjectTick runs code only when DataPos >= 0 (ELEMENTS.PAS L937–938); OopReadChar bounds reads.
  if (e === E.OBJECT && s.dataPos !== 0 && s.dataPos !== -1) {
    add(
      'S-CODE-4',
      'warn',
      `The object at ${at(s.x, s.y)} starts at program position ${s.dataPos}.`,
      s.dataPos < -1
        ? 'A negative position halts the object, like #end.'
        : 'The object resumes in the middle of its program instead of at the top, as a saved game would. Positions past the end act as #end. Use 0 to start at the top or -1 to start halted.',
      loc,
      'stat-datapos-zero',
    )
  }
}

function checkStep(s: Stat, i: number, e: number, add: Add): void {
  const loc = { stat: i, x: s.x, y: s.y }
  const big = Math.abs(s.stepX) > 1 || Math.abs(s.stepY) > 1
  // S-STEP-1: only the one-tile edge ring stops movement; larger steps jump over it (04 §5.9).
  if (big) {
    if (e === E.TRANSPORTER) {
      add(
        'S-STEP-1',
        'warn',
        `The transporter at ${at(s.x, s.y)} has step ${s.stepX},${s.stepY} and never transports.`,
        'A transporter works only when the direction of whatever enters it equals its own step, and things enter one tile at a time, so a step larger than 1 never matches (ElementTransporterMove). Its picture is also looked up past its 8-character table, so it animates with wrong or blank characters. Nothing outside the board is touched. The fix keeps the direction with steps of 1, which makes the transporter work.',
        loc,
        'stat-step-clamp',
      )
    } else if (STEP_INDEXERS.has(e)) {
      add(
        'S-STEP-1',
        'block',
        `${elementLabel(e)} stat ${i} at ${at(s.x, s.y)} has step ${s.stepX},${s.stepY}.`,
        'This element moves or looks along its step. Only the one-tile invisible edge stops movement, so a step larger than 1 can jump over it and read or write memory outside the board (a duplicator even writes a new stat there). The fix keeps the direction with steps of 1.',
        loc,
        'stat-step-clamp',
      )
    } else {
      add(
        'S-STEP-1',
        'autofix',
        `${elementLabel(e)} stat ${i} at ${at(s.x, s.y)} has an unused step ${s.stepX},${s.stepY}.`,
        'This element ignores its step, so the value has no effect; it is normalized to 0,0.',
        loc,
        'stat-step-zero',
      )
    }
    return
  }
  // S-STEP-2: ZZT-OOP directions are cardinal (OopParseDirection) and the editor offers 4 directions.
  if (STEP_USERS.has(e) && s.stepX !== 0 && s.stepY !== 0) {
    add(
      'S-STEP-2',
      'warn',
      `${elementLabel(e)} stat ${i} at ${at(s.x, s.y)} has a diagonal step ${s.stepX},${s.stepY}.`,
      'ZZT never produces diagonal directions for this element; it will move or act diagonally, slipping between walls that touch at corners.',
      loc,
    )
  }
  // S-STEP-3: a zero step makes these elements inert.
  if (STEP_REQUIRED.has(e) && s.stepX === 0 && s.stepY === 0) {
    add(
      'S-STEP-3',
      'warn',
      `${elementLabel(e)} at ${at(s.x, s.y)} has no direction (step 0,0).`,
      e === E.DUPLICATOR
        ? 'A duplicator with no direction copies onto itself and always fails.'
        : e === E.TRANSPORTER
          ? 'A transporter only works when the mover\'s direction equals its own; with no direction it never transports.'
          : `This ${elementLabel(e).toLowerCase()} does nothing without a direction.`,
      loc,
    )
  }
}

function checkParams(s: Stat, i: number, e: number, expertSeverity: Severity, add: Add): void {
  const loc = { stat: i, x: s.x, y: s.y }
  switch (e) {
    case E.DUPLICATOR:
      // ElementDuplicatorTick: `Cycle := (9 - P2) * 3` (ELEMENTS.PAS L1006); P1 is the animation phase (L968–972).
      if (s.p2 >= 9) {
        add(
          'S-PARAM',
          expertSeverity,
          `The duplicator at ${at(s.x, s.y)} has rate ${s.p2} (the editor allows 0..8).`,
          s.p2 === 9
            ? 'Each tick sets cycle = (9 - rate) x 3. Rate 9 gives cycle 0, so the duplicator stops forever after its first tick.'
            : "Each tick sets cycle = (9 - rate) x 3. A rate above 9 gives a negative cycle; Turbo Pascal's mod with a negative divisor behaves like its absolute value, so the duplicator keeps acting every |cycle| ticks.",
          loc,
          'duplicator-rate-max',
        )
      }
      if (s.p1 > 5) {
        add(
          'S-PARAM',
          'warn',
          `The duplicator at ${at(s.x, s.y)} starts at phase ${s.p1}.`,
          'P1 is the duplicator\'s animation phase (it fires after phase 4). A value above 5 fires on its first tick and draws like phase 1.',
          loc,
          'duplicator-phase-zero',
        )
      }
      return
    case E.BOMB:
      // ElementBombTick/Draw (ELEMENTS.PAS L546–580).
      if (s.p1 !== 0) {
        add(
          'S-PARAM',
          'warn',
          s.p1 === 1 ? `The bomb at ${at(s.x, s.y)} will vanish without exploding (P1 = 1).` : `The bomb at ${at(s.x, s.y)} is already lit (fuse ${s.p1}).`,
          s.p1 === 1
            ? 'P1 is the fuse. At 1 the next tick takes it to 0, which runs the clean-up step: the bomb disappears without exploding.'
            : 'P1 is the fuse (0 = unlit). A lit bomb counts down from the first tick and explodes when it reaches 1.',
          loc,
          'bomb-unlit',
        )
      }
      return
    case E.OBJECT:
      // OopSend ignores messages to a locked object (P2 <> 0) except from itself (OOP.PAS L497–513).
      if (s.p2 !== 0) {
        add(
          'S-PARAM',
          'warn',
          `The object at ${at(s.x, s.y)} starts locked (P2 = ${s.p2}).`,
          'A locked object ignores TOUCH, SHOT, BOMBED, THUD and messages from other objects until it runs #unlock.',
          loc,
          'object-unlock',
        )
      }
      if (s.stepX !== 0 || s.stepY !== 0) {
        add(
          'S-PARAM',
          'warn',
          `The object at ${at(s.x, s.y)} starts walking (step ${s.stepX},${s.stepY}).`,
          'An object\'s step is its #walk direction; non-zero means it walks from the first tick.',
          loc,
          'stat-step-zero',
        )
      }
      return
    case E.RUFFIAN:
      // ElementRuffianTick: `(P2 + 8) <= Random(17)` (ELEMENTS.PAS L135).
      if (s.p2 >= 9) {
        add(
          'S-PARAM',
          'warn',
          `The ruffian at ${at(s.x, s.y)} has resting time ${s.p2} (the editor allows 0..8).`,
          'A resting ruffian starts moving when (resting time + 8) <= a random number 0..16, which is never true for 9 or more (ElementRuffianTick). It never starts moving on its own, and if it starts with a direction it never stops to rest.',
          loc,
          'ruffian-rest-max',
        )
      }
      return
    case E.BEAR:
      // ElementBearTick: `Difference <= 8 - P1` (ELEMENTS.PAS L172, L178).
      if (s.p1 >= 9) {
        add(
          'S-PARAM',
          'warn',
          `The bear at ${at(s.x, s.y)} has sensitivity ${s.p1} and will never move.`,
          'A bear moves when the player is within (8 - sensitivity) tiles in a row or column, which is never true for 9 or more.',
          loc,
          'bear-sensitivity-max',
        )
      }
      return
    case E.STAR:
      // ElementStarTick: P2 is the lifetime, decremented as a byte (ELEMENTS.PAS L680–682).
      if (s.p2 === 0) {
        add(
          'S-PARAM',
          'warn',
          `The star at ${at(s.x, s.y)} has lifetime 0.`,
          'A star\'s P2 counts down each tick and it dies at 0, but byte arithmetic turns 0 into 255, so it lives 255 more ticks. Thrown stars start at 100.',
          loc,
          'star-lifetime',
        )
      }
      return
    case E.BLINK_WALL:
      // ElementBlinkWallTick: P3 is the run-time counter, reset to P1+1 when 0 (ELEMENTS.PAS L810–811).
      if (s.p3 !== 0) {
        add(
          'S-PARAM',
          'warn',
          `The blink wall at ${at(s.x, s.y)} starts mid-cycle (counter ${s.p3}).`,
          'P3 is the blink wall\'s run-time counter; 0 makes it start after its starting time (P1). Another value starts it part-way through its cycle, as in a saved game.',
          loc,
          'blink-wall-counter-zero',
        )
      }
      return
    default:
      return
  }
}

export function checkUnder(s: Stat, i: number, count: Uint8Array, expertSeverity: Severity, add: Add): void {
  if (!inBoard(s.x, s.y)) return // S-POS-1/2 already; the message timer's Under is the edge ring by design
  const loc = { stat: i, x: s.x, y: s.y }
  const ue = s.underElement
  const who = i === 0 ? 'The player' : `Stat ${i}`
  // S-UNDER-1 / E-ID-1: Under is restored by MoveStat/RemoveStat without checks (GAME.PAS L1016–1027, L945).
  if (ue > 53) {
    add(
      'S-UNDER-1',
      'block',
      `${who} at ${at(s.x, s.y)} stands on element ${ue}, beyond ZZT's 0..53.`,
      'When the stat moves, ZZT puts its Under tile back: an element above 53 then crashes ZZT as soon as the tile is drawn or touched. The fix makes it empty floor.',
      loc,
      'stat-under-empty',
    )
  } else if (ue === 46) {
    add(
      'E-ID-2',
      'warn',
      `${who} at ${at(s.x, s.y)} stands on element 46, which ZZT never defines.`,
      'When the stat moves, an invisible solid wall that ZZT-OOP cannot name appears.',
      loc,
    )
  } else if (elementUsesStatSafe(ue) && (count[tileIndex(s.x, s.y)] as number) < 2) {
    // S-UNDER-2: the restored tile would be a statted element without a stat. Severity as for that
    // element placed without a stat (04 §5.4): 04 §12 says BLOCK for all, but a stat-less conveyor,
    // star or centipede is merely inert, so only the Stats[-1] hazards block.
    add(
      'S-UNDER-2',
      statlessSeverity(ue, expertSeverity),
      `${who} at ${at(s.x, s.y)} stands on ${article(elementLabel(ue))} with no stat of its own.`,
      `When the stat moves away, ZZT restores this Under tile: ${article(elementLabel(ue).toLowerCase())} without a stat. ${STATS_MINUS_ONE} ${missingStatEffect(ue)} The fix makes it empty floor.`,
      loc,
      'stat-under-empty',
    )
  } else if (ue === E.BOARD_EDGE) {
    add(
      'S-UNDER-3',
      'warn',
      `${who} at ${at(s.x, s.y)} stands on a board-edge tile.`,
      'When the stat moves away, a board-edge tile appears in the playfield, which acts as an exit through the board\'s edge exits (or a wall). A known trick.',
      loc,
    )
  }
}

const CENTIPEDE = new Set<number>([E.CENTIPEDE_HEAD, E.CENTIPEDE_SEGMENT])

export function checkCentipedes(board: Board, add: Add): void {
  const n = board.stats.length
  const isCent = (i: number): boolean => i > 0 && i < n && CENTIPEDE.has(statElement(board, i))
  const followedBy = new Map<number, number>()
  const flagged = new Set<number>()
  const unlinkExplanation =
    'Centipede heads walk their chain through Follower links after every move, dragging each follower along and adopting loose segments (ElementCentipedeHeadTick); segments use Leader to know they are attached. The fix unlinks this stat (-1), which is what ZZT\'s editor writes; the head re-links the chain on its first moves.'
  for (let i = 1; i < n; i++) {
    const s = board.stats[i] as Stat
    const loc = { stat: i, x: s.x, y: s.y }
    if (!isCent(i)) {
      // S-CENT-4: RemoveStat renumbers links of every stat; nothing else reads them on non-centipedes.
      if (s.follower !== -1 || s.leader !== -1) {
        add(
          'S-CENT-4',
          'autofix',
          `Stat ${i} at ${at(s.x, s.y)} is not a centipede but has centipede links (follower ${s.follower}, leader ${s.leader}).`,
          'Only centipede heads and segments use Leader/Follower; ZZT\'s editor writes -1 for every other stat. Harmless unless a centipede links to it; normalized to -1.',
          loc,
          'stat-links-clear',
        )
      }
      continue
    }
    const f = s.follower
    const l = s.leader
    // S-CENT-1: the chain loop runs `until statId = -1`: 0 continues with the player, <= -2 with Stats[-2]… (ELEMENTS.PAS L270–302).
    if (f !== -1 && (f < -1 || f === 0 || f === i || f >= n)) {
      flagged.add(i)
      add(
        'S-CENT-1',
        'block',
        `Centipede stat ${i} at ${at(s.x, s.y)} has an invalid follower (${f}).`,
        `${
          f === 0
            ? 'Follower 0 is the player: the head drags the player along as part of its body and can turn the player\'s tile into a head.'
            : f < -1
              ? 'The chain walk stops only at exactly -1, so a value of -2 or less continues into memory before the stat table.'
              : f === i
                ? 'A stat that follows itself makes the chain walk loop forever: the game hangs.'
                : 'The follower does not exist, so the chain walk reads and writes memory outside the stat table.'
        } ${unlinkExplanation}`,
        loc,
        'centipede-unlink',
      )
    } else if (f > 0) {
      followedBy.set(f, (followedBy.get(f) ?? 0) + 1)
      const t = board.stats[f] as Stat
      if (!isCent(f) || t.leader !== i) {
        flagged.add(i)
        add(
          'S-CENT-2',
          'block',
          !isCent(f)
            ? `Centipede stat ${i} at ${at(s.x, s.y)} has stat ${f} (${elementLabel(statElement(board, f))}) as its follower.`
            : `Centipede stat ${i} at ${at(s.x, s.y)} names stat ${f} as follower, but stat ${f}'s leader is ${t.leader}.`,
          `Links must be mutual. A head drags whatever stat its chain names, wherever it is and whatever it is, so a one-sided link teleports that stat next to the centipede. ${unlinkExplanation}`,
          loc,
          'centipede-unlink',
        )
      }
    }
    // Leader: <= -1 is legal (a segment counts -1 → -2 and then becomes a head, L307–317). A head's
    // Leader is never read: only segments are adopted (L277–288), and the reversal resets it to -1
    // before using it (L246). ZZT's own reversal leaves the new head with Leader = its follower
    // (L246–254: `Follower := Leader` on the last stat), a one-sided link that must not block.
    if (l >= 0 && statElement(board, i) !== E.CENTIPEDE_HEAD) {
      if (l === 0 || l === i || l >= n) {
        if (!flagged.has(i)) {
          flagged.add(i)
          add(
            'S-CENT-1',
            'block',
            `Centipede stat ${i} at ${at(s.x, s.y)} has an invalid leader (${l}).`,
            `A segment with a leader of 0 or more is never adopted by a head and never becomes a head itself (ElementCentipedeSegmentTick), so it is stuck forever; an index that does not exist points outside the stat table. ${unlinkExplanation}`,
            loc,
            'centipede-unlink',
          )
        }
      } else {
        const t = board.stats[l] as Stat
        if ((!isCent(l) || t.follower !== i) && !flagged.has(i)) {
          flagged.add(i)
          add(
            'S-CENT-2',
            'block',
            `Centipede stat ${i} at ${at(s.x, s.y)} names stat ${l} as leader, but stat ${l} does not name it as follower.`,
            `A segment whose leader does not lead it is never moved by a head and never becomes a head: it is stuck forever. ${unlinkExplanation}`,
            loc,
            'centipede-unlink',
          )
        }
      }
    }
  }
  for (const [f, count] of followedBy) {
    if (count > 1 && !flagged.has(f)) {
      const s = board.stats[f] as Stat
      flagged.add(f)
      add(
        'S-CENT-2',
        'block',
        `Centipede stat ${f} at ${at(s.x, s.y)} is the follower of ${count} stats.`,
        `Each segment can follow only one stat; every leader naming it drags it to its own tail. ${unlinkExplanation}`,
        { stat: f, x: s.x, y: s.y },
        'centipede-unlink',
      )
    }
  }
  // S-CENT-3: `repeat … until statId = -1` and `while Follower > 0` never end on a cycle: ZZT hangs.
  const state = new Uint8Array(n) // 0 new, 1 on the current path, 2 done
  for (let start = 1; start < n; start++) {
    if (!isCent(start) || state[start] !== 0) continue
    const path: number[] = []
    let j = start
    while (j > 0 && j < n && isCent(j) && state[j] === 0) {
      state[j] = 1
      path.push(j)
      j = (board.stats[j] as Stat).follower
    }
    if (j > 0 && j < n && state[j] === 1) {
      const cycle = path.slice(path.indexOf(j))
      const lowest = Math.min(...cycle)
      const s = board.stats[lowest] as Stat
      add(
        'S-CENT-3',
        'block',
        `Centipede stats ${cycle.slice().sort((a, b) => a - b).join(', ')} follow each other in a loop.`,
        `A head walks its chain until it reaches a stat with no follower; in a loop it never does, so ZZT hangs on the head's first move. ${unlinkExplanation}`,
        { stat: lowest, x: s.x, y: s.y },
        'centipede-unlink',
      )
    }
    for (const k of path) state[k] = 2
  }
}
