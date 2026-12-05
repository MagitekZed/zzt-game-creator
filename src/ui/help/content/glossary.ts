/**
 * Glossary (UI-SPEC §18.2): plain-language definitions of ZZT terms. The
 * first nine entries are the spec's wording; the rest follow the same style.
 * Keys are stable ids used by `<GlossaryTerm term="…">` and the help topic
 * `glossary#<key>`.
 */

export interface GlossaryEntry {
  readonly key: string
  readonly term: string
  /** Other words that look this entry up. */
  readonly aliases?: readonly string[]
  readonly definition: string
  /** A help topic with more detail. */
  readonly more?: string
}

export const GLOSSARY: readonly GlossaryEntry[] = Object.freeze([
  {
    key: 'stat',
    term: 'Stat / active tile',
    aliases: ['stat', 'stats', 'active tile', 'active tiles'],
    definition: 'Tiles that move, think or remember settings carry a stat. A board holds 150 plus the player.',
    more: 'limits',
  },
  { key: 'cycle', term: 'Speed (cycle)', aliases: ['cycle', 'speed'], definition: 'How often it acts: every N game ticks.' },
  {
    key: 'under',
    term: 'Floor underneath (Under)',
    aliases: ['under', 'floor underneath'],
    definition: 'What appears when this tile moves or is removed.',
  },
  {
    key: 'title-screen',
    term: 'Title screen',
    aliases: ['title screen', 'board 0', 'title board'],
    definition: 'Board 0, shown behind ZZT’s menu. Its creatures and objects run there.',
  },
  { key: 'flag', term: 'Flag', aliases: ['flag', 'flags'], definition: 'A named yes/no the whole world remembers. Only 10 at once.', more: 'oop:reference#flags' },
  {
    key: 'passage',
    term: 'Passage',
    aliases: ['passage', 'passages'],
    definition: 'Teleports to another board’s passage of the same colour.',
    more: 'element:11',
  },
  { key: 'exit', term: 'Exit', aliases: ['exit', 'exits', 'board edge'], definition: 'Walking off an edge goes to the linked board.', more: 'info' },
  { key: 'bind', term: 'Bind', aliases: ['bind', '#bind', 'bound'], definition: 'Objects sharing one program.', more: 'oop:commands#bind' },
  { key: 'tick', term: 'Tick', aliases: ['tick', 'ticks'], definition: 'One step of game time (about 1/9 s at normal speed).' },
  { key: 'board', term: 'Board', aliases: ['board', 'boards', 'room'], definition: 'One 60 × 25 screen of a world. ZZT’s own help calls boards “rooms”. A world holds up to 101 boards.' },
  { key: 'world', term: 'World', aliases: ['world', '.zzt'], definition: 'A whole game: every board plus the starting inventory and flags, saved as one .ZZT file.' },
  { key: 'element', term: 'Element', aliases: ['element', 'elements', 'kind'], definition: 'The type of a tile: wall, gem, lion, object and so on. ZZT 3.2 has 53 of them.', more: 'elements' },
  { key: 'object', term: 'Object', aliases: ['object', 'objects'], definition: 'A creature you program yourself in ZZT-OOP.', more: 'element:36' },
  { key: 'zzt-oop', term: 'ZZT-OOP', aliases: ['zzt-oop', 'oop', 'program', 'code'], definition: 'The little language objects and scrolls are written in.', more: 'oop:tutorial' },
  {
    key: 'label',
    term: 'Label / message',
    aliases: ['label', 'labels', 'message', 'messages'],
    definition: 'A line like :touch marks where a program continues when it receives that message.',
    more: 'oop:reference#msgs',
  },
  {
    key: 'colour-byte',
    term: 'Colour byte',
    aliases: ['colour', 'color', 'colour byte', 'attribute'],
    definition: 'Every tile stores one byte of colour: foreground, background and blink. Keys use the foreground, doors and passages the background.',
  },
  { key: 'dark', term: 'Dark board', aliases: ['dark', 'dark board', 'torch'], definition: 'A board the player only sees near a lit torch (or passages, torches and the player itself).', more: 'info' },
  {
    key: 'clone',
    term: 'Player clone',
    aliases: ['clone', 'player clone'],
    definition: 'An extra Player tile. Clones move along with the real player.',
    more: 'element:4',
  },
  {
    key: 'preserve',
    term: 'Preserve / clean save',
    aliases: ['preserve', 'clean', 'save mode'],
    definition: 'Preserve keeps every byte you did not change, exactly as the file had it. Clean writes a tidy file the way ZZT itself would.',
  },
  { key: 'brd', term: '.BRD file', aliases: ['brd', '.brd', 'transfer'], definition: 'One board saved on its own, for moving boards between worlds.' },
  {
    key: 'text-window',
    term: 'Text window',
    aliases: ['text window', 'scroll window', 'window'],
    definition: 'The blue box ZZT opens when an object or scroll shows more than one line of text.',
  },
  {
    key: 'hyperlink',
    term: 'Hyperlink',
    aliases: ['hyperlink', 'link', 'choice'],
    definition: 'A line like !label;Text in a text window. Choosing it sends that label.',
    more: 'oop:reference#fmts',
  },
  { key: 'playtest', term: 'Playtest', aliases: ['playtest', 'play'], definition: 'Running your world in the real ZZT 3.2, inside the editor, without saving a file.' },
])

const BY_KEY = new Map(GLOSSARY.map((g) => [g.key, g]))

/** Entry by key or alias (case-insensitive). */
export function glossaryEntry(keyOrAlias: string): GlossaryEntry | undefined {
  const k = keyOrAlias.trim().toLowerCase()
  return BY_KEY.get(k) ?? GLOSSARY.find((g) => g.term.toLowerCase() === k || (g.aliases ?? []).includes(k))
}
