/**
 * ZZT 3.2's own help files (The Reconstruction of ZZT, MIT; see ./notice.ts),
 * parsed once on first use.
 */

import { ABOUT_HLP } from './about'
import { CREATURE_HLP } from './creature'
import { EDITOR_HLP } from './editor'
import { GAME_HLP } from './game'
import { INFO_HLP } from './info'
import { ITEM_HLP } from './item'
import { LANG_HLP } from './lang'
import { LANGREF_HLP } from './langref'
import { LANGTUT_HLP } from './langtut'
import { LICENSE_HLP } from './license'
import { TERRAIN_HLP } from './terrain'
import { parseHlp } from './parse'
import type { HlpDoc } from './parse'

export * from './parse'
export { HLP_CREDIT, RECONSTRUCTION_MIT_NOTICE } from './notice'

export type HlpFileName = 'ABOUT' | 'LICENSE' | 'EDITOR' | 'GAME' | 'INFO' | 'ITEM' | 'CREATURE' | 'TERRAIN' | 'LANG' | 'LANGTUT' | 'LANGREF'

export interface HlpFile {
  readonly name: HlpFileName
  /** Window title: ZZT's own title where the engine opens the file itself (TextWindowDisplayFile), else the first heading. */
  readonly title: string
  readonly source: string
}

export const HLP_FILES: Readonly<Record<HlpFileName, HlpFile>> = Object.freeze({
  ABOUT: { name: 'ABOUT', title: 'About ZZT...', source: ABOUT_HLP },
  LICENSE: { name: 'LICENSE', title: 'License information', source: LICENSE_HLP },
  EDITOR: { name: 'EDITOR', title: 'World editor help', source: EDITOR_HLP },
  GAME: { name: 'GAME', title: 'Playing ZZT', source: GAME_HLP },
  INFO: { name: 'INFO', title: 'Board information menu', source: INFO_HLP },
  ITEM: { name: 'ITEM', title: 'Items', source: ITEM_HLP },
  CREATURE: { name: 'CREATURE', title: 'Creatures', source: CREATURE_HLP },
  TERRAIN: { name: 'TERRAIN', title: 'Terrains', source: TERRAIN_HLP },
  LANG: { name: 'LANG', title: 'ZZT-OOP Programming Language', source: LANG_HLP },
  LANGTUT: { name: 'LANGTUT', title: 'ZZT-OOP Tutorial', source: LANGTUT_HLP },
  LANGREF: { name: 'LANGREF', title: 'ZZT-OOP Reference Manual', source: LANGREF_HLP },
})

export function isHlpFileName(name: string): name is HlpFileName {
  return Object.prototype.hasOwnProperty.call(HLP_FILES, name)
}

const cache = new Map<HlpFileName, HlpDoc>()

/** The parsed file (cached). */
export function hlpDoc(name: HlpFileName): HlpDoc {
  let doc = cache.get(name)
  if (!doc) {
    doc = parseHlp(HLP_FILES[name].source)
    cache.set(name, doc)
  }
  return doc
}
