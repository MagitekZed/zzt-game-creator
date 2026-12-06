/**
 * UI scale (UI-SPEC §21 "root font scaling", xp-29, r4-3, r4-4): every font
 * size in the UI's CSS follows --ui-scale, through a --t-* token or
 * calc(Npx * var(--ui-scale)). A bare px font size stays 13 px at 125 %
 * while the text around it grows. The allow-list holds the sizes that must
 * not scale: the code editor's own fonts (the DOS font is exactly 16 px, one
 * font pixel per CSS pixel, like --t-code) and marks drawn in the world map's
 * own zoomed space (board zoom and map zoom are independent of the UI scale).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(process.cwd(), 'src/ui')

/** `file: declaration` pairs that keep a fixed px size on purpose (see the module comment). */
const ALLOWED = new Set([
  "code/CodePanel.module.css: font: 400 14px/20px 'JetBrains Mono', 'ZGC CP437', var(--font-mono)",
  'code/CodePanel.module.css: font-size: 16px',
  'boards/map/WorldMap.module.css: font: 700 10px var(--font-ui)',
  'boards/map/WorldMap.module.css: font: 600 12px/1 var(--font-ui)',
])

function cssFiles(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...cssFiles(p))
    else if (e.name.endsWith('.css')) out.push(p)
  }
  return out
}

/** `font` / `font-size` declarations whose value has a px size outside var() and calc(). */
function unscaledFontSizes(css: string): string[] {
  const bad: string[] = []
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const m of text.matchAll(/(?:^|[;{\s])(font(?:-size)?)\s*:\s*([^;}]*)/g)) {
    let value = m[2]
    // Drop var(...) and calc(...) (nested parentheses included), innermost first.
    for (let prev = ''; prev !== value; ) {
      prev = value
      value = value.replace(/(?:var|calc|min|max|clamp)\([^()]*\)/g, '')
    }
    if (/\d(?:\.\d+)?px/.test(value)) bad.push(`${m[1]}: ${m[2].trim()}`)
  }
  return bad
}

describe('UI scale: no bare px font sizes in the UI CSS (r4-3, r4-4)', () => {
  it('the guard catches a bare size and accepts tokens and scaled calc()', () => {
    expect(unscaledFontSizes('.a { font: 500 13px/18px var(--font-ui); }')).toHaveLength(1)
    expect(unscaledFontSizes('.a { font-size: 10px; }')).toHaveLength(1)
    expect(unscaledFontSizes('.a { font: var(--t-body); }')).toEqual([])
    expect(unscaledFontSizes('.a { font: 600 calc(13px * var(--ui-scale))/calc(16px * var(--ui-scale)) var(--font-mono); }')).toEqual([])
    expect(unscaledFontSizes('.a { font-weight: 600; letter-spacing: 1px; }')).toEqual([])
  })

  it('every font size follows --ui-scale, except the allow-listed fixed ones', () => {
    const offenders: string[] = []
    const allowedSeen = new Set<string>()
    for (const file of cssFiles(ROOT)) {
      for (const d of unscaledFontSizes(readFileSync(file, 'utf8'))) {
        const entry = `${relative(ROOT, file).split(sep).join('/')}: ${d}`
        if (ALLOWED.has(entry)) allowedSeen.add(entry)
        else offenders.push(entry)
      }
    }
    expect(offenders).toEqual([])
    // A stale allow-list entry (the rule was changed or removed) must be dropped.
    expect([...allowedSeen].sort()).toEqual([...ALLOWED].sort())
  })
})
