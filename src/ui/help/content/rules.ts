/**
 * Engine rules by ID (UI-SPEC §18.1 "Engine rules"): the validation checklist
 * of docs/research/04-limits-and-quirks.md §12 in plain language, plus the
 * ZZT-OOP lint rules, whose titles and explanations come from src/core/oop
 * (OOP_RULE_LIST, docs/research/03-zzt-oop.md §16).
 */

import { OOP_RULE_LIST } from '../../../core/oop'

export type RuleLevel = 'blocker' | 'tidy' | 'warning' | 'info' | 'error' | 'style'

export interface RuleEntry {
  readonly id: string
  readonly group: string
  readonly level: RuleLevel
  readonly title: string
  readonly explanation: string
}

export const RULE_LEVEL_LABELS: Readonly<Record<RuleLevel, string>> = {
  blocker: 'Blocks saving',
  error: 'Error in ZZT',
  warning: 'Warning',
  tidy: 'Tidied automatically',
  info: 'Good to know',
  style: 'Style',
}

type Row = readonly [id: string, level: RuleLevel, title: string, explanation: string]

const WORLD: readonly Row[] = [
  ['W-BC-1', 'blocker', 'Too many boards', 'A world holds the title screen plus at most 100 boards.'],
  ['W-HDR-2', 'warning', 'Start board', 'Play starts on the board chosen in World settings. It must exist, and starting on the title screen is almost always a mistake.'],
  ['W-HDR-3', 'tidy', 'Saved-game marker', 'A .ZZT must not be marked as a saved game, or ZZT’s editor refuses to open it.'],
  ['W-HDR-5', 'warning', 'Starting inventory', 'Starting health must be above 0, counters must not be negative, and keys are either held or not.'],
  ['W-NAME-1', 'tidy', 'World name = file name', 'ZZT reloads the world by its stored name when play starts, so the name must match the file name.'],
  ['W-NAME-2', 'blocker', 'File name', 'The file name must be 1–8 characters that DOS accepts; letters, digits and - are safest.'],
  ['W-NAME-3', 'warning', 'Official world name', 'A world named like one that ships with ZZT (TOWN, DEMO, CAVES, DUNGEONS, CITY, BEST, TOUR) shows that world’s description in ZZT’s menu and shares its high-score file.'],
  ['W-MEM-1', 'warning', 'World size', 'Very large worlds run out of memory on real DOS setups. Keep the file under about 400 KB.'],
]

const BOARD: readonly Row[] = [
  ['B-SIZE-1', 'blocker', 'Board over 20,000 bytes', 'ZZT writes the board into a 20,000-byte buffer whenever the player leaves it; anything bigger overwrites memory and crashes.'],
  ['B-SIZE-2', 'warning', 'Board nearly full', 'Boards grow during play (duplicators copying objects, #put). Leave some room under 20,000 bytes.'],
  ['B-RLE-1', 'blocker', 'Tile data damaged', 'The board’s tile data must describe exactly 1,500 tiles.'],
  ['B-INFO-1', 'warning', 'Board title', 'Titles hold at most 50 characters (longer is a blocker); ZZT’s editor shows 42; an empty title is hard to find.'],
  ['B-INFO-3', 'warning', 'Dark title screen', 'A dark title screen shows almost nothing behind ZZT’s menu.'],
  ['B-INFO-6', 'tidy', 'Leftover message', 'A board saved in the middle of a message keeps it; it is cleared for a .ZZT.'],
  ['B-INFO-7', 'tidy', 'Player start position', 'The remembered entry point is set to where the player stands.'],
  ['B-INFO-8', 'warning', 'Negative time limit', 'A time limit must be 0 (none) or more.'],
]

const STATS: readonly Row[] = [
  ['S-CNT-3', 'blocker', 'More than 150 stats', 'ZZT itself never creates more than 150 active tiles plus the player; with more, every new bullet or message corrupts the board.'],
  ['S-CNT-4', 'warning', 'Stats nearly full', 'Bullets, messages and duplicated creatures need free stats during play. Keep some room under 150.'],
  ['S-PLR-2', 'blocker', 'Player outside the board', 'The player (stat 0) must stand inside the 60 × 25 playfield.'],
  ['S-PLR-3', 'tidy', 'Player tile', 'The tile under stat 0 must be a Player.'],
  ['S-PLR-4', 'blocker', 'Player speed 0', 'The player needs speed 1. With 0 the player freezes after one move; on the title screen no key works and ZZT seems to hang.'],
  ['S-PLR-DUP', 'warning', 'Extra player tiles', 'Player tiles besides the real one become clones that move with the player.'],
  ['S-PAIR', 'blocker', 'Active element without a stat', 'Scrolls, passages, duplicators, bombs, transporters, objects, slime and most creatures crash or misbehave without their stat.'],
  ['S-ORPHAN-1', 'warning', 'Stat on a plain tile', 'A stat sitting on an element that does not use one does nothing useful.'],
  ['S-ORPHAN-2', 'blocker', 'Stat on a monitor', 'A monitor with a stat ends the game on ordinary key presses.'],
  ['S-STACK-1', 'warning', 'Two stats on one tile', 'ZZT only ever finds the first stat on a tile: the other can never be touched, shot or edited.'],
  ['S-POS-1', 'blocker', 'Stat outside the board', 'Every stat must be inside the playfield.'],
  ['S-CYC-1', 'warning', 'Speed 0', 'A stat with speed 0 never acts (passages excepted).'],
  ['S-CYC-3', 'blocker', 'Transporter speed 0', 'Drawing a transporter divides by its speed, so speed 0 crashes ZZT.'],
  ['S-STEP-1', 'blocker', 'Step out of range', 'Directions are steps of −1, 0 or 1. Bigger steps let things jump over the board edge into memory.'],
  ['S-UNDER-1', 'blocker', 'Bad floor underneath', 'The tile under a stat must be a real element.'],
  ['S-UNDER-2', 'blocker', 'Active floor underneath', 'The tile under a stat cannot itself need a stat.'],
  ['S-CENT-1/2/3', 'blocker', 'Broken centipede links', 'Centipede parts must point at existing parts, in both directions, without loops.'],
  ['S-CODE-2', 'blocker', 'Bad bind', 'A bound object must share the program of an earlier stat.'],
  ['S-CODE-3', 'warning', 'Code on a non-object', 'Only objects and scrolls run programs.'],
  ['S-PARAM', 'warning', 'Unusual setting', 'Some settings break an element: a duplicator rate of 9 or more stops it (blocker), a bear with sensitivity 9 never moves, an object with P2 set starts locked, a bomb with a fuse is already lit.'],
  ['S-STEP-2/3', 'warning', 'Odd direction', 'Diagonal steps, or no direction on a transporter, pusher, duplicator or blink wall.'],
]

const TILES: readonly Row[] = [
  ['E-ID-1', 'blocker', 'Unknown element', 'Element numbers above 53 read past ZZT’s element table.'],
  ['E-ID-2', 'warning', 'Element 46', 'Element 46 has no definition in ZZT 3.2.'],
  ['E-SPEC', 'warning', 'Engine-only element', 'Monitors, message timers, board edges, stars and bullets are created by ZZT during play; placing them by hand has side effects.'],
  ['E-COL-1', 'info', 'Colours of empty tiles', 'Empty tiles and floors underneath keep their colour byte, which can show up again during play.'],
  ['E-KEY-1', 'warning', 'Black key or door', 'A black key or door reads a garbage key slot.'],
]

const LINKS: readonly Row[] = [
  ['P-PASS-1', 'blocker', 'Passage without a stat', 'A passage needs its stat to know where it leads.'],
  ['P-PASS-2', 'warning', 'Passage leads nowhere', 'The destination board does not exist.'],
  ['P-PASS-3', 'warning', 'Passage to the title screen', 'Destination 0 is the title screen, which is rarely intended.'],
  ['P-PASS-4', 'warning', 'No matching passage', 'The destination board has no passage of the same colour, so the player appears where they stand on that board.'],
  ['P-PASS-5', 'info', 'Arrival point', 'Shows which passage receives the player.'],
  ['P-EXIT-1', 'warning', 'Exit to a missing board', 'An edge exit points past the last board.'],
  ['P-EXIT-2', 'warning', 'One-way exit', 'The linked board does not lead back. That can be on purpose, but usually it is a forgotten link.'],
]

const CODE: readonly Row[] = [
  ['O-CODE-1', 'tidy', 'Line ends', 'ZZT programs use CR line ends only.'],
  ['O-CODE-4', 'blocker', 'Byte 0 in a program', 'A NUL byte ends the program there.'],
  ['O-NAME-1..4', 'warning', 'Object name', 'An @name only works on the very first line, and ALL, OTHERS and SELF cannot be used as names.'],
  ['O-FLAG-1', 'warning', 'More than 10 flags', 'Only 10 flags can be set at once.'],
  ['O-TEXT-1', 'warning', 'Long text line', 'Text windows show 42 characters per line cleanly.'],
  ['O-TEXT-3', 'blocker', 'Too many text lines', 'A text window holds at most 1,024 lines per turn.'],
  ['O-EXEC-2', 'warning', '#put into row 25', '#put never places anything in the bottom row.'],
  ['R-TITLE-3', 'info', 'Title screen activity', 'Creatures and objects on the title screen run behind ZZT’s menu.'],
  ['R-DARK-2', 'warning', 'Dark board without torches', 'The player may never be able to see on this board.'],
]

const GROUPS: ReadonlyArray<readonly [string, readonly Row[]]> = [
  ['World', WORLD],
  ['Boards', BOARD],
  ['Stats', STATS],
  ['Tiles', TILES],
  ['Passages and exits', LINKS],
  ['Programs and run time', CODE],
]

const OOP_LEVEL: Readonly<Record<string, RuleLevel>> = { error: 'error', warning: 'warning', style: 'style' }

export const RULES: readonly RuleEntry[] = Object.freeze([
  ...GROUPS.flatMap(([group, rows]) => rows.map(([id, level, title, explanation]) => ({ id, group, level, title, explanation }))),
  ...OOP_RULE_LIST.map((r) => ({
    id: r.id,
    group: 'ZZT-OOP lint',
    level: OOP_LEVEL[r.severity] ?? 'warning',
    title: r.title,
    // Drop the research-section references ("(03 §5, Q30)") from author-facing text.
    explanation: r.explanation.replace(/\s*\((?:UNVERIFIED, )?0\d [^)]*\)\.?$/, '.').replace(/\.\.$/, '.'),
  })),
])

export const RULE_GROUPS: readonly string[] = Object.freeze([...GROUPS.map(([g]) => g), 'ZZT-OOP lint'])

/** Does this look like a rule ID ('B-SIZE-1', 'S-CENT-1/2/3', 'L30')? */
export function isRuleId(s: string): boolean {
  return /^L\d{2,3}$/.test(s) || /^[A-Z]-[A-Z0-9]+(?:-[A-Z0-9./]+)*$/.test(s) || /^[A-Z]-[A-Z]+-[A-Z0-9]+/.test(s)
}

/**
 * The catalogue entry for an ID: exact, else the family entry
 * ('S-CENT-2' → 'S-CENT-1/2/3', 'S-PARAM-DUP' → 'S-PARAM', 'O-NAME-2' → 'O-NAME-1..4').
 */
export function findRule(id: string): RuleEntry | undefined {
  const exact = RULES.find((r) => r.id === id)
  if (exact) return exact
  const family = id.replace(/-\d+$/, '')
  return RULES.find((r) => r.id === family || r.id.startsWith(`${family}-`) || id.startsWith(`${r.id}-`))
}
