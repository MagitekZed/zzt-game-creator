/**
 * One-line plain-language descriptions of elements (UI-SPEC §10.1 statless
 * tiles, header tooltips). Accurate to ZZT 3.2's behaviour; never "fixed".
 */

import { E, E_UNDEFINED_46, getElement, isDefinedElement, isTextElement } from '../../../core/elements'

const DESCRIPTIONS: Readonly<Record<number, string>> = {
  [E.EMPTY]: 'Floor. Its colour is hidden in play (the editor can show it with Coloured empties).',
  [E.BOARD_EDGE]: 'The invisible edge around every board. Walking into it uses the board exits.',
  [E.MESSAGE_TIMER]:
    "Engine-only: ZZT's own timer at (0,0) shows the message at the bottom of the screen. In the playfield it is an inert invisible wall.",
  [E.MONITOR]: 'Engine-only: reads the title-screen keys. Never place it on a playable board.',
  [E.PLAYER]: 'The player. Only stat 0 is the real player; extra Player tiles are clones, a trick with side effects.',
  [E.AMMO]: 'Gives 5 ammo when picked up.',
  [E.TORCH]: 'Gives a torch when picked up; torches light dark rooms.',
  [E.GEM]: 'Gives 1 gem and 1 health when picked up; shots destroy it.',
  [E.KEY]: 'Opens the door of the same colour (the key colour is the foreground).',
  [E.DOOR]: 'Opens with the key of its background colour.',
  [E.SCROLL]: 'Shows its text when touched, then vanishes.',
  [E.PASSAGE]: 'Teleports to the passage of the same colour on another board.',
  [E.DUPLICATOR]: 'Copies the tile on one side to the other side.',
  [E.BOMB]: 'Lit by the player; explodes after a short fuse.',
  [E.ENERGIZER]: 'Makes the player invincible for a while; creatures flee.',
  [E.STAR]: 'A thrown star that chases the player.',
  [E.CONVEYOR_CW]: 'Turns the tiles around it clockwise.',
  [E.CONVEYOR_CCW]: 'Turns the tiles around it counter-clockwise.',
  [E.BULLET]: 'A flying bullet.',
  [E.WATER]: 'Blocks the player; bullets fly over it.',
  [E.FOREST]: 'The player clears it by walking into it.',
  [E.SOLID]: 'A solid wall.',
  [E.NORMAL]: 'A normal wall.',
  [E.BREAKABLE]: 'A wall that bullets and bombs destroy.',
  [E.BOULDER]: 'Pushed in any direction.',
  [E.SLIDER_NS]: 'Pushed only north or south.',
  [E.SLIDER_EW]: 'Pushed only east or west.',
  [E.FAKE]: 'Looks like a wall but can be walked through.',
  [E.INVISIBLE]: 'An invisible wall that appears when touched.',
  [E.BLINK_WALL]: 'Fires a ray wall on and off.',
  [E.TRANSPORTER]: 'Carries things to the next transporter facing the other way.',
  [E.LINE]: 'A wall that joins up with neighbouring lines.',
  [E.RICOCHET]: 'Bounces bullets back.',
  [E.BLINK_RAY_EW]: 'Part of a blink wall ray (east-west).',
  [E.BEAR]: 'Moves toward the player when close.',
  [E.RUFFIAN]: 'Darts around in quick bursts.',
  [E.OBJECT]: 'Runs a ZZT-OOP program.',
  [E.SLIME]: 'Spreads over empty floor.',
  [E.SHARK]: 'Swims in water and attacks from it.',
  [E.SPINNING_GUN]: 'Shoots at the player.',
  [E.PUSHER]: 'Pushes things in one direction.',
  [E.LION]: 'Chases the player.',
  [E.TIGER]: 'Chases and shoots at the player.',
  [E.BLINK_RAY_NS]: 'Part of a blink wall ray (north-south).',
  [E.CENTIPEDE_HEAD]: 'Leads a centipede chain.',
  [E.CENTIPEDE_SEGMENT]: 'A centipede body part.',
}

export function elementDescription(element: number): string {
  if (isTextElement(element)) return 'Text: one CP437 character on a fixed background colour. Bullets and the player stop at it.'
  // Element 46 keeps InitElementDefs' defaults (blank glyph, not walkable, default tick/touch/draw): safe, just nameless.
  if (element === E_UNDEFINED_46) return 'An invisible solid tile with no name (element 46): ZZT draws a blank in its colour, nothing passes it, and ZZT-OOP cannot refer to it.'
  if (!isDefinedElement(element)) return `Element ${element} is not part of ZZT 3.2; ZZT may crash when it is drawn or touched.`
  return DESCRIPTIONS[element] ?? getElement(element).displayName
}
