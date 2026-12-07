import { describe, expect, it } from 'vitest'
import { COLOR_WHITE_ON_CHOICE, E, ELEMENTS, getElement } from '../../core/elements'
import { COMMAND_ENTRIES, OOP_RULE_LIST } from '../../core/oop'
import { behaviourFlags, colourRule, elementNote, findElement, kindWord, menuKeys, sampleGlyph } from './content/elements'
import { GLOSSARY, glossaryEntry } from './content/glossary'
import { LIMITS, QUIRKS } from './content/limits'
import { NOTICES_MD } from './content/notices'
import { LF_GLYPH, NUL_GLYPH } from '../code/codeText'
import { problemsFor } from '../code/problems'
import { RULES, RULE_LEVEL_LABELS, findRule, isRuleId, ruleCovers } from './content/rules'
import { hlpDoc, hlpHeadingSection, hlpLabelSection } from './hlp'
import { parseInline, parseMarkdown } from './markdown'
import { searchHelp, staticSearchIndex } from './search'
import { PAGES, hlpLinkTopic, navTopicFor, parseTopic, routeTitle, routeTopic } from './topics'
import { CommandRegistry } from '../../state/commands'
import { formatKeySpec } from '../../state/keymaps'
import { createAppStore } from '../../state/store'
import { registerCommands as registerFileCommands } from '../files/commands'
import { MENUS } from '../shell/menus'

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

  it('a board edge inside the playfield is an exit for the player, not just a wall (ELEMENTS.PAS ElementBoardEdgeTouch)', () => {
    const quirks = (elementNote(E.BOARD_EDGE).quirks ?? []).join(' ')
    expect(quirks).toMatch(/exit in that direction/)
    expect(quirks).not.toMatch(/invisible, impassable/)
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
    // A combined entry beats the family's first entry (xp-11).
    expect(findRule('S-STEP-2')?.id).toBe('S-STEP-2/3')
    expect(findRule('S-STEP-3')?.id).toBe('S-STEP-2/3')
    expect(findRule('o-name-1')?.id).toBe('O-NAME-1..4')
    expect(findRule('S-PARAM-DUP')?.id).toBe('S-PARAM')
  })

  it('explains every rule the validator emits and the tools cite, by its own or a combined entry (xp-11)', () => {
    // Every ID in src/core/validate (and the tools' HUD "why" S-PLR-1).
    const emitted = [
      'B-INFO-1', 'B-INFO-3', 'B-INFO-6', 'B-INFO-7', 'B-INFO-8', 'B-INFO-9', 'B-RLE-2', 'B-SIZE-1', 'B-SIZE-2',
      'E-ID-1', 'E-ID-2', 'E-KEY-1', 'O-CODE-1', 'O-CODE-2', 'O-CODE-3', 'O-CODE-4', 'O-FLAG-2', 'O-FLAG-3', 'O-NAME-1',
      'P-EXIT-1', 'P-EXIT-2', 'P-PASS-1', 'P-PASS-2', 'P-PASS-3', 'P-PASS-4', 'P-PASS-5', 'P-PASS-6', 'R-DARK-2', 'R-TITLE-3',
      'S-CENT-1', 'S-CENT-2', 'S-CENT-3', 'S-CENT-4', 'S-CNT-1', 'S-CNT-2', 'S-CNT-3', 'S-CNT-4', 'S-CODE-2', 'S-CODE-3',
      'S-CODE-4', 'S-CODE-5', 'S-CYC-1', 'S-CYC-2', 'S-CYC-3', 'S-CYC-6', 'S-ORPHAN-1', 'S-ORPHAN-2', 'S-PLR-1', 'S-PLR-2',
      'S-PLR-3', 'S-PLR-4', 'S-PLR-5', 'S-PLR-DUP', 'S-POS-1', 'S-POS-2', 'S-STACK-1', 'S-STEP-1', 'S-STEP-2', 'S-STEP-3',
      'S-UNDER-1', 'S-UNDER-2', 'S-UNDER-3', 'W-BC-1', 'W-BC-3', 'W-HDR-1', 'W-HDR-2', 'W-HDR-3', 'W-HDR-5', 'W-HDR-6',
      'W-HDR-7', 'W-HDR-8', 'W-HDR-9', 'W-MEM-1', 'W-NAME-1', 'W-NAME-2', 'W-NAME-3',
    ]
    const ids = new Set(RULES.map((r) => r.id))
    for (const id of emitted) {
      const r = findRule(id)
      expect(r, id).toBeDefined()
      expect(ids.has(id) || ruleCovers(r?.id ?? '', id), `${id} → ${r?.id}`).toBe(true)
    }
  })
})

describe('Code panel lint IDs (rg-4)', () => {
  it('"Why?" on every Code panel lint ID opens an Engine rules entry (byte-level L-codes map to the validator rules)', () => {
    // LF, NUL and a character outside CP437: the Code panel's own byte-level findings.
    const text = `@thing${LF_GLYPH}#end${NUL_GLYPH}
😀`
    const ids = new Set(problemsFor(text, {}).map((p) => p.rule))
    expect([...ids].sort()).toEqual(expect.arrayContaining(['CP437', 'L01', 'L02']))
    for (const r of OOP_RULE_LIST) ids.add(r.id)
    ids.add('L03')
    ids.add('L112')
    for (const id of ids) {
      const route = parseTopic(`rule:${id}`)
      expect(route.kind, id).toBe('page')
      const anchor = route.kind === 'page' ? route.anchor : undefined
      expect(anchor !== undefined && RULES.some((r) => r.id === anchor), `${id} → ${anchor}`).toBe(true)
    }
    expect(findRule('L01')?.id).toBe('O-CODE-1')
    expect(findRule('L02')?.id).toBe('O-CODE-4')
    expect(findRule('L03')?.id).toBe('O-CODE-2')
    expect(findRule('L112')?.id).toBe('B-SIZE-1')
    expect(findRule('cp437')?.title).toBe('Character not in CP437')
  })
})

describe('rule texts follow the engine (r2-7, r5-10, r5-11, ba-9)', () => {
  it('S-CYC-2 and S-PARAM: rate 9 stops a duplicator, rate 10 or more writes a negative cycle that keeps acting (ELEMENTS.PAS Cycle := (9 - P2) * 3)', () => {
    const cyc = findRule('S-CYC-2')?.explanation ?? ''
    expect(cyc).not.toMatch(/^ZZT never writes a negative speed/)
    expect(cyc).toMatch(/editor never writes a negative speed/)
    expect(cyc).toMatch(/duplicator with rate 10 or more/)
    const param = findRule('S-PARAM')?.explanation ?? ''
    expect(param).not.toMatch(/rate of 9 or more stops/)
    expect(param).toMatch(/rate of 9 stops it/)
    expect(param).toMatch(/10 or more gives a negative speed that keeps it acting/)
  })

  it('W-HDR-9: WorldSave writes World.Info (unk1, unkPad) back as loaded and zeroes only the rest (GAME.PAS WorldSave)', () => {
    const hdr = findRule('W-HDR-9')?.explanation ?? ''
    expect(hdr).not.toMatch(/writes them as zeros/)
    expect(hdr).toMatch(/inside the world settings as it loaded them, and zeroes the padding after them/)
    expect(hdr).toMatch(/clean export zeroes them all/i)
  })

  it('CP437 is labelled as something the editor cannot store, not as an in-game ZZT error', () => {
    const cp = findRule('CP437')
    expect(cp?.level).toBe('encoding')
    expect(RULE_LEVEL_LABELS[cp?.level ?? 'error']).not.toMatch(/ZZT/)
    expect(RULE_LEVEL_LABELS.encoding).toMatch(/stored/)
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
    // Rule anchors land on the catalogue entry that explains the rule (xp-11).
    expect(parseTopic('S-STEP-2')).toEqual({ kind: 'page', page: 'rules', anchor: 'S-STEP-2/3' })
    expect(parseTopic('rule:s-cent-2')).toEqual({ kind: 'page', page: 'rules', anchor: 'S-CENT-1/2/3' })
    expect(parseTopic('rules#O-NAME-3')).toEqual({ kind: 'page', page: 'rules', anchor: 'O-NAME-1..4' })
    expect(parseTopic('W-HDR-8')).toEqual({ kind: 'page', page: 'rules', anchor: 'W-HDR-8' })
    expect(parseTopic('S-PLR-1')).toEqual({ kind: 'page', page: 'rules', anchor: 'S-PLR-1' })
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

  it('says the original ZZT worlds are not included and links to the Museum of ZZT instead (Epic 1997 licence)', () => {
    const blocks = parseMarkdown(NOTICES_MD)
    const at = blocks.findIndex((b) => b.kind === 'heading' && b.content.some((c) => /original ZZT worlds/.test(c.text)))
    expect(at).toBeGreaterThan(0)
    const body = blocks[at + 1]
    expect(body?.kind).toBe('paragraph')
    if (body?.kind !== 'paragraph') return
    const text = body.content.map((c) => c.text).join('')
    expect(text).toMatch(/Town, Caves, Dungeons and Underground City, plus the Tour, are not included/)
    expect(text).toMatch(/1997 licence/)
    expect(text).toMatch(/complete, unaltered archive/)
    expect(text).not.toMatch(/\bfree\b|freeware|public domain/i)
    // About & licences is reachable from the editor too, so it names the File menu command and the Home button.
    expect(body.content).toContainEqual({ kind: 'strong', text: 'File › Open…' })
    expect(text).toMatch(/File › Open… \(Ctrl\+O, or ⌘O on a Mac\)/)
    expect(body.content).toContainEqual({ kind: 'strong', text: 'Open a .ZZT file…' })
    expect(text).toMatch(/Open a \.ZZT file… on the Home screen/)
    expect(body.content).toContainEqual({ kind: 'link', text: 'Museum of ZZT', href: 'https://museumofzzt.com/file/view/zzt/' })
  })

  it('names the real File menu command and its shortcut in the notices', () => {
    const file = MENUS.find((m) => m.id === 'file')
    expect(file?.label).toBe('File')
    expect(file?.items).toContainEqual({ cmd: 'file.open', label: 'Open…' })
    const registry = new CommandRegistry({ getState: createAppStore().getState, platform: 'other' })
    registerFileCommands(registry)
    const [first] = registry.keysFor('file.open', 'modern')
    expect(formatKeySpec(first, 'other')).toBe('Ctrl+O')
    expect(formatKeySpec(first, 'mac')).toBe('⌘O')
    expect(NOTICES_MD).toContain(`**File › Open…** (${formatKeySpec(first, 'other')}, or ${formatKeySpec(first, 'mac')} on a Mac)`)
  })
})
