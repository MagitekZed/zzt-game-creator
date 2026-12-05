/**
 * Help drawer (UI-SPEC §18.1): 520 px, non-modal, over the right dock.
 * Header: back button + search across all topics. Nav column (152 px, so
 * ZZT's 42-column help text fits beside it) + page. Reads `view.layout.helpOpen` / `helpTopic`; renders nothing while
 * closed, so the shell may mount it unconditionally. Positions itself
 * (absolute, right edge) inside its positioned container.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react'
import { useCommandRegistry } from '../../state/commands'
import { useStore } from '../../state/store'
import { regionProps, scopeProps, useRegistryVersion } from '../input'
import { ChevronLeftIcon, SearchIcon } from '../icons'
import { Drawer, IconButton, Input, Switch, cx } from '../primitives'
import { HlpCanvasView } from './HlpCanvasView'
import { HLP_FILES, findLabelLine, hlpDoc } from './hlp'
import {
  AboutPage,
  ElementGroupStrip,
  ElementPage,
  ElementsIndexPage,
  GettingStartedPage,
  GlossaryPage,
  HlpPage,
  KeysPage,
  LimitsPage,
  OopCommandsPage,
  QuirksPage,
  RulesPage,
  SearchResults,
  ToolsPage,
} from './pages'
import { searchHelp, staticSearchIndex } from './search'
import type { SearchEntry } from './search'
import { NAV, PAGES, navTopicFor, parseTopic, routeTitle } from './topics'
import type { HelpRoute } from './topics'
import styles from './Help.module.css'

const HELP_WIDTH = 520

/** Keyboard commands as search entries (they live in the registry). */
function useCommandEntries(): readonly SearchEntry[] {
  const registry = useCommandRegistry()
  const version = useRegistryVersion()
  return useMemo(() => {
    void version
    return registry
      .all()
      .filter((c) => c.palette !== false)
      .map((c) => ({ topic: 'keys', title: c.title, section: `Keyboard map · ${c.category}`, text: `${c.description ?? ''} ${(c.keywords ?? []).join(' ')}` }))
  }, [registry, version])
}

function findAnchor(root: HTMLElement, anchor: string): HTMLElement | null {
  const want = anchor.toLowerCase()
  for (const el of root.querySelectorAll<HTMLElement>('[data-anchor]')) {
    if ((el.getAttribute('data-anchor') ?? '').toLowerCase() === want) return el
  }
  return null
}

export function HelpDrawer(): ReactElement | null {
  const open = useStore((s) => s.view.layout.helpOpen)
  const topic = useStore((s) => s.view.layout.helpTopic)
  const openHelp = useStore((s) => s.view.openHelp)
  const closeHelp = useStore((s) => s.view.closeHelp)
  const route = useMemo(() => parseTopic(topic), [topic])
  const [history, setHistory] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [zztView, setZztView] = useState(false)
  const goingBack = useRef(false)
  const previous = useRef<string | null>(topic)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const commandEntries = useCommandEntries()

  // History: every topic change (from links, menus, context help) pushes the previous topic.
  useEffect(() => {
    if (previous.current !== topic) {
      const prev = previous.current
      if (!goingBack.current && prev !== null) setHistory((h) => [...h.slice(-49), prev])
      goingBack.current = false
      previous.current = topic
    }
  }, [topic])

  const navigate = useCallback(
    (t: string) => {
      setQuery('')
      openHelp(t)
    },
    [openHelp],
  )

  const goBack = (): void => {
    if (history.length === 0) return
    const last = history[history.length - 1]
    setHistory(history.slice(0, -1))
    goingBack.current = true
    setQuery('')
    openHelp(last)
  }

  // Scroll to the anchor (or the top) when the page changes.
  useLayoutEffect(() => {
    const root = scrollRef.current
    if (!open || !root) return
    const anchor = route.kind === 'page' ? route.anchor : undefined
    const target = anchor ? findAnchor(root, anchor) : null
    if (target && typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'start' })
    else root.scrollTop = 0
  }, [open, route, zztView])

  // Focus the page when the drawer opens (Esc returns to the board, §4.3 step 5).
  useEffect(() => {
    if (open) scrollRef.current?.focus({ preventScroll: true })
  }, [open])

  const index = useMemo(() => [...staticSearchIndex(), ...commandEntries], [commandEntries])
  const searchQuery = query.trim() !== '' ? query.trim() : route.kind === 'search' ? route.query : ''
  const hits = useMemo(() => (searchQuery === '' ? [] : searchHelp(index, searchQuery)), [index, searchQuery])

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Escape' && query !== '') {
      e.preventDefault()
      e.stopPropagation()
      setQuery('')
    } else if (e.key === 'Enter' && hits.length > 0) {
      e.preventDefault()
      navigate(hits[0].topic)
    }
  }

  const page = route.kind === 'page' ? PAGES[route.page] : undefined
  const hlpFile = page?.hlp
  const canZzt = hlpFile !== undefined && searchQuery === ''
  const showZzt = canZzt && zztView
  const selectedNav = navTopicFor(route)

  const header = (
    <div className={styles.drawerHeader}>
      <IconButton icon={<ChevronLeftIcon />} label="Back" size="sm" disabled={history.length === 0} disabledReason="Nothing to go back to" onClick={goBack} />
      <Input
        className={styles.search}
        aria-label="Search help"
        placeholder="Search help"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onSearchKey}
        leading={<SearchIcon />}
        type="search"
      />
    </div>
  )

  return (
    <Drawer
      open={open}
      onClose={closeHelp}
      side="right"
      size={HELP_WIDTH}
      aria-label="Help"
      header={header}
      className={styles.drawer}
      bodyClassName={styles.drawerBody}
      {...regionProps('help')}
      {...scopeProps('global')}
    >
      <div className={cx(styles.layout, showZzt && styles.layoutWide)}>
        {!showZzt && (
          <nav className={styles.nav} aria-label="Help topics">
            <ul className={styles.navList}>
              {NAV.map((g) => (
                <li key={g.label}>
                  <button
                    type="button"
                    className={cx(styles.navGroup, g.items.length === 0 && selectedNav === g.topic && styles.navSelected)}
                    aria-current={g.items.length === 0 && selectedNav === g.topic ? 'page' : undefined}
                    onClick={() => navigate(g.topic)}
                  >
                    {g.label}
                  </button>
                  {g.items.length > 0 && (
                    <ul className={styles.navSub}>
                      {g.items.map((it) => (
                        <li key={it.topic}>
                          <button
                            type="button"
                            className={cx(styles.navItem, selectedNav === it.topic && styles.navSelected)}
                            aria-current={selectedNav === it.topic ? 'page' : undefined}
                            onClick={() => navigate(it.topic)}
                          >
                            {it.label}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        )}
        <div ref={scrollRef} className={styles.content} tabIndex={-1} data-help-scroll aria-label={routeTitle(route)} role="document">
          {searchQuery === '' && (
            <div className={styles.breadcrumb}>
              <span className={styles.crumbs}>{breadcrumb(route)}</span>
              {canZzt && <Switch checked={zztView} onChange={setZztView} label="View as in ZZT" rowClassName={styles.zztSwitch} />}
            </div>
          )}
          {searchQuery !== '' ? (
            <SearchResults query={searchQuery} hits={hits} onNavigate={navigate} />
          ) : showZzt && hlpFile ? (
            <div className={styles.page}>
              <HlpCanvasView
                file={hlpFile}
                title={HLP_FILES[hlpFile].title}
                lines={hlpDoc(hlpFile).lines}
                onNavigate={navigate}
                initialLine={route.kind === 'page' && route.anchor ? Math.max(0, findLabelLine(hlpDoc(hlpFile), route.anchor)) : 0}
              />
            </div>
          ) : (
            <RoutePage route={route} onNavigate={navigate} />
          )}
        </div>
      </div>
    </Drawer>
  )
}

function breadcrumb(route: HelpRoute): string {
  if (route.kind === 'element') return `Elements › ${routeTitle(route)}`
  if (route.kind === 'search') return 'Search'
  const group = NAV.find((g) => g.topic === route.page || g.items.some((i) => i.topic === route.page))
  const title = PAGES[route.page].title
  if (!group || group.label === title) return title
  return `${group.label} › ${title}`
}

function RoutePage({ route, onNavigate }: { route: HelpRoute; onNavigate: (t: string) => void }): ReactElement {
  if (route.kind === 'element') return <ElementPage id={route.id} onNavigate={onNavigate} />
  if (route.kind === 'search') return <SearchResults query={route.query} hits={[]} onNavigate={onNavigate} />
  const anchor = route.anchor
  const props = { onNavigate, ...(anchor !== undefined ? { anchor } : {}) }
  switch (route.page) {
    case 'start':
      return <GettingStartedPage {...props} />
    case 'tools':
      return <ToolsPage {...props} />
    case 'keys':
      return <KeysPage />
    case 'elements':
      return <ElementsIndexPage {...props} />
    case 'elements:items':
    case 'elements:creatures':
    case 'elements:terrain': {
      const group = route.page === 'elements:items' ? 'items' : route.page === 'elements:creatures' ? 'creatures' : 'terrain'
      const info = PAGES[route.page]
      return (
        <>
          <div className={styles.stripWrap}>
            <ElementGroupStrip group={group} onNavigate={onNavigate} />
          </div>
          {info.hlp && <HlpPage file={info.hlp} title={info.title} {...props} />}
        </>
      )
    }
    case 'oop:commands':
      return <OopCommandsPage {...props} />
    case 'limits':
      return <LimitsPage {...props} />
    case 'quirks':
      return <QuirksPage {...props} />
    case 'rules':
      return <RulesPage {...props} />
    case 'glossary':
      return <GlossaryPage {...props} />
    case 'about':
      return <AboutPage {...props} />
    default: {
      const info = PAGES[route.page]
      if (info.hlp) return <HlpPage file={info.hlp} title={info.title} {...props} />
      return <GettingStartedPage {...props} />
    }
  }
}
