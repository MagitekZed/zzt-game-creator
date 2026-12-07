/**
 * Board 5: "The Lodestone Mine" (spec B05.md). Dark.
 *
 * North region, part 2: torches, a centipede guarding the green key, the green door and the
 * North Point in the vault. The passage $7F at (57,5) is the waystone back to Rosehaven.
 * Every centipede head and segment has Leader = Follower = -1; the engine links them on the
 * head's first moves.
 *
 * DEVIATIONS:
 *   - Forest at (12,9) and (13,9), the side gallery's only way out (was Empty). Creatures cannot
 *     enter forest, so the centipede stays in the gallery until the player cuts in on the way to
 *     the key (ElementForestTouch). Before, it patrolled the whole dark mine, shaft mouth
 *     included, and an engine run took 50 health from an unseen attacker (verify ER2-1, option a).
 *   - Herald (31,23) is char 178, not 219: B5's rock is Normal, which ZZT draws as 178 (ELEMENTS.PAS
 *     1817); a 219 block stood out under a lit torch (spec 4.1.11; verify R2-2, engine-confirmed).
 *   - '@The Lodestone Mine' is '@Lodestone Mine' and '@The North Point' is '@North Point', so their
 *     lookup names are LODESTONE and NORTH, not both THE (verify WORLD-1). Titles lose the article.
 *   - The gallery forest at (12,9) and (13,9) is colour $06 (brown, like the rock and rubble), not
 *     the global legend's $20: under a lit torch a green forest block looked out of place in the
 *     mine (verify C1-3). If no forest was cleared earlier in the session, ZZT shows its one-time
 *     'A path is cleared through the forest.' here (ElementForestTouch, ELEMENTS.PAS 1193-1203).
 */

import { E, board, stat, tile, zzt } from '../kit'
import type { Board } from '../kit'

// The spec map: ruler rows and the 'NN  ' row prefixes removed; 25 rows of exactly 60 characters.
const MAP = [
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%       %%',
  '%%         %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%    g   %    2  %%',
  '%% K         %%%%%%%%%%%%%%%%%%%%%%%%%%%%%        D       %%',
  '%%           %%%%%%%%%%%%%%%%%%%%%%%%%%%%%  %%%%%%%     N %%',
  '%%   HOOOO t %%%%%%%%%%%%%%%%%%%%%%%%%%%%% t%%%%%%%       %%',
  '%%  g        %%%%%%%%%%%%%%%%%%%%%%%%%%%%%  %%%%%%%%%%%%%%%%',
  '%%           %%%%%%%%%%%%%%%%%%%%%%%%%%%%%  %%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%""%%%%%%%%%%%%%%%%%%%%%%%%%%%%%  %%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%             t                   %%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%                  g         t    %%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%  %%%%%%%%%%%%%%%%%%%%%%  %%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%  %%%%%%%%%%%%%%%%%%%%%%  %%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%  %%%%%%%%%%%%%%%%%%%%%%  %%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%t %%%%%%%%%%%%%%%%%%%%%%::%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%  %%%%%%%%%%%%%%%%%%%%%%::%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%  %%%%%%%%%%%%%%%%%%%%%%  %%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%  %%%%%%%%%%%%%%%%%%%%%%  %%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%  %%%%%%%%%%%%%%%%%%%%%%  %%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%   g                      %%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%        t                 %%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%% %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%% h%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%t 1%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%% %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
]

const LEGEND = {
  '"': tile(E.FOREST, 0x06), // loose earth: closes the side gallery (12..13,9); brown, not green
  '%': tile(E.NORMAL, 0x06), // rock: invisible in the dark
  ':': tile(E.BREAKABLE, 0x06), // rubble, an optional shortcut
  K: tile(E.KEY, 0x0a),
  D: tile(E.DOOR, 0x2f),
  H: stat(E.CENTIPEDE_HEAD, { p1: 2, p2: 2, cycle: 2 }),
  O: stat(E.CENTIPEDE_SEGMENT, { cycle: 2 }),
  N: stat(E.PASSAGE), // $7F to B3, the waystone
  '1': stat(E.OBJECT), // Torch Rack
  '2': stat(E.OBJECT), // the North Point
  h: stat(E.OBJECT), // herald
}

export function buildB05(): Board {
  const b = board(5, MAP, LEGEND)

  b.player() // 0

  // 1 herald window
  b.object(31, 23, {
    char: 178,
    color: 0x06,
    code: zzt`
@Lodestone Mine
Something deep in the mine tugs gently
northward.

It is black as ink in here. Press T to
light a torch. A torch rack is set into
the rock just east of the shaft.
#end
`,
  })

  // 2 Torch Rack
  b.object(31, 24, {
    char: 179,
    color: 0x06,
    code: zzt`
@Torch Rack
#end
:touch
#take torches 1 none
#give torches 1
You already have torches. Light one
with T. More glow along the tunnels.
#end
:none
#give torches 2
#play tc+c
You take two torches. Press T to light.
`,
  })

  // 3 the North Point
  b.object(56, 3, {
    char: 24,
    color: 0x0f,
    code: zzt`
@North Point
#end
:touch
#set north
#play i c e g +q c -i b a q g
$** THE NORTH POINT **

A needle of lodestone, cold as the far
north. It swings, shivers, and points
the way home.

(One of the four Cardinal Points. The
grey passage here goes straight back
to Rosehaven.)
#die
`,
  })

  // 4 passage $7F to B3 (the waystone)
  b.passage(57, 5)

  // 5 head, 6-9 segments (7..10,6)
  b.creature(6, 6)
  b.creatures('O')

  return b.finish()
}
