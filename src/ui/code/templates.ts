/**
 * Starter program and templates (UI-SPEC §11.10). Every template lints clean
 * (templates.test.ts). Texts are editor text: '\n' is ZZT's line break (CR).
 */

export interface CodeTemplate {
  readonly id: string
  readonly title: string
  /** One plain sentence: what it does. */
  readonly description: string
  readonly text: string
}

const t = (...lines: string[]): string => lines.join('\n')

/** The ghost text shown in an empty program (not inserted until accepted). */
export const STARTER_TEXT = t('@Guide', '#end', ':touch', 'Hello! Welcome to my world.')

export const CODE_TEMPLATES: readonly CodeTemplate[] = Object.freeze([
  {
    id: 'talker',
    title: 'Talker',
    description: 'Says something in a text window when the player touches it, with a choice to answer.',
    text: t(
      '@Talker',
      '#end',
      ':touch',
      '$Hello there!',
      '',
      'Lovely weather for an adventure.',
      '!bye;Goodbye!',
      '!more;Tell me more.',
      '#end',
      ':more',
      'Watch out for the lions to the east.',
      '#end',
      ':bye',
      'See you around!',
      '#end',
    ),
  },
  {
    id: 'door-guard',
    title: 'Door guard',
    description: 'Blocks the way until a flag is set (for example #set gatekey elsewhere), then steps aside.',
    text: t(
      '@Guard',
      '#end',
      ':touch',
      '#if gatekey open',
      'None shall pass without the gate key!',
      '#end',
      ':open',
      'You have the key. Go ahead.',
      '#die',
    ),
  },
  {
    id: 'walker',
    title: 'Walker',
    description: 'Walks a square: north, east, south, west, forever.',
    text: t('@Walker', ':loop', '/n/e/s/w', '#loop'),
  },
  {
    id: 'shop',
    title: 'Shop',
    description: 'Sells ammo and torches for gems through hyperlinks.',
    text: t(
      '@Shopkeeper',
      '#end',
      ':touch',
      '$Welcome to my shop!',
      '',
      'What would you like?',
      '!ammo;Ten ammo (5 gems)',
      '!torch;A torch (3 gems)',
      '!nothing;Nothing, thanks.',
      '#end',
      ':ammo',
      '#take gems 5 poor',
      '#give ammo 10',
      'Here is your ammo.',
      '#end',
      ':torch',
      '#take gems 3 poor',
      '#give torches 1',
      'Here is your torch.',
      '#end',
      ':poor',
      "You don't have enough gems.",
      '#end',
      ':nothing',
      'Come back soon!',
      '#end',
    ),
  },
  {
    id: 'pusher-trigger',
    title: 'Pusher puzzle trigger',
    description: 'Waits until a boulder is pushed against its north side, then opens the way.',
    text: t(
      '@Trigger',
      ':wait',
      '#if blocked n solved',
      '/i',
      '#wait',
      ':solved',
      '#put s empty',
      'Click! Something opened nearby.',
      '#die',
    ),
  },
])

export function templateById(id: string): CodeTemplate | undefined {
  return CODE_TEMPLATES.find((x) => x.id === id)
}
