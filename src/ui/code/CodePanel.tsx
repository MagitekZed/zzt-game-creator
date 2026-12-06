/**
 * CodePanel (UI-SPEC §11.1–§11.11): the ZZT-OOP editor panel that replaces
 * the RightDock while open. Buffer chips, header, bind banner, the editor
 * (with outline), problems strip, text-window preview and status line; the
 * Rename dialog, label quick-pick, CP437 picker and quick-fix menu.
 * Maximise (Alt+M) covers the canvas column and shows a live 1× board.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'
import type { ByteString } from '../../core/model'
import { resolveCode, tileIndex } from '../../core/model'
import { E } from '../../core/elements'
import { codeOwner, resolveSend } from '../../core/oop/context'
import { Button, ContextMenu, EmptyState, IconButton, MenuButton, cx } from '../primitives'
import type { MenuEntry } from '../primitives'
import { CloseIcon, CodeIcon, MaximizeIcon, MinimizeIcon, MoreIcon, WarningIcon } from '../icons'
import { focusBoard, regionProps, scopeProps, useCommandKeyLabel } from '../input'
import { getState, useStore } from '../../state/store'
import { HUD_EDIT_LOCKED, selectIsEditLocked } from '../../state/selectors'
import { registerPendingInput } from '../../state/pendingInput'
import type { CodeBufferRef } from '../../state/slices/code'
import { isProgramStat } from '../../state/slices/code'
import { locateStat } from '../../state/identity'
import { CP437_TO_UNICODE } from '../../core/cp437'
import { ZztOopEditor } from './ZztOopEditor'
import type { ZztOopEditorHooks } from './ZztOopEditor'
import type { CaretInfo, CodeEditorController } from './controller'
import { EMPTY_CARET } from './controller'
import { createSignal, shallowEqual, useSignal } from './signal'
import type { Signal } from './signal'
import type { CodeProblem } from './problems'
import { codeActionsAt } from './problems'
import { hasFinalCr } from './codeText'
import { labelPickItems, livePrograms, referenceQueryAt } from './navigation'
import type { ProgramContext } from './navigation'
import { programDisplayName } from './session'
import type { PushResult } from './session'
import type { RenameRequest } from './rename'
import { getActiveCodeEditor as getActive, setActiveCodeEditor } from './editorBridge'
import type { CodeEditorApi } from './editorBridge'
import { analysisField } from './cmExtensions'
import { BindBanner, CodeBufferChips, CodeHeader, CodeProblemsStrip, CodeStatusLine } from './CodePanelParts'
import { LabelOutline } from './LabelOutline'
import { TextWindowPreview } from './TextWindowPreview'
import { MusicPlayer } from './MusicPlayer'
import { RenameDialog } from './RenameDialog'
import { TemplatePicker } from './TemplatePicker'
import { LabelQuickPick } from './LabelQuickPick'
import { CharPicker } from './CharPicker'
import { MiniBoard } from './MiniBoard'
import { analysisCode } from './problems'
import styles from './CodePanel.module.css'

/** Characters the CP437 insert refuses in code: NUL ends a program, LF and CR are line bytes. */
const CODE_DISABLED_CHARS: readonly number[] = [0, 10, 13]

interface DocSnapshot {
  readonly text: string
  readonly line: number
}

/** A signal's value, updated `ms` after it stops changing (the preview's 150 ms, §11.9). */
function useDebouncedSignal<T>(sig: Signal<T>, ms: number): T {
  const [v, setV] = useState(sig.get())
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null
    setV(sig.get())
    const off = sig.subscribe(() => {
      if (t) clearTimeout(t)
      t = setTimeout(() => setV(sig.get()), ms)
    })
    return () => {
      off()
      if (t) clearTimeout(t)
    }
  }, [sig, ms])
  return v
}

function hud(text: string, kind: 'info' | 'warning' | 'refusal' = 'info'): void {
  getState().view.showHud({ text, kind })
}

function pushRefusedText(r: PushResult): string | null {
  if (r === 'too-long') return 'This program is longer than 32,767 bytes, the most ZZT can store. Shorten it to keep your changes.'
  if (r === 'readonly') return 'This board could not be read completely, so it cannot be edited.'
  if (r === 'locked') return HUD_EDIT_LOCKED
  return null
}

/** Geometry of the maximised panel: the canvas column plus the panel's own column (§11.1). */
function useMaximizedStyle(maximized: boolean, root: RefObject<HTMLDivElement | null>): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined)
  useLayoutEffect(() => {
    if (!maximized) {
      setStyle(undefined)
      return
    }
    const measure = (): void => {
      const panel = root.current
      const host = panel?.parentElement
      const well = document.querySelector('[data-region="board"]')
      // A shell that mounts the maximised panel in the canvas column itself (no board region left) needs nothing more.
      if (!panel || !host || !well || well.contains(panel)) {
        setStyle(undefined)
        return
      }
      const h = host.getBoundingClientRect()
      const w = well.getBoundingClientRect()
      const left = Math.min(w.left, h.left)
      setStyle({ left, top: h.top, width: Math.max(0, h.right - left), height: h.height })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [maximized, root])
  return style
}

function PreviewSection({ snapshot, kind, onHyperlink }: { readonly snapshot: Signal<DocSnapshot>; readonly kind: 'object' | 'scroll'; readonly onHyperlink: (link: ByteString) => void }) {
  const open = useStore((s) => s.code.previewOpen)
  const keys = useCommandKeyLabel('code.textPreview')
  const snap = useDebouncedSignal(snapshot, 150)
  return (
    <section className={styles.section} aria-label="Text window preview">
      <button type="button" className={styles.sectionHeader} aria-expanded={open} onClick={() => getState().code.toggle('previewOpen')}>
        <span className={styles.sectionTitle}>Text window preview{keys ? ` (${keys})` : ''}</span>
        <span className={styles.count}>{open ? 'hide' : 'show'}</span>
      </button>
      {open && <TextWindowPreview text={snap.text} caretLine={snap.line} kind={kind} onHyperlink={onHyperlink} />}
    </section>
  )
}

function OutlineColumn({ snapshot, context, onJump }: { readonly snapshot: Signal<DocSnapshot>; readonly context: ProgramContext | null; readonly onJump: (line: number) => void }) {
  const snap = useDebouncedSignal(snapshot, 150)
  return <LabelOutline text={snap.text} caretLine={snap.line} context={context} onJump={onJump} />
}

function EmptyTemplates({ caret, onInsert }: { readonly caret: Signal<CaretInfo>; readonly onInsert: (text: string) => void }) {
  const c = useSignal(caret)
  return c.empty ? <TemplatePicker onInsert={(t) => onInsert(t)} /> : null
}

function MusicControl({ caret, onToggle, info }: { readonly caret: Signal<CaretInfo>; readonly onToggle: () => void; readonly info: () => ReadonlySet<number> }) {
  const c = useSignal(caret)
  const keys = useCommandKeyLabel('code.playMusic')
  return <MusicPlayer onToggle={onToggle} canPlay={info().has(c.line - 1)} shortcut={keys || undefined} />
}

/**
 * The notice over a parked buffer (its program is not in the world; the
 * editor below stays, read-only, with the text it had). When the stat the
 * tab was on is still in the world it runs another program now (bound to
 * another object, or the change that gave it this program was undone): the
 * notice says so and offers that program (vb0-4).
 */
function ParkedNotice({ bufferRef }: { readonly bufferRef: CodeBufferRef }) {
  const sid = bufferRef.sid
  const at = useStore((s) => {
    const l = sid !== undefined ? locateStat(s.doc.world, sid) : null
    return l && isProgramStat(s.doc.world.boards[l.boardIndex], l.statIndex) ? `${l.boardIndex}:${l.statIndex}` : ''
  })
  const current = useStore((s) => s.editor.boardIndex)
  const name = bufferRef.label ?? 'This program'
  if (at === '') {
    return (
      <div className={styles.banner} role="note" data-testid="CodeParked">
        <span className={styles.bannerIcon}>
          <WarningIcon size={14} />
        </span>
        <span className={styles.bannerText}>
          <strong>{name} is no longer in the world.</strong> It was erased, cut or lifted by a Move. This tab comes back with it: Undo or Redo, place the move, or paste what you cut.
        </span>
      </div>
    )
  }
  const [b, i] = at.split(':').map(Number) as [number, number]
  const where = `#${i}${b !== current ? ` on board ${b}` : ''}`
  return (
    <div className={styles.banner} role="note" data-testid="CodeParked">
      <span className={styles.bannerIcon}>
        <WarningIcon size={14} />
      </span>
      <span className={styles.bannerText}>
        <strong>This program of {name} is no longer in the world.</strong> The object ({where}) is still there but runs another program now: it was bound to another object, or the change that gave it this program was undone. Undo or Redo brings this tab back with the program.
      </span>
      <Button size="sm" variant="secondary" onClick={() => getState().code.openCode({ boardIndex: b, statIndex: i })}>
        Show its current program
      </Button>
    </div>
  )
}

export function CodePanel() {
  const buffers = useStore((s) => s.code.buffers)
  const active = useStore((s) => s.code.active)
  const maximized = useStore((s) => s.code.maximized)
  const outlineOpen = useStore((s) => s.code.outlineOpen)
  const followSelection = useStore((s) => s.code.followSelection)
  const previewOpen = useStore((s) => s.code.previewOpen)
  const reveal = useStore((s) => s.code.reveal)
  const focusSeq = useStore((s) => s.code.focusSeq)
  const codeFont = useStore((s) => s.prefs.codeFont)
  const ref: CodeBufferRef | null = active >= 0 ? (buffers[active] ?? null) : null
  const bi = ref?.boardIndex ?? -1
  const si = ref?.statIndex ?? -1
  const board = useStore((s) => (bi >= 0 ? s.doc.world.boards[bi] : undefined))
  const stat = board?.stats[si]
  // A parked buffer has no place in the world: its program's last bytes (shown unless the editor that showed it when it parked kept its text, br-2, f1-2).
  const lastCode = ref?.parked === true ? (ref.lastCode ?? '') : undefined
  const code = useMemo(() => lastCode ?? (board && stat ? resolveCode(board, si) : ''), [lastCode, board, stat, si])
  // Opaque board, or a read-only tab (§15.3 Multi-tab: another tab holds the world's lock).
  const locked = useStore(selectIsEditLocked)
  const readOnly = board?.parseError !== undefined || locked
  const name = programDisplayName(board, si)
  const tile = board && stat ? tileIndex(stat.x, stat.y) : -1
  const kind: 'object' | 'scroll' = board && tile >= 0 && board.elements[tile] === E.SCROLL ? 'scroll' : 'object'
  const validRef = ref !== null && stat !== undefined && si >= 1
  // A parked buffer (its program is not in the world): the editor stays mounted, read-only, under a notice, so
  // its text, caret and undo stay and nothing steals focus when the program comes back (vb0-1).
  const parked = ref?.parked === true

  const root = useRef<HTMLDivElement | null>(null)
  const editorAnchor = useRef<HTMLDivElement | null>(null)
  const ctl = useRef<CodeEditorController | null>(null)
  const [controller, setController] = useState<CodeEditorController | null>(null)
  const caret = useMemo(() => createSignal<CaretInfo>(EMPTY_CARET, shallowEqual), [])
  const problems = useMemo(() => createSignal<CodeProblem[]>([]), [])
  const snapshot = useMemo(() => createSignal<DocSnapshot>({ text: '', line: 0 }, shallowEqual), [])
  const [rename, setRename] = useState<{ request: RenameRequest; initial: string } | null>(null)
  const [labelPick, setLabelPick] = useState(false)
  const [charPick, setCharPick] = useState(false)
  const [quickFix, setQuickFix] = useState<{ x: number; y: number; items: MenuEntry[] } | null>(null)

  const world = useStore((s) => s.doc.world)
  const stableContext = useMemo((): ProgramContext | null => (validRef ? { world, boardIndex: bi, statIndex: si } : null), [validRef, world, bi, si])

  const onController = useCallback((c: CodeEditorController | null) => {
    ctl.current = c
    setController(c)
  }, [])

  const openFixes = useCallback(() => {
    const c = ctl.current
    if (!c) return
    const pos = c.caret()
    const actions = codeActionsAt(c.text(), pos, c.problems())
    const items: MenuEntry[] = actions.map((a, i) => ({ id: `fix-${i}`, label: a.fix.label, onSelect: () => c.applyFix(a.problem, a.fix) }))
    // A ⊘ line (ignored here or in Problems): its hidden findings can come back (the gutter mark says "Ctrl+. to manage").
    const line = c.caretLine()
    if (c.isLineIgnored(line)) items.push({ id: 'unignore-line', label: 'Stop ignoring on this line', onSelect: () => c.unignoreLine(line) })
    if (items.length === 0) {
      hud('No quick fixes here')
      return
    }
    const coords = c.view.coordsAtPos(pos)
    const box = c.view.dom.getBoundingClientRect()
    setQuickFix({
      x: coords?.left ?? box.left + 40,
      y: coords?.bottom ?? box.top + 40,
      items,
    })
  }, [])

  const hooks = useMemo<ZztOopEditorHooks>(
    () => ({
      onCaret: (i) => {
        caret.set(i)
        const c = ctl.current
        if (c) snapshot.set({ text: c.text(), line: i.line - 1 })
      },
      onProblems: (p) => problems.set(p),
      onNotice: (text, k) => getState().view.toast({ message: text, kind: k ?? 'info' }),
      onGoTo: (t) => getState().code.openCode(t.ref, { line: t.line + 1, ...(t.col !== undefined ? { col: t.col + 1 } : {}) }),
      onPushRefused: (r) => {
        const t = pushRefusedText(r)
        if (t) getState().view.toast({ message: t, kind: r === 'too-long' ? 'error' : 'warning' })
      },
      onWhy: (rule) => getState().view.openHelp(`rule:${rule}`),
      onQuickFix: () => openFixes(),
    }),
    [caret, problems, snapshot, openFixes],
  )

  // Reveal requests (problems, references, go to definition).
  useEffect(() => {
    if (!controller || !reveal || !validRef) return
    controller.reveal(reveal)
    controller.focus()
    getState().code.clearReveal()
  }, [controller, reveal, validRef, bi, si])

  // Focus the editor when a buffer is opened or chosen on purpose (focusSeq): not on follow-selection re-targets,
  // and never because the editor (re)mounted or its program came back (a Move placed, Undo, a paste: vb0-1).
  const focusedSeq = useRef(-1)
  useEffect(() => {
    if (!controller || !(validRef || parked) || focusedSeq.current === focusSeq) return
    focusedSeq.current = focusSeq
    controller.focus()
  }, [controller, focusSeq]) // eslint-disable-line react-hooks/exhaustive-deps

  // Commands reach the mounted editor through the bridge.
  useEffect(() => {
    if (!controller) return
    const flushForQuery = (): string => {
      controller.flush()
      return controller.text()
    }
    const api: CodeEditorApi = {
      controller,
      ref: () => controller.buffer,
      playMusic: () => {
        const r = controller.toggleMusic()
        if (r === 'none') hud('No #play on this line')
        else if (r === 'muted') hud('#play preview is muted (the speaker button below turns it back on)')
        else if (r === 'unavailable') hud("This browser can't play sound", 'warning')
      },
      findReferences: () => {
        const b = controller.buffer
        const ctx = controller.programContext()
        if (!b || !ctx) return false
        const text = flushForQuery()
        const q = referenceQueryAt(text, controller.caret(), { ...ctx, world: getState().doc.world })
        if (!q) {
          hud('Put the caret on a label, @name, send or flag to find its references')
          return false
        }
        const line = controller.caretLine()
        getState().code.showReferences(q, { ref: b, at: { line: line + 1, col: controller.caret() - controller.view.state.doc.line(line + 1).from + 1, flash: false } })
        return true
      },
      rename: () => {
        const b = controller.buffer
        const ctx = controller.programContext()
        if (!b || !ctx || controller.readOnly) return false
        const text = flushForQuery()
        controller.seal()
        const q = referenceQueryAt(text, controller.caret(), { ...ctx, world: getState().doc.world })
        if (!q || q.kind === 'flag') {
          hud(q ? 'Flags are world-wide: use Find in world (Ctrl+Shift+F) to change them' : 'Put the caret on a label or @name to rename it')
          return false
        }
        const request: RenameRequest = q.kind === 'label' ? { kind: 'label', boardIndex: b.boardIndex, statIndex: q.statIndex ?? b.statIndex, word: q.word } : { kind: 'name', boardIndex: b.boardIndex, word: q.word }
        setRename({ request, initial: q.word.toLowerCase() })
        return true
      },
      labelPick: () => setLabelPick(true),
      insertChar: () => {
        if (!controller.readOnly) setCharPick(true)
      },
      quickFix: () => openFixes(),
      helpOnToken: () => {
        const pos = controller.caret()
        const program = controller.view.state.field(analysisField).program
        const tok = program.tokens.find((t) => t.from <= pos && pos <= t.to && t.kind === 'command')
        const word = tok ? controller.view.state.doc.sliceString(tok.from, tok.to).toLowerCase().replace(/^#/, '').trim() : ''
        // Help › Commands A–Z at that command (WP11 topic grammar 'oop:command:<word>').
        getState().view.openHelp(word ? `oop:command:${word}` : 'zzt-oop')
      },
      gotoDefinition: () => {
        const ok = controller.goToDefinition()
        if (!ok) hud('Nothing to go to here: put the caret on a send, a label name or a target')
        return ok
      },
    }
    setActiveCodeEditor(api)
    // Save / export / play first push the last ≤300 ms of typing into the document (st-9).
    const unregister = registerPendingInput(() => controller.flush())
    return () => {
      unregister()
      // Another panel instance may have registered meanwhile (a shell animating one out while another mounts).
      if (getActive() === api) setActiveCodeEditor(null)
    }
  }, [controller, openFixes])

  const maxStyle = useMaximizedStyle(maximized, root)

  const jumpTo = (line: number): void => {
    controller?.reveal({ line: line + 1, flash: false })
    controller?.focus()
  }

  const onHyperlink = (link: ByteString): void => {
    const c = ctl.current
    const ctx = c?.programContext()
    if (!c || !ctx) return
    const programs = livePrograms(ctx, analysisCode(c.text()))
    const r = programs ? resolveSend(programs, ctx.statIndex, link).recipients : []
    const target = r.find((x) => x.statIndex === ctx.statIndex) ?? r[0]
    if (!target) {
      hud(`This hyperlink reaches no label (${link})`, 'warning')
      return
    }
    const targetCode = programs?.[target.statIndex]?.code ?? ''
    let line = 0
    for (let i = 0; i <= target.position && i < targetCode.length; i++) if (targetCode.charCodeAt(i) === 13) line++
    const board = ctx.world.boards[ctx.boardIndex]
    if (target.statIndex === ctx.statIndex || (board && codeOwner(board, target.statIndex) === codeOwner(board, ctx.statIndex))) jumpTo(line)
    else getState().code.openCode({ boardIndex: ctx.boardIndex, statIndex: target.statIndex }, { line: line + 1 })
  }

  const playLinesOf = (): ReadonlySet<number> => ctl.current?.view.state.field(analysisField).playLines ?? new Set<number>()

  const menuItems: MenuEntry[] = [
    { id: 'outline', label: 'Outline', checked: outlineOpen, keepOpen: true, onSelect: () => getState().code.toggle('outlineOpen') },
    { id: 'preview', label: 'Text window preview', checked: previewOpen, shortcut: 'Alt+V', onSelect: () => getState().code.toggle('previewOpen') },
    { id: 'follow', label: 'Follow selection (Ctrl+click retargets)', checked: followSelection, keepOpen: true, onSelect: () => getState().code.toggle('followSelection') },
    { id: 'maximize', label: maximized ? 'Restore size' : 'Maximise', shortcut: 'Alt+M', onSelect: () => getState().code.toggle('maximized') },
    { type: 'separator' },
    { id: 'find', label: 'Find / replace…', shortcut: 'Ctrl+F', onSelect: () => controller?.openSearch() },
    { id: 'labels', label: 'Go to label…', shortcut: 'Alt+L', onSelect: () => setLabelPick(true) },
    { id: 'refs', label: 'Find all references', shortcut: 'Shift+F12', onSelect: () => setTimeout(() => getActive()?.findReferences(), 0) },
    { id: 'rename', label: 'Rename label or @name…', shortcut: 'F2', disabled: readOnly || parked, onSelect: () => setTimeout(() => getActive()?.rename(), 0) },
    { id: 'char', label: 'Insert CP437 character…', shortcut: 'Alt+A', disabled: readOnly || parked, onSelect: () => setCharPick(true) },
    { id: 'fix', label: 'Quick fix…', shortcut: 'Ctrl+.', onSelect: () => setTimeout(openFixes, 0) },
    { type: 'separator' },
    { id: 'close', label: 'Close this program', shortcut: 'Alt+W', onSelect: () => getState().code.closeBuffer(getState().code.active) },
  ]

  return (
    <div
      ref={root}
      className={cx(styles.panel, maxStyle !== undefined && styles.maximized)}
      style={maxStyle}
      {...regionProps('code')}
      {...scopeProps('code')}
      role="region"
      aria-label="Code editor"
      data-testid="CodePanel"
    >
      <div className={styles.titleBar}>
        <span className={styles.overline}>Code</span>
        <IconButton
          size="sm"
          icon={maximized ? <MinimizeIcon /> : <MaximizeIcon />}
          label={maximized ? 'Restore size' : 'Maximise'}
          shortcut="Alt+M"
          pressed={maximized}
          onClick={() => getState().code.toggle('maximized')}
        />
        <MenuButton iconOnly icon={<MoreIcon />} label="Code panel options" iconSize="sm" items={menuItems} placement="bottom-end" />
        <IconButton
          size="sm"
          icon={<CloseIcon />}
          label="Close the code panel"
          shortcut="Ctrl+E"
          onClick={() => {
            getState().code.closePanel()
            focusBoard()
          }}
        />
      </div>
      <CodeBufferChips />
      {!ref || !(validRef || parked) ? (
        <div className={styles.empty}>
          <EmptyState icon={<CodeIcon />} title="No program open" description="Select an object or scroll on the board and press Ctrl+E (or Enter) to edit its program." />
        </div>
      ) : (
        <>
          {/* The same element positions parked or not, so the editor stays mounted while its program is away. */}
          {parked ? <ParkedNotice bufferRef={ref} /> : <CodeHeader bufferRef={ref} readOnly={readOnly} />}
          {!parked && <BindBanner bufferRef={ref} readOnly={readOnly} />}
          <div className={styles.body}>
            {maximized && !parked && <MiniBoard boardIndex={bi} />}
            <div className={styles.editorColumn} ref={editorAnchor}>
              <ZztOopEditor
                bufferRef={ref}
                code={code}
                readOnly={readOnly || parked}
                label={`Program of ${parked ? (ref.label ?? 'Object') : name}`}
                font={codeFont}
                hooks={hooks}
                onController={onController}
              />
              {!readOnly && !parked && <EmptyTemplates caret={caret} onInsert={(t) => controller?.setText(t)} />}
            </div>
            {outlineOpen && !parked && <OutlineColumn snapshot={snapshot} context={stableContext} onJump={jumpTo} />}
          </div>
          {!parked && (
            <CodeProblemsStrip problems={problems} onGo={(p) => controller && (controller.reveal({ line: p.line + 1, col: p.from - controller.view.state.doc.line(Math.min(p.line + 1, controller.view.state.doc.lines)).from + 1, flash: false }), controller.focus())} />
          )}
          {!parked && <PreviewSection snapshot={snapshot} kind={kind} onHyperlink={onHyperlink} />}
          {!parked && <CodeStatusLine caret={caret} boardIndex={bi} finalCr={hasFinalCr(code)} extra={<MusicControl caret={caret} onToggle={() => getActive()?.playMusic()} info={playLinesOf} />} />}
          <RenameDialog
            request={rename?.request ?? null}
            initial={rename?.initial}
            onClose={() => {
              setRename(null)
              controller?.focus()
            }}
          />
          <LabelQuickPick open={labelPick} anchor={editorAnchor} items={labelPick && controller ? labelPickItems(controller.text()) : []} onPick={jumpTo} onClose={() => setLabelPick(false)} />
          <CharPicker
            open={charPick}
            anchor={editorAnchor}
            title="Insert a CP437 character"
            disabled={CODE_DISABLED_CHARS}
            onPick={(ch) => controller?.insertText(cp437Char(ch))}
            onClose={() => {
              setCharPick(false)
              controller?.focus()
            }}
          />
          <ContextMenu
            items={quickFix?.items ?? []}
            position={quickFix ? { x: quickFix.x, y: quickFix.y } : null}
            aria-label="Quick fixes"
            minWidth={260}
            onClose={() => {
              setQuickFix(null)
              controller?.focus()
            }}
          />
        </>
      )}
    </div>
  )
}

function cp437Char(c: number): string {
  return CP437_TO_UNICODE[c] ?? '?'
}
