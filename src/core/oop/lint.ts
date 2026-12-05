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
} from './lexer'
import type { WordRead } from './lexer'
import {
  bindTarget,
  contextBoard,
  contextFlagIndex,
  contextPrograms,
  contextStat,
  flagIsSetSomewhere,
  programKindOf,
  resolveSend,
  settableFlags,
  statsNamed,
} from './context'
import type { BoardProgram, OopContext, WorldFlagIndex } from './context'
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

  private collectZapRestore(): void {
    const own = (m: OopMessage): boolean =>
      m.target === null || m.target === 'SELF' || m.target === 'ALL' || (this.selfName !== null && m.target === this.selfName)
    for (const m of this.program.messages) {
      if (m.kind === 'restore' && own(m)) this.restoreLabels.push(m.label)
      if (m.kind === 'zap' && own(m)) this.zapLabels.push(m.label)
    }
    if (!this.programs || this.executor === undefined) return
    for (const p of this.programs) {
      if (p.statIndex === 0 || p.owner === this.programs[this.executor]?.owner || p.code === '') continue
      for (const m of p.program.messages) {
        if ((m.kind !== 'zap' && m.kind !== 'restore') || m.target === null) continue
        const reaches =
          m.target === 'ALL' || (m.target === 'OTHERS' && p.statIndex !== this.executor) || (this.selfName !== null && m.target === this.selfName)
        if (!reaches) continue
        ;(m.kind === 'zap' ? this.zapLabels : this.restoreLabels).push(m.label)
      }
    }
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
      const len = op.text.length
      if (len > 50) this.add('L80', op.from + 42, op.to, `This text line is ${len} characters: characters after 42 overwrite the window frame, and everything after 50 is cut off.`)
      else if (len > 42) this.add('L80', op.from + 42, op.to, `This text line is ${len} characters: characters after 42 overwrite the window frame.`)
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
    const r = resolveSend(this.programs, this.executor, h.link)
    if (r.recipients.length === 0) {
      this.add('L84', h.linkFrom + target.length + 1, h.linkTo, `No object reached by '${target}:' has a label :${show(label)}, so this hyperlink does nothing.`)
    }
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
        // A bad first kind halts the line (the second is then read as empty); an empty first kind is reported once.
        if (k1.elementId !== null && !(firstEmpty && k2.element.word === '')) this.placedKindRules(k2, 'change')
        // OopPlaceTile only recolours when the element is unchanged (OOP.PAS:426-427): no stat is removed.
        if (k1.elementId !== null && k2.elementId !== k1.elementId) this.changeRemovesStats(k1)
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

  /** Kinds that are placed: #put, #become, the second kind of #change. */
  private placedKindRules(k: OopKind, cmd: 'put' | 'become' | 'change'): void {
    if (this.unknownKind(k, cmd) || this.emptyKind(k, cmd)) return
    const id = k.elementId as number
    if (k.colour && isFixedColour(id)) {
      this.add('L53', k.colour.word.from, k.colour.word.to, `${k.element.word.toLowerCase()} always has its own colour; '${k.colour.word.raw}' is ignored.`)
    }
    if (cmd === 'become' && id === E.OBJECT) {
      this.add('L55', k.from, k.to, '#become object creates an object with no code and character 0: this program is lost.')
      return
    }
    const note = SURPRISING_STATS.get(id)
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
    const r = resolveSend(this.programs, this.executor, word)
    if (r.recipients.length === 0 && r.visited.length > 0) {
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
      this.add('L58', a.from, a.from + target.length, `#${cmd} ${target.toLowerCase()}:… affects only the first object named ${target}, and may then ${cmd} a label :${target.toLowerCase()} in this object (engine bug).`)
      this.targetRules(target, label, a.word, a.from, op.command === 'ZAP' ? 'zap' : 'restore')
      return
    }
    if (op.command === 'RESTORE' && target !== null) {
      this.add('L59', a.from, a.to, `#restore ${target.toLowerCase()}:… restores only the first zapped copy of :${label.toLowerCase()} in each object.`)
    }
    if (op.command === 'RESTORE' && target === null) this.restoreCopiesRule(label, a.from)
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
    const steps = this.flowSteps()
    this.unreachableRule()
    this.segmentRules(steps)
    steps.forEach((st, k) => {
      if (st.kind !== 'op' || st.op.type !== 'command') return
      if (st.op.command === 'LOCK') this.lockRule(steps, k, st.op)
      if (st.op.command === 'ENDGAME') this.endgameRule(steps, k, st.op)
    })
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

  /** An unconditional jump to an existing label of this program (or RESTART). */
  private definiteSelfJump(op: OopCommandOp): boolean {
    if (op.command === 'RESTART') return true
    if (!op.send || (op.command !== 'SEND' && op.command !== null)) return false
    const t = op.send.target
    if (!(t === null || t === 'SELF' || t === 'ALL' || (this.selfName !== null && t === this.selfName))) return false
    return op.send.label === 'RESTART' || resolveLabel(this.program, op.send.label) !== undefined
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

  /** L91: lines after an instruction that never falls through, up to the next entry point. */
  private unreachableRule(): void {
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
      for (const op of line.ops) {
        if (op.conditional) continue
        if (op.type === 'end') dead = true
        if (op.type !== 'command' || op.failed) continue
        const c = op.command
        if (c === 'END' || c === 'DIE' || c === 'BECOME' || this.definiteSelfJump(op)) dead = true
        if (c === 'GO' && op.direction?.zero === 'always') dead = true
      }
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

  /** L69: #lock followed by a halt with no #unlock on the way. */
  private lockRule(steps: readonly FlowStep[], k: number, lock: OopCommandOp): void {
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
      if (op.command === 'END') {
        this.add('L69', lock.from, lock.to, `The object stops at #end (line ${op.line + 1}) while still locked: nothing can send it a label again.`)
        return
      }
    }
    this.add('L69', lock.from, lock.to, 'The program ends while the object is still locked: nothing can send it a label again.')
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
