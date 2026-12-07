/**
 * buildInkwell(): the bundled example world "Inkwell: The Unfinished Map"
 * (stem INKWELL, boards 0..13), built with the app's own core. Its bytes are
 * public/samples/INKWELL.ZZT (inkwell.test.ts compares them; run the example
 * tests with UPDATE_SAMPLES=1 to rewrite the file).
 *
 * Owner: the kit agent. Board builders edit only their boards/bNN.ts.
 */

import type { Board, World } from '../../core/model'
import { createWorldInfo } from '../../core/create'
import type { Allowance } from './kit'
import { HEADER } from './spec'
import * as b00 from './boards/b00'
import * as b01 from './boards/b01'
import * as b02 from './boards/b02'
import * as b03 from './boards/b03'
import * as b04 from './boards/b04'
import * as b05 from './boards/b05'
import * as b06 from './boards/b06'
import * as b07 from './boards/b07'
import * as b08 from './boards/b08'
import * as b09 from './boards/b09'
import * as b10 from './boards/b10'
import * as b11 from './boards/b11'
import * as b12 from './boards/b12'
import * as b13 from './boards/b13'

/** What the tests read from a board module besides its builder. */
export interface BoardModule {
  /** Lint and validator findings the board may keep (kit.ts header, ALLOWLIST). */
  readonly ALLOW?: readonly Allowance[]
}

/** ALLOW of a board module (read by name: a board without an allowlist has no ALLOW export). */
function moduleInfo(mod: object): BoardModule {
  const allow: unknown = Reflect.get(mod, 'ALLOW')
  return { ALLOW: Array.isArray(allow) ? (allow as Allowance[]) : [] }
}

/** Board modules, index = board number. */
export const BOARD_MODULES: readonly BoardModule[] = [b00, b01, b02, b03, b04, b05, b06, b07, b08, b09, b10, b11, b12, b13].map(moduleInfo)

/** Board builders, index = board number. */
export const BOARD_BUILDERS: ReadonlyArray<() => Board> = [
  b00.buildB00,
  b01.buildB01,
  b02.buildB02,
  b03.buildB03,
  b04.buildB04,
  b05.buildB05,
  b06.buildB06,
  b07.buildB07,
  b08.buildB08,
  b09.buildB09,
  b10.buildB10,
  b11.buildB11,
  b12.buildB12,
  b13.buildB13,
]

/** The world around already built boards: header per spec §3 (WorldCreate defaults otherwise). */
export function assembleWorld(boards: readonly Board[]): World {
  return {
    headerFormat: 'zzt32',
    info: { ...createWorldInfo(), name: HEADER.name, currentBoard: HEADER.startBoard, health: HEADER.health },
    boards: [...boards],
  }
}

/** Builds the whole world. Throws if any board fails its kit checks. */
export function buildInkwell(): World {
  return assembleWorld(BOARD_BUILDERS.map((build) => build()))
}
