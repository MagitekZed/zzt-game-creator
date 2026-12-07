/**
 * Board 8: "The Inksea Shallows" (spec B08.md).
 *
 * South region, part 1: water, sharks, four two-way transporter ferries, Wick's gem toll (with a
 * pity branch, so it never soft-locks), the cyan key and door, and the Grumpy Crab. The tile after
 * each entered transporter is water, so the search goes on to the tile beyond the opposite-facing
 * transporter (ELEMENTS.PAS 596-651). Column 49 has no other N-facing transporter, so @boom only
 * blocks F2 until it dies.
 *
 * Sharks sit on Water $19 (Under = Water): they move only into water (ELEMENTS.PAS 780-795) and
 * MoveStat puts their Under back behind them (GAME.PAS 1006), so the sea never gets a floor hole.
 * The spec leaves the sharks' Under unstated; this reads the map's '~' around them.
 *
 * DEVIATIONS:
 *   - Wick's first window adds 'Till you pay, my boom blocks the east buoy.' to the toll paragraph
 *     ('the east buoy', not 'that buoy', which read as the free west-beach one; verify C1-4).
 *     The boom's ':touch' clue can never run: it borders only F2 and Reed Isle, Reed is unreachable
 *     while the boom stands, and the transporter search never touches a non-pushable object, so
 *     an unpaid F2 fails without a sound or message (ELEMENTS.PAS 617-641, 899-900; verify R3-2,
 *     engine-confirmed). The boom's ':touch' is kept as the spec writes it, but it is unreachable.
 *   - @boom: label ':open' is ':lift' (Wick sends boom:lift), so no label is shared with an
 *     official world (BRIEF 3; verify WORLD-2).
 *   - Grumpy Crab ':gem': with no gem, '#take gems 1 shove' silently became the pinch. It now
 *     jumps to a new ':nogem' ('You have no gem to toss!'), which then jumps to ':shove', so the
 *     window says why (OOP.PAS 655-691; verify R3-6 / B08-1, engine-confirmed).
 *   - @inkdrop: the first '?opp seek' is '?ccw opp seek' (still a ? step before #die, rule
 *     4.1.5), so the world also shows the CCW modifier (verify B08-2, coverage). It is no longer
 *     the same program as B2's drop, which uses RNDP.
 */

import { E, board, stat, tile, zzt } from '../kit'
import type { Allowance, Board } from '../kit'

// The spec map: ruler rows and the 'NN  ' row prefixes removed; 25 rows of exactly 60 characters.
const MAP = [
  '#h##########################   #############################',
  '#            __________                                    #',
  '#                                U                         #',
  '#                    3                        1            #',
  '#                                                          #',
  '#~~~~~~~v~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~v~~~~~~~~~~#',
  '#~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~#',
  '#~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~y~~~~~~~~~~~~~~~~~~~~~~~#',
  '#~~~~~~~^~~~~~~~~~~y~~~~~~~~~~~~~~~~~~~~~~~~~~~~^~~~~~~~~~~#',
  '#~~         g ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~     4     ~~~~~#',
  '#~~ g    g    ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~ s         ~~~~~#',
  '#~~           ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~        K  ~~~~~#',
  '#~~   g    g  ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~           ~~~~~#',
  '#~~           ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~           ~~~~~#',
  '#~~~~v~~~~~~~~~~~~~~~~~~~~~~~y~~~~~~~~~~~~~~~v~~~~~~~~~~~~~#',
  '#~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~#',
  '#~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~#',
  '#~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^~~~~~~~~~~~~~#',
  '#~~~~^~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~           ~~~~~~~~~#',
  '#~~~~ ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~  ###D###  ~~~~~~~~~#',
  '#~~~~2~~~~~~~~~~~~~~~~~~y~~~~~~~~~~~~~~  #     #  ~~~~~~~~~#',
  '#~     g~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~  #  P  #  ~~~~~~~~~#',
  '#~ sa g ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~  #######  ~~~~~~~~~#',
  '#~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~#',
  '############################################################',
]

const WATER = tile(E.WATER, 0x19)

// The board legend: only what B08.md's Legend adds to or overrides in the global legend.
const LEGEND = {
  '#': tile(E.SOLID, 0x06), // cliffs
  '~': WATER,
  v: stat(E.TRANSPORTER, { color: 0x0f, cycle: 2, step: 's' }),
  '^': stat(E.TRANSPORTER, { color: 0x0f, cycle: 2, step: 'n' }),
  y: stat(E.SHARK, { p1: 2, cycle: 3, under: WATER }),
  K: tile(E.KEY, 0x0b),
  D: tile(E.DOOR, 0x3f),
  s: stat(E.SCROLL),
  P: stat(E.PASSAGE), // $1F to B9
  U: stat(E.PASSAGE), // $3F to B3
  '1': stat(E.OBJECT), // Wick
  '2': stat(E.OBJECT), // Grumpy Crab
  '3': stat(E.OBJECT), // inkdrop
  '4': stat(E.OBJECT), // @boom
  h: stat(E.OBJECT), // herald
}

export const ALLOW: readonly Allowance[] = []

export function buildB08(): Board {
  const b = board(8, MAP, LEGEND)

  b.text(14, 2, 'THE INKSEA', E.TEXT_CYAN)

  b.player() // 0

  b.object(49, 10, {
    // 1
    char: 205,
    color: 0x06,
    code: zzt`
@boom
#end
:touch
A toll boom. Wick lifts it for three
gems.
#end
:lift
#play t-c+c
#die
`,
  })

  b.object(47, 4, {
    // 2
    char: 2,
    color: 0x06,
    code: zzt`
@Wick the Ferryman
#end
:touch
$~ WICK THE FERRYMAN ~

"Ferry's free to Gull Isle - that's the
buoy off the west beach. The run east
to Reed Isle costs three gems. Till you
pay, my boom blocks the east buoy."

"Step onto a buoy the way its arrow
points, and it carries you over."

!pay;Pay three gems.
!;Maybe later.
#end
:pay
#take gems 3 short
#send boom:lift
#play tcegc
"Pleasure doing business. Mind the
sharks."
#zap touch
#end
:short
#take gems 1 broke
#give gems 1
"Three gems, friend. Gull Isle has
plenty lying about."
#end
:broke
#send boom:lift
#zap touch
"Not one gem to your name? Well, I
can't get blood from a stone. Off you
go - this one's on me."
#end
:touch
"The boom's up. Off you go!"
`,
  })

  b.object(6, 21, {
    // 3
    char: 21,
    color: 0x0c,
    code: zzt`
@Grumpy Crab
#end
:touch
$~ A GRUMPY CRAB ~

A crab the size of a dinner plate sits
on the spit and clacks at you.

!gem;Toss it a gem.
!shove;Shove past it.
!;Leave it be.
#end
:gem
#take gems 1 nogem
#play t+c+e
The crab snatches the gem and scuttles
off into the shallows, delighted.
#die
:shove
#take health 6 spare
#give health 1
#play t--c
Ow! It pinches you (-5 health) and
scuttles off into the shallows.
#die
:spare
The crab looks at you, sighs, and
scuttles off without pinching.
#die
:nogem
You have no gem to toss!
#shove
`,
  })

  b.object(22, 4, {
    // 4: like B2's inkdrop (CCW here, RNDP there); it moves only with ? steps, so #die is safe (rule 4.1.5)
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
?ccw opp seek
?opp seek
?opp seek
?opp seek
#die
`,
  })

  b.object(2, 1, {
    // 5: herald (part of the cliff)
    char: 219,
    color: 0x06,
    code: zzt`
@herald
The Inksea Shallows. Ferries run on the buoys.
#end
`,
  })

  b.scroll(45, 11, {
    // 6: Ferry Notice
    code: zzt`
$~ FERRY NOTICE ~

Reed Isle to Shrine Isle: take the
buoy on the south shore, stepping
south.

The old Shrine leads down to the
Drowned Library. Mind your breath down
there: it is a long way under.

Librarian Sorrel keeps the South Point.
She will want you to READ.
`,
  })

  b.scroll(4, 23, {
    // 7: journal page 3
    code: zzt`
$~ A page from Odile's journal ~

What does a mapmaker do when the map
is done?

Put down the pen, and be done too?
`,
  })

  b.passage(34, 3) // 8: $3F to B3
  b.passage(45, 22) // 9: $1F to B9

  // 10-17: transporters (ferries F1-F4), in reading order.
  b.creature(9, 6) // F1 S-facing
  b.creature(49, 6) // F2 S-facing
  b.creature(9, 9) // F1 N-facing
  b.creature(49, 9) // F2 N-facing
  b.creature(6, 15) // F4 S-facing
  b.creature(46, 15) // F3 S-facing
  b.creature(46, 18) // F3 N-facing
  b.creature(6, 19) // F4 N-facing

  // 18-21: sharks, in reading order.
  b.creatures('y')

  return b.finish()
}
