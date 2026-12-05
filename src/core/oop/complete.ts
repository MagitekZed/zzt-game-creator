/**
 * Context-aware ZZT-OOP completion (docs/research/03-zzt-oop.md §18.2).
 *
 * The analyzer records, for every word the engine would read, what kind of
 * word is expected there (a "slot"). Completion finds the slot under the
 * cursor and offers the matching vocabulary, plus names from the board
 * (objects, labels) and the world (flags) when a context is given.
 */

import type { ByteString } from '../model'
import { analyzeCode, lineAt } from './analyze'
import type { OopSlot, OopSlotKind, Program } from './analyze'
import { contextFlagIndex, contextPrograms, settableFlags, statsNamed } from './context'
import type { BoardProgram, OopContext } from './context'
import {
  BUILTIN_LABEL_ENTRIES,
  COLOUR_ENTRIES,
  COMMAND_ENTRIES,
  CONDITION_ENTRIES,
  COUNTER_ENTRIES,
  DIRECTION_ENTRIES,
  DIRECTION_MODIFIER_ENTRIES,
  KIND_ENTRIES,
  PLAY_ENTRIES,
  RESTART_ENTRY,
  TARGET_ENTRIES,
  THEN_ENTRY,
} from './vocab'
import type { VocabEntry } from './vocab'

export type OopCompletionKind =
  | 'command'
  | 'keyword'
  | 'direction'
  | 'condition'
  | 'kind'
  | 'colour'
  | 'counter'
  | 'flag'
  | 'label'
  | 'target'
  | 'object'
  | 'music'

export interface OopCompletionItem {
  /** The text to insert (replacing `from..to`). */
  readonly label: string
  readonly kind: OopCompletionKind
  /** One-line grammar or summary. */
  readonly detail: string
  /** Short documentation. */
  readonly doc: string
  /** Ranking hint (higher first), -99..99. */
  readonly boost?: number
}

export interface OopCompletion {
  /** Start of the word being completed. */
  readonly from: number
  /** End of the word being completed (may be after the cursor). */
  readonly to: number
  /** What the engine expects here. */
  readonly slot: OopSlotKind
  /** The text between `from` and the cursor. */
  readonly prefix: ByteString
  /** Candidates (unfiltered; editors filter by `prefix`). */
  readonly items: readonly OopCompletionItem[]
}

function entries(list: readonly VocabEntry[], kind: OopCompletionKind, boost = 0): OopCompletionItem[] {
  return list.map((e) => ({ label: e.word, kind, detail: e.detail, doc: e.doc, boost }))
}

/**
 * The slot under the cursor: a non-empty word the cursor is in or at the end
 * of; otherwise the first empty slot there, which is the word the engine reads
 * next (`#if any |` expects a kind before the command that follows it).
 */
function slotAt(slots: readonly OopSlot[], offset: number): OopSlot | undefined {
  const hits = slots.filter((s) => s.from <= offset && offset <= s.to)
  return hits.find((s) => s.from < offset) ?? hits[0]
}

class Completer {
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

  ownLabels(boost = 5): OopCompletionItem[] {
    const seen = new Set<string>()
    const out: OopCompletionItem[] = []
    for (const l of this.program.labels) {
      if (l.name === '' || seen.has(l.name) || l.crPos < 0) continue
      seen.add(l.name)
      out.push({ label: l.name.toLowerCase(), kind: 'label', detail: `label :${l.name.toLowerCase()} (line ${l.line + 1})`, doc: 'Jumps to this label of this object.', boost })
    }
    return out
  }

  zappedLabels(): OopCompletionItem[] {
    const seen = new Set<string>()
    const out: OopCompletionItem[] = []
    for (const c of this.program.comments) {
      if (!c.looksLikeLabel || seen.has(c.name)) continue
      seen.add(c.name)
      out.push({ label: c.name.toLowerCase(), kind: 'label', detail: `zapped label '${c.name.toLowerCase()} (line ${c.line + 1})`, doc: 'Restoring turns this line back into an active label.', boost: 5 })
    }
    return out
  }

  /** Object names on the board (excluding unaddressable ones). */
  objectNames(): Array<{ name: string; stats: number[] }> {
    if (!this.programs) return []
    const names = new Map<string, number[]>()
    for (const p of this.programs) {
      if (p.statIndex === 0 || p.name === null || p.name === '' || p.code === '') continue
      if (p.name.includes(':') || p.name === 'ALL' || p.name === 'OTHERS' || p.name === 'SELF') continue
      names.set(p.name, [...(names.get(p.name) ?? []), p.statIndex])
    }
    return [...names.entries()].map(([name, stats]) => ({ name, stats }))
  }

  targets(upper: boolean): OopCompletionItem[] {
    const cased = (s: string): string => (upper ? s.toUpperCase() : s.toLowerCase())
    const out = TARGET_ENTRIES.map((t) => ({ label: `${cased(t.word)}:`, kind: 'target' as const, detail: t.detail, doc: t.doc, boost: -2 }))
    for (const o of this.objectNames()) {
      out.push({ label: `${cased(o.name)}:`, kind: 'target', detail: `@${o.name.toLowerCase()} (stat ${o.stats.join(', ')})`, doc: `Sends to ${o.stats.length > 1 ? `the ${o.stats.length} objects` : 'the object'} named ${o.name}.`, boost: -1 })
    }
    return out
  }

  /** Labels reachable through `target`, as `target:label` items. */
  targetLabels(targetRaw: string, upper: boolean): OopCompletionItem[] {
    const target = targetRaw.toUpperCase()
    const programs = this.programs
    const recipients: Program[] = []
    if (programs) {
      for (const p of programs) {
        if (p.statIndex === 0 || p.code === '') continue
        const isSelf = p.statIndex === this.executor
        const ok =
          target === 'ALL' || (target === 'OTHERS' && !isSelf) || (target === 'SELF' && isSelf) || (p.name !== null && p.name === target)
        if (ok) recipients.push(isSelf ? this.program : p.program)
      }
    } else if (target === 'SELF' || target === 'ALL' || (this.program.name && this.program.name.word === target)) {
      recipients.push(this.program)
    }
    const seen = new Set<string>()
    const out: OopCompletionItem[] = []
    const prefix = upper ? target : targetRaw
    for (const prog of recipients) {
      for (const l of prog.labels) {
        if (l.name === '' || l.crPos < 0 || seen.has(l.name)) continue
        seen.add(l.name)
        out.push({ label: `${prefix}:${upper ? l.name : l.name.toLowerCase()}`, kind: 'label', detail: `label :${l.name.toLowerCase()}`, doc: `Sends ${l.name} to ${target.toLowerCase()}.`, boost: 5 })
      }
    }
    for (const b of BUILTIN_LABEL_ENTRIES) {
      const name = b.word.toUpperCase()
      if (seen.has(name)) continue
      out.push({ label: `${prefix}:${upper ? name : b.word}`, kind: 'label', detail: b.detail, doc: b.doc, boost: -5 })
    }
    out.push({ label: `${prefix}:${upper ? 'RESTART' : 'restart'}`, kind: 'label', detail: RESTART_ENTRY.detail, doc: RESTART_ENTRY.doc, boost: -3 })
    return out
  }

  sendItems(word: string, opts: { builtins: boolean; upper: boolean; own: OopCompletionItem[] }): OopCompletionItem[] {
    const colon = word.indexOf(':')
    if (colon >= 0) return this.targetLabels(word.slice(0, colon), opts.upper)
    const items = [...opts.own, ...this.targets(opts.upper)]
    if (opts.builtins) items.push(...entries(BUILTIN_LABEL_ENTRIES, 'label', -5))
    items.push({ label: opts.upper ? 'RESTART' : 'restart', kind: 'label', detail: RESTART_ENTRY.detail, doc: RESTART_ENTRY.doc, boost: -3 })
    return items
  }

  flags(onlySet: boolean): OopCompletionItem[] {
    const names = new Set<string>()
    const index = contextFlagIndex(this.ctx, this.program)
    if (index) {
      for (const f of settableFlags(index)) names.add(f)
      if (!onlySet) for (const [f] of index.sites) if (f !== '') names.add(f)
    } else {
      for (const f of this.program.flags) if (f.flag !== '' && (!onlySet || f.use === 'set')) names.add(f.flag)
    }
    return [...names].sort().map((f) => {
      const sites = index?.sites.get(f) ?? []
      const sets = sites.filter((s) => s.use === 'set').length
      const preset = index?.preset.includes(f) ? ' (preset in the world header)' : ''
      return { label: f.toLowerCase(), kind: 'flag' as const, detail: `flag ${f}`, doc: index ? `Set in ${sets} place${sets === 1 ? '' : 's'}${preset}; used in ${sites.length}.` : 'A flag used in this program.', boost: 2 }
    })
  }

  commandItems(word: string): OopCompletionItem[] {
    if (word.includes(':')) return this.targetLabels(word.slice(0, word.indexOf(':')), false)
    return [
      ...COMMAND_ENTRIES.map((c) => ({ label: c.word, kind: 'command' as const, detail: c.detail, doc: c.doc, boost: 10 })),
      { label: THEN_ENTRY.word, kind: 'keyword' as const, detail: THEN_ENTRY.detail, doc: THEN_ENTRY.doc, boost: -10 },
      ...this.ownLabels(0),
      ...this.targets(false),
    ]
  }

  labelDefinitions(): OopCompletionItem[] {
    const defined = new Set(this.program.labels.map((l) => l.name))
    const wanted = new Map<string, string>()
    for (const m of this.program.messages) {
      if ((m.kind === 'send' || m.kind === 'jump' || m.kind === 'hyperlink') && (m.target === null || m.target.toUpperCase() === 'SELF')) {
        const name = m.label.toUpperCase()
        if (name !== '' && name !== 'RESTART' && /^[A-Z_][A-Z0-9_:]*$/.test(name)) wanted.set(name, `used on line ${m.line + 1}`)
      }
    }
    const self = this.program.name?.word
    if (this.programs && this.executor !== undefined) {
      for (const p of this.programs) {
        if (p.statIndex === 0 || p.code === '' || p.statIndex === this.executor) continue
        for (const m of p.program.messages) {
          if ((m.kind !== 'send' && m.kind !== 'jump' && m.kind !== 'hyperlink') || m.target === null) continue
          const t = m.target
          if (t === 'ALL' || t === 'OTHERS' || (self !== undefined && t === self)) {
            const name = m.label.toUpperCase()
            if (name !== '' && name !== 'RESTART' && /^[A-Z_][A-Z0-9_:]*$/.test(name)) wanted.set(name, `sent by stat ${p.statIndex}`)
          }
        }
      }
    }
    const out: OopCompletionItem[] = []
    for (const [name, why] of wanted) {
      if (!defined.has(name)) out.push({ label: name.toLowerCase(), kind: 'label', detail: `:${name.toLowerCase()} (${why})`, doc: 'A label that is sent but not defined yet.', boost: 8 })
    }
    for (const b of BUILTIN_LABEL_ENTRIES) if (!defined.has(b.word.toUpperCase())) out.push({ label: b.word, kind: 'label', detail: b.detail, doc: b.doc, boost: 4 })
    return out
  }

  bindItems(): OopCompletionItem[] {
    if (!this.programs) return []
    return this.objectNames().map((o) => ({
      label: o.name.toLowerCase(),
      kind: 'object' as const,
      detail: `@${o.name.toLowerCase()} (stat ${o.stats[0]})`,
      doc: `Binds to the code of stat ${statsNamed(this.programs ?? [], o.name)[0]}, the first object named ${o.name}.`,
    }))
  }

  complete(offset: number): OopCompletion | null {
    const line = lineAt(this.program, offset)
    if (!line) return null
    const slot = slotAt(line.slots, offset)
    if (!slot) return null
    const word = this.code.slice(slot.from, slot.to)
    const result = (items: OopCompletionItem[], from = slot.from, to = slot.to): OopCompletion => ({ from, to, slot: slot.kind, prefix: this.code.slice(from, offset), items })
    switch (slot.kind) {
      case 'command':
      case 'elseCommand':
        return result(this.commandItems(word))
      case 'direction':
        return result([...entries(DIRECTION_ENTRIES, 'direction', 2), ...entries(DIRECTION_MODIFIER_ENTRIES, 'direction')])
      case 'kind':
        return result([...entries(COLOUR_ENTRIES, 'colour', 1), ...entries(KIND_ENTRIES, 'kind', 2)])
      case 'element':
        return result(entries(KIND_ENTRIES, 'kind'))
      case 'condition':
        return result([...entries(CONDITION_ENTRIES, 'condition', 3), ...this.flags(true)])
      case 'flagSet':
        return result(this.flags(false))
      case 'flagClear':
        return result(this.flags(true))
      case 'counter':
        return result(entries(COUNTER_ENTRIES, 'counter'))
      case 'number':
        return null
      case 'send':
        return result(this.sendItems(word, { builtins: true, upper: false, own: this.ownLabels() }))
      case 'zap':
        return result(this.sendItems(word, { builtins: false, upper: false, own: this.ownLabels() }))
      case 'restore':
        return result(this.sendItems(word, { builtins: false, upper: false, own: this.zappedLabels() }))
      case 'bind':
        return result(this.bindItems())
      case 'music':
        return { from: offset, to: offset, slot: 'music', prefix: '', items: entries(PLAY_ENTRIES, 'music') }
      case 'hyperlink':
        return result(this.sendItems(word, { builtins: false, upper: true, own: this.ownLabels() }))
      case 'labelDef':
        return result(this.labelDefinitions())
    }
  }
}

/**
 * Completion candidates at a byte offset of a program. `context` adds object
 * names, their labels and world flags. Returns null where nothing is expected
 * (text, numbers, comments).
 */
export function completeAt(code: ByteString, offset: number, context: OopContext = {}): OopCompletion | null {
  return new Completer(code, context).complete(offset)
}
