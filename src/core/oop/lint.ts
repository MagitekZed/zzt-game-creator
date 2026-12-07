/**
 * The ZZT-OOP linter: every statically checkable rule of
 * docs/research/03-zzt-oop.md §16.2 (rule IDs and severities from rules.ts).
 *
 * Program-level rules (P) need only the code; board rules (B) need
 * `world` + `boardIndex` (+ `statIndex`); world rules (W) need `world`. Rules
 * whose context is missing are skipped. Tokenisation is the engine's own
 * (analyze.ts / lexer.ts), so the linter never disagrees with ZZT about what a
 * word, number, label, kind or direction is (03 §16.1).
 *
 * Byte-level rules L01-L03 and L112 belong to core/validate and are not here.
 */

import type { ByteString, World } from '../model'
import { tileIndex } from '../model'
import { E, getElement, oopTileMatchColor, COLOR_SPECIAL_MIN } from '../elements'
import { analyzeCode, lineAt, resolveLabel } from './analyze'
import type {
  OopCommandOp,
  OopCondition,
  OopDirection,
  OopKind,
  OopLabel,
  OopLine,
  OopMessage,
  OopOp,
  OopTextOp,
  Program,
} from './analyze'
import {
  CR,
  TAB,
  charAt,
  findLabel,
  findString,
  isDigit,
  isLabelContinuation,
  isWordChar,
  labelTextMatches,
  oopStringToWord,
  readWord,
  upCase,
  upCaseString,
  OOP_WORD_MAX,
  PASCAL_STRING_MAX,
  ZAPPED_LABEL_PREFIX,
} from './lexer'
import type { WordRead } from './lexer'
import {
  bindTarget,
  contextBoard,
  contextFlagIndex,
  contextPrograms,
  contextStat,
  flagIsSetSomewhere,
  openingBindTarget,
  programKindOf,
  resolveSend,
  resolveSendAfterBinds,
  settableFlags,
  statsNamed,
} from './context'
import type { BoardProgram, OopContext, SendRecipient, WorldFlagIndex } from './context'
import {
  BUILTIN_LABELS,
  COMMANDS,
  CONDITION_NEAR_MISSES,
  CONDITION_WORDS,
  DIRECTION_MODIFIERS,
  DIRECTION_WORDS,
  ELEMENT_WORDS,
  SPECIAL_TARGETS,
} from './vocab'
import { OOP_RULES } from './rules'
import type { OopSeverity } from './rules'

export interface OopDiagnostic {
  /** Rule ID from 03 §16.2, e.g. 'L30'. */
  readonly rule: string
  readonly severity: OopSeverity
  /** Byte offsets into the program, `to` exclusive. */
  readonly from: number
  readonly to: number
  /** 0-based line index. */
  readonly line: number
  readonly message: string
  readonly explanation: string
}

export interface OopSuppression {
  readonly rule: string
  /** 0-based line; omit to suppress the rule everywhere in this program. */
  readonly line?: number
}

export interface OopLintOptions extends OopContext {
  /**
   * WARNING and STYLE diagnostics to hide (03 §16.1: warnings are suppressible
   * per line; the editor keeps suppressions in its own metadata). ERRORs are
   * never suppressed.
   */
  readonly suppressions?: readonly OopSuppression[]
}

const STAT_LIMIT = 150
const TEXT_WINDOW_MAX_LINES = 1024
const SOUND_MAX_NOTES = 127

/** Statful elements that #put / #become / #change create with surprising all-zero parameters (03 L54, §8.4). */
const SURPRISING_STATS: ReadonlyMap<number, string> = new Map([
  [E.PLAYER, 'creates a player clone (a second player stat)'],
  [E.MONITOR, 'creates a monitor: pressing A, E, H, N, P, Q, R, S, W, | or Esc then ends play'],
  [E.PASSAGE, 'creates a passage to board 0 (the title screen)'],
  [E.OBJECT, 'creates an object with no code and character 0'],
  [E.SCROLL, 'creates an empty scroll'],
  [E.BULLET, 'creates a bullet with step 0, which hits itself and vanishes'],
  [E.STAR, 'creates a star with P2 = 0, which wraps to a long-lived seeking star'],
  [E.DUPLICATOR, 'creates a duplicator with step 0 (inert, it beeps)'],
  [E.PUSHER, 'creates a pusher with step 0 (inert)'],
  [E.TRANSPORTER, 'creates a transporter with step 0 (inert)'],
  [E.BLINK_WALL, 'creates a blink wall with step 0 (inert)'],
])

function isFixedColour(elementId: number): boolean {
  return getElement(elementId).color < COLOR_SPECIAL_MIN
}

function show(s: ByteString): string {
  return s.length > 30 ? `${s.slice(0, 27)}...` : s
}

/** Literal label match: the label text starts with `w` and the next byte is not a word character. */
function literalMatch(text: ByteString, w: ByteString): boolean {
  if (w.length > text.length) return false
  for (let k = 0; k < w.length; k++) if (upCase(w.charCodeAt(k)) !== upCase(text.charCodeAt(k))) return false
  return w.length === text.length || !isWordChar(text.charCodeAt(w.length))
}

class Linter {
  readonly out: OopDiagnostic[] = []
  readonly program: Program
  readonly code: ByteString
  readonly programs: readonly BoardProgram[] | undefined
  readonly executor: number | undefined
  readonly kind: 'object' | 'scroll' | undefined
  readonly flagIndex: WorldFlagIndex | undefined
  readonly hasBind: boolean
  readonly selfName: string | null
  /** Labels #restore can turn back into labels in this program: own restores and (B) restores from objects that target it. */
  readonly restoreLabels: ByteString[] = []
  /** Labels #zap can disable in this program (own and targeting objects). */
  readonly zapLabels: ByteString[] = []
  /**
   * This program's own #zaps that reach it (no target, SELF, ALL, its own name;
   * OTHERS when another stat runs this code, see collectZapRestore), with their ops (L91).
   */
  readonly ownZaps: OopMessage[] = []
  /** Labels other programs on the board can #zap here (their target reaches this object and the #zap is not in code that never runs; L91). */
  readonly otherZapLabels: ByteString[] = []
  private flowCache: { readonly steps: readonly FlowStep[]; readonly final: ReadonlySet<OopOp> } | undefined
  private barLines: ReadonlySet<OopOp> | undefined

  constructor(
    code: ByteString,
    readonly ctx: OopLintOptions,
  ) {
    this.code = code
    this.program = analyzeCode(code)
    this.programs = contextPrograms(ctx, code)
    this.executor = ctx.statIndex !== undefined && this.programs?.[ctx.statIndex] ? ctx.statIndex : undefined
    this.kind = programKindOf(ctx)
    this.flagIndex = contextFlagIndex(ctx, this.program)
    this.hasBind = this.program.ops.some((op) => op.type === 'command' && op.command === 'BIND')
    this.selfName = this.program.name?.word ?? null
    this.collectZapRestore()
  }

  /**
   * Collects the #zap / #restore words that reach this program (ZAP / RESTORE,
   * OOP.PAS:702-724). An own `OTHERS:` word counts when another stat runs this
   * same code: OTHERS visits that stat (OopIterateStat, OOP.PAS:228-236), and
   * its Data is this very buffer (a copy bound in the file, BoardOpen,
   * GAME.PAS:261-263; or one whose program opens with #bind to it,
   * OOP.PAS:795-797), so the "'" or ":" is written into this code. The same
   * word run by that copy reaches this stat as OTHERS too.
   */
  private collectZapRestore(): void {
    const shared = this.codeIsShared()
    const own = (m: OopMessage): boolean =>
      m.target === null ||
      m.target === 'SELF' ||
      m.target === 'ALL' ||
      (this.selfName !== null && m.target === this.selfName) ||
      (shared && m.target === 'OTHERS')
    for (const m of this.program.messages) {
      if (m.kind === 'restore' && own(m)) this.restoreLabels.push(m.label)
      if (m.kind === 'zap' && own(m)) {
        this.zapLabels.push(m.label)
        this.ownZaps.push(m)
      }
    }
    if (!this.programs || this.executor === undefined) return
    for (const p of this.programs) {
      if (p.statIndex === 0 || p.owner === this.programs[this.executor]?.owner || p.code === '') continue
      // A program that opens with #bind runs the bound code from its first tick (OOP.PAS:791-799), which is visited as
      // its own owner's program: its own lines between the #bind and the first entry point never run (opsNeverRun).
      const rebound = openingBindTarget(this.programs, p.statIndex) >= 0
      for (const m of p.program.messages) {
        if ((m.kind !== 'zap' && m.kind !== 'restore') || m.target === null) continue
        const reaches =
          m.target === 'ALL' || (m.target === 'OTHERS' && p.statIndex !== this.executor) || (this.selfName !== null && m.target === this.selfName)
        if (!reaches) continue
        ;(m.kind === 'zap' ? this.zapLabels : this.restoreLabels).push(m.label)
        if (m.kind === 'zap' && !opsNeverRun(p.program, rebound).has(m.op)) this.otherZapLabels.push(m.label)
      }
    }
  }

  /**
   * Whether another stat on the board runs this code: one bound to the same
   * owner in the file, or one whose program opens with `#bind` to it
   * (openingBindTarget). Either way its Data is this code's buffer.
   */
  private codeIsShared(): boolean {
    const programs = this.programs
    const executor = this.executor
    if (!programs || executor === undefined) return false
    const owner = programs[executor]?.owner
    return programs.some(
      (p) => p.statIndex !== 0 && p.statIndex !== executor && (p.owner === owner || programs[openingBindTarget(programs, p.statIndex)]?.owner === owner),
    )
  }

  // -- output -----------------------------------------------------------------

  add(rule: string, from: number, to: number, message: string, extra: { severity?: OopSeverity; explanation?: string } = {}): void {
    const info = OOP_RULES.get(rule)
    if (!info) throw new Error(`unknown lint rule ${rule}`)
    const line = lineAt(this.program, from) ?? this.program.lines[this.program.lines.length - 1]
    const span = this.normalise(from, to, line)
    this.out.push({
      rule,
      severity: extra.severity ?? info.severity,
      from: span.from,
      to: span.to,
      line: line?.index ?? 0,
      message,
      explanation: extra.explanation ?? info.explanation,
    })
  }

  /** Makes empty ranges cover one byte of their line where possible, so editors can show them. */
  private normalise(from: number, to: number, line: OopLine | undefined): { from: number; to: number } {
    const lo = Math.max(0, Math.min(from, to))
    const hi = Math.min(this.code.length, Math.max(from, to))
    if (hi > lo || !line) return { from: lo, to: hi }
    if (lo < line.to) return { from: lo, to: lo + 1 }
    if (lo > line.from) return { from: lo - 1, to: lo }
    return { from: lo, to: hi }
  }

  /** The span to mark for a word: the word, or the junk at its position, or a fallback. */
  wordSpan(w: WordRead, fallback: { from: number; to: number }): { from: number; to: number } {
    if (w.to > w.from) return { from: w.from, to: w.to }
    const line = lineAt(this.program, w.from)
    let p = w.from
    const end = line?.to ?? this.code.length
    while (p < end && this.code.charCodeAt(p) !== 0x20) p++
    if (p > w.from) return { from: w.from, to: p }
    return fallback
  }

  // -- driver -----------------------------------------------------------------

  /** The 0-based line numbers of messageBarLines (the editor's line-length marks). */
  messageBarLineNumbers(): ReadonlySet<number> {
    return new Set([...this.messageBarLines()].map((op) => op.line))
  }

  run(): OopDiagnostic[] {
    this.lineRules()
    this.labelRules()
    this.nameRules()
    for (const line of this.program.lines) {
      line.ops.forEach((op, i) => {
        const prev = i > 0 ? line.ops[i - 1] : undefined
        this.opRules(op, prev)
      })
    }
    this.flowRules()
    this.statRules()
    return this.out
  }

  // -- whole-line rules (L04, L05, L10) ---------------------------------------

  lineRules(): void {
    for (const line of this.program.lines) {
      const len = line.to - line.from
      if (len > PASCAL_STRING_MAX && line.kind !== 'text' && line.kind !== 'hyperlink' && line.kind !== 'centeredText') {
        const isPlay = line.ops.some((op) => op.type === 'command' && op.command === 'PLAY')
        this.add(
          'L04',
          line.from + PASCAL_STRING_MAX,
          line.to,
          isPlay
            ? `This line is ${len} bytes long: #play only receives the first 255 bytes of the line; the rest is dropped.`
            : `This line is ${len} bytes long: ZZT reads at most 255 bytes of text from a line.`,
        )
      }
      if (line.kind === 'command' || line.kind === 'move') this.tabRule(line)
      if (line.kind === 'nameIgnored') {
        this.add('L10', line.from, line.to, "This '@' line is not the first byte of the program, so ZZT ignores it (no name, no title).")
      }
    }
    const first = this.program.lines[0]
    if (first && first.kind === 'text') {
      const text = this.code.slice(first.from, first.to)
      if (/^ +@/.test(text)) {
        this.add('L10', first.from, first.to, "The name line starts with spaces: '@' must be the very first byte, so this is shown as text.")
      }
    }
  }

  private tabRule(line: OopLine): void {
    const skip: Array<{ from: number; to: number }> = []
    for (const op of line.ops) {
      if (op.type === 'text') skip.push({ from: op.from, to: op.to })
      if (op.type === 'command' && op.music) skip.push({ from: op.music.from, to: op.music.to })
    }
    for (const t of line.tokens) if (t.kind === 'comment' || t.kind === 'ignored') skip.push(t)
    for (let p = line.from; p < line.to; p++) {
      if (this.code.charCodeAt(p) !== TAB) continue
      if (skip.some((s) => p >= s.from && p < s.to)) continue
      this.add('L05', p, p + 1, 'A tab is not a separator in ZZT-OOP: it ends the word and the next argument reads as empty. Use spaces.')
      return
    }
  }

  // -- labels (L11-L18) ---------------------------------------------------------

  labelRules(): void {
    const labels = this.program.labels
    const hasLowercaseRestartLink = this.program.messages.some(
      (m) => m.kind === 'hyperlink' && m.target === null && m.label !== 'RESTART' && upCaseString(m.label) === 'RESTART',
    )
    for (const l of labels) {
      const first = l.text.length > 0 ? l.text.charCodeAt(0) : CR
      if (l.crPos < 0 && l.name !== 'RESTART') {
        this.add('L11', l.from, l.to, `The label ${show(':' + l.text)} is on the first line, so no send can ever reach it (labels are found after a line break).`)
      }
      if (!isLabelContinuation(first)) {
        this.add(
          'L12',
          l.from,
          l.to,
          l.text.trim() === ''
            ? 'A label with no name: only an empty send word (#send alone) can reach it.'
            : `The label ${show(':' + l.text)} does not start with a letter or "_", so no #send can reach it by name.`,
        )
        continue
      }
      if (l.name.length > OOP_WORD_MAX && isLabelContinuation(l.name.charCodeAt(OOP_WORD_MAX))) {
        this.add('L13', l.from + 1 + OOP_WORD_MAX, l.nameTo, `:${show(l.name.toLowerCase())} is longer than 20 characters and cannot be reached by its full name (send words are cut at 20).`)
      }
      if (COMMANDS.has(l.name) || l.name === 'THEN') {
        this.add('L14', l.from, l.nameTo, `#${l.name.toLowerCase()} runs the ${l.name} command, so this label is only reachable with #send ${l.name.toLowerCase()} or a target prefix.`)
      }
      if (l.name === 'RESTART' && !hasLowercaseRestartLink) {
        this.add('L15', l.from, l.nameTo, 'Sending RESTART always jumps to the first line, so :restart is never reached from code.')
      }
    }
    this.duplicateLabels()
    this.restorableComments()
  }

  /** L17: later active copies of a label that nothing zaps. */
  private duplicateLabels(): void {
    const seen = new Map<string, OopLabel>()
    for (const l of this.program.labels) {
      if (l.name === '') continue
      const earlier = seen.get(l.name)
      if (!earlier) {
        seen.set(l.name, l)
        continue
      }
      // The later copy is dead when every send reaching it reaches the earlier one: its text adds only a comment.
      const rest = l.text.slice(l.nameTo - l.from - 1)
      if (rest.trim() !== '' && !rest.trimStart().startsWith("'")) continue
      if (this.zapLabels.some((z) => labelTextMatches(earlier.text, z))) continue
      this.add('L17', l.from, l.nameTo, `:${l.name.toLowerCase()} already exists on line ${earlier.line + 1}; this copy is only reached after that one is zapped, and nothing zaps it.`)
    }
  }

  /** L18: prose comments that a #restore would turn into a label. */
  private restorableComments(): void {
    const reported = new Set<OopLabel>()
    for (const label of this.restoreLabels) {
      if (label === 'RESTART') continue
      const pos = findLabel(this.code, label, true)
      const c = this.program.comments.find((x) => x.crPos === pos)
      if (!c || reported.has(c)) continue
      const rest = c.text.slice(c.nameTo - c.from - 1)
      if (rest.trim() === '') continue
      reported.add(c)
      this.add('L18', c.from, c.to, `#restore ${label.toLowerCase()} will turn this comment into the label :${show(c.text)}.`)
    }
  }

  // -- name (L67, L68) ----------------------------------------------------------

  nameRules(): void {
    const name = this.program.name
    if (!name) return
    const to = name.to
    if (name.word === '') {
      this.add('L67', 0, to, 'The name word is empty (it must start with a letter): only an empty target such as #:label reaches this object.')
    } else if (SPECIAL_TARGETS.has(name.word)) {
      this.add('L67', name.wordFrom, name.wordTo, `${name.word} is a special target (all, others, self), so this object cannot be addressed by its name.`)
    } else if (name.word.includes(':')) {
      this.add('L67', name.wordFrom, name.wordTo, `The name ${name.word} contains ":"; targets are split at the first ":", so it can never be addressed.`)
    }
    if (this.programs && name.word !== '' && this.executor !== undefined) {
      const named = statsNamed(this.programs, name.word)
      if (named.length > 1 && named.includes(this.executor)) {
        this.add('L68', name.wordFrom, name.wordTo, `${named.length} objects on this board are named ${name.word} (stats ${named.join(', ')}). Sends reach all of them; #bind, #zap and #restore use stat ${named[0]}.`)
      }
    }
  }

  // -- per-op rules -------------------------------------------------------------

  opRules(op: OopOp, prev: OopOp | undefined): void {
    switch (op.type) {
      case 'move':
        if (!op.direction.valid) {
          const bad = op.direction.badWord
          const span = bad ? this.wordSpan(bad, { from: op.from, to: op.to }) : { from: op.from, to: op.to }
          this.add('L20', span.from, span.to, `${op.sigil}${bad && bad.raw !== '' ? bad.raw : ''}: ${bad && bad.word !== '' ? `'${bad.raw}' is not a direction` : 'missing direction'} (ERR: Bad direction${op.sigil === '/' ? ', repeated every tick' : ''}).`)
        }
        if (this.kind === 'scroll') this.scrollMove(op.from, op.to, `${op.sigil} moves the scroll`)
        return
      case 'text':
        this.textRules(op)
        return
      case 'command':
        this.commandRules(op, prev)
        return
      default:
        return
    }
  }

  private scrollMove(from: number, to: number, what: string): void {
    this.add('L95', from, to, `${what}: after a scroll runs, ZZT removes the stat at its original square, which crashes if the scroll moved, died or became a statless element.`)
  }

  // -- text rules (L21, L80-L87) -----------------------------------------------

  textRules(op: OopTextOp): void {
    if (op.origin === 'move') {
      const visible = op.text.trim() === '' ? 'blank text' : `the text '${show(op.text)}'`
      this.add('L21', op.from, op.to, `After a move the rest of the line runs on the next turn: this shows ${visible}. Put it on its own line, or start it with ' to make it a comment.`)
    }
    if (op.style === 'plain') {
      this.lineWidthRule(op)
      return
    }
    if (op.style === 'centered') {
      const len = op.text.length - 1
      if (len > 43) this.add('L81', op.from + 44, op.to, `Centred text is ${len} characters; more than 43 overwrite the window frame.`)
      return
    }
    const h = op.hyperlink
    if (!h) return
    if (h.display.length > 37 && h.hasSemicolon) {
      this.add('L81', h.displayFrom + 37, op.to, `Hyperlink text is ${h.display.length} characters; more than 37 overwrite the window frame.`)
    }
    if (!h.hasSemicolon) this.add('L86', op.from, op.to, 'Without ";" the window shows the whole line, "!" and label included.')
    if (h.file) {
      this.add('L87', h.linkFrom, h.linkTo, `!${show(h.rawLink)} opens the help file ${show(h.rawLink.slice(1))}${h.rawLink.includes('.') ? '' : '.HLP'} from ZZT.DAT or the disk.`)
      return
    }
    if (h.truncated) {
      const c21 = h.rawLink.charCodeAt(OOP_WORD_MAX)
      const colon = h.rawLink.indexOf(':')
      const exempt = !isLabelContinuation(c21) && c21 !== 0x3a && (colon < 0 || colon < OOP_WORD_MAX)
      if (!exempt) {
        this.add('L83', h.linkFrom + OOP_WORD_MAX, h.linkTo, `The link part is ${h.rawLink.length} characters; ZZT keeps only '${show(h.link)}', which does not reach '${show(h.rawLink)}'.`)
      }
    }
    if (h.link === '') return // `!;text`: a deliberate do-nothing choice.
    if (h.target !== null) {
      if (/[^A-Z0-9_]/.test(h.target)) {
        const lower = /[a-z]/.test(h.target)
        this.add(
          'L82',
          h.linkFrom,
          h.linkFrom + h.target.length,
          lower
            ? `Hyperlink targets are case-sensitive: write ${h.target.toUpperCase()} in upper case, otherwise this link does nothing.`
            : `The hyperlink target '${show(h.target)}' contains characters no object name can have, so this link does nothing.`,
        )
        return
      }
      this.targetedLinkRules(op, h.target, h.label)
      return
    }
    if (h.label !== 'RESTART' && upCaseString(h.label) === 'RESTART' && findLabel(this.code, h.label) < 0) {
      this.add('L82', h.linkFrom, h.linkTo, `In hyperlinks RESTART must be upper case: '${h.label}' looks for a label :restart, which does not exist.`)
      return
    }
    this.sendResolutionRules(h.label, h.linkFrom, h.linkTo, 'hyperlink')
  }

  /**
   * L80. A window line overwrites the frame after 42 characters (03 §13.3).
   * A line that is certainly the only line of its turn goes to the message
   * bar instead (OOP.PAS:850-851, messageBarLines). It was stored as a
   * string[50] window line first (TextWindowAppend, TXTWIND.PAS:212), so only
   * the characters after 50 are lost, and the bar has room for all 50 (03 §13.6).
   */
  private lineWidthRule(op: OopTextOp): void {
    const len = op.text.length
    if (this.messageBarLines().has(op)) {
      if (len > 50) this.add('L80', op.from + 50, op.to, `This text line is ${len} characters. It is the only line shown this turn, so it appears in the message bar, and everything after 50 is cut off.`)
      return
    }
    if (len > 50) this.add('L80', op.from + 42, op.to, `This text line is ${len} characters: characters after 42 overwrite the window frame, and everything after 50 is cut off.`)
    else if (len > 42) this.add('L80', op.from + 42, op.to, `This text line is ${len} characters: characters after 42 overwrite the window frame.`)
  }

  private targetedLinkRules(op: OopTextOp, target: string, label: ByteString): void {
    const h = op.hyperlink
    if (!h || !this.programs || this.executor === undefined) return
    if (!SPECIAL_TARGETS.has(target) && statsNamed(this.programs, target).length === 0) {
      this.add(
        'L64',
        h.linkFrom,
        h.linkFrom + target.length,
        target === '' ? 'No object on this board has an empty name, so this hyperlink does nothing.' : `No object on this board is named ${target}, so this hyperlink does nothing.`,
      )
      return
    }
    const outcome = this.targetedSendOutcome(h.link)
    if (outcome === 'noRecipient') {
      // Only OTHERS can visit nobody (OopIterateStat starts at stat 1 and skips the executor, OOP.PAS:222, 228-236).
      this.add('L84', h.linkFrom, h.linkTo, `'${target}:' reaches no stat: this is the only stat on the board besides the player, so this hyperlink does nothing.`)
    } else if (outcome === 'noLabel') {
      this.add('L84', h.linkFrom + target.length + 1, h.linkTo, `No object reached by '${target}:' has a label :${show(label)}, so this hyperlink does nothing.`)
    }
  }

  /**
   * Whether a targeted send (`target:label`, B context) can land on a label at
   * run time (L65, L84). A stat whose program opens with `#bind <name>` holds
   * the bound code's labels (resolveSendAfterBinds, OOP.PAS:791-799). A label a
   * reached object holds only zapped counts when some program on the board
   * restores it for that object, like the executor's own labels (03 §16.3).
   * 'noRecipient' when the target visits no stat at all (OTHERS from the only
   * stat besides the player): L84 reports it, L65 does not.
   */
  private targetedSendOutcome(word: ByteString): 'lands' | 'noLabel' | 'noRecipient' {
    const programs = this.programs
    const executor = this.executor
    if (!programs || executor === undefined) return 'lands'
    const r = resolveSendAfterBinds(programs, executor, word)
    if (r.recipients.length > 0) return 'lands'
    if (r.visited.length === 0) return 'noRecipient'
    return resolveSend(programs, executor, word, true).recipients.some((z) => this.restoredFor(programs, z)) ? 'lands' : 'noLabel'
  }

  /**
   * Whether some program on the board can #restore the zapped label at `z`
   * (OOP.PAS:712-724, 03 §10.7): a restore whose word reaches that line, with a
   * target that reaches the holder (ALL; OTHERS from another stat; the
   * holder's name), or the holder's own code restoring itself (no target, SELF).
   */
  private restoredFor(programs: readonly BoardProgram[], z: SendRecipient): boolean {
    const holder = programs[z.statIndex]
    if (!holder) return false
    return programs.some((p) => {
      if (p.statIndex === 0 || p.code === '') return false
      const sameCode = p.owner === holder.owner
      return p.program.messages.some((m) => {
        if (m.kind !== 'restore' || m.label === 'RESTART') return false
        const t = m.target
        const reaches =
          t === 'ALL' ||
          (t === 'OTHERS' && p.statIndex !== z.statIndex) ||
          (t !== null && !SPECIAL_TARGETS.has(t) && t === holder.name) ||
          (sameCode && (t === null || t === 'SELF'))
        return reaches && findLabel(holder.code, m.label, true) === z.position
      })
    })
  }

  /** L16 / L65 / L84 / L85 for a send to this object's own label. */
  private sendResolutionRules(label: ByteString, from: number, to: number, kind: 'send' | 'hyperlink'): void {
    if (label === 'RESTART') return
    const pos = findLabel(this.code, label)
    if (pos < 0) {
      const zapped = findLabel(this.code, label, true) >= 0
      // 03 §16.3: a label that exists only zapped, in a program that #restores it, is not flagged.
      if (zapped && this.restoredLater(label)) return
      if (kind === 'hyperlink') {
        const first = readWord(label, 0)
        const looseMatch =
          (label.startsWith(' ') || /[^A-Za-z0-9_:]/.test(label)) &&
          first.word !== '' &&
          this.program.labels.some((l) => l.name === readWord(label, 0).word)
        if (looseMatch) {
          this.add('L85', from, to, `Hyperlink labels are matched literally: '${show(label)}' does not reach :${first.word.toLowerCase()}.`)
          return
        }
        this.add('L84', from, to, zapped ? `:${show(label)} only exists zapped ('${show(label)}); this link works only after a #restore.` : `This object has no label :${show(label)}, so choosing this link does nothing.`)
        return
      }
      this.add(
        'L65',
        from,
        to,
        label === ''
          ? 'An empty send word reaches the first label that does not start with a letter, and this object has none: nothing happens.'
          : zapped
            ? `:${label.toLowerCase()} only exists zapped ('${label.toLowerCase()}); this send does nothing until it is restored.`
            : `This object has no label :${label.toLowerCase()}, so the send does nothing${this.hasBind ? ' (unless #bind changes the code first)' : ''}.`,
      )
      return
    }
    this.shadowRule(label, pos, from, to)
  }

  /** Whether some #restore (this program's, or one targeting it) restores the zapped line `label` reaches. */
  private restoredLater(label: ByteString): boolean {
    const pos = findLabel(this.code, label, true)
    return pos >= 0 && this.restoreLabels.some((l) => l !== 'RESTART' && findLabel(this.code, l, true) === pos)
  }

  /** L16: the first label a send reaches is not the one literally named like the word. */
  private shadowRule(label: ByteString, pos: number, from: number, to: number): void {
    if (label === '') return
    const first = this.program.labels.find((l) => l.crPos === pos)
    if (!first || literalMatch(first.text, label)) return
    const literal = this.program.labels.find((l) => l.crPos > pos && literalMatch(l.text, label))
    if (!literal) return
    this.add('L16', from, to, `This reaches :${show(first.text)} on line ${first.line + 1} first, not :${show(literal.text)} on line ${literal.line + 1}.`)
  }

  // -- command rules ------------------------------------------------------------

  commandRules(op: OopCommandOp, prev: OopOp | undefined): void {
    const isElse = op.guard !== undefined && prev === op.guard
    switch (op.command) {
      case 'GO':
        this.directionRules(op, op.direction, 'go')
        if (op.direction?.valid && op.direction.zero === 'always') {
          this.add('L50', op.direction.from, op.direction.to, '#go with a (0,0) direction never moves: the object waits on this line forever (until a label is sent to it).')
        } else if (op.direction?.valid && op.direction.zero === 'flow') {
          this.add('L50', op.direction.from, op.direction.to, '#go flow freezes the object on this line whenever it is not walking.', { severity: 'style' })
        }
        if (this.kind === 'scroll') this.scrollMove(op.from, op.to, '#go moves the scroll')
        break
      case 'TRY':
        this.directionRules(op, op.direction, 'try')
        if (op.direction?.valid && op.direction.zero === 'always') this.add('L51', op.direction.from, op.direction.to, '#try with a (0,0) direction always fails, so the rest of the line always runs.')
        if (this.kind === 'scroll') this.scrollMove(op.from, op.to, '#try can move the scroll')
        break
      case 'WALK':
        this.directionRules(op, op.direction, 'walk')
        if (this.kind === 'scroll') this.add('L96', op.from, op.to, '#walk has no effect on a scroll: it runs once and is removed.')
        break
      case 'SHOOT':
      case 'THROWSTAR':
        this.directionRules(op, op.direction, op.command.toLowerCase())
        if (op.direction?.valid && op.direction.zero === 'always') {
          this.add('L51', op.direction.from, op.direction.to, `#${op.command.toLowerCase()} with a (0,0) direction fires nothing but still ends the turn.`)
        }
        if (this.kind === 'scroll') this.add('L96', op.from, op.to, `#${op.command.toLowerCase()} ends the turn, which stops the scroll here: the rest of it never runs.`)
        break
      case 'PUT':
        this.directionRules(op, op.direction, 'put')
        if (op.direction?.valid && op.direction.zero === 'always') {
          this.add('L32', op.direction.from, op.direction.to, '#put with a (0,0) direction: ERR: Bad #PUT.')
        } else if (op.direction?.valid) {
          const k = op.kinds?.[0]
          if (k) this.placedKindRules(k, 'put')
        }
        break
      case 'BECOME': {
        const k = op.kinds?.[0]
        if (k) this.placedKindRules(k, 'become')
        if (this.kind === 'scroll') {
          const statful = k && k.elementId !== null && getElement(k.elementId).cycle >= 0
          this.add('L95', op.from, op.to, statful ? '#become in a scroll: the new stat is created and immediately removed again, so it has no lasting effect.' : '#become in a scroll makes ZZT remove a stat that is no longer there (crash).')
        }
        break
      }
      case 'CHANGE': {
        const [k1, k2] = op.kinds ?? []
        if (!k1 || !k2) break
        const firstEmpty = k1.element.word === '' && k1.elementId === E.BOARD_EDGE
        this.matchKindRules(k1, 'change')
        // OopPlaceTile only recolours when the element is unchanged (OOP.PAS:426-427): no stat is removed
        // or created (AddStat runs only for a different element, OOP.PAS:428-431).
        const recolour = k1.elementId !== null && k2.elementId === k1.elementId
        // A bad first kind halts the line (the second is then read as empty); an empty first kind is reported once.
        if (k1.elementId !== null && !(firstEmpty && k2.element.word === '')) this.placedKindRules(k2, 'change', recolour)
        if (k1.elementId !== null && !recolour) this.changeRemovesStats(k1)
        break
      }
      case 'IF':
        if (op.condition) this.conditionRules(op, op.condition)
        break
      case 'SET':
      case 'CLEAR':
        this.flagCommandRules(op)
        break
      case 'GIVE':
      case 'TAKE':
        this.counterRules(op)
        break
      case 'CHAR': {
        const v = op.value
        if (!v || v.value <= 0 || v.value > 255) {
          const span = v && v.to > v.from ? v : op.word
          this.add('L40', span.from, span.to, !v || v.value < 0 ? '#char needs a number 1..255; without one it is ignored.' : `#char ${v.raw} is outside 1..255 and is ignored.`)
        }
        if (this.kind === 'scroll') this.add('L96', op.from, op.to, '#char has no effect on a scroll.')
        break
      }
      case 'CYCLE': {
        const v = op.value
        if (!v || v.value <= 0) {
          const span = v && v.to > v.from ? v : op.word
          this.add('L41', span.from, span.to, !v || v.value < 0 ? '#cycle needs a number of at least 1; without one it is ignored.' : '#cycle 0 is ignored (an object cannot stop itself this way).')
        } else if (v.value > 32767) {
          this.add('L37', v.from, v.to, `${v.raw} does not fit ZZT's 16-bit numbers; the result is unpredictable.`)
        } else if (v.value > 420) {
          this.add('L42', v.from, v.to, `#cycle ${v.value}: the tick counter wraps at 420, so the object runs at most once every 420 ticks.`)
        }
        if (this.kind === 'scroll') this.add('L96', op.from, op.to, '#cycle has no effect on a scroll.')
        break
      }
      case 'SEND':
        this.sendRules(op, 'send')
        break
      case 'ZAP':
      case 'RESTORE':
        this.zapRestoreRules(op)
        break
      case 'BIND':
        this.bindRules(op)
        break
      case 'LOCK':
        if (this.kind === 'scroll') this.add('L96', op.from, op.to, '#lock has no lasting effect in a scroll.')
        break
      case 'IDLE':
        if (this.kind === 'scroll') this.add('L96', op.from, op.to, '#idle ends the turn, which stops the scroll here: the rest of it never runs.')
        break
      case 'DIE':
        if (this.kind === 'scroll') this.add('L95', op.from, op.to, '#die in a scroll makes ZZT remove a stat that is no longer there (crash).')
        break
      case 'PLAY':
        this.musicRules(op)
        break
      case null:
        this.implicitSendRules(op, isElse)
        break
      default:
        break
    }
    this.trailingRule(op, isElse)
  }

  // -- directions (L31) -----------------------------------------------------------

  private directionRules(op: OopCommandOp, d: OopDirection | undefined, cmd: string): void {
    if (!d || d.valid) return
    const bad = d.badWord
    const span = bad ? this.wordSpan(bad, { from: op.word.from, to: op.word.to }) : { from: op.word.from, to: op.word.to }
    const afterModifier = d.words.length > 1 ? ` after ${d.words[d.words.length - 2]?.word.toLowerCase() ?? ''}` : ''
    const what = !bad || bad.word === '' ? `missing direction${afterModifier}` : `'${bad.raw}' is not a direction${afterModifier}`
    this.add('L31', span.from, span.to, `#${cmd}: ${what} (ERR: Bad direction${cmd === 'go' ? ', repeated every tick' : ''}).`)
  }

  // -- kinds (L33, L34, L52-L56) -------------------------------------------------

  private unknownKind(k: OopKind, cmd: string): boolean {
    if (k.elementId !== null) return false
    const w = k.element
    const span = this.wordSpan(w, { from: k.from, to: k.to })
    const err = cmd === 'any' ? 'Bad object kind' : `Bad #${cmd.toUpperCase()}`
    let hint = ''
    if (w.word !== '' && k.colour === undefined && /[_:]/.test(w.raw) && ELEMENT_WORDS.has(oopStringToWord(w.raw))) {
      hint = ` Write it without "_" or ":": ${oopStringToWord(w.raw).toLowerCase()}.`
    } else if (k.colour !== undefined && w.word !== '' && !ELEMENT_WORDS.has(w.word)) {
      hint = ' After a colour word the next word must be an element.'
    }
    this.add('L33', span.from, span.to, `'${show(w.raw)}' is not an element name (ERR: ${err}).${hint}`)
    return true
  }

  private emptyKind(k: OopKind, cmd: string): boolean {
    if (k.element.word !== '' || k.elementId !== E.BOARD_EDGE) return false
    const span = k.colour ? { from: k.colour.word.from, to: k.colour.word.to } : this.wordSpan(k.element, { from: k.from, to: k.to })
    this.add('L34', span.from, span.to, `#${cmd} with no element word means element 1, the board edge (an invisible wall).`)
    return true
  }

  /**
   * Kinds that are placed: #put, #become, the second kind of #change.
   * `recolourOnly`: a #change to the element it matches, which only recolours
   * (no new stat, so no L54).
   */
  private placedKindRules(k: OopKind, cmd: 'put' | 'become' | 'change', recolourOnly = false): void {
    if (this.unknownKind(k, cmd) || this.emptyKind(k, cmd)) return
    const id = k.elementId as number
    if (k.colour && isFixedColour(id)) {
      this.add('L53', k.colour.word.from, k.colour.word.to, `${k.element.word.toLowerCase()} always has its own colour; '${k.colour.word.raw}' is ignored.`)
    }
    if (cmd === 'become' && id === E.OBJECT) {
      this.add('L55', k.from, k.to, '#become object creates an object with no code and character 0: this program is lost.')
      return
    }
    const note = recolourOnly ? undefined : SURPRISING_STATS.get(id)
    if (note) this.add('L54', k.element.from, k.element.to, `#${cmd} ${k.element.word.toLowerCase()} ${note}.`)
  }

  /** Kinds that are matched: #if any, the first kind of #change. */
  private matchKindRules(k: OopKind, cmd: 'any' | 'change'): void {
    if (this.unknownKind(k, cmd) || this.emptyKind(k, cmd === 'any' ? 'if any' : cmd)) return
    const id = k.elementId as number
    if (k.colour && isFixedColour(id)) {
      this.add('L52', k.from, k.to, `${k.element.word.toLowerCase()} has a fixed colour, so '${k.colour.word.raw} ${k.element.raw}' never matches anything.`)
    }
  }

  /** L56: #change can remove this object or a lower-index stat. */
  private changeRemovesStats(k1: OopKind): void {
    const id = k1.elementId as number
    if (getElement(id).cycle < 0) return
    if (id === E.OBJECT) {
      this.add('L56', k1.from, k1.to, '#change object can replace this object itself (or another object with a lower stat index): the rest of the turn then runs another stat\'s code.')
      return
    }
    const board = contextBoard(this.ctx)
    if (!board || this.executor === undefined) return
    for (let i = 1; i <= this.executor; i++) {
      const s = board.stats[i]
      if (!s) continue
      const t = tileIndex(s.x, s.y)
      if (t < 0 || board.elements[t] !== id) continue
      if (k1.colour && oopTileMatchColor(id, board.colors[t] ?? 0) !== k1.colour.value) continue
      this.add('L56', k1.from, k1.to, `#change ${k1.element.word.toLowerCase()} removes stat ${i}${i === this.executor ? ' (this object)' : ', which has a lower index than this object'}: the stat list shifts and the rest of the turn may run another stat's code.`)
      return
    }
  }

  // -- conditions (L31, L33, L43-L47, L51, L52) ------------------------------------

  private conditionRules(op: OopCommandOp, c: OopCondition): void {
    switch (c.type) {
      case 'not':
        if (c.inner) this.conditionRules(op, c.inner)
        return
      case 'blocked':
        if (c.direction && !c.direction.valid) this.directionRules(op, c.direction, 'if blocked')
        else if (c.direction?.zero === 'always') this.add('L51', c.word.from, c.direction.to, '#if blocked with a (0,0) direction tests this object\'s own tile, so it is always true.')
        return
      case 'any':
        if (c.kind) {
          this.matchKindRules(c.kind, 'any')
          if (c.kind.elementId === E.PLAYER && !c.kind.colour) this.add('L51', c.word.from, c.kind.to, '#if any player is always true (the player is always on the board).')
        }
        return
      case 'flag':
        this.flagRules(c.word, 'test')
        return
      default:
        return
    }
  }

  private flagRules(w: WordRead, use: 'set' | 'clear' | 'test'): void {
    const cmd = use === 'test' ? 'if' : use
    if (w.word === '') {
      const span = this.wordSpan(w, { from: w.from, to: w.from })
      this.add(
        'L43',
        span.from,
        span.to,
        use === 'test'
          ? '#if with no flag name tests the empty flag, which is true whenever fewer than 10 flags are set.'
          : `#${cmd} with no flag name (it must start with a letter or "_") does not do what was meant.`,
      )
      return
    }
    if (w.truncated) this.add('L44', w.from + OOP_WORD_MAX, w.to, `Flag names are cut at 20 characters: this is the flag ${w.word}.`)
    if (use !== 'test' && CONDITION_WORDS.has(w.word)) {
      this.add('L45', w.from, w.to, `#if reads ${w.word.toLowerCase()} as a condition, so this flag can be ${use === 'set' ? 'set' : 'cleared'} but never tested.`)
      return
    }
    const setSomewhere = this.flagIndex ? flagIsSetSomewhere(this.flagIndex, w.word) : this.program.flags.some((f) => f.use === 'set' && f.flag === w.word)
    if (use === 'test') {
      const meant = CONDITION_NEAR_MISSES.get(w.word)
      if (meant && !setSomewhere) {
        this.add('L46', w.from, w.to, `${w.word.toLowerCase()} is not a condition, so this tests a flag named ${w.word}. Did you mean ${meant.toLowerCase()}?`)
        return
      }
    }
    if (use !== 'set' && this.flagIndex && !setSomewhere) {
      this.add('L47', w.from, w.to, use === 'test' ? `No #set anywhere in the world sets the flag ${w.word}, so this is always false.` : `No #set anywhere in the world sets the flag ${w.word}.`)
    }
  }

  private flagCommandRules(op: OopCommandOp): void {
    if (!op.arg) return
    this.flagRules(op.arg, op.command === 'SET' ? 'set' : 'clear')
    if (op.command === 'SET' && this.flagIndex) {
      const firstSet = this.program.ops.find((o) => o.type === 'command' && o.command === 'SET')
      if (firstSet === op) {
        const names = settableFlags(this.flagIndex)
        if (names.length > 10) {
          this.add('L48', op.arg.from, op.arg.to, `The world sets ${names.length} different flags, but only 10 can be set at once; an 11th overwrites the 10th slot.`)
        }
      }
    }
  }

  // -- counters (L35-L37, L39) ---------------------------------------------------

  private counterRules(op: OopCommandOp): void {
    const counter = op.arg
    if (!counter) return
    const cmd = (op.command ?? '').toLowerCase()
    if (op.value === undefined) {
      const span = this.wordSpan(counter, { from: op.word.from, to: op.word.to })
      this.add('L35', span.from, span.to, counter.word === '' ? `#${cmd} needs a counter: health, ammo, gems, torches, score or time.` : `'${show(counter.raw)}' is not a counter (health, ammo, gems, torches, score, time), so #${cmd} does nothing.`)
      return
    }
    const v = op.value
    if (v.value <= 0) {
      const span = v.to > v.from ? v : this.wordSpan(readWord(this.code, v.from), { from: counter.from, to: counter.to })
      const next = charAt(this.code, v.from)
      this.add('L36', span.from, span.to, v.value === 0 ? `#${cmd} ${counter.word.toLowerCase()} 0 does nothing.` : next === 0x2d ? `#${cmd} amounts have no sign; '-' makes the amount missing and nothing happens.` : `#${cmd} ${counter.word.toLowerCase()} needs a positive amount; without one nothing happens.`)
      return
    }
    if (v.value > 32767) this.add('L37', v.from, v.to, `${v.raw} does not fit ZZT's 16-bit counters; the result is unpredictable.`)
    if (counter.word === 'TIME') {
      this.add('L39', counter.from, counter.to, op.command === 'GIVE' ? '#give time adds elapsed seconds: the player gets LESS time.' : '#take time removes elapsed seconds: the player gets MORE time (and it fails if fewer seconds have passed).')
    }
  }

  // -- sends (L16, L30, L38, L49, L64-L66) -----------------------------------------

  private longTokenRule(raw: ByteString, from: number, to: number): void {
    if (raw.length <= OOP_WORD_MAX) return
    const colon = raw.indexOf(':')
    const c21 = raw.charCodeAt(OOP_WORD_MAX)
    if (isDigit(c21) && (colon < 0 || colon < OOP_WORD_MAX)) return // the truncated word still matches the label
    const kept = raw.slice(0, OOP_WORD_MAX)
    const why = colon >= OOP_WORD_MAX ? ' The ":" is cut off too, so the target is lost.' : ''
    this.add('L66', from + OOP_WORD_MAX, to, `ZZT reads only the first 20 characters: '${kept.toLowerCase()}'.${why}`)
  }

  private targetRules(target: string, label: ByteString, word: ByteString, from: number, kind: OopMessage['kind']): void {
    if (!this.programs || this.executor === undefined) return
    if (!SPECIAL_TARGETS.has(target) && statsNamed(this.programs, target).length === 0) {
      this.add('L64', from, from + target.length, target === '' ? 'No object on this board has an empty name, so this does nothing.' : `No object on this board is named ${target}, so this does nothing.`)
      return
    }
    if (kind !== 'send' && kind !== 'jump') return
    if (label === 'RESTART') return
    if (this.targetedSendOutcome(word) === 'noLabel') {
      this.add('L65', from + target.length + 1, from + word.length, `No object reached by '${target.toLowerCase()}:' has a label :${show(label.toLowerCase())}, so the send does nothing.`)
    }
  }

  private sendRules(op: OopCommandOp, kind: 'send'): void {
    const a = op.arg
    if (!a || !op.send) return
    this.longTokenRule(a.raw, a.from, a.to)
    const { target, label } = op.send
    if (target === null || target === 'SELF') {
      const from = target === null ? a.from : a.from + target.length + 1
      this.sendResolutionRules(label, from, Math.min(a.to, from + label.length), kind)
      return
    }
    this.targetRules(target, label, a.word, a.from, kind)
  }

  private implicitSendRules(op: OopCommandOp, isElse: boolean): void {
    if (!op.send) return
    const w = op.word
    if (w.raw.includes(':')) this.longTokenRule(w.raw, w.from, w.to)
    const { target, label } = op.send
    if (target !== null) {
      if (target === 'SELF') this.sendResolutionRules(label, w.from + target.length + 1, w.to, 'send')
      else this.targetRules(target, label, w.word, w.from, 'jump')
      return
    }
    const guard = op.guard
    const tryDirection = isElse && guard?.command === 'TRY' && (DIRECTION_WORDS.has(w.word) || DIRECTION_MODIFIERS.has(w.word))
    const prose = isElse && op.trailing !== undefined
    if (findLabel(this.code, label) >= 0) {
      this.shadowRule(label, findLabel(this.code, label), w.from, w.to)
      if (tryDirection) this.add('L49', w.from, w.to, `After #try <dir> a second direction is a command: '${w.raw}' jumps to the label :${label.toLowerCase()}. Write /${w.raw.toLowerCase()} or go ${w.raw.toLowerCase()} to move.`)
      else if (prose) this.add('L38', w.from, op.trailing?.to ?? w.to, 'This looks like text, but it runs as a command (a jump to a label) when the guard fires. Put text on its own line.')
      return
    }
    const zapped = findLabel(this.code, label, true) >= 0
    if (zapped && this.restoredLater(label)) return // 03 §16.3
    const warn = this.hasBind || zapped
    let message = `ERR: Bad command ${w.word}: '${w.raw}' is not a command and this object has no label :${label.toLowerCase()}.`
    if (zapped) message = `:${label.toLowerCase()} only exists zapped ('${label.toLowerCase()}): until it is restored this is ERR: Bad command ${w.word}.`
    else if (this.hasBind) message += ' (This object uses #bind, so its code may change.)'
    if (tryDirection) message += ` After #try <dir> the next word is a command: write /${w.raw.toLowerCase()} or go ${w.raw.toLowerCase()} to move.`
    else if (prose) message += ' This looks like text: put text on its own line.'
    this.add('L30', w.from, w.to, message, warn ? { severity: 'warning' } : {})
  }

  // -- zap / restore (L57-L60, L64, L66) ---------------------------------------------

  private zapRestoreRules(op: OopCommandOp): void {
    const a = op.arg
    if (!a || !op.send) return
    const cmd = op.command === 'ZAP' ? 'zap' : 'restore'
    this.longTokenRule(a.raw, a.from, a.to)
    const { target, label } = op.send
    if (label === 'RESTART') {
      this.add('L57', a.from, a.to, `#${cmd} restart overwrites the second byte of the program${target === 'ALL' || target === 'OTHERS' ? ', also through nil pointers for objects without code' : ''}.`)
      return
    }
    if (target !== null && !SPECIAL_TARGETS.has(target)) {
      this.namedZapRule(cmd, target, label, a.from)
      this.targetRules(target, label, a.word, a.from, cmd)
      return
    }
    if (op.command === 'RESTORE' && target !== null) {
      this.add('L59', a.from, a.to, `#restore ${target.toLowerCase()}:… restores only the first zapped copy of :${label.toLowerCase()} in each object.`)
    }
    if (op.command === 'RESTORE' && target === null) this.restoreCopiesRule(label, a.from)
  }

  /**
   * L58 (B): the `#zap name:label` / `#restore name:label` engine bug, only
   * where it changes what happens (namedZapRecipients, OOP.PAS:217-301,
   * 702-724). After the first match OopWord holds that object's name, so the
   * loop's next OopFindLabel has no target and only searches this object, and
   * only while the match's index is lower than this object's. Only objects
   * with the name that hold the label count (OopFindLabel skips the others,
   * `goto FindNextStat`, OOP.PAS:284-295); either form counts, since #zap and
   * #restore toggle it at run time. Observable when (a) two or more of them
   * have their own code (stats bound to one program share it, so zapping the
   * first zaps it for all of them): only the first one is affected; (b) one of
   * them comes before this object and this object has a label named after the
   * target (':' for #zap, "'" for #restore), which is then hit too; or (c) for
   * #restore, one of them has an exact 'name line, which the inner loop
   * (OOP.PAS:723) restores too. No object with the name is L64's case.
   */
  private namedZapRule(cmd: 'zap' | 'restore', target: string, label: ByteString, from: number): void {
    const programs = this.programs
    const executor = this.executor
    if (!programs || executor === undefined) return
    // A stat whose program opens with #bind runs the bound code, and answers to its @name, from its first tick
    // (openingBindTarget, OOP.PAS:791-799); OopIterateStat reads the name from that code (OOP.PAS:243-251).
    const runtime = (i: number): BoardProgram | undefined => programs[openingBindTarget(programs, i)] ?? programs[i]
    const named: number[] = []
    for (let i = 1; i < programs.length; i++) {
      const p = runtime(i)
      if (p && p.code.length > 0 && p.name === target) named.push(i)
    }
    if (named.length === 0) return
    const restore = cmd === 'restore'
    const t = target.toLowerCase()
    const holders = named.filter((i) => {
      const code = runtime(i)?.code ?? ''
      return findLabel(code, label) >= 0 || findLabel(code, label, true) >= 0
    })
    const owners = new Set(holders.map((i) => runtime(i)?.owner))
    const several = owners.size > 1
    const earlier = holders.filter((i) => i < executor)
    const hitsSelf = earlier.length > 0 && findLabel(this.code, target, restore) >= 0
    const exactName = restore && label !== target && holders.some((i) => findString(runtime(i)?.code ?? '', `${ZAPPED_LABEL_PREFIX}${target}\r`) >= 0)
    if (!several && !hitsSelf && !exactName) return
    const parts = [`#${cmd} ${t}:${show(label.toLowerCase())} affects only the first object named ${target} that has the label`]
    if (several) parts[0] += ` (${named.length} objects have this name: stats ${named.join(', ')})`
    if (hitsSelf) {
      const which = earlier.length === 1 ? `stat ${earlier[0]}` : `one of stats ${earlier.join(', ')}`
      parts.push(`when that is ${which}, which comes before this object, it then also ${restore ? 'restores' : 'zaps'} this object's own ${restore ? "'" : ':'}${t} label`)
    }
    if (exactName) parts.push(`it also restores an exact '${t} line in that object`)
    this.add('L58', from, from + target.length, `${parts.join('; ')} (engine bug).`)
  }

  /** L60: exact 'label copies after the first that #restore skips because the next line starts with a letter or '_'. */
  private restoreCopiesRule(label: ByteString, from: number): void {
    const firstPos = findLabel(this.code, label, true)
    if (firstPos < 0) return
    for (const c of this.program.comments) {
      if (c.crPos <= firstPos || upCaseString(c.text) !== label) continue
      const next = charAt(this.code, c.to + 1)
      if (c.to < this.code.length && isLabelContinuation(next)) {
        this.add('L60', c.from, c.to, `#restore ${label.toLowerCase()} (line ${(lineAt(this.program, from)?.index ?? 0) + 1}) will not restore this copy, because the next line starts with a letter or "_".`)
      }
    }
  }

  // -- bind (L61-L63) ------------------------------------------------------------------

  private bindRules(op: OopCommandOp): void {
    const a = op.arg
    if (!a) return
    if (this.kind === 'scroll') this.add('L96', op.from, op.to, '#bind has no lasting effect in a scroll.')
    if (a.word === 'SELF' || a.word === 'ALL' || a.word === 'OTHERS') {
      const detail =
        a.word === 'SELF' ? 'binds this object to its own code after freeing it' : `binds to stat ${a.word === 'ALL' ? '1' : '1 (or 2)'}, whatever it is, after freeing this object's code`
      this.add('L61', a.from, a.to, `#bind ${a.word.toLowerCase()} ${detail}.`)
      return
    }
    if (!this.programs || this.executor === undefined) return
    const target = bindTarget(this.programs, this.executor, a.word)
    const span = this.wordSpan(a, { from: op.word.from, to: op.word.to })
    if (target < 0) {
      this.add('L62', span.from, span.to, a.word === '' ? '#bind needs an object name, and no object here has an empty name: it never does anything.' : `No object on this board is named ${a.word}, so this #bind never does anything.`)
      return
    }
    if (target === this.executor) {
      this.add('L61', span.from, span.to, `This object is the first one named ${a.word}, so #bind ${a.word.toLowerCase()} binds it to its own freed code.`)
      return
    }
    const self = this.programs[this.executor]
    const shared = self !== undefined && (self.owner !== this.executor || this.programs.some((p) => p.statIndex !== this.executor && p.owner === this.executor))
    if (shared) this.add('L63', op.from, op.to, "This object's code is shared with other objects; #bind frees it while they still use it.")
  }

  // -- music (L100-L105) -----------------------------------------------------------------

  private musicRules(op: OopCommandOp): void {
    const m = op.music
    if (!m) return
    const at = (p: number): number => m.from + p
    const notes = m.scan.notes
    const zero = notes.find((n) => n.durationByte === 0)
    if (zero) this.add('L100', at(zero.from), at(zero.to), 'This note has duration 0 (t3, s3, …), which plays for 256 ticks, about 14 seconds.')
    const long = notes.find((n) => n.duration > 255)
    if (long) this.add('L101', at(long.from), at(long.to), `This note's duration is ${long.duration}; durations are one byte, so it wraps to ${long.durationByte === 0 ? 256 : long.durationByte} ticks.`)
    if (notes.length > SOUND_MAX_NOTES) {
      const n = notes[SOUND_MAX_NOTES]
      this.add('L102', n ? at(n.from) : m.from, m.to, `This line has ${notes.length} notes; the sound buffer holds 127, so the rest is lost.`)
    }
    const silent = notes.find((n) => n.kind === 'note' && (n.tone === -1 || n.tone === 12))
    if (silent) {
      // '+' and '-' change the octave for every following note (SoundParse), so the replacement must switch back.
      const sharp = silent.tone === 12
      const atLimit = sharp ? silent.octave === 6 : silent.octave === 1
      const fix = atLimit
        ? ` There is no ${sharp ? 'higher' : 'lower'} octave to move it to.`
        : sharp
          ? ' For the C one octave up, write +c and then - to come back to this octave.'
          : ' For the B one octave down, write -b and then + to come back to this octave.'
      this.add('L104', at(silent.from), at(silent.to), `${m.text.slice(silent.from, silent.to).toUpperCase()} uses an unfilled frequency slot and is most likely silent.${fix}`)
    }
    for (const e of m.scan.events) {
      if (e.kind === 'octaveClamped') {
        this.add('L105', at(e.from), at(e.to), `${m.text[e.from]} has no effect: the octave is already ${m.text[e.from] === '+' ? 6 : 1}.`)
      } else if (e.kind === 'triplet' && !this.isTripletContext(m.text, e.from)) {
        this.add('L105', at(e.from), at(e.to), '3 is the triplet modifier (duration / 3), never a drum or an octave.')
      }
      // Ignored characters are not reported: they are a common separator idiom (03 §16.3).
    }
  }

  /** Whether a '3' directly follows a duration letter, '.' or another '3' (a deliberate triplet). */
  private isTripletContext(text: ByteString, pos: number): boolean {
    let p = pos - 1
    while (p >= 0 && text.charCodeAt(p) === 0x20) p--
    if (p < 0) return false
    const c = String.fromCharCode(upCase(text.charCodeAt(p)))
    return 'TSIQHW.3'.includes(c)
  }

  // -- trailing words (L90) ------------------------------------------------------------

  private trailingRule(op: OopCommandOp, isElse: boolean): void {
    const t = op.trailing
    if (!t || op.failed) return
    if (op.command === 'GIVE' || op.command === 'TAKE' || op.command === 'TRY' || op.command === 'IF' || op.command === 'PLAY') return
    if (op.command === null && isElse) return // reported as L38/L30 with a prose hint
    if (this.code.charCodeAt(t.from) === 0x27) return // a trailing 'comment is harmless
    const what = op.command === null ? `#${op.word.word.toLowerCase()}` : `#${op.command.toLowerCase()}`
    this.add('L90', t.from, t.to, `ZZT ignores the rest of the line after ${what}: '${show(this.code.slice(t.from, t.to))}' is never shown or run.`)
  }

  // -- flow rules (L69, L70, L88, L89, L91, L92, L103) -------------------------------

  private flowRules(): void {
    const { steps, final } = this.flow()
    this.unreachableRule(final)
    this.segmentRules(steps)
    steps.forEach((st, k) => {
      if (st.kind !== 'op' || st.op.type !== 'command') return
      if (st.op.command === 'LOCK') this.lockRule(steps, k, st.op)
      if (st.op.command === 'ENDGAME') this.endgameRule(steps, k, st.op)
    })
  }

  /** The flow steps and the instructions that never fall through (finalOps), computed once. */
  private flow(): { readonly steps: readonly FlowStep[]; readonly final: ReadonlySet<OopOp> } {
    if (!this.flowCache) {
      const steps = this.flowSteps()
      this.flowCache = { steps, final: this.finalOps(steps) }
    }
    return this.flowCache
  }

  private isRestorable(c: OopLabel): boolean {
    return this.restoreLabels.some((l) => l !== 'RESTART' && labelTextMatches(c.text, l))
  }

  private flowSteps(): FlowStep[] {
    const steps: FlowStep[] = []
    for (const line of this.program.lines) {
      if (line.kind === 'label') steps.push({ kind: 'label', line })
      else if (line.kind === 'comment') {
        const c = this.program.comments.find((x) => x.line === line.index)
        if (c && this.isRestorable(c)) steps.push({ kind: 'label', line })
      } else for (const op of line.ops) steps.push({ kind: 'op', op })
    }
    return steps
  }

  /** Whether the executor itself may receive this send (so execution jumps). */
  private mayJumpSelf(op: OopCommandOp): boolean {
    if (op.command === 'RESTART' || op.command === 'BIND') return true
    if (!op.send || (op.command !== 'SEND' && op.command !== null)) return false
    const t = op.send.target
    return t === null || t === 'SELF' || t === 'ALL' || (this.selfName !== null && t === this.selfName)
  }

  /**
   * The unconditional instructions after which nothing runs until the next
   * entry point (L91): #end, #die, #become, #go with a (0,0) direction, the
   * end of the program, #restart and self-sends that always land (flowEnd).
   *
   * A self-send falls through when no active label matches (OopSend returns
   * false, so SEND leaves lineFinished alone, OOP.PAS:729-732, 487-515,
   * 262-301). So when every label the word reaches can be zapped first, the
   * send is not a dead end: ZZT's counted loop (several copies of :loop, then
   * #zap loop / #send loop, which falls through once all are zapped). Which
   * zaps can run first depends on which other sends are dead ends, so this
   * takes the largest consistent set: it starts with every self-send final,
   * then drops each send that some zap can defeat, counting only zaps outside
   * the code the current set makes unreachable, until nothing changes.
   * Dropping a send can only make code reachable again, which only adds zaps,
   * so this ends. The result is sound: until a send left in the set first
   * falls through, nothing the set makes unreachable has run, so only zaps
   * outside that code can have run, and none of them can defeat the send.
   * Starting with no self-send final instead misses two loops whose only zaps
   * sit in each other's cut-off lines.
   */
  private finalOps(steps: readonly FlowStep[]): Set<OopOp> {
    const final = new Set<OopOp>()
    const sends: Array<{ readonly k: number; readonly op: OopOp; readonly label: ByteString }> = []
    const stepOf = new Map<OopOp, number>()
    steps.forEach((st, k) => {
      if (st.kind !== 'op') return
      const op = st.op
      stepOf.set(op, k)
      const end = flowEnd(op, this.program, this.selfName)
      if (end === null) return
      final.add(op)
      if (end === 'send' && op.type === 'command' && op.send) sends.push({ k, op, label: op.send.label })
    })
    // This program's own zaps that can count (03 L91): not of RESTART, not undone at once (undoneAtOnce).
    const shared = this.codeIsShared()
    const own: Array<{ readonly j: number; readonly label: ByteString }> = []
    for (const m of this.ownZaps) {
      const j = stepOf.get(m.op)
      if (j === undefined || m.label === 'RESTART' || this.undoneAtOnce(steps, j, m, shared)) continue
      own.push({ j, label: m.label })
    }
    // Per active label that no other program's zap can reach: the steps of the own zaps that can (built once).
    // Zaps from other programs whose target reaches this object count unless they sit where their own program never
    // runs (opsNeverRun; ZAP, OOP.PAS:702-710).
    const zapsOf: number[][] = []
    const labelOf: OopLabel[] = []
    for (const l of this.program.labels) {
      if (l.crPos < 0 || this.otherZapLabels.some((z) => z !== 'RESTART' && labelTextMatches(l.text, z))) continue
      labelOf.push(l)
      zapsOf.push(own.filter((z) => labelTextMatches(l.text, z.label)).map((z) => z.j))
    }
    // A send lands while some label it reaches has no own zap that can run before it: each zap is either unreachable
    // or in the send's own tail (the lines up to the next entry point run only after the send fell through, so they
    // cannot be what makes it fall through). Checked lazily, stopping at the first zap that can run.
    const checks = sends.map((s) => {
      let tailEnd = s.k + 1
      while (tailEnd < steps.length && steps[tailEnd]?.kind !== 'label') tailEnd++
      const entries: number[][] = []
      labelOf.forEach((l, i) => {
        if (labelTextMatches(l.text, s.label)) entries.push(zapsOf[i] ?? [])
      })
      return { op: s.op, k: s.k, tailEnd, entries }
    })
    for (let changed = true; changed; ) {
      changed = false
      const dead = deadSteps(steps, final)
      for (const c of checks) {
        if (!final.has(c.op) || c.entries.some((js) => js.every((j) => dead[j] || (j > c.k && j < c.tailEnd)))) continue
        final.delete(c.op)
        changed = true
      }
    }
    return final
  }

  /**
   * Whether the #zap `m` at step `j` is directly followed (only text, blank
   * lines and labels between) by an unconditional #restore of the same word in
   * this object (no target, SELF or ALL), and that #restore must turn back the
   * very line the #zap hit, so the pair changes nothing. The #restore turns
   * back the first zapped line the word matches (OOP.PAS:712-724), so this
   * holds only when no "'" line in the program matches the word and no other
   * zap that reaches this object (own or another program's, other pairs
   * included) matches a label the word matches: then every line the word
   * matches stays active. The #zap itself must zap one line only: no target or
   * SELF, or any target when no other stat runs this code (`shared`, see
   * codeIsShared). On shared code `#zap all:` / `others:` zaps a line for each
   * stat that runs it (the ZAP loop, OOP.PAS:702-710), and one #restore turns
   * back only one of them (plus exact 'word lines).
   */
  private undoneAtOnce(steps: readonly FlowStep[], j: number, m: OopMessage, shared: boolean): boolean {
    const label = m.label
    if (shared && m.target !== null && m.target !== 'SELF') return false
    let restored = false
    for (let i = j + 1; i < steps.length; i++) {
      const st = steps[i]
      if (!st || st.kind === 'label') continue
      const op = st.op
      if (op.type === 'text' || op.type === 'blank') continue
      if (op.type !== 'command' || op.command !== 'RESTORE' || op.conditional || !op.send) return false
      const t = op.send.target
      restored = op.send.label === label && (t === null || t === 'SELF' || t === 'ALL')
      break
    }
    if (!restored) return false
    if (this.program.comments.some((c) => labelTextMatches(c.text, label))) return false
    const lines = this.program.labels.filter((l) => labelTextMatches(l.text, label))
    const others = [...this.otherZapLabels, ...this.ownZaps.filter((o) => o !== m).map((o) => o.label)]
    return !others.some((z) => z !== 'RESTART' && lines.some((l) => labelTextMatches(l.text, z)))
  }

  private endsTurn(op: OopOp): 'always' | 'maybe' | 'never' {
    if (op.type === 'move' || op.type === 'end') return 'always'
    if (op.type !== 'command') return 'never'
    if (op.failed) return 'always'
    switch (op.command) {
      case 'GO':
      case 'SHOOT':
      case 'THROWSTAR':
      case 'IDLE':
      case 'END':
      case 'DIE':
      case 'BECOME':
        return 'always'
      case 'TRY':
        return 'maybe'
      default:
        return 'never'
    }
  }

  /** L91: lines after an instruction that never falls through (`final`, see finalOps), up to the next entry point. */
  private unreachableRule(final: ReadonlySet<OopOp>): void {
    let dead = false
    let run: OopLine[] = []
    const flush = (): void => {
      const first = run[0]
      const last = run[run.length - 1]
      if (first && last) {
        this.add('L91', first.from, last.to, run.length === 1 ? 'This line can never run.' : `These ${run.length} lines can never run.`)
      }
      run = []
    }
    for (const line of this.program.lines) {
      if (line.kind === 'label') {
        flush()
        dead = false
        continue
      }
      if (line.kind === 'comment') {
        const c = this.program.comments.find((x) => x.line === line.index)
        if (c && this.isRestorable(c)) {
          flush()
          dead = false
        }
        continue
      }
      if (dead) {
        if (line.ops.some((op) => op.type !== 'blank')) run.push(line)
        continue
      }
      if (line.ops.some((op) => final.has(op))) dead = true
    }
    flush()
  }

  /** L88, L89, L92, L103: what one turn shows and plays, from every entry point. */
  private segmentRules(steps: readonly FlowStep[]): void {
    const entries = new Set<number>([0])
    steps.forEach((st, k) => {
      if (st.kind === 'label') entries.add(k + 1)
      else if (!st.op.conditional && this.endsTurn(st.op) === 'always') entries.add(k + 1)
    })
    const reported = new Set<string>()
    const once = (key: string, f: () => void): void => {
      if (reported.has(key)) return
      reported.add(key)
      f()
    }
    for (const start of entries) {
      const lines: Array<OopTextOp | OopOp> = []
      let textCount = 0
      let uncertain = false
      let commands = 0
      let music = 0
      for (let j = start; j < steps.length; j++) {
        const st = steps[j]
        if (!st || st.kind !== 'op') continue
        const op = st.op
        if (op.type === 'text') {
          if (op.conditional) uncertain = true
          else {
            lines.push(op)
            textCount++
          }
          continue
        }
        if (op.type === 'blank') {
          if (op.conditional) uncertain = true
          else if (lines.length > 0) lines.push(op)
          continue
        }
        if (op.type === 'end') break
        if (op.type === 'move') {
          if (!op.conditional) break
          uncertain = true
          music = 0
          continue
        }
        commands++
        if (op.music) {
          // SoundQueue(-1, …) (SOUNDS.PAS:60-79): the first line of the turn fills the empty buffer; later
          // lines in the same tick are appended only while remainder + new < 255 bytes (2 per note),
          // otherwise the whole line is dropped and the queue is unchanged. One line holds at most 127 notes.
          const n = Math.min(op.music.scan.notes.length, SOUND_MAX_NOTES)
          if (n > 0) {
            if (music > 0 && music + n > SOUND_MAX_NOTES) {
              const queued = music
              once(`L103:${op.from}`, () =>
                this.add('L103', op.from, op.to, `${queued} notes are already queued this turn and this line adds ${n}: the sound queue holds 127, so ZZT drops this whole #play line. Put a turn-ending wait (e.g. /i) before it.`),
              )
            } else {
              music += n
            }
          }
        }
        const te = this.endsTurn(op)
        if (te === 'always' && !op.conditional) break
        if (te !== 'never') {
          uncertain = true
          music = 0
        }
        if (this.mayJumpSelf(op)) {
          uncertain = true
          if (!op.conditional) break
        }
        if (commands > 32) {
          uncertain = true
          break
        }
      }
      if (lines.length > TEXT_WINDOW_MAX_LINES) {
        const first = lines[0] as OopOp
        once(`L92:${first.from}`, () => this.add('L92', first.from, first.to, `${lines.length} text lines are shown in one turn; a text window holds at most 1024 and ZZT overwrites memory beyond that.`))
      }
      if (uncertain || textCount !== 1) continue
      const first = lines[0]
      if (!first || first.type !== 'text') continue
      if (lines.length === 1 && first.style !== 'plain') {
        once(`L88:${first.from}`, () =>
          this.add('L88', first.from, first.to, `This is the only line shown this turn, so it appears in the message bar as raw text${first.style === 'hyperlink' ? ' and cannot be chosen' : ''}. Add another line (a blank one is enough) to open a window.`),
        )
      } else if (lines.length > 1 && first.style !== 'hyperlink') {
        once(`L89:${first.from}`, () => this.add('L89', first.from, first.to, 'One text line followed by a blank line opens a text window instead of the message bar.'))
      }
    }
  }

  /**
   * L80: the text ops ZZT certainly shows in the message bar. Text lines pile
   * up during a turn; a turn that ends with exactly one line shows it with
   * DisplayMessage instead of a window (OOP.PAS:850-851, 03 §13.1).
   *
   * Turns start at the top (with text pending too when another object can
   * #bind here, boundIntoWithText), at every label (a send from elsewhere or
   * a chosen hyperlink starts with an empty window, OOP.PAS:545-546) and
   * after anything that may end a turn. Unlike segmentRules this takes both
   * ways at each fork (turnMoves): a conditional op runs or is skipped, #try
   * moves or not, and a send that can reach this object lands on any label
   * copy it matches or, unless finalOps proves it always lands, falls through.
   *
   * A text op counts when some turn shows it, no turn reaches it with a line
   * already pending, and nothing that can follow it in its turn adds a line:
   * another text line, a blank line (counted only after the first text line,
   * OOP.PAS:814-816), the blank line a self-jump adds by re-reading the CR
   * before its label (03 §10.1), or other code after a #bind. #restart and
   * RESTART go back to the top and keep the text (OOP.PAS:289-290, 699-701).
   * The 33-command limit (OOP.PAS:823) is left out on purpose: a turn it cuts
   * short shows part of a turn followed here, and the next turn goes on along
   * that same path with less text pending, so any two lines shown together
   * then are also seen together here.
   */
  private messageBarLines(): ReadonlySet<OopOp> {
    if (this.barLines) return this.barLines
    const { steps } = this.flow()
    const n = steps.length
    const { next, adds } = this.turnMoves()
    // Forward: the steps a turn reaches with no line pending (0) and with some (1).
    const seen = [new Uint8Array(n + 1), new Uint8Array(n + 1)] as const
    const todo: number[] = []
    const go = (k: number, pending: 0 | 1): void => {
      if (seen[pending][k]) return
      seen[pending][k] = 1
      todo.push(k * 2 + pending)
    }
    go(0, 0)
    if (this.boundIntoWithText()) go(0, 1)
    steps.forEach((st, k) => {
      if (st.kind === 'label') go(k, 0)
      else if (this.endsTurn(st.op) !== 'never') go(k + 1, 0)
    })
    while (todo.length > 0) {
      const x = todo.pop() as number
      const k = x >> 1
      const pending = (x & 1) as 0 | 1
      const st = steps[k]
      if (st?.kind === 'op' && st.op.type === 'text') {
        if (st.op.conditional) go(k + 1, pending)
        go(k + 1, 1)
        continue
      }
      for (const t of next[k] ?? []) go(t, pending)
    }
    // Backward: the steps from which, with text pending, the same turn can still add a line.
    const more = new Uint8Array(n + 1)
    const from: number[][] = Array.from({ length: n + 1 }, () => [])
    next.forEach((to, k) => {
      for (const t of to) from[t]?.push(k)
    })
    const back: number[] = []
    adds.forEach((a, k) => {
      if (a) {
        more[k] = 1
        back.push(k)
      }
    })
    while (back.length > 0) {
      for (const p of from[back.pop() as number] ?? []) {
        if (more[p]) continue
        more[p] = 1
        back.push(p)
      }
    }
    const out = new Set<OopOp>()
    steps.forEach((st, k) => {
      if (st.kind === 'op' && st.op.type === 'text' && seen[0][k] && !seen[1][k] && !more[k + 1]) out.add(st.op)
    })
    this.barLines = out
    return out
  }

  /**
   * Per flow step, where a turn can go next (`next`; nothing when the turn
   * ends there) and whether the step can add a window line while text is
   * pending (`adds`): a text or blank line, a self-jump that can land (its
   * blank line) or a #bind (other code may go on, and a #bind to this very
   * code starts over at the top).
   */
  private turnMoves(): { readonly next: ReadonlyArray<readonly number[]>; readonly adds: readonly boolean[] } {
    const { steps, final } = this.flow()
    const landings = this.labelLandings(steps)
    const next: number[][] = []
    const adds: boolean[] = []
    steps.forEach((st, k) => {
      if (st.kind === 'label') {
        next.push([k + 1])
        adds.push(false)
        return
      }
      const op = st.op
      let to: number[] = []
      let add = false
      if (op.type === 'text' || op.type === 'blank') {
        to = [k + 1]
        add = true
      } else if (op.type === 'command' && this.endsTurn(op) !== 'always') {
        const label = this.selfSendLabel(op)
        if (op.command === 'RESTART' || label === 'RESTART') to = [0]
        else if (op.command === 'BIND') {
          to = [0, k + 1] // k + 1: no object has that name
          add = true
        } else if (label !== null) {
          to = [...landings(label)]
          add = to.length > 0
          if (!final.has(op)) to.push(k + 1)
        } else to = [k + 1] // also a #try that is blocked: the rest of its line runs
      }
      if (op.conditional && !to.includes(k + 1)) to.push(k + 1) // the guard failed: the rest of the line is skipped
      next.push(to)
      adds.push(add)
    })
    return { next, adds }
  }

  /** The label a send that can reach this object jumps to (any label copy it matches), or null for any other op. */
  private selfSendLabel(op: OopCommandOp): ByteString | null {
    if (!op.send || (op.command !== 'SEND' && op.command !== null)) return null
    const t = op.send.target
    return t === null || t === 'SELF' || t === 'ALL' || (this.selfName !== null && t === this.selfName) ? op.send.label : null
  }

  /** Per send label: the label steps (labels and restorable "'" lines that a send can reach, not on line 1) it can land on. */
  private labelLandings(steps: readonly FlowStep[]): (label: ByteString) => readonly number[] {
    const byLine = new Map<number, OopLabel>()
    for (const l of [...this.program.comments, ...this.program.labels]) byLine.set(l.line, l)
    const sites: Array<{ readonly k: number; readonly text: ByteString }> = []
    steps.forEach((st, k) => {
      if (st.kind !== 'label') return
      const l = byLine.get(st.line.index)
      if (l && l.crPos >= 0) sites.push({ k, text: l.text })
    })
    const cache = new Map<ByteString, readonly number[]>()
    return (label) => {
      let to = cache.get(label)
      if (!to) {
        to = sites.filter((s) => labelTextMatches(s.text, label)).map((s) => s.k)
        cache.set(label, to)
      }
      return to
    }
  }

  /**
   * (B) Whether another object can #bind to this code with text of its own
   * pending: it then runs this code from the top, and that text shares the
   * window (#bind sets position 0 and the turn goes on, OOP.PAS:791-799).
   * Counted for any #bind to this code in an object that has text at all.
   */
  private boundIntoWithText(): boolean {
    const programs = this.programs
    const executor = this.executor
    if (!programs || executor === undefined) return false
    const owner = programs[executor]?.owner
    return programs.some(
      (p) =>
        p.statIndex !== 0 &&
        p.owner !== owner &&
        p.program.ops.some((op) => op.type === 'text') &&
        p.program.ops.some((op) => op.type === 'command' && op.command === 'BIND' && op.arg !== undefined && programs[bindTarget(programs, p.statIndex, op.arg.word)]?.owner === owner),
    )
  }

  /**
   * L69: #lock followed by a halt with no #unlock on the way. #die, #become and
   * #endgame (Health := 0, the game ends: OOP.PAS:695-696) on the path make the
   * lock moot, unless a #give health later in the same turn revives the player
   * (revivedAfter). A lock blocks every send but the object's own (OopSend,
   * OOP.PAS:507-513): the player's touch and shots, the engine's other messages
   * (lockedEngineLabels) and other objects. When it only stops touch and shots
   * from re-triggering it (no other program on the board sends to it and it has
   * no handler for another engine message), it is the deliberate one-shot
   * idiom, so the finding drops to STYLE.
   */
  private lockRule(steps: readonly FlowStep[], k: number, lock: OopCommandOp): void {
    let stop = 'The program ends while the object is still locked'
    for (let j = k + 1; j < steps.length; j++) {
      const st = steps[j]
      if (!st || st.kind !== 'op') continue
      const op = st.op
      if (op.type === 'end') break
      if (op.type === 'text' && op.style === 'hyperlink') return
      if (op.type !== 'command') continue
      if (op.command === 'UNLOCK' || this.mayJumpSelf(op)) return
      if (op.conditional) continue
      if (op.command === 'DIE' || op.command === 'BECOME') return
      if (op.command === 'ENDGAME' && !this.revivedAfter(steps, j)) return
      if (op.command === 'END') {
        stop = `The object stops at #end (line ${op.line + 1}) while still locked`
        break
      }
    }
    const engine = this.lockedEngineLabels()
    if (engine.length === 0 && this.sentToByOthers() === false) {
      this.add('L69', lock.from, lock.to, `${stop}: the player's touch and shots can never trigger it again. No other object on this board sends to it, so this reads as a deliberate one-shot.`, { severity: 'style' })
      return
    }
    const handlers =
      engine.length === 0
        ? ''
        : ` Its ${engine.join(' and ')} handler${engine.length > 1 ? 's' : ''} can never run again either: the engine's messages respect the lock.`
    this.add('L69', lock.from, lock.to, `${stop}: nothing can send it a label again.${handlers}`)
  }

  /**
   * Active labels for the engine messages a lock blocks besides TOUCH and SHOT:
   * ENERGIZE (OopSend(0, 'ALL:ENERGIZE'), ELEMENTS.PAS:723: statId 0 is never
   * the receiver, so the P2 test at OOP.PAS:508 applies), BOMBED (negative
   * statId, ELEMENTS.PAS:1282) and, when the object can walk, THUD (negative
   * statId, ELEMENTS.PAS:944). 03 §10.4, §10.6.
   */
  private lockedEngineLabels(): string[] {
    const out: string[] = []
    for (const name of ['ENERGIZE', 'BOMBED', 'THUD']) {
      if (resolveLabel(this.program, name) === undefined) continue
      if (name === 'THUD' && !this.mayWalk()) continue
      out.push(`:${name.toLowerCase()}`)
    }
    return out
  }

  /** Whether the object can be walking: a #walk whose direction is not always (0,0) (OOP.PAS:631-634), or (B) a step already stored in its stat. */
  private mayWalk(): boolean {
    const stat = contextStat(this.ctx)
    if (stat && (stat.stepX !== 0 || stat.stepY !== 0)) return true
    return this.program.ops.some((op) => op.type === 'command' && op.command === 'WALK' && op.direction?.valid === true && op.direction.zero !== 'always')
  }

  /**
   * Whether a #give health can run after the #endgame at step `k` in the same
   * turn. #endgame only sets Health := 0 (OOP.PAS:695-696); the game ends when
   * the player's tick finds Health <= 0 (ELEMENTS.PAS:1340), so a #give health
   * before that keeps play going.
   */
  private revivedAfter(steps: readonly FlowStep[], k: number): boolean {
    for (let j = k + 1; j < steps.length; j++) {
      const st = steps[j]
      if (!st || st.kind !== 'op') continue
      const op = st.op
      if (op.type === 'command' && op.command === 'GIVE' && op.arg?.word === 'HEALTH' && (op.value?.value ?? 0) > 0) return true
      if (op.type === 'end') return false
      if (!op.conditional && (this.endsTurn(op) === 'always' || (op.type === 'command' && this.mayJumpSelf(op)))) return false
    }
    return false
  }

  /**
   * Whether another stat on the board sends to this object (#send, #name:label,
   * hyperlinks) with a target that reaches it: its name, ALL or OTHERS.
   * A stat whose program opens with #bind sends what the bound code sends
   * (openingBindTarget, OOP.PAS:791-799), plus what its own lines after a label
   * send (a send can reach that label before the bind runs; opsNeverRun).
   * Undefined without board context.
   */
  private sentToByOthers(): boolean | undefined {
    const programs = this.programs
    const executor = this.executor
    if (!programs || executor === undefined) return undefined
    return programs.some((p) => {
      if (p.statIndex === 0 || p.statIndex === executor) return false
      const bound = programs[openingBindTarget(programs, p.statIndex)]
      const dead = opsNeverRun(p.program, bound !== undefined)
      const messages = bound ? [...bound.program.messages, ...p.program.messages.filter((m) => !dead.has(m.op))] : p.program.messages
      return (
        messages.some(
          (m) =>
            (m.kind === 'send' || m.kind === 'jump' || m.kind === 'hyperlink') &&
            (m.target === 'ALL' || m.target === 'OTHERS' || (this.selfName !== null && m.target === this.selfName)),
        )
      )
    })
  }

  /** L70: commands that still run after #endgame in the same turn. */
  private endgameRule(steps: readonly FlowStep[], k: number, endgame: OopCommandOp): void {
    for (let j = k + 1; j < steps.length; j++) {
      const st = steps[j]
      if (!st || st.kind !== 'op') continue
      const op = st.op
      if (op.type === 'end') return
      if (op.type === 'text' || op.type === 'blank') continue
      if (op.type === 'command' && (op.command === 'END' || op.command === 'IDLE')) return
      this.add('L70', endgame.from, endgame.to, `#endgame does not stop the program: the ${op.type === 'move' ? 'move' : `#${op.type === 'command' ? (op.command ?? op.word.word).toLowerCase() : ''}`} on line ${op.line + 1} still runs this turn.`)
      return
    }
  }

  // -- stat rules (L96 labels, L110, L111, L113) ----------------------------------------

  private statRules(): void {
    if (this.kind === 'scroll') {
      for (const l of this.program.labels) {
        if (BUILTIN_LABELS.has(l.name)) {
          this.add('L96', l.from, l.nameTo, `A scroll never runs :${l.name.toLowerCase()}: it only runs from the top when touched.`)
        }
      }
    }
    const board = contextBoard(this.ctx)
    const stat = contextStat(this.ctx)
    // Stat rules annotate the program; a stat without code (a lion, an empty object) has nothing to mark.
    if (!board || !stat || this.code.length === 0) return
    const first = this.program.lines[0]
    const from = 0
    const to = first ? first.to : 0
    const element = (() => {
      const t = tileIndex(stat.x, stat.y)
      return t < 0 ? -1 : (board.elements[t] ?? -1)
    })()
    if (element === E.OBJECT) {
      if (stat.cycle === 0) this.add('L110', from, to, 'This object has Cycle 0, so its program never runs (labels sent to it are never executed).')
      if (stat.p2 !== 0) this.add('L111', from, to, `This object starts locked (P2 = ${stat.p2}): it ignores touch, shot and other objects until it runs #unlock.`)
    }
    // AddStat refuses when StatCount is already MAX_STAT = 150 (GAME.PAS:900): 151 stats including the player.
    if (board.stats.length - 1 >= STAT_LIMIT) {
      this.add('L113', from, to, `This board is full (the player plus 150 stats). #put and #change can create an element that needs a stat only where they removed one first (elsewhere the tile is left empty), and #shoot, #throwstar or a message would write into the last stat instead.`)
    }
  }
}

type FlowStep = { readonly kind: 'label'; readonly line: OopLine } | { readonly kind: 'op'; readonly op: OopOp }

/**
 * How an op ends the flow (L91): 'always' when, run unconditionally, it never
 * goes on to the next instruction (#end, #die, #become, #restart, #go with a
 * (0,0) direction, the end of the program, a self-send of RESTART, and a bare
 * `#label` jump to a label the program has: it lands, or with every copy
 * zapped it is a "Bad command" that stops the object, since the word has no
 * ':' (OopError sets DataPos := -1, OOP.PAS:40-47, 800-807)); 'send' for an
 * unconditional `#send` or a targeted jump (`#self:x`, `#all:x`, `#<own
 * name>:x`) to a label the program has, which lands unless every copy can be
 * zapped first, then falls through (Linter.finalOps); null otherwise.
 */
function flowEnd(op: OopOp, program: Program, selfName: string | null): 'always' | 'send' | null {
  if (op.conditional) return null
  if (op.type === 'end') return 'always'
  if (op.type !== 'command' || op.failed) return null
  const c = op.command
  if (c === 'END' || c === 'DIE' || c === 'BECOME' || c === 'RESTART' || (c === 'GO' && op.direction?.zero === 'always')) return 'always'
  if (!op.send || (c !== 'SEND' && c !== null)) return null
  const t = op.send.target
  if (!(t === null || t === 'SELF' || t === 'ALL' || (selfName !== null && t === selfName))) return null
  if (op.send.label === 'RESTART') return 'always'
  if (resolveLabel(program, op.send.label) === undefined) return null
  return c === null && t === null ? 'always' : 'send'
}

const NEVER_RUN_CACHE = new WeakMap<Program, ReadonlySet<OopOp>>()
const NEVER_RUN_REBOUND_CACHE = new WeakMap<Program, ReadonlySet<OopOp>>()

/**
 * The ops of another program on the board that never run, whatever the board
 * does: those after an instruction that never goes on (flowEnd 'always') with
 * no label and no "'" line before them (any "'" line counts as an entry
 * point, since a #restore may turn it into a label, OOP.PAS:712-724). Its
 * #sends and targeted self-jumps are left out: whether they land depends on
 * zaps from the whole board (a bare jump never goes on, see flowEnd). L91
 * does not count that program's #zaps there. `rebound`: the program opens with
 * a #bind that lands (openingBindTarget), so that opening #bind ends the flow
 * too: from then on the stat runs the bound code
 * (OOP.PAS:791-799). Its own lines after a label still count, since a send
 * may reach that label before the stat's first tick (OopSend sets DataPos,
 * OOP.PAS:507-513) and the #bind then never runs.
 */
function opsNeverRun(program: Program, rebound = false): ReadonlySet<OopOp> {
  const cache = rebound ? NEVER_RUN_REBOUND_CACHE : NEVER_RUN_CACHE
  const cached = cache.get(program)
  if (cached) return cached
  const selfName = program.name?.word ?? null
  const out = new Set<OopOp>()
  let alive = true
  // Only the opening #bind: the first command, before any label. A later #bind may fall through (conditional, or no
  // stat with the name: OOP.PAS:791-799).
  let opening = rebound
  for (const line of program.lines) {
    if (line.kind === 'label' || line.kind === 'comment') {
      if (line.kind === 'label') opening = false
      alive = true
      continue
    }
    for (const op of line.ops) {
      if (!alive) out.add(op)
      else if (flowEnd(op, program, selfName) === 'always' || (opening && op.type === 'command' && op.command === 'BIND')) alive = false
      if (op.type === 'command') opening = false
    }
  }
  cache.set(program, out)
  return out
}

/** Per flow step: true when it can never run, because an op in `final` comes first with no entry point between (L91). */
function deadSteps(steps: readonly FlowStep[], final: ReadonlySet<OopOp>): boolean[] {
  const dead: boolean[] = []
  let alive = true
  for (const st of steps) {
    if (st.kind === 'label') {
      alive = true
      dead.push(false)
      continue
    }
    dead.push(!alive)
    if (alive && final.has(st.op)) alive = false
  }
  return dead
}

function applySuppressions(diags: OopDiagnostic[], suppressions: readonly OopSuppression[] | undefined): OopDiagnostic[] {
  if (!suppressions || suppressions.length === 0) return diags
  return diags.filter(
    (d) => d.severity === 'error' || !suppressions.some((s) => s.rule === d.rule && (s.line === undefined || s.line === d.line)),
  )
}

/**
 * Lints a ZZT-OOP program (03 §16). `context` adds board (B) and world (W)
 * rules; `statIndex` identifies the stat whose code this is (the code passed
 * here replaces that stat's stored code, so the editor can lint live text).
 * Diagnostics are sorted by position.
 */
export function lintCode(code: ByteString, context: OopLintOptions = {}): OopDiagnostic[] {
  const diags = new Linter(code, context).run()
  diags.sort((a, b) => a.from - b.from || a.to - b.to || a.rule.localeCompare(b.rule))
  return applySuppressions(diags, context.suppressions)
}

/**
 * The 0-based line numbers of text lines that are certainly the only line of
 * their turn, so they show in the message bar with room for 50 characters
 * instead of in a window (L80; OOP.PAS:850-851, 03 §13.6).
 */
export function messageBarLineNumbers(code: ByteString, context: OopLintOptions = {}): ReadonlySet<number> {
  return new Linter(code, context).messageBarLineNumbers()
}

/**
 * Lints the code a stat runs (its own, or the code it is bound to, in which
 * case offsets refer to the bound code) with full board and world context.
 */
export function lintStat(
  world: World,
  boardIndex: number,
  statIndex: number,
  opts: { readonly suppressions?: readonly OopSuppression[] } = {},
): OopDiagnostic[] {
  const board = world.boards[boardIndex]
  if (!board || !board.stats[statIndex]) return []
  const code = contextPrograms({ world, boardIndex }, '')?.[statIndex]?.code ?? ''
  return lintCode(code, { world, boardIndex, statIndex, ...opts })
}
