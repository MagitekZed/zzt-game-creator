import { describe, expect, it } from 'vitest'
import { COLOR_WHITE_ON_CHOICE, E, ELEMENTS, getElement } from '../../core/elements'
import { COMMAND_ENTRIES } from '../../core/oop'
import { behaviourFlags, colourRule, elementNote, findElement, kindWord, menuKeys, sampleGlyph } from './content/elements'
import { GLOSSARY, glossaryEntry } from './content/glossary'
import { LIMITS, QUIRKS } from './content/limits'
import { NOTICES_MD } from './content/notices'
import { RULES, findRule, isRuleId } from './content/rules'
import { hlpDoc, hlpHeadingSection, hlpLabelSection } from './hlp'
import { parseInline, parseMarkdown } from './markdown'
import { searchHelp, staticSearchIndex } from './search'
import { PAGES, hlpLinkTopic, navTopicFor, parseTopic, routeTitle, routeTopic } from './topics'

describe('element facts', () => {
  it('has a plain-language note for every defined element, and every HLP pointer resolves', () => {
    for (const def of ELEMENTS) {
      const note = elementNote(def.id)
      expect(note.summary.length, def.displayName).toBeGreaterThan(10)
      if (note.hlp?.label) expect(hlpLabelSection(hlpDoc(note.hlp.file), note.hlp.label).length, def.displayName).toBeGreaterThan(0)
      if (note.hlp?.heading) expect(hlpHeadingSection(hlpDoc(note.hlp.file), note.hlp.heading).length, def.displayName).toBeGreaterThan(0)
      for (const r of note.rules ?? []) expect(findRule(r), `${def.displayName} → ${r}`).toBeDefined()
    }
  })

  it('derives engine values from src/core/elements', () => {
    const lion = getElement(E.LION)
    expect(kindWord(lion)).toBe('lion')
    expect(kindWord(getElement(E.SLIDER_NS))).toBe('sliderns')
    expect(kindWord(getElement(E.BOARD_EDGE))).toBeNull()
    expect(menuKeys(lion)).toBe('F2 then L')
    expect(menuKeys(getElement(E.LINE))).toBeNull()
    expect(colourRule(lion)).toContain('$0C')
    expect(colourRule(getElement(E.DOOR))).toContain('background')
    expect(getElement(E.DOOR).color).toBe(COLOR_WHITE_ON_CHOICE)
    const flags = Object.fromEntries(behaviourFlags(getElement(E.BOULDER)).map((f) => [f.key, f.on]))
    expect(flags).toMatchObject({ pushable: true, walkable: false, stat: false })
    // Sliders are pushed by a special case in ElementPushablePush.
    expect(behaviourFlags(getElement(E.SLIDER_EW)).find((f) => f.key === 'pushable')?.on).toBe(true)
    expect(behaviourFlags(getElement(E.OBJECT)).find((f) => f.key === 'stat')?.on).toBe(true)
  })

  it('samples a glyph for every element', () => {
    expect(sampleGlyph(E.INVISIBLE).char).toBe(176) // editor view ░
    expect(sampleGlyph(E.TEXT_BLUE)).toEqual({ char: 0x41, attr: 0x1f })
    expect(sampleGlyph(E.GEM)).toEqual({ char: 4, attr: 0x0e })
    expect(sampleGlyph(46).char).toBe(0x3f)
  })

  it('finds elements by id, display name or kind word', () => {
    expect(findElement('41')?.id).toBe(E.LION)
    expect(findElement('lion')?.id).toBe(E.LION)
    expect(findElement('Spinning gun')?.id).toBe(E.SPINNING_GUN)
    expect(findElement('spinninggun')?.id).toBe(E.SPINNING_GUN)
    expect(findElement('blue text')?.id).toBe(E.TEXT_BLUE)
    expect(findElement('nope')).toBeUndefined()
  })
})

describe('glossary, limits, rules', () => {
  it('has the UI-SPEC §18.2 terms with the spec wording', () => {
    expect(glossaryEntry('stat')?.definition).toBe('Tiles that move, think or remember settings carry a stat. A board holds 150 plus the player.')
    expect(glossaryEntry('tick')?.definition).toBe('One step of game time (about 1/9 s at normal speed).')
    expect(glossaryEntry('Floor underneath')?.key).toBe('under')
    for (const k of ['stat', 'cycle', 'under', 'title-screen', 'flag', 'passage', 'exit', 'bind', 'tick']) expect(glossaryEntry(k)).toBeDefined()
    for (const g of GLOSSARY) if (g.more) expect(parseTopic(g.more).kind, g.more).not.toBe('search')
  })

  it('limits and quirks link to real rules and topics', () => {
    for (const l of LIMITS) for (const r of l.rules ?? []) expect(findRule(r), r).toBeDefined()
    for (const q of QUIRKS) if (q.topic) expect(parseTopic(q.topic).kind, q.topic).not.toBe('search')
    expect(LIMITS.find((l) => l.id === 'board-bytes')?.value).toBe('20,000 bytes')
  })

  it('includes the ZZT-OOP lint rules from core, without research references', () => {
    const l30 = findRule('L30')
    expect(l30?.group).toBe('ZZT-OOP lint')
    expect(l30?.level).toBe('error')
    expect(l30?.explanation).not.toMatch(/03 §/)
    expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length)
  })

  it('recognises rule IDs and finds family entries', () => {
    expect(isRuleId('B-SIZE-1')).toBe(true)
    expect(isRuleId('L30')).toBe(true)
    expect(isRuleId('S-CENT-1/2/3')).toBe(true)
    expect(isRuleId('keys')).toBe(false)
    expect(findRule('S-CENT-2')?.id).toBe('S-CENT-1/2/3')
    expect(findRule('O-NAME-3')?.id).toBe('O-NAME-1..4')
  })
})

describe('topics', () => {
  it('parses the documented topic grammar', () => {
    expect(parseTopic(null)).toEqual({ kind: 'page', page: 'start' })
    expect(parseTopic('keys')).toEqual({ kind: 'page', page: 'keys' })
    expect(parseTopic('shortcuts')).toEqual({ kind: 'page', page: 'keys' })
    expect(parseTopic('licences')).toEqual({ kind: 'page', page: 'about' })
    expect(parseTopic('element:41')).toEqual({ kind: 'element', id: 41 })
    expect(parseTopic('element:lion')).toEqual({ kind: 'element', id: 41 })
    expect(parseTopic('element:999')).toEqual({ kind: 'page', page: 'elements' })
    expect(parseTopic('oop:command:#SEND')).toEqual({ kind: 'page', page: 'oop:commands', anchor: 'send' })
    expect(parseTopic('oop:reference#put')).toEqual({ kind: 'page', page: 'oop:reference', anchor: 'put' })
    expect(parseTopic('hlp:LANGREF#Put')).toEqual({ kind: 'page', page: 'oop:reference', anchor: 'put' })
    expect(parseTopic('hlp:editor')).toEqual({ kind: 'page', page: 'hlp:EDITOR' })
    expect(parseTopic('B-SIZE-1')).toEqual({ kind: 'page', page: 'rules', anchor: 'B-SIZE-1' })
    expect(parseTopic('rule:l30')).toEqual({ kind: 'page', page: 'rules', anchor: 'L30' })
    expect(parseTopic('glossary:Speed')).toEqual({ kind: 'page', page: 'glossary', anchor: 'cycle' })
    expect(parseTopic('search:torch')).toEqual({ kind: 'search', query: 'torch' })
    expect(parseTopic('what is a duplicator')).toEqual({ kind: 'search', query: 'what is a duplicator' })
  })

  it('round-trips routes and titles them', () => {
    for (const t of ['keys', 'oop:reference#send', 'element:41', 'search:gem', 'rules#B-SIZE-1']) expect(routeTopic(parseTopic(t))).toBe(t)
    expect(routeTitle(parseTopic('element:41'))).toBe('Lion')
    expect(routeTitle(parseTopic('limits'))).toBe(PAGES.limits.title)
    expect(navTopicFor(parseTopic('element:41'))).toBe('elements:creatures')
    expect(navTopicFor(parseTopic('hlp:LICENSE'))).toBe('about')
  })

  it('maps help-file links to topics', () => {
    expect(hlpLinkTopic('LANG', { target: '-langtut', file: 'LANGTUT' })).toBe('oop:tutorial')
    expect(hlpLinkTopic('LANGREF', { target: 'flags' })).toBe('oop:reference#flags')
    expect(hlpLinkTopic('LANGREF', { target: '' })).toBeNull()
    expect(hlpLinkTopic('LANG', { target: '-order', file: 'ORDER' })).toBeNull()
  })
})

describe('search', () => {
  const index = staticSearchIndex()

  it('finds elements, help-file sections, commands, glossary and rules', () => {
    expect(searchHelp(index, 'lion')[0].topic).toBe('element:41')
    expect(searchHelp(index, 'bind').some((h) => h.topic === 'oop:commands#bind')).toBe(true)
    expect(searchHelp(index, 'bind').some((h) => h.topic === 'oop:reference#bind')).toBe(true)
    expect(searchHelp(index, 'flag').some((h) => h.topic === 'glossary#flag')).toBe(true)
    expect(searchHelp(index, 'B-SIZE-1')[0].topic).toBe('rules#B-SIZE-1')
    expect(searchHelp(index, 'water sharks').some((h) => h.topic.startsWith('elements:terrain#'))).toBe(true)
    expect(searchHelp(index, '')).toEqual([])
    expect(searchHelp(index, 'qqqxyz')).toEqual([])
  })

  it('every entry points at a resolvable topic', () => {
    for (const e of index) expect(parseTopic(e.topic).kind, e.topic).not.toBe('search')
  })

  it('every core ZZT-OOP command is searchable', () => {
    for (const c of COMMAND_ENTRIES) expect(searchHelp(index, `#${c.word}`).some((h) => h.topic === `oop:commands#${c.word}`), c.word).toBe(true)
  })
})

describe('markdown (THIRD_PARTY_NOTICES.md)', () => {
  it('parses headings, lists, code and links', () => {
    const blocks = parseMarkdown('# A\n\n- one `x`\n- [two](https://e.x)\n\n```\ncode\n```\npara **b**')
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'list', 'code', 'paragraph'])
    expect(parseInline('see https://zeta.asie.pl/ now')[1]).toEqual({ kind: 'link', text: 'https://zeta.asie.pl/', href: 'https://zeta.asie.pl/' })
  })

  it('bundles the project notices', () => {
    expect(NOTICES_MD).toContain('The Reconstruction of ZZT')
    const blocks = parseMarkdown(NOTICES_MD)
    expect(blocks.filter((b) => b.kind === 'code').length).toBeGreaterThanOrEqual(2)
  })
})
