/**
 * Board 1: "Odile's Study" (spec B01.md). The start board: prologue and tutorial.
 *
 * MaxShots 0 ("Can't shoot in this place!"). The herald's window opens on the first tick; the
 * drip then slides west and dies (it only uses ?west, so #die is safe, rule 4.1.5). Smudge takes the
 * windowsill gem and walks two steps north, off the key nook.
 *
 * DEVIATIONS:
 *   - @drip: '?w' is written '?west' (same step, OOP.PAS 128; verify B01-3, coverage), and
 *     '#play t-c-d-c' is '#play t-c-dc': the last '-' did nothing, the octave was already 1
 *     (SOUNDS.PAS 278-282; same notes c2 d1 c1; verify R1-4, lint L105).
 *   - @Smudge: '#go n' is written '#go north' twice (same move, OOP.PAS 119; verify B01-2, coverage).
 *   - Odile's Note heading: 'under the inkwell' is 'beside the inkwell', to agree with the herald's
 *     'A note is pinned beside it.' (verify R1-5 / B01-1).
 *   - '@inkwell' and '@music box' are '@Inkwell' and '@Music box': a window's title is the raw
 *     @ line (OOP.PAS 831-841), so it read 'inkwell'. Lookup names stay INKWELL and MUSIC (read in
 *     upper case, OOP.PAS 61-76; verify X1-2).
 */

import { E, board, stat, tile, zzt } from '../kit'
import type { Board } from '../kit'

// The spec map: ruler rows and the 'NN  ' row prefixes removed; 25 rows of exactly 60 characters.
const MAP = [
  '#1##########################################################',
  '#%%%%%%%%%%%%%%%%%%%%%%%%==========%%%%%%%%%%%%%%%%%%%%%%%%#',
  '#                            g                             #',
  '#                _________________________                 #',
  '#                                                          #',
  '#  ++++++++++++++++++++++ 2                   #######      #',
  '#  +~~""~~~"""~~~"~~wwww+ 3                   #     #      #',
  '#  +~"""~~""~~"~""~~wwww+       4             #  P  #      #',
  '#  +"~~~"""~~"~~~"""wwww+  S                  #     #      #',
  '#  ++++++++++++++++++++++                     #     #      #',
  '#    _________________                        ###D###      #',
  '#%%%%%%%                                                   #',
  '#      %                                                   #',
  '#      %                                                   #',
  '#  ta  %                                                   #',
  '#      F                                                  ##',
  '#  ta  %                                                 5K#',
  '#      %                                                  ##',
  '#      %                                                   #',
  '#      %                     @                             #',
  '#%%%%%%%                                                   #',
  '#                                                          #',
  '#                                                          #',
  '#                                                          #',
  '############################################################',
]

// The board legend (B01.md "Legend"). ' ', '"', '_', '@', 't', 'a' and 'g' come from the global legend.
const LEGEND = {
  '#': tile(E.SOLID, 0x06), // the study walls
  '%': tile(E.NORMAL, 0x06), // bookshelves, atlas shelf
  '=': tile(E.SOLID, 0x09), // window glass
  '+': tile(E.LINE, 0x0b), // the map table
  '~': tile(E.WATER, 0x19), // map decoration
  w: tile(E.SOLID, 0x0f), // the blank Unwritten Corner of the map
  F: tile(E.FAKE, 0x06), // the false atlas shelf
  K: tile(E.KEY, 0x09), // blue key
  D: tile(E.DOOR, 0x1f), // blue door (the map cabinet)
  S: stat(E.SCROLL), // Odile's Note
  P: stat(E.PASSAGE), // to B2
  '1': stat(E.OBJECT), // herald
  '2': stat(E.OBJECT), // @Inkwell
  '3': stat(E.OBJECT), // @drip
  '4': stat(E.OBJECT), // @Music box
  '5': stat(E.OBJECT), // @Smudge
}

export function buildB01(): Board {
  const b = board(1, MAP, LEGEND)

  b.text(18, 4, 'ODILE VENN - CARTOGRAPHER', E.TEXT_BLUE)
  b.text(6, 11, 'THE ISLE OF QUILL', E.TEXT_WHITE)

  // Stat order: 0 player, 1 herald, 2 @drip, 3 @Inkwell, 4 @Music box, 5 @Smudge, 6 Note, 7 passage.
  b.player() // 0

  b.object(2, 1, {
    // 1: herald
    char: 219,
    color: 0x06,
    code: zzt`
@Odile's Study
The study is cold. Odile's chair is
empty, and her great map of the Isle of
Quill still glistens, wet.

Her inkwell lies tipped on its side.
Every drop of ink is gone.

A note is pinned beside it.
#end
`,
  })

  b.object(27, 7, {
    // 2: @drip
    char: 249,
    color: 0x0d,
    cycle: 6,
    code: zzt`
@drip
#cycle 6
/i
/i
?west
#play t-c-dc
#die
`,
  })

  b.object(27, 6, {
    // 3: @Inkwell
    char: 233,
    color: 0x09,
    code: zzt`
@Inkwell
#end
:touch
Odile's inkwell, bone dry. Every drop
crawled out of it and into the map.
`,
  })

  b.object(33, 8, {
    // 4: @Music box
    char: 14,
    color: 0x0e,
    code: zzt`
@Music box
#end
:touch
#play i c e g +q c -i b a
$~ Odile's music box ~

It plays the tune Odile always hums
while she draws... and stops halfway.

Four pins are missing from the drum.
`,
  })

  b.object(58, 17, {
    // 5: @Smudge
    char: 99,
    color: 0x07,
    code: zzt`
@Smudge
#end
:touch
#take gems 1 nogem
#play t+c-a+c
Smudge snatches the gem, bats it under
the rug, and strolls off, tail high.
The key nook is clear.
#zap touch
#go north
#go north
#end
:nogem
Smudge is sprawled across the key nook
and will not budge.

Her eyes keep sliding to something that
glitters on the windowsill.
#end
:touch
Smudge purrs and headbutts your hand.
`,
  })

  b.scroll(28, 9, {
    // 6: Odile's Note
    code: zzt`
$~ A note beside the inkwell ~

Apprentice -

I knocked my inkwell over tonight. The
spilled ink did not soak in. It WOKE.
It slid across the desk and into the
map, and it began to eat.

Roads. Rivers. Names. All gone white.

I call it the Blot. It has torn the
four Cardinal Points out of the Compass
Rose in Rosehaven and hidden them, so
the map cannot tell north from south.

I am going in after it. Do not follow.

If you follow anyway (you will, I know
you), find the four Points and set them
in the Rose. It will show you the way.

Smudge has the cabinet key. She can be
bribed. Everyone can be bribed.

My spare candles and pellets are
behind the atlas shelf - the middle
one, on the west wall.

                           - Odile
`,
  })

  b.passage(50, 8) // 7

  return b.finish()
}
