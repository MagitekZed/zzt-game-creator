/**
 * Board 0: "INKWELL - Title" (spec B00.md). The worked example of the kit: copy its shape.
 *
 * Every board-0 stat ticks while the title shows (GAME.PAS 1620-1625, 1570-1577), so the
 * needle prints nothing, sets nothing and plays nothing. Stat 0 is a Player tile at the park
 * position (59,24); on the title screen the engine runs it as the Monitor.
 *
 * DEVIATIONS:
 *   - @needle: its four '/i' pauses are written '/idle' (same move, OOP.PAS 131), so the world
 *     also shows the long direction word IDLE (verify B00-1, coverage).
 */

import { E, board, stat, tile, zzt } from '../kit'
import type { Board } from '../kit'

// The spec map: ruler rows and the 'NN  ' row prefixes removed; 25 rows of exactly 60 characters.
const MAP = [
  '++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++',
  '+                                                          +',
  '+        ###  #   #  #  #  #   #  ####  #     #            +',
  '+         #   ##  #  # #   #   #  #     #     #            +',
  '+         #   # # #  ##    # # #  ###   #     #            +',
  '+         #   #  ##  # #   ## ##  #     #     #            +',
  '+        ###  #   #  #  #  #   #  ####  ####  ####         +',
  '+                                                          +',
  '+                  ______________________                  +',
  '+                                                          +',
  '+                            _                             +',
  '+                            +                             +',
  '+                            +                             +',
  '+                            +                             +',
  '+                     _++++++1++++++_                      +',
  '+                            +                             +',
  '+                            +                             +',
  '+                            +                             +',
  '+                            _                             +',
  '+                                                          +',
  '+          _____________________________________           +',
  '+                                                          +',
  '+                     _______________                      +',
  '+                                                         @+',
  '++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++',
]

// The board legend: only what B00.md's Legend adds to or overrides in the global legend.
// ' ', '_' and '@' come from the global legend.
const LEGEND = {
  '+': tile(E.LINE, 0x0e), // the map's border and the compass rose
  '#': tile(E.SOLID, 0x09), // the big letters
  '1': stat(E.OBJECT), // @needle
}

export function buildB00(): Board {
  const b = board(0, MAP, LEGEND)

  // Text tiles, as listed under "Text tiles" in the spec.
  b.text(20, 9, '~ the unfinished map ~', E.TEXT_WHITE)
  b.text(30, 11, 'N', E.TEXT_WHITE)
  b.text(30, 19, 'S', E.TEXT_WHITE)
  b.text(23, 15, 'W', E.TEXT_WHITE)
  b.text(37, 15, 'E', E.TEXT_WHITE)
  b.text(12, 21, 'An example world for ZZT Game Creator', E.TEXT_CYAN)
  b.text(23, 23, 'Press P to play', E.TEXT_GREEN)

  // Stats, in the spec's stat order: 0 the Monitor (a Player tile at the park position), 1 @needle.
  b.player() // 0
  b.object(30, 15, {
    // 1
    char: 24,
    color: 0x0e,
    cycle: 4,
    code: zzt`
@needle
#cycle 4
#char 24
/idle
#char 26
/idle
#char 25
/idle
#char 27
/idle
#restart
`,
  })

  return b.finish()
}
