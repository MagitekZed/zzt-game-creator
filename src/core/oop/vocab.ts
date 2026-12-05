/**
 * ZZT-OOP vocabularies with short author-facing documentation
 * (docs/research/03-zzt-oop.md §4, §6-§10, §14, §18.2). Used by the analyzer,
 * the completion source and hover help.
 *
 * Every word list is exactly what OOP.PAS compares against; nothing here is an
 * alias or an extension.
 */

import { ELEMENTS, COLOR_NAMES, COLOR_SPECIAL_MIN } from '../elements'
import { oopStringToWord } from './lexer'

export interface VocabEntry {
  /** The word as written in code (lower case, which is how authors usually type it). */
  readonly word: string
  /** One-line grammar or signature. */
  readonly detail: string
  /** A short explanation. */
  readonly doc: string
}

// ---------------------------------------------------------------------------
// Commands (OOP.PAS:606-799; 03 §4)
// ---------------------------------------------------------------------------

export type OopCommandName =
  | 'BECOME' | 'BIND' | 'CHANGE' | 'CHAR' | 'CLEAR' | 'CYCLE' | 'DIE' | 'END' | 'ENDGAME'
  | 'GIVE' | 'GO' | 'IDLE' | 'IF' | 'LOCK' | 'PLAY' | 'PUT' | 'RESTART' | 'RESTORE' | 'SEND'
  | 'SET' | 'SHOOT' | 'TAKE' | 'THROWSTAR' | 'TRY' | 'UNLOCK' | 'WALK' | 'ZAP'

export interface CommandEntry extends VocabEntry {
  readonly name: OopCommandName
  /** 'always' = ends the turn (03 §3.2); 'maybe' = only on some outcomes. */
  readonly endsTurn: 'always' | 'maybe' | 'never'
}

const COMMAND_LIST: readonly CommandEntry[] = [
  { name: 'BECOME', word: 'become', endsTurn: 'always', detail: '#become <kind>', doc: 'Replaces this object with <kind> and ends the turn. A statful kind gets a fresh all-zero stat (an object loses its code).' },
  { name: 'BIND', word: 'bind', endsTurn: 'never', detail: '#bind <name>', doc: "Replaces this object's code with the code of the first object named <name>, then continues at line 2 of that code. The old code is freed even if shared." },
  { name: 'CHANGE', word: 'change', endsTurn: 'never', detail: '#change <kind> <kind>', doc: 'Turns every tile matching the first kind into the second kind (players are never changed).' },
  { name: 'CHAR', word: 'char', endsTurn: 'never', detail: '#char <1..255>', doc: 'Sets the character this object is drawn with. 0 or values above 255 are ignored.' },
  { name: 'CLEAR', word: 'clear', endsTurn: 'never', detail: '#clear <flag>', doc: 'Clears a world flag. Silent if it is not set.' },
  { name: 'CYCLE', word: 'cycle', endsTurn: 'never', detail: '#cycle <n>', doc: 'Runs this object every n ticks (n >= 1; 1 is fastest). 0 is ignored.' },
  { name: 'DIE', word: 'die', endsTurn: 'always', detail: '#die', doc: 'Removes this object (the tile becomes empty) after the text of this turn is shown.' },
  { name: 'END', word: 'end', endsTurn: 'always', detail: '#end', doc: 'Stops the program until a label is sent to it. The rest of the line is ignored.' },
  { name: 'ENDGAME', word: 'endgame', endsTurn: 'never', detail: '#endgame', doc: "Sets health to 0; the game ends on the player's next tick. This object keeps running this turn." },
  { name: 'GIVE', word: 'give', endsTurn: 'never', detail: '#give <counter> <n> [command]', doc: 'Adds n to a counter (health ammo gems torches score time). If the total would pass 32767 nothing changes and the rest of the line runs as a command.' },
  { name: 'GO', word: 'go', endsTurn: 'always', detail: '#go <direction>', doc: 'Moves one step (pushing what it can) and ends the turn. If blocked, waits on this line and retries every tick.' },
  { name: 'IDLE', word: 'idle', endsTurn: 'always', detail: '#idle', doc: 'Ends this turn.' },
  { name: 'IF', word: 'if', endsTurn: 'never', detail: '#if <condition> [then] <command>', doc: 'Runs the rest of the line as a command (with or without #) when the condition holds. Conditions: a flag, not, alligned, contact, blocked <dir>, energized, any <kind>.' },
  { name: 'LOCK', word: 'lock', endsTurn: 'never', detail: '#lock', doc: 'Ignores labels sent by other objects and by the engine (touch, shot, ...). Jumps made by this object still work.' },
  { name: 'PLAY', word: 'play', endsTurn: 'never', detail: '#play <music>', doc: 'Queues music: durations t s i q h w (. dotted, 3 triplet), notes a-g with # or !, x rest, + - octave, digits drums.' },
  { name: 'PUT', word: 'put', endsTurn: 'never', detail: '#put <direction> <kind>', doc: 'Places <kind> on the adjacent tile, destroying what is there after trying to push it. Row 25 can never be written.' },
  { name: 'RESTART', word: 'restart', endsTurn: 'never', detail: '#restart', doc: 'Jumps back to the first line, in the same turn.' },
  { name: 'RESTORE', word: 'restore', endsTurn: 'never', detail: '#restore [target:]<label>', doc: "Turns zapped labels ('label) back into active labels (:label)." },
  { name: 'SEND', word: 'send', endsTurn: 'never', detail: '#send [target:]<label>', doc: 'Sends a label: to this object, or to target all, others, self or an @name. A jump to this object continues immediately.' },
  { name: 'SET', word: 'set', endsTurn: 'never', detail: '#set <flag>', doc: 'Sets a world flag. At most 10 flags exist; setting an 11th overwrites the 10th.' },
  { name: 'SHOOT', word: 'shoot', endsTurn: 'always', detail: '#shoot <direction>', doc: 'Fires a bullet and ends the turn, even when nothing could be fired.' },
  { name: 'TAKE', word: 'take', endsTurn: 'never', detail: '#take <counter> <n> [command]', doc: 'Subtracts n from a counter. If there is not enough nothing changes and the rest of the line runs as a command.' },
  { name: 'THROWSTAR', word: 'throwstar', endsTurn: 'always', detail: '#throwstar <direction>', doc: 'Throws a star that seeks the player, and ends the turn.' },
  { name: 'TRY', word: 'try', endsTurn: 'maybe', detail: '#try <direction> [command]', doc: 'Moves if possible (ends the turn). If blocked, runs the rest of the line as a command and continues this turn.' },
  { name: 'UNLOCK', word: 'unlock', endsTurn: 'never', detail: '#unlock', doc: 'Accepts labels from other objects and the engine again.' },
  { name: 'WALK', word: 'walk', endsTurn: 'never', detail: '#walk <direction>', doc: 'Moves one step in that direction every time this object runs, without pushing (THUD is sent while blocked). #walk i stops.' },
  { name: 'ZAP', word: 'zap', endsTurn: 'never', detail: '#zap [target:]<label>', doc: "Disables the first matching label (':label' becomes \"'label\") so the next copy is used." },
]

export const COMMANDS: ReadonlyMap<string, CommandEntry> = new Map(COMMAND_LIST.map((c) => [c.name, c]))
export const COMMAND_ENTRIES: readonly CommandEntry[] = COMMAND_LIST

/** THEN is skipped wherever a command word is read (OOP.PAS:600-601). */
export const THEN_ENTRY: VocabEntry = {
  word: 'then',
  detail: 'then',
  doc: 'A noise word: skipped where a command is expected (#if x then go n). Never required.',
}

export function isCommandWord(word: string): word is OopCommandName {
  return COMMANDS.has(word)
}

// ---------------------------------------------------------------------------
// Directions (OopParseDirection, OOP.PAS:114-173; 03 §6)
// ---------------------------------------------------------------------------

export const DIRECTION_ENTRIES: readonly VocabEntry[] = [
  { word: 'n', detail: 'north (0, -1)', doc: 'One step up.' },
  { word: 'north', detail: 'north (0, -1)', doc: 'One step up.' },
  { word: 's', detail: 'south (0, +1)', doc: 'One step down.' },
  { word: 'south', detail: 'south (0, +1)', doc: 'One step down.' },
  { word: 'e', detail: 'east (+1, 0)', doc: 'One step right.' },
  { word: 'east', detail: 'east (+1, 0)', doc: 'One step right.' },
  { word: 'w', detail: 'west (-1, 0)', doc: 'One step left.' },
  { word: 'west', detail: 'west (-1, 0)', doc: 'One step left.' },
  { word: 'i', detail: 'idle (0, 0)', doc: 'No direction. /i and ?i wait one turn; #go i freezes; #walk i stops walking.' },
  { word: 'idle', detail: 'idle (0, 0)', doc: 'No direction. /i and ?i wait one turn; #go i freezes; #walk i stops walking.' },
  { word: 'seek', detail: 'toward the player', doc: 'Toward the player (away while energized). Re-evaluated every time.' },
  { word: 'flow', detail: 'the walk direction', doc: 'The direction set by #walk; (0, 0) when not walking.' },
  { word: 'rnd', detail: 'random', doc: 'Random: east or west 1/3 each, north or south 1/6 each.' },
  { word: 'rndns', detail: 'random north/south', doc: 'North or south, 1/2 each.' },
  { word: 'rndne', detail: 'random north/east', doc: 'North or east, 1/2 each.' },
]

export const DIRECTION_MODIFIER_ENTRIES: readonly VocabEntry[] = [
  { word: 'cw', detail: 'cw <direction>', doc: 'Clockwise of the following direction (n -> e -> s -> w).' },
  { word: 'ccw', detail: 'ccw <direction>', doc: 'Counter-clockwise of the following direction.' },
  { word: 'opp', detail: 'opp <direction>', doc: 'Opposite of the following direction.' },
  { word: 'rndp', detail: 'rndp <direction>', doc: 'Randomly clockwise or counter-clockwise of the following direction.' },
]

export const DIRECTION_WORDS: ReadonlySet<string> = new Set(DIRECTION_ENTRIES.map((d) => d.word.toUpperCase()))
export const DIRECTION_MODIFIERS: ReadonlySet<string> = new Set(DIRECTION_MODIFIER_ENTRIES.map((d) => d.word.toUpperCase()))

// ---------------------------------------------------------------------------
// Conditions (OopCheckCondition, OOP.PAS:442-472; 03 §7)
// ---------------------------------------------------------------------------

export const CONDITION_ENTRIES: readonly VocabEntry[] = [
  { word: 'not', detail: 'not <condition>', doc: 'True when the following condition is false.' },
  { word: 'alligned', detail: 'alligned', doc: 'True when this object is in the same row or column as the player (spelled with two Ls).' },
  { word: 'contact', detail: 'contact', doc: 'True when the player is orthogonally adjacent.' },
  { word: 'blocked', detail: 'blocked <direction>', doc: 'True when the tile in that direction is not empty or fake (no push is attempted).' },
  { word: 'energized', detail: 'energized', doc: 'True while the player is energized.' },
  { word: 'any', detail: 'any <kind>', doc: 'True when some tile on the board matches the kind.' },
]

export const CONDITION_WORDS: ReadonlySet<string> = new Set(CONDITION_ENTRIES.map((c) => c.word.toUpperCase()))

/** Misspellings of condition keywords that silently test a flag instead (03 L46). */
export const CONDITION_NEAR_MISSES: ReadonlyMap<string, string> = new Map([
  ['ALIGNED', 'ALLIGNED'],
  ['ALIGN', 'ALLIGNED'],
  ['ALLIGN', 'ALLIGNED'],
  ['ENERGISED', 'ENERGIZED'],
  // The built-in label is :energize, but OopCheckCondition only knows ENERGIZED.
  ['ENERGIZE', 'ENERGIZED'],
  ['ENERGISE', 'ENERGIZED'],
  ['CONTACTS', 'CONTACT'],
  ['BLOCK', 'BLOCKED'],
])

// ---------------------------------------------------------------------------
// Colours and kinds (OopParseTile, OOP.PAS:350-375; GAME.PAS ColorNames; 03 §8)
// ---------------------------------------------------------------------------

export interface ColourEntry extends VocabEntry {
  /** OopParseTile colour value: ColorNames index + 8 (9..15). */
  readonly value: number
}

export const COLOUR_ENTRIES: readonly ColourEntry[] = COLOR_NAMES.map((c) => ({
  word: c.word.toLowerCase(),
  value: c.color,
  detail: `colour ${c.color} ($${c.color.toString(16).toUpperCase().padStart(2, '0')})`,
  doc: `${c.name}: matches tiles whose foreground is ${c.color} (doors and passages: background ${c.index}).`,
}))

/** Colour word (uppercase) -> parsed colour value 9..15. */
export const COLOUR_WORDS: ReadonlyMap<string, number> = new Map(COLOR_NAMES.map((c) => [oopStringToWord(c.name), c.color]))

export interface KindEntry extends VocabEntry {
  readonly elementId: number
  /** ElementDefs.Color < $F0: a colour word never matches it and is ignored when placing (03 §8.4-8.5). */
  readonly fixedColour: boolean
  /** ElementDefs.Cycle >= 0: placing it creates a stat with all-zero parameters (03 §8.4). */
  readonly statful: boolean
}

/**
 * Element word (OopStringToWord(Name)) -> first element ID with that word, in
 * index order (OopParseTile, `for i := 0 to MAX_ELEMENT`). The empty word maps
 * to 1 (board edge), 03 §8.2.
 */
export const ELEMENT_WORDS: ReadonlyMap<string, number> = (() => {
  const m = new Map<string, number>()
  for (const def of ELEMENTS) {
    const w = oopStringToWord(def.name)
    if (!m.has(w)) m.set(w, def.id)
  }
  return m
})()

const KIND_DOCS: Readonly<Record<string, string>> = {
  PLAYER: 'Creates a player clone (a second player stat).',
  MONITOR: 'A title-screen monitor: ordinary keys (A, E, H, N, P, Q, R, S, W, |, Esc) end play.',
  PASSAGE: 'Placed with destination 0 (the title screen).',
  OBJECT: 'Placed with no code and character 0.',
  SCROLL: 'Placed with no text.',
  BULLET: 'Placed with step 0: it hits itself and vanishes.',
  STAR: 'Placed with P2 0, which wraps to a long-lived seeking star.',
  DUPLICATOR: 'Placed with step 0: inert (it beeps).',
  PUSHER: 'Placed with step 0: inert.',
  TRANSPORTER: 'Placed with step 0: inert.',
  BLINKWALL: 'Placed with step 0: inert.',
  EMPTY: 'An empty tile.',
}

export const KIND_ENTRIES: readonly KindEntry[] = ELEMENTS.filter((def) => def.name !== '').map((def) => {
  const word = oopStringToWord(def.name)
  const fixedColour = def.color < COLOR_SPECIAL_MIN
  const statful = def.cycle >= 0
  return {
    word: word.toLowerCase(),
    elementId: def.id,
    fixedColour,
    statful,
    detail: `${def.name} (element ${def.id})${fixedColour ? ', fixed colour' : ''}${statful ? ', has a stat' : ''}`,
    doc: KIND_DOCS[word] ?? `The ${def.name} element.`,
  }
})

// ---------------------------------------------------------------------------
// Counters (#give/#take, OOP.PAS:661-675; 03 §9)
// ---------------------------------------------------------------------------

export const COUNTER_ENTRIES: readonly VocabEntry[] = [
  { word: 'health', detail: 'health', doc: "The player's health. Reaching 0 ends the game." },
  { word: 'ammo', detail: 'ammo', doc: 'Ammunition.' },
  { word: 'gems', detail: 'gems', doc: 'Gems.' },
  { word: 'torches', detail: 'torches', doc: 'Torches.' },
  { word: 'score', detail: 'score', doc: 'Score.' },
  { word: 'time', detail: 'time (elapsed seconds)', doc: 'Seconds ELAPSED on this board: #give time reduces the time left, #take time adds to it.' },
]

export const COUNTER_WORDS: ReadonlySet<string> = new Set(COUNTER_ENTRIES.map((c) => c.word.toUpperCase()))

// ---------------------------------------------------------------------------
// Targets and built-in labels (OopIterateStat, 03 §10.2, §10.4, §10.5)
// ---------------------------------------------------------------------------

export const TARGET_ENTRIES: readonly VocabEntry[] = [
  { word: 'all', detail: 'all:<label>', doc: 'Every object on the board, including this one.' },
  { word: 'others', detail: 'others:<label>', doc: 'Every object on the board except this one.' },
  { word: 'self', detail: 'self:<label>', doc: 'This object.' },
]

export const SPECIAL_TARGETS: ReadonlySet<string> = new Set(['ALL', 'OTHERS', 'SELF'])

export const BUILTIN_LABEL_ENTRIES: readonly VocabEntry[] = [
  { word: 'touch', detail: ':touch', doc: 'Sent by the engine when the player touches this object (ignored while locked).' },
  { word: 'shot', detail: ':shot', doc: 'Sent when a bullet hits this object (ignored while locked).' },
  { word: 'bombed', detail: ':bombed', doc: 'Sent when a bomb explodes near this object (ignored while locked).' },
  { word: 'thud', detail: ':thud', doc: 'Sent every tick while #walk is blocked (ignored while locked).' },
  { word: 'energize', detail: ':energize', doc: 'Sent to every object when the player picks up an energizer (ignored while locked).' },
]

export const BUILTIN_LABELS: ReadonlySet<string> = new Set(BUILTIN_LABEL_ENTRIES.map((l) => l.word.toUpperCase()))

export const RESTART_ENTRY: VocabEntry = {
  word: 'restart',
  detail: 'restart',
  doc: 'Not a label: sending RESTART jumps to the first line of the program. A :restart label is never reached from code.',
}

// ---------------------------------------------------------------------------
// #play notation (SoundParse, SOUNDS.PAS:223-339; 03 §14)
// ---------------------------------------------------------------------------

export const PLAY_ENTRIES: readonly VocabEntry[] = [
  { word: 't', detail: '32nd note (1 tick)', doc: 'Sets the duration to 1 tick for the following notes.' },
  { word: 's', detail: '16th note (2 ticks)', doc: 'Sets the duration to 2 ticks.' },
  { word: 'i', detail: '8th note (4 ticks)', doc: 'Sets the duration to 4 ticks.' },
  { word: 'q', detail: 'quarter note (8 ticks)', doc: 'Sets the duration to 8 ticks.' },
  { word: 'h', detail: 'half note (16 ticks)', doc: 'Sets the duration to 16 ticks.' },
  { word: 'w', detail: 'whole note (32 ticks)', doc: 'Sets the duration to 32 ticks.' },
  { word: '.', detail: 'dotted (x3/2)', doc: 'Multiplies the current duration by 3/2 (rounded down). Persistent until the next duration letter.' },
  { word: '3', detail: 'triplet (/3)', doc: 'Divides the current duration by 3 (rounded down). Persistent; t3 and s3 give 0 = 256 ticks. Never a drum.' },
  { word: '+', detail: 'octave up', doc: 'Raises the octave (at most 6).' },
  { word: '-', detail: 'octave down', doc: 'Lowers the octave (at least 1).' },
  { word: 'c', detail: 'note C', doc: 'Plays C in the current octave. Follow with # (sharp) or ! (flat).' },
  { word: 'd', detail: 'note D', doc: 'Plays D.' },
  { word: 'e', detail: 'note E', doc: 'Plays E.' },
  { word: 'f', detail: 'note F', doc: 'Plays F.' },
  { word: 'g', detail: 'note G', doc: 'Plays G.' },
  { word: 'a', detail: 'note A', doc: 'Plays A.' },
  { word: 'b', detail: 'note B', doc: 'Plays B.' },
  { word: '#', detail: 'sharp', doc: 'Directly after a note: one semitone up.' },
  { word: '!', detail: 'flat', doc: 'Directly after a note: one semitone down.' },
  { word: 'x', detail: 'rest', doc: 'Silence for the current duration.' },
  { word: '0', detail: 'drum: tick', doc: 'Drum 0 (a 1 ms click), then silence for the duration.' },
  { word: '1', detail: 'drum: tweet', doc: 'Drum 1 (rising sweep).' },
  { word: '2', detail: 'drum: cowbell', doc: 'Drum 2.' },
  { word: '4', detail: 'drum: hi snare', doc: 'Drum 4 (noise).' },
  { word: '5', detail: 'drum: hi woodblock', doc: 'Drum 5.' },
  { word: '6', detail: 'drum: low snare', doc: 'Drum 6.' },
  { word: '7', detail: 'drum: low tom', doc: 'Drum 7 (falling sweep).' },
  { word: '8', detail: 'drum: low woodblock', doc: 'Drum 8.' },
  { word: '9', detail: 'drum: bass drum', doc: 'Drum 9 (low noise).' },
]

// ---------------------------------------------------------------------------
// Line sigils (OopExecute dispatch, 03 §2)
// ---------------------------------------------------------------------------

export const LINE_SIGIL_DOCS: Readonly<Record<string, VocabEntry>> = {
  '@': { word: '@', detail: '@name', doc: 'On the first byte of the program: the object name (first word) and window title (whole line). Elsewhere it is ignored.' },
  ':': { word: ':', detail: ':label', doc: 'A label. Found by sends as CR + ":" + name, so a label on the first line is never reached.' },
  "'": { word: "'", detail: "'comment", doc: "A comment, or a label disabled by #zap. #restore turns 'name back into :name." },
  '/': { word: '/', detail: '/direction', doc: 'Moves one step and ends the turn; retries every tick while blocked. Several can be chained: /n/n/e.' },
  '?': { word: '?', detail: '?direction', doc: 'Tries to move one step and ends the turn, blocked or not.' },
  '#': { word: '#', detail: '#command', doc: 'A command, or a label to jump to (#label, #target:label).' },
  '!': { word: '!', detail: '!label;text', doc: 'A hyperlink: choosing it in the text window sends the label (case-sensitive targets).' },
  $: { word: '$', detail: '$text', doc: 'A centred, white line of text.' },
}
