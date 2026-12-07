/**
 * Engine rules by ID (UI-SPEC §18.1 "Engine rules"): the validation checklist
 * of docs/research/04-limits-and-quirks.md §12 in plain language, plus the
 * ZZT-OOP lint rules, whose titles and explanations come from src/core/oop
 * (OOP_RULE_LIST, docs/research/03-zzt-oop.md §16).
 */

import { OOP_RULE_LIST } from '../../../core/oop'

/** 'encoding': the editor cannot store the text in a .ZZT at all (ZZT itself never sees it). */
export type RuleLevel = 'blocker' | 'tidy' | 'warning' | 'info' | 'error' | 'style' | 'encoding'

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
  encoding: 'Can’t be stored',
}

type Row = readonly [id: string, level: RuleLevel, title: string, explanation: string]

const WORLD: readonly Row[] = [
  ['W-BC-1', 'blocker', 'Too many boards', 'A world holds the title screen plus at most 100 boards.'],
  ['W-BC-3', 'blocker', 'Damaged board', 'ZZT reads a board without checking where its data ends, so a board cut short makes it load garbage tiles and stats, or crash. The editor keeps such a board read-only; the fix replaces it with what could be read.'],
  ['W-HDR-1', 'tidy', 'Old header layout', 'The world uses the header layout from before ZZT 3.2. ZZT 3.2 still loads it, but writes every world in its own layout; a clean export does the same.'],
  ['W-HDR-2', 'warning', 'Start board', 'Play starts on the board chosen in World settings. It must exist, and starting on the title screen is almost always a mistake.'],
  ['W-HDR-3', 'tidy', 'Saved-game marker', 'A .ZZT must not be marked as a saved game, or ZZT’s editor refuses to open it.'],
  ['W-HDR-5', 'warning', 'Starting inventory', 'Starting health must be above 0, counters must not be negative, and keys are either held or not.'],
  ['W-HDR-6', 'warning', 'Torch or energizer already running', 'The header keeps the time left on a lit torch and on an energizer. Non-zero values start the game with a torch burning or the player energized; ZZT writes them only into saved games.'],
  ['W-HDR-7', 'tidy', 'Time-limit timers', 'These timers belong to a game in progress (the seconds spent on the current board). A .ZZT has both at 0.'],
  ['W-HDR-8', 'info', 'SECRET flag', 'With the SECRET flag preset, ZZT’s built-in editor refuses to open the world (“Can not edit”). Playing is not affected.'],
  ['W-HDR-9', 'tidy', 'Unused header bytes', 'ZZT never reads these bytes. Its own save writes back the unused bytes inside the world settings as it loaded them, and zeroes the padding after them. A clean export zeroes them all; preserve mode keeps them until fixed.'],
  ['W-NAME-1', 'tidy', 'World name = file name', 'ZZT reloads the world by its stored name when play starts, so the name must match the file name.'],
  ['W-NAME-2', 'blocker', 'File name', 'The file name must be 1–8 characters that DOS accepts; letters, digits and - are safest.'],
  ['W-NAME-3', 'warning', 'Official world name', 'A world file named like one that ships with ZZT (TOWN, DEMO, CAVES, DUNGEONS, CITY, BEST, TOUR): ZZT’s world list (W) shows the official world’s description instead of the file name, and in a ZZT install both keep their high scores in the same .HI file. A warning for a new world about to be saved under such a name; for a file that already has it, such as the official world itself, only good to know. The in-browser playtest runs a renamed copy, so it is not affected.'],
  ['W-MEM-1', 'warning', 'World size', 'Very large worlds run out of memory on real DOS setups. Keep the file under about 400 KB.'],
]

const BOARD: readonly Row[] = [
  ['B-SIZE-1', 'blocker', 'Board over 20,000 bytes', 'ZZT writes the board into a 20,000-byte buffer whenever the player leaves it; anything bigger overwrites memory and crashes.'],
  ['B-SIZE-2', 'warning', 'Board nearly full', 'Boards grow during play (duplicators copying objects, #put). Leave some room under 20,000 bytes.'],
  ['B-RLE-1', 'blocker', 'Tile data damaged', 'The board’s tile data must describe exactly 1,500 tiles.'],
  ['B-RLE-2', 'tidy', 'Run of 256 tiles', 'A run count of 0 means 256 tiles. ZZT reads it, but its own encoder never writes it and some old editors crash on it; the fix re-encodes the tiles exactly as ZZT would.'],
  ['B-INFO-1', 'warning', 'Board title', 'Titles hold at most 50 characters (longer is a blocker); ZZT’s editor shows 42. Titles never show in play, but an untitled board is hard to find in board lists. ZZT’s own editor can leave a board untitled too (Clear board).'],
  ['B-INFO-3', 'warning', 'Dark title screen', 'A dark title screen shows almost nothing behind ZZT’s menu.'],
  ['B-INFO-6', 'tidy', 'Leftover message', 'A board saved in the middle of a message keeps its text. Only the message timer saved with it can show it again, and only if the player arrives after leaving some board in the middle of its message (ZZT then still has a timer in its hidden corner tile). It is cleared for a .ZZT.'],
  ['B-INFO-7', 'tidy', 'Player start position', 'The remembered entry point is set to where the player stands.'],
  ['B-INFO-8', 'warning', 'Negative time limit', 'A time limit must be 0 (none) or more.'],
  ['B-INFO-9', 'tidy', 'Unused board-settings bytes', 'ZZT never reads the padding at the end of the board settings. A clean export writes zeros; preserve mode keeps the original bytes until fixed.'],
]

const STATS: readonly Row[] = [
  ['S-CNT-1', 'blocker', 'No stats at all', 'Every board needs stat 0, the player. Without it ZZT keeps the previous board’s player record, and movement, the camera and every creature use that stale position.'],
  ['S-CNT-2', 'blocker', 'Stat table overflow', 'The board has more stats than ZZT’s stat table can hold; loading it writes the extra ones over the board settings and other memory.'],
  ['S-CNT-3', 'blocker', 'More than 150 stats', 'ZZT itself never creates more than 150 active tiles plus the player; with more, every new bullet or message corrupts the board.'],
  ['S-CNT-4', 'warning', 'Stats nearly full', 'Bullets, messages and duplicated creatures need free stats during play. Keep some room under 150.'],
  ['S-PLR-1', 'blocker', 'Every board keeps its player', 'Stat 0 is the player and must exist on every board, the title screen too. Tools never erase or paint over it; use Move player to put it somewhere else.'],
  ['S-PLR-2', 'blocker', 'Player outside the board', 'The player (stat 0) must stand inside the 60 × 25 playfield.'],
  ['S-PLR-3', 'tidy', 'Player tile', 'The tile under stat 0 must be a Player.'],
  ['S-PLR-4', 'blocker', 'Player speed 0', 'The player needs speed 1. With 0 the player freezes after one move; on the title screen no key works and ZZT seems to hang.'],
  ['S-PLR-5', 'tidy', 'Leftover player values', 'The player stat’s unused fields (direction, P1–P3, centipede links, code) hold stale values. Nothing reads them while playing; the fix writes ZZT’s plain values.'],
  ['S-PLR-DUP', 'warning', 'Extra player tiles', 'Player tiles besides the real one become clones that move with the player.'],
  ['S-PAIR', 'blocker', 'Active element without a stat', 'Scrolls, passages, duplicators, bombs, transporters, objects, slime and most creatures crash or misbehave without their stat.'],
  ['S-ORPHAN-1', 'warning', 'Stat on a plain tile', 'A stat sitting on an element that does not use one does nothing useful.'],
  ['S-ORPHAN-2', 'blocker', 'Stat on a monitor', 'A monitor with a stat ends the game on ordinary key presses.'],
  ['S-STACK-1', 'warning', 'Two stats on one tile', 'ZZT only ever finds the first stat on a tile: the other can never be touched, shot or edited. When one of them moves away or dies, ZZT puts back the tile it saved underneath, and the other stat becomes whatever that tile is: a creature saved underneath comes alive as that creature, plain floor leaves an orphan stat.'],
  ['S-POS-1', 'blocker', 'Stat outside the board', 'Every stat must be inside the playfield.'],
  ['S-POS-2', 'tidy', 'Leftover message timer', 'A stat at (0,0) is the timer ZZT adds while a message flashes at the bottom of the screen. Saved with the board, it is harmless: it lingers unused, or shows the board’s old message once more; the fix removes it.'],
  ['S-CYC-1', 'warning', 'Speed 0', 'A stat with speed 0 never acts (passages excepted).'],
  ['S-CYC-2', 'blocker', 'Negative speed', 'ZZT’s editor never writes a negative speed (a duplicator with rate 10 or more does while playing); it acts like the same speed without the minus. It blocks saving in Basic mode and is a warning in Expert mode; the fix sets the element’s usual speed.'],
  ['S-CYC-3', 'blocker', 'Transporter speed 0', 'Drawing a transporter divides by its speed, so speed 0 crashes ZZT.'],
  ['S-CYC-6', 'warning', 'Speed above 420', 'ZZT’s tick counter runs from 1 to 420 and starts again, so a speed above 420 acts at most once per round, or never.'],
  ['S-STEP-1', 'blocker', 'Step out of range', 'Directions are steps of −1, 0 or 1. Bigger steps let moving things jump over the board edge into memory; a transporter with a bigger step just never works (warning).'],
  ['S-UNDER-1', 'blocker', 'Bad floor underneath', 'The tile under a stat must be a real element.'],
  ['S-UNDER-2', 'blocker', 'Active floor underneath', 'The tile under a stat cannot itself need a stat.'],
  ['S-UNDER-3', 'warning', 'Board edge underneath', 'When the stat moves away, a board-edge tile appears in the playfield. The player walking into it leaves through the board’s exit in that direction (it is a wall if that exit is not set). A known trick.'],
  ['S-CENT-1/2/3', 'blocker', 'Broken centipede links', 'Centipede parts must point at existing parts, in both directions, without loops.'],
  ['S-CENT-4', 'tidy', 'Centipede links on other stats', 'Only centipede heads and segments use leader and follower links; ZZT’s editor writes −1 for every other stat, and the fix does the same.'],
  ['S-CODE-2', 'blocker', 'Bad bind', 'A bound object must share the program of an earlier stat.'],
  ['S-CODE-3', 'warning', 'Code on a non-object', 'Only objects and scrolls run programs.'],
  ['S-CODE-4', 'warning', 'Object starts mid-program', 'An object normally starts at position 0 (the top) or −1 (halted). Another position resumes in the middle of its program, as a saved game would; positions past the end act as #end.'],
  ['S-CODE-5', 'tidy', 'Leftover memory pointers', 'ZZT saves memory addresses in stat records. Nothing reads them while playing; a clean export writes zeros, and preserve mode keeps them until fixed.'],
  ['S-PARAM', 'warning', 'Unusual setting', 'Some settings break an element: a duplicator rate of 9 stops it for good, and 10 or more gives a negative speed that keeps it acting (blocker); a bear with sensitivity 9 never moves, an object with P2 set starts locked, a bomb with a fuse is already lit.'],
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
  ['P-PASS-4', 'warning', 'No matching passage', 'The destination board has no passage of the same colour, so the player appears where they stand on that board. Passages on the title screen are skipped unless play can reach it (a passage leads to board 0, a program elsewhere can create one, or play starts there): behind ZZT’s menu nobody can touch them.'],
  ['P-PASS-5', 'info', 'Arrival point', 'Shows which passage receives the player (not for title-screen passages that play can never reach).'],
  ['P-PASS-6', 'info', 'Passage to the same board', 'The player moves to the matching passage on this same board, after the usual passage pause.'],
  ['P-EXIT-1', 'warning', 'Exit to a missing board', 'An edge exit points past the last board.'],
  ['P-EXIT-2', 'warning', 'One-way exit', 'The linked board does not lead back. That can be on purpose, but usually it is a forgotten link.'],
]

const CODE: readonly Row[] = [
  ['O-CODE-1', 'tidy', 'Line ends', 'ZZT programs use CR line ends only.'],
  ['O-CODE-2', 'tidy', 'Last line break', 'ZZT ends every program line, the last one too, with CR. The game runs an unterminated last line, but ZZT’s built-in editor garbles it.'],
  ['O-CODE-3', 'blocker', 'Program too long', 'A program holds at most 32,767 bytes, and the whole board must stay under 20,000 bytes anyway.'],
  ['O-CODE-4', 'blocker', 'Byte 0 in a program', 'A NUL byte ends the program there.'],
  ['CP437', 'encoding', 'Character not in CP437', 'ZZT stores one byte per character from the IBM PC’s CP437 set. A character outside it (a tab typed in the code, an emoji, most accented letters) has no byte and cannot be stored in a ZZT world: it would be saved as ?. Insert CP437 symbols with Alt+A.'],
  ['O-NAME-1..4', 'warning', 'Object name', 'An @name only works on the very first line, and ALL, OTHERS and SELF cannot be used as names.'],
  ['O-FLAG-1', 'warning', 'More than 10 flags', 'Only 10 flags can be set at once.'],
  ['O-FLAG-2', 'warning', 'Preset flag programs can’t use', 'Programs name flags with ZZT-OOP words: A–Z, 0–9, : and _, upper case, not starting with a digit. A preset flag spelled otherwise can never be tested or cleared, a repeated one is cleared only once, and one longer than a flag slot is cut.'],
  ['O-FLAG-3', 'warning', 'Flag named like a condition', '#if reads NOT, ALLIGNED, CONTACT, BLOCKED, ENERGIZED and ANY as built-in conditions, never as flags, so a flag with one of those names can only be cleared.'],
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

/** Does a combined catalogue ID ('S-CENT-1/2/3', 'O-NAME-1..4') cover a numbered ID ('S-CENT-2')? */
export function ruleCovers(entryId: string, id: string): boolean {
  const combined = /^(.+)-(\d+(?:\/\d+)+|\d+\.\.\d+)$/.exec(entryId)
  const numbered = /^(.+)-(\d+)$/.exec(id)
  if (!combined || !numbered || combined[1] !== numbered[1]) return false
  const n = Number(numbered[2])
  const nums = combined[2]
  if (nums.includes('..')) {
    const [lo, hi] = nums.split('..').map(Number)
    return n >= lo && n <= hi
  }
  return nums.split('/').map(Number).includes(n)
}

/**
 * Lint IDs that name a validator rule (docs/research/03-zzt-oop.md §16.2):
 * the byte-level L-codes the Code panel reports are the validator's O-CODE /
 * B-SIZE rules, so "Why?" on them opens those entries.
 */
export const RULE_ALIASES: Readonly<Record<string, string>> = {
  L01: 'O-CODE-1',
  L02: 'O-CODE-4',
  L03: 'O-CODE-2',
  L112: 'B-SIZE-1',
}

/**
 * The catalogue entry for an ID (after RULE_ALIASES): exact, else the combined entry that covers
 * it ('S-CENT-2' → 'S-CENT-1/2/3', 'S-STEP-3' → 'S-STEP-2/3', 'O-NAME-2' →
 * 'O-NAME-1..4'), else the family entry ('S-PARAM-DUP' → 'S-PARAM').
 * Case-insensitive.
 */
export function findRule(id: string): RuleEntry | undefined {
  const raw = id.trim().toUpperCase()
  const key = RULE_ALIASES[raw] ?? raw
  const exact = RULES.find((r) => r.id === key)
  if (exact) return exact
  const combined = RULES.find((r) => ruleCovers(r.id, key))
  if (combined) return combined
  const family = key.replace(/-\d+$/, '')
  return RULES.find((r) => r.id === family || r.id.startsWith(`${family}-`) || key.startsWith(`${r.id}-`))
}
