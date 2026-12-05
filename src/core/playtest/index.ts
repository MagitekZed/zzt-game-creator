/**
 * The playtest copy builder (DESIGN §3.11; 05 B.3.3–B.3.5): the temporary
 * world file and ZZT.CFG that src/playtest runs in the real ZZT.EXE.
 */

export { DEFAULT_PLAYTEST_STEM, PAUSED_NOTE, PLAYTEST_CFG_REGISTRATION, buildPlaytest } from './build'
export type { PlaytestBuild, PlaytestInventory, PlaytestOptions } from './build'
