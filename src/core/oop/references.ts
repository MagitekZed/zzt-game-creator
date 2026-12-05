/**
 * Board-level ZZT-OOP cross references (docs/DESIGN.md §3.10): object names,
 * labels per object, every send / jump / hyperlink / #zap / #restore / #bind
 * site with its recipients, and flag usage across the whole world.
 * Delivery follows OopSend / OopFindLabel / OopIterateStat exactly
 * (docs/research/03-zzt-oop.md §10.1-10.2, §10.7, §11).
 */

import type { ByteString, World } from '../model'
import type { OopLabel, OopMessageKind } from './analyze'
import { bindTarget, boardPrograms, namedZapRecipients, resolveSend, worldFlagIndex } from './context'
import type { FlagSite, SendRecipient } from './context'
import { SPECIAL_TARGETS } from './vocab'

export interface ObjectRef {
  readonly statIndex: number
  /** The `@` lookup name ('' when the name word is empty). */
  readonly name: string
  /** The window title (rest of line 1). */
  readonly title: ByteString
  /** Element under the stat (36 object, 10 scroll, …). */
  readonly element: number
  /** The stat that owns the code (differs from statIndex when bound). */
  readonly codeOwner: number
}

export interface MessageSite {
  /** The stat that executes it (bound stats run the shared code as themselves). */
  readonly statIndex: number
  readonly codeOwner: number
  readonly kind: OopMessageKind
  readonly line: number
  readonly from: number
  readonly to: number
  /** As the engine sees it: uppercase/truncated for code, case kept for hyperlinks. */
  readonly word: ByteString
  readonly target: ByteString | null
  /** Label part; for #bind the object name. */
  readonly label: ByteString
  readonly conditional: boolean
  /**
   * Sends and hyperlinks: some stat has the label (or it is RESTART). #zap:
   * an active label is found; #restore: a zapped one; #bind: another object
   * has the name.
   */
  readonly resolved: boolean
  /** Who is reached and where (the CR before the label, or 0). For #bind: the stat bound to. */
  readonly recipients: readonly SendRecipient[]
}

export interface FlagRefs {
  readonly name: string
  readonly sites: readonly FlagSite[]
  /** Stored in the world header (World.Info.Flags). */
  readonly preset: boolean
  /** #set somewhere, or preset. */
  readonly set: boolean
  readonly cleared: boolean
  readonly tested: boolean
}

export interface BoardReferences {
  readonly boardIndex: number
  /** Stats whose code starts with '@', in index order. */
  readonly objects: readonly ObjectRef[]
  /** Object name -> stat indices (index order). */
  readonly names: ReadonlyMap<string, readonly number[]>
  /** Stat index -> active labels of the code it runs (stats with code only). */
  readonly labels: ReadonlyMap<number, readonly OopLabel[]>
  /** Stat index -> "'" lines that look like zapped labels. */
  readonly zappedLabels: ReadonlyMap<number, readonly OopLabel[]>
  readonly sites: readonly MessageSite[]
  /** Every flag used anywhere in the world (or preset), by name. */
  readonly flags: ReadonlyMap<string, FlagRefs>
}

/** Cross references for one board, with flags from the whole world. */
export function findReferences(world: World, boardIndex: number): BoardReferences {
  const board = world.boards[boardIndex]
  const objects: ObjectRef[] = []
  const names = new Map<string, number[]>()
  const labels = new Map<number, readonly OopLabel[]>()
  const zappedLabels = new Map<number, readonly OopLabel[]>()
  const sites: MessageSite[] = []
  if (board && !board.parseError) {
    const programs = boardPrograms(board)
    for (const p of programs) {
      if (p.statIndex === 0 || p.code === '') continue
      const program = p.program
      labels.set(p.statIndex, program.labels)
      zappedLabels.set(p.statIndex, program.comments.filter((c) => c.looksLikeLabel))
      if (p.name !== null) {
        objects.push({ statIndex: p.statIndex, name: p.name, title: program.name?.title ?? '', element: p.element, codeOwner: p.owner })
        names.set(p.name, [...(names.get(p.name) ?? []), p.statIndex])
      }
      for (const m of program.messages) {
        let recipients: readonly SendRecipient[]
        let resolved: boolean
        if (m.kind === 'bind') {
          const t = bindTarget(programs, p.statIndex, m.word)
          recipients = t >= 0 ? [{ statIndex: t, position: 0 }] : []
          resolved = t >= 0 && t !== p.statIndex
        } else if ((m.kind === 'zap' || m.kind === 'restore') && m.target !== null && !SPECIAL_TARGETS.has(m.target)) {
          recipients = namedZapRecipients(programs, p.statIndex, m.target, m.label, m.kind === 'restore')
          resolved = recipients.length > 0
        } else {
          recipients = resolveSend(programs, p.statIndex, m.word, m.kind === 'restore').recipients
          resolved = recipients.length > 0
        }
        sites.push({
          statIndex: p.statIndex,
          codeOwner: p.owner,
          kind: m.kind,
          line: m.line,
          from: m.from,
          to: m.to,
          word: m.word,
          target: m.target,
          label: m.label,
          conditional: m.conditional,
          resolved,
          recipients,
        })
      }
    }
  }
  return { boardIndex, objects, names, labels, zappedLabels, sites, flags: worldFlagRefs(world) }
}

/** Flag usage across the world (03 §11): every #set / #clear / #if site, plus preset header flags. */
export function worldFlagRefs(world: World): ReadonlyMap<string, FlagRefs> {
  const index = worldFlagIndex(world)
  const out = new Map<string, FlagRefs>()
  const names = new Set<string>([...index.sites.keys(), ...index.preset])
  for (const name of [...names].sort()) {
    const sites = index.sites.get(name) ?? []
    const preset = index.preset.includes(name)
    out.set(name, {
      name,
      sites,
      preset,
      set: preset || sites.some((s) => s.use === 'set'),
      cleared: sites.some((s) => s.use === 'clear'),
      tested: sites.some((s) => s.use === 'test'),
    })
  }
  return out
}
