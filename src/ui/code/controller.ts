/**
 * The ZZT-OOP editor controller: owns the CodeMirror view, keeps it in step
 * with the document (UI-SPEC §11.11) and exposes the editor operations the
 * panel and commands use.
 *
 * Sync rules:
 * - Typing is pushed to the store 300 ms after the last change, inside the
 *   session transaction (session.ts). Blur pushes at once and seals after
 *   2 s; a buffer switch or unmount seals immediately.
 * - When the program changes in the store for any other reason (undo/redo,
 *   rename, Inspector, quick fix), the editor reloads it with a fresh state
 *   (CodeMirror's own undo history restarts), keeping the caret line.
 * - Each buffer's editor state (caret, scroll, local undo) is cached and
 *   restored on return while its program is unchanged.
 */

import { Compartment, EditorSelection, EditorState, Prec } from '@codemirror/state'
import type { Extension, Text } from '@codemirror/state'
import { EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, placeholder } from '@codemirror/view'
import type { ViewUpdate } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, moveLineDown, moveLineUp } from '@codemirror/commands'
import { openSearchPanel, search, searchKeymap, selectNextOccurrence } from '@codemirror/search'
import { acceptCompletion, completionStatus } from '@codemirror/autocomplete'
import { forceLinting, lintKeymap, nextDiagnostic, previousDiagnostic } from '@codemirror/lint'
import type { ByteString, World } from '../../core/model'
import type { OopLintOptions, OopSuppression } from '../../core/oop/lint'
import { codeOwner } from '../../core/oop/context'
import { toByteString, zztOopHighlighting, zztOopTheme } from '../../editor/zztOop'
import { ignoredIdsOnLine, ignoredLintSuppressions } from '../../state/validation/suppressions'
import type { RootState } from '../../state/store'
import type { CodeBufferRef, CodeReveal } from '../../state/slices/code'
import { bufferKey, changeBoardTable, remapBufferRef, sameRef } from '../../state/slices/code'
import type { BoardIndexTable } from '../../state/slices/history'
import { refuseIfEditLocked } from '../../state/slices/docLock'
import {
  analysisField,
  byteChips,
  convertInputFilter,
  currentProblems,
  diagnosticsChanged,
  flashField,
  flashLineEffect,
  hoverDocs,
  inputNoticeEffect,
  lineLengthMarks,
  markerGutter,
  musicField,
  relintEffect,
  setMusicEffect,
  setSuppressedEffect,
  suppressedField,
  tokenWidgets,
  zgcCompletion,
  zgcLinter,
  zgcTheme,
} from './cmExtensions'
import { LF_GLYPH, codeByteLength, codeToText, noticeText, textToCode } from './codeText'
import type { CodeSession, PushResult } from './session'
import type { CodeFix, CodeProblem, TextEdit } from './problems'
import { lineHash, problemsFor, suppressedLines, suppressionKey, suppressionsFor } from './problems'
import { definitionAt } from './navigation'
import type { CodeTarget, ProgramContext } from './navigation'
import { musicPlayer, musicQueueAt } from './music'
import type { MusicState } from './music'
import { STARTER_TEXT } from './templates'

/** Idle time before typing is pushed to the store. */
export const FLUSH_MS = 300
/** Idle time after blur before the session is sealed. */
export const SEAL_AFTER_BLUR_MS = 2000
/** Reveal highlight. */
export const FLASH_MS = 1200
/** HUD for an edit attempted in a program on a board that could not be read (opaque, read-only). */
export const HUD_OPAQUE_PROGRAM = 'This board could not be read completely, so it cannot be edited.'

export interface CaretInfo {
  /** 1-based. */
  readonly line: number
  readonly col: number
  readonly pos: number
  /** Characters of the caret's line counted against the window limit (after ';' on hyperlink lines). */
  readonly measured: number
  /** 42 (text), 37 (hyperlink), 43 (centred) or null (not shown in a window). */
  readonly limit: number | null
  /** The whole line is longer than 50 (cut). */
  readonly cut: boolean
  readonly lines: number
  /** Bytes the program stores (final CR included). */
  readonly bytes: number
  readonly empty: boolean
  readonly hasLf: boolean
}

export const EMPTY_CARET: CaretInfo = Object.freeze({ line: 1, col: 1, pos: 0, measured: 0, limit: null, cut: false, lines: 1, bytes: 0, empty: true, hasLf: false })

export interface ControllerHooks {
  readonly getState: () => RootState
  readonly subscribe: (listener: (s: RootState, prev: RootState) => void) => () => void
  readonly session: CodeSession
  onCaret(info: CaretInfo): void
  onProblems(problems: CodeProblem[]): void
  /** A short message for a toast (input conversions). */
  onNotice(text: string, kind?: 'info' | 'warning'): void
  /** A definition in another program (Ctrl+click / Alt+G). */
  onGoTo(target: CodeTarget & { ref: CodeBufferRef }): void
  onPushRefused(reason: PushResult): void
  onWhy(rule: string): void
  /** Ctrl+. — show quick fixes at the caret. */
  onQuickFix(): void
}

const NOT_TEXT = new Set(['@', '#', ':', "'", '/', '?'])

/** Caret and scroll per buffer, shared by every editor instance (panels remount on maximise). */
const CARET_MEMORY = new Map<string, { doc: Text; anchor: number; head: number; scrollTop: number }>()

function caretInfo(state: EditorState): CaretInfo {
  const doc = state.doc
  const head = state.selection.main.head
  const line = doc.lineAt(head)
  const text = line.text
  const first = text[0] ?? ''
  let measured = text.length
  // An empty line is a blank line in the text window: a text line too.
  let limit: number | null = text === '' ? 42 : null
  if (text !== '') {
    if (first === '!') {
      const semi = text.indexOf(';')
      measured = semi < 0 ? text.length : text.length - semi - 1
      limit = 37
    } else if (first === '$') {
      measured = text.length - 1
      limit = 43
    } else if (!NOT_TEXT.has(first) || (first === '@' && line.number > 1)) {
      limit = first === '@' ? null : 42
    }
  }
  const all = doc.toString()
  return {
    line: line.number,
    col: head - line.from + 1,
    pos: head,
    measured,
    limit,
    cut: limit !== null && text.length > 50,
    lines: doc.lines,
    bytes: codeByteLength(all),
    empty: doc.length === 0,
    hasLf: all.includes(LF_GLYPH),
  }
}

function ghostElement(): HTMLElement {
  const el = document.createElement('div')
  el.className = 'cm-zgc-ghost'
  el.textContent = `${STARTER_TEXT}\n\nTab inserts this starter.`
  return el
}

export class CodeEditorController {
  readonly view: EditorView
  private ref: CodeBufferRef | null = null
  /** The program bytes the editor was last in sync with (loaded or pushed). */
  private storeCode: ByteString = ''
  /** The editor text matching storeCode. */
  private syncedText = ''
  private flushTimer: ReturnType<typeof setTimeout> | null = null
  private sealTimer: ReturnType<typeof setTimeout> | null = null
  private flashTimer: ReturnType<typeof setTimeout> | null = null
  private relintTimer: ReturnType<typeof setTimeout> | null = null
  private readonly cache = new Map<string, { state: EditorState; code: ByteString }>()
  private readonly editable = new Compartment()
  private readonly label = new Compartment()
  private readonly extensions: Extension[]
  private readonly unsubscribe: Array<() => void> = []
  private refusedFor: string | null = null
  private musicKey: string | null = null
  private destroyed = false

  constructor(
    parent: HTMLElement,
    private readonly hooks: ControllerHooks,
  ) {
    const getContext = (): OopLintOptions | null => this.context()
    this.extensions = [
      this.editable.of([EditorState.readOnly.of(false), EditorView.editable.of(true)]),
      this.label.of(EditorView.contentAttributes.of({ 'aria-label': 'ZZT-OOP program' })),
      EditorView.contentAttributes.of({ spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off', translate: 'no' }),
      lineNumbers(),
      markerGutter({ playLine: (_v, line) => this.toggleMusic(line) }),
      highlightActiveLineGutter(),
      history(),
      drawSelection(),
      highlightActiveLine(),
      search({ top: true }),
      analysisField,
      musicField,
      flashField,
      suppressedField,
      byteChips,
      convertInputFilter,
      lineLengthMarks,
      tokenWidgets,
      zztOopHighlighting(),
      zztOopTheme,
      zgcTheme,
      zgcCompletion(getContext),
      hoverDocs(getContext),
      zgcLinter({
        context: (text) => this.lintContext(text),
        isExpert: () => this.hooks.getState().prefs.experience === 'expert',
        applyFix: (view, problem, fix) => this.applyFix(problem, fix, view),
        why: (rule) => this.hooks.onWhy(rule),
      }),
      placeholder(ghostElement()),
      Prec.highest(
        keymap.of([
          { key: 'Tab', run: (v) => this.tab(v) },
          { key: 'Escape', run: () => this.escape() },
          { key: 'Mod-.', run: () => (this.hooks.onQuickFix(), true) },
          { key: 'Mod-/', run: (v) => this.toggleQuote(v) },
        ]),
      ),
      keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, ...lintKeymap]),
      EditorView.updateListener.of((u) => this.onUpdate(u)),
      EditorView.domEventHandlers({
        mousedown: (event, view) => this.ctrlClick(event, view),
        // Read-only (a read-only tab, an opaque board): the text stays focusable and selectable, and an edit
        // attempt (typing, Backspace, Enter, paste, drop) is refused with a HUD like every other edit path
        // (Cut stays a copy, as CodeMirror makes it in a read-only editor).
        beforeinput: (event, view) => this.refuseDomEdit(event, view),
        paste: (event, view) => this.refuseDomEdit(event, view),
        drop: (event, view) => this.refuseDomEdit(event, view),
        // Push pending typing the moment focus leaves (synchronously, inside the board's pointerdown
        // focusBoard()), so the program edit is its own history entry before a stroke begins. CodeMirror
        // reports the blur itself only from a timer, after the stroke's transaction is already open.
        blur: () => {
          this.flush()
          return false
        },
      }),
    ]
    this.view = new EditorView({ parent, state: this.makeState('') })
    this.unsubscribe.push(
      hooks.subscribe((s, prev) => {
        if (s.doc.world !== prev.doc.world) {
          this.followRemap(prev.doc.world, s.doc.world, changeBoardTable(s, prev))
          this.scheduleRelint()
        }
        // Hidden here ("Ignore on this line") or in Problems ("Ignore"): both hide the finding everywhere.
        if (s.doc.meta.suppressions !== prev.doc.meta.suppressions || s.doc.meta.ignoredDiagnostics !== prev.doc.meta.ignoredDiagnostics) {
          this.refreshSuppressed()
          this.scheduleRelint(0)
        }
      }),
      musicPlayer().subscribe((m) => this.onMusic(m)),
    )
  }

  // -------------------------------------------------------------------------
  // Buffer and store sync
  // -------------------------------------------------------------------------

  get buffer(): CodeBufferRef | null {
    return this.ref
  }

  /** Show a program (or nothing). `code` is the program as stored now. */
  setBuffer(ref: CodeBufferRef | null, code: ByteString, readOnly: boolean, label: string): void {
    if (ref && this.ref && sameRef(ref, this.ref)) {
      this.setReadOnly(readOnly, label)
      this.syncExternal(code)
      return
    }
    if (this.ref) {
      this.flush()
      this.seal()
      this.cache.set(bufferKey(this.ref), { state: this.view.state, code: this.storeCode })
      this.remember()
      if (this.musicKey === bufferKey(this.ref)) musicPlayer().stop()
    }
    this.ref = ref
    this.refusedFor = null
    this.storeCode = code
    const cached = ref ? this.cache.get(bufferKey(ref)) : undefined
    if (cached && cached.code === code) {
      this.view.setState(cached.state)
      this.syncedText = cached.state.doc.toString()
    } else {
      this.syncedText = codeToText(code)
      this.view.setState(this.makeState(this.syncedText))
      this.recall()
    }
    this.setReadOnly(readOnly, label)
    this.refreshSuppressed()
    this.hooks.onCaret(caretInfo(this.view.state))
    this.hooks.onProblems(currentProblems(this.view.state))
  }

  /** The program changed in the store. */
  syncExternal(code: ByteString): void {
    if (code === this.storeCode) return
    this.storeCode = code
    const text = codeToText(code)
    const current = this.view.state.doc.toString()
    if (text === current) {
      this.syncedText = text
      return
    }
    // An external change (undo/redo, rename, Inspector…): reload, dropping unpushed typing.
    this.clearFlush()
    const line = Math.min(this.view.state.doc.lineAt(this.view.state.selection.main.head).number, Math.max(1, text.split('\n').length))
    const scrollTop = this.view.scrollDOM.scrollTop
    const fresh = this.makeState(text)
    this.syncedText = text
    this.view.setState(fresh.update({ selection: EditorSelection.cursor(fresh.doc.line(line).from) }).state)
    this.applyReadOnlyAgain()
    this.view.scrollDOM.scrollTop = scrollTop
    this.refreshSuppressed()
    this.hooks.onCaret(caretInfo(this.view.state))
  }

  /** Push pending typing to the store now. */
  flush(): void {
    this.clearFlush()
    const ref = this.ref
    if (!ref || this.destroyed) return
    const text = this.view.state.doc.toString()
    if (text === this.syncedText) return
    const { code } = textToCode(text)
    const r = this.hooks.session.push(ref, code)
    if (r === 'ok' || r === 'unchanged') {
      this.syncedText = text
      this.storeCode = code
      this.refusedFor = null
      return
    }
    if (this.refusedFor !== `${r}:${bufferKey(ref)}`) {
      this.refusedFor = `${r}:${bufferKey(ref)}`
      this.hooks.onPushRefused(r)
    }
  }

  /** Seal the editing session (one history entry). */
  seal(): void {
    if (this.sealTimer) clearTimeout(this.sealTimer)
    this.sealTimer = null
    this.hooks.session.seal()
  }

  destroy(): void {
    if (this.destroyed) return
    this.flush()
    this.seal()
    this.remember()
    this.destroyed = true
    for (const t of [this.flushTimer, this.sealTimer, this.flashTimer, this.relintTimer]) if (t) clearTimeout(t)
    for (const u of this.unsubscribe) u()
    if (this.musicKey) musicPlayer().stop()
    this.view.destroy()
  }

  // -------------------------------------------------------------------------
  // Operations
  // -------------------------------------------------------------------------

  focus(): void {
    this.view.focus()
  }

  text(): string {
    return this.view.state.doc.toString()
  }

  caret(): number {
    return this.view.state.selection.main.head
  }

  /** 0-based line of the caret. */
  caretLine(): number {
    return this.view.state.doc.lineAt(this.caret()).number - 1
  }

  get readOnly(): boolean {
    return this.view.state.readOnly
  }

  /** Put the caret at a 1-based line/column, scroll it into view and highlight the line. */
  reveal(at: CodeReveal): void {
    const doc = this.view.state.doc
    const line = doc.line(Math.max(1, Math.min(at.line, doc.lines)))
    const pos = Math.min(line.to, line.from + Math.max(0, (at.col ?? 1) - 1))
    const effects = [EditorView.scrollIntoView(pos, { y: 'center' })]
    const flash = at.flash !== false
    this.view.dispatch({ selection: EditorSelection.cursor(pos), effects: flash ? [...effects, flashLineEffect.of(line.number - 1)] : effects })
    if (flash) {
      if (this.flashTimer) clearTimeout(this.flashTimer)
      this.flashTimer = setTimeout(() => {
        if (!this.destroyed) this.view.dispatch({ effects: flashLineEffect.of(null) })
      }, FLASH_MS)
    }
  }

  /** Replace the selection with text (CP437 picker, templates). */
  insertText(text: string): void {
    if (this.readOnly) return this.refuseReadOnly()
    this.view.dispatch(this.view.state.replaceSelection(text), { userEvent: 'input.insert', scrollIntoView: true })
    this.view.focus()
  }

  /** Replace the whole program with a template / the starter. */
  setText(text: string): void {
    if (this.readOnly) return this.refuseReadOnly()
    this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: text }, selection: EditorSelection.cursor(text.length), userEvent: 'input.template', scrollIntoView: true })
    this.view.focus()
  }

  /** Apply text edits (quick fixes) as one change. */
  applyEdits(edits: readonly TextEdit[]): void {
    if (edits.length === 0) return
    if (this.readOnly) return this.refuseReadOnly()
    this.view.dispatch({ changes: edits.map((e) => ({ from: e.from, to: e.to, insert: e.insert })), userEvent: 'input.fix', scrollIntoView: true })
  }

  /** Apply a quick fix computed for the current text. */
  applyFix(problem: CodeProblem | null, fix: CodeFix, view: EditorView = this.view): void {
    if (fix.ignore && problem) {
      this.ignore(problem.rule, problem.line)
      return
    }
    // Recompute against the current text so offsets are exact.
    const text = view.state.doc.toString()
    let edits = fix.edits ?? []
    if (problem) {
      const fresh = problemsFor(text, this.lintContext(text)).find((p) => p.rule === problem.rule && p.line === problem.line && Math.abs(p.from - problem.from) <= 2)
      const same = fresh?.fixes.find((f) => f.id === fix.id)
      if (same?.edits) edits = same.edits
    }
    this.applyEdits(edits)
    view.focus()
  }

  /** "Ignore on this line": a suppression in editor metadata (never in the program bytes). Refused in a read-only tab. */
  ignore(rule: string, line: number): void {
    const ref = this.ref
    if (!ref || refuseIfEditLocked(this.hooks.getState)) return
    const s = this.hooks.getState()
    const board = s.doc.world.boards[ref.boardIndex]
    if (!board || !board.stats[ref.statIndex]) return
    const lineText = this.view.state.doc.line(Math.min(line + 1, this.view.state.doc.lines)).text
    const key = suppressionKey(ref.boardIndex, codeOwner(board, ref.statIndex), rule, lineText)
    s.doc.setMeta((m) => (m.suppressions.includes(key) ? m : { ...m, suppressions: [...m.suppressions, key] }))
  }

  /** True when a finding on this 0-based line is hidden ("Ignore on this line", or Ignore in Problems): the ⊘ gutter mark. */
  isLineIgnored(line: number): boolean {
    return this.view.state.field(suppressedField).has(line)
  }

  /** Remove the suppressions of a line ("Stop ignoring on this line"). Refused in a read-only tab. */
  unignoreLine(line: number): void {
    const ref = this.ref
    if (!ref || refuseIfEditLocked(this.hooks.getState)) return
    const s = this.hooks.getState()
    const board = s.doc.world.boards[ref.boardIndex]
    if (!board || !board.stats[ref.statIndex]) return
    const owner = codeOwner(board, ref.statIndex)
    const lineText = this.view.state.doc.line(Math.min(line + 1, this.view.state.doc.lines)).text
    const prefix = `oop:${ref.boardIndex}:${owner}:`
    const suffix = `:${lineHash(lineText)}`
    // Findings of this line ignored in Problems come back too.
    const ids = new Set(ignoredIdsOnLine(s.doc.meta.ignoredDiagnostics, ref.boardIndex, owner, toByteString(lineText).code))
    s.doc.setMeta((m) => ({
      ...m,
      suppressions: m.suppressions.filter((k) => !(k.startsWith(prefix) && k.endsWith(suffix))),
      ...(ids.size > 0 ? { ignoredDiagnostics: m.ignoredDiagnostics.filter((id) => !ids.has(id)) } : {}),
    }))
  }

  /** Go to the definition at the caret (Alt+G) or at a position. Returns false when there is none. */
  goToDefinition(pos: number = this.caret()): boolean {
    const ctx = this.programContext()
    if (!ctx) return false
    const target = definitionAt(this.text(), pos, ctx)
    if (!target) return false
    if (target.ref) this.hooks.onGoTo({ ...target, ref: target.ref })
    else this.reveal({ line: target.line + 1, ...(target.col !== undefined ? { col: target.col + 1 } : {}) })
    return true
  }

  nextDiagnostic(dir: 1 | -1): void {
    ;(dir > 0 ? nextDiagnostic : previousDiagnostic)(this.view)
  }

  openSearch(): void {
    openSearchPanel(this.view)
  }

  /** Alt+↑ / Alt+↓. */
  moveLine(dir: 1 | -1): boolean {
    if (this.readOnly) return false
    return (dir < 0 ? moveLineUp : moveLineDown)(this.view)
  }

  /** Ctrl+D. */
  selectNextOccurrence(): boolean {
    return selectNextOccurrence(this.view)
  }

  /** Alt+P / ▶: play the #play line (and the lines queued with it), or stop. */
  toggleMusic(line: number = this.caretLine()): 'playing' | 'stopped' | 'none' | 'muted' | 'unavailable' {
    const player = musicPlayer()
    if (player.current.playing) {
      player.stop()
      return 'stopped'
    }
    const segments = musicQueueAt(this.view.state.field(analysisField).program, line)
    if (segments.length === 0) return 'none'
    const volume = this.hooks.getState().prefs.playVolume
    if (volume <= 0) return 'muted'
    player.setVolume(volume)
    this.musicKey = this.ref ? bufferKey(this.ref) : null
    player.play(segments)
    if (player.current.playing) return 'playing'
    return player.unavailable ? 'unavailable' : 'none'
  }

  /** The program context (world, board, stat) or null. */
  programContext(): ProgramContext | null {
    const ref = this.ref
    if (!ref) return null
    const world = this.hooks.getState().doc.world
    if (!world.boards[ref.boardIndex]?.stats[ref.statIndex]) return null
    return { world, boardIndex: ref.boardIndex, statIndex: ref.statIndex }
  }

  /** Current problems (mapped positions). */
  problems(): CodeProblem[] {
    return currentProblems(this.view.state)
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  /**
   * Follow the buffer when its stat index or board index shifts (the code
   * slice re-maps buffers the same way), so pending typing is never written
   * into the wrong stat. A vanished program drops its pending typing.
   */
  private followRemap(prev: World, next: World, boardTable?: BoardIndexTable): void {
    const ref = this.ref
    if (!ref) return
    const r = remapBufferRef(ref, prev, next, boardTable)
    if (r && sameRef(r, ref)) return
    const key = bufferKey(ref)
    const cached = this.cache.get(key)
    this.cache.delete(key)
    if (!r) {
      this.clearFlush()
      this.syncedText = this.view.state.doc.toString()
      this.ref = null
      return
    }
    if (cached) this.cache.set(bufferKey(r), cached)
    if (this.musicKey === key) this.musicKey = bufferKey(r)
    this.ref = r
  }

  /** Keep the caret and scroll of the current buffer for a later panel (a remount, e.g. on maximise). */
  private remember(): void {
    if (!this.ref) return
    const sel = this.view.state.selection.main
    CARET_MEMORY.set(bufferKey(this.ref), { doc: this.view.state.doc, anchor: sel.anchor, head: sel.head, scrollTop: this.view.scrollDOM.scrollTop })
  }

  private recall(): void {
    const m = this.ref ? CARET_MEMORY.get(bufferKey(this.ref)) : undefined
    if (!m || !m.doc.eq(this.view.state.doc)) return
    const len = this.view.state.doc.length
    this.view.dispatch({ selection: EditorSelection.range(Math.min(m.anchor, len), Math.min(m.head, len)) })
    this.view.scrollDOM.scrollTop = m.scrollTop
  }

  private makeState(text: string): EditorState {
    return EditorState.create({ doc: text, extensions: this.extensions })
  }

  private context(): OopLintOptions | null {
    return this.programContext()
  }

  private lintContext(text: string): OopLintOptions {
    const ctx = this.programContext()
    if (!ctx) return {}
    const board = ctx.world.boards[ctx.boardIndex]
    const owner = board ? codeOwner(board, ctx.statIndex) : ctx.statIndex
    const keys = this.hooks.getState().doc.meta.suppressions
    return { ...ctx, suppressions: [...suppressionsFor(text, keys, ctx.boardIndex, owner), ...this.ignoredInProblems(text, ctx.boardIndex, owner)] }
  }

  /** Lint findings of this program the author ignored in Problems (doc.meta.ignoredDiagnostics), as line suppressions. */
  private ignoredInProblems(text: string, boardIndex: number, owner: number): OopSuppression[] {
    const s = this.hooks.getState()
    const ignored = s.doc.meta.ignoredDiagnostics
    if (ignored.length === 0) return []
    const stat = s.doc.world.boards[boardIndex]?.stats[owner]
    if (!stat) return []
    return ignoredLintSuppressions(textToCode(text).code, ignored, boardIndex, owner, stat.x, stat.y)
  }

  private readOnlyValue = false
  private labelValue = 'ZZT-OOP program'

  private setReadOnly(readOnly: boolean, label: string): void {
    this.readOnlyValue = readOnly
    this.labelValue = label
    this.applyReadOnlyAgain()
  }

  /** Says why the program can't be changed here: the read-only tab's HUD, else the opaque board's. */
  private refuseReadOnly(): void {
    if (refuseIfEditLocked(this.hooks.getState)) return
    this.hooks.getState().view.showHud({ text: HUD_OPAQUE_PROGRAM, kind: 'refusal' })
  }

  /** A DOM edit attempt in a read-only program: refused with a HUD (CodeMirror ignores it anyway). */
  private refuseDomEdit(event: Event, view: EditorView): boolean {
    if (!view.state.readOnly) return false
    if (event.type === 'beforeinput') {
      const type = (event as InputEvent).inputType ?? ''
      if (!type.startsWith('insert') && !type.startsWith('delete') && !type.startsWith('history')) return false
    }
    event.preventDefault()
    this.refuseReadOnly()
    return true
  }

  private applyReadOnlyAgain(): void {
    this.view.dispatch({
      effects: [
        // Only the state is read-only: the content stays focusable (caret, selection, copy, Find; bb-4).
        this.editable.reconfigure([EditorState.readOnly.of(this.readOnlyValue), EditorView.editable.of(true)]),
        this.label.reconfigure(EditorView.contentAttributes.of({ 'aria-label': this.labelValue })),
      ],
    })
  }

  private refreshSuppressed(): void {
    const ref = this.ref
    const s = this.hooks.getState()
    const board = ref ? s.doc.world.boards[ref.boardIndex] : undefined
    let lines = new Set<number>()
    if (ref && board?.stats[ref.statIndex]) {
      const owner = codeOwner(board, ref.statIndex)
      const text = this.text()
      lines = suppressedLines(text, s.doc.meta.suppressions, ref.boardIndex, owner, this.ignoredInProblems(text, ref.boardIndex, owner))
    }
    const cur = this.view.state.field(suppressedField)
    if (cur.size === lines.size && [...lines].every((l) => cur.has(l))) return
    this.view.dispatch({ effects: setSuppressedEffect.of(lines) })
  }

  private scheduleRelint(ms = 250): void {
    if (this.relintTimer) clearTimeout(this.relintTimer)
    this.relintTimer = setTimeout(() => {
      this.relintTimer = null
      if (this.destroyed) return
      // Mark the lint dirty first: forceLinting only runs a lint that is already pending.
      this.view.dispatch({ effects: relintEffect.of(null) })
      forceLinting(this.view)
    }, ms)
  }

  private clearFlush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer)
    this.flushTimer = null
  }

  private onUpdate(u: ViewUpdate): void {
    if (u.docChanged) {
      this.clearFlush()
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null
        this.flush()
        this.refreshSuppressed()
      }, FLUSH_MS)
    }
    if (u.docChanged || u.selectionSet) {
      this.hooks.onCaret(caretInfo(u.state))
      this.remember()
    }
    for (const tr of u.transactions) {
      for (const e of tr.effects) {
        if (e.is(inputNoticeEffect) && e.value.length > 0) this.hooks.onNotice(noticeText(e.value))
      }
    }
    if (diagnosticsChanged(u)) this.hooks.onProblems(currentProblems(u.state))
    if (u.focusChanged) {
      if (u.view.hasFocus) {
        if (this.sealTimer) clearTimeout(this.sealTimer)
        this.sealTimer = null
      } else {
        this.flush()
        if (this.sealTimer) clearTimeout(this.sealTimer)
        this.sealTimer = setTimeout(() => {
          this.sealTimer = null
          this.flush()
          this.hooks.session.seal()
        }, SEAL_AFTER_BLUR_MS)
      }
    }
  }

  private onMusic(m: MusicState): void {
    if (this.destroyed) return
    const mine = this.ref !== null && this.musicKey === bufferKey(this.ref)
    if (!m.playing) {
      if (this.view.state.field(musicField).lines.length > 0 || this.view.state.field(musicField).note) this.view.dispatch({ effects: setMusicEffect.of(null) })
      if (mine) this.musicKey = null
      return
    }
    if (!mine) return
    const len = this.view.state.doc.length
    const clamp = (r: { from: number; to: number }) => ({ from: Math.min(r.from, len), to: Math.min(r.to, len) })
    this.view.dispatch({ effects: setMusicEffect.of({ lines: m.lines, note: m.note ? clamp(m.note) : null, dropped: m.dropped.map(clamp) }) })
  }

  private tab(v: EditorView): boolean {
    if (completionStatus(v.state) === 'active') return acceptCompletion(v)
    if (v.state.doc.length === 0 && !v.state.readOnly) {
      this.setText(STARTER_TEXT)
      return true
    }
    return false
  }

  private escape(): boolean {
    if (musicPlayer().current.playing) {
      musicPlayer().stop()
      return true
    }
    return false
  }

  /** Ctrl+/: toggle a "'" comment prefix on the selected lines (warns when a label becomes a zapped label). */
  private toggleQuote(v: EditorView): boolean {
    if (v.state.readOnly) return false
    const doc = v.state.doc
    const lines = new Set<number>()
    for (const r of v.state.selection.ranges) {
      const a = doc.lineAt(r.from).number
      const b = doc.lineAt(r.to).number
      for (let n = a; n <= b; n++) lines.add(n)
    }
    const nums = [...lines].sort((a, b) => a - b)
    const allQuoted = nums.every((n) => doc.line(n).text.startsWith("'"))
    let labelZapped = false
    const changes = nums.map((n) => {
      const l = doc.line(n)
      if (allQuoted) return { from: l.from, to: l.from + 1, insert: '' }
      if (l.text.startsWith(':')) {
        labelZapped = true
        return { from: l.from, to: l.from + 1, insert: "'" }
      }
      return { from: l.from, insert: "'" }
    })
    v.dispatch({ changes, userEvent: 'input.comment' })
    if (labelZapped) this.hooks.onNotice("A ':label' became \"'label\": ZZT treats that as a zapped label, which #restore can turn back on.", 'warning')
    return true
  }

  private ctrlClick(event: MouseEvent, view: EditorView): boolean {
    if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) return false
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
    if (pos === null) return false
    if (!this.goToDefinition(pos)) return false
    event.preventDefault()
    return true
  }
}
