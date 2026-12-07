/**
 * Board 7: "The Lamp of Eastmoor" (spec B07.md). Re-enter when zapped, MaxShots 1.
 *
 * East region, part 2: a bank shot from slot (27,10) ricochets off (28,3) and (22,2) down to the
 * lamp. The lamp blinks three times (a counted #zap/#restore loop), then #change cyan solid empty
 * removes the gate (41,13) and the four beam blockers, so the blink walls start drawing rays. All
 * rock is grey $07, so cyan Solid matches only those five tiles (spec 4.4).
 * Blink walls are placed in the order of the spec's blink-wall table (stats 7-10).
 *
 * DEVIATIONS:
 *   - Lantry: the ammo check moved from the top of the first ':touch' to after the briefing, and
 *     ':noammo' now ends with #end (the ':explain' label and its jump are gone). Before, with 0
 *     ammo the pellet lines were added first and '$~ KEEPER LANTRY ~' sat mid-window (all text
 *     of one run goes into one window, OOP.PAS 816-818, 828-845; verify B07-1).
 *   - Lantry ':lit': 'throws you back to the door.' is 'throws you back to the way in.': B7 has no
 *     door, and Re-enter puts you back on the W-edge tile you came in by (GAME.PAS 1177-1194,
 *     1309-1310; verify R2-4, engine-confirmed).
 */

import { E, board, stat, tile, zzt } from '../kit'
import type { Allowance, Board } from '../kit'

// The spec map: ruler rows and the 'NN  ' row prefixes removed; 25 rows of exactly 60 characters.
const MAP = [
  '############################################################',
  '#####################*#################        3          ##',
  '#####################~~~~~~*#~#########  E                ##',
  '#####################~##~#~##~#######################   ####',
  '#####################L##~#~##~#######################   ####',
  '########################~#~##~#####################>c   ####',
  '########################~#~##~#######################   ####',
  '########################~#~##~#######################   ####',
  '########################~#~##~#####################>c   ####',
  '#  2       1                            ####V###V####   ####',
  '#                                       ####c###c####   ####',
  '                                        #               ####',
  '                                        c               ####',
  '                                        #               ####',
  '#      a       a                        ####################',
  '#h##########################################################',
  '#############################______________#################',
  '############################################################',
  '#~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~#',
  '#~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~#',
  '#~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~#',
  '#~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~#',
  '#~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~#',
  '#~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~#',
  '############################################################',
]

const LEGEND = {
  '#': tile(E.SOLID, 0x07), // rock
  // The lens glass (rows 3..9) is $3B; the sea (rows 19..24) is $19, decoration only.
  '~': (_x: number, y: number) => tile(E.WATER, y >= 19 ? 0x19 : 0x3b),
  '*': tile(E.RICOCHET),
  c: tile(E.SOLID, 0x0b), // the gate and the four beam blockers
  V: stat(E.BLINK_WALL, { step: 's', color: 0x0e, p2: 6 }),
  '>': stat(E.BLINK_WALL, { step: 'e', color: 0x0e, p2: 6 }),
  E: stat(E.PASSAGE), // $6F to B3, the waystone
  L: stat(E.OBJECT), // @lamp
  '1': stat(E.OBJECT), // Lantry
  '2': stat(E.OBJECT), // ammo crate
  '3': stat(E.OBJECT), // East Point
  h: stat(E.OBJECT), // herald
}

export const ALLOW: readonly Allowance[] = []

export function buildB07(): Board {
  const b = board(7, MAP, LEGEND)

  b.text(30, 17, 'EASTMOOR LIGHT', E.TEXT_YELLOW)

  b.player() // 0

  // 1 @lamp
  b.object(22, 5, {
    char: 9,
    color: 0x0e,
    code: zzt`
@lamp
#end
:shot
#lock
#play s+c-gec+gec+c
:blink
:blink
:blink
#char 15
/i
#char 9
/i
#zap blink
#send blink
#restore blink
#char 15
#change cyan solid empty
#send lantry:lit
#end
`,
  })

  // 2 Lantry
  b.object(12, 10, {
    char: 2,
    color: 0x0e,
    code: zzt`
@Lantry the Keeper
#end
:touch
$~ KEEPER LANTRY ~

"The Blot drank my lamp's light, and
the East Point sits cold in its cradle
at the top of the tower."

"To relight it, a spark must reach the
lamp through one of the three slots in
the ceiling. Only one slot is true."

"Mind: a pellet that hits a wall turns
only if a mirror stands beside it, and
it turns AWAY from that mirror. One
pellet at a time in here - it's glass."
#take ammo 1 noammo
#give ammo 1
#end
:noammo
#give ammo 5
Lantry presses five pellets into your
hand. "Never climb a lighthouse bare."
#end
:lit
#zap touch
#play t+c+e+g+c
$~ KEEPER LANTRY ~

"She's lit! Look at her blaze!"

"And the old warning beams are sweeping
the stair again. Time your climb
between them. If one catches you, it
throws you back to the way in."

"The East Point is in the lamp's cradle
at the top. Go on!"
#end
:touch
"Up the stair! Time it between the
beams."
`,
  })

  // 3 ammo crate
  b.object(4, 10, {
    char: 254,
    color: 0x06,
    code: zzt`
@ammo crate
#end
:touch
#take ammo 1 refill
#give ammo 1
The crate is for empty pockets only.
#end
:refill
#give ammo 5
#play tcde
You take five pellets from the crate.
`,
  })

  // 4 East Point
  b.object(48, 2, {
    char: 26,
    color: 0x0f,
    code: zzt`
@East Point
#end
:touch
#set east
#play i g a b +q d -i b g q a
$** THE EAST POINT **

A needle of warm brass that has soaked
up a hundred years of lamplight. It
points to where the sun comes up.

(The brown passage beside you goes
straight back to Rosehaven.)
#die
`,
  })

  // 5 herald
  b.object(2, 16, {
    char: 219,
    color: 0x07,
    code: zzt`
@herald
The Lamp of Eastmoor. Its light has gone out.
#end
`,
  })

  // 6 passage $6F to B3 (the waystone)
  b.passage(42, 3)

  // 7-10 blink walls (yellow $0E, P2 6), in the spec table's order.
  b.creature(45, 10, { p1: 0 })
  b.creature(49, 10, { p1: 8 })
  b.creature(52, 9, { p1: 4 })
  b.creature(52, 6, { p1: 12 })

  return b.finish()
}
