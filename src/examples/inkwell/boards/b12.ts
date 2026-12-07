/**
 * Board 12: "The Unwritten Corner" (spec B12.md). The boss.
 *
 * The Blot is #lock'ed while wet and polls `#if energized` (a locked object never receives
 * ALL:ENERGIZE, OOP.PAS 508). Odile works a pounce press: a duplicator at (30,4) that copies the
 * statless energizer at (30,3) onto the pad (30,5); she refills the source with a guarded #put.
 * The source is not pushable, so the press never recurses (ELEMENTS.PAS 973-975, rule 4.1.6).
 * The Blot never #walks, so its #become is safe (rule 4.1.5).
 *
 * DEVIATIONS:
 *   - '@The Blot' is '@Blot', so its lookup name is BLOT, not THE (verify WORLD-1). The window
 *     title loses only the article.
 *   - The Blot's ':done' runs '#zap odile:energize' before '#send odile:free'. Odile stays
 *     unlocked, so an energizer taken after the Blot dried (ALL:ENERGIZE, ELEMENTS.PAS 721;
 *     OOP.PAS 507-513) sent her back to ':energize': "Now! You're glowing - strike it!" with the
 *     Blot gone, her refill loop restarted, and the ':free' window could be lost (verify R4-6,
 *     C1-5, R3C-1, all engine-confirmed). The Blot is stat 1 and Odile stat 2 with Cycle 2, so the
 *     player can move once or twice between the send and her turn. Zapping the label in the
 *     Blot's own turn closes every order: the energize message then finds no label in Odile
 *     (OOP.PAS 292-297, 702-711).
 */

import { E, board, stat, tile, zzt } from '../kit'
import type { Board } from '../kit'

// The spec map: ruler rows and the 'NN  ' row prefixes removed; 25 rows of exactly 60 characters.
const MAP = [
  '############################################################',
  '############################################################',
  '############################1E##############################',
  '############################pd##############################',
  '#                                                          #',
  '# E            a                                         E #',
  '#                                           g              #',
  '#                                                          #',
  '#        ::                                     ::         #',
  '#        ::                                     ::         #',
  '#                                                          #',
  '#                                                          #',
  '#                                  2                       #',
  '#             g                                            #',
  '#                  ::                 ::                   #',
  '#                  ::                 ::                   #',
  '#                                                          #',
  '#                                                          #',
  '########   ::                                 ::           #',
  '##     #   ::                                 ::           #',
  '##  P  #                                                   #',
  '##     D                g         g                        #',
  '##     #                                                a  #',
  '########                                                   #',
  '############################   #############################',
]

// The board legend: only what B12.md's Legend adds to or overrides in the global legend.
// ' ', 'E' (energizer), 'a', 'g' come from the global legend.
const LEGEND = {
  '#': tile(E.SOLID, 0x0f), // blank paper; the arena walls
  ':': tile(E.BREAKABLE, 0x0d), // ink pillars (cover)
  p: tile(E.NORMAL, 0x0d), // Odile's seal: the only purple Normal
  d: stat(E.DUPLICATOR, { color: 0x0f, step: [0, -1], p1: 0, p2: 6, cycle: 9 }), // the pounce press
  D: tile(E.DOOR, 0x7f), // white door: the closet
  P: stat(E.PASSAGE), // $1F to B13
  '1': stat(E.OBJECT), // Odile
  '2': stat(E.OBJECT), // The Blot
}

export function buildB12(): Board {
  const b = board(12, MAP, LEGEND)

  // Stats, in the spec's stat order: 0 player, 1 The Blot, 2 Odile, 3 passage, 4 duplicator.
  b.player() // 0

  b.object(36, 13, {
    // 1
    char: 2,
    color: 0x05,
    code: zzt`
@Blot
#lock
#cycle 2
#play s-c-d-c-d
$~ THE BLOT ~

"Little apprentice. Why finish a map?
A finished map has nowhere left to go.
Let me blank it - every road, every
name - and it can be ANYTHING again."

They are Odile's own words, from her
journal.
:hunt
#if energized dry
#if alligned shoot seek
?rnd
?rnd
#hunt
:dry
#unlock
#char 1
:flee
#if not energized wet
?seek
#flee
:wet
#lock
#char 2
#hunt
:touch
:shot
#lock
#send ouch
:ouch
#zap ouch
#play t+c-c
The Blot cracks like drying mud!
?seek
?seek
#dry
:ouch
#zap ouch
#zap hunt
#play t+c-c-c
The Blot splits and hisses! It throws ink!
?seek
?seek
#dry
:ouch
#lock
#char 7
#play s-c-c-c-c
$~ THE LAST DROP ~

The Blot shrinks... and shrinks... to
a single trembling drop of ink.

"Don't blot me out," it whispers, in
Odile's voice. "I'm only what she was
afraid of."

!spare;Catch the drop for Odile.
!blotit;Blot it dry.
#unlock
#end
:spare
#set mercy
#play q+c-g+c
You cup your hands. The drop of ink
curls up in your palm, quiet as a cat.
#done
:blotit
#play t--c-c
You press it with a blotter. It sighs
and soaks away to nothing.
:done
#lock
#change purple breakable empty
#change purple normal empty
#zap odile:energize
#send odile:free
#give score 250
#become white key
:hunt
#if energized dry
#if alligned throwstar seek
#try seek ?rnd
/i
?rnd
#hunt
`,
  })

  b.object(29, 3, {
    // 2
    char: 2,
    color: 0x0d,
    cycle: 2,
    code: zzt`
@Odile Venn
#cycle 2
#play q-c+c
$~ ODILE ~

"Apprentice! You came. Oh, you foolish,
wonderful child."

"Listen: while the Blot gleams wet,
NOTHING can hurt it. Stand on the pad
under my pounce press. When the drying
sand covers you, you'll glow - and
anything you touch or shoot dries it
out. Strike it three times!"

"I'll keep the press full and toss you
pellets. And here - drink this."
#give health 40
:loop
#if not blocked e put e energizer
#take ammo 1 noammo
#give ammo 1
#idle
#loop
:noammo
#give ammo 5
Odile: "Five pellets - aim true!"
/i
#loop
:energize
Odile: "Now! You're glowing - strike it!"
/i
#loop
:free
#play q+c-g+c
$~ ODILE ~

The dried ink around Odile crumbles,
and she staggers out, laughing.

"You DRIED it! Pick up that white key -
it opens the closet in the corner. The
passage there goes home. Let's finish
this map."
#end
:touch
"The white key opens the closet in the
south-west corner. Home, apprentice!"
`,
  })

  b.passage(5, 21) // 3

  b.creature(30, 4) // 4 duplicator (StepY -1: source north (30,3), pad south (30,5))

  return b.finish()
}
