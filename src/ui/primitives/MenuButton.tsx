import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ChevronDownIcon } from '../icons'
import { Button, type ButtonSize, type ButtonVariant } from './Button'
import { IconButton, type IconButtonSize, type IconButtonVariant } from './IconButton'
import type { Placement } from './internal/position'
import { Menu, type MenuEntry, type MenuItem } from './Menu'

export interface MenuButtonProps {
  items: ReadonlyArray<MenuEntry>
  /** Button text (or the accessible name when `iconOnly`). */
  label: string
  /** Visible content instead of `label` (text buttons only). */
  children?: ReactNode
  /** Leading icon; with `iconOnly` the trigger is an IconButton. */
  icon?: ReactNode
  iconOnly?: boolean
  /** Show a ▾ chevron after the text. Default true for text buttons. */
  chevron?: boolean
  variant?: ButtonVariant
  size?: ButtonSize
  iconVariant?: IconButtonVariant
  iconSize?: IconButtonSize
  /** Tooltip shortcut for icon-only triggers. */
  shortcut?: string
  disabled?: boolean
  disabledReason?: string
  onSelect?: (item: MenuItem) => void
  placement?: Placement
  minWidth?: number
  maxWidth?: number
  /** Controlled open state (optional). */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  className?: string
}

/**
 * A button that opens a Menu (WAI-ARIA menu button): click, Enter, Space or
 * ArrowDown open it with the first item focused, ArrowUp with the last;
 * focus returns to the button when the menu closes by keyboard or selection.
 */
export function MenuButton({
  items,
  label,
  children,
  icon,
  iconOnly,
  chevron,
  variant = 'ghost',
  size,
  iconVariant,
  iconSize,
  shortcut,
  disabled,
  disabledReason,
  onSelect,
  placement = 'bottom-start',
  minWidth,
  maxWidth,
  open: controlledOpen,
  onOpenChange,
  className,
}: MenuButtonProps) {
  const menuId = useId()
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const [uncontrolled, setUncontrolled] = useState(false)
  const [focus, setFocus] = useState<'first' | 'last'>('first')
  const open = controlledOpen ?? uncontrolled
  const setOpen = (v: boolean) => {
    if (controlledOpen === undefined) setUncontrolled(v)
    onOpenChange?.(v)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setFocus(e.key === 'ArrowDown' ? 'first' : 'last')
      setOpen(true)
    }
  }
  const onClick = () => {
    if (disabled) return
    setFocus('first')
    setOpen(!open)
  }
  const common = {
    ref: triggerRef,
    'aria-haspopup': 'menu' as const,
    'aria-expanded': open,
    'aria-controls': open ? menuId : undefined,
    disabled,
    disabledReason,
    onClick,
    onKeyDown,
    className,
  }

  return (
    <>
      {iconOnly ? (
        <IconButton {...common} icon={icon} label={label} shortcut={shortcut} variant={iconVariant} size={iconSize} pressed={undefined} active={open} />
      ) : (
        <Button
          {...common}
          variant={variant}
          size={size}
          icon={icon}
          iconEnd={chevron === false ? undefined : <ChevronDownIcon size={14} />}
        >
          {children ?? label}
        </Button>
      )}
      <Menu
        id={menuId}
        open={open}
        anchor={triggerRef}
        items={items}
        placement={placement}
        initialFocus={focus}
        minWidth={minWidth}
        maxWidth={maxWidth}
        aria-label={label}
        onSelect={onSelect}
        onClose={() => setOpen(false)}
      />
    </>
  )
}
