/**
 * The ZZT-OOP lint rules of docs/research/03-zzt-oop.md §16.2, with their
 * documented severity and context level. L01, L02, L03 (LF, NUL, missing
 * trailing CR) and L112 (board size) are byte-level rules owned by
 * core/validate (04 O-CODE, B-SIZE) and are deliberately absent here.
 *
 * Severity policy (03 §16.1): ERROR = ZZT shows ERR:/halts/crashes, or the
 * construct can never take effect; WARNING = valid but very likely not what
 * the author meant (suppressible per line); STYLE = works as intended.
 */

export type OopSeverity = 'error' | 'warning' | 'style'
export type OopRuleContext = 'P' | 'B' | 'W' | 'P/B'

export interface OopRule {
  readonly id: string
  readonly severity: OopSeverity
  readonly context: OopRuleContext
  /** Short title. */
  readonly title: string
  /** Why it matters, with the research reference. */
  readonly explanation: string
}

const RULE_LIST: readonly OopRule[] = [
  { id: 'L04', severity: 'warning', context: 'P', title: 'Line longer than 255 bytes', explanation: 'ZZT reads text, #play music and the window title with a 255-character Pascal string: everything after byte 255 of the line is dropped (03 §1.5).' },
  { id: 'L05', severity: 'warning', context: 'P', title: 'Tab used as a separator', explanation: 'Only the space character separates words and numbers. A tab ends the word, and the next argument reads as empty (03 §1.2, Q32).' },
  { id: 'L10', severity: 'warning', context: 'P', title: '@name not on the first byte', explanation: "ZZT only reads the object name from byte 0 of the program. An '@' line anywhere else is skipped like a comment (03 §2.1, §12, Q37)." },
  { id: 'L11', severity: 'warning', context: 'P', title: 'Label on the first line', explanation: 'Labels are found by searching for CR + ":" + name. The first line has no CR before it, so a label there is never reached (03 §2.2, §10.3, Q18).' },
  { id: 'L12', severity: 'warning', context: 'P', title: 'Label does not start with a letter', explanation: 'A send word must start with a letter, ":" or "_", so no #send can reach this label by name. Only a hyperlink with exactly this text, or an empty send word (which reaches only the first such label) can (03 §10.3, Q42).' },
  { id: 'L13', severity: 'warning', context: 'P', title: 'Label longer than 20 characters', explanation: 'Send words are truncated to 20 characters, and the match is rejected when the next label character is a letter or "_". A label whose 21st character is a letter or "_" cannot be reached by its full name (03 §1.3, §10.3).' },
  { id: 'L14', severity: 'warning', context: 'P', title: 'Label named like a command', explanation: 'The bare form #name runs the command instead of jumping. Use #send name or a target prefix to reach this label (03 §5).' },
  { id: 'L15', severity: 'warning', context: 'P', title: 'Label :restart', explanation: 'Sending RESTART always jumps to the first line without searching, so a :restart label is never reached from code (03 §10.5).' },
  { id: 'L16', severity: 'warning', context: 'P', title: 'Send reaches a different label first', explanation: 'A send matches the first label that starts with the word and continues with anything but a letter or "_": #send hit also matches :hit2 or :hit-me if they come first (03 §10.3, Q18).' },
  { id: 'L17', severity: 'warning', context: 'P/B', title: 'Duplicate label', explanation: 'The first active copy of a label always wins. Later copies are reachable only after the earlier ones are zapped, and nothing zaps this label (03 §10.3, wiki:Label).' },
  { id: 'L18', severity: 'warning', context: 'P', title: 'Comment will be restored as a label', explanation: "ZZT cannot tell a comment from a zapped label: #restore turns the first matching 'word line back into :word, prose included (03 §2.3, §10.7)." },
  { id: 'L20', severity: 'error', context: 'P', title: 'Bad direction in a move', explanation: 'ZZT shows "ERR: Bad direction". For / the error repeats every tick; ? halts the object (03 §2.4, Q14).' },
  { id: 'L21', severity: 'warning', context: 'P', title: 'Text after a move', explanation: 'After /dir or ?dir the rest of the line is the next instruction, run on the next turn. Anything but /, ?, #, \' or @ there is shown as text (03 §2.4, Q12).' },
  { id: 'L30', severity: 'error', context: 'P', title: 'Bad command', explanation: 'A #word that is not one of the 27 commands is sent as a label to this object. With no matching label (and no ":" target) ZZT shows "ERR: Bad command" and halts the object (03 §5).' },
  { id: 'L31', severity: 'error', context: 'P', title: 'Missing or bad direction', explanation: 'Directions are n s e w i (and north south east west idle), seek, flow, rnd, rndns, rndne, optionally after cw, ccw, opp or rndp. Anything else gives "ERR: Bad direction" (03 §6, §3.5).' },
  { id: 'L32', severity: 'error', context: 'P', title: '#put with no direction', explanation: '#put with a direction that is always (0,0) gives "ERR: Bad #PUT" (03 §4.2).' },
  { id: 'L33', severity: 'error', context: 'P', title: 'Unknown kind', explanation: 'Kinds are an optional colour (blue green cyan red purple yellow white) and an element name written without spaces or punctuation (blinkwall, spinninggun, sliderns). Anything else gives "ERR: Bad #PUT/#BECOME/#CHANGE" or "Bad object kind" (03 §8.1, §8.3).' },
  { id: 'L34', severity: 'warning', context: 'P', title: 'Missing element: board edge', explanation: "An empty element word silently means element 1, the board edge (03 §8.2, Q10): inside the playfield it blocks creatures and shots, and the player walking into it leaves through the board's exit in that direction (a wall if that exit is not set; ELEMENTS.PAS ElementBoardEdgeTouch). Suppress this if it is deliberate." },
  { id: 'L35', severity: 'error', context: 'P', title: 'Unknown counter', explanation: '#give and #take only know health, ammo, gems, torches, score and time. Any other word does nothing (03 §9).' },
  { id: 'L36', severity: 'error', context: 'P', title: 'Missing or zero amount', explanation: '#give and #take need a positive number; there is no sign. A missing, zero or non-numeric amount does nothing (03 §9, §1.4).' },
  { id: 'L37', severity: 'warning', context: 'P', title: 'Number above 32767', explanation: 'ZZT stores numbers in a 16-bit signed integer. What happens above 32767 is not verified (03 §1.4).' },
  { id: 'L38', severity: 'warning', context: 'P', title: 'Else-command looks like prose', explanation: 'The rest of the line after #if <condition>, #try <dir> and #give/#take <counter> <n> runs as a command when the condition holds or the action fails (03 §9, Q2, Q15).' },
  { id: 'L39', severity: 'warning', context: 'P', title: 'TIME counts elapsed seconds', explanation: 'TIME is the number of seconds already spent on the board: #give time reduces the time left, #take time adds to it (03 §9, Q3).' },
  { id: 'L40', severity: 'error', context: 'P', title: '#char out of range', explanation: '#char accepts 1..255. A missing value, 0 or a larger number is ignored (03 §4.2, Q11).' },
  { id: 'L41', severity: 'error', context: 'P', title: '#cycle missing or 0', explanation: '#cycle needs a number of at least 1; 0 or a missing value is ignored (03 §4.2, Q11).' },
  { id: 'L42', severity: 'style', context: 'P', title: '#cycle above 420', explanation: 'The tick counter wraps at 420, so a cycle above 420 runs at most once every 420 ticks (03 §3.1).' },
  { id: 'L43', severity: 'error', context: 'P', title: 'Missing flag name', explanation: 'A flag name must start with a letter or "_". An empty name never does what was meant: #if tests "is any flag slot free", #set/#clear act on an empty slot (03 §11, Q34).' },
  { id: 'L44', severity: 'warning', context: 'P', title: 'Flag name longer than 20 characters', explanation: 'Flag names are truncated to 20 characters, so different long names can collide (03 §11).' },
  { id: 'L45', severity: 'warning', context: 'P', title: 'Flag named like a condition', explanation: '#if reads not, alligned, contact, blocked, energized and any as conditions, so a flag with one of these names can be set but never tested (03 §7.1).' },
  { id: 'L46', severity: 'warning', context: 'P', title: 'Misspelt condition', explanation: 'This word is not a condition keyword, so #if tests a flag of that name instead. The keyword is spelled ALLIGNED (two Ls) in ZZT 3.2 (03 §7.1, Q24).' },
  { id: 'L47', severity: 'warning', context: 'W', title: 'Flag never set', explanation: 'No #set anywhere in the world (and no preset flag in the world header) sets this flag (03 §11).' },
  { id: 'L48', severity: 'style', context: 'W', title: 'More than 10 flags', explanation: 'Only 10 flags can be set at once; setting an 11th silently overwrites the 10th slot (03 §11, Q24).' },
  { id: 'L49', severity: 'warning', context: 'P', title: 'Direction after #try', explanation: 'After #try <dir>, the next word is a command, not a second direction: #try n s means "if blocked, send label S". Write #try n /s or #try n go s (03 §4.2, Q15).' },
  { id: 'L50', severity: 'warning', context: 'P', title: '#go with no direction', explanation: '#go with a (0,0) direction tests the object\'s own tile, which is never free, so the object waits on this line forever (03 §4.2, Q13).' },
  { id: 'L51', severity: 'warning', context: 'P', title: 'Constant outcome', explanation: '#try i always fails, #shoot i and #throwstar i fire nothing but end the turn, #if blocked i and #if any player are always true (03 §6, Q34).' },
  { id: 'L52', severity: 'error', context: 'P', title: 'Colour on a fixed-colour element never matches', explanation: 'Fixed-colour elements match a colour of 0..7, but colour words are 9..15, so #if any <colour> <kind> and #change <colour> <kind> … never match (03 §8.5, Q6).' },
  { id: 'L53', severity: 'warning', context: 'P', title: 'Colour ignored', explanation: 'This element always has its own fixed colour; the colour word is ignored when it is placed (03 §8.4).' },
  { id: 'L54', severity: 'warning', context: 'P', title: 'Surprising new stat', explanation: 'Elements created by #put, #become and #change get all-zero parameters (03 §8.4, Q5, Q40).' },
  { id: 'L55', severity: 'warning', context: 'P', title: '#become object loses the code', explanation: '#become object creates a new object with no code and character 0 (03 §4.2, Q5).' },
  { id: 'L56', severity: 'warning', context: 'P/B', title: '#change may remove this object', explanation: '#change destroys matching statful tiles. Removing this object, or a stat with a lower index, shifts the stat list and the rest of this turn runs another stat\'s code (03 §4.2, Q8).' },
  { id: 'L57', severity: 'error', context: 'P', title: '#zap/#restore restart', explanation: 'RESTART is position 0, so #zap restart / #restore restart overwrite the second byte of the program (with all: or others:, also through nil pointers) (03 §10.7, Q16).' },
  { id: 'L58', severity: 'warning', context: 'P', title: '#zap/#restore with a named target', explanation: 'Because of an engine bug only the first object with that name is affected, and afterwards a label named after the target may be zapped or restored in this object (03 §10.7, Q16).' },
  { id: 'L59', severity: 'style', context: 'P', title: 'Targeted #restore restores one copy', explanation: '#restore all:/others:/self:x restores only the first zapped copy in each object (03 §10.7).' },
  { id: 'L60', severity: 'warning', context: 'P', title: 'Zapped copy will not be restored', explanation: "After the first copy, #restore only restores lines that are exactly 'name and whose next line does not start with a letter or \"_\" (03 §10.7, wiki:Restore)." },
  { id: 'L61', severity: 'error', context: 'P/B', title: '#bind to itself', explanation: '#bind frees this object\'s code and then uses the found object\'s code. Binding to itself (self, all/others reaching it, or its own name) uses freed memory (03 §4.2, Q4).' },
  { id: 'L62', severity: 'error', context: 'B', title: '#bind to a missing name', explanation: 'No object on this board has that @name, and programs cannot gain new names, so this #bind never does anything (03 §4.2, §12).' },
  { id: 'L63', severity: 'warning', context: 'B', title: '#bind on shared code', explanation: "This object's code is shared (it is bound, or others are bound to it). #bind frees that code while the others still use it (03 §4.2, Q4)." },
  { id: 'L64', severity: 'warning', context: 'B', title: 'Unknown target', explanation: 'No object on this board has this @name, so the send does nothing (03 §10.2).' },
  { id: 'L65', severity: 'warning', context: 'P', title: 'Send to a missing label', explanation: 'This object has no such label, so the send silently does nothing (03 §4.2).' },
  { id: 'L66', severity: 'error', context: 'P', title: 'Send word longer than 20 characters', explanation: 'The whole target:label token is one word of at most 20 characters; the rest is cut off, so the send goes to the wrong place or nowhere (03 §10.8).' },
  { id: 'L67', severity: 'warning', context: 'P/B', title: 'Unaddressable name', explanation: 'all, others and self are special targets, a ":" splits a target, and an empty name word is only reachable by an empty target (03 §12).' },
  { id: 'L68', severity: 'style', context: 'B', title: 'Shared name', explanation: 'Several objects have this name: sends reach all of them, but #bind, #zap and #restore use only the first (03 §12).' },
  { id: 'L69', severity: 'warning', context: 'P', title: '#lock without #unlock', explanation: 'A locked object ignores labels from other objects and the engine. If it stops while locked, nothing can ever wake it again (03 §10.6, wiki:Lock).' },
  { id: 'L70', severity: 'style', context: 'P', title: 'Commands after #endgame', explanation: '#endgame only sets health to 0; the commands after it still run this turn (03 §4.2, Q36).' },
  { id: 'L80', severity: 'warning', context: 'P', title: 'Text line too long', explanation: 'Text windows show 42 clean characters per line; longer lines overwrite the frame, and lines are cut at 50 characters (03 §13.3).' },
  { id: 'L81', severity: 'warning', context: 'P', title: 'Hyperlink or centred text too long', explanation: 'Hyperlink text fits 37 characters and centred text 43 before it overwrites the window frame (03 §13.3).' },
  { id: 'L82', severity: 'error', context: 'P', title: 'Hyperlink target never matches', explanation: 'Hyperlinks are not uppercased: targets (ALL, OTHERS, SELF, names) and RESTART must be written in upper case, otherwise the link silently does nothing (03 §13.4, Q19).' },
  { id: 'L83', severity: 'error', context: 'P', title: 'Hyperlink link longer than 20 characters', explanation: 'ZZT keeps only the first 20 characters after "!" before looking for ";", so a longer link is cut (03 §13.4).' },
  { id: 'L84', severity: 'warning', context: 'P/B', title: 'Hyperlink to a missing label', explanation: 'Choosing this hyperlink sends a label that does not exist, so nothing happens (03 §13.4).' },
  { id: 'L85', severity: 'warning', context: 'P', title: 'Hyperlink label matched literally', explanation: 'Hyperlink labels are matched literally, spaces and punctuation included: "! yes" does not reach :yes (03 §13.4).' },
  { id: 'L86', severity: 'style', context: 'P', title: 'Hyperlink without ";"', explanation: 'Without ";" the window shows the whole line, "!label" included (03 §13.3).' },
  { id: 'L87', severity: 'style', context: 'P', title: 'Help-file hyperlink', explanation: '!-file links open a help file from ZZT.DAT or from disk; the world must ship that file (03 §13.4).' },
  { id: 'L88', severity: 'warning', context: 'P', title: 'Single hyperlink or centred line', explanation: 'A turn that shows exactly one line uses the message bar, which shows ! and $ lines raw. Add a second line (even a blank one) to open a window (03 §13.6, Q23).' },
  { id: 'L89', severity: 'style', context: 'P', title: 'Text line plus blank line', explanation: 'One text line followed by a blank line is two lines, so it opens a window instead of the message bar (03 §13.1, Q22).' },
  { id: 'L90', severity: 'warning', context: 'P', title: 'Words after the command are ignored', explanation: 'ZZT skips the rest of the line after this command. Text there is never shown (03 §2.5).' },
  { id: 'L91', severity: 'style', context: 'P', title: 'Unreachable code', explanation: 'Nothing can reach these lines: they follow an instruction that never falls through, and no label (or restorable zapped label) comes first (03 §2.2, §10.7).' },
  { id: 'L92', severity: 'error', context: 'P', title: 'More than 1024 text lines', explanation: 'A text window holds at most 1024 lines and ZZT does not check: more lines in one turn overwrite memory (03 §13.1).' },
  { id: 'L95', severity: 'error', context: 'B', title: 'Scroll moves or replaces itself', explanation: 'After a scroll runs, ZZT removes the stat at its original position. A scroll that moved or died is not there, and ZZT removes stat -1 (crash). A statful #become is created and immediately removed (03 §13.5, Q27).' },
  { id: 'L96', severity: 'warning', context: 'B', title: 'Pointless in a scroll', explanation: 'A scroll runs its program once, when touched, and is then removed: turn-ending commands stop it early, and labels for engine messages never run (03 §13.5).' },
  { id: 'L100', severity: 'warning', context: 'P', title: '#play duration 0 (256 ticks)', explanation: 'A computed duration of 0 (t3, s3, …) plays for 256 ticks, about 14 seconds (03 §14.2, Q28).' },
  { id: 'L101', severity: 'warning', context: 'P', title: '#play duration above 255', explanation: 'Durations are stored in one byte, so values above 255 wrap around (UNVERIFIED, 03 §14.2).' },
  { id: 'L102', severity: 'warning', context: 'P', title: 'More than 127 notes on one line', explanation: 'The sound buffer is a 255-character string with 2 bytes per note: notes after the 127th are lost (03 §14.5).' },
  { id: 'L103', severity: 'warning', context: 'P', title: 'Too much music in one turn', explanation: '#play does not end the turn, so consecutive lines are queued at once, and a line that would make the queue exceed 127 notes is dropped. Put a turn-ending wait (for example /i) between them (03 §14.5, Q28).' },
  { id: 'L104', severity: 'warning', context: 'P', title: 'B# or C! in #play', explanation: 'B# and C! use frequency-table slots that are never filled, so they are most likely silent (UNVERIFIED, 03 §14.3).' },
  { id: 'L105', severity: 'style', context: 'P', title: '#play notation', explanation: '3 is always the triplet modifier (never a drum); + above octave 6 and - below 1 do nothing; other characters are ignored (03 §14.1).' },
  { id: 'L110', severity: 'warning', context: 'B', title: 'Object never runs', explanation: 'An object with Cycle 0 never runs its program; labels sent to it are never executed (03 §3.1, Q35).' },
  { id: 'L111', severity: 'style', context: 'B', title: 'Object starts locked', explanation: 'P2 is non-zero, so the object starts locked and ignores TOUCH, SHOT and sends from others until it runs #unlock (03 §10.6).' },
  { id: 'L113', severity: 'warning', context: 'B', title: 'Board is full', explanation: 'A board holds the player plus 150 stats. When it is full, #put and #change can create an element that needs a stat only where they first removed one (elsewhere the tile is left empty), #shoot and #throwstar fire nothing but change the last stat, and a message can lock the last stat (03 §8.4, §4.2, Q29).' },
]

export const OOP_RULES: ReadonlyMap<string, OopRule> = new Map(RULE_LIST.map((r) => [r.id, r]))
export const OOP_RULE_LIST: readonly OopRule[] = RULE_LIST
