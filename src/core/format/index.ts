/**
 * .ZZT / .SAV / .BRD reading and writing (docs/DESIGN.md §3.5,
 * docs/research/01-file-format.md).
 */

export { FormatError, ISSUE } from './errors'
export type { FormatErrorCode, FormatIssue, IssueCode, IssueSeverity } from './errors'
export { RLE_MAX_RUN, canonicalRunCount, decodeRle, encodeRle } from './rle'
export type { RleDecodeResult } from './rle'
export { boardByteSize, parseBoardBlock, serializeBoard } from './board'
export type { ParseBoardOptions, ParsedBoard, SaveMode } from './board'
export { WORLD_TYPE_SUPER_ZZT, WORLD_TYPE_ZZT, parseWorld, serializeWorld } from './world'
export type { ParsedWorld, SerializeWorldOptions } from './world'
export { parseBrd, serializeBrd } from './brd'
export type { ParsedBrd } from './brd'
