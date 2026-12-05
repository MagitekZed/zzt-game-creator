/**
 * Help pages (UI-SPEC §18.1). Each page gets `onNavigate(topic)` for links.
 */

import { useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { ELEMENTS, getElement } from '../../core/elements'
import { COMMAND_ENTRIES } from '../../core/oop'
import type { KeySpec } from '../../state/commands'
import { useCommandRegistry } from '../../state/commands'
import { KEYMAP_PRESETS, formatKeySpec, keymapPresetInfo } from '../../state/keymaps'
import { appStore, useStore } from '../../state/store'
import type { KeymapPreset } from '../../state/types'
import { useRegistryVersion } from '../input'
import { SearchIcon } from '../icons'
import { Badge, Glyph, Input, Kbd, Segmented, cx } from '../primitives'
import type { BadgeTone } from '../primitives'
import { ElementFactsCard } from './ElementFactsCard'
import { HlpRenderer } from './HlpRenderer'
import { elementGroup, elementNote, kindWord, sampleGlyph } from './content/elements'
import type { ElementGroup } from './content/elements'
import { GLOSSARY } from './content/glossary'
import { GETTING_STARTED, MODES, TOOLS } from './content/guide'
import type { ToolHelp } from './content/guide'
import { LIMITS, QUIRKS } from './content/limits'
import { RULES, RULE_GROUPS, RULE_LEVEL_LABELS } from './content/rules'
import type { RuleLevel } from './content/rules'
import { NOTICES_MD } from './content/notices'
import { startTourState, tutorialStore, updateOnboarding } from './onboarding/tutorialStore'
import { HLP_CREDIT, RECONSTRUCTION_MIT_NOTICE, findLabelLine, hlpDoc, hlpHeadingSection, hlpLabelSection } from './hlp'
import type { HlpFileName } from './hlp'
import { parseMarkdown } from './markdown'
import type { Inline } from './markdown'
import type { SearchHit } from './search'
import styles from './Help.module.css'

export interface PageProps {
  readonly onNavigate: (topic: string) => void
  readonly anchor?: string
}

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------

function TopicLink({ topic, children, onNavigate }: { topic: string; children: ReactNode; onNavigate: (t: string) => void }): ReactElement {
  return (
    <button type="button" className={styles.textLink} onClick={() => onNavigate(topic)}>
      {children}
    </button>
  )
}

/** Keycaps of a spec (leader specs show two caps: O, then the key). */
export function SpecKbd({ spec, platform }: { spec: KeySpec; platform: 'mac' | 'other' }): ReactElement {
  const label = formatKeySpec(spec, platform)
  if (spec.leader) {
    const rest = label.slice(spec.leader.length + 1)
    return (
      <span className={styles.kbdSeq}>
        <Kbd>{spec.leader}</Kbd>
        <span aria-hidden="true">then</span>
        <Kbd combo={rest} />
      </span>
    )
  }
  return platform === 'mac' ? <Kbd>{label}</Kbd> : <Kbd combo={label} />
}

/** Keys of a command for a preset ('' when the command is not registered or unbound). */
export function CommandKeys({ id, preset, max = 2 }: { id: string; preset?: KeymapPreset; max?: number }): ReactElement | null {
  const registry = useCommandRegistry()
  useRegistryVersion()
  const active = useStore((s) => s.prefs.keymap)
  if (!registry.has(id)) return null
  const specs = registry.keysFor(id, preset ?? active).slice(0, max)
  if (specs.length === 0) return null
  return (
    <span className={styles.keys}>
      {specs.map((s, i) => (
        <SpecKbd key={i} spec={s} platform={registry.platform} />
      ))}
    </span>
  )
}

function PageTitle({ children, lead, hidden }: { children: ReactNode; lead?: ReactNode; hidden?: boolean }): ReactElement {
  if (hidden) return <h2 className="zgc-sr-only">{children}</h2>
  return (
    <header className={styles.pageHeader}>
      <h2 className={styles.pageTitle}>{children}</h2>
      {lead !== undefined && <p className={styles.pageLead}>{lead}</p>}
    </header>
  )
}

// ---------------------------------------------------------------------------
// Getting started, Tools
// ---------------------------------------------------------------------------

export function GettingStartedPage({ onNavigate }: PageProps): ReactElement {
  const touring = useStore((s) => s.prefs.onboarding.tourStep !== null)
  return (
    <div className={styles.page}>
      <PageTitle lead="Make worlds for the real ZZT 3.2: what you draw here is exactly what ZZT plays.">Getting started</PageTitle>
      {!touring && (
        <p className={styles.callout}>
          New here? The 5-minute tutorial walks you through a first world.{' '}
          <button
            type="button"
            className={styles.textLink}
            onClick={() => {
              tutorialStore.getState().reset()
              updateOnboarding(appStore, startTourState)
            }}
          >
            Start the tutorial
          </button>
        </p>
      )}
      {GETTING_STARTED.map((s) => (
        <section key={s.id} className={styles.section} data-anchor={s.id}>
          <h3 className={styles.sectionTitle}>{s.title}</h3>
          {s.paragraphs.map((p) => (
            <p key={p} className={styles.prose}>
              {p}
            </p>
          ))}
          {s.commands && <CommandRow ids={s.commands} />}
          {s.links && (
            <p className={styles.linkRow}>
              {s.links.map(([label, topic]) => (
                <TopicLink key={topic} topic={topic} onNavigate={onNavigate}>
                  {label}
                </TopicLink>
              ))}
            </p>
          )}
        </section>
      ))}
    </div>
  )
}

function CommandRow({ ids }: { ids: readonly string[] }): ReactElement | null {
  const registry = useCommandRegistry()
  useRegistryVersion()
  const present = ids.filter((id) => registry.has(id))
  if (present.length === 0) return null
  return (
    <ul className={styles.commandRow}>
      {present.map((id) => (
        <li key={id}>
          <span>{registry.get(id)?.title}</span>
          <CommandKeys id={id} />
        </li>
      ))}
    </ul>
  )
}

function ToolList({ items }: { items: readonly ToolHelp[] }): ReactElement {
  return (
    <dl className={styles.toolList}>
      {items.map((t) => (
        <div key={t.command} className={styles.toolRow}>
          <dt>
            <span>{t.name}</span>
            <CommandKeys id={t.command} />
          </dt>
          <dd>{t.text}</dd>
        </div>
      ))}
    </dl>
  )
}

export function ToolsPage({ onNavigate }: PageProps): ReactElement {
  return (
    <div className={styles.page}>
      <PageTitle lead="Keys shown are for your keyboard preset. Shift+1…9 pick tools in every preset.">Tools</PageTitle>
      <ToolList items={TOOLS} />
      <h3 className={styles.sectionTitle}>Keyboard drawing</h3>
      <ToolList items={MODES} />
      <p className={styles.linkRow}>
        <TopicLink topic="keys" onNavigate={onNavigate}>
          Every key
        </TopicLink>
        <TopicLink topic="hlp:EDITOR" onNavigate={onNavigate}>
          ZZT’s own editor help
        </TopicLink>
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Keyboard map (from the command registry)
// ---------------------------------------------------------------------------

export function KeysPage(): ReactElement {
  const registry = useCommandRegistry()
  useRegistryVersion()
  const active = useStore((s) => s.prefs.keymap)
  const [preset, setPreset] = useState<KeymapPreset>(active)
  const [query, setQuery] = useState('')
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const byCat = new Map<string, { id: string; title: string; specs: readonly KeySpec[] }[]>()
    for (const cmd of registry.all()) {
      const specs = registry.keysFor(cmd.id, preset)
      if (specs.length === 0) continue
      const label = specs.map((s) => formatKeySpec(s, registry.platform)).join(' ')
      if (q && !`${cmd.title} ${cmd.category} ${label}`.toLowerCase().includes(q)) continue
      const list = byCat.get(cmd.category) ?? []
      list.push({ id: cmd.id, title: cmd.title, specs })
      byCat.set(cmd.category, list)
    }
    return [...byCat.entries()]
    // registry contents change with the registry version (re-render)
  }, [registry, preset, query])
  const info = keymapPresetInfo(preset)
  return (
    <div className={styles.page}>
      <PageTitle lead={info.description}>Keyboard map</PageTitle>
      <div className={styles.keysToolbar}>
        <Segmented<KeymapPreset>
          aria-label="Keyboard preset to show"
          value={preset}
          onChange={setPreset}
          size="sm"
          options={KEYMAP_PRESETS.map((p) => ({ value: p.id, label: p.id === active ? `${p.label} (yours)` : p.label }))}
        />
        <Input
          aria-label="Filter keys"
          placeholder="Filter"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          leading={<SearchIcon />}
        />
      </div>
      {groups.length === 0 && <p className={styles.muted}>No keys match “{query}”.</p>}
      {groups.map(([cat, cmds]) => (
        <section key={cat} className={styles.section}>
          <h3 className={styles.overline}>{cat}</h3>
          <dl className={styles.keyTable}>
            {cmds.map((c) => (
              <div key={c.id} className={styles.keyRow}>
                <dt>{c.title}</dt>
                <dd>
                  {c.specs.map((s, i) => (
                    <SpecKbd key={i} spec={s} platform={registry.platform} />
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Help files
// ---------------------------------------------------------------------------

export function HlpPage({ file, title, onNavigate, anchor }: PageProps & { file: HlpFileName; title: string }): ReactElement {
  const doc = hlpDoc(file)
  return (
    <div className={styles.page}>
      {/* ZZT's files open with their own $ heading; the breadcrumb names the page. */}
      <PageTitle hidden={doc.lines.find((l) => l.kind !== 'blank')?.kind === 'centred'}>{title}</PageTitle>
      <HlpRenderer file={file} lines={doc.lines} onNavigate={onNavigate} highlight={anchor} />
      <p className={styles.credit}>{HLP_CREDIT}</p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Elements
// ---------------------------------------------------------------------------

function ElementChip({ id, onNavigate }: { id: number; onNavigate: (t: string) => void }): ReactElement {
  const def = getElement(id)
  const g = sampleGlyph(id)
  return (
    <button type="button" className={styles.elementChip} onClick={() => onNavigate(`element:${id}`)}>
      <Glyph char={g.char} attr={g.attr} scale={1} />
      <span>{def.displayName}</span>
    </button>
  )
}

export function ElementGroupStrip({ group, onNavigate }: { group: ElementGroup; onNavigate: (t: string) => void }): ReactElement {
  const ids = ELEMENTS.filter((d) => d.defined && elementGroup(d) === group).map((d) => d.id)
  return (
    <div className={styles.elementStrip} role="list" aria-label="Elements in this menu">
      {ids.map((id) => (
        <span role="listitem" key={id}>
          <ElementChip id={id} onNavigate={onNavigate} />
        </span>
      ))}
    </div>
  )
}

export function ElementsIndexPage({ onNavigate }: PageProps): ReactElement {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const list = ELEMENTS.filter((d) => d.defined || d.id === 46)
    .filter((d) => q === '' || d.displayName.toLowerCase().includes(q) || (kindWord(d) ?? '').includes(q.replace(/[^a-z0-9]/g, '')))
    .slice()
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
  return (
    <div className={styles.page}>
      <PageTitle lead="Every ZZT 3.2 element, with the engine’s own rules for each.">Elements A–Z</PageTitle>
      <Input aria-label="Filter elements" placeholder="Filter elements" value={query} onChange={(e) => setQuery(e.target.value)} leading={<SearchIcon />} />
      <ul className={styles.elementIndex}>
        {list.map((d) => {
          const g = sampleGlyph(d.id)
          return (
            <li key={d.id}>
              <button type="button" className={styles.elementRow} onClick={() => onNavigate(`element:${d.id}`)}>
                <Glyph char={g.char} attr={g.attr} scale={2} />
                <span className={styles.elementRowText}>
                  <span className={styles.elementRowName}>{d.displayName}</span>
                  <span className={styles.elementRowSummary}>{elementNote(d.id).summary}</span>
                </span>
                <span className={styles.mono}>{d.id}</span>
              </button>
            </li>
          )
        })}
      </ul>
      {list.length === 0 && <p className={styles.muted}>No element matches “{query}”.</p>}
    </div>
  )
}

export function ElementPage({ id, onNavigate }: PageProps & { id: number }): ReactElement {
  const note = elementNote(id)
  const section = useMemo(() => {
    if (!note.hlp) return null
    const doc = hlpDoc(note.hlp.file)
    if (note.hlp.label) return hlpLabelSection(doc, note.hlp.label)
    if (note.hlp.heading) return hlpHeadingSection(doc, note.hlp.heading)
    return null
  }, [note])
  return (
    <div className={styles.page}>
      <ElementFactsCard elementId={id} onNavigate={onNavigate} />
      {note.hlp && section && section.length > 0 && (
        <section className={styles.section}>
          <h3 className={styles.overline}>From ZZT’s help</h3>
          <HlpRenderer file={note.hlp.file} lines={section} onNavigate={onNavigate} />
          <p className={styles.credit}>{HLP_CREDIT}</p>
        </section>
      )}
      <p className={styles.linkRow}>
        <TopicLink topic="elements" onNavigate={onNavigate}>
          All elements
        </TopicLink>
        {note.hlp && note.hlp.file !== 'GAME' && (
          <TopicLink topic={`hlp:${note.hlp.file}`} onNavigate={onNavigate}>
            Whole “{note.hlp.file}.HLP” page
          </TopicLink>
        )}
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// ZZT-OOP commands A–Z (core vocabulary)
// ---------------------------------------------------------------------------

export function OopCommandsPage({ onNavigate, anchor }: PageProps): ReactElement {
  const langref = hlpDoc('LANGREF')
  const cmds = [...COMMAND_ENTRIES].sort((a, b) => a.word.localeCompare(b.word))
  return (
    <div className={styles.page}>
      <PageTitle lead="Every # command ZZT 3.2 understands, as the engine runs it.">Commands A–Z</PageTitle>
      <dl className={styles.commandList}>
        {cmds.map((c) => (
          <div key={c.word} className={cx(styles.commandItem, anchor === c.word && styles.flash)} data-anchor={c.word}>
            <dt>
              <code className={styles.commandSig}>{c.detail}</code>
              {c.endsTurn === 'always' && <Badge tone="info" variant="outline">ends the turn</Badge>}
            </dt>
            <dd>
              {c.doc}{' '}
              {findLabelLine(langref, c.word) >= 0 && (
                <TopicLink topic={`oop:reference#${c.word}`} onNavigate={onNavigate}>
                  ZZT’s description
                </TopicLink>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Limits, quirks, rules, glossary
// ---------------------------------------------------------------------------

function RuleChips({ ids, onNavigate }: { ids?: readonly string[]; onNavigate: (t: string) => void }): ReactElement | null {
  if (!ids || ids.length === 0) return null
  return (
    <span className={styles.ruleChips}>
      {ids.map((id) => (
        <button key={id} type="button" className={styles.ruleChip} onClick={() => onNavigate(`rules#${id}`)}>
          {id}
        </button>
      ))}
    </span>
  )
}

export function LimitsPage({ onNavigate, anchor }: PageProps): ReactElement {
  return (
    <div className={styles.page}>
      <PageTitle lead="ZZT trusts its files completely. Going over these limits does not give an error in ZZT: it corrupts memory or crashes, so the editor keeps you inside them.">
        Limits explained
      </PageTitle>
      {LIMITS.map((l) => (
        <section key={l.id} className={cx(styles.limit, anchor === l.id && styles.flash)} data-anchor={l.id}>
          <div className={styles.limitHead}>
            <h3 className={styles.sectionTitle}>{l.title}</h3>
            <span className={styles.limitValue}>{l.value}</span>
          </div>
          <p className={styles.prose}>{l.explanation}</p>
          {l.editor && <p className={styles.muted}>{l.editor}</p>}
          <RuleChips ids={l.rules} onNavigate={onNavigate} />
        </section>
      ))}
    </div>
  )
}

export function QuirksPage({ onNavigate, anchor }: PageProps): ReactElement {
  return (
    <div className={styles.page}>
      <PageTitle lead="ZZT behaviours that surprise authors. The editor never “fixes” them; it explains them.">Engine quirks</PageTitle>
      {QUIRKS.map((q) => (
        <section key={q.id} className={cx(styles.section, anchor === q.id && styles.flash)} data-anchor={q.id}>
          <h3 className={styles.sectionTitle}>{q.title}</h3>
          <p className={styles.prose}>
            {q.text}{' '}
            {q.topic && (
              <TopicLink topic={q.topic} onNavigate={onNavigate}>
                More
              </TopicLink>
            )}
          </p>
        </section>
      ))}
    </div>
  )
}

const LEVEL_TONE: Readonly<Record<RuleLevel, BadgeTone>> = {
  blocker: 'block',
  error: 'error',
  warning: 'warn',
  tidy: 'ok',
  info: 'info',
  style: 'style',
}

export function RulesPage({ anchor }: PageProps): ReactElement {
  const expert = useStore((s) => s.prefs.experience === 'expert')
  return (
    <div className={styles.page}>
      <PageTitle lead="Every check the editor runs, by ID. Problems and the HUD link here.">Engine rules</PageTitle>
      {RULE_GROUPS.map((group) => (
        <section key={group} className={styles.section}>
          <h3 className={styles.overline}>{group}</h3>
          <dl className={styles.ruleList}>
            {RULES.filter((r) => r.group === group && (expert || r.level !== 'style')).map((r) => (
              <div key={r.id} className={cx(styles.ruleItem, anchor !== undefined && anchor.toUpperCase() === r.id && styles.flash)} data-anchor={r.id}>
                <dt>
                  <span className={styles.mono}>{r.id}</span> <span className={styles.ruleTitle}>{r.title}</span>{' '}
                  <Badge tone={LEVEL_TONE[r.level]} variant="outline">
                    {RULE_LEVEL_LABELS[r.level]}
                  </Badge>
                </dt>
                <dd>{r.explanation}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  )
}

export function GlossaryPage({ onNavigate, anchor }: PageProps): ReactElement {
  return (
    <div className={styles.page}>
      <PageTitle>Glossary</PageTitle>
      <dl className={styles.glossaryList}>
        {GLOSSARY.map((g) => (
          <div key={g.key} className={cx(styles.glossaryItem, anchor === g.key && styles.flash)} data-anchor={g.key}>
            <dt>{g.term}</dt>
            <dd>
              {g.definition}{' '}
              {g.more && (
                <TopicLink topic={g.more} onNavigate={onNavigate}>
                  More
                </TopicLink>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

// ---------------------------------------------------------------------------
// About & licences
// ---------------------------------------------------------------------------

function renderInline(parts: readonly Inline[]): ReactNode[] {
  return parts.map((p, i) => {
    switch (p.kind) {
      case 'code':
        return (
          <code key={i} className={styles.mono}>
            {p.text}
          </code>
        )
      case 'strong':
        return <strong key={i}>{p.text}</strong>
      case 'link':
        return (
          <a key={i} href={p.href} target="_blank" rel="noreferrer noopener" className={styles.extLink}>
            {p.text}
          </a>
        )
      default:
        return <span key={i}>{p.text}</span>
    }
  })
}

export function AboutPage({ onNavigate }: PageProps): ReactElement {
  const blocks = useMemo(() => parseMarkdown(NOTICES_MD), [])
  return (
    <div className={styles.page}>
      <PageTitle lead="ZZT Game Creator is a world editor for the original ZZT 3.2. Playtests run the real ZZT.EXE from The Reconstruction of ZZT in the Zeta emulator.">
        About & licences
      </PageTitle>
      <div className={styles.markdown}>
        {blocks.map((b, i) => {
          switch (b.kind) {
            case 'heading':
              return b.level <= 1 ? null : (
                <h3 key={i} className={styles.sectionTitle}>
                  {renderInline(b.content)}
                </h3>
              )
            case 'paragraph':
              return (
                <p key={i} className={styles.prose}>
                  {renderInline(b.content)}
                </p>
              )
            case 'list':
              return (
                <ul key={i} className={styles.bullets}>
                  {b.items.map((it, j) => (
                    <li key={j}>{renderInline(it)}</li>
                  ))}
                </ul>
              )
            case 'code':
              return (
                <pre key={i} className={styles.licence}>
                  {b.text}
                </pre>
              )
            default:
              return null
          }
        })}
      </div>
      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>ZZT’s help files</h3>
        <p className={styles.prose}>
          The Items, Creatures, Terrain, ZZT-OOP, Playing ZZT and Board info pages show ZZT 3.2’s own help text from The Reconstruction of ZZT, under this licence:
        </p>
        <pre className={styles.licence}>{RECONSTRUCTION_MIT_NOTICE}</pre>
        <p className={styles.linkRow}>
          <TopicLink topic="hlp:ABOUT" onNavigate={onNavigate}>
            ABOUT.HLP
          </TopicLink>
        </p>
      </section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Search results
// ---------------------------------------------------------------------------

export function SearchResults({ query, hits, onNavigate }: { query: string; hits: readonly SearchHit[]; onNavigate: (t: string) => void }): ReactElement {
  return (
    <div className={styles.page}>
      <PageTitle>{hits.length === 0 ? 'No results' : `Results for “${query}”`}</PageTitle>
      {hits.length === 0 && (
        <p className={styles.muted}>
          Nothing in Help matches “{query}”. Try a shorter word, an element name or a command such as #send.
        </p>
      )}
      <ul className={styles.results}>
        {hits.map((h) => (
          <li key={`${h.topic}|${h.title}`}>
            <button type="button" className={styles.result} onClick={() => onNavigate(h.topic)}>
              <span className={styles.resultTitle}>{h.title}</span>
              <span className={styles.resultSection}>{h.section}</span>
              {h.snippet && <span className={styles.resultSnippet}>{h.snippet}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
