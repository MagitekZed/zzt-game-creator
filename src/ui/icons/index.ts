/**
 * Icons (UI-SPEC §3.7: Lucide, stroke 1.75, currentColor). Owned by WP0b.
 *
 * Every export wraps the Lucide component with the design-system defaults
 * (strokeWidth 1.75, size 16; pass size={ICON_SIZE_RAIL} on the tool rail).
 * Props still override them. Import icons from here, not from lucide-react,
 * so the stroke stays consistent. Missing an icon? Add it to the list below.
 */

import { createElement, type ReactElement, type Ref } from 'react'
import {
  ArrowLeftRight as LArrowLeftRight,
  ArrowRight as LArrowRight,
  Ban as LBan,
  BookOpen as LBookOpen,
  Check as LCheck,
  ChevronDown as LChevronDown,
  ChevronLeft as LChevronLeft,
  ChevronRight as LChevronRight,
  ChevronUp as LChevronUp,
  CircleAlert as LCircleAlert,
  CircleCheck as LCircleCheck,
  CircleDashed as LCircleDashed,
  CircleHelp as LCircleHelp,
  CircleX as LCircleX,
  ClipboardPaste as LClipboardPaste,
  Code as LCode,
  Command as LCommand,
  Copy as LCopy,
  Crosshair as LCrosshair,
  Download as LDownload,
  Ellipsis as LEllipsis,
  Eraser as LEraser,
  ExternalLink as LExternalLink,
  Eye as LEye,
  EyeOff as LEyeOff,
  File as LFile,
  FilePlus as LFilePlus,
  Filter as LFilter,
  Flag as LFlag,
  FolderOpen as LFolderOpen,
  GripVertical as LGripVertical,
  Grid3x3 as LGrid3x3,
  Hand as LHand,
  History as LHistory,
  House as LHouse,
  Info as LInfo,
  Keyboard as LKeyboard,
  Layers as LLayers,
  Link as LLink,
  LoaderCircle as LLoaderCircle,
  Locate as LLocate,
  Lock as LLock,
  LockOpen as LLockOpen,
  Map as LMap,
  MapPin as LMapPin,
  Maximize as LMaximize,
  Maximize2 as LMaximize2,
  Minimize2 as LMinimize2,
  Minus as LMinus,
  Moon as LMoon,
  Music as LMusic,
  Octagon as LOctagon,
  OctagonAlert as LOctagonAlert,
  PaintBucket as LPaintBucket,
  PanelBottom as LPanelBottom,
  PanelLeft as LPanelLeft,
  PanelRight as LPanelRight,
  Pencil as LPencil,
  Pin as LPin,
  PinOff as LPinOff,
  Pipette as LPipette,
  Play as LPlay,
  Plus as LPlus,
  Redo2 as LRedo2,
  RotateCcw as LRotateCcw,
  Save as LSave,
  Scissors as LScissors,
  Search as LSearch,
  Settings as LSettings,
  SlidersHorizontal as LSlidersHorizontal,
  Slash as LSlash,
  Square as LSquare,
  SquareDashedMousePointer as LSquareDashedMousePointer,
  Star as LStar,
  Timer as LTimer,
  Trash2 as LTrash2,
  TriangleAlert as LTriangleAlert,
  Type as LType,
  Undo2 as LUndo2,
  Unlink as LUnlink,
  Upload as LUpload,
  Volume2 as LVolume2,
  VolumeX as LVolumeX,
  Wrench as LWrench,
  X as LX,
  ZoomIn as LZoomIn,
  ZoomOut as LZoomOut,
  type LucideIcon,
  type LucideProps,
} from 'lucide-react'

/** Lucide stroke width used everywhere (§3.7). */
export const ICON_STROKE_WIDTH = 1.75
/** Icon size in panels (§3.5). */
export const ICON_SIZE = 16
/** Icon size on the tool rail (§3.5). */
export const ICON_SIZE_RAIL = 18

export type IconProps = Omit<LucideProps, 'ref'> & { ref?: Ref<SVGSVGElement> }
export type Icon = ((props: IconProps) => ReactElement) & { displayName?: string }

/** Wraps a Lucide icon with the design-system defaults (and optional fixed props, e.g. a fill). */
export function defineIcon(base: LucideIcon, name: string, fixed?: Partial<IconProps>): Icon {
  const icon = ({ strokeWidth = ICON_STROKE_WIDTH, size = ICON_SIZE, ...rest }: IconProps): ReactElement =>
    createElement(base, { strokeWidth, size, ...fixed, ...rest })
  icon.displayName = name
  return icon
}

// ── Tool rail (§2.6) ────────────────────────────────────────────────────
export const PencilIcon = defineIcon(LPencil, 'PencilIcon')
export const EraserIcon = defineIcon(LEraser, 'EraserIcon')
/** Straight line tool. */
export const SlashIcon = defineIcon(LSlash, 'SlashIcon')
/** Rectangle tool (outline). */
export const SquareIcon = defineIcon(LSquare, 'SquareIcon')
/** Rectangle tool (filled): Lucide has no square-filled, so Square with a currentColor fill. */
export const SquareFilledIcon = defineIcon(LSquare, 'SquareFilledIcon', { fill: 'currentColor' })
export const PaintBucketIcon = defineIcon(LPaintBucket, 'PaintBucketIcon')
/** Select tool (mouse-pointer-square-dashed). */
export const SelectToolIcon = defineIcon(LSquareDashedMousePointer, 'SelectToolIcon')
export const PipetteIcon = defineIcon(LPipette, 'PipetteIcon')
export const TypeIcon = defineIcon(LType, 'TypeIcon')
export const HandIcon = defineIcon(LHand, 'HandIcon')

// ── Validation levels (§14.1: shape, never colour alone) ────────────────
/** Blocker: filled octagon. */
export const BlockerIcon = defineIcon(LOctagon, 'BlockerIcon', { fill: 'currentColor' })
/** Blocker in dialogs (octagon with a mark, e.g. the export gate). */
export const OctagonAlertIcon = defineIcon(LOctagonAlert, 'OctagonAlertIcon')
/** Error: circle with ×. */
export const ErrorIcon = defineIcon(LCircleX, 'ErrorIcon')
/** Warning: triangle. */
export const WarningIcon = defineIcon(LTriangleAlert, 'WarningIcon')
/** Tidy-up: wrench. */
export const TidyIcon = defineIcon(LWrench, 'TidyIcon')
/** Info: circle-i. */
export const InfoIcon = defineIcon(LInfo, 'InfoIcon')
/** Style lint: dotted circle. */
export const StyleIcon = defineIcon(LCircleDashed, 'StyleIcon')
export const CircleCheckIcon = defineIcon(LCircleCheck, 'CircleCheckIcon')
export const CircleAlertIcon = defineIcon(LCircleAlert, 'CircleAlertIcon')

// ── Chrome ──────────────────────────────────────────────────────────────
export const PlayIcon = defineIcon(LPlay, 'PlayIcon')
export const ChevronDownIcon = defineIcon(LChevronDown, 'ChevronDownIcon')
export const ChevronUpIcon = defineIcon(LChevronUp, 'ChevronUpIcon')
export const ChevronLeftIcon = defineIcon(LChevronLeft, 'ChevronLeftIcon')
export const ChevronRightIcon = defineIcon(LChevronRight, 'ChevronRightIcon')
export const SearchIcon = defineIcon(LSearch, 'SearchIcon')
export const HelpIcon = defineIcon(LCircleHelp, 'HelpIcon')
export const SettingsIcon = defineIcon(LSettings, 'SettingsIcon')
export const CommandIcon = defineIcon(LCommand, 'CommandIcon')
export const EyeIcon = defineIcon(LEye, 'EyeIcon')
export const EyeOffIcon = defineIcon(LEyeOff, 'EyeOffIcon')
export const GridIcon = defineIcon(LGrid3x3, 'GridIcon')
export const ZoomInIcon = defineIcon(LZoomIn, 'ZoomInIcon')
export const ZoomOutIcon = defineIcon(LZoomOut, 'ZoomOutIcon')
export const MinusIcon = defineIcon(LMinus, 'MinusIcon')
export const PlusIcon = defineIcon(LPlus, 'PlusIcon')
/** Fit zoom. */
export const FitIcon = defineIcon(LMaximize, 'FitIcon')
export const MaximizeIcon = defineIcon(LMaximize2, 'MaximizeIcon')
export const MinimizeIcon = defineIcon(LMinimize2, 'MinimizeIcon')
export const MapIcon = defineIcon(LMap, 'MapIcon')
export const MapPinIcon = defineIcon(LMapPin, 'MapPinIcon')
export const LayersIcon = defineIcon(LLayers, 'LayersIcon')
export const CloseIcon = defineIcon(LX, 'CloseIcon')
export const CheckIcon = defineIcon(LCheck, 'CheckIcon')
export const MoreIcon = defineIcon(LEllipsis, 'MoreIcon')
export const LockIcon = defineIcon(LLock, 'LockIcon')
export const UnlockIcon = defineIcon(LLockOpen, 'UnlockIcon')
export const PinIcon = defineIcon(LPin, 'PinIcon')
export const PinOffIcon = defineIcon(LPinOff, 'PinOffIcon')
export const StarIcon = defineIcon(LStar, 'StarIcon')
export const TrashIcon = defineIcon(LTrash2, 'TrashIcon')
export const CopyIcon = defineIcon(LCopy, 'CopyIcon')
export const CutIcon = defineIcon(LScissors, 'CutIcon')
export const PasteIcon = defineIcon(LClipboardPaste, 'PasteIcon')
export const UndoIcon = defineIcon(LUndo2, 'UndoIcon')
export const RedoIcon = defineIcon(LRedo2, 'RedoIcon')
export const HistoryIcon = defineIcon(LHistory, 'HistoryIcon')
export const SaveIcon = defineIcon(LSave, 'SaveIcon')
export const DownloadIcon = defineIcon(LDownload, 'DownloadIcon')
export const UploadIcon = defineIcon(LUpload, 'UploadIcon')
export const FolderOpenIcon = defineIcon(LFolderOpen, 'FolderOpenIcon')
export const FileIcon = defineIcon(LFile, 'FileIcon')
export const FilePlusIcon = defineIcon(LFilePlus, 'FilePlusIcon')
export const HomeIcon = defineIcon(LHouse, 'HomeIcon')
export const CodeIcon = defineIcon(LCode, 'CodeIcon')
export const PanelLeftIcon = defineIcon(LPanelLeft, 'PanelLeftIcon')
export const PanelRightIcon = defineIcon(LPanelRight, 'PanelRightIcon')
export const PanelBottomIcon = defineIcon(LPanelBottom, 'PanelBottomIcon')
export const LinkIcon = defineIcon(LLink, 'LinkIcon')
export const UnlinkIcon = defineIcon(LUnlink, 'UnlinkIcon')
export const ArrowRightIcon = defineIcon(LArrowRight, 'ArrowRightIcon')
/** Two-way exit (⇄). */
export const TwoWayIcon = defineIcon(LArrowLeftRight, 'TwoWayIcon')
/** Dark board (☾). */
export const DarkIcon = defineIcon(LMoon, 'DarkIcon')
/** Time limit (⏱). */
export const TimerIcon = defineIcon(LTimer, 'TimerIcon')
/** Shots disabled / ignored (⊘). */
export const BanIcon = defineIcon(LBan, 'BanIcon')
export const CrosshairIcon = defineIcon(LCrosshair, 'CrosshairIcon')
export const LocateIcon = defineIcon(LLocate, 'LocateIcon')
export const KeyboardIcon = defineIcon(LKeyboard, 'KeyboardIcon')
export const BookIcon = defineIcon(LBookOpen, 'BookIcon')
export const MusicIcon = defineIcon(LMusic, 'MusicIcon')
export const VolumeIcon = defineIcon(LVolume2, 'VolumeIcon')
export const MuteIcon = defineIcon(LVolumeX, 'MuteIcon')
export const RestartIcon = defineIcon(LRotateCcw, 'RestartIcon')
export const SpinnerIcon = defineIcon(LLoaderCircle, 'SpinnerIcon')
export const GripIcon = defineIcon(LGripVertical, 'GripIcon')
export const ExternalLinkIcon = defineIcon(LExternalLink, 'ExternalLinkIcon')
export const FilterIcon = defineIcon(LFilter, 'FilterIcon')
export const FlagIcon = defineIcon(LFlag, 'FlagIcon')
export const SlidersIcon = defineIcon(LSlidersHorizontal, 'SlidersIcon')

/** Rail tool → icon (§2.6). Keys match the tool names used in the spec. */
export const TOOL_ICONS = {
  select: SelectToolIcon,
  pencil: PencilIcon,
  eraser: EraserIcon,
  line: SlashIcon,
  rect: SquareIcon,
  rectFilled: SquareFilledIcon,
  fill: PaintBucketIcon,
  eyedropper: PipetteIcon,
  text: TypeIcon,
  hand: HandIcon,
} as const satisfies Record<string, Icon>

/** Validation UI level → icon (§14.1). */
export const LEVEL_ICONS = {
  blocker: BlockerIcon,
  error: ErrorIcon,
  warning: WarningIcon,
  tidy: TidyIcon,
  info: InfoIcon,
  style: StyleIcon,
} as const satisfies Record<string, Icon>
