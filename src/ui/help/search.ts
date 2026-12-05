/**
 * Help search across every topic (UI-SPEC §18.1 header search). Pure: the
 * index is built from the help content; keyboard commands are passed in by
 * the caller (they live in the command registry).
 */

import { ELEMENTS } from '../../core/elements'
import { COMMAND_ENTRIES } from '../../core/oop'
import { elementNote, kindWord } from './content/elements'
import { GLOSSARY } from './content/glossary'
import { GETTING_STARTED, MODES, TOOLS } from './content/guide'
import { LIMITS, QUIRKS } from './content/limits'
import { RULES } from './content/rules'
import { HLP_FILES, headingAnchor, hlpDoc } from './hlp'
import type { HlpFileName } from './hlp'
import { HLP_PAGE, PAGES } from './topics'

export interface SearchEntry {
  readonly topic: string
  readonly title: string
  /** Where it lives, e.g. 'ZZT-OOP reference'. */
  readonly section: string
  readonly text: string
}

export interface SearchHit extends SearchEntry {
  readonly score: number
  readonly snippet: string
}

function hlpEntries(name: HlpFileName): SearchEntry[] {
  const doc = hlpDoc(name)
  const page = HLP_PAGE[name]
  const section = PAGES[page].title
  const out: SearchEntry[] = []
  let title = HLP_FILES[name].title
  let anchor: string | undefined
  let buf: string[] = []
  const flush = (): void => {
    const text = buf.join(' ').replace(/\s+/g, ' ').trim()
    if (text !== '' || anchor !== undefined) out.push({ topic: anchor ? `${page}#${anchor}` : page, title, section, text })
    buf = []
  }
  const startSection = (t: string, a: string): void => {
    flush()
    title = t
    anchor = a
  }
  for (const line of doc.lines) {
    const target = line.target ?? ''
    if (line.kind === 'label' && target !== '') startSection(line.text.trim() || target, target.toLowerCase())
    else if (line.kind === 'centred' && /[a-z]/i.test(line.text)) startSection(line.text.trim(), headingAnchor(line.text))
    else if (line.kind !== 'blank') buf.push(line.text)
  }
  flush()
  return out
}

let staticIndex: SearchEntry[] | null = null

/** Every searchable entry of the static help content (built once). */
export function staticSearchIndex(): readonly SearchEntry[] {
  if (staticIndex) return staticIndex
  const entries: SearchEntry[] = []
  for (const s of GETTING_STARTED) entries.push({ topic: `start#${s.id}`, title: s.title, section: 'Getting started', text: s.paragraphs.join(' ') })
  for (const t of [...TOOLS, ...MODES]) entries.push({ topic: 'tools', title: t.name, section: 'Tools', text: t.text })
  for (const def of ELEMENTS) {
    if (!def.defined) continue
    const word = kindWord(def)
    entries.push({
      topic: `element:${def.id}`,
      title: def.displayName,
      section: 'Elements',
      text: `${elementNote(def.id).summary} ${word ? `kind ${word}` : ''} element ${def.id}`,
    })
  }
  for (const name of Object.keys(HLP_FILES) as HlpFileName[]) entries.push(...hlpEntries(name))
  for (const c of COMMAND_ENTRIES) entries.push({ topic: `oop:commands#${c.word}`, title: `#${c.word}`, section: 'Commands A–Z', text: `${c.detail} ${c.doc}` })
  for (const g of GLOSSARY) entries.push({ topic: `glossary#${g.key}`, title: g.term, section: 'Glossary', text: `${g.definition} ${(g.aliases ?? []).join(' ')}` })
  for (const l of LIMITS) entries.push({ topic: `limits#${l.id}`, title: l.title, section: 'Limits explained', text: `${l.value}. ${l.explanation} ${l.editor ?? ''}` })
  for (const q of QUIRKS) entries.push({ topic: `quirks#${q.id}`, title: q.title, section: 'Engine quirks', text: q.text })
  for (const r of RULES) entries.push({ topic: `rules#${r.id}`, title: `${r.id} ${r.title}`, section: 'Engine rules', text: r.explanation })
  staticIndex = entries
  return entries
}

function terms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t !== '')
}

function snippetFor(text: string, term: string, width = 120): string {
  const i = text.toLowerCase().indexOf(term)
  if (i < 0 || text.length <= width) return text.length <= width ? text : `${text.slice(0, width - 1)}…`
  const start = Math.max(0, i - Math.floor(width / 3))
  const end = Math.min(text.length, start + width)
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`
}

/** Entries containing every word of `query`, best first. */
export function searchHelp(index: readonly SearchEntry[], query: string, limit = 40): SearchHit[] {
  const ts = terms(query)
  if (ts.length === 0) return []
  const whole = ts.join(' ')
  const hits: SearchHit[] = []
  for (const e of index) {
    const title = e.title.toLowerCase()
    const hay = `${title} ${e.text.toLowerCase()}`
    if (!ts.every((t) => hay.includes(t))) continue
    let score = 0
    if (title === whole || title === `#${whole}`) score += 50
    else if (title.startsWith(whole)) score += 20
    else if (title.includes(whole)) score += 10
    for (const t of ts) if (title.includes(t)) score += 3
    hits.push({ ...e, score, snippet: snippetFor(e.text, ts[0]) })
  }
  hits.sort((a, b) => b.score - a.score)
  return hits.slice(0, limit)
}
