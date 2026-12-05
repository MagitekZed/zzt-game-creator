import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { useStore } from '../../state/store'
import { MenuButton } from '../primitives'
import type { MenuEntry } from '../primitives'
import { boardLabel } from './names'

export interface BoardSelectProps {
  readonly value: number
  readonly onChange: (index: number) => void
  /** Accessible name of the picker (also the menu label). */
  readonly label: string
  /** Boards that cannot be chosen (e.g. the board being deleted). */
  readonly exclude?: readonly number[]
  /** Extra text after a board's label, e.g. "(title screen)". */
  readonly note?: (index: number) => string | undefined
  readonly disabled?: boolean
  readonly id?: string
  readonly children?: ReactNode
}

/** A compact board picker (menu of "3 · Cave" rows) used by the WP7 dialogs. */
export function BoardSelect({ value, onChange, label, exclude, note, disabled }: BoardSelectProps) {
  const boards = useStore((s) => s.doc.world.boards)
  const items = useMemo<MenuEntry[]>(
    () =>
      boards.map((b, i) => {
        const extra = note?.(i)
        return {
          id: String(i),
          label: `${i} · ${boardLabel(b, i)}${extra ? ` ${extra}` : ''}`,
          textValue: `${i} ${boardLabel(b, i)}`,
          radio: true,
          checked: i === value,
          disabled: exclude?.includes(i) ?? false,
          onSelect: () => onChange(i),
        }
      }),
    [boards, value, exclude, note, onChange],
  )
  const current = boards[value]
  return (
    <MenuButton label={label} items={items} variant="secondary" size="lg" disabled={disabled} maxWidth={360}>
      <span className="zgc-sr-only">{`${label}: `}</span>
      {`${value} · ${current ? boardLabel(current, value) : `(missing board ${value})`}`}
    </MenuButton>
  )
}
