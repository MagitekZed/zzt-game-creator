/**
 * "Limits explained" and "Engine quirks" (UI-SPEC §18.1), in plain language,
 * from docs/research/04-limits-and-quirks.md §2, §9, §12 and
 * docs/research/03-zzt-oop.md §15. Numbers come from the engine source via
 * src/core/model where they exist.
 */

import { BOARD_HEIGHT, BOARD_WIDTH, MAX_BOARDS, MAX_BOARD_BYTES, MAX_FLAG, MAX_STAT } from '../../../core/model'

export interface LimitEntry {
  readonly id: string
  readonly title: string
  /** The number, as shown in big type. */
  readonly value: string
  readonly explanation: string
  /** What the editor does about it. */
  readonly editor?: string
  readonly rules?: readonly string[]
}

const n = (v: number): string => v.toLocaleString('en-US')

export const LIMITS: readonly LimitEntry[] = Object.freeze([
  {
    id: 'board-bytes',
    title: 'Board size',
    value: `${n(MAX_BOARD_BYTES)} bytes`,
    explanation:
      'Each board is stored compressed, and ZZT keeps it in a 20,000-byte buffer. Every time the player leaves a board, ZZT writes it back into that buffer with no size check, so a bigger board overwrites memory and crashes the game. Programs, long text and busy, varied tiles use the most space.',
    editor: 'The BYTES meter shows the current board; it warns from 19,000 bytes and the file cannot be saved above 20,000.',
    rules: ['B-SIZE-1', 'B-SIZE-2'],
  },
  {
    id: 'stats',
    title: 'Active tiles (stats) per board',
    value: `${MAX_STAT} + player`,
    explanation:
      'Creatures, objects, scrolls, passages, bombs and other things that move or remember settings each need a stat. When a board is full, ZZT cannot create bullets, messages or new creatures, and some of those actions overwrite the last stat instead.',
    editor: 'The STATS meter warns at 140 so there is room for bullets and messages during play.',
    rules: ['S-CNT-3', 'S-CNT-4', 'L113'],
  },
  {
    id: 'boards',
    title: 'Boards per world',
    value: `${MAX_BOARDS}`,
    explanation: 'Board 0 is the title screen, so a world has the title screen plus up to 100 playable boards.',
    rules: ['W-BC-1'],
  },
  {
    id: 'flags',
    title: 'Flags',
    value: `${MAX_FLAG} at once`,
    explanation:
      'ZZT remembers at most 10 set flags, each up to 20 characters. Setting an 11th flag silently replaces the 10th. Clear flags you no longer need.',
    rules: ['O-FLAG-1', 'L48'],
  },
  {
    id: 'size',
    title: 'Playfield',
    value: `${BOARD_WIDTH} × ${BOARD_HEIGHT}`,
    explanation: 'Every board is 60 tiles wide and 25 tall, surrounded by an invisible board edge that leads to the linked boards.',
  },
  {
    id: 'world-name',
    title: 'World name',
    value: '8 characters',
    explanation:
      'ZZT reloads a world by its name when play starts, so the name stored in the world must equal the file name: at most 8 letters, digits or dashes, like CASTLE for CASTLE.ZZT.',
    rules: ['W-NAME-1', 'W-NAME-2'],
  },
  {
    id: 'title',
    title: 'Board title',
    value: '50 characters',
    explanation: 'A board title can hold 50 characters; ZZT’s own editor lets you type 34.',
    rules: ['B-INFO-1'],
  },
  {
    id: 'words',
    title: 'Names, labels and flags',
    value: '20 characters',
    explanation: 'ZZT-OOP reads at most 20 characters of an @name, a label, a flag or a send target, using only letters, digits, : and _.',
    rules: ['L13', 'L44', 'L66'],
  },
  {
    id: 'text-lines',
    title: 'Text window lines',
    value: '42 characters',
    explanation:
      'A text window shows 42 characters per line cleanly; longer lines run over the window frame and are cut at 50. When a turn shows only one line, it goes to the message bar at the bottom instead, which has room for all 50. One turn can show at most 1,024 lines.',
    rules: ['O-TEXT-1', 'O-TEXT-3', 'L80', 'L92'],
  },
  {
    id: 'commands',
    title: 'Commands per turn',
    value: '33',
    explanation: 'An object runs at most 33 commands each time it acts; the rest continues on its next turn. That is why endless loops do not freeze ZZT.',
  },
  {
    id: 'memory',
    title: 'Whole world size',
    value: 'about 300–400 KB',
    explanation:
      'ZZT keeps every board of the world in memory at once. How much fits depends on the player’s DOS setup: worlds under about 300 KB run nearly everywhere, and above about 420 KB most real setups run out of memory.',
    rules: ['W-MEM-1'],
  },
  {
    id: 'shots',
    title: 'Shots on screen',
    value: '0–255',
    explanation: 'Each board limits how many of the player’s bullets can be in flight at once. 0 means the player cannot shoot on that board.',
  },
])

export interface QuirkEntry {
  readonly id: string
  readonly title: string
  readonly text: string
  readonly topic?: string
}

export const QUIRKS: readonly QuirkEntry[] = Object.freeze([
  {
    id: 'title-runs',
    title: 'The title screen is alive',
    text: 'Objects and creatures on board 0 run while ZZT shows its title menu: they move, talk, play music and can set flags that stay set when the game starts.',
  },
  {
    id: 'exits-one-way',
    title: 'Exits are one-way',
    text: 'Linking board A’s east edge to board B does not link B back to A. Set both sides, or use Make exits two-way.',
    topic: 'info',
  },
  {
    id: 'boards-remember',
    title: 'Boards remember their state',
    text: 'Nothing resets when the player leaves a board: creatures stay where they were, opened doors stay open, and zapped labels stay zapped until the world is loaded again. There is no “on enter” message.',
  },
  {
    id: 'passage-colour',
    title: 'Passages match by colour',
    text: 'A passage takes the player to the passage of the same colour on the destination board. If there is none, the player appears wherever the player stands on that board.',
    topic: 'element:11',
  },
  {
    id: 'start-paused',
    title: 'Play starts paused',
    text: 'The game starts (and every passage arrival happens) paused, with the player blinking, until the first key is pressed.',
  },
  {
    id: 'aligned',
    title: 'ALLIGNED has two Ls',
    text: 'The condition is spelled #if alligned. #if aligned quietly tests a flag called ALIGNED instead.',
    topic: 'oop:reference#flags',
  },
  {
    id: 'first-line-label',
    title: 'A label on the first line is never reached',
    text: 'ZZT finds labels by searching for a line break followed by :name, and the first line has no line break before it.',
  },
  {
    id: 'send-prefix',
    title: '#send hit also reaches :hit2',
    text: 'A message reaches the first label that starts with its name and continues with anything but a letter or _. Order your labels, or give them distinct names.',
  },
  {
    id: 'give-time',
    title: 'TIME counts up',
    text: 'TIME is the number of seconds already spent on the board, so #give time takes time away from the player and #take time gives some back.',
  },
  {
    id: 'else-command',
    title: '#take and #try have an “otherwise” part',
    text: 'Words after #take gems 5, #give ammo 10 or #try n run as a command when the action fails: #try n s means “if blocked, send label S”, not “then go south”.',
  },
  {
    id: 'end-ignores',
    title: 'Text after #end is ignored',
    text: 'Most commands skip the rest of their line. But text after /n or ?n on the same line is shown on the object’s next turn.',
  },
  {
    id: 'fixed-colour',
    title: 'Colour words only match bright colours',
    text: 'ZZT-OOP colour words name the bright colours 9–15. Elements with a fixed colour (lions, gems and so on) never match a colour word, and doors and passages match by background.',
  },
  {
    id: 'empty-kind',
    title: 'A missing element means board edge',
    text: '#put n red or #change gem with no target element creates invisible board-edge tiles.',
  },
  {
    id: 'cycle-zero',
    title: 'Speed 0 means never',
    text: 'An object with speed (cycle) 0 never runs its program, and messages sent to it are never handled.',
  },
  {
    id: 'reenter',
    title: '“Re-enter when zapped”',
    text: 'On boards with this setting, a player who is hurt (and survives) jumps back to where they entered the board. Taking health with #take does not count.',
    topic: 'info',
  },
  {
    id: 'dark-hint',
    title: 'Dark boards and torches',
    text: 'Torches only light on dark boards, and torch time is shared by the whole world: a torch lit on one board keeps burning on the next.',
    topic: 'element:6',
  },
])
