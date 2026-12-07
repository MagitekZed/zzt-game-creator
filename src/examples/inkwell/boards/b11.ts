/**
 * Board 11: "The Spill" (spec B11.md).
 *
 * Slime (crawling ink) creeps from three inkwell basins down 1-wide channels toward the gallery.
 * The player stoppers two wells by touching the corks (@cork and its #bind stub) and seats the
 * jammed third cork with a bomb (`:bombed`). @blank counts the corks with a #zap gate (three
 * `:cork` labels) and opens the Blank with `#change white solid empty`.
 *
 * DEVIATIONS:
 *   - @blank has Cycle 1 (was the default 3). A #send only points @blank's DataPos at the first
 *     live ':cork'; the #zap happens when @blank runs (OOP.PAS 487-515, 702-711). At Cycle 3, two
 *     cork sends between @blank's ticks counted once, and with all corks dead the Blank never
 *     opened: a soft-lock (verify R4-1, reproduced in the engine). @blank is stat 1, so at Cycle 1
 *     it runs first in every tick (GAME.PAS 1569-1575); the corks keep consecutive indices from 4
 *     (stats 0-3 are never removed), so at most one cork sends per tick and @blank counts it on
 *     the next. Its program starts with #end, so the extra ticks cost nothing.
 *   - @blank's last ':cork' also runs '#change purple slime purple breakable', so 'the crawling ink
 *     stops crawling' is true: nothing else stops the slime (ELEMENTS.PAS 726-766; verify R4-4,
 *     engine-confirmed). Safe under rule 4.1.2: @blank is stat 1 and every slime stat is higher.
 *     Slime is the only slime on B11 (add 'purple slime' to the spec 4.4 table).
 *   - Odile's Voice waits for the page: '#end' and ':speak' after '#cycle 2', and the page (the
 *     forced read in the neck) ends with '#send odile:speak' (scrolls may #send, rule 4.1.9).
 *     Before, the Voice's plea opened within 2 ticks of the first step, before the player could
 *     read the confession (spec 2.5.1, walkthrough step 10; verify B11-1). Lookup name ODILE,
 *     unlocked.
 *   - The last page adds the line 'A finished map has nowhere left to go.' before 'If the ink ate
 *     the map', so the Blot's B12 speech really is 'Odile's own words, from her journal' (spec
 *     2.5.2; verify R4-5 / B12-1: no journal page held them). The page is a forced read, so the
 *     echo always lands; no existing line is reworded.
 *   - @bomb crate: '#if not blocked s' is written '#if not blocked south' (same, OOP.PAS 122; verify
 *     B11-2, coverage). The '#put s' keeps the short form: it is the world's only use of S.
 *   - '@blank', '@cork' and '@stuck cork' are '@Blank', '@Cork' and '@Stuck cork': a window's
 *     title is the raw @ line (OOP.PAS 831-841), so the windows read 'blank', 'cork' and 'stuck
 *     cork'. Lookup names stay BLANK, CORK and STUCK (upper case, OOP.PAS 61-76), so 'blank:cork'
 *     and '#bind cork' still resolve (verify X1-2).
 */

import { E, board, stat, tile, zzt } from '../kit'
import type { Board } from '../kit'

// The spec map: ruler rows and the 'NN  ' row prefixes removed; 25 rows of exactly 60 characters.
const MAP = [
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%   %%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%   %%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%% Y %%%%%%% Y %%%%%%1www%%%%%%%%%%%%%%% Y %%%%%%%%%%%',
  '%%%%%%%%   %%%%%%%   %%%%%%%   %%%%%%%%%%%%%%%   %%%%%%%%%%%',
  '%%%%%%%%% %%%%%%%%% %%%%%%%%   %%%%%%%%%%%%%%%% %%%%%%%%%%%%',
  '%%%%%%%%% %%%%%%%%% %%%%%%%%   %%%%%%%%%%%%%%%% %%%%%%%%%%%%',
  '%%%%%%%%% %%%%%%%%% %%%%%%%%   %%%%%%%%%%%%%%%% %%%%%%%%%%%%',
  '%%%%%%%%% %%%%%%%%% %%%%%%%%   %%%%%%%%%%%%%%%% %%%%%%%%%%%%',
  '%%%%%%%%% %%%%%%%%% %%%%%%%%   %%%%%%%%%%%%%%%% %%%%%%%%%%%%',
  '%%%%%%%%% %%%%%%%%% %%%%%%%%   %%%%%%%%%%%%%%%% %%%%%%%%%%%%',
  '%%%%%%%%% %%%%%%%%% %%%%%%%%   %%%%%%%%%%%%%%%% %%%%%%%%%%%%',
  '%%%%%%%%% %%%%%%%%% %%%%%%%%   %%%%%%%%%%%%%%%% %%%%%%%%%%%%',
  '%%%%%%%%% k%%%%%%%% k%%%%%%%   %%%%%%%%%%%%%%%% j%%%%%4%%%%%',
  '%%                                                        %%',
  '%%                                   a   g                %%',
  '%%                                           B     B      %%',
  '%%                     g                                  %%',
  '%2           a                   g                     a  %%',
  '%%                                                        %%',
  '%%%%%S%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%       %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%   X   %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%       %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
]

// The board legend: only what B11.md's Legend adds to or overrides in the global legend.
// ' ', 'a', 'g' come from the global legend.
const LEGEND = {
  '%': tile(E.NORMAL, 0x06), // rock
  w: tile(E.SOLID, 0x0f), // the Blank: the only white Solids on the board
  Y: stat(E.SLIME, { color: 0x0d, cycle: 3 }), // crawling ink; P2 (speed) per well
  k: stat(E.OBJECT), // @cork and its #bind stub
  j: stat(E.OBJECT), // @stuck cork
  B: stat(E.BOMB, { color: 0x0f, p1: 0 }), // Odile's blotting bombs (unlit)
  S: stat(E.SCROLL), // the last page of Odile's journal
  X: stat(E.PASSAGE), // $5F to B3
  '1': stat(E.OBJECT), // @blank keeper
  '2': stat(E.OBJECT), // Odile's Voice
  '4': stat(E.OBJECT), // @bomb crate
}

export function buildB11(): Board {
  const b = board(11, MAP, LEGEND)

  // Stats, in the spec's stat order.
  b.player() // 0

  b.object(28, 3, {
    // 1: Cycle 1, so it counts every cork send (see DEVIATIONS)
    char: 219,
    color: 0x06,
    cycle: 1,
    code: zzt`
@Blank
#end
:cork
#zap cork
#play t+c
One inkwell stoppered. Two to go.
#end
:cork
#zap cork
#play t+c+e
Two inkwells stoppered. One more!
#end
:cork
#play s--c-c-c
$~ THE BLANK ~

The last inkwell is stoppered, and the
crawling ink stops crawling.

To the north, the blank paper peels
back like a turned page.
#change purple slime purple breakable
#change white solid empty
#end
`,
  })

  b.object(2, 18, {
    // 2
    char: 219,
    color: 0x06,
    cycle: 2,
    code: zzt`
@Odile's Voice
#cycle 2
#end
:speak
#play q-c+c-c
$~ A VOICE FROM THE NORTH ~

"Apprentice? Is that YOU? Go home!"

"...No. No, I'm sorry. Help me. The
ink is crawling out of my three
inkwells, up along the north wall."

"Touch the ink while it crawls, and it
dries hard. Then stopper each inkwell:
the corks are beside them. The third
cork is stuck fast, and my blotting
bombs lie next to it. Touch a bomb once
to light it - and RUN."
:listen
#take ammo 1 pellets
#give ammo 1
#idle
#idle
#listen
:pellets
#give ammo 5
A far voice: "Catch, apprentice!" (+5)
#idle
#listen
`,
  })

  b.object(55, 13, {
    // 3
    char: 219,
    color: 0x06,
    cycle: 6,
    code: zzt`
@bomb crate
#cycle 6
:check
#if any bomb waiting
#if not blocked south put s white bomb
:waiting
#idle
#check
`,
  })

  b.object(11, 13, {
    // 4
    char: 9,
    color: 0x06,
    code: zzt`
@Cork
#end
:touch
#play t+c-c
You twist the cork hard into the
inkwell's throat. It holds.
#send blank:cork
#die
`,
  })

  b.bind(21, 13, 'cork', { char: 9, color: 0x06 }) // 5

  b.object(49, 13, {
    // 6
    char: 9,
    color: 0x06,
    code: zzt`
@Stuck cork
#end
:touch
This cork is jammed solid with dried
ink. It will take a real bang to seat
it. (Odile's bombs are right here.)
#end
:bombed
#play t--c+c
BANG! The blast slams the stuck cork
home.
#send blank:cork
#die
`,
  })

  b.scroll(6, 20, {
    // 7
    code: zzt`
$~ The last page of Odile's journal ~

I did not knock the inkwell over.

I tipped it. On purpose.

A finished map has nowhere left to go.
If the ink ate the map, I would never
have to finish it - never have to put
down my pen and be done.

But it is hungry, and it is growing,
and now it is eating its way toward the
corner. Toward ME.

Apprentice, if you are reading this:
I am so sorry.
#send odile:speak
`,
  })

  b.passage(6, 22) // 8

  b.creature(46, 16) // 9  bomb
  b.creature(52, 16) // 10 bomb

  b.creature(10, 3, { p2: 6 }) // 11 slime
  b.creature(20, 3, { p2: 7 }) // 12 slime
  b.creature(48, 3, { p2: 8 }) // 13 slime

  return b.finish()
}
