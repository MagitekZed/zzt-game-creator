/**
 * Our own short pages: Getting started and Tools (UI-SPEC §18.1 nav
 * "Getting started", "Editor › Tools"). Key labels are not written here:
 * pages show the active preset's keys from the command registry via the
 * `command` ids.
 */

export interface GuideSection {
  readonly id: string
  readonly title: string
  readonly paragraphs: readonly string[]
  /** Commands whose keys are shown next to the section. */
  readonly commands?: readonly string[]
  /** Related help topics: [label, topic]. */
  readonly links?: ReadonlyArray<readonly [string, string]>
}

export const GETTING_STARTED: readonly GuideSection[] = Object.freeze([
  {
    id: 'what',
    title: 'What you are making',
    paragraphs: [
      'A ZZT world: a .ZZT file that the original ZZT 3.2 plays exactly as you see it here. A world is a set of boards (screens of 60 × 25 tiles) linked by their edges and by passages. Board 0 is the title screen.',
      'Everything you place follows ZZT’s own rules, and the editor warns you when something would misbehave in ZZT.',
    ],
    links: [
      ['Limits explained', 'limits'],
      ['Engine quirks', 'quirks'],
    ],
  },
  {
    id: 'draw',
    title: 'Draw a board',
    paragraphs: [
      'Pick an element on the left (walls, items, creatures), then click or drag on the board. F1, F2 and F3 open ZZT’s Items, Creatures and Terrain menus at the cursor.',
      'Prefer the keyboard? Move the cursor with the arrow keys and press Tab for Draw mode: every cell you move over is painted, just like ZZT’s editor.',
    ],
    commands: ['menu.items', 'menu.creatures', 'menu.terrain', 'draw.toggleMode'],
    links: [
      ['Tools', 'tools'],
      ['Element reference', 'elements'],
    ],
  },
  {
    id: 'objects',
    title: 'Bring it to life',
    paragraphs: [
      'Objects run little programs written in ZZT-OOP. Place an object, press Enter (or double-click it) and type lines such as :touch followed by text to show when the player touches it.',
    ],
    commands: ['code.toggle'],
    links: [
      ['ZZT-OOP tutorial', 'oop:tutorial'],
      ['Commands A–Z', 'oop:commands'],
    ],
  },
  {
    id: 'boards',
    title: 'Add more boards',
    paragraphs: [
      'Use the Boards tab or the Board tab of the inspector to add boards and link their edges. Exits are one-way in ZZT: link both sides, or use Make exits two-way.',
    ],
    commands: ['board.add', 'board.makeExitsTwoWay', 'view.map'],
    links: [['Board information', 'info']],
  },
  {
    id: 'play',
    title: 'Play it',
    paragraphs: [
      'Playtest runs the real ZZT 3.2 inside the editor. Press the same keys again to come back. Nothing is saved to a file while you play.',
    ],
    commands: ['playtest.board', 'playtest.world'],
    links: [['Playing ZZT', 'game']],
  },
  {
    id: 'example',
    title: 'Learn from the example game',
    paragraphs: [
      'Inkwell: The Unfinished Map is a complete adventure made with this editor. You will find it on the Home screen. Play it first, then open it in the editor and select any object to read its program.',
      'Each board shows off a different part of ZZT: a dark mine, a timed library, transporter ferries, a duplicator, a slider puzzle with a reset lever, and a boss written in ZZT-OOP.',
      'Problems lists five warnings on the Drowned Library (board 9), and they are on purpose. ZZT’s TIME counter counts the seconds that have passed, so the air bubbles use #take time to give you more air, and the ink eel and Sorrel’s wrong answers use #give time to take some away. The warnings are there because this is easy to get backwards.',
    ],
    links: [
      ['ZZT-OOP tutorial', 'oop:tutorial'],
      ['Board information', 'info'],
    ],
  },
  {
    id: 'save',
    title: 'Save it',
    paragraphs: [
      'Your work is autosaved in this browser all the time. Save writes the .ZZT file that ZZT and other players can open. The file name is the world’s name in ZZT: at most 8 letters, digits or dashes.',
    ],
    commands: ['file.save', 'file.exportAs'],
  },
  {
    id: 'undo',
    title: 'Nothing is lost',
    paragraphs: ['Every change can be undone. Esc never quits: it cancels what you are doing and brings you back to the board.'],
    commands: ['edit.undo', 'edit.redo', 'help.context'],
    links: [['Keyboard map', 'keys']],
  },
])

export interface ToolHelp {
  readonly command: string
  readonly name: string
  readonly text: string
}

export const TOOLS: readonly ToolHelp[] = Object.freeze([
  { command: 'tool.select', name: 'Select', text: 'Drag a rectangle; Shift adds, Alt subtracts. Double-click selects a connected area, Shift+double-click every tile like it. Then cut, copy, move, fill or delete.' },
  { command: 'tool.pencil', name: 'Pencil', text: 'Paints the brush where you click or drag. Shift+click draws a straight line from the last point; Alt+click picks up the tile under the pointer.' },
  { command: 'tool.eraser', name: 'Eraser', text: 'Turns tiles into empty space, removing any active tile (stat) there the way ZZT does.' },
  { command: 'tool.line', name: 'Straight line', text: 'Drag from start to end. With the keyboard, Space sets the start and Space again draws.' },
  { command: 'tool.rect', name: 'Rectangle', text: 'Drag a rectangle outline; press the key again to switch between outline and filled.' },
  { command: 'tool.fill', name: 'Fill', text: 'Fills the connected area under the pointer, matching tiles the way ZZT’s fill does (press again for “same element”).' },
  { command: 'tool.eyedropper', name: 'Eyedropper', text: 'Picks up a tile, with its settings and program, as the brush. Holding Alt does the same with any tool.' },
  { command: 'tool.text', name: 'Text', text: 'Click and type to write text tiles; the colour picks the text element. F4 starts typing at the cursor.' },
  { command: 'tool.hand', name: 'Hand', text: 'Drag to scroll the board. Holding Space or the middle mouse button does the same.' },
])

export const MODES: readonly ToolHelp[] = Object.freeze([
  { command: 'draw.toggleMode', name: 'Draw mode', text: 'Every cell the keyboard cursor moves over is painted with the brush, like ZZT’s Tab mode.' },
  { command: 'draw.applyAtCursor', name: 'Apply at cursor', text: 'Uses the current tool at the keyboard cursor.' },
  { command: 'draw.inspectAtCursor', name: 'Inspect', text: 'Shows the tile under the cursor in the inspector (and opens an object’s program).' },
  { command: 'draw.textMode', name: 'Text mode', text: 'Type text tiles at the keyboard cursor.' },
  { command: 'view.overlayLeader', name: 'Overlays', text: 'Press O, then a letter, to switch editor overlays such as stat markers or the grid.' },
])
