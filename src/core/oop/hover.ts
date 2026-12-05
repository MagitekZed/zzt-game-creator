/**
 * Hover help for ZZT-OOP tokens: what a word means to the engine, where a
 * send lands, which objects a target reaches, what a #play note sounds like.
 * Pure data; the editor renders it (docs/research/03-zzt-oop.md §4-§14).
 */

import type { ByteString } from '../model'
import { analyzeCode, resolveLabel, resolveZappedLabel } from './analyze'
import type { OopCommandOp, OopMessage, OopToken, Program } from './analyze'
import { contextFlagIndex, contextPrograms, namedZapRecipients, resolveSend, statsNamed } from './context'
import type { BoardProgram, OopContext } from './context'
import { readWord, upCaseString } from './lexer'
import { TICK_SECONDS } from './play'
import {
  BUILTIN_LABEL_ENTRIES,
  COLOUR_ENTRIES,
  COMMANDS,
  CONDITION_ENTRIES,
  COUNTER_ENTRIES,
  DIRECTION_ENTRIES,
  DIRECTION_MODIFIER_ENTRIES,
  KIND_ENTRIES,
  LINE_SIGIL_DOCS,
  PLAY_ENTRIES,
  RESTART_ENTRY,
  SPECIAL_TARGETS,
  TARGET_ENTRIES,
  THEN_ENTRY,
} from './vocab'
import type { VocabEntry } from './vocab'

export interface OopHover {
  readonly from: number
  readonly to: number
  /** A short heading (grammar or name). */
  readonly title: string
  /** Explanation text. */
  readonly doc: string
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

function find(list: readonly VocabEntry[], word: string): VocabEntry | undefined {
  const w = word.toLowerCase()
  return list.find((e) => e.word === w)
}

class Hoverer {
  readonly program: Program
  readonly programs: readonly BoardProgram[] | undefined
  readonly executor: number | undefined

  constructor(
    readonly code: ByteString,
    readonly ctx: OopContext,
  ) {
    this.program = analyzeCode(code)
    this.programs = contextPrograms(ctx, code)
    this.executor = ctx.statIndex !== undefined && this.programs?.[ctx.statIndex] ? ctx.statIndex : undefined
  }

  messageAt(offset: number): OopMessage | undefined {
    return this.program.messages.find((m) => m.from <= offset && offset <= m.to)
  }

  wordAt(t: OopToken): string {
    return readWord(this.code, t.from).word
  }

  hover(offset: number): OopHover | null {
    const t = this.program.tokens.find((tok) => tok.from <= offset && offset < tok.to)
    if (!t) return null
    const at = (title: string, doc: string): OopHover => ({ from: t.from, to: t.to, title, doc })
    const entry = (e: VocabEntry | undefined): OopHover | null => (e ? at(e.detail, e.doc) : null)
    const raw = this.code.slice(t.from, t.to)
    switch (t.kind) {
      case 'command': {
        const c = COMMANDS.get(this.wordAt(t))
        return c ? at(c.detail, c.doc) : null
      }
      case 'keyword':
        return at(THEN_ENTRY.detail, THEN_ENTRY.doc)
      case 'direction':
        return entry(find(DIRECTION_ENTRIES, this.wordAt(t)) ?? find(DIRECTION_MODIFIER_ENTRIES, this.wordAt(t)))
      case 'condition':
        return entry(find(CONDITION_ENTRIES, this.wordAt(t)))
      case 'kind':
        return entry(find(KIND_ENTRIES, this.wordAt(t)))
      case 'colour':
        return entry(find(COLOUR_ENTRIES, this.wordAt(t)))
      case 'counter':
        return entry(find(COUNTER_ENTRIES, this.wordAt(t)))
      case 'flag':
        return this.flag(t)
      case 'labelRef':
      case 'hyperlinkLabel':
        return this.labelRef(t, offset)
      case 'target':
        return this.target(t, offset)
      case 'label':
        return this.labelDef(t)
      case 'zappedLabel': {
        const name = readWord(this.code, t.from + 1).word
        return at(`'${name.toLowerCase()}`, `A zapped label (or a comment: ZZT cannot tell). #restore ${name.toLowerCase()} turns it back into :${name.toLowerCase()}.`)
      }
      case 'objectName': {
        const n = this.program.name
        if (!n) return at('@', 'Ignored: @ only names an object on the first byte of the program.')
        const title = n.title === '' ? 'Interaction (the default, because the line is empty)' : `"${n.title}"`
        return at(`@${n.word.toLowerCase()}`, `Name ${n.word === '' ? '(empty)' : n.word} for #send ${n.word.toLowerCase()}:…, #bind and hyperlinks; window title ${title}.`)
      }
      case 'hyperlink':
        return entry(LINE_SIGIL_DOCS['!'])
      case 'hyperlinkText':
        return at('hyperlink text', 'Shown after the ► arrow in the text window; choosing it sends the label before ";".')
      case 'text':
        return at('text', 'Shown in a text window (two or more lines this turn) or in the message bar (exactly one line).')
      case 'centeredText':
        return entry(LINE_SIGIL_DOCS.$)
      case 'punctuation':
        return entry(LINE_SIGIL_DOCS[raw])
      case 'musicNote':
      case 'musicRest':
      case 'musicDrum':
        return this.music(t)
      case 'musicDuration':
      case 'musicOctave':
        return entry(find(PLAY_ENTRIES, raw))
      case 'ignored':
        return at('ignored', 'ZZT never reads this part of the line.')
      default:
        return null
    }
  }

  flag(t: OopToken): OopHover {
    const name = this.wordAt(t)
    const index = contextFlagIndex(this.ctx, this.program)
    if (!index) return { from: t.from, to: t.to, title: `flag ${name}`, doc: 'A world flag. At most 10 flags can be set at once.' }
    const sites = index.sites.get(name) ?? []
    const count = (u: string): number => sites.filter((s) => s.use === u).length
    const preset = index.preset.includes(name) ? ' It is preset in the world header.' : ''
    return { from: t.from, to: t.to, title: `flag ${name}`, doc: `Set in ${count('set')}, cleared in ${count('clear')} and tested in ${count('test')} places in the world.${preset}` }
  }

  labelRef(t: OopToken, offset: number): OopHover | null {
    const m = this.messageAt(offset)
    if (!m) return null
    const at = (title: string, doc: string): OopHover => ({ from: t.from, to: t.to, title, doc })
    const label = m.label
    const shown = label.toLowerCase()
    if (m.kind === 'bind') return null
    if (label === 'RESTART') return at('restart', RESTART_ENTRY.doc)
    const builtin = BUILTIN_LABEL_ENTRIES.find((b) => b.word === shown)
    const zap = m.kind === 'restore'
    const selfOnly = m.target === null || m.target === 'SELF'
    if (selfOnly) {
      const l = zap ? resolveZappedLabel(this.program, label) : resolveLabel(this.program, label)
      const verb = m.kind === 'zap' ? 'Zaps' : zap ? 'Restores' : 'Jumps to'
      if (l) return at(`${zap ? "'" : ':'}${l.text}`, `${verb} the label on line ${l.line + 1}.${builtin ? ` ${builtin.doc}` : ''}`)
      return at(`:${shown}`, `This object has no ${zap ? 'zapped ' : ''}label :${shown}.${builtin ? ` ${builtin.doc}` : ''}`)
    }
    if (!this.programs || this.executor === undefined) return at(`${m.target}:${shown}`, `Sends ${label} to ${m.target}.`)
    const named = (m.kind === 'zap' || m.kind === 'restore') && m.target !== null && !SPECIAL_TARGETS.has(m.target)
    const recipients = named
      ? namedZapRecipients(this.programs, this.executor, m.target ?? '', label, zap)
      : resolveSend(this.programs, this.executor, m.word, zap).recipients
    const who = recipients.map((x) => x.statIndex)
    return at(`${m.target}:${shown}`, who.length === 0 ? `No object reached by '${m.target}:' has this label.` : `Reaches stat${who.length > 1 ? 's' : ''} ${who.join(', ')}.`)
  }

  target(t: OopToken, offset: number): OopHover {
    const raw = this.code.slice(t.from, t.to)
    const at = (title: string, doc: string): OopHover => ({ from: t.from, to: t.to, title, doc })
    const special = TARGET_ENTRIES.find((e) => e.word === raw.toLowerCase())
    const m = this.messageAt(offset)
    const caseSensitive = m?.kind === 'hyperlink'
    if (special && (!caseSensitive || raw === raw.toUpperCase())) return at(special.detail, special.doc)
    const name = caseSensitive ? raw : upCaseString(raw)
    if (!this.programs) return at(`@${name.toLowerCase()}`, 'An object name on this board.')
    const stats = statsNamed(this.programs, name)
    if (stats.length === 0) return at(`@${raw}`, caseSensitive && name !== name.toUpperCase() ? 'Hyperlink targets are case-sensitive: no object matches this spelling.' : 'No object on this board has this name.')
    return at(`@${name.toLowerCase()}`, `Object${stats.length > 1 ? 's' : ''} at stat ${stats.join(', ')}.${m?.kind === 'bind' ? ` #bind uses stat ${stats[0]}.` : ''}`)
  }

  labelDef(t: OopToken): OopHover {
    const l = this.program.labels.find((x) => x.from === t.from)
    if (!l) return { from: t.from, to: t.to, title: ':', doc: LINE_SIGIL_DOCS[':']?.doc ?? '' }
    const uses = this.program.messages.filter(
      (m) => (m.kind === 'send' || m.kind === 'jump' || m.kind === 'hyperlink') && (m.target === null || m.target === 'SELF') && resolveLabel(this.program, m.label) === l,
    )
    const builtin = BUILTIN_LABEL_ENTRIES.find((b) => b.word.toUpperCase() === l.name)
    const reach = l.crPos < 0 ? 'Never reached: it is on the first line.' : `Reached by ${uses.length} send${uses.length === 1 ? '' : 's'} or hyperlink${uses.length === 1 ? '' : 's'} in this program.`
    return { from: t.from, to: t.to, title: `:${l.text}`, doc: `${builtin ? `${builtin.doc} ` : ''}${reach}` }
  }

  music(t: OopToken): OopHover | null {
    const op = this.program.ops.find((o): o is OopCommandOp => o.type === 'command' && o.music !== undefined && o.music.from <= t.from && t.to <= o.music.to)
    const m = op?.music
    if (!m) return null
    const note = m.scan.notes.find((n) => m.from + n.from === t.from)
    if (!note) return null
    const secs = (note.durationTicks * TICK_SECONDS).toFixed(2)
    const dur = `${note.durationTicks} tick${note.durationTicks === 1 ? '' : 's'} (${secs} s)`
    const at = (title: string, doc: string): OopHover => ({ from: t.from, to: t.to, title, doc })
    if (note.kind === 'rest') return at('rest', `Silence for ${dur}.`)
    if (note.kind === 'drum') {
      const e = find(PLAY_ENTRIES, String(note.drum))
      return at(e?.detail ?? `drum ${note.drum}`, `${e?.doc ?? ''} Lasts ${dur}.`)
    }
    const tone = note.tone ?? 0
    const name = tone >= 0 && tone < 12 ? `${NOTE_NAMES[tone]}${note.octave}` : `${tone < 0 ? 'C!' : 'B#'}${note.octave}`
    return at(name, note.frequencyHz ? `${note.frequencyHz} Hz for ${dur}.` : `An unfilled frequency slot: most likely silent for ${dur}.`)
  }
}

/** Hover information for the token at a byte offset, or null. */
export function hoverAt(code: ByteString, offset: number, context: OopContext = {}): OopHover | null {
  return new Hoverer(code, context).hover(offset)
}
