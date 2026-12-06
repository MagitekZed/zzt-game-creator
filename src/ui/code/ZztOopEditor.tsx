/**
 * ZztOopEditor (UI-SPEC §24.3 WP6): the CodeMirror 6 surface for one
 * program. A thin React wrapper around CodeEditorController, which keeps the
 * editor in step with the document (see controller.ts).
 */

import { useLayoutEffect, useRef } from 'react'
import type { ByteString } from '../../core/model'
import { appStore } from '../../state/store'
import type { CodeBufferRef } from '../../state/slices/code'
import { CodeEditorController } from './controller'
import type { ControllerHooks } from './controller'
import { CodeSession } from './session'
import styles from './CodePanel.module.css'

export type ZztOopEditorHooks = Omit<ControllerHooks, 'getState' | 'subscribe' | 'session'>

export interface ZztOopEditorProps {
  /** The program shown (null: none). */
  readonly bufferRef: CodeBufferRef | null
  /** The program's code as stored now (its bind owner's code). */
  readonly code: ByteString
  readonly readOnly?: boolean
  /** Accessible name of the text area, e.g. "Program of @guard". */
  readonly label: string
  /** 'vga' (Web437 16/20, default) or 'modern' (JetBrains Mono 14/20). */
  readonly font?: 'vga' | 'modern'
  readonly hooks: ZztOopEditorHooks
  /** Receives the controller after mount (null on unmount). */
  readonly onController?: (c: CodeEditorController | null) => void
}

export function ZztOopEditor({ bufferRef, code, readOnly = false, label, font = 'vga', hooks, onController }: ZztOopEditorProps) {
  const host = useRef<HTMLDivElement | null>(null)
  const ctl = useRef<CodeEditorController | null>(null)
  const hooksRef = useRef(hooks)
  hooksRef.current = hooks
  const onControllerRef = useRef(onController)
  onControllerRef.current = onController

  useLayoutEffect(() => {
    const parent = host.current
    if (!parent) return
    const c = new CodeEditorController(parent, {
      getState: appStore.getState,
      subscribe: (l) => appStore.subscribe(l),
      session: new CodeSession(appStore.getState, { subscribe: (l) => appStore.subscribe(l) }),
      onCaret: (i) => hooksRef.current.onCaret(i),
      onProblems: (p) => hooksRef.current.onProblems(p),
      onNotice: (t, k) => hooksRef.current.onNotice(t, k),
      onGoTo: (t) => hooksRef.current.onGoTo(t),
      onPushRefused: (r) => hooksRef.current.onPushRefused(r),
      onWhy: (r) => hooksRef.current.onWhy(r),
      onQuickFix: () => hooksRef.current.onQuickFix(),
    })
    ctl.current = c
    onControllerRef.current?.(c)
    return () => {
      onControllerRef.current?.(null)
      c.destroy()
      ctl.current = null
    }
  }, [])

  // The buffer as the code slice follows it (location + program identity; parked while its program is not in the world).
  const bi = bufferRef?.boardIndex
  const si = bufferRef?.statIndex
  const pid = bufferRef?.pid
  const sid = bufferRef?.sid
  const parked = bufferRef?.parked === true
  useLayoutEffect(() => {
    const ref: CodeBufferRef | null =
      bi !== undefined && si !== undefined ? { boardIndex: bi, statIndex: si, ...(pid !== undefined ? { pid } : {}), ...(sid !== undefined ? { sid } : {}), ...(parked ? { parked } : {}) } : null
    ctl.current?.setBuffer(ref, code, readOnly, label)
  }, [bi, si, pid, sid, parked, code, readOnly, label])

  return <div ref={host} className={`${styles.editorHost} ${font === 'modern' ? styles.fontModern : styles.fontVga}`} data-testid="ZztOopEditor" />
}
