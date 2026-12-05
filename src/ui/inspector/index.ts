/**
 * WP5 Inspector: public components (UI-SPEC §10, §24.3).
 *
 * - RightDock: tabs Tile · Board · Stats; renders the Code panel (WP6) in
 *   place of the tabs while code.panelOpen. Mounts PassageDestinationPopover.
 * - TileInspector (§10.1), StatEditorRegistry (§10.2 element → editor),
 *   BoardInfoPanel + ExitCompass (§10.3), StatsList (§10.5).
 * - Widgets (§10.2): ParamSlider, DirectionPad, CharPicker, BoardPicker
 *   (+ BoardList), BulletTypeToggle, BindBanner, PassageArrivalInfo,
 *   ColourField, BoardThumb.
 * - Placement prompts (§10.4): PlacementPromptBanner (rendered in the Tile
 *   tab) and PassageDestinationPopover (a singleton; safe to mount twice).
 */

export { RightDock } from './RightDock'
export { TileInspector } from './tile/TileInspector'
export { StatEditorRegistry, getStatEditor } from './tile/StatEditors'
export type { StatEditorProps } from './tile/StatEditors'
export { ParamSlider } from './widgets/ParamSlider'
export type { ParamSliderProps } from './widgets/ParamSlider'
export { DirectionPad } from './widgets/DirectionPad'
export type { DirectionPadProps } from './widgets/DirectionPad'
export { CharPicker } from './widgets/CharPicker'
export type { CharPickerProps } from './widgets/CharPicker'
export { BoardPicker, BoardList } from './widgets/BoardPicker'
export type { BoardPickerProps, BoardListProps, BoardPickerMode } from './widgets/BoardPicker'
export { BulletTypeToggle, bulletTypeOf, withBulletType } from './widgets/BulletTypeToggle'
export type { BulletType, BulletTypeToggleProps } from './widgets/BulletTypeToggle'
export { BindBanner } from './widgets/BindBanner'
export { PassageArrivalInfo } from './widgets/PassageArrivalInfo'
export { ColourField } from './widgets/ColourField'
export { BoardThumb } from './widgets/BoardThumb'
export { PlacementPromptBanner } from './prompt/PlacementPromptBanner'
export { PassageDestinationPopover } from './prompt/PassageDestinationPopover'
export { BoardInfoPanel } from './board/BoardInfoPanel'
export { ExitCompass } from './board/ExitCompass'
export { StatsList } from './stats/StatsList'
