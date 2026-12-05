/**
 * The world name / file name field (UI-SPEC §12, §15.2, §15.4): mono,
 * forced upper-case, 1–8 of A–Z 0–9 '-'; other keystrokes are rejected with
 * a 1200 ms caption flash "Letters, digits and – only"; live line
 * "Saves as CASTLE.ZZT"; official names (W-NAME-3) warn.
 */

import { useEffect, useRef, useState } from 'react'
import type { Ref } from 'react'
import { Input } from '../primitives'
import { checkWorldName, filterNameInput, worldFileName, WORLD_NAME_MAX } from '../../state/persistence/naming'
import styles from './dialogs.module.css'

export const REJECT_FLASH_MS = 1200

export interface WorldNameFieldProps {
  readonly value: string
  readonly onChange: (value: string) => void
  readonly label?: string
  /** Extra error shown under the field (e.g. "ZZT can't load 'My Castle.zzt'"). */
  readonly error?: string | null
  readonly inputRef?: Ref<HTMLInputElement>
  readonly placeholder?: string
  readonly id?: string
}

export function WorldNameField({ value, onChange, label = 'World name', error, inputRef, placeholder = 'e.g. CASTLE', id }: WorldNameFieldProps) {
  const [flash, setFlash] = useState<false | 'char' | 'length'>(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  const check = value.length > 0 ? checkWorldName(value) : null
  const caption =
    error ??
    (flash === 'char' ? (
      'Letters, digits and – only'
    ) : flash === 'length' ? (
      `${WORLD_NAME_MAX} characters at most (a DOS file name)`
    ) : value.length > 0 ? (
      <>
        Saves as <strong className={styles.fileName}>{worldFileName(value)}</strong>
        {check?.warning ? <span className={styles.nameWarning}> · {check.warning}</span> : null}
      </>
    ) : (
      'ZZT finds worlds by file name, so the world name and the file name are always the same.'
    ))

  return (
    <Input
      id={id}
      ref={inputRef}
      size="lg"
      mono
      label={label}
      value={value}
      placeholder={placeholder}
      maxLength={WORLD_NAME_MAX + 4}
      autoComplete="off"
      spellCheck={false}
      autoCapitalize="characters"
      aria-invalid={error ? true : undefined}
      error={error ?? (flash ? true : undefined)}
      hint={error ? undefined : caption}
      onChange={(e) => {
        const r = filterNameInput(e.target.value)
        onChange(r.value)
        if (r.rejected) {
          setFlash(r.rejected)
          if (timer.current) clearTimeout(timer.current)
          timer.current = setTimeout(() => setFlash(false), REJECT_FLASH_MS)
        }
      }}
    />
  )
}
