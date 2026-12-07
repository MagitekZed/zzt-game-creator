/**
 * ZZT-OOP language tooling (docs/DESIGN.md §3.10, docs/research/03-zzt-oop.md):
 * engine-exact analysis, linting, completion, hover help, board cross
 * references and #play music parsing.
 */

export { analyzeCode, lineAt, labelAtCr, resolveLabel, resolveZappedLabel, commandOps } from './analyze'
export type {
  Program,
  OopLine,
  OopLineKind,
  OopToken,
  OopTokenKind,
  OopSlot,
  OopSlotKind,
  OopSpan,
  OopOp,
  OopMoveOp,
  OopTextOp,
  OopBlankOp,
  OopEndOp,
  OopCommandOp,
  OopDirection,
  OopKind,
  OopCondition,
  OopConditionType,
  OopHyperlink,
  OopMusic,
  OopLabel,
  OopObjectName,
  OopMessage,
  OopMessageKind,
  OopFlagRef,
  OopFlagUse,
} from './analyze'

export {
  readWord,
  readValue,
  findString,
  findLabel,
  labelTextMatches,
  oopStringToWord,
  splitSendWord,
  programName,
  OOP_WORD_MAX,
} from './lexer'
export type { WordRead, ValueRead } from './lexer'

export { lintCode, lintStat } from './lint'
export type { OopDiagnostic, OopLintOptions, OopSuppression } from './lint'
export { OOP_RULES, OOP_RULE_LIST } from './rules'
export type { OopRule, OopSeverity, OopRuleContext } from './rules'

export { completeAt } from './complete'
export type { OopCompletion, OopCompletionItem, OopCompletionKind } from './complete'

export { hoverAt } from './hover'
export type { OopHover } from './hover'

export { findReferences, worldFlagRefs } from './references'
export type { BoardReferences, ObjectRef, MessageSite, FlagRefs } from './references'

export {
  boardPrograms,
  resolveSend,
  resolveSendAfterBinds,
  openingBindTarget,
  namedZapRecipients,
  bindTarget,
  statsNamed,
  codeOwner,
  worldFlagIndex,
  settableFlags,
} from './context'
export type { OopContext, BoardProgram, SendRecipient, SendResolution, FlagSite, WorldFlagIndex, CodeOverride } from './context'

export {
  parsePlay,
  scanPlay,
  playDurationTicks,
  speakerFrequency,
  SOUND_FREQ_TABLE,
  SOUND_DRUM_TABLE,
  TICK_SECONDS,
  PIT_CLOCK_HZ,
  SOUND_MAX_EVENTS,
} from './play'
export type { PlayNote, PlayScan, PlayToken, PlayTokenKind, PlayEvent } from './play'

export {
  COMMANDS,
  COMMAND_ENTRIES,
  THEN_ENTRY,
  DIRECTION_ENTRIES,
  DIRECTION_MODIFIER_ENTRIES,
  DIRECTION_WORDS,
  DIRECTION_MODIFIERS,
  CONDITION_ENTRIES,
  CONDITION_WORDS,
  COLOUR_ENTRIES,
  COLOUR_WORDS,
  KIND_ENTRIES,
  ELEMENT_WORDS,
  COUNTER_ENTRIES,
  COUNTER_WORDS,
  TARGET_ENTRIES,
  SPECIAL_TARGETS,
  BUILTIN_LABEL_ENTRIES,
  BUILTIN_LABELS,
  RESTART_ENTRY,
  PLAY_ENTRIES,
  LINE_SIGIL_DOCS,
  isCommandWord,
} from './vocab'
export type { VocabEntry, CommandEntry, ColourEntry, KindEntry, OopCommandName } from './vocab'
