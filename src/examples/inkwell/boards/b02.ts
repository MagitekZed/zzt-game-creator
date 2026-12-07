/**
 * Board 2: "The Margin of the Map" (spec B02.md). The Legend teaches every map symbol.
 *
 * The road (rows 12-14) runs from the passage to B1 at (4,13) to the Border Gate at (57,13); no
 * shooting is needed. The inkdrop moves only with ?-steps, so its #die is safe (rule 4.1.5).
 *
 * DEVIATIONS:
 *   - Herald moved from the border corner (1,1) to the cache corner (57,7), as char 178 (Normal,
 *     ELEMENTS.PAS 1817) in $0D on the purple Normal cache wall; (1,1) is a Line $0D again. A
 *     non-line object in the line border bent the corner and both neighbours (ElementLineDraw,
 *     ELEMENTS.PAS 398-411), so the corner was misdrawn and gave the herald away; a Normal wall
 *     does not join up, so nothing around (57,7) changes. Still stat 1 (spec 4.6 position;
 *     verify R1-1, engine-confirmed).
 *   - '@The Legend' is '@Legend', so its lookup name is LEGEND, not THE (verify WORLD-1). The
 *     window title loses only the article.
 *   - @inkdrop: the first '?opp seek' is '?rndp opp seek' (still a ? step before #die, rule
 *     4.1.5), so the world also shows the RNDP modifier (verify B02-1, coverage).
 */

import { E, board, stat, tile, zzt } from '../kit'
import type { Board } from '../kit'

// The spec map: ruler rows and the 'NN  ' row prefixes removed; 25 rows of exactly 60 characters.
const MAP = [
  '++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++',
  '+               """""""""""""""""""""""""                  +',
  '+               """""""""""""""""""""""""         %%%%%%%  +',
  '+               """       """""""""""""""         %     %  +',
  '+               """     r """""""""""""""         F ggg %  +',
  '+               """  r    """""""""""""""         %     %  +',
  '+               """       """""""""""""""         %%%%%%2  +',
  '+               """       """""""""""""""                  +',
  '+               """""" """"""""""""""""""  :::::           +',
  '+               """""" """"""""""""""""""    :::::         +',
  '+   1           """""" """"""""""""""""""     ___________  +',
  '+                                                          +',
  '+  P                                        a           Q  +',
  '+                                                          +',
  '+               """"""""""""""" """""""""                  +',
  '+               """"""""""""""" """""""""          3       +',
  '+               """"""""""""""" """""""""                  +',
  '+               """""""""""         """""  :::::::         +',
  '+               """""""""""         """""  :     :         +',
  '+            a  """""""""""       r """""  : g g :         +',
  '+               """""""""""  r      """""  :     :         +',
  '+               """""""""""         """""  :::::::         +',
  '+               """""""""""""""""""""""""                  +',
  '+               """""""""""""""""""""""""                  +',
  '++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++',
]

// The board legend (B02.md "Legend"). ' ', '"', '_', 'a' and 'g' come from the global legend.
const LEGEND = {
  '+': tile(E.LINE, 0x0d), // the map's inked border
  ':': tile(E.BREAKABLE, 0x07), // pencil lines
  '%': tile(E.NORMAL, 0x0d), // the cache with no door
  F: tile(E.FAKE, 0x0d), // the cache's secret side
  r: stat(E.RUFFIAN, { p1: 1, p2: 5, cycle: 1 }), // the scribbles
  P: stat(E.PASSAGE), // to B1
  Q: stat(E.PASSAGE), // to B3 (the Border Gate)
  '1': stat(E.OBJECT), // @Legend
  '2': stat(E.OBJECT), // herald (the cache corner)
  '3': stat(E.OBJECT), // @inkdrop
}

export function buildB02(): Board {
  const b = board(2, MAP, LEGEND)

  b.text(47, 11, 'BORDER GATE', E.TEXT_PURPLE)

  // Stat order: 0 player, 1 herald, 2 Legend, 3 inkdrop, 4-5 passages, 6-9 ruffians.
  b.player() // 0

  b.object(57, 7, {
    // 1: herald, the cache's south-east corner (a Normal wall)
    char: 178,
    color: 0x0d,
    code: zzt`
@herald
The Margin of the Map. Mind the scribbles.
#end
`,
  })

  b.object(5, 11, {
    // 2: @Legend
    char: 240,
    color: 0x0e,
    code: zzt`
@Legend
#end
:touch
$~ THE LEGEND ~

Welcome to the Isle of Quill, little
apprentice. I am this map's Legend: I
say what every mark on it means.

!lore;What happened to the map?
!marks;What do the marks mean?
!gift;Can you spare any supplies?
!;Goodbye.
#end
:lore
$~ The Blot ~

Odile's spilled ink woke up hungry. It
calls itself the Blot. Where it crawls,
the map goes blank: roads, rivers, the
names of things.

It tore the four Cardinal Points out
of the Compass Rose and hid them in the
four corners of the map. Without them
nothing on the Isle knows north from
south, and the Blot hides in the muddle.

Odile went after it. She has not come
back.

Rosehaven is through the Border Gate,
east of here. Set the Points in its
Rose, and it will point the way.

!touch;Ask something else.
#end
:marks
$~ Reading the Map ~

Ink lines are walls. Even the Blot
respects good ink.

Faint pencil lines rub out with a shot.
Hold Shift and press an arrow to shoot.

Hatching is woodland: walk into it and
it clears before you.

A dotted line only LOOKS like a wall.
If a room has no door, lean on it.

Invisible ink is still ink. You will
bump into it before you see it.

Arrows on the water are ferry buoys.
Step onto one the way it points.

!touch;Ask something else.
#end
:gift
#give ammo 10
#zap gift
#play tcegc
Here: ten inkshot pellets. Shoot the
scribbles before they scribble on you!
#end
:gift
I gave you all I had. Mr. Plume the
stationer in Rosehaven sells more.

!touch;Ask something else.
`,
  })

  b.object(52, 16, {
    // 3: @inkdrop
    char: 7,
    color: 0x0d,
    cycle: 2,
    code: zzt`
@inkdrop
#cycle 2
:watch
#if alligned flee
/i
#watch
:flee
#play t-c-d
A drop of ink watches you... then flees.
?rndp opp seek
?opp seek
?opp seek
?opp seek
#die
`,
  })

  b.passage(4, 13) // 4: to B1
  b.passage(57, 13) // 5: to B3

  b.creatures('r') // 6-9: ruffians (25,5) (22,6) (35,20) (30,21)

  return b.finish()
}
