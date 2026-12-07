/**
 * Board 13: "Home Again - the Finished Map" (spec B13.md). The epilogue.
 *
 * The finished map in all seven text colours, the cast as tiny figures on it, a counted
 * #zap/#restore toll loop on the bell, `#send others:cheer`, Odile's flag-driven last line and
 * `#endgame`. The finale music is queued before `#endgame` (OOP.PAS 695-696 only sets health to
 * 0; queued music plays on, ELEMENTS.PAS 1340-1350).
 *
 * DEVIATIONS:
 *   - The map frame has a gap at (46,12) (Line to Empty, next to the open floor at (47,12)). The
 *     frame was closed on all sides, so no cast figure could be touched and walkthrough step 12
 *     ('touch the figures') was impossible (verify R4-2, engine-confirmed). Line glyphs re-join on
 *     their own (ElementLineDraw), so the gap reads as a way into the map.
 *   - Smudge gets ':nap' ('#zap cheer', '#end'), and Odile's ':finish' sends 'smudge:nap' before
 *     #endgame. After #endgame the frozen player shows 'Game over' only while no message is up
 *     (ELEMENTS.PAS 1340-1350), and Smudge, once beside the player, re-printed her purr every 12
 *     ticks for good (GAME.PAS 1149-1160; verify R4-3, engine-confirmed). '#zap cheer' also keeps
 *     a late 'cheer' from the bell (a very fast player) from waking her.
 *   - Smudge ':cheer': '/i' is '#if contact prowl', '?rndns', '#if contact prowl', '?rndne' (she
 *     hops when the cast cheers). '?' steps never block (verify B13-1, B13-2, coverage: RNDNE,
 *     RNDNS). The contact guards matter: a step into a non-Walkable tile pushes it first, and the
 *     player is Pushable (OOP.PAS 576-578, ELEMENTS.PAS 899-915), so an unguarded step could
 *     shove a player standing beside her. Each guard runs in the same turn as its step (a move
 *     ends the turn, OOP.PAS 593). ':purr' keeps the spec's '/i' '/i' (verify C1-2).
 *   - @bell: '#send all:cheer' is '#send others:cheer' and '#send toll' is '#send self:toll'. Same
 *     effect: the bell has no ':cheer', and a send to SELF reaches the unlocked sender like a bare
 *     label (OOP.PAS 228-241, 487-515; verify B13-3, B13-4, coverage: OTHERS, SELF). ALL stays
 *     covered by B4's '#all:refreeze'.
 *   - Odile's 'THE LAST LINE' window: an empty line after '#if mercy kind' and '#sign' at the end of
 *     ':kind', so both paths read narration, blank, quote, blank, 'Then she writes...'. A jump
 *     re-reads the CR before its label and adds the blank (OOP.PAS 292, 512, 814-816; verify R4-7).
 *   - Smudge's ':cheer' guards jump to a new ':settle' (six idle turns, then '#prowl'), not to
 *     ':prowl'. Straight to ':prowl', a player beside her got the purr in the same turn as the
 *     bell's cheer, and the purr replaced 'The Rosehaven bell rings once for each Point.' before
 *     it could be read (engine runs X2SN, X2SF, X2SE; verify X2-1). A message lasts 22 ticks
 *     (DisplayMessage(200), GAME.PAS 1149-1158), so she now sits 6 x 4 = 24 ticks first; one
 *     idle turn was not enough (verify R3C-2). A '/i/i/i' line idles once per turn and resumes
 *     at the next '/i' (OOP.PAS 584-592).
 *   - '@music box' is '@Music box', so its window title is capitalised (OOP.PAS 831-841; the
 *     lookup name stays MUSIC; verify X1-2).
 */

import { E, board, stat, tile, zzt } from '../kit'
import type { Allowance, Board } from '../kit'

// The spec map: ruler rows and the 'NN  ' row prefixes removed; 25 rows of exactly 60 characters.
const MAP = [
  '#h##########################################################',
  '#%%%%%%%%%%%%%%%%%%%%%%%%==========%%%%%%%%%%%%%%%%%%%%%%%%#',
  '#                                                          #',
  '#                                                          #',
  '#  +++++++++++++++++++++++++++++++++++++++++++             #',
  '#  + _____________           _________       +             #',
  '#  +    a           k                        +#######      #',
  '#  +                     m     b             +#     #      #',
  '#  + _________                   ________    +#  P  #      #',
  '#  +       c       _________           e     +#     #      #',
  '#  +   g          d         i                +### ###      #',
  '#  +                   R                                   #',
  '#  + ______  f                 __________    +             #',
  '#  +   j                                     +             #',
  '#  +++++++++++++++++++++++++++++++++++++++++++             #',
  '#                                                          #',
  '#                           1   3 4                        #',
  '#                        %%%%%%%%                          #',
  '#                                                          #',
  '#        s                                 5               #',
  '#                                                          #',
  '#              _______   __________________________        #',
  '#                                                          #',
  '#                                                          #',
  '############################################################',
]

// The board legend: only what B13.md's Legend adds to or overrides in the global legend.
// ' ', '_' come from the global legend.
const LEGEND = {
  '#': tile(E.SOLID, 0x06), // the study walls
  '%': tile(E.NORMAL, 0x06), // shelves and the desk
  '=': tile(E.SOLID, 0x0e), // the window, at dawn
  '+': tile(E.LINE, 0x0b), // the map frame
  R: stat(E.OBJECT), // @bell
  '1': stat(E.OBJECT), // Odile
  '3': stat(E.OBJECT), // @Inkling
  '4': stat(E.OBJECT), // @Music box
  '5': stat(E.OBJECT), // @Smudge
  a: stat(E.OBJECT), // cast figures a..m
  b: stat(E.OBJECT),
  c: stat(E.OBJECT),
  d: stat(E.OBJECT),
  e: stat(E.OBJECT),
  f: stat(E.OBJECT),
  g: stat(E.OBJECT),
  i: stat(E.OBJECT),
  j: stat(E.OBJECT),
  k: stat(E.OBJECT),
  m: stat(E.OBJECT),
  h: stat(E.OBJECT), // herald
  s: stat(E.SCROLL), // Credits
  P: stat(E.PASSAGE), // $1F to B12
}

/** A cast figure (spec B13.md template): touch line, then `:cheer` flashes char 1 and back. */
function castCode(name: string, line: string, char: number): string {
  return zzt`
@${name}
#end
:touch
${line}
#end
:cheer
#char 1
/i
#char ${char}
#end
`
}

/** Cast figures in the spec table order (= reading order): x, y, @name, char, colour, touch line. */
const CAST: readonly (readonly [number, number, string, number, number, string])[] = [
  [9, 7, 'Ansel', 2, 0x0f, 'Floe-Warden Ansel waves a frosty mitten.'],
  [21, 7, 'Legend', 240, 0x0e, 'The Legend: "Every mark means something now."'],
  [26, 8, 'Brack', 2, 0x0e, 'Mayor Brack: "Rosehaven will name a street!"'],
  [32, 8, 'Lantry', 2, 0x0e, 'Keeper Lantry: "She\'s never burned brighter."'],
  [12, 10, 'Brannoch', 2, 0x0a, 'Ranger Brannoch: "The sketches sleep sound."'],
  [40, 10, 'Quoin', 2, 0x0c, 'Quoin: "First print run is yours, apprentice."'],
  [8, 11, 'Gnomon', 24, 0x07, 'The Gnomon nods. Slowly. Diagonally.'],
  [19, 11, 'Gale', 2, 0x0a, 'Surveyor Gale: "Every street, the right length!"'],
  [29, 11, 'Plume', 2, 0x0b, 'Mr. Plume: "Tea\'s on the house. Just this once."'],
  [14, 13, 'Wick', 2, 0x06, 'Wick: "Free ferries all week. Don\'t tell."'],
  [8, 14, 'Sorrel', 2, 0x09, 'Sorrel: "Shh. ...Well done. Quietly done."'],
]

export const ALLOW: readonly Allowance[] = []

export function buildB13(): Board {
  const b = board(13, MAP, LEGEND)

  // Text tiles: the finished map uses all seven text colours.
  b.text(6, 6, 'FROSTED REACH', E.TEXT_BLUE)
  b.text(30, 6, 'LODESTONE', E.TEXT_YELLOW)
  b.text(6, 9, 'HATCHWOOD', E.TEXT_GREEN)
  b.text(20, 10, 'ROSEHAVEN', E.TEXT_RED)
  b.text(34, 9, 'EASTMOOR', E.TEXT_PURPLE)
  b.text(6, 13, 'INKSEA', E.TEXT_CYAN)
  b.text(32, 13, 'THE CORNER', E.TEXT_WHITE)
  b.text(16, 22, 'THE END', E.TEXT_RED)
  b.text(26, 22, 'Made with ZZT Game Creator', E.TEXT_WHITE)

  // Stats, in the spec's stat order.
  b.player() // 0

  b.object(24, 12, {
    // 1
    char: 234,
    color: 0x0e,
    cycle: 6,
    code: zzt`
@bell
#cycle 6
/i
:toll
:toll
:toll
:toll
#zap toll
#play h -c
/i
#send self:toll
#restore toll
The Rosehaven bell rings once for each Point.
#send others:cheer
#play i c e g +q c
#end
`,
  })

  b.object(29, 17, {
    // 2
    char: 2,
    color: 0x0d,
    code: zzt`
@Odile Venn
#end
:touch
#play i c e g +q c -i b a q g
$~ THE LAST LINE ~

Odile dips her pen, and her hand does
not shake at all.

She draws the Unwritten Corner: a
little cove, a lighthouse, and a path
that runs off the edge of the paper,
"for whoever comes next."
#if mercy kind

"The Blot is gone, every drop. Funny -
I thought I would miss the fear more."
#sign
:kind
"I drew it with the Blot's last drop.
Fear makes good ink, it turns out, if
you write WITH it instead of from it."
#sign
:sign
Then she writes, small, in the corner:
"Apprentice Cartographer."

"Thirty years, and it took you to
finish it. Thank you."

!finish;Sign the map. (End the game)
!;Look around a little longer.
#end
:finish
#give score 500
#play i c e g +q c -i b a q g
#play i g a b +q d -i b g q a
#play i a g e q f i e d q e
#play i d e f q g i e d q c e g +h c
$** THE END **

Thank you for playing INKWELL,
an example world made with
ZZT Game Creator.

When ZZT says "Game over", that is
only its way of closing the map.
Press ESCAPE, then sign the high
score list.
#send smudge:nap
#endgame
#end
`,
  })

  b.object(33, 17, {
    // 3
    char: 32,
    color: 0x0d,
    code: zzt`
@Inkling
#if mercy wake
#end
:wake
#char 7
#play t+c+e
#end
:touch
#if not mercy nope
The last drop of the Blot curls up on
the desk like a sleepy kitten. Smudge
pretends not to notice it.
#end
:nope
#end
`,
  })

  b.object(35, 17, {
    // 4
    char: 14,
    color: 0x0e,
    code: zzt`
@Music box
#end
:touch
#play i c e g +q c -i b a q g
#play i g a b +q d -i b g q a
#play i a g e q f i e d q e
#play i d e f q g i e d q c e g +h c
$~ Odile's music box ~

Someone has mended the drum. It plays
the whole tune now, start to finish.
`,
  })

  b.object(44, 20, {
    // 5
    char: 99,
    color: 0x07,
    cycle: 4,
    code: zzt`
@Smudge
#cycle 4
:prowl
#if contact purr
?rnd
#prowl
:purr
#play t+c-a
Smudge winds around your ankles, purring.
/i
/i
#prowl
:cheer
#play t+c+c
#if contact settle
?rndns
#if contact settle
?rndne
#prowl
:settle
/i/i/i
/i/i/i
#prowl
:nap
#zap cheer
#end
`,
  })

  // 6-16: the cast, in reading order.
  for (const [x, y, name, char, color, line] of CAST) {
    b.object(x, y, { char, color, code: castCode(name, line, char) })
  }

  b.object(2, 1, {
    // 17
    char: 219,
    color: 0x06,
    code: zzt`
@herald
Home. Dawn is coming up over the rooftops.
#end
`,
  })

  b.scroll(10, 20, {
    // 18
    code: zzt`
$~ CREDITS ~

INKWELL: THE UNFINISHED MAP
An example world for ZZT Game Creator.

The story, boards and code were written
for this example. Every name in it is
original.

It runs in the real ZZT 3.2 engine (the
Reconstruction of ZZT), played in Zeta.

Thank you for reading the map.
`,
  })

  b.passage(50, 9) // 19

  return b.finish()
}
