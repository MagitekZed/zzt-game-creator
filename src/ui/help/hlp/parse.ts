/**
 * ZZT .HLP markup, exactly as ZZT's text window reads it
 * (TXTWIND.PAS › TextWindowDrawLine, TextWindowSelect, TextWindowOpenFile;
 * docs/research/03-zzt-oop.md §13.3–13.4):
 *
 * - `$text`          centred heading (white on blue in ZZT).
 * - `!target;text`   hyperlink: shows `text` after a ► arrow. A target that
 *                    starts with `-` opens another help file (`!-lang;…`);
 *                    otherwise ZZT jumps to the first line that starts with
 *                    `:target` (case-insensitive prefix match). Without `;` the
 *                    whole line, `!` included, is shown.
 * - `:label;text`    anchor: shows `text` (white). Without `;` the whole line
 *                    is shown.
 * - `@title`         on the first line: the window title (object text
 *                    windows); a line that is exactly `@` ends the file
 *                    (ZZT.DAT resources).
 * - anything else    plain text (yellow on blue in ZZT).
 *
 * Pure functions, no DOM.
 */

export type HlpLineKind = 'text' | 'blank' | 'centred' | 'link' | 'label'

export interface HlpLine {
  /** 0-based index into HlpDoc.lines. */
  readonly index: number
  /** The line exactly as stored. */
  readonly raw: string
  readonly kind: HlpLineKind
  /** What ZZT displays (markup removed). */
  readonly text: string
  /** Link target (text between `!` and `;`, first 20 characters) or label name (between `:` and `;`). */
  readonly target?: string
  /** For links to another file (`!-name;…`): the upper-case file stem, e.g. 'LANG'. */
  readonly file?: string
}

export interface HlpDoc {
  /** `@title` from the first line, or null. */
  readonly title: string | null
  readonly lines: readonly HlpLine[]
}

/** ZZT's hyperlink buffer is a string[20]: the target is cut to 20 characters before `;` is looked for (03 §13.4). */
export const HLP_LINK_MAX = 20

function classify(raw: string, index: number): HlpLine {
  if (raw.length === 0) return { index, raw, kind: 'blank', text: '' }
  const first = raw[0]
  if (first === '$') return { index, raw, kind: 'centred', text: raw.slice(1) }
  if (first === '!') {
    const semi = raw.indexOf(';')
    const text = semi >= 0 ? raw.slice(semi + 1) : raw
    let target = raw.slice(1, 1 + HLP_LINK_MAX)
    const cut = target.indexOf(';')
    if (cut >= 0) target = target.slice(0, cut)
    const file = target.startsWith('-') ? target.slice(1).toUpperCase().replace(/\.HLP$/, '') : undefined
    return { index, raw, kind: 'link', text, target, ...(file !== undefined ? { file } : {}) }
  }
  if (first === ':') {
    const semi = raw.indexOf(';')
    const text = semi >= 0 ? raw.slice(semi + 1) : raw
    const target = semi >= 0 ? raw.slice(1, semi) : raw.slice(1)
    return { index, raw, kind: 'label', text, target }
  }
  return { index, raw, kind: 'text', text: raw }
}

/** Parse a help file (LF or CR LF line ends). */
export function parseHlp(source: string): HlpDoc {
  const rawLines = source.replace(/\r\n?/g, '\n').split('\n')
  let title: string | null = null
  let start = 0
  if (rawLines.length > 0 && rawLines[0].startsWith('@') && rawLines[0] !== '@') {
    title = rawLines[0].slice(1)
    start = 1
  }
  const lines: HlpLine[] = []
  for (let i = start; i < rawLines.length; i++) {
    const raw = rawLines[i]
    if (raw === '@') break
    lines.push(classify(raw, lines.length))
  }
  return { title, lines }
}

/**
 * The line a same-file hyperlink jumps to (TextWindowSelect): the first line
 * whose start equals `:` + target, compared case-insensitively. -1 if none
 * (or for an empty target, which ZZT reads as garbage).
 */
export function findLabelLine(doc: HlpDoc, target: string): number {
  if (target === '') return -1
  const want = `:${target}`.toUpperCase()
  for (const line of doc.lines) {
    if (line.raw.length >= want.length && line.raw.slice(0, want.length).toUpperCase() === want) return line.index
  }
  return -1
}

function trimBlank(lines: readonly HlpLine[]): HlpLine[] {
  let a = 0
  let b = lines.length
  while (a < b && lines[a].kind === 'blank') a++
  while (b > a && lines[b - 1].kind === 'blank') b--
  return lines.slice(a, b)
}

/**
 * The lines of a labelled section: from the label line that a link to
 * `target` reaches up to (not including) the next named label line.
 * Empty when the label does not exist.
 */
export function hlpLabelSection(doc: HlpDoc, target: string): HlpLine[] {
  const start = findLabelLine(doc, target)
  if (start < 0) return []
  let end = doc.lines.length
  for (let i = start + 1; i < doc.lines.length; i++) {
    const l = doc.lines[i]
    if (l.kind === 'label' && (l.target ?? '') !== '') {
      end = i
      break
    }
  }
  return trimBlank(doc.lines.slice(start, end))
}

/** Normalised heading text for matching and anchors ('Solid and Normal Walls' → 'solid and normal walls'). */
function headingKey(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}

/**
 * The lines under a `$heading` up to (not including) the next `$` line.
 * Empty when the heading does not exist.
 */
export function hlpHeadingSection(doc: HlpDoc, heading: string): HlpLine[] {
  const key = headingKey(heading)
  const start = doc.lines.findIndex((l) => l.kind === 'centred' && headingKey(l.text) === key)
  if (start < 0) return []
  let end = doc.lines.length
  for (let i = start + 1; i < doc.lines.length; i++) {
    if (doc.lines[i].kind === 'centred') {
      end = i
      break
    }
  }
  return trimBlank(doc.lines.slice(start, end))
}

/** Anchor id of a heading ('h:solid-and-normal-walls'). */
export function headingAnchor(text: string): string {
  return `h:${headingKey(text).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`
}

/** Anchor id of a label line ('lions'), lower case. */
export function labelAnchor(target: string): string {
  return target.toLowerCase()
}

/** The plain text of a document (search index, tests). */
export function hlpPlainText(lines: readonly HlpLine[]): string {
  return lines
    .filter((l) => l.kind !== 'blank')
    .map((l) => l.text.trim())
    .join('\n')
}
