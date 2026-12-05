import { Segmented } from '../../primitives'

export type BulletType = 'bullets' | 'stars'

/** Bullet type stored in P2 bit 7 (Tiger, Spinning gun: ZZT's "Firing type?"). */
export function bulletTypeOf(p2: number): BulletType {
  return p2 & 0x80 ? 'stars' : 'bullets'
}

export function withBulletType(p2: number, t: BulletType): number {
  return t === 'stars' ? (p2 | 0x80) & 0xff : p2 & 0x7f
}

export interface BulletTypeToggleProps {
  value: BulletType
  onChange: (value: BulletType) => void
  label?: string
  disabled?: boolean
}

/** `[Bullets │ Stars]` (UI-SPEC §10.2, P2 bit 7). */
export function BulletTypeToggle({ value, onChange, label = 'Fires', disabled }: BulletTypeToggleProps) {
  return (
    <Segmented<BulletType>
      value={value}
      onChange={onChange}
      disabled={disabled}
      aria-label={label}
      size="sm"
      options={[
        { value: 'bullets', label: 'Bullets', tooltip: 'Shoots bullets (P2 bit 7 off)' },
        { value: 'stars', label: 'Stars', tooltip: 'Throws stars that chase the player (P2 bit 7 on)' },
      ]}
    />
  )
}
