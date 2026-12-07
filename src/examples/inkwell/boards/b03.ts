/**
 * Board 3: "Rosehaven, Town of the Compass" (spec B03.md). The hub.
 *
 * Exits on all four sides (spans x 29..31 and y 12..14 are floor) and five passages. Once all four
 * Point flags are set, the Compass Rose plays the whole tune, sets ROSE and sends seal:split; the seal
 * (44,17) dies and opens the blank chamber around the passage to B11 at (44,19).
 *
 * DEVIATIONS:
 *   - @Mr. Plume ':pity' restructured so each branch shows only its own lines. With 0 ammo the
 *     old ':noammo' jumped back to ':candles', so a player with torches got the free pellets AND
 *     "Broke? You look well supplied to me!" in one window (#take's else-jump, OOP.PAS 655-691;
 *     verify R1-2 / B03-1, engine-confirmed). ':noammo' now checks torches itself and the
 *     ':candles' label is gone. The candle line opens 'Here, take a candle.' instead of 'And take
 *     a candle.', because with ammo but no torches it is the first line of its window.
 *   - @seal: label ':open' is ':split' (the Rose sends seal:split), so no label is shared with
 *     an official world (BRIEF 3; verify WORLD-2). Its '#play t--c-c-c' is '#play tc-c-c':
 *     the octave stops at 1 (SOUNDS.PAS 278-282), so the old line played three equal low Cs;
 *     now the three Cs fall an octave each (verify R1-4, lint L105).
 *   - @Surveyor Gale: '#walk e' is written '#walk east' (same, OOP.PAS 125; verify B03-2, coverage).
 */

import { E, board, stat, tile, zzt } from '../kit'
import type { Board } from '../kit'

// The spec map: ruler rows and the 'NN  ' row prefixes removed; 25 rows of exactly 60 characters.
const MAP = [
  '#h##########################   #############################',
  '#  _____        _________                     _______      #',
  '# %%%%%%%%%%%%%           N                 %%%%%%%%%%%%%  #',
  '# %           %                             % ========= %  #',
  '# %     6     %                _____________%     7     %  #',
  '# %           %                             %           %  #',
  '# %           %                             %           %  #',
  '# %%%%%% %%%%%%       ++++++   ++++++       %%%%%% %%%%%%  #',
  '#                     +             +                      #',
  '#  _________          +             +     ______________   #',
  '#                     +      2      +                      #',
  '                                                            ',
  '                          5  1  3                           ',
  '                                                            ',
  '#    +++++++ +++++++  +      4      +                      #',
  '#    +9            +  +             +                   E  #',
  '#    + &&&&&&&&&&& +  +             +    ww8ww             #',
  '#    + &&&&&&&&&&& +  ++++++   ++++++    w   w             #',
  '#    + &&&&&&&&&&& +                     w X w             #',
  '#    + &&&&&&&&&&& +                     w   w             #',
  '#    +             +                     wwwww             #',
  '#    +++++++ +++++++                                       #',
  '#  Q                      S     __________                 #',
  '#                                                          #',
  '############################   #############################',
]

const RING_LINE = tile(E.LINE, 0x0e) // the ring around the Rose (x 23..37, y 8..18)
const FENCE_LINE = tile(E.LINE, 0x02) // the green's fence (x 6..20, y 15..22)

// The board legend (B03.md "Legend"). ' ', '_' and '&' (Normal green $0A) come from the global legend.
// 'E' is the passage to B6 here, not an energizer.
const LEGEND = {
  '#': tile(E.SOLID, 0x07), // the town wall
  '%': tile(E.NORMAL, 0x06), // houses
  '=': tile(E.NORMAL, 0x0b), // Plume's shelves
  '+': (x: number) => (x <= 20 ? FENCE_LINE : RING_LINE),
  w: tile(E.NORMAL, 0x0f), // the blank chamber
  Q: stat(E.PASSAGE), // to B2
  N: stat(E.PASSAGE), // to B4
  E: stat(E.PASSAGE), // to B6
  S: stat(E.PASSAGE), // to B8
  X: stat(E.PASSAGE), // to B11
  '1': stat(E.OBJECT), // @Compass Rose
  '2': stat(E.OBJECT), // @nsock
  '3': stat(E.OBJECT), // @esock
  '4': stat(E.OBJECT), // @ssock
  '5': stat(E.OBJECT), // @wsock
  '6': stat(E.OBJECT), // @Mayor Brack
  '7': stat(E.OBJECT), // @Mr. Plume
  '8': stat(E.OBJECT), // @seal
  '9': stat(E.OBJECT), // @Surveyor Gale
  h: stat(E.OBJECT), // herald
}

/** A socket: char 9 (empty ring) until :lit sets its arrow char. */
function socket(name: string, arrow: number): string {
  return zzt`
@${name}
#end
:lit
#zap lit
#char ${arrow}
#play t+c+g
#end
`
}

export function buildB03(): Board {
  const b = board(3, MAP, LEGEND)

  b.text(4, 2, 'MAYOR', E.TEXT_RED)
  b.text(47, 2, "PLUME'S", E.TEXT_CYAN)
  b.text(32, 5, 'FROSTED REACH', E.TEXT_BLUE)
  b.text(43, 10, 'PRINTING WORKS', E.TEXT_YELLOW)
  b.text(33, 23, 'THE INKSEA', E.TEXT_CYAN)
  b.text(4, 10, 'HATCHWOOD', E.TEXT_GREEN)
  b.text(17, 2, 'ROSEHAVEN', E.TEXT_RED)

  // Stat order: 0 player, 1 Compass Rose, 2-5 sockets, 6 @seal, 7 Mayor, 8 Plume, 9 Surveyor,
  // 10 herald, 11-15 passages.
  b.player() // 0

  b.object(30, 13, {
    // 1: @Compass Rose
    char: 197,
    color: 0x0f,
    code: zzt`
@Compass Rose
#end
:touch
#if north nsock:lit
#if east esock:lit
#if south ssock:lit
#if west wsock:lit
#if north if east if south if west then setpoints
#play t-c+c
The Compass Rose turns idly. It cannot
settle until all four Cardinal Points
are set in its sockets.
#end
:setpoints
#zap touch
#clear north
#clear east
#clear south
#clear west
#set rose
#send seal:split
#play i c e g +q c -i b a q g
#play i g a b +q d -i b g q a
#play i a g e q f i e d q e
#play i d e f q g i e d h c
#char 15
$~ THE COMPASS ROSE ~

You set the four Points in their
sockets. Click. Click. Click. Click.

The Rose spins, slower and slower, and
stops - pointing at the bare corner of
the map, where the paper is darker
than paper should be.

The blank seal by the Rose splits open.

Then, from somewhere past the edge of
the paper, faint as a pencil line:

"Don't follow me, apprentice. Leave the
corner blank. Please."

That was Odile's voice.
#end
:touch
The Rose points steadily at the
Unwritten Corner. The seal is open.
`,
  })

  b.object(30, 11, { char: 9, color: 0x0f, code: socket('nsock', 24) }) // 2
  b.object(33, 13, { char: 9, color: 0x0f, code: socket('esock', 26) }) // 3
  b.object(30, 15, { char: 9, color: 0x0f, code: socket('ssock', 25) }) // 4
  b.object(27, 13, { char: 9, color: 0x0f, code: socket('wsock', 27) }) // 5

  b.object(44, 17, {
    // 6: @seal, in the chamber's top wall (Under = Empty)
    char: 177,
    color: 0x0f,
    code: zzt`
@seal
#end
:touch
A seal of blank paper. Nothing written
here can be crossed.
#end
:split
#play tc-c-c
#die
`,
  })

  b.object(9, 5, {
    // 7: @Mayor Brack
    char: 2,
    color: 0x0e,
    code: zzt`
@Mayor Brack
#end
:touch
#if rose roseset
#if north if east if south if west allfour
#greet
:greet
$~ MAYOR TESSALY BRACK ~

"Odile's apprentice! Thank the ink.
Half my town is blank paper and the
other half is lost. Without the four
Cardinal Points even our weathervane
spins like a top."

"Take these gems. Plume will trade you
pellets and candles for them."
#give gems 3
#zap greet
#hints
:greet
"Still here, apprentice? Off you go!"
:hints
#if not north nhint
:askeast
#if not east ehint
:asksouth
#if not south shint
:askwest
#if not west whint
#end
:nhint
NORTH: the floes of the Ice Lock only
slide along their grooves.
#askeast
:ehint
EAST: something has jammed the great
press at the Printing Works.
#asksouth
:shint
SOUTH: a ferry buoy carries you if you
step on it the way its arrow points.
#askwest
:whint
WEST: the Hatchwood beasts have gone
wild, and the Gnomon sees in lines.
#end
:allfour
"All four Points! Quick - set them in
the Rose, in the middle of town!"
#end
:roseset
"The Rose points at the Unwritten
Corner, and Odile says DON'T follow?
People say that when they most need
finding. Go on, apprentice."
#end
`,
  })

  b.object(51, 5, {
    // 8: @Mr. Plume
    char: 2,
    color: 0x0b,
    code: zzt`
@Mr. Plume
#end
:touch
$Plume's Stationery
"Ink, light and courage - priced fair!"

!ammo;Five inkshot pellets .... 1 gem
!torch;A candle-torch ......... 2 gems
!tea;Pot of tea (+25 health) . 3 gems
!pity;"I'm broke, Mr. Plume..."
!;Just looking.
#end
:ammo
#take gems 1 poor
#give ammo 5
#play tcde
Plume twists five pellets into a paper.
#end
:torch
#take gems 2 poor
#give torches 1
#play tcde
Plume wraps you a candle-torch.
#end
:tea
#take gems 3 poor
#give health 25
#play tc+c
You drink the tea and feel much better.
#end
:poor
"Not enough gems, I'm afraid."
#end
:pity
#take ammo 1 noammo
#give ammo 1
#take torches 1 notorch
#give torches 1
"Broke? You look well supplied to me!"
#end
:noammo
#give ammo 5
"Five pellets on the house. Don't tell."
#take torches 1 notorch
#give torches 1
#end
:notorch
#give torches 1
"Here, take a candle. The dark is no
place to be stingy."
#end
`,
  })

  b.object(7, 16, {
    // 9: @Surveyor Gale
    char: 2,
    color: 0x0a,
    code: zzt`
@Surveyor Gale
#walk east
#end
:thud
#walk cw flow
#end
:touch
"Hm? Oh! Re-measuring the streets. The
Blot ate three of them last night. I
keep walking them so they remember how
long they are."
`,
  })

  b.object(2, 1, {
    // 10: herald
    char: 219,
    color: 0x07,
    code: zzt`
@herald
Rosehaven, Town of the Compass.
#end
`,
  })

  // 11-15: passages, in spec §5 order.
  b.passage(4, 23) // 11: $2F to B2
  b.passage(27, 3) // 12: $7F to B4
  b.passage(57, 16) // 13: $6F to B6
  b.passage(27, 23) // 14: $3F to B8
  b.passage(44, 19) // 15: $5F to B11

  return b.finish()
}
