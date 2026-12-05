/**
 * Keycaps for a command or key spec, shared by the Help pages and the
 * tutorial's CoachCard. A leaf module, so the onboarding layer (in the
 * entry chunk) does not pull the Help pages and their content (loaded with
 * the Help drawer).
 */

import type { ReactElement } from 'react'
import type { KeySpec } from '../../state/commands'
import { useCommandRegistry } from '../../state/commands'
import { formatKeySpec } from '../../state/keymaps'
import type { KeymapPreset } from '../../state/types'
import { useStore } from '../../state/store'
import { useRegistryVersion } from '../input/useCommand'
import { Kbd } from '../primitives'
import styles from './Help.module.css'

/** Keycaps of a spec (leader specs show two caps: O, then the key). */
export function SpecKbd({ spec, platform }: { spec: KeySpec; platform: 'mac' | 'other' }): ReactElement {
  const label = formatKeySpec(spec, platform)
  if (spec.leader) {
    const rest = label.slice(spec.leader.length + 1)
    return (
      <span className={styles.kbdSeq}>
        <Kbd>{spec.leader}</Kbd>
        <span aria-hidden="true">then</span>
        <Kbd combo={rest} />
      </span>
    )
  }
  return platform === 'mac' ? <Kbd>{label}</Kbd> : <Kbd combo={label} />
}

/** Keys of a command for a preset ('' when the command is not registered or unbound). */
export function CommandKeys({ id, preset, max = 2 }: { id: string; preset?: KeymapPreset; max?: number }): ReactElement | null {
  const registry = useCommandRegistry()
  useRegistryVersion()
  const active = useStore((s) => s.prefs.keymap)
  if (!registry.has(id)) return null
  const specs = registry.keysFor(id, preset ?? active).slice(0, max)
  if (specs.length === 0) return null
  return (
    <span className={styles.keys}>
      {specs.map((s, i) => (
        <SpecKbd key={i} spec={s} platform={registry.platform} />
      ))}
    </span>
  )
}
