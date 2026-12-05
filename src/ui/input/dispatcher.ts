/**
 * Key dispatch (UI-SPEC §4.1, §20.0): resolve the focus scope, handle the
 * overlay leader and key layers, track modality, match the CommandRegistry
 * and run the command. `preventDefault()` (+ stopPropagation) only when a
 * command handles the key.
 *
 * Two phases on `window`:
 * - capture: everything (commands with phase 'capture'), before components;
 * - bubble: commands with phase 'bubble' (the Esc cascade), only if no
 *   component called preventDefault.
 *
 * Framework-free so it can be unit-tested with plain objects; the React
 * <InputDispatcher/> installs it.
 */

import type { CommandRegistry, KeyEventLike } from '../../state/commands'
import { isModifierKey } from '../../state/commands'
import type { RootState } from '../../state/store'
import type { Scope } from '../../state/types'
import { pointerStore } from '../../state/slices/pointer'
import { layerScopes, topKeyLayer } from './layers'
import { describeTarget, isModalityKey, resolveScope } from './scope'
import type { TargetInfo } from './scope'

/** A keyboard event as the dispatcher needs it (DOM KeyboardEvent satisfies it). */
export interface DispatchEvent extends KeyEventLike {
  readonly target?: EventTarget | null
  readonly defaultPrevented?: boolean
  preventDefault(): void
  stopPropagation(): void
}

export interface DispatchEnv {
  readonly registry: CommandRegistry
  readonly getState: () => RootState
  /** Focus-target reader (DOM by default; injected in tests). */
  readonly describe?: (ev: DispatchEvent) => TargetInfo
  /** Called for keys that move the keyboard cursor (StatusBar readout follows the latest input). */
  readonly markKey?: () => void
}

export interface ResolvedTarget extends TargetInfo {
  readonly scope: Scope
}

export function resolveEventTarget(env: DispatchEnv, ev: DispatchEvent): ResolvedTarget {
  const info = (env.describe ?? ((e: DispatchEvent) => describeTarget(e.target)))(ev)
  const s = env.getState()
  const scope = resolveScope({
    modalOpen: s.view.dialogs.some((d) => d.modal),
    playtestActive: s.playtest.status !== 'idle',
    domScopes: info.domScopes,
    editable: info.editable,
    layerScopes: layerScopes(),
    // Home: the closed world must not be edited invisibly by board keys (Delete, arrows, tool letters).
    noBoard: s.view.screen !== 'editor',
  })
  return { ...info, scope }
}

function consume(ev: DispatchEvent): void {
  ev.preventDefault()
  ev.stopPropagation()
}

function hasChordModifier(ev: KeyEventLike): boolean {
  return ev.ctrlKey || ev.altKey || ev.metaKey || /^F\d{1,2}$/.test(ev.key)
}

export interface KeyDispatcher {
  /** window keydown, capture phase. Returns true when the key was consumed. */
  handleCapture(ev: DispatchEvent): boolean
  /** window keydown, bubble phase. */
  handleBubble(ev: DispatchEvent): boolean
}

export function createKeyDispatcher(env: DispatchEnv): KeyDispatcher {
  const markKey = env.markKey ?? (() => pointerStore.getState().markKey())

  const runMatched = (ev: DispatchEvent, scope: Scope, phase: 'capture' | 'bubble', t: ResolvedTarget, leader: 'O' | null): boolean => {
    const s = env.getState()
    const preset = s.prefs.keymap
    const cmd = env.registry.match(ev, scope, preset, { leader, editable: t.editable, control: t.control, composite: t.composite === true, phase })
    if (!cmd) return false
    if (ev.repeat && !cmd.repeat) {
      consume(ev)
      return true
    }
    const ctx = { source: 'key' as const, scope, preset, event: ev }
    if (!env.registry.isEnabled(cmd.id, ctx)) {
      // Keep browser defaults away from disabled chords (Ctrl+S, F5…); plain keys pass through.
      if (hasChordModifier(ev)) {
        consume(ev)
        return true
      }
      return false
    }
    const handled = env.registry.run(cmd.id, ctx)
    if (handled) consume(ev)
    return handled
  }

  return {
    handleCapture(ev) {
      if (ev.isComposing || ev.keyCode === 229 || isModifierKey(ev)) return false
      const t = resolveEventTarget(env, ev)
      const s = env.getState()

      // Overlay leader: the key after 'O' fires a leader binding; Esc or any unlisted key just disarms.
      const leader = s.editor.leader
      if (leader !== null) {
        s.editor.setLeader(null)
        if (t.scope === 'board') {
          if (ev.key !== 'Escape') runMatched(ev, t.scope, 'capture', t, leader)
          consume(ev)
          return true
        }
      }

      const layer = topKeyLayer()
      if (layer?.onKeyDown && layer.onKeyDown(ev)) {
        consume(ev)
        return true
      }

      if (t.scope === 'board' && isModalityKey(ev)) {
        s.editor.setModality('keyboard')
        markKey()
      }

      return runMatched(ev, t.scope, 'capture', t, null)
    },

    handleBubble(ev) {
      if (ev.defaultPrevented || ev.isComposing || ev.keyCode === 229 || isModifierKey(ev)) return false
      const t = resolveEventTarget(env, ev)
      return runMatched(ev, t.scope, 'bubble', t, null)
    },
  }
}
