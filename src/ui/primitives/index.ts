/**
 * Design-system primitives (WP0b; UI-SPEC §3.7, §22, §23, §24.3 WP0).
 * Every WP builds its UI from these instead of ad-hoc controls.
 */

export { Badge } from './Badge'
export type { BadgePreset, BadgeProps, BadgeShape, BadgeTone, BadgeVariant } from './Badge'

export { Button } from './Button'
export type { ButtonProps, ButtonSize, ButtonVariant } from './Button'

export { ConfirmDialog } from './ConfirmDialog'
export type { ConfirmDialogProps } from './ConfirmDialog'

export { ContextMenu, useContextMenu } from './ContextMenu'
export type { ContextMenuProps, ContextMenuTriggerProps, Point } from './ContextMenu'

export { Dialog } from './Dialog'
export type { DialogCloseReason, DialogProps } from './Dialog'

export { Drawer } from './Drawer'
export type { DrawerProps, DrawerResize, DrawerSide } from './Drawer'

export { EmptyState } from './EmptyState'
export type { EmptyStateProps } from './EmptyState'
export { PanelLoading } from './PanelLoading'
export type { PanelLoadingProps } from './PanelLoading'

export { Glyph } from './Glyph'
export type { GlyphProps } from './Glyph'
export { GlyphAtlas, deviceScaleFor, drawGlyph, glyphAtlas, renderGlyphPixels } from './glyphAtlas'
export type { GlyphBlinkMode, GlyphContext, GlyphPixels, GlyphRenderOptions } from './glyphAtlas'

export { IconButton } from './IconButton'
export type { IconButtonProps, IconButtonSize, IconButtonVariant } from './IconButton'

export { Input } from './Input'
export type { InputProps, InputSize } from './Input'

export { Kbd, formatKeyLabel, splitCombo, toAriaKeyShortcuts } from './Kbd'
export type { KbdProps } from './Kbd'

export { Menu } from './Menu'
export type { MenuCloseReason, MenuEntry, MenuGroupLabel, MenuItem, MenuProps, MenuSeparator } from './Menu'
export { MenuButton } from './MenuButton'
export type { MenuButtonProps } from './MenuButton'

export { Meter, meterLevel } from './Meter'
export type { MeterLevel, MeterProps } from './Meter'

export { NumberField, clampNumber, evaluateNumberInput, formatNumberValue, parseNumberInput } from './NumberField'
export type { NumberEvaluation, NumberFieldProps, NumberFormat } from './NumberField'

export { Popover } from './Popover'
export type { PopoverCloseReason, PopoverProps } from './Popover'

export { ResizeHandle, resizeFromDelta } from './ResizeHandle'
export type { ResizeEdge, ResizeHandleProps } from './ResizeHandle'

export { Segmented } from './Segmented'
export type { SegmentedOption, SegmentedProps } from './Segmented'

export { Switch } from './Switch'
export type { SwitchProps } from './Switch'

export { TabPanel, Tabs, getTabId, getTabPanelId } from './Tabs'
export type { TabItem, TabPanelProps, TabsProps } from './Tabs'

export { Toasts, toToastItem, toastDuration } from './Toasts'
export type { StoreToastLike, ToastAction, ToastItem, ToastKind, ToastsProps } from './Toasts'

export { Tooltip } from './Tooltip'
export type { TooltipProps, TooltipTriggerProps } from './Tooltip'

// Shared infrastructure other WPs may need.
export { Portal } from './internal/Portal'
export type { PortalProps } from './internal/Portal'
export { closeTopLayer, floatingZIndex, hasOpenLayers, pushZFloor, topLayerKind } from './internal/layers'
export type { DismissReason, LayerKind } from './internal/layers'
export { computePosition, pointRect } from './internal/position'
export type { Align, Placement, PositionOptions, PositionResult, Rect, Side } from './internal/position'
export type { AnchorProp, VirtualAnchor } from './internal/useFloating'
export { useDevicePixelRatio } from './internal/useDevicePixelRatio'
export { cx } from './internal/cx'
