/**
 * Overlay rows for the Overlays popover (UI-SPEC §5.3): the O-leader letter,
 * a name and a one-line description for each overlay.
 */

import type { OverlayKey } from '../../state/types'

export interface OverlayInfo {
  readonly key: OverlayKey
  readonly letter: string
  readonly name: string
  readonly description: string
}

export const OVERLAY_INFO: readonly OverlayInfo[] = [
  { key: 'invisibleAsBlock', letter: 'I', name: 'Invisible walls as ░', description: "Off shows the game view: invisible walls look like empty floor." },
  { key: 'statMarkers', letter: 'S', name: 'Stat markers', description: 'A corner mark on every tile that uses a stat.' },
  { key: 'statsUnder', letter: 'U', name: 'Stats under tiles', description: 'Shows what is underneath creatures and objects.' },
  { key: 'colouredEmpties', letter: 'E', name: 'Coloured empties', description: 'Empty tiles with a hidden colour (it matters for #put/#change).' },
  { key: 'objectNames', letter: 'N', name: 'Object names', description: '@name labels above objects (hover-only below 2×).' },
  { key: 'passageDestinations', letter: 'P', name: 'Passage destinations', description: 'Which board each passage leads to.' },
  { key: 'problemMarkers', letter: 'M', name: 'Problem markers', description: 'Corner flags on tiles with blockers, errors or warnings.' },
  { key: 'darkPreview', letter: 'D', name: 'Dark preview', description: 'How a dark board looks in ZZT.' },
  { key: 'torchLit', letter: 'T', name: 'Torch lit', description: 'With dark preview: the light around the player.' },
  { key: 'animateTicks', letter: 'A', name: 'Animate ticks', description: 'Spins guns, conveyors and stars as a preview only.' },
  { key: 'grid', letter: 'G', name: 'Grid', description: 'Lines between tiles (at 2× zoom and above).' },
  { key: 'rulers', letter: 'R', name: 'Rulers', description: 'Column and row numbers around the board.' },
  { key: 'blockedEdges', letter: 'X', name: 'Blocked edge entries', description: 'Edge cells a player arriving from a neighbour would bounce off.' },
  { key: 'crosshair', letter: 'C', name: 'Crosshair', description: 'Tints the hovered row and column.' },
  { key: 'playerStart', letter: 'L', name: 'Player start ring', description: 'A ring around the player.' },
]

export const HIDDEN_THINGS_INFO: OverlayInfo = {
  key: 'hidden',
  letter: 'H',
  name: 'All hidden things',
  description: 'Stats under tiles, coloured empties, names, passages and stat markers together.',
}

export const BLINK_INFO: OverlayInfo = {
  key: 'blink',
  letter: 'B',
  name: 'Blink',
  description: 'Animate like ZZT, keep still, or show bright backgrounds (not how ZZT looks).',
}
