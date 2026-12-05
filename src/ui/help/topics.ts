/**
 * Help topics: the strings other packages pass to `view.openHelp(topic)` and
 * `HudMessage.why`, and how they map to pages. Pure (no React, no DOM).
 *
 * Topic grammar (all case-insensitive):
 *   ''                         → Getting started
 *   <page>[#anchor]            → a page, e.g. 'keys', 'limits', 'oop:reference#send'
 *   element:<id|name|kind>     → element page, e.g. 'element:41', 'element:lion'
 *   oop:command:<word>         → Commands A–Z at that command ('oop:command:send')
 *   hlp:<FILE>[#label]         → a ZZT help file ('hlp:LANGREF#put')
 *   rule:<ID> or a bare ID     → Engine rules at that rule ('B-SIZE-1', 'L30')
 *   glossary:<term>            → Glossary at that term
 *   search:<query>             → search results
 *   anything else              → search for it
 */

import { ELEMENTS } from '../../core/elements'
import { findElement } from './content/elements'
import { glossaryEntry } from './content/glossary'
import { findRule, isRuleId } from './content/rules'
import { HLP_FILES, isHlpFileName } from './hlp'
import type { HlpFileName } from './hlp'

export type PageId =
  | 'start'
  | 'tools'
  | 'keys'
  | 'hlp:EDITOR'
  | 'elements'
  | 'elements:items'
  | 'elements:creatures'
  | 'elements:terrain'
  | 'oop:tutorial'
  | 'oop:lang'
  | 'oop:reference'
  | 'oop:commands'
  | 'game'
  | 'info'
  | 'limits'
  | 'quirks'
  | 'rules'
  | 'glossary'
  | 'about'
  | 'hlp:ABOUT'
  | 'hlp:LICENSE'

export type HelpRoute =
  | { readonly kind: 'page'; readonly page: PageId; readonly anchor?: string }
  | { readonly kind: 'element'; readonly id: number }
  | { readonly kind: 'search'; readonly query: string }

export interface PageInfo {
  readonly id: PageId
  readonly title: string
  /** Pages rendered from a ZZT help file. */
  readonly hlp?: HlpFileName
}

export const PAGES: Readonly<Record<PageId, PageInfo>> = {
  start: { id: 'start', title: 'Getting started' },
  tools: { id: 'tools', title: 'Tools' },
  keys: { id: 'keys', title: 'Keyboard map' },
  'hlp:EDITOR': { id: 'hlp:EDITOR', title: 'ZZT’s editor help', hlp: 'EDITOR' },
  elements: { id: 'elements', title: 'Elements A–Z' },
  'elements:items': { id: 'elements:items', title: 'Items', hlp: 'ITEM' },
  'elements:creatures': { id: 'elements:creatures', title: 'Creatures', hlp: 'CREATURE' },
  'elements:terrain': { id: 'elements:terrain', title: 'Terrain', hlp: 'TERRAIN' },
  'oop:tutorial': { id: 'oop:tutorial', title: 'ZZT-OOP tutorial', hlp: 'LANGTUT' },
  'oop:lang': { id: 'oop:lang', title: 'ZZT-OOP language', hlp: 'LANG' },
  'oop:reference': { id: 'oop:reference', title: 'ZZT-OOP reference', hlp: 'LANGREF' },
  'oop:commands': { id: 'oop:commands', title: 'Commands A–Z' },
  game: { id: 'game', title: 'Playing ZZT', hlp: 'GAME' },
  info: { id: 'info', title: 'Board information', hlp: 'INFO' },
  limits: { id: 'limits', title: 'Limits explained' },
  quirks: { id: 'quirks', title: 'Engine quirks' },
  rules: { id: 'rules', title: 'Engine rules' },
  glossary: { id: 'glossary', title: 'Glossary' },
  about: { id: 'about', title: 'About & licences' },
  'hlp:ABOUT': { id: 'hlp:ABOUT', title: 'About ZZT', hlp: 'ABOUT' },
  'hlp:LICENSE': { id: 'hlp:LICENSE', title: 'Reconstruction licence', hlp: 'LICENSE' },
}

/** Page showing each help file. */
export const HLP_PAGE: Readonly<Record<HlpFileName, PageId>> = {
  ABOUT: 'hlp:ABOUT',
  LICENSE: 'hlp:LICENSE',
  EDITOR: 'hlp:EDITOR',
  GAME: 'game',
  INFO: 'info',
  ITEM: 'elements:items',
  CREATURE: 'elements:creatures',
  TERRAIN: 'elements:terrain',
  LANG: 'oop:lang',
  LANGTUT: 'oop:tutorial',
  LANGREF: 'oop:reference',
}

export interface NavItem {
  readonly topic: string
  readonly label: string
}

export interface NavGroup {
  readonly label: string
  /** The group heading's own topic (clicking it). */
  readonly topic: string
  readonly items: readonly NavItem[]
}

/** The 160 px nav column (UI-SPEC §18.1). */
export const NAV: readonly NavGroup[] = Object.freeze([
  { label: 'Getting started', topic: 'start', items: [] },
  {
    label: 'Editor',
    topic: 'tools',
    items: [
      { topic: 'tools', label: 'Tools' },
      { topic: 'keys', label: 'Keyboard map' },
      { topic: 'hlp:EDITOR', label: 'ZZT’s editor help' },
    ],
  },
  {
    label: 'Elements',
    topic: 'elements',
    items: [
      { topic: 'elements:items', label: 'Items' },
      { topic: 'elements:creatures', label: 'Creatures' },
      { topic: 'elements:terrain', label: 'Terrain' },
      { topic: 'elements', label: 'A–Z' },
    ],
  },
  {
    label: 'ZZT-OOP',
    topic: 'oop:tutorial',
    items: [
      { topic: 'oop:tutorial', label: 'Tutorial' },
      { topic: 'oop:lang', label: 'Language' },
      { topic: 'oop:reference', label: 'Reference' },
      { topic: 'oop:commands', label: 'Commands A–Z' },
    ],
  },
  { label: 'Playing ZZT', topic: 'game', items: [] },
  { label: 'Board info', topic: 'info', items: [] },
  { label: 'Limits explained', topic: 'limits', items: [] },
  { label: 'Engine quirks', topic: 'quirks', items: [] },
  { label: 'Engine rules', topic: 'rules', items: [] },
  { label: 'Glossary', topic: 'glossary', items: [] },
  { label: 'About & licences', topic: 'about', items: [] },
])

const ALIASES: Readonly<Record<string, string>> = {
  '': 'start',
  help: 'start',
  home: 'start',
  'getting-started': 'start',
  editor: 'tools',
  keyboard: 'keys',
  shortcuts: 'keys',
  'keyboard-shortcuts': 'keys',
  items: 'elements:items',
  creatures: 'elements:creatures',
  terrain: 'elements:terrain',
  terrains: 'elements:terrain',
  oop: 'oop:tutorial',
  'zzt-oop': 'oop:tutorial',
  tutorial: 'oop:tutorial',
  langtut: 'oop:tutorial',
  lang: 'oop:lang',
  langref: 'oop:reference',
  reference: 'oop:reference',
  commands: 'oop:commands',
  playing: 'game',
  'board-info': 'info',
  licences: 'about',
  licenses: 'about',
  license: 'about',
  credits: 'about',
}

const PAGE_IDS_LOWER = new Map<string, PageId>(Object.keys(PAGES).map((k) => [k.toLowerCase(), k as PageId]))

function pageRoute(page: PageId, anchor?: string): HelpRoute {
  return anchor !== undefined && anchor !== '' ? { kind: 'page', page, anchor } : { kind: 'page', page }
}

/** Resolve a topic string to a route (never throws; unknown topics become a search). */
export function parseTopic(topic: string | null | undefined): HelpRoute {
  const raw = (topic ?? '').trim()
  // 'oop:command:#send' – the command word may carry its '#'.
  if (raw.toLowerCase().startsWith('oop:command:')) return pageRoute('oop:commands', raw.slice(12).trim().replace(/^#/, '').toLowerCase())
  const hash = raw.indexOf('#')
  const base = hash >= 0 ? raw.slice(0, hash) : raw
  const anchor = hash >= 0 ? raw.slice(hash + 1) : undefined
  const lower = base.toLowerCase()

  if (lower.startsWith('search:')) return { kind: 'search', query: base.slice(7).trim() }
  if (lower.startsWith('element:')) {
    const def = findElement(base.slice(8))
    return def ? { kind: 'element', id: def.id } : pageRoute('elements')
  }
  if (lower.startsWith('hlp:')) {
    const name = base.slice(4).toUpperCase().replace(/\.HLP$/, '')
    if (isHlpFileName(name)) return pageRoute(HLP_PAGE[name], anchor?.toLowerCase())
    return pageRoute('start')
  }
  if (lower.startsWith('rule:')) return pageRoute('rules', ruleAnchor(base.slice(5)))
  if (lower.startsWith('glossary:')) {
    const entry = glossaryEntry(base.slice(9))
    return pageRoute('glossary', entry?.key)
  }
  const aliased = ALIASES[lower]
  if (aliased !== undefined) return pageRoute(aliased as PageId, anchor)
  const page = PAGE_IDS_LOWER.get(lower)
  if (page === 'rules' && anchor !== undefined && anchor !== '') return pageRoute('rules', ruleAnchor(anchor))
  if (page !== undefined) return pageRoute(page, anchor)
  if (isRuleId(base)) {
    const rule = findRule(base)
    if (rule) return pageRoute('rules', rule.id)
  }
  return { kind: 'search', query: base }
}

/**
 * The Engine rules anchor for a rule ID: the catalogue entry that explains
 * it ('S-CENT-2' → 'S-CENT-1/2/3', 'S-PARAM-DUP' → 'S-PARAM'), so the page
 * scrolls to and flashes it; the ID itself when there is none.
 */
function ruleAnchor(id: string): string {
  const raw = id.trim().toUpperCase()
  return findRule(raw)?.id ?? raw
}

/** The canonical topic string of a route (what the drawer stores in view.layout.helpTopic). */
export function routeTopic(route: HelpRoute): string {
  switch (route.kind) {
    case 'element':
      return `element:${route.id}`
    case 'search':
      return `search:${route.query}`
    default:
      return route.anchor ? `${route.page}#${route.anchor}` : route.page
  }
}

/** Title for breadcrumbs and the header. */
export function routeTitle(route: HelpRoute): string {
  switch (route.kind) {
    case 'element':
      return ELEMENTS[route.id]?.displayName ?? 'Element'
    case 'search':
      return route.query ? `Search: ${route.query}` : 'Search'
    default:
      return PAGES[route.page].title
  }
}

/** Topic for a hyperlink inside a help file: another file (`!-lang`), or a label in the same file. */
export function hlpLinkTopic(currentFile: HlpFileName, line: { readonly target?: string; readonly file?: string }): string | null {
  if (line.file !== undefined) {
    return isHlpFileName(line.file) ? HLP_PAGE[line.file] : null
  }
  const target = line.target ?? ''
  if (target === '') return null
  return `${HLP_PAGE[currentFile]}#${target.toLowerCase()}`
}

/** The nav entry that should look selected for a route. */
export function navTopicFor(route: HelpRoute): string | null {
  switch (route.kind) {
    case 'element': {
      const cat = ELEMENTS[route.id]?.editorCategory ?? 0
      return cat === 1 ? 'elements:items' : cat === 2 ? 'elements:creatures' : cat === 3 ? 'elements:terrain' : 'elements'
    }
    case 'search':
      return null
    default:
      return route.page === 'hlp:ABOUT' || route.page === 'hlp:LICENSE' ? 'about' : route.page
  }
}

/** Title of a help file page. */
export function hlpTitle(name: HlpFileName): string {
  return HLP_FILES[name].title
}
