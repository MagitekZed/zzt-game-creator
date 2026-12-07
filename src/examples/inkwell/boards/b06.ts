/**
 * Board 6: "The Printing Works of Eastmoor" (spec B06.md).
 *
 * East region, part 1: the CCW conveyor turns a full ring (7 type blocks and the yellow key), the
 * CW conveyor turns a part-empty ring of 4 gems, and the pusher drives the type block against the
 * Platen once a shot breaks the ink crust. The Platen then runs #change blue water empty: the
 * canal is Water $19 (foreground 9) and the ink trough is Water $71 (foreground 1), so only the
 * canal matches (spec 4.4).
 *
 * DEVIATIONS: none.
 */

import { E, board, stat, tile, zzt } from '../kit'
import type { Allowance, Board } from '../kit'

// The spec map: ruler rows and the 'NN  ' row prefixes removed; 25 rows of exactly 60 characters.
const MAP = [
  '#h##########################################################',
  '#  ______________    ##################################~~~ #',
  '#                    ##################################~~~ #',
  '#  E              a  ##################################~~~ #',
  '#                    ##################################~~~ #',
  '#             r      ##################################~~~ #',
  '#    1               ##################################~~~ #',
  '#                    ############>:o             2#####~~~ #',
  '#                    #############~####################~~~ #',
  '#                r   #           #~#                  #~~~ #',
  '#                    #           #~#  _______________ #~~~ #',
  '       S             #                                 ~~~  ',
  '                     D                                 ~~~  ',
  '                     #                                 ~~~  ',
  '#                    #                                #~~~ #',
  '#                    #                                #~~~ #',
  '#        ## ##       #                                #~~~ #',
  '#        #oKo#       #                 ## ##          #~~~ #',
  '#        #o<o#       #                 #g g#          #~~~ #',
  '#  a     #ooo#       #                 # C #          #~~~ #',
  '#        #####       #                 #g g#          #~~~ #',
  '#      r             #                 #####          #~~~ #',
  '#               a    #                                #~~~ #',
  '#                    #                                #~~~ #',
  '############################################################',
]

const LEGEND = {
  '#': tile(E.SOLID, 0x08), // iron
  // The ink trough (35,9..11) is $71 (foreground 1); the canal (x 56..58) is $19 (foreground 9).
  '~': (x: number, y: number) => tile(E.WATER, x === 35 && y >= 9 && y <= 11 ? 0x71 : 0x19),
  o: tile(E.BOULDER, 0x07), // type blocks
  K: tile(E.KEY, 0x0e),
  D: tile(E.DOOR, 0x6f),
  ':': tile(E.BREAKABLE, 0x0d), // the dried-ink crust
  '<': stat(E.CONVEYOR_CCW, { cycle: 2 }),
  C: stat(E.CONVEYOR_CW, { cycle: 3 }),
  '>': stat(E.PUSHER, { step: 'e', cycle: 4, color: 0x0f }),
  r: stat(E.RUFFIAN, { p1: 1, p2: 5 }),
  S: stat(E.SCROLL), // journal page 2
  E: stat(E.PASSAGE), // $6F to B3
  '1': stat(E.OBJECT), // Quoin
  '2': stat(E.OBJECT), // Platen
  h: stat(E.OBJECT), // herald
}

export const ALLOW: readonly Allowance[] = []

export function buildB06(): Board {
  const b = board(6, MAP, LEGEND)

  b.text(4, 2, 'PRINTING WORKS', E.TEXT_YELLOW)
  b.text(39, 11, 'THE GREAT PRESS', E.TEXT_YELLOW)

  b.player() // 0

  // 1 Platen
  b.object(50, 8, {
    char: 219,
    color: 0x07,
    code: zzt`
@Platen
:wait
#if blocked w print
/i
#wait
:print
#play i+c-c+c-c+c
THUNK! The great press stamps the canal
flat and blots it dry. The way east to
the Lamp of Eastmoor is open!
#change blue water empty
#end
`,
  })

  // 2 Quoin
  b.object(6, 7, {
    char: 2,
    color: 0x0c,
    code: zzt`
@Pressmistress Quoin
#end
:touch
$~ PRESSMISTRESS HOLLIS QUOIN ~

"Apprentice! The Blot came through
here like a spilled bottle. It jammed
the great press, and with the press
stuck, the canal never got printed
dry. There's no way east to the Lamp."

"The press-room key rode off on the
type carousel: the cage south of here.
Stand at its window and grab the key
as it comes round."

"In the press room, the drive ram is
stuck behind a crust of dried ink. You
can't reach it, but you can shoot up
the ink trough and crack it."
`,
  })

  // 3 herald
  b.object(2, 1, {
    char: 219,
    color: 0x08,
    code: zzt`
@herald
The Printing Works of Eastmoor. Something jammed.
#end
`,
  })

  // 4 journal page 2
  b.scroll(8, 12, {
    code: zzt`
$~ A page from Odile's journal ~

My hand shakes whenever I dip the pen
for the corner.

The apprentice watches me and says
nothing. Bless them.
`,
  })

  // 5 passage $6F to B3
  b.passage(4, 4)

  // 6 CCW conveyor, 7 CW conveyor, 8 pusher
  b.creature(12, 19)
  b.creature(42, 20)
  b.creature(34, 8)

  // 9-11 ruffians, reading order: (15,6), (18,10), (8,22)
  b.creatures('r')

  return b.finish()
}
