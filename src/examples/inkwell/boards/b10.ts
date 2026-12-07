/**
 * Board 10: "Hatchwood and the Sundial Garden" (spec B10.md).
 *
 * The west region on one board: lions and tigers in the hatching (forest blocks bullets and beasts,
 * so they stay in their glades until you cut a way in), wild honey (energizer), the red key and
 * gate, and a stealth approach to the Gnomon. The Gnomon checks #if contact before #if alligned,
 * so stepping next to it never draws a point-blank shot.
 *
 * The Gnomon is stat 1, lower than the three spinning guns (6-8): its #change spinninggun green
 * normal removes only higher stats, so its own slot does not move (GAME.PAS 927-968, rule 4.1.2).
 * The guns are the only spinning guns and the gate the only red door on the board (spec §4.4).
 *
 * DEVIATIONS:
 *   - The star guns at (5,7) and (5,19) have P1 8 (was 2). With P1 2, two times in three a firing
 *     gun shot a star in a random direction wherever the player was (ELEMENTS.PAS 426-441), and
 *     the homing stars (P2 100, GAME.PAS 1256; not Destructible) filled the garden: about 14 alive
 *     when the gate opens, and engine runs of the stealth approach lost 60-100 health. Random(9)
 *     <= 8 always holds, so the guns now fire only when the player is within 2 rows or columns of
 *     them, as the Gardener's 'thorn-spitters by the walls' says (verify R3-1, engine-confirmed on
 *     a test copy that started at the gate: 0 stars, no damage). The bullet gun (25,19) is
 *     unchanged. That alone was not enough; see the next entry.
 *   - Two more hour-stones (Solid $07) at (6,7) and (6,19), on the star guns' east muzzles (both
 *     were Empty; off the Gnomon's row 13 and column 15). With P1 8 a gun still aimed east at a
 *     player anywhere in its rows (Difference(Y) <= 2, no distance check; ELEMENTS.PAS 426-438):
 *     rows 17-21 hold the far glade and the red key, rows 5-9 Brannoch's hut. The homing stars
 *     then waited behind the gate (engine run: 9 alive at the gate, player killed inside; probe:
 *     7-10 alive, mean 60 health lost at a slow pace). An east shot now fails on the stone
 *     (BoardShoot, GAME.PAS 1246-1274), so the guns fire only N/S at a player in columns 3-7 or W
 *     at one in columns 2-4: truly 'by the walls' (probe: 0 stars at the gate, mean 0-2 health
 *     lost; verify C1-1, X1-1). The stones extend the NW and SW arms of the dial.
 *   - '@The Gnomon' is '@Gnomon', so its lookup name is GNOMON, not THE (verify WORLD-1). The
 *     window title loses only the article.
 */

import { E, board, stat, tile, zzt } from '../kit'
import type { Allowance, Board } from '../kit'

// The spec map: ruler rows and the 'NN  ' row prefixes removed; 25 rows of exactly 60 characters.
const MAP = [
  '#h##########################################################',
  '#    __________________      &"""""""""""""""""""""""""""""#',
  '# g                        g &"""       """"""""%%%%%%%%%""#',
  '#&&&&&&&&&&&&&& &&&&&&&&&&&&&&""" l     """"""""%     a %""#',
  '#                            &"""   E   """"""""%  1    %""#',
  '#                            &"""       """"""""%     S %""#',
  '#   Gx                       &"""     l """"""""% a     %""#',
  '#     x               x      &""""""""""""""""""%%%% %%%%""#',
  '#         x       x          &"""""""""""""""""""""" """"""#',
  '#                            &"""""""""""""""""""""" """"""#',
  '#           x   x            &"""""""""""""""""""""" """"""#',
  '#                            &"""""""""""""""""""           ',
  '#       x     2     x     s  D"""""""""""""""""""           ',
  '#                            &"""""""""""""""""""           ',
  '#           x   x            &"""""""""""""""""""""""""""""#',
  '#                            &"""""""""""""""""""""""""""""#',
  '#         x       x          &""        """      """"""""""#',
  '#     x               x      &"" l   T  """ g    """"""""""#',
  '#   Gx                  G    &""        """   T  """"""""""#',
  '#                            &""   K    """    g """"""""""#',
  '#                            &""      l """      """"""""""#',
  '#&&&&&&&&&&&&&& &&&&&&&&&&&&&&""        """""""""""""""""""#',
  '# g                        g &"""""""""""""""""""""""""""""#',
  '#                            &"""""""""""""""""""""""""""""#',
  '############################################################',
]

// The board legend: only what B10.md's Legend adds to or overrides in the global legend.
// '"' Forest, '&' green hedge, 'E' energizer (wild honey), 'a' ammo and 'g' gems come from the global legend.
const LEGEND = {
  '#': tile(E.SOLID, 0x02), // border
  '%': tile(E.NORMAL, 0x06), // the ranger's hut
  x: tile(E.SOLID, 0x07), // hour-stones
  D: tile(E.DOOR, 0x4f), // the sundial gate
  K: tile(E.KEY, 0x0c),
  l: stat(E.LION, { p1: 3, cycle: 2 }),
  T: stat(E.TIGER, { p1: 3, p2: 2, cycle: 2 }),
  G: stat(E.SPINNING_GUN, { color: 0x0c, p1: 2, cycle: 2 }),
  S: stat(E.SCROLL), // journal page 4
  s: stat(E.SCROLL), // Gardener's Warning
  '1': stat(E.OBJECT), // Brannoch
  '2': stat(E.OBJECT), // The Gnomon
  h: stat(E.OBJECT), // herald
}

export const ALLOW: readonly Allowance[] = []

export function buildB10(): Board {
  const b = board(10, MAP, LEGEND)

  b.text(6, 2, 'THE SUNDIAL GARDEN', E.TEXT_GREEN)

  b.player() // 0

  b.object(15, 13, {
    // 1: lower than every spinning gun (rule 4.1.2)
    char: 24,
    color: 0x07,
    cycle: 3,
    code: zzt`
@Gnomon
#cycle 3
:watch
#if contact yield
#if alligned shoot seek
#idle
#watch
:touch
:yield
#zap touch
#play h-c+c-g
#change spinninggun green normal
$~ THE GNOMON ~

"Stop." The stone knight's head grinds
round to face you.

"None have reached my dial unseen.
Well... nearly unseen."

"The Blot plucked my Point from the
dial, and I could not stop it. I have
watched every row and every column
since, waiting for someone clever."

"The thorn-spitters sleep now. Take
the West Point, apprentice of the
diagonals."
#set west
#play i d e f q g i e d h c
$** THE WEST POINT **

A needle of old green bronze from the
sundial's heart. It points to where
the sun goes down.
#end
:touch
"Go well, apprentice of the diagonals."
`,
  })

  b.object(52, 5, {
    // 2
    char: 2,
    color: 0x0a,
    code: zzt`
@Brannoch the Ranger
#end
:touch
#if not any red door gateopen
$~ RANGER BRANNOCH ~

"The Blot's splatter woke the margin
sketches. Lions and tigers, drawn in a
hurry and cross about it."

"The Sundial gate in the great hedge is
red-locked. The key fell in the far
glade, south-west of here. Cut through
the hatching: it hides you and stops
their shots."

"Wild honey grows in the north glade.
Eat it, and the beasts flee from you -
touch one then and it pops."
#end
:gateopen
"Gate's open, I see. Mind the Gnomon:
it sees down every row and column."
#end
:energize
#play tc+c
Brannoch laughs: "Ha! Now they run!"
#end
`,
  })

  b.object(2, 1, {
    // 3: herald (part of the border)
    char: 219,
    color: 0x02,
    code: zzt`
@herald
Hatchwood. Something growls in the hatching.
#end
`,
  })

  b.scroll(55, 6, {
    // 4: journal page 4
    code: zzt`
$~ A page from Odile's journal ~

Tonight I will finish the map.

Or I will make sure that I never
have to.
`,
  })

  b.scroll(27, 13, {
    // 5: Gardener's Warning
    code: zzt`
$~ GARDENER'S WARNING ~

THE GNOMON NEVER SLEEPS.

It sees straight along every row and
every column of the garden, and it
shoots what it sees. Its stone is slow
to turn, though.

Come at it slant-wise, from stone to
stone, and it will not see you until
you stand at its very foot.

Mind the thorn-spitters by the walls.
`,
  })

  // 6-8: spinning guns. (5,7) and (5,19) fire stars (P2 $82) and only at a nearby player (P1 8),
  // never east: the hour-stones at (6,7) and (6,19) block that muzzle. (25,19) fires bullets (P2 $02).
  b.creature(5, 7, { p2: 0x82, p1: 8 })
  b.creature(5, 19, { p2: 0x82, p1: 8 })
  b.creature(25, 19, { p2: 0x02 })

  // 9-12: lions, 13-14: tigers, in reading order.
  b.creatures('l')
  b.creatures('T')

  return b.finish()
}
