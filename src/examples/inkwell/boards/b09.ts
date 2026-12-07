/**
 * Board 9: "The Drowned Library" (spec B09.md).
 *
 * South region, part 2: TimeLimitSec 120, Re-enter when zapped, MaxShots 0 (all from spec.ts).
 * An invisible-ink maze (touched Invisible walls become Normal walls, ELEMENTS.PAS 1182-1191), the
 * Ink Eel, three books that each #send sorrel:read, and Sorrel's reading test. #take time n adds n
 * seconds and fails when fewer than n have passed (OOP.PAS 655-691). Sorrel runs at Cycle 1, so
 * every book's send is handled before the next can arrive. @bubble (stat 1) is lower than both of
 * its #bind stubs (rule 4.1.3).
 *
 * DEVIATIONS:
 *   - Herald (1,1) is char 178, not 219: every tile around it is a Normal shelf, which ZZT draws
 *     as 178 (ELEMENTS.PAS 1817), and B9 is lit, so a 219 block stood out. Spec 4.1.11 ('the wall
 *     character it replaces') wins over the B9 legend's 219 (verify R3-3, engine-confirmed).
 *   - '@The Drowned Library' is '@Drowned Library', so its lookup name is DROWNED, not THE
 *     (verify WORLD-1). The window title loses only the article.
 *   - '@bubble' is '@Bubble of trapped air', so the 'lungs are still full' window has a proper
 *     title. The lookup name is still the first word, BUBBLE (OOP.PAS 61-76, 247-250), so both
 *     '#bind bubble' stubs resolve as before (verify ER3-2).
 */

import { E, board, stat, tile, zzt } from '../kit'
import type { Allowance, Board } from '../kit'

// The spec map: ruler rows and the 'NN  ' row prefixes removed; 25 rows of exactly 60 characters.
const MAP = [
  'h%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%       u%%    I      I    I   %%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%  P     %% II I IIII I II I I %%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%              I    I  c  I  I %%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%     b  %%III IIII I III I II %%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%        %%    I    I   I     I   %%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%% II I II III I III    K%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%% I    I     I   I      %%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%  %%%%%%%%%%%%%%%%%        %',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%% u%%%%%%%%%%%%%%%%%   d    %',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%  %%%%%%%%%%u%%%%%%        %',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%                     %        %',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%% 2                   D     3  %',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%                     %        %',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%        %',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%      Q %',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%        %',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
]

// The board legend: only what B09.md's Legend adds to or overrides in the global legend.
const LEGEND = {
  '%': tile(E.NORMAL, 0x06), // shelves and rock
  I: tile(E.INVISIBLE, 0x0d), // invisible ink
  K: tile(E.KEY, 0x0d), // on the lectern
  D: tile(E.DOOR, 0x5f),
  P: stat(E.PASSAGE), // $1F to B8
  Q: stat(E.PASSAGE), // $3F to B3 (the waystone)
  b: stat(E.SCROLL), // book 1
  c: stat(E.SCROLL), // book 2
  d: stat(E.SCROLL), // book 3
  u: stat(E.OBJECT), // bubbles
  '2': stat(E.OBJECT), // Ink Eel
  '3': stat(E.OBJECT), // Sorrel
  h: stat(E.OBJECT), // herald
}

const BUBBLE = 1
const SORREL = 4
const EEL = 5

// L39 flags TIME's inverted sense. The spec relies on it on purpose: bubbles #take time (more air),
// the eel and Sorrel's wrong answers #give time (less air).
export const ALLOW: readonly Allowance[] = [
  { rule: 'L39', stat: BUBBLE, reason: 'OOP.PAS 655-691: #take time subtracts from elapsed BoardTimeSec, so a bubble adds air' },
  { rule: 'L39', stat: SORREL, reason: 'OOP.PAS 655-691: #give time adds to elapsed BoardTimeSec, so a wrong answer costs air' },
  { rule: 'L39', stat: EEL, reason: 'OOP.PAS 655-691: #give time adds to elapsed BoardTimeSec, so the bite costs air' },
]

export function buildB09(): Board {
  const b = board(9, MAP, LEGEND)

  b.player() // 0

  b.object(9, 2, {
    // 1
    char: 9,
    color: 0x0b,
    code: zzt`
@Bubble of trapped air
#end
:touch
#take time 40 some
#gulp
:some
#take time 20 little
#gulp
:little
#take time 10 full
:gulp
#play t+c+e+g
You gulp a bubble of trapped air.
#die
:full
Your lungs are still full. Save this
bubble for later.
`,
  })
  b.bind(34, 10, 'bubble', { char: 9, color: 0x0b }) // 2
  b.bind(45, 11, 'bubble', { char: 9, color: 0x0b }) // 3

  b.object(57, 13, {
    // 4
    char: 2,
    color: 0x09,
    cycle: 1,
    code: zzt`
@Sorrel the Librarian
#cycle 1
#end
:touch
"Shh. Three of my books are out of
place. Read them - all three - and
then we shall talk."
#end
:read
#zap read
#end
:read
#zap read
#end
:read
#zap touch
#play q-c+c
Sorrel closes her book. "Ahem. Come
here, please."
#end
:touch
$~ THE LIBRARIAN'S TEST ~

"A quiet test, and the South Point is
yours. How many times do the drowned
bells ring at high tide?"

!wrong;Once.
!second;Three times.
!wrong;Seven times.
#end
:second
"And the first stone of Rosehaven: in
what colour ink was it drawn?"

!wrong;Red.
!wrong;Blue.
!third;Green.
#end
:third
"Last one. What does the ink-eel fear?"

!pass;Light.
!wrong;Noise.
!wrong;Salt.
#end
:pass
#set south
#zap touch
#play i a g e q f i e d q e
$** THE SOUTH POINT **

"Correct, and quietly done." She hands
you a needle of pale sea-glass, cool as
a tide pool.

"The South Point. The cyan passage
behind me goes up to Rosehaven. And do
mind the Blot - it never reads."
#end
:wrong
#give time 5
#take score 10 nomarks
:nomarks
#play t--c
"Shh! Wrong." She docks your marks, and
you gasp out a little breath.
#end
:touch
"Shh. Go on - the Rose is waiting."
`,
  })

  b.object(31, 13, {
    // 5: patrols row 13 only; it never dies, so #walk is safe (rule 4.1.5)
    char: 247,
    color: 0x0d,
    cycle: 2,
    code: zzt`
@Ink Eel
#walk e
:swim
#if contact bite
#idle
#swim
:bite
#give time 15
#play t--c-c
The ink-eel nips you! You lose breath.
#walk opp flow
/i
/i
#swim
:thud
#walk opp flow
#swim
`,
  })

  b.object(1, 1, {
    // 6: herald window (part of the shelves)
    char: 178,
    color: 0x06,
    code: zzt`
@Drowned Library
Cold water presses in all around. The
Time counter on the right is your
breath: when it runs out, you lose
health and float back to the door.

Air bubbles hide among the shelves.
#end
`,
  })

  b.scroll(7, 5, {
    // 7: book 1
    code: zzt`
$~ A Treatise on Tides ~

...and at the top of every high tide
the drowned bells of the old harbour
ring THREE times, slow and soft, as if
they were counting the fish.
#send sorrel:read
`,
  })

  b.scroll(24, 4, {
    // 8: book 2 (on the maze path)
    code: zzt`
$~ The Founding of Rosehaven ~

The first stone of Rosehaven was drawn
in GREEN ink, for luck, by a mapmaker
whose name has since been rubbed out.
#send sorrel:read
`,
  })

  b.scroll(55, 10, {
    // 9: book 3
    code: zzt`
$~ A Bestiary of Quill ~

THE INK-EEL. Lives in drowned rooms.
Bites for breath, not blood. Fears
only LIGHT, which is why it never
leaves the deep.
#send sorrel:read
`,
  })

  b.passage(4, 3) // 10: $1F to B8
  b.passage(58, 16) // 11: $3F to B3 (waystone)

  return b.finish()
}
