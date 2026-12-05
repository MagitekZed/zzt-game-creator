/**
 * ZZT-OOP static analysis: classifies every line exactly as `OopExecute`
 * dispatches on its first byte (OOP.PAS:554-822; docs/research/03-zzt-oop.md
 * §2, §18.1) and parses each instruction with the engine's own readers
 * (lexer.ts), including the re-dispatch rules:
 *
 * - after `/dir` or `?dir` the rest of the line is the next instruction
 *   (shown next turn), OOP.PAS:589-593, 03 §2.4;
 * - an empty command word re-dispatches the character it stopped at
 *   (`goto ReadInstruction`, OOP.PAS:602-603, 03 §2.5): `#if x #go n`,
 *   `#!a;b`, `#123`, `#` alone;
 * - `#if` (true), `#try` (blocked) and `#give`/`#take` (failed) continue with
 *   `goto ReadCommand`: the rest of the line is a command, `#` optional.
 *
 * The result carries token spans (byte offsets into the code) for syntax
 * highlighting, completion slots, and a structured op list for the linter.
 */

import type { ByteString } from '../model'
import {
  CR,
  NUL,
  SPACE,
  charAt,
  findLabel,
  isLabelContinuation,
  isWordChar,
  labelTextMatches,
  readValue,
  readWord,
  splitSendWord,
  upCaseString,
  OOP_WORD_MAX,
  PASCAL_STRING_MAX,
} from './lexer'
import type { ValueRead, WordRead } from './lexer'
import { COLOUR_WORDS, COMMANDS, COUNTER_WORDS, ELEMENT_WORDS } from './vocab'
import type { OopCommandName } from './vocab'
import { scanPlay } from './play'
import type { PlayScan } from './play'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type OopTokenKind =
  | 'command'
  | 'keyword'
  | 'label'
  | 'zappedLabel'
  | 'comment'
  | 'objectName'
  | 'direction'
  | 'condition'
  | 'kind'
  | 'colour'
  | 'counter'
  | 'number'
  | 'flag'
  | 'target'
  | 'labelRef'
  | 'text'
  | 'centeredText'
  | 'hyperlink'
  | 'hyperlinkLabel'
  | 'hyperlinkText'
  | 'musicNote'
  | 'musicRest'
  | 'musicDrum'
  | 'musicDuration'
  | 'musicOctave'
  | 'musicIgnored'
  | 'punctuation'
  | 'ignored'
  | 'error'

/** A highlighted span: byte offsets into the code, `to` exclusive. Tokens never overlap and are sorted. */
export interface OopToken {
  readonly kind: OopTokenKind
  readonly from: number
  readonly to: number
}

export interface OopSpan {
  readonly from: number
  readonly to: number
}

/** What the program expects at a word position (used by completion). */
export type OopSlotKind =
  | 'command'
  | 'elseCommand'
  | 'direction'
  | 'kind'
  | 'element'
  | 'condition'
  | 'flagSet'
  | 'flagClear'
  | 'counter'
  | 'number'
  | 'send'
  | 'zap'
  | 'restore'
  | 'bind'
  | 'music'
  | 'hyperlink'
  | 'labelDef'

export interface OopSlot {
  readonly kind: OopSlotKind
  /** Start of the word (after skipped spaces). */
  readonly from: number
  /** End of the word; equals `from` when the word is empty. */
  readonly to: number
}

/**
 * First-byte dispatch of a line (03 §2): ':' label, "'" comment or zapped
 * label, '@' name (byte 0 only; elsewhere ignored), '/' '?' move, '#' command,
 * CR blank, NUL end of program, '!' hyperlink, '$' centred text, anything else
 * text.
 */
export type OopLineKind =
  | 'name'
  | 'nameIgnored'
  | 'label'
  | 'comment'
  | 'move'
  | 'command'
  | 'blank'
  | 'end'
  | 'text'
  | 'hyperlink'
  | 'centeredText'

export interface OopDirection {
  readonly from: number
  readonly to: number
  /** Every word read, modifiers first. */
  readonly words: readonly WordRead[]
  readonly valid: boolean
  /** The first word that is not a direction (`Bad direction`), when invalid. */
  readonly badWord?: WordRead
  /** Static (0,0)-ness: 'always' (i, opp i, …), 'flow' ((0,0) unless walking), 'never'. Undefined when invalid. */
  readonly zero?: 'always' | 'flow' | 'never'
  /** The vector when it is the same every time (n s e w i with cw/ccw/opp). */
  readonly vector?: { readonly dx: number; readonly dy: number }
}

/** A `<kind>` (OopParseTile, 03 §8.1). */
export interface OopKind {
  readonly from: number
  readonly to: number
  readonly colour?: { readonly word: WordRead; readonly value: number }
  /** The element word; empty (from === to) means board edge (03 §8.2). */
  readonly element: WordRead
  /** The element ID (first match in index order), 1 for the empty word, null when no element has this name. */
  readonly elementId: number | null
}

export type OopConditionType = 'not' | 'alligned' | 'contact' | 'blocked' | 'energized' | 'any' | 'flag'

/** An `#if` condition (OopCheckCondition, 03 §7.1). */
export interface OopCondition {
  readonly word: WordRead
  readonly type: OopConditionType
  readonly inner?: OopCondition
  readonly direction?: OopDirection
  readonly kind?: OopKind
  readonly to: number
  /** False when a nested direction or kind fails (runtime error; nothing more runs on the line). */
  readonly ok: boolean
}

export interface OopHyperlink {
  /** The link as TextWindowSelect builds it: the first 20 bytes after '!', cut at ';'. Not uppercased. */
  readonly link: ByteString
  /** Everything between '!' and the first ';' (or the end of the line), untruncated. */
  readonly rawLink: ByteString
  readonly linkFrom: number
  readonly linkTo: number
  /** True when the link part is longer than 20 bytes. */
  readonly truncated: boolean
  readonly hasSemicolon: boolean
  /** `!-file;…`: a help-file link. */
  readonly file: boolean
  /** Target before the first ':' of `link`, case kept; null when untargeted. */
  readonly target: ByteString | null
  readonly label: ByteString
  /** The text drawn for the line: after the first ';', or the whole line (with '!') when there is none. */
  readonly display: ByteString
  readonly displayFrom: number
}

export interface OopMusic {
  readonly from: number
  readonly to: number
  /** The bytes SoundParse receives: the rest of the line, at most 255 (OopReadLineToEnd). */
  readonly text: ByteString
  readonly scan: PlayScan
}

interface OopOpBase {
  readonly line: number
  readonly from: number
  readonly to: number
  /** True when an earlier guard on the same line (#if, #try, #give, #take) decides whether this op runs. */
  readonly conditional: boolean
  /** The nearest guard that leads to this op. */
  readonly guard?: OopCommandOp
}

export interface OopMoveOp extends OopOpBase {
  readonly type: 'move'
  readonly sigil: '/' | '?'
  readonly direction: OopDirection
}

export interface OopTextOp extends OopOpBase {
  readonly type: 'text'
  readonly style: 'plain' | 'hyperlink' | 'centered'
  /** The window line as appended (before the 50-character window limit). */
  readonly text: ByteString
  /** 'line': the line itself; 'move': the remainder after a /dir or ?dir; 'command': re-dispatched after an empty command word. */
  readonly origin: 'line' | 'move' | 'command'
  readonly hyperlink?: OopHyperlink
}

export interface OopBlankOp extends OopOpBase {
  readonly type: 'blank'
  /** 'line': an empty line; 'command': a CR re-dispatched by an empty command word (03 §2.5, Q41). */
  readonly origin: 'line' | 'command'
}

export interface OopEndOp extends OopOpBase {
  readonly type: 'end'
}

export interface OopCommandOp extends OopOpBase {
  readonly type: 'command'
  /** Offset of the '#', or -1 when the command follows a guard without '#'. */
  readonly hash: number
  /** THEN noise words skipped before the command word. */
  readonly then: readonly WordRead[]
  readonly word: WordRead
  /** The command, or null for an implicit send (any other word, 03 §5). */
  readonly command: OopCommandName | null
  readonly direction?: OopDirection
  readonly kinds?: readonly OopKind[]
  readonly condition?: OopCondition
  /** The word argument of #set #clear #send #zap #restore #bind, or the counter of #give/#take. */
  readonly arg?: WordRead
  /** The number of #give #take #char #cycle. */
  readonly value?: ValueRead
  readonly music?: OopMusic
  /** For #send, #zap, #restore and implicit sends: the word split at its first ':'. */
  readonly send?: { readonly target: string | null; readonly label: string }
  /** Words after the command that ZZT skips. */
  readonly trailing?: OopSpan
  /** True when the command raises an `ERR:` (bad direction or kind); nothing more runs on the line. */
  readonly failed?: boolean
  /** For #give/#take: whether the rest of the line can run as an else-command (known counter and amount > 0). */
  readonly hasElse?: boolean
}

export type OopOp = OopMoveOp | OopTextOp | OopBlankOp | OopEndOp | OopCommandOp

export interface OopLine {
  readonly index: number
  readonly from: number
  /** Offset of the terminating CR, or the code length for an unterminated last line. */
  readonly to: number
  readonly kind: OopLineKind
  readonly tokens: readonly OopToken[]
  readonly slots: readonly OopSlot[]
  /** The instructions of the line in execution order (labels, comments and name lines have none). */
  readonly ops: readonly OopOp[]
}

/** A ':' label line, or a "'" line that starts with a name (a possible zapped label). */
export interface OopLabel {
  readonly line: number
  /** Offset of the ':' or "'" byte. */
  readonly from: number
  readonly to: number
  /** The bytes after the sigil, to the end of the line. */
  readonly text: ByteString
  /** Uppercased maximal run of [A-Za-z0-9_:] after the sigil (03 §18.1); '' for `: x`, `:1st`… */
  readonly name: string
  readonly nameTo: number
  readonly active: boolean
  /**
   * For "'" lines: whether it looks like a zapped label rather than prose (it
   * is only a name, or the program zaps/restores a label matching it). Always
   * true for ':' lines. ZZT itself cannot tell the difference (03 §2.3).
   */
  readonly looksLikeLabel: boolean
  /** Offset of the CR before the sigil (where a send lands), or -1 on line 1 (never found, 03 §2.2). */
  readonly crPos: number
}

/** The object name from byte 0 (03 §12). */
export interface OopObjectName {
  /** The lookup name: OopReadWord from byte 1 ('' when empty). */
  readonly word: string
  readonly wordFrom: number
  readonly wordTo: number
  readonly raw: ByteString
  /** The window title: the rest of line 1 verbatim, at most 50 bytes. */
  readonly title: ByteString
  readonly to: number
}

export type OopMessageKind = 'send' | 'jump' | 'zap' | 'restore' | 'bind' | 'hyperlink'

/** A place where the program sends, zaps, restores or binds by name. */
export interface OopMessage {
  readonly kind: OopMessageKind
  readonly line: number
  /** Span of the word (or hyperlink link part). */
  readonly from: number
  readonly to: number
  /** The engine's word: uppercased and truncated for code; the raw link (case kept) for hyperlinks. */
  readonly word: ByteString
  readonly target: ByteString | null
  /** Label part (for #bind: the object name). */
  readonly label: ByteString
  readonly conditional: boolean
  readonly op: OopOp
}

export type OopFlagUse = 'set' | 'clear' | 'test'

export interface OopFlagRef {
  readonly flag: string
  readonly use: OopFlagUse
  readonly line: number
  readonly from: number
  readonly to: number
  readonly raw: ByteString
}

export interface Program {
  readonly code: ByteString
  readonly lines: readonly OopLine[]
  /** All tokens in order. */
  readonly tokens: readonly OopToken[]
  readonly name: OopObjectName | null
  /** Active ':' label lines in program order. */
  readonly labels: readonly OopLabel[]
  /** Every "'" line in program order: comments and zapped labels alike (ZZT cannot tell them apart, 03 §2.3). */
  readonly comments: readonly OopLabel[]
  /** All ops in program order. */
  readonly ops: readonly OopOp[]
  readonly messages: readonly OopMessage[]
  readonly flags: readonly OopFlagRef[]
  readonly endsWithCr: boolean
}

// ---------------------------------------------------------------------------
// Line parser
// ---------------------------------------------------------------------------

type Mutable<T> = { -readonly [K in keyof T]: T[K] }

interface InstructionStep {
  readonly mode: 'instruction'
  readonly pos: number
  readonly conditional: boolean
  readonly guard: OopCommandOp | undefined
  readonly origin: 'line' | 'move' | 'command'
}

interface CommandStep {
  readonly mode: 'command'
  readonly pos: number
  readonly hash: number
  readonly conditional: boolean
  readonly guard: OopCommandOp | undefined
}

type Step = InstructionStep | CommandStep | null

type DirValue =
  | { readonly type: 'fixed'; readonly dx: number; readonly dy: number }
  | { readonly type: 'flow' }
  | { readonly type: 'moving' }

const CH = {
  colon: 0x3a,
  apostrophe: 0x27,
  at: 0x40,
  slash: 0x2f,
  question: 0x3f,
  hash: 0x23,
  bang: 0x21,
  dollar: 0x24,
  semicolon: 0x3b,
  minus: 0x2d,
} as const

class LineParser {
  readonly tokens: OopToken[] = []
  readonly slots: OopSlot[] = []
  readonly ops: OopOp[] = []

  constructor(
    readonly code: ByteString,
    readonly line: number,
    readonly from: number,
    readonly end: number,
  ) {}

  /** Adds a token, clipped so tokens never overlap (a junk span may already be marked as an error). */
  tok(kind: OopTokenKind, from: number, to: number): void {
    const last = this.tokens[this.tokens.length - 1]
    const f = Math.max(from, last ? last.to : from)
    const t = Math.min(to, this.end)
    if (t > f) this.tokens.push({ kind, from: f, to: t })
  }

  slot(kind: OopSlotKind, from: number, to: number): void {
    this.slots.push({ kind, from, to })
  }

  /** Skips spaces from `pos`; returns the offset of the first other byte. */
  skipSpaces(pos: number): number {
    let p = pos
    while (p < this.end && charAt(this.code, p) === SPACE) p++
    return p
  }

  /** Span of the junk that made an empty word: the non-space run at `from`. */
  junkSpan(from: number): OopSpan {
    let p = from
    while (p < this.end && charAt(this.code, p) !== SPACE) p++
    return { from, to: p }
  }

  /** Marks the remainder of the line from `pos` as never executed. Returns its span or undefined if blank. */
  ignoreRest(pos: number): OopSpan | undefined {
    const last = this.tokens[this.tokens.length - 1]
    const p = this.skipSpaces(Math.max(pos, last ? last.to : pos))
    if (p >= this.end) return undefined
    this.tok('ignored', p, this.end)
    return { from: p, to: this.end }
  }

  // -- directions (OopParseDirection, OOP.PAS:114-173; 03 §6) -----------------

  direction(pos: number): OopDirection {
    const words: WordRead[] = []
    let badWord: WordRead | undefined
    const evalAt = (p: number): { value: DirValue | null; to: number } => {
      const w = readWord(this.code, p)
      words.push(w)
      this.slot('direction', w.from, w.to)
      const fixed = (dx: number, dy: number): { value: DirValue; to: number } => {
        this.tok('direction', w.from, w.to)
        return { value: { type: 'fixed', dx, dy }, to: w.to }
      }
      switch (w.word) {
        case 'N':
        case 'NORTH':
          return fixed(0, -1)
        case 'S':
        case 'SOUTH':
          return fixed(0, 1)
        case 'E':
        case 'EAST':
          return fixed(1, 0)
        case 'W':
        case 'WEST':
          return fixed(-1, 0)
        case 'I':
        case 'IDLE':
          return fixed(0, 0)
        case 'SEEK':
        case 'RND':
        case 'RNDNS':
        case 'RNDNE':
          this.tok('direction', w.from, w.to)
          return { value: { type: 'moving' }, to: w.to }
        case 'FLOW':
          this.tok('direction', w.from, w.to)
          return { value: { type: 'flow' }, to: w.to }
        case 'CW':
        case 'CCW':
        case 'OPP':
        case 'RNDP': {
          this.tok('direction', w.from, w.to)
          const inner = evalAt(w.to)
          if (inner.value === null) return inner
          return { value: transformDirection(w.word, inner.value), to: inner.to }
        }
        default: {
          badWord = w
          const span = w.word === '' ? this.junkSpan(w.from) : w
          this.tok('error', span.from, span.to)
          return { value: null, to: w.to }
        }
      }
    }
    const first = readWord(this.code, pos)
    const r = evalAt(pos)
    const v = r.value
    if (v === null) return { from: first.from, to: r.to, words, valid: false, ...(badWord ? { badWord } : {}) }
    if (v.type === 'fixed') {
      return {
        from: first.from,
        to: r.to,
        words,
        valid: true,
        zero: v.dx === 0 && v.dy === 0 ? 'always' : 'never',
        vector: { dx: v.dx, dy: v.dy },
      }
    }
    return { from: first.from, to: r.to, words, valid: true, zero: v.type === 'flow' ? 'flow' : 'never' }
  }

  // -- kinds (OopParseTile, OOP.PAS:350-375; 03 §8) ---------------------------

  kind(pos: number): OopKind {
    const w1 = readWord(this.code, pos)
    this.slot('kind', w1.from, w1.to)
    const colourValue = w1.word === '' ? undefined : COLOUR_WORDS.get(w1.word)
    if (colourValue !== undefined) {
      this.tok('colour', w1.from, w1.to)
      const w2 = readWord(this.code, w1.to)
      this.slot('element', w2.from, w2.to)
      const id = ELEMENT_WORDS.get(w2.word) ?? null
      this.kindToken(w2, id)
      return { from: w1.from, to: w2.to, colour: { word: w1, value: colourValue }, element: w2, elementId: id }
    }
    const id = ELEMENT_WORDS.get(w1.word) ?? null
    this.kindToken(w1, id)
    return { from: w1.from, to: w1.to, element: w1, elementId: id }
  }

  private kindToken(w: WordRead, id: number | null): void {
    if (id === null) this.tok('error', w.from, w.to)
    else if (w.word !== '') this.tok('kind', w.from, w.to)
  }

  // -- conditions (OopCheckCondition, OOP.PAS:442-472; 03 §7) -----------------

  condition(pos: number): OopCondition {
    const w = readWord(this.code, pos)
    this.slot('condition', w.from, w.to)
    switch (w.word) {
      case 'NOT': {
        this.tok('condition', w.from, w.to)
        const inner = this.condition(w.to)
        return { word: w, type: 'not', inner, to: inner.to, ok: inner.ok }
      }
      case 'ALLIGNED':
      case 'CONTACT':
      case 'ENERGIZED':
        this.tok('condition', w.from, w.to)
        return { word: w, type: w.word.toLowerCase() as OopConditionType, to: w.to, ok: true }
      case 'BLOCKED': {
        this.tok('condition', w.from, w.to)
        const direction = this.direction(w.to)
        return { word: w, type: 'blocked', direction, to: direction.to, ok: direction.valid }
      }
      case 'ANY': {
        this.tok('condition', w.from, w.to)
        const kind = this.kind(w.to)
        return { word: w, type: 'any', kind, to: kind.to, ok: kind.elementId !== null }
      }
      default:
        this.tok('flag', w.from, w.to)
        return { word: w, type: 'flag', to: w.to, ok: true }
    }
  }

  // -- send words -------------------------------------------------------------

  /** Tokens for a `[target:]label` word: target, ':', label reference. */
  sendTokens(w: WordRead): void {
    const colon = w.raw.indexOf(':')
    if (colon < 0) {
      this.tok('labelRef', w.from, w.to)
      return
    }
    this.tok('target', w.from, w.from + colon)
    this.tok('punctuation', w.from + colon, w.from + colon + 1)
    this.tok('labelRef', w.from + colon + 1, w.to)
  }

  // -- the instruction loop ---------------------------------------------------

  run(): void {
    let step: Step = { mode: 'instruction', pos: this.from, conditional: false, guard: undefined, origin: 'line' }
    for (let guard = 0; step !== null && guard < 10000; guard++) {
      step = step.mode === 'instruction' ? this.instruction(step) : this.command(step)
    }
  }

  /** `ReadInstruction`: dispatch on one byte (OOP.PAS:554-822). */
  instruction(s: InstructionStep): Step {
    const { pos, conditional, guard, origin } = s
    const base = { line: this.line, conditional, ...(guard ? { guard } : {}) }
    if (pos >= this.end) {
      // A CR reached by re-dispatch (or an empty line): "append an empty line if text is pending".
      if (pos < this.code.length || origin === 'line') {
        this.ops.push({ ...base, type: 'blank', from: pos, to: pos, origin: origin === 'line' ? 'line' : 'command' })
      }
      return null
    }
    const c = charAt(this.code, pos)
    if (c === CH.slash || c === CH.question) {
      this.tok('punctuation', pos, pos + 1)
      const direction = this.direction(pos + 1)
      const op: OopMoveOp = { ...base, type: 'move', sigil: c === CH.slash ? '/' : '?', direction, from: pos, to: direction.to }
      this.ops.push(op)
      if (!direction.valid) {
        this.ignoreRest(direction.to)
        return null
      }
      // OopReadChar; if it is not #13, un-read it: the remainder is the next instruction (next turn).
      if (direction.to >= this.end) return null
      return { mode: 'instruction', pos: direction.to, conditional, guard, origin: 'move' }
    }
    if (c === CH.hash) {
      this.tok('punctuation', pos, pos + 1)
      return { mode: 'command', pos: pos + 1, hash: pos, conditional, guard }
    }
    if (c === CH.apostrophe || c === CH.at || c === CH.colon) {
      // Skipped to the end of the line (a ':' cannot actually be re-dispatched: it is a word character).
      this.tok('comment', pos, this.end)
      return null
    }
    if (c === NUL) {
      this.ops.push({ ...base, type: 'end', from: pos, to: pos + 1 })
      this.tok('error', pos, pos + 1)
      return null
    }
    this.text(pos, base, origin)
    return null
  }

  text(pos: number, base: { line: number; conditional: boolean; guard?: OopCommandOp }, origin: 'line' | 'move' | 'command'): void {
    const text = this.code.slice(pos, this.end)
    const c = charAt(this.code, pos)
    if (c === CH.bang) {
      const hyperlink = this.hyperlink(pos)
      this.ops.push({ ...base, type: 'text', style: 'hyperlink', text, origin, hyperlink, from: pos, to: this.end })
      return
    }
    if (c === CH.dollar) {
      this.tok('punctuation', pos, pos + 1)
      this.tok('centeredText', pos + 1, this.end)
      this.ops.push({ ...base, type: 'text', style: 'centered', text, origin, from: pos, to: this.end })
      return
    }
    this.tok('text', pos, this.end)
    this.ops.push({ ...base, type: 'text', style: 'plain', text, origin, from: pos, to: this.end })
  }

  /** `!link;text` (TXTWIND.PAS TextWindowSelect / TextWindowDrawLine; 03 §13.3-13.4). */
  hyperlink(pos: number): OopHyperlink {
    const bodyFrom = pos + 1
    const body = this.code.slice(bodyFrom, this.end)
    const first20 = body.slice(0, OOP_WORD_MAX) // pointerStr: string[20]
    const semi20 = first20.indexOf(';')
    const link = semi20 >= 0 ? first20.slice(0, semi20) : first20
    const semi = body.indexOf(';')
    const rawLink = semi >= 0 ? body.slice(0, semi) : body
    const linkFrom = bodyFrom
    const linkTo = bodyFrom + rawLink.length
    const colon = link.indexOf(':')
    const target = colon >= 0 ? link.slice(0, colon) : null
    const label = colon >= 0 ? link.slice(colon + 1) : link
    this.tok('hyperlink', pos, pos + 1)
    this.slot('hyperlink', linkFrom, linkTo)
    const rawColon = rawLink.indexOf(':')
    if (rawColon >= 0 && colon >= 0) {
      this.tok('target', linkFrom, linkFrom + rawColon)
      this.tok('punctuation', linkFrom + rawColon, linkFrom + rawColon + 1)
      this.tok('hyperlinkLabel', linkFrom + rawColon + 1, linkTo)
    } else {
      this.tok('hyperlinkLabel', linkFrom, linkTo)
    }
    const display = semi >= 0 ? body.slice(semi + 1) : this.code.slice(pos, this.end)
    const displayFrom = semi >= 0 ? bodyFrom + semi + 1 : pos
    if (semi >= 0) {
      this.tok('hyperlink', bodyFrom + semi, bodyFrom + semi + 1)
      this.tok('hyperlinkText', displayFrom, this.end)
    }
    return {
      link,
      rawLink,
      linkFrom,
      linkTo,
      truncated: rawLink.length > OOP_WORD_MAX,
      hasSemicolon: semi >= 0,
      file: link.startsWith('-'),
      target,
      label,
      display,
      displayFrom,
    }
  }

  /** `ReadCommand` (OOP.PAS:598-813). */
  command(s: CommandStep): Step {
    const { hash, conditional, guard } = s
    let w = readWord(this.code, s.pos)
    const then: WordRead[] = []
    if (w.word === 'THEN') {
      then.push(w)
      this.tok('keyword', w.from, w.to)
      w = readWord(this.code, w.to)
    }
    this.slot(hash >= 0 ? 'command' : 'elseCommand', w.from, w.to)
    if (w.word === '') {
      // `goto ReadInstruction`: re-dispatch the byte the empty word stopped at.
      return { mode: 'instruction', pos: w.to, conditional, guard, origin: 'command' }
    }
    const name = COMMANDS.has(w.word) ? (w.word as OopCommandName) : null
    const op: Mutable<OopCommandOp> = {
      type: 'command',
      line: this.line,
      from: hash >= 0 ? hash : (then[0]?.from ?? w.from),
      to: w.to,
      conditional,
      ...(guard ? { guard } : {}),
      hash,
      then,
      word: w,
      command: name,
    }
    this.ops.push(op)
    if (name !== null) this.tok('command', w.from, w.to)
    const finish = (pos: number): Step => {
      op.to = Math.max(op.to, pos)
      const trailing = this.ignoreRest(pos)
      if (trailing) op.trailing = trailing
      return null
    }
    const fail = (pos: number): Step => {
      op.to = Math.max(op.to, pos)
      op.failed = true
      this.ignoreRest(pos)
      return null
    }
    const elseCommand = (pos: number): Step => {
      op.to = Math.max(op.to, pos)
      return { mode: 'command', pos, hash: -1, conditional: true, guard: op }
    }
    switch (name) {
      case 'GO':
      case 'WALK':
      case 'SHOOT':
      case 'THROWSTAR': {
        op.direction = this.direction(w.to)
        return op.direction.valid ? finish(op.direction.to) : fail(op.direction.to)
      }
      case 'TRY': {
        op.direction = this.direction(w.to)
        return op.direction.valid ? elseCommand(op.direction.to) : fail(op.direction.to)
      }
      case 'SET':
      case 'CLEAR': {
        const a = readWord(this.code, w.to)
        op.arg = a
        this.slot(name === 'SET' ? 'flagSet' : 'flagClear', a.from, a.to)
        this.tok('flag', a.from, a.to)
        return finish(a.to)
      }
      case 'IF': {
        op.condition = this.condition(w.to)
        return op.condition.ok ? elseCommand(op.condition.to) : fail(op.condition.to)
      }
      case 'GIVE':
      case 'TAKE': {
        const counter = readWord(this.code, w.to)
        op.arg = counter
        this.slot('counter', counter.from, counter.to)
        if (!COUNTER_WORDS.has(counter.word)) {
          // Unknown counter: GameUpdateSidebar, then the rest of the line is skipped (OOP.PAS:675-691).
          const span = counter.word === '' ? this.junkSpan(counter.from) : counter
          this.tok('error', span.from, span.to)
          op.hasElse = false
          op.to = Math.max(op.to, counter.to)
          this.ignoreRest(span.to)
          return null
        }
        this.tok('counter', counter.from, counter.to)
        const value = readValue(this.code, counter.to)
        op.value = value
        this.slot('number', value.from, value.to)
        this.tok('number', value.from, value.to)
        if (value.value <= 0) {
          // n <= 0, missing or non-numeric: nothing happens; the line is skipped.
          op.hasElse = false
          op.to = Math.max(op.to, value.to)
          this.ignoreRest(value.to)
          return null
        }
        op.hasElse = true
        return elseCommand(value.to)
      }
      case 'END':
      case 'ENDGAME':
      case 'IDLE':
      case 'LOCK':
      case 'UNLOCK':
      case 'DIE':
      case 'RESTART':
        return finish(w.to)
      case 'ZAP':
      case 'RESTORE':
      case 'SEND': {
        const a = readWord(this.code, w.to)
        op.arg = a
        op.send = splitSendWord(a.word)
        this.slot(name === 'SEND' ? 'send' : name === 'ZAP' ? 'zap' : 'restore', a.from, a.to)
        this.sendTokens(a)
        return finish(a.to)
      }
      case 'BIND': {
        const a = readWord(this.code, w.to)
        op.arg = a
        this.slot('bind', a.from, a.to)
        this.tok('target', a.from, a.to)
        return finish(a.to)
      }
      case 'BECOME': {
        const k = this.kind(w.to)
        op.kinds = [k]
        return k.elementId !== null ? finish(k.to) : fail(k.to)
      }
      case 'PUT': {
        const d = this.direction(w.to)
        op.direction = d
        if (!d.valid) return fail(d.to)
        const k = this.kind(d.to)
        op.kinds = [k]
        // (0,0) or an unknown kind: Bad #PUT (OOP.PAS:743-746).
        return d.zero === 'always' || k.elementId === null ? fail(k.to) : finish(k.to)
      }
      case 'CHANGE': {
        const k1 = this.kind(w.to)
        const k2 = this.kind(k1.to)
        op.kinds = [k1, k2]
        return k1.elementId !== null && k2.elementId !== null ? finish(k2.to) : fail(k2.to)
      }
      case 'PLAY': {
        // The whole rest of the line, read by OopReadLineToEnd (max 255) and parsed by SoundParse.
        const from = w.to
        const text = this.code.slice(from, this.end).slice(0, PASCAL_STRING_MAX)
        const scan = scanPlay(text)
        op.music = { from, to: this.end, text, scan }
        this.slot('music', from, this.end)
        for (const t of scan.tokens) {
          const kind: OopTokenKind =
            t.kind === 'note' ? 'musicNote'
            : t.kind === 'rest' ? 'musicRest'
            : t.kind === 'drum' ? 'musicDrum'
            : t.kind === 'octave' ? 'musicOctave'
            : t.kind === 'ignored' ? 'musicIgnored'
            : 'musicDuration'
          this.tok(kind, from + t.from, from + t.to)
        }
        if (this.end - from > PASCAL_STRING_MAX) this.tok('ignored', from + PASCAL_STRING_MAX, this.end)
        op.to = this.end
        return null
      }
      case 'CYCLE':
      case 'CHAR': {
        const value = readValue(this.code, w.to)
        op.value = value
        this.slot('number', value.from, value.to)
        this.tok('number', value.from, value.to)
        return finish(value.to)
      }
      case null: {
        // Implicit send (OOP.PAS:800-808).
        op.send = splitSendWord(w.word)
        this.sendTokens(w)
        return finish(w.to)
      }
    }
  }
}

function fixed(dx: number, dy: number): DirValue {
  return { type: 'fixed', dx: dx === 0 ? 0 : dx, dy: dy === 0 ? 0 : dy } // no -0
}

function transformDirection(modifier: string, v: DirValue): DirValue {
  if (v.type !== 'fixed') return v
  const { dx, dy } = v
  switch (modifier) {
    // OopParseDirection passes (dy, dx) swapped to the inner call (03 §6, verified).
    case 'CW':
      return fixed(-dy, dx)
    case 'CCW':
      return fixed(dy, -dx)
    case 'OPP':
      return fixed(-dx, -dy)
    default:
      // RNDP: random perpendicular; (0,0) stays (0,0).
      return dx === 0 && dy === 0 ? v : { type: 'moving' }
  }
}

// ---------------------------------------------------------------------------
// Program assembly
// ---------------------------------------------------------------------------

/** Uppercased maximal run of [A-Za-z0-9_:] at `from`, and its end. */
function nameRun(code: ByteString, from: number, end: number): { name: string; to: number } {
  let p = from
  while (p < end && isWordChar(charAt(code, p))) p++
  return { name: upCaseString(code.slice(from, p)), to: p }
}

function labelOf(code: ByteString, line: number, from: number, end: number, active: boolean, looksLikeLabel = active): OopLabel {
  const run = nameRun(code, from + 1, end)
  return {
    line,
    from,
    to: end,
    text: code.slice(from + 1, end),
    name: run.name,
    nameTo: run.to,
    active,
    looksLikeLabel,
    crPos: from === 0 ? -1 : from - 1,
  }
}

interface RawLine {
  readonly index: number
  readonly from: number
  readonly to: number
}

function splitLines(code: ByteString): RawLine[] {
  const lines: RawLine[] = []
  let from = 0
  let index = 0
  while (from < code.length) {
    const cr = code.indexOf('\r', from)
    const to = cr < 0 ? code.length : cr
    lines.push({ index: index++, from, to })
    if (cr < 0) break
    from = cr + 1
  }
  return lines
}

function collectMessages(ops: readonly OopOp[]): OopMessage[] {
  const out: OopMessage[] = []
  for (const op of ops) {
    if (op.type === 'command') {
      if (op.send && op.command !== null && op.arg) {
        const kind: OopMessageKind = op.command === 'SEND' ? 'send' : op.command === 'ZAP' ? 'zap' : 'restore'
        out.push({ kind, line: op.line, from: op.arg.from, to: op.arg.to, word: op.arg.word, target: op.send.target, label: op.send.label, conditional: op.conditional, op })
      } else if (op.send && op.command === null) {
        out.push({ kind: 'jump', line: op.line, from: op.word.from, to: op.word.to, word: op.word.word, target: op.send.target, label: op.send.label, conditional: op.conditional, op })
      } else if (op.command === 'BIND' && op.arg) {
        out.push({ kind: 'bind', line: op.line, from: op.arg.from, to: op.arg.to, word: op.arg.word, target: null, label: op.arg.word, conditional: op.conditional, op })
      }
    } else if (op.type === 'text' && op.hyperlink && !op.hyperlink.file) {
      const h = op.hyperlink
      out.push({ kind: 'hyperlink', line: op.line, from: h.linkFrom, to: h.linkTo, word: h.link, target: h.target, label: h.label, conditional: op.conditional, op })
    }
  }
  return out
}

function collectFlags(ops: readonly OopOp[]): OopFlagRef[] {
  const out: OopFlagRef[] = []
  const fromCondition = (c: OopCondition, line: number): void => {
    if (c.type === 'not' && c.inner) fromCondition(c.inner, line)
    else if (c.type === 'flag') out.push({ flag: c.word.word, use: 'test', line, from: c.word.from, to: c.word.to, raw: c.word.raw })
  }
  for (const op of ops) {
    if (op.type !== 'command') continue
    if ((op.command === 'SET' || op.command === 'CLEAR') && op.arg) {
      out.push({ flag: op.arg.word, use: op.command === 'SET' ? 'set' : 'clear', line: op.line, from: op.arg.from, to: op.arg.to, raw: op.arg.raw })
    } else if (op.command === 'IF' && op.condition) {
      fromCondition(op.condition, op.line)
    }
  }
  return out
}

/**
 * Whether a "'" line is shown as a zapped label rather than a comment: it
 * starts with a name and either is nothing but that name (the form #zap
 * leaves), or the program zaps or restores a label that matches it (§10.3).
 */
function looksZapped(label: OopLabel, zapWords: readonly string[]): boolean {
  if (label.name === '' || !isLabelStart(label.text.charCodeAt(0))) return false
  const rest = label.text.slice(label.nameTo - label.from - 1)
  if (rest.trim() === '') return true
  return zapWords.some((w) => labelTextMatches(label.text, w))
}

function isLabelStart(c: number): boolean {
  return isLabelContinuation(c)
}

/**
 * Analyses a program (03 §2, §18.1). Pure; results for the same code are
 * cached, so callers may call it freely (e.g. on every keystroke).
 */
export function analyzeCode(code: ByteString): Program {
  const cached = CACHE.get(code)
  if (cached) {
    CACHE.delete(code)
    CACHE.set(code, cached)
    return cached
  }
  const program = analyzeUncached(code)
  CACHE.set(code, program)
  if (CACHE.size > CACHE_LIMIT) {
    const oldest = CACHE.keys().next().value
    if (oldest !== undefined) CACHE.delete(oldest)
  }
  return program
}

/** Large enough for every program of a full board (150 stats) plus the one being edited. */
const CACHE_LIMIT = 512
const CACHE = new Map<ByteString, Program>()

interface LineBuild {
  raw: RawLine
  kind: OopLineKind
  tokens: OopToken[]
  slots: OopSlot[]
  ops: OopOp[]
  comment?: OopLabel
}

function analyzeUncached(code: ByteString): Program {
  const builds: LineBuild[] = []
  const labels: OopLabel[] = []
  const comments: OopLabel[] = []
  let name: OopObjectName | null = null
  for (const raw of splitLines(code)) {
    const { index, from, to } = raw
    const c = from < to ? charAt(code, from) : CR
    const build: LineBuild = { raw, kind: 'blank', tokens: [], slots: [], ops: [] }
    builds.push(build)
    if (c === CH.colon) {
      // Label line: skipped when execution flows into it (OOP.PAS:559-565).
      build.kind = 'label'
      const label = labelOf(code, index, from, to, true)
      labels.push(label)
      build.slots.push({ kind: 'labelDef', from: from + 1, to: label.nameTo })
      if (label.name === '') {
        build.tokens.push({ kind: 'label', from, to })
      } else {
        build.tokens.push({ kind: 'label', from, to: label.nameTo })
        if (label.nameTo < to) build.tokens.push({ kind: 'comment', from: label.nameTo, to })
      }
      continue
    }
    if (c === CH.apostrophe) {
      build.kind = 'comment'
      build.comment = labelOf(code, index, from, to, false)
      continue
    }
    if (c === CH.at) {
      if (from === 0) {
        // Byte 0: the object name and window title (OopIterateStat, OOP.PAS:243-252, 832-836; 03 §12).
        build.kind = 'name'
        const w = readWord(code, 1)
        name = {
          word: w.word,
          wordFrom: w.from,
          wordTo: Math.min(w.to, to),
          raw: w.raw,
          title: code.slice(1, to).slice(0, 50),
          to,
        }
        build.tokens.push({ kind: 'objectName', from, to })
      } else {
        build.kind = 'nameIgnored'
        build.tokens.push({ kind: 'comment', from, to })
      }
      continue
    }
    const parser = new LineParser(code, index, from, to)
    parser.run()
    build.tokens = parser.tokens
    build.slots = parser.slots
    build.ops = parser.ops
    build.kind =
      from >= to ? 'blank'
      : c === CH.slash || c === CH.question ? 'move'
      : c === CH.hash ? 'command'
      : c === NUL ? 'end'
      : c === CH.bang ? 'hyperlink'
      : c === CH.dollar ? 'centeredText'
      : 'text'
  }

  const ops = builds.flatMap((b) => b.ops)
  const messages = collectMessages(ops)
  const zapWords = messages.filter((m) => m.kind === 'zap' || m.kind === 'restore').map((m) => m.label)
  for (const b of builds) {
    if (!b.comment) continue
    const zapped = looksZapped(b.comment, zapWords)
    comments.push({ ...b.comment, looksLikeLabel: zapped })
    b.tokens.push({ kind: zapped ? 'zappedLabel' : 'comment', from: b.comment.from, to: b.comment.to })
  }

  const lines: OopLine[] = builds.map((b) => ({
    index: b.raw.index,
    from: b.raw.from,
    to: b.raw.to,
    kind: b.kind,
    tokens: b.tokens,
    slots: b.slots,
    ops: b.ops,
  }))
  return {
    code,
    lines,
    tokens: lines.flatMap((l) => l.tokens),
    name,
    labels,
    comments,
    ops,
    messages,
    flags: collectFlags(ops),
    endsWithCr: code.length > 0 && code.charCodeAt(code.length - 1) === CR,
  }
}

// ---------------------------------------------------------------------------
// Helpers over a Program
// ---------------------------------------------------------------------------

/** The line containing `offset` (a CR belongs to the line it ends), or undefined. */
export function lineAt(program: Program, offset: number): OopLine | undefined {
  const lines = program.lines
  let lo = 0
  let hi = lines.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const l = lines[mid] as OopLine
    if (offset < l.from) hi = mid - 1
    else if (offset > l.to) lo = mid + 1
    else return l
  }
  return undefined
}

/** The active label whose preceding CR is at `crPos` (where a send lands), or undefined. */
export function labelAtCr(program: Program, crPos: number): OopLabel | undefined {
  return program.labels.find((l) => l.crPos === crPos)
}

/** The active label a send of `label` reaches in this program (§10.3), or undefined (also for RESTART). */
export function resolveLabel(program: Program, label: ByteString): OopLabel | undefined {
  if (label === 'RESTART') return undefined
  const pos = findLabel(program.code, label)
  return pos < 0 ? undefined : labelAtCr(program, pos)
}

/** The "'" line a #restore of `label` reaches first (§10.7), or undefined. */
export function resolveZappedLabel(program: Program, label: ByteString): OopLabel | undefined {
  if (label === 'RESTART') return undefined // position 0, not a line (03 §10.7)
  const pos = findLabel(program.code, label, true)
  return pos < 0 ? undefined : program.comments.find((l) => l.crPos === pos)
}

/** Every op of the program that is a command with the given name. */
export function commandOps(program: Program, name: OopCommandName): OopCommandOp[] {
  return program.ops.filter((op): op is OopCommandOp => op.type === 'command' && op.command === name)
}
