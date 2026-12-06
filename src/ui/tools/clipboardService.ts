/**
 * Clipboard service (UI-SPEC §8.2, §8.5, §25.11; WP3).
 *
 * - The **in-memory clip is the source of truth** for this tab. Copy/Cut
 *   also mirror it to `localStorage['zgc.clip']` (cross-tab) and to the
 *   system clipboard through the `copy`/`cut` event's clipboardData:
 *   `text/html` = `<pre data-zgc-clip="base64(json)">ART</pre>` and
 *   `text/plain` = ART (CP437 glyphs as Unicode rows joined by "\n").
 * - Paste reads the `paste` event's clipboardData (never
 *   navigator.clipboard.read, which prompts). Order: `data-zgc-clip` →
 *   internal / localStorage clip → `text/plain`. Refinement: when the
 *   system text differs from the internal clip's ART (the user copied text
 *   elsewhere afterwards), the text wins.
 * - Plain text becomes a **text float**: each character a text tile in the
 *   current text colour, newline = next row, cut at 60 × 25, unmappable
 *   characters skipped (toast with the count). In Text mode it is typed line
 *   by line instead (§7.8).
 *
 * Stat identity (state/identity.ts): a Copy (and Ctrl+C of a float's clip)
 * carries none, so pasting it makes new stats running new programs. A Cut
 * marks its clip with a fresh token (`cut.token`) that it registers with the
 * world the Cut produced (identity.registerCut), and keeps the cut stats'
 * identities, also in the encoded clip (localStorage and the system
 * clipboard: Ctrl+X then Ctrl+V goes through the decoded text/html clip).
 * Every paste path ends in editor.pasteFloat, which keeps them only while
 * that Cut is in effect in this document's history and no earlier paste of
 * it that put the stats back is (identity.cutIsPastable): the first paste of
 * a Cut puts the same stats back, so their ignores and code tabs follow them,
 * also onto another board; a second paste, a paste after undoing the Cut, or
 * one in another tab or after a reload is a copy.
 *
 * Keyboard flow: the edit.copy / edit.cut / edit.paste commands do the
 * in-memory work and return false for key presses, so the browser goes on to
 * fire the native copy / cut / paste event that this service handles (the
 * dispatcher only preventDefaults handled keys). From menus they use
 * `document.execCommand('copy')` when available; paste from a menu uses the
 * in-memory clip. The custom web format (`web application/x-zgc-tiles+json`)
 * is not written: it could only be read back with navigator.clipboard.read.
 */

import type { Board, Stat } from '../../core/model'
import { BOARD_HEIGHT, BOARD_TILES, BOARD_WIDTH } from '../../core/model'
import { E, getElement } from '../../core/elements'
import { CP437_TO_UNICODE, unicodeCharToCp437 } from '../../core/cp437'
import { createBoardInfo, createPlayerStat } from '../../core/create'
import { tileGlyph } from '../../core/render'
import type { Clip, ClipStat } from '../../core/ops'
import { textElementForFg } from '../../state/slices/editor'
import { IDENTITY_TOKEN, clipWithoutIdentity, mintId, registerCut } from '../../state/identity'
import type { KeyEventLike } from '../../state/commands'
import type { ToolClip } from './floatOps'
import { asToolClip, copySelectionClip } from './floatOps'
import { ensureToolsLayer, isBoardKeyEvent } from './keyLayer'
import { commitFloatChecked, deleteSelection } from './selectionService'
import type { GetState } from './shared'
import { currentBoard, refuseIfReadOnly } from './shared'
import { typeTextLines } from './textMode'

export const CLIP_STORAGE_KEY = 'zgc.clip'
const CLIP_VERSION = 1

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

function bytesToB64(u8: Uint8Array): string {
  let s = ''
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i])
  return btoa(s)
}

function b64ToBytes(b64: string): Uint8Array {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff
  return out
}

/** Latin-1-safe base64 of a JS string whose code units are all <= 0xFF (JSON of a clip is). */
function latin1ToB64(s: string): string {
  return btoa(s)
}

interface ClipJson {
  readonly v: number
  readonly w: number
  readonly h: number
  readonly x: number
  readonly y: number
  readonly mask: string
  readonly elements: string
  readonly colors: string
  readonly stats: readonly ClipStat[]
  readonly source?: { readonly worldId: string; readonly boardIndex: number }
  readonly playerCell?: number
  /** A Cut: its token (its stats keep their `id` / `pid`, see the module comment). */
  readonly cut?: { readonly token: string }
}

/** JSON for a clip (localStorage / data-zgc-clip). Code stays a ByteString (all code units <= 0xFF). Identities only for a Cut. */
export function encodeClip(clip: Clip): string {
  const t = clip as ToolClip
  const cut = t.cut !== undefined
  const j: ClipJson = {
    v: CLIP_VERSION,
    w: clip.w,
    h: clip.h,
    x: clip.x,
    y: clip.y,
    mask: bytesToB64(clip.mask),
    elements: bytesToB64(clip.elements),
    colors: bytesToB64(clip.colors),
    stats: clip.stats.map((s) => {
      const { id, pid, ...rest } = s
      return cut ? { ...rest, ...(id !== undefined ? { id } : {}), ...(pid !== undefined ? { pid } : {}) } : rest
    }),
    ...(t.source ? { source: { worldId: t.source.worldId, boardIndex: t.source.boardIndex } } : {}),
    ...(t.playerCell !== undefined ? { playerCell: t.playerCell } : {}),
    ...(t.cut ? { cut: { token: t.cut.token } } : {}),
  }
  return JSON.stringify(j)
}

const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi

function decodeStat(raw: unknown, n: number, w: number, h: number, k: number): ClipStat | null {
  if (typeof raw !== 'object' || raw === null) return null
  const s = raw as Record<string, unknown>
  const int16 = (v: unknown): boolean => isInt(v, -0x8000, 0x7fff)
  const byte = (v: unknown): boolean => isInt(v, 0, 255)
  if (!isInt(s.dx, 0, w - 1) || !isInt(s.dy, 0, h - 1)) return null
  if (!int16(s.stepX) || !int16(s.stepY) || !int16(s.cycle) || !int16(s.dataPos)) return null
  if (!byte(s.p1) || !byte(s.p2) || !byte(s.p3) || !byte(s.underElement) || !byte(s.underColor)) return null
  if (!isInt(s.follower, -0x8000, n - 1) || !isInt(s.leader, -0x8000, n - 1) || !isInt(s.bindTo, -1, k - 1)) return null
  if (typeof s.code !== 'string' || s.code.length > 0x7fff || [...s.code].some((c) => c.charCodeAt(0) > 0xff)) return null
  return {
    dx: s.dx as number,
    dy: s.dy as number,
    sourceIndex: isInt(s.sourceIndex, 0, 0x7fff) ? s.sourceIndex : 0,
    stepX: s.stepX as number,
    stepY: s.stepY as number,
    cycle: s.cycle as number,
    p1: s.p1 as number,
    p2: s.p2 as number,
    p3: s.p3 as number,
    follower: s.follower as number,
    leader: s.leader as number,
    underElement: s.underElement as number,
    underColor: s.underColor as number,
    dataPos: s.dataPos as number,
    code: s.code,
    bindTo: s.bindTo as number,
    sharedOutside: s.sharedOutside === true,
    ...(typeof s.id === 'string' && IDENTITY_TOKEN.test(s.id) ? { id: s.id } : {}),
    ...(typeof s.pid === 'string' && IDENTITY_TOKEN.test(s.pid) ? { pid: s.pid } : {}),
  }
}

/** Parse and validate a clip JSON (never throws; null when malformed). */
export function decodeClip(json: string): ToolClip | null {
  try {
    const j = JSON.parse(json) as Partial<ClipJson>
    if (j.v !== CLIP_VERSION || !isInt(j.w, 1, BOARD_WIDTH) || !isInt(j.h, 1, BOARD_HEIGHT)) return null
    if (!isInt(j.x, -100, 200) || !isInt(j.y, -100, 200)) return null
    if (typeof j.mask !== 'string' || typeof j.elements !== 'string' || typeof j.colors !== 'string' || !Array.isArray(j.stats)) return null
    const n = j.w * j.h
    const mask = b64ToBytes(j.mask)
    const elements = b64ToBytes(j.elements)
    const colors = b64ToBytes(j.colors)
    if (mask.length !== n || elements.length !== n || colors.length !== n) return null
    const stats: ClipStat[] = []
    for (let k = 0; k < j.stats.length; k++) {
      const s = decodeStat(j.stats[k], j.stats.length, j.w, j.h, k)
      if (!s) return null
      stats.push(s)
    }
    const src = j.source
    const source = src && typeof src.worldId === 'string' && isInt(src.boardIndex, 0, 255) ? { worldId: src.worldId, boardIndex: src.boardIndex } : undefined
    const cut = j.cut && typeof j.cut.token === 'string' && IDENTITY_TOKEN.test(j.cut.token) ? { token: j.cut.token } : undefined
    const decoded: ToolClip = {
      w: j.w,
      h: j.h,
      x: j.x,
      y: j.y,
      mask,
      elements,
      colors,
      stats,
      ...(source ? { source } : {}),
      playerCell: isInt(j.playerCell, -1, n - 1) ? j.playerCell : -1,
      ...(cut ? { cut } : {}),
    }
    // Identities mean something only for a Cut.
    return cut ? decoded : clipWithoutIdentity(decoded)
  } catch {
    return null
  }
}

/** A throw-away board holding the clip at (1, 1), for rendering it with core tileGlyph (ART, float previews). */
export function clipPreviewBoard(clip: Clip): Board {
  const elements = new Uint8Array(BOARD_TILES)
  const colors = new Uint8Array(BOARD_TILES)
  for (let cy = 0; cy < Math.min(clip.h, BOARD_HEIGHT); cy++) {
    for (let cx = 0; cx < Math.min(clip.w, BOARD_WIDTH); cx++) {
      const ci = cy * clip.w + cx
      if (!clip.mask[ci]) continue
      elements[cy * BOARD_WIDTH + cx] = clip.elements[ci]
      colors[cy * BOARD_WIDTH + cx] = clip.colors[ci]
    }
  }
  // The player stat sits off the playfield so no cell is mistaken for it.
  const stats: Stat[] = [createPlayerStat(0, 0)]
  for (const s of clip.stats) {
    stats.push({
      x: s.dx + 1,
      y: s.dy + 1,
      stepX: s.stepX,
      stepY: s.stepY,
      cycle: s.cycle,
      p1: s.p1,
      p2: s.p2,
      p3: s.p3,
      follower: -1,
      leader: -1,
      underElement: s.underElement,
      underColor: s.underColor,
      dataPos: s.dataPos,
      code: s.code,
      bindIndex: 0,
    })
  }
  return { title: '', elements, colors, info: createBoardInfo(), stats }
}

/** ART: the clip's glyphs as Unicode rows (unselected cells and Empty are spaces). */
export function clipArt(clip: Clip): string {
  const board = clipPreviewBoard(clip)
  const rows: string[] = []
  for (let cy = 0; cy < clip.h; cy++) {
    let row = ''
    for (let cx = 0; cx < clip.w; cx++) {
      const ci = cy * clip.w + cx
      if (!clip.mask[ci] || clip.elements[ci] === E.EMPTY) {
        row += ' '
        continue
      }
      const g = cx < BOARD_WIDTH && cy < BOARD_HEIGHT ? tileGlyph(board, cx + 1, cy + 1) : { char: getElement(clip.elements[ci], 'editor').char }
      row += g.char === 0 ? ' ' : CP437_TO_UNICODE[g.char]
    }
    rows.push(row.replace(/\s+$/u, ''))
  }
  return rows.join('\n')
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function clipHtml(clip: Clip, art: string = clipArt(clip)): string {
  return `<pre data-zgc-clip="${latin1ToB64(encodeClip(clip))}">${escapeHtml(art)}</pre>`
}

/** Extract a clip from pasted HTML (`data-zgc-clip`), or null. */
export function parseClipHtml(html: string): ToolClip | null {
  const m = /data-zgc-clip="([A-Za-z0-9+/=]+)"/.exec(html)
  if (!m) return null
  try {
    return decodeClip(atob(m[1]))
  } catch {
    return null
  }
}

function normalizeNewlines(s: string): string {
  return s.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gmu, '').replace(/\n+$/u, '')
}

/**
 * Plain text → a text clip (§8.5): each character a text tile of
 * `textElement`, newline = next row, cut at 60 × 25; characters without a
 * CP437 equivalent are skipped (their cells stay unselected).
 */
export function textToClip(text: string, textElement: number): { clip: ToolClip; skipped: number } | null {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/u, '').split('\n').slice(0, BOARD_HEIGHT)
  const rows = lines.map((l) => Array.from(l).slice(0, BOARD_WIDTH))
  const w = Math.max(0, ...rows.map((r) => r.length))
  const h = rows.length
  if (w === 0 || h === 0) return null
  const mask = new Uint8Array(w * h)
  const elements = new Uint8Array(w * h)
  const colors = new Uint8Array(w * h)
  let skipped = 0
  rows.forEach((row, cy) => {
    row.forEach((ch, cx) => {
      const b = unicodeCharToCp437(ch)
      if (b === undefined) {
        skipped++
        return
      }
      const ci = cy * w + cx
      mask[ci] = 1
      elements[ci] = textElement
      colors[ci] = b
    })
  })
  return { clip: { w, h, x: 1, y: 1, mask, elements, colors, stats: [], playerCell: -1 }, skipped }
}

// ---------------------------------------------------------------------------
// The clipboard (in-memory + localStorage mirror)
// ---------------------------------------------------------------------------

interface ClipEntry {
  readonly clip: ToolClip
  readonly art: string
  readonly ts: number
}

let internal: ClipEntry | null = null
/** A clip waiting for the next native copy/cut event to be written to the system clipboard. */
let pendingWrite: { entry: ClipEntry; at: number } | null = null
let pendingPaste: { inPlace: boolean; timer: ReturnType<typeof setTimeout> | null } | null = null

/** Pending system writes expire (the browser fires the copy event right after the key press). */
const PENDING_WRITE_MS = 1000
/** If no paste event arrives after Ctrl+V (some browsers skip it), paste the in-memory clip. */
export const PASTE_FALLBACK_MS = 150

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** Store a clip as the clipboard (in-memory + localStorage mirror). */
export function setClipboardClip(clip: ToolClip): void {
  const entry: ClipEntry = { clip, art: clipArt(clip), ts: Date.now() }
  internal = entry
  try {
    storage()?.setItem(CLIP_STORAGE_KEY, JSON.stringify({ ts: entry.ts, clip: encodeClip(clip) }))
  } catch {
    // Quota or privacy mode: the in-memory clip still works in this tab.
  }
}

/** The newest clip: this tab's, or one copied later in another tab (localStorage). */
export function clipboardEntry(): ClipEntry | null {
  let best = internal
  try {
    const raw = storage()?.getItem(CLIP_STORAGE_KEY)
    if (raw) {
      const j = JSON.parse(raw) as { ts?: unknown; clip?: unknown }
      if (typeof j.ts === 'number' && typeof j.clip === 'string' && (!best || j.ts > best.ts)) {
        const clip = decodeClip(j.clip)
        if (clip) best = { clip, art: clipArt(clip), ts: j.ts }
      }
    }
  } catch {
    // Ignore unreadable mirrors.
  }
  return best
}

export function clipboardClip(): ToolClip | null {
  return clipboardEntry()?.clip ?? null
}

export function hasClipboardClip(): boolean {
  return clipboardEntry() !== null
}

/** Forget the clipboard (tests; "Close world" may also call it). */
export function resetClipboard(opts: { storage?: boolean } = {}): void {
  internal = null
  pendingWrite = null
  if (pendingPaste?.timer) clearTimeout(pendingPaste.timer)
  pendingPaste = null
  if (opts.storage) {
    try {
      storage()?.removeItem(CLIP_STORAGE_KEY)
    } catch {
      // ignore
    }
  }
}

// ---------------------------------------------------------------------------
// Copy / cut / paste (commands)
// ---------------------------------------------------------------------------

/** Copy the selection (or the float's clip) to the clipboard. `cut` also deletes the selection (one undo step). */
export function copyToClipboard(get: GetState, opts: { cut?: boolean } = {}): ToolClip | null {
  const s = get()
  const sel = s.editor.selection
  let clip: ToolClip | null = null
  if (sel && sel.bounds) {
    const copied = copySelectionClip(currentBoard(s), sel, { worldId: s.doc.worldId, boardIndex: s.editor.boardIndex })
    // A Cut keeps the stats' identities for its first paste while it is in effect; a Copy is new stats.
    clip = opts.cut ? { ...copied, cut: { token: mintId() } } : clipWithoutIdentity(copied)
  } else if (s.editor.float) {
    // Copying a float's clip copies: never the float's own stats.
    const f = asToolClip(s.editor.float.clip)
    clip = f ? clipWithoutIdentity(f) : null
  }
  if (!clip) return null
  setClipboardClip(clip)
  pendingWrite = { entry: internal as ClipEntry, at: Date.now() }
  if (opts.cut && sel && sel.bounds) {
    if (refuseIfReadOnly(get)) return clip
    const before = get().doc.world
    deleteSelection(get, sel, `Cut ${clip.w}×${clip.h}`)
    // The Cut's token is pastable only while the world it produced stands (undo of the Cut ends it).
    if (clip.cut && get().doc.world !== before) registerCut(clip.cut.token, get().doc.world)
  }
  const n = clip.stats.length
  get().view.showHud({ text: `${opts.cut ? 'Cut' : 'Copied'} ${clip.w} × ${clip.h}${n ? ` · ${n} stat${n === 1 ? '' : 's'}` : ''}`, kind: 'info', durationMs: 1200 })
  return clip
}

/** Ask the browser to fire a copy event now (menu / palette invocations). */
export function requestSystemCopy(): boolean {
  try {
    if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    // A menu copy that did not reach the clipboard must not linger.
    pendingWrite = null
  }
}

/** Start a float from a clip (commits an existing float first: Ctrl+V while floating stamps, §8.3). */
export function pasteClipAsFloat(get: GetState, clip: ToolClip, opts: { inPlace?: boolean; at?: { x: number; y: number } } = {}): boolean {
  if (refuseIfReadOnly(get)) return false
  if (get().editor.float && !commitFloatChecked(get)) return false
  const at = opts.inPlace ? { x: clip.x, y: clip.y } : opts.at
  const ok = get().editor.pasteFloat(clip, at ? { at } : {})
  if (ok) {
    ensureToolsLayer(get)
    get().view.showHud({ text: 'Floating · arrows move · Enter places · Esc cancels · T skip empty · U under', kind: 'info', durationMs: 2400 })
  }
  return ok
}

/** Paste the in-memory / cross-tab clip (menus, palette, and the key fallback). */
export function pasteFromClipboard(get: GetState, opts: { inPlace?: boolean } = {}): boolean {
  const clip = clipboardClip()
  if (!clip) {
    get().view.showHud({ text: 'Nothing to paste yet: copy some tiles first (Ctrl+C).', kind: 'info' })
    return false
  }
  return pasteClipAsFloat(get, clip, opts)
}

/**
 * Ctrl+V / Ctrl+Shift+V pressed on the board: remember the request and let
 * the browser fire its paste event; if none arrives, paste the in-memory clip.
 */
export function beginKeyPaste(get: GetState, inPlace: boolean): void {
  if (pendingPaste?.timer) clearTimeout(pendingPaste.timer)
  const timer = setTimeout(() => {
    pendingPaste = null
    if (get().editor.mode === 'text') return
    pasteFromClipboard(get, { inPlace })
  }, PASTE_FALLBACK_MS)
  pendingPaste = { inPlace, timer }
}

// ---------------------------------------------------------------------------
// Native clipboard events
// ---------------------------------------------------------------------------

export interface ClipboardDataLike {
  getData(type: string): string
  setData(type: string, data: string): void
}

export interface ClipboardEventLike {
  readonly clipboardData: ClipboardDataLike | null
  readonly target?: EventTarget | null
  preventDefault(): void
}

function fromBoard(ev: ClipboardEventLike, get: GetState): boolean {
  const k: KeyEventLike & { target?: unknown } = { key: '', code: '', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, target: ev.target ?? null }
  return isBoardKeyEvent(k, get)
}

/** `copy` / `cut` event: write the pending clip to the system clipboard (text/html + text/plain). */
export function handleCopyEvent(ev: ClipboardEventLike, get: GetState): boolean {
  const p = pendingWrite
  if (!p || Date.now() - p.at > PENDING_WRITE_MS) {
    pendingWrite = null
    return false
  }
  if (!fromBoard(ev, get) || !ev.clipboardData) return false
  pendingWrite = null
  try {
    ev.clipboardData.setData('text/plain', p.entry.art)
    ev.clipboardData.setData('text/html', clipHtml(p.entry.clip, p.entry.art))
  } catch {
    return false
  }
  ev.preventDefault()
  return true
}

/** `paste` event on the board: tiles (data-zgc-clip / clipboard), or text (Text mode types it; otherwise a text float). */
export function handlePasteEvent(ev: ClipboardEventLike, get: GetState): boolean {
  if (!fromBoard(ev, get)) return false
  const request = pendingPaste
  if (request?.timer) clearTimeout(request.timer)
  pendingPaste = null
  const inPlace = request?.inPlace ?? false
  const dt = ev.clipboardData
  const html = dt ? safeGet(dt, 'text/html') : ''
  const text = dt ? safeGet(dt, 'text/plain') : ''
  const s = get()
  const tiles = html ? parseClipHtml(html) : null

  if (s.editor.mode === 'text' && !tiles && text) {
    ev.preventDefault()
    typeTextLines(get, text)
    return true
  }
  let clip: ToolClip | null = tiles
  if (!clip) {
    const entry = clipboardEntry()
    if (entry && (!text || normalizeNewlines(text) === normalizeNewlines(entry.art))) clip = entry.clip
  }
  if (!clip && text) {
    const t = textToClip(text, textElementForFg(s.editor.choice.fg))
    if (t) {
      clip = t.clip
      if (t.skipped > 0) {
        s.view.toast({ kind: 'info', message: `${t.skipped} character${t.skipped === 1 ? '' : 's'} with no ZZT equivalent ${t.skipped === 1 ? 'was' : 'were'} skipped.` })
      }
    }
  }
  if (!clip) return false
  ev.preventDefault()
  pasteClipAsFloat(get, clip, { inPlace })
  return true
}

function safeGet(dt: ClipboardDataLike, type: string): string {
  try {
    return dt.getData(type) ?? ''
  } catch {
    return ''
  }
}

/** Listen for copy / cut / paste on the document (installed once by installToolServices). */
export function installClipboardListeners(target: Pick<Document, 'addEventListener' | 'removeEventListener'>, get: GetState): () => void {
  const onCopy = (e: Event): void => {
    handleCopyEvent(e as unknown as ClipboardEventLike, get)
  }
  const onPaste = (e: Event): void => {
    handlePasteEvent(e as unknown as ClipboardEventLike, get)
  }
  target.addEventListener('copy', onCopy)
  target.addEventListener('cut', onCopy)
  target.addEventListener('paste', onPaste)
  return () => {
    target.removeEventListener('copy', onCopy)
    target.removeEventListener('cut', onCopy)
    target.removeEventListener('paste', onPaste)
  }
}
