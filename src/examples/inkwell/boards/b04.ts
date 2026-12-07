/**
 * Board 4: "The Frosted Reach - the Ice Lock" (spec B04.md).
 *
 * North region, part 1: the Ice Lock slider puzzle with the Frost Lever reset, bears and pines.
 * The lever's #change empties every slider and boulder on the board (spec 4.4: the three floes
 * and the boulder are the only ones), then #all:refreeze makes the spawners #put them back.
 * The spawners come before the bears in stat order, so a #put that lands on a bear can never
 * shift a spawner (rule 4.1.2).
 *
 * DEVIATIONS:
 *   - Frost Lever: '#play t--cdc-c' is '#play t-cdc-c'. The octave stops at 1 (SOUNDS.PAS
 *     278-282), so the last '-' did nothing and the phrase never dropped; now c d c at octave 2
 *     and a final low c (verify R2-3, engine-confirmed).
 *
 * NOTE (no build change; verify R2-1, engine-confirmed): spec 9 #6 says row 6 and column 30 can
 * never be sealed. The east floe can be shoved back onto (31,6), cutting the pocket (31..32,3..5)
 * off from row 6, Ansel and the lever (ElementPushablePush, ELEMENTS.PAS 894-918). It is not a
 * soft-lock: the plug can always be pushed west from (31,3), so the way north to B5 (and B5's
 * waystone home) stays open. Read 9 #6 as: row 6 west of x 31 and column 30 can never be sealed.
 */

import { E, board, stat, tile, zzt } from '../kit'
import type { Allowance, Board } from '../kit'

// The spec map: ruler rows and the 'NN  ' row prefixes removed; 25 rows of exactly 60 characters.
const MAP = [
  '############################# ##############################',
  '#h########################### ##############################',
  '###########################  -  ############################',
  '########################### #C  ############################',
  '##########################A|#B|o ###########################',
  '#########################      R############################',
  '############################# ##############################',
  '############################# ##############################',
  '#                                                          #',
  '#                         1     2  ________                #',
  '# """""""                                          """"""" #',
  '# """"""" g                             """""""    """"""" #',
  '# """""""                               """""""    """"""" #',
  '# """""""                               """""""    """"""" #',
  '#            """""                     S"""""""            #',
  '#    b       """""                                     b   #',
  '#            """""                         g         b     #',
  '#  """""""""                                               #',
  '#  """""""""                                   """"""""""  #',
  '#  """""""""       """"""                      """"""""""  #',
  '#  """""""""  g    """"""                      """"""""""  #',
  '#  """""""""       """"""          N           """"""""""  #',
  '#                  """"""                      """"""""""  #',
  '#                                                          #',
  '############################   #############################',
]

const LEGEND = {
  '#': tile(E.SOLID, 0x0f), // cliff and lock walls
  '|': tile(E.SLIDER_NS, 0x0b), // the floes
  '-': tile(E.SLIDER_EW, 0x0b), // the plug floe
  o: tile(E.BOULDER, 0x0f),
  A: stat(E.OBJECT), // @nsspawn
  B: stat(E.OBJECT), // its #bind stub
  C: stat(E.OBJECT), // @ewspawn
  R: stat(E.OBJECT), // @rockspawn
  b: stat(E.BEAR, { p1: 5, cycle: 3 }),
  S: stat(E.SCROLL), // journal page 1
  N: stat(E.PASSAGE), // $7F to B3
  '1': stat(E.OBJECT), // Ansel
  '2': stat(E.OBJECT), // Frost Lever
  h: stat(E.OBJECT), // herald
}

export const ALLOW: readonly Allowance[] = []

export function buildB04(): Board {
  const b = board(4, MAP, LEGEND)

  b.text(36, 10, 'ICE LOCK', E.TEXT_BLUE)

  b.player() // 0

  // 1 @nsspawn, 2 its stub, 3 @ewspawn, 4 @rockspawn: they look like lock walls.
  b.object(27, 5, {
    char: 219,
    color: 0x0f,
    cycle: 1,
    code: zzt`
@nsspawn
#end
:refreeze
#put e cyan sliderns
#end
`,
  })
  b.bind(30, 5, 'nsspawn', { char: 219, color: 0x0f, cycle: 1 })
  b.object(30, 4, {
    char: 219,
    color: 0x0f,
    cycle: 1,
    code: zzt`
@ewspawn
#end
:refreeze
#put n cyan sliderew
#end
`,
  })
  b.object(32, 6, {
    char: 219,
    color: 0x0f,
    cycle: 1,
    code: zzt`
@rockspawn
#end
:refreeze
#put n white boulder
#end
`,
  })

  // 5 Frost Lever
  b.object(33, 10, {
    char: 21,
    color: 0x0b,
    code: zzt`
@Frost Lever
#end
:touch
A frost-rimed lever. Its tag reads:
"REFREEZE - puts every floe and boulder
in the Ice Lock back where it began."

!pull;Pull the lever.
!;Leave it alone.
#end
:pull
#play t-cdc-c
#change sliderns empty
#change sliderew empty
#change boulder empty
#all:refreeze
The ice groans, and the floes refreeze.
`,
  })

  // 6 Ansel
  b.object(27, 10, {
    char: 2,
    color: 0x0f,
    code: zzt`
@Floe-Warden Ansel
#end
:touch
$~ FLOE-WARDEN ANSEL ~

"The Ice Lock is the only road north.
The Blot shoved the floes about, and
now the gap is plugged."

"Mind the grooves. An up-down floe
slides only north or south. A flat
floe slides only east or west. A
boulder rolls any way you shove it."

"Shove each thing ONE step and think
before the second shove. Jammed? Pull
my Frost Lever: it puts every floe and
boulder back where it started."
`,
  })

  // 7 herald
  b.object(2, 2, {
    char: 219,
    color: 0x0f,
    code: zzt`
@herald
The Frosted Reach. Ice creaks under the snow.
#end
`,
  })

  // 8 journal page 1
  b.scroll(40, 15, {
    code: zzt`
$~ A page from Odile's journal ~

Thirty years on one map, and only the
Unwritten Corner is left to draw.

I have saved it for last for so long
that now it frightens me.
`,
  })

  // 9 passage $7F to B3
  b.passage(36, 22)

  // 10-12 bears, reading order: (6,16), (56,16), (54,17)
  b.creatures('b')

  return b.finish()
}
