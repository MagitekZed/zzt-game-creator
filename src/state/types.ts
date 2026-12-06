/**
 * Shared UI types (WP0a contract). Every UI work package imports its shared
 * vocabulary from here: tools, brush, selection, float, cell references,
 * overlays, dialogs/toasts/HUD, diagnostics, keymap presets and focus scopes.
 *
 * Coordinates are 1-based board coordinates (x 1..60, y 1..25), exactly like
 * src/core (DESIGN.md §4). Convert to pixels at the canvas boundary only.
 *
 * Immutability: like the core model, every object published in the store is
 * treated as immutable. Never write into a Selection mask or any array held
 * by the store; build a new one.
 */

import type { ByteString } from '../core/model'
import type { SaveMode } from '../core/format'

// ---------------------------------------------------------------------------
// Experience, keymaps, scopes
// ---------------------------------------------------------------------------

/** UI-SPEC §1.1. */
export type ExperienceLevel = 'basic' | 'expert'

/** UI-SPEC §20: Modern (default), ZZT 3.2, KevEdit. */
export type KeymapPreset = 'modern' | 'zzt' | 'kevedit'

/**
 * Focus scopes, UI-SPEC §4.1 (highest priority first in SCOPE_PRIORITY,
 * src/ui/input/scope.ts). 'popover' and 'atlas' are part of the spec's scope
 * list too.
 */
export type FocusScope = 'dialog' | 'playtest' | 'popover' | 'code' | 'text' | 'list' | 'atlas' | 'board'

/**
 * A command's scope (C3). 'global' commands fire in every scope except
 * 'dialog' and 'playtest'; inside text inputs and code only non-editing
 * chords fire (src/state/commands.ts `match`).
 */
export type Scope = FocusScope | 'global'

// ---------------------------------------------------------------------------
// Geometry and references
// ---------------------------------------------------------------------------

/** A 1-based board cell. */
export interface CellPos {
  readonly x: number
  readonly y: number
}

/** A 1-based rectangle of cells: top-left (x, y), size w × h (w, h >= 1). */
export interface Rect {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

/** A cell on a specific board; `statIndex` picks one of several stacked stats. */
export interface CellRef {
  /** -1 (identity.NO_BOARD) while the stat it names is away and its board was deleted, or a version restore replaced the world without it (`sid` set, no `statIndex`): nothing to show. */
  readonly boardIndex: number
  readonly x: number
  readonly y: number
  readonly statIndex?: number
  /**
   * Set by history.worldChange (identity.followStatRef) while the stat this
   * reference named is out of the world (lifted by a Move float, cut, its
   * board deleted, left out by a restored version): its identity, so the
   * reference names that stat again when it comes back.
   */
  readonly sid?: string
}

// ---------------------------------------------------------------------------
// Editor: tools, modes, brush
// ---------------------------------------------------------------------------

/** UI-SPEC §2.6 / §7. */
export type ToolId = 'select' | 'pencil' | 'eraser' | 'line' | 'rect' | 'fill' | 'eyedropper' | 'text' | 'hand'

/** Rail order (UI-SPEC §2.6: Select · Pencil, Eraser, Line, Rectangle, Fill, Eyedropper, Text · Hand). */
export const TOOL_RAIL_ORDER: readonly ToolId[] = Object.freeze([
  'select',
  'pencil',
  'eraser',
  'line',
  'rect',
  'fill',
  'eyedropper',
  'text',
  'hand',
])

/** Shift+1…9 numbering (UI-SPEC §2.6 table, "#" column): index 0 = Shift+1. */
export const TOOL_NUMBER_ORDER: readonly ToolId[] = Object.freeze([
  'pencil',
  'eraser',
  'line',
  'rect',
  'fill',
  'select',
  'eyedropper',
  'text',
  'hand',
])

/** Options bar values per tool (UI-SPEC §7). "Erase leaves" is the global pref `prefs.eraseLeaves`. */
export interface ToolOptions {
  /** Pencil "Affect": whole tile, colour byte only, or element only (§7.1). */
  readonly pencilAffect: 'tile' | 'colour' | 'element'
  /** Straight line connectivity (§7.3): auto = 4 for Line wall, 8 otherwise. */
  readonly lineConnectivity: 'auto' | '4' | '8'
  /** Rectangle outline / filled (§7.4). */
  readonly rectFilled: boolean
  /** Fill match mode (§7.5), as core FloodMode: ZZT match or same element. */
  readonly fillMode: 'zzt' | 'sameElement'
  /** Select combine mode (§7.6). */
  readonly selectMode: 'replace' | 'add' | 'subtract'
  /** Eyedropper picks tile + stat, or colour only (§7.7). */
  readonly eyedropperMode: 'tile' | 'colour'
  /** Text tool Enter behaviour (§7.8). */
  readonly textEnter: 'newline' | 'exit'
}

/** UI-SPEC §4.4: Normal / Draw (Tab) / Text (F4). Selection, Float, Shape anchor and Prompt are separate state. */
export type EditorMode = 'normal' | 'draw' | 'text'

/** UI-SPEC §4.2. */
export type Modality = 'keyboard' | 'mouse'

/** The choice colour (ZZT's cursorColor, extended): fg 0–15, bg 0–7, blink. UI-SPEC §6.1. */
export interface ChoiceColour {
  readonly fg: number
  readonly bg: number
  readonly blink: boolean
}

/**
 * Stat fields a brush carries (UI-SPEC §6.1). Under, Leader/Follower and
 * DataPos are never carried by a brush.
 */
export interface StatTemplate {
  readonly cycle: number
  readonly p1: number
  readonly p2: number
  readonly p3: number
  readonly stepX: number
  readonly stepY: number
  /** Program by value (CP437 bytes, CR line ends). */
  readonly code?: ByteString
  /** Where the code came from, e.g. '#7 @guard' (brush line "from #7 @guard"). */
  readonly codeSource?: string
  /** "Share code between copies (bind)", off by default (§6.2). */
  readonly shareCode?: boolean
}

/** Where the current brush came from (drives slot auto-push and palette highlighting). */
export type BrushSource =
  | 'default'
  | 'palette'
  | 'menu'
  | 'pattern'
  | 'slot'
  | 'eyedropper'
  | 'pickup'
  | 'acquire'
  | 'drop'
  | 'inspector'
  | 'template'

/**
 * The brush (UI-SPEC §6.1): element + exact colour byte (+ stat template for
 * stat elements, + character for text elements, whose colour byte IS the
 * character).
 */
export interface Brush {
  readonly element: number
  /** The exact colour byte placed. For text elements 47..53 this equals `char`. */
  readonly colour: number
  readonly stat?: StatTemplate
  /** CP437 character for text elements. */
  readonly char?: number
  readonly source: BrushSource
}

/** Number of brush slots (UI-SPEC §6.4: 10 recent slots; the first five shown). */
export const SLOT_COUNT = 10
/** Unified pattern/slot chip indices: 0..4 = patterns 1–5, 5..14 = slots[0..9]; -1 = none. */
export const PATTERN_COUNT = 5

// ---------------------------------------------------------------------------
// Selection, float, clipboard
// ---------------------------------------------------------------------------

/**
 * UI-SPEC §8.1: a 60×25 bitmask (index = (y-1)*60 + (x-1), non-zero =
 * selected) plus its bounds. `anchor` is the fixed corner for keyboard
 * extension (Shift+arrows) and Select-tool Space corners.
 */
export interface Selection {
  readonly mask: Uint8Array
  /** Bounding rectangle of the set cells; null when empty. */
  readonly bounds: Rect | null
  /** Number of selected cells. */
  readonly count: number
  readonly anchor?: CellPos
}

/**
 * A clipboard clip (UI-SPEC §8.1, core `copyRegion` → `Clip`). The concrete
 * type comes from src/core/ops; this structural minimum (size + optional
 * source) is all the store needs, so the core type is assignable to it.
 * Float services narrow it back to the core type.
 */
export interface ClipRef {
  readonly w: number
  readonly h: number
}

/** Float origin (§8.2): a paste (Ctrl+V), a move (M / drag), a duplicate (Ctrl+D / Alt+drag). */
export type FloatOrigin = 'paste' | 'move' | 'duplicate'

/**
 * A floating selection (UI-SPEC §8.3). Protocol: a float always lives inside
 * an open document transaction (`doc.txn`) started when it was created; a
 * move float has already lifted (erased) its source cells inside that
 * transaction. `cancelFloat` = `doc.cancel()` (byte-exact restore);
 * `commitFloat` stamps the clip with `EditorServices.floatOps.stamp` and
 * commits. Both are implemented by the editor slice.
 */
export interface Float {
  readonly clip: ClipRef
  /** Board position of the clip's top-left cell (may be partly off-board). */
  readonly x: number
  readonly y: number
  readonly origin: FloatOrigin
  readonly boardIndex: number
  /** "Skip empty tiles" (T in float scope). */
  readonly skipEmpty: boolean
  /** "Under: Keep copied / Use destination" (U in float scope). */
  readonly underMode: 'keep' | 'destination'
  /** Number of cells currently outside the board (for the HUD; updated by moveFloat). */
  readonly clipped: number
  /**
   * The selection held when the float was made (liftFloat / pasteFloat).
   * `cancelFloat` restores it (unless a new selection was made meanwhile):
   * Esc cancels the float, the next Esc clears the selection (§4.3).
   * Committing does not bring it back.
   */
  readonly prevSelection?: Selection | null
}

export type FloatOptionKey = 'skipEmpty' | 'underMode'

/** Keyboard two-step shapes and Select corners (UI-SPEC §4.4 "Shape anchor"). */
export interface ShapeAnchor {
  readonly x: number
  readonly y: number
  readonly tool: 'line' | 'rect' | 'select'
}

/** Text mode caret (§7.8). `startX` is the column Enter returns to (Modern/KevEdit). */
export interface TextCaret {
  readonly x: number
  readonly y: number
  readonly startX: number
}

/**
 * Placement prompt fields in ZZT's order (§10.4: P1 → code → P2 → bullet type
 * → direction → board), derived from the element's prompt names.
 */
export type PromptField = 'p1' | 'code' | 'p2' | 'bulletType' | 'direction' | 'board'

/** UI-SPEC §10.4 placement prompt ("Placing Lion — Enter: next · Esc: cancel placement"). */
export interface PromptState {
  readonly ref: CellRef
  readonly element: number
  readonly fields: readonly PromptField[]
  /** Index into `fields` of the current field. */
  readonly step: number
}

/** How a board switch was requested (lets the board toast / crossfade decide what to show). */
export type BoardSwitchVia =
  | 'nav'
  | 'switcher'
  | 'list'
  | 'map'
  | 'exit'
  | 'passage'
  | 'history'
  | 'locate'
  | 'last'
  | 'load'
  | 'api'

// ---------------------------------------------------------------------------
// View: overlays, layout, dialogs, toasts, HUD
// ---------------------------------------------------------------------------

/** Blink overlay (`O B`): Animate → Still → Bright backgrounds. */
export type BlinkMode = 'animate' | 'still' | 'bright'

/** UI-SPEC §5.3. Each flag is the overlay's on/off state; defaults in DEFAULT_OVERLAYS (view slice). */
export interface OverlayFlags {
  /** `O I` Invisible walls as ░ (editor view); off = game view. */
  readonly invisibleAsBlock: boolean
  /** `O S` Stat markers. */
  readonly statMarkers: boolean
  /** `O U` Stats under tiles. */
  readonly statsUnder: boolean
  /** `O E` Coloured empties. */
  readonly colouredEmpties: boolean
  /** `O N` Object names (pills at ≥ 2×, hover-only below). */
  readonly objectNames: boolean
  /** `O P` Passage destinations. */
  readonly passageDestinations: boolean
  /** `O M` Problem markers. */
  readonly problemMarkers: boolean
  /** `O D` Dark preview. */
  readonly darkPreview: boolean
  /** `O T` Torch lit (with dark preview). */
  readonly torchLit: boolean
  /** `O B` Blink mode. */
  readonly blink: BlinkMode
  /** `O A` Animate ticks (preview only). */
  readonly animateTicks: boolean
  /** `O G` / Ctrl+' Grid. */
  readonly grid: boolean
  /** `O R` Rulers. */
  readonly rulers: boolean
  /** `O X` Blocked edge entries. */
  readonly blockedEdges: boolean
  /** `O C` Crosshair. */
  readonly crosshair: boolean
  /** `O L` Player start ring. */
  readonly playerStart: boolean
}

/** Boolean overlay keys; 'blink' cycles; 'hidden' is the `O H` master toggle (U, E, N, P, S). */
export type OverlayKey = { [K in keyof OverlayFlags]: OverlayFlags[K] extends boolean ? K : never }[keyof OverlayFlags] | 'blink' | 'hidden'

/** The overlays `O H` toggles together (§5.3). */
export const HIDDEN_THINGS_OVERLAYS = Object.freeze([
  'statsUnder',
  'colouredEmpties',
  'objectNames',
  'passageDestinations',
  'statMarkers',
] as const)

export type LeftTab = 'elements' | 'boards'
export type RightTab = 'tile' | 'board' | 'stats'
export type DrawerTab = 'problems' | 'references' | 'history' | 'find'
export type CenterMode = 'board' | 'map'
/** Home screen vs editor (UI-SPEC §15.1). doc.world always holds a world; Home is a view state. */
export type Screen = 'home' | 'editor'

export interface DrawerLayout {
  readonly open: boolean
  readonly tab: DrawerTab
  readonly height: number
}

/** UI-SPEC §2.1 region sizes and visibility (persisted defaults live in prefs.layout). */
export interface LayoutState {
  readonly leftWidth: number
  readonly leftTab: LeftTab
  readonly leftCollapsed: boolean
  /** Brush section collapsed to a 40 h strip (§2.1). */
  readonly brushCollapsed: boolean
  readonly rightWidth: number
  readonly rightTab: RightTab
  readonly rightCollapsed: boolean
  readonly codeWidth: number
  readonly drawer: DrawerLayout
  readonly focusMode: boolean
  readonly helpOpen: boolean
  readonly helpTopic: string | null
}

/** Patch for setLayout; `drawer` may be patched partially. */
export type LayoutPatch = Partial<Omit<LayoutState, 'drawer'>> & { readonly drawer?: Partial<DrawerLayout> }

/** Known dialogs (owning WP in brackets); other strings are allowed for WP-local dialogs. */
export type DialogKind =
  | 'confirm' // [WP0b ConfirmDialog]
  | 'settings' // [WP1]
  | 'shortcutSheet' // [WP1]
  | 'worldSettings' // [WP7]
  | 'deleteBoard' // [WP7]
  | 'clearBoard' // [WP7]
  | 'transfer' // [WP7]
  | 'brdImport' // [WP7]
  | 'newWorld' // [WP8]
  | 'saveAs' // [WP8]
  | 'sav' // [WP8]
  | 'versionHistory' // [WP8]
  | 'exportGate' // [WP9]
  | 'playWith' // [WP10]
  | 'welcome' // [WP11]
  | (string & {})

export interface DialogState {
  readonly id: string
  readonly kind: DialogKind
  /** Modal dialogs put the dispatcher in 'dialog' scope (default true). */
  readonly modal: boolean
  /** Dialog-specific props; the dialog component narrows them. */
  readonly props?: Readonly<Record<string, unknown>>
}

export type DialogInput = Omit<DialogState, 'id' | 'modal'> & { readonly id?: string; readonly modal?: boolean }

export type ToastKind = 'info' | 'success' | 'warning' | 'error'

export interface ToastAction {
  readonly label: string
  /** Run a registered command… */
  readonly commandId?: string
  readonly args?: unknown
  /** …or a callback. */
  readonly run?: () => void
}

export interface Toast {
  readonly id: string
  readonly kind: ToastKind
  readonly message: string
  readonly actions?: readonly ToastAction[]
  /** Auto-dismiss after this many ms; null = sticky. */
  readonly durationMs: number | null
  readonly ts: number
}

export type ToastInput = Omit<Toast, 'id' | 'ts' | 'durationMs' | 'kind'> & {
  readonly id?: string
  readonly kind?: ToastKind
  readonly durationMs?: number | null
}

/** Transient message at the cursor / StatusBar hint (UI-SPEC §2.7, §14.4). */
export interface HudMessage {
  readonly text: string
  readonly kind: 'info' | 'refusal' | 'warning'
  /** Help topic or rule ID for the "Why?" link. */
  readonly why?: string
  readonly ts: number
  /** Default 2000 ms; the HUD component clears it. */
  readonly durationMs?: number
}

export type HudInput = Omit<HudMessage, 'ts' | 'kind'> & { readonly kind?: HudMessage['kind'] }

/** A flash request for the overlay canvas (§22 Locate / Undo flash). */
export interface FlashRequest {
  /** Increments for every request so the same rect can flash twice. */
  readonly id: number
  readonly boardIndex: number
  readonly rect: Rect
  readonly kind: 'undo' | 'redo' | 'locate'
}

/** Target of view.locate (problems, references, stats rows, find). */
export interface LocateTarget {
  readonly boardIndex: number
  readonly x?: number
  readonly y?: number
  readonly statIndex?: number
  /** Area to flash; defaults to the cell. */
  readonly rect?: Rect
  /** Open the program at a line (code problems, references). */
  readonly code?: { readonly statIndex: number; readonly line: number; readonly col?: number }
  /** Inspect the cell (default true when x/y are given). */
  readonly inspect?: boolean
}

// ---------------------------------------------------------------------------
// Editor metadata (per world; IndexedDB, never in the .ZZT)
// ---------------------------------------------------------------------------

export interface WorldOrigin {
  /** File name the world came from (e.g. 'CASTLE.ZZT'); null for a new world. */
  readonly fileName: string | null
  readonly mode: SaveMode
}

/** Playtest options (UI-SPEC §17.4); remembered per world in meta.playtestOptions. */
export interface PlaytestOverrides {
  readonly health?: number
  readonly ammo?: number
  readonly gems?: number
  readonly torches?: number
  readonly score?: number
  /** 7 booleans in KEY_NAMES order. */
  readonly keys?: readonly boolean[]
  readonly flags?: readonly string[]
}

export interface PlaytestOptions {
  readonly autoP: boolean
  /** 600–3000 ms. */
  readonly delayMs: number
  /** CFG `*` (hide ZZT's built-in editor). */
  readonly hideEditor: boolean
  readonly blink: boolean
  /** 0..1 */
  readonly volume: number
  readonly remember: boolean
  readonly overrides: PlaytestOverrides
}

/** UI-SPEC §24.2 doc.meta. Board-indexed records are fixed up by board operations (WP7) via doc.apply opts.meta. */
export interface EditorMeta {
  /** World-map node positions by board index. */
  readonly atlasPositions: Readonly<Record<number, CellPos>>
  /**
   * Lint "Ignore on this line" keys: `oop:p<pid>:RULE:lineHash`, the program's
   * identity + rule + line hash (state/validation/identityKeys.ts).
   */
  readonly suppressions: readonly string[]
  /**
   * Ignored diagnostic IDs (state/validation/ids.ts): lint and stat/program
   * findings by identity (`o|RULE|p<pid>|hash`, `v|RULE|sev|s<sid>`), other
   * validator findings by position (`v|RULE|sev|board|stat|x,y…`). World
   * changes never rewrite them; an entry whose stat or program is not in the
   * world is listed as parked (validation/parked.ts).
   */
  readonly ignoredDiagnostics: readonly string[]
  /** Last stat values used per element = that element's brush template (§10.2). */
  readonly elementTemplates: Readonly<Record<number, StatTemplate>>
  readonly favourites: readonly number[]
  /** Last 12 elements placed. */
  readonly recentElements: readonly number[]
  readonly playtestOptions: PlaytestOptions | null
  /** Keyboard cursor per board (mirrors editor.cursor for the current board). */
  readonly cursorByBoard: Readonly<Record<number, CellPos>>
  readonly origin: WorldOrigin
}

// ---------------------------------------------------------------------------
// Diagnostics (C6)
// ---------------------------------------------------------------------------

/**
 * The core diagnostic (DESIGN.md §3.9). Declared here because
 * src/core/validate did not exist when this contract was written; it must
 * stay structurally identical to core's `Diagnostic` (core values are
 * assignable to it). WP9 may switch this to a re-export.
 */
export interface CoreDiagnostic {
  /** Stable rule ID from 04 §12 / 03 §16, e.g. 'B-SIZE-1', 'L30'. */
  readonly rule: string
  readonly severity: 'block' | 'autofix' | 'warn' | 'info'
  readonly message: string
  readonly explanation: string
  readonly location: {
    readonly board?: number
    readonly stat?: number
    readonly x?: number
    readonly y?: number
  }
  readonly fixId?: string
}

/** UI level (UI-SPEC §14.1). */
export type UiLevel = 'blocker' | 'error' | 'warning' | 'tidy' | 'info' | 'style'

/** A fix offered for a diagnostic (FixRegistry, WP9). */
export interface FixRef {
  /** Fix ID: a core fixId (validate.applyFix) or a UI action ID (e.g. 'ui.addMatchingPassage'). */
  readonly id: string
  /** Button label, e.g. 'Make two-way'. */
  readonly label: string
}

/** C6: the diagnostics feed every view consumes (Problems, markers, meters, gate, pre-flight). */
export type UiDiagnostic = CoreDiagnostic & {
  /** Stable ID (state/validation/ids.ts): rule + the program's or stat's identity (+ code-line hash), or rule + board + stat + x,y for positional findings. */
  readonly id: string
  readonly level: UiLevel
  /** Plain-language title. */
  readonly title: string
  readonly fixes: readonly FixRef[]
  readonly codeRef?: { readonly board: number; readonly stat: number; readonly line: number; readonly col: number }
  /**
   * A row for an ignore whose stat or program is not in the world (Problems ›
   * Ignored, validation/parked.ts): `location` is where this session's history
   * last had it, in the live board numbering (empty when unknown, or when that
   * board was deleted since: see parkedDeletedBoard), `id` the ignore entry itself.
   */
  readonly parked?: boolean
  /** With `parked`: the program's name where it was last seen ("@guard"). */
  readonly parkedName?: string
  /** With `parked`: it was last seen on a board that has been deleted since (that board's title); `location` is empty. */
  readonly parkedDeletedBoard?: string
  /** With `parked`: the program line (1-based) the ignore is about, in the program as this session's history last had it (br-6). */
  readonly parkedLine?: number
  /** With `parked`: the entry is a Code panel "Ignore on this line" key, not a Problems ignore (br-6). */
  readonly parkedLineIgnore?: true
}

/** One limit meter (UI-SPEC §14.2). */
export interface Meter {
  readonly value: number
  readonly max: number
  readonly warnAt: number
  readonly level: 'ok' | 'warn' | 'full' | 'over'
}

export interface Meters {
  /** Current board bytes (bind-aware), max 20,000. */
  readonly bytes: Meter
  /** Current board non-player stats, max 150. */
  readonly stats: Meter
  /** Boards incl. title screen, max 101. */
  readonly boards: Meter
  /** Distinct flags, max 10. */
  readonly flags: Meter
  /** Whole world size in bytes (popover only). */
  readonly worldBytes: number
}
