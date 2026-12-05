# UI build plan — ownership and integration rules

Companion to `docs/UI-SPEC.md` §24 and `docs/DESIGN.md`. Every UI work package (WP) owns exactly the paths listed here and must not edit anyone else's files. Cross-WP needs go through the contracts below; if a contract must change, say so in your report instead of editing it.

## 1. Folder ownership

| WP | Owns |
|---|---|
| WP0a State & app scaffolding | `src/state/store.ts`, `src/state/slices/{doc,history,editor,view,pointer}.ts`, `src/state/selectors.ts`, `src/state/commands.ts` (registry), `src/state/keymaps.ts`, `src/state/types.ts`, `src/ui/input/**`, `src/app/**`, `src/main.tsx`, `src/App.tsx` (delete or re-export), the **initial stubs** of every other WP's `index.ts` + `commands.ts` (WPs then own and replace them) |
| WP0b Design system | `src/ui/primitives/**`, `src/ui/styles/**` (`tokens.css`, `global.css`, fonts), `src/ui/icons/**`, `scripts/gen-web437.mjs`, `src/ui/fonts/**` (generated CP437 web font) |
| WP1 Shell | `src/ui/shell/**`, `src/state/slices/prefs.ts` |
| WP2 Board canvas | `src/ui/board/**` |
| WP3 Tools & services | `src/ui/tools/**` (tool modules, keyboard drawing, placement prompt, clipboard, selection services) |
| WP4 Brush & palette | `src/ui/palette/**` |
| WP5 Inspector | `src/ui/inspector/**` |
| WP6 Code | `src/ui/code/**`, `src/state/slices/code.ts` |
| WP7 Boards & map | `src/ui/boards/**` |
| WP8 Files & persistence | `src/ui/files/**`, `src/state/slices/files.ts`, `src/state/persistence/**` |
| WP9 Validation | `src/ui/validation/**`, `src/state/slices/validation.ts`, `src/state/validation/**` |
| WP10 Playtest | `src/ui/playtest/**`, `src/state/slices/playtest.ts` (core builder in `src/core/playtest`, iframe host in `src/playtest` already exist) |
| WP11 Help & onboarding | `src/ui/help/**` |

`src/core/**`, `src/render/**`, `src/editor/**`, `src/playtest/**` and `public/**` are finished Stage 2 packages: read them, do not edit them (report bugs instead).

## 2. Integration contracts (created by WP0a, stable afterwards)

1. **Store** (`src/state/store.ts`): one Zustand store built from slice creators, using `subscribeWithSelector`. Every slice lives in its own file and exports `createXSlice` plus its state/action types. WP0a creates **every** slice file listed in UI-SPEC §24.2 with complete types and working simple actions; slices owned by later WPs (prefs, code, files, validation, playtest) are created as typed stubs that those WPs then complete. `useStore` hook + `getState()` for imperative code. The `pointer` store is a separate vanilla store.
2. **Document changes** only through `doc.apply(label, fn, opts)` or `doc.begin / update / commit / cancel` (strokes). History stores World snapshots (structural sharing) with a view snapshot for undo navigation. `doc.rev` and `doc.boardRevs[]` increase on every change.
3. **Commands** (`src/state/commands.ts`): `Command` and `KeySpec` exactly as UI-SPEC §24.1 C3; a registry with `register(cmd)`, `get(id)`, `all()`, `run(id, ctx?)`, `keysFor(id, preset)`. Each WP folder has `commands.ts` exporting `registerCommands(registry): void`; `src/app/registerAll.ts` calls all of them (WP0a writes it once; it never changes). Command IDs are namespaced: `file.save`, `edit.undo`, `tool.pencil`, `board.next`, `view.zoomIn`, `playtest.world`, …
4. **Components**: each WP folder has an `index.ts` exporting its top-level components under the names used in UI-SPEC §24.3 (e.g. `src/ui/board/index.ts` exports `BoardViewport`). WP0a writes placeholder implementations so the app renders from day one; the owning WP replaces them keeping the export names. `AppShell` (WP1) composes them.
5. **Styling**: global design tokens as CSS custom properties in `src/ui/styles/tokens.css` (UI-SPEC §3); components use CSS Modules (`Foo.module.css`) referencing tokens only — no hard-coded colours except EGA palette values via `PALETTE_RGB`. Icons from `lucide-react`. Fonts: `@fontsource-variable/inter`, `@fontsource/jetbrains-mono`, and the generated CP437 web font from WP0b.
6. **Primitives** (`src/ui/primitives`): the list in UI-SPEC §24.3 WP0 plus `Glyph` (draws a CP437 cell with the EGA 8x14 font at integer scale using `src/render`). Every WP uses them instead of ad-hoc controls.
7. **Diagnostics feed**: `UiDiagnostic` (UI-SPEC §24.1 C6) is defined in `src/state/types.ts` by WP0a; WP9 produces it.

## 3. Engineering rules

- Core logic is never re-implemented in UI code: call `src/core/**` (format, ops, validate, oop, render, playtest).
- Workers are optional in V1. Put validation / thumbnails / autosave behind async service interfaces; run them on the main thread if they stay within budget (validateBoard < 5 ms). Move to workers later without changing callers.
- Cursor/hover state must not cause React re-renders (pointer store + imperative canvas drawing).
- Tests: Vitest. Pure logic (slices, services, tool state machines, keymap matching, layout maths) gets unit tests (`environment: 'node'`; component tests may use `// @vitest-environment jsdom` at the top of the file with `@testing-library/react` (installed); canvas is not available in jsdom, so test canvas code through pure buffer functions).
- Every WP must leave `npx tsc --noEmit -p tsconfig.json` clean for its files and `npm run build` working.
- V1 scope: UI-SPEC §26 lists what is out of scope. Within scope, prefer complete, working, tested flows over breadth; if something must be cut, cut the least important sub-feature, stub it visibly ("coming soon" is not allowed in menus — hide it instead) and list it in your report.

## 4. Foundation contracts (wp0a-state)

What WP0a delivered and what later WPs import. Paths are under `src/`. All stores, slices and types are immutable: never mutate anything held by the store (Selection masks, arrays, World objects); build new ones.

### 4.1 Store (`state/store.ts`)
- One store, one namespace per slice: `RootState = { doc, history, editor, view, code, files, validation, playtest, prefs }`. Call actions as `getState().doc.apply(...)`, `getState().editor.setTool('fill')`.
- `appStore`, `createAppStore()` (tests make their own), `getState`, `setState`, `subscribe(selector, listener, { equalityFn?, fireImmediately? })` (subscribeWithSelector).
- React: `useStore(selector)` for primitives/stable references; `useStoreShallow(selector)` for selectors that build objects/arrays. Never select cursor/hover in components that do not need it.
- Slice authors: `SliceCreator<T>`, `StoreSet`, `StoreGet` (import them with `import type` only). A slice updates only its own namespace: `set((s) => ({ files: { ...s.files, ...patch } }))`.
- Pointer data is a separate vanilla store: `state/slices/pointer.ts` → `pointerStore` (`hover`, `lastPointerTs`, `lastKeyTs`, `dragging`, `setHover`, `markKey`, `setDragging`), `lastMoved(s)`. Subscribe imperatively (`pointerStore.subscribe((s) => s.hover, draw)`); never with a React hook.

### 4.2 Document and history (`state/slices/doc.ts`, `state/slices/history.ts`)
- Change the world ONLY through `doc.apply(label, fn, { boardIndex?, coalesceKey?, coalesceWindowMs?, meta? }) → boolean` or `doc.begin(label, coalesceKey?, { boardIndex?, coalesceWindowMs? })` → `doc.update(fn)`* → `doc.commit() → boolean` / `doc.cancel()`; `doc.relabel(label)` renames the open transaction. `fn` is a pure `World → World` from `core/ops`; returning the same object is a no-op.
- `apply`/`begin` first settle what is open: float committed (cancelled if its stamp is refused), placement prompt accepted, open transaction committed. While a placement prompt is open, `apply` folds into the prompt's transaction.
- Board operations that shift board indices pass `opts.boardIndex` and fix board-indexed metadata with `opts.meta` (undoable together). `doc.setMeta(fn)` is the non-undoable metadata path (favourites, ignored diagnostics, atlas positions while dragging).
- `doc.rev` increases on every world replacement (incl. undo/redo/loadWorld); `doc.boardRevs[i]` = rev at which board i last changed (identity compare per index). Cache thumbnails/validation on `boardRevs`, subscribe to `doc.world`/`doc.rev`, NOT to `doc` (cursor moves rewrite `doc.meta.cursorByBoard`). Meta-only changes do not bump `rev`.
- `doc.loadWorld(world, meta?, origin?)` replaces the document: clears history, resets editor navigation/gestures, closes code buffers, new `worldId`.
- History: `history.undo()`, `redo()`, `jumpTo(i)` (i = number of applied changes; History row for change k → `jumpTo(k)`), `clear()`. Undo first cancels an open float/placement prompt. Undo/redo switch to the affected board, restore cursor/selection, flash the changed rect (`view.flash`, kind 'undo'/'redo') and show "Undid: …" in `view.hud`. Limits `MAX_HISTORY` 500 / `MAX_HISTORY_BYTES` 64 MB; `COALESCE_MS` 800 (same `coalesceKey` within the window merges, measured from the previous entry's last update). Helpers: `canUndo(s)`, `canRedo(s)`, `historyTimeline(get)`, `diffRect`, `worldChange`, `snapshotView`.

### 4.3 Editor (`state/slices/editor.ts`)
- State/actions exactly as UI-SPEC §24.2 plus: `previousTool`, `lastSwitch {via, at}`, `setFloat`, `settleFloat`, `setShapeAnchor`, `setTextCaret`, `acceptPrompt`, `setLeader`. Cursor coordinates are 1-based (x 1..60, y 1..25).
- Brush colour derivation: `deriveBrushColour(element, choice, zztColours, char?)`, `brushForElement(...)` (core `editorPlacementColor`); eyedropper: `pickFromTile`. Slots: chip index 0..4 = patterns, 5..14 = `slots[0..9]`.
- Selection helpers: `rectSelection(a, b, anchor?)`, `selectionFromMask(mask, anchor?)`, `floodMask`, `similarMask`, `maskBounds`.
- **WP3 wiring:** `installEditorServices({ floatOps?, cancelGesture?, plotAtCursor? })` (returns an uninstall function). `floatOps` defaults to `CORE_FLOAT_OPS` (core copyRegion/deleteRegion/pasteClip; Move appends stats — WP3 may install a stat-order-preserving pair). `plotAtCursor(get)` is called by Draw-mode moves and ZZT Shift+arrows; `cancelGesture()` by Esc step 2. Until WP3 installs them those actions do nothing.
- Float protocol: a float always lives inside an open doc transaction; `cancelFloat` = `doc.cancel()` (byte-exact), `commitFloat` stamps and commits (false + refusal HUD if refused), `settleFloat` = commit-or-cancel for implicit seals.
- Placement prompt protocol (WP3/WP5): place the stat inside `doc.begin` + `doc.update`, then `startPrompt(ref)`; `advancePrompt` / `acceptPrompt` commit, `cancelPrompt` cancels (no history).

### 4.4 View (`state/slices/view.ts`)
`setZoom(step, {keepFit?})`, `fitZoom`, `setScroll`, `toggleOverlay(k)` ('blink' cycles, 'hidden' = `O H`), `setOverlays`, `setCenterMode`, `setScreen('home'|'editor')`, `setLayout(patch)` (drawer patchable partially), `openDrawer(tab)`/`closeDrawer`, `openHelp(topic?)`/`closeHelp`, `openDialog(d) → id`/`closeDialog(id)` (modal dialogs switch the dispatcher to 'dialog' scope), `toast(t) → id`/`dismissToast`, `showHud`/`clearHud`, `openPalette(query?)`/`closePalette` (`paletteQuery`: '' commands, '#', '@', ':', '=', '/'), `flashRect`, `locate(target)`. Defaults: `DEFAULT_OVERLAYS`, `DEFAULT_LAYOUT`. Rendering dialogs/toasts/HUD (and their auto-dismiss) is the job of WP1's AppShell using WP0b primitives; `prefs.layout` → `view.layout` sync at start-up is WP1's.

### 4.5 Stub slices (owners complete them; keep the types)
`prefs` (WP1: `set(k, v)`, `resetKeymap`, `bind(id, keys, preset?)`, `DEFAULT_PREFS`), `code` (WP6: `openCode(ref, at?)`, `closeBuffer`, `closePanel`, `setActive`, `toggle`, `clearReveal`, `panelOpen`, `reveal`), `files` (WP8: `newWorld`, `open` work minimally; the rest warn), `validation` (WP9: `receive`, `ignore`, `unignore` work; `meter()`, `EMPTY_METERS`), `playtest` (WP10: `start` only records the request — while `status !== 'idle'` the dispatcher is in 'playtest' scope, so WP10 must always return to 'idle').

### 4.6 Shared types (`state/types.ts`) and selectors (`state/selectors.ts`)
- Types: `ExperienceLevel`, `KeymapPreset`, `FocusScope`, `Scope`, `CellPos`, `Rect`, `CellRef`, `ToolId` (+ `TOOL_RAIL_ORDER`, `TOOL_NUMBER_ORDER`), `ToolOptions`, `EditorMode`, `Modality`, `ChoiceColour`, `StatTemplate`, `Brush`, `BrushSource`, `SLOT_COUNT`, `PATTERN_COUNT`, `Selection`, `ClipRef`, `Float`, `FloatOrigin`, `ShapeAnchor`, `TextCaret`, `PromptField`, `PromptState`, `BoardSwitchVia`, `OverlayFlags`, `OverlayKey`, `HIDDEN_THINGS_OVERLAYS`, `LayoutState`, `LayoutPatch`, `DrawerTab`, `LeftTab`, `RightTab`, `DialogKind`, `DialogState`, `DialogInput`, `Toast`, `ToastInput`, `ToastAction`, `HudMessage`, `HudInput`, `FlashRequest`, `LocateTarget`, `EditorMeta`, `WorldOrigin`, `PlaytestOptions`, `PlaytestOverrides`, `CoreDiagnostic` (structurally identical to `core/validate` `Diagnostic`), `UiLevel`, `FixRef`, `UiDiagnostic` (C6), `Meter`, `Meters`.
- Selectors: `selectCurrentBoard`, `selectBoard`, `selectBoardCount`, `selectCurrentBoardRev`, `selectIsBoardReadOnly`, `selectInspectedStat`*, `selectInspectedTile`*, `selectTileAtCursor`*, `selectBrushColour`, `selectBrushElementName`, `selectMeters`, `selectAllDiagnostics`*, `selectBlockers`*, `selectBlockerCount`, `selectIsExpert`, `selectHoverCardOn`, `selectUnsavedChanges`, `selectModalOpen`, `selectPlaytestActive`, `canUndo`, `canRedo`. (*) build new objects: use `useStoreShallow` or `getState()`.

### 4.7 Commands and keys (`state/commands.ts`, `state/keymaps.ts`)
- `Command` / `KeySpec` per C3, plus optional `repeat` (fire on auto-repeat; default swallowed), `phase: 'capture'|'bubble'`, `description`, `keywords`. `run(ctx)` may return `false` = not handled (key not consumed). `ctx = { get, source, scope, preset, event?, args? }`.
- Each WP's `commands.ts` exports `registerCommands(registry: CommandRegistry): void` (type `RegisterCommands`); `app/registerAll.ts` calls them after `registerCoreCommands`. Registry: `register` (returns unregister; duplicate id replaces with a warning), `registerAll`, `get`, `has`, `all`, `run(id, { source?, scope?, preset?, event?, args? }) → boolean`, `isEnabled`, `isChecked`, `keysFor(id, preset)`, `setOverrides`, `match(ev, scope, preset, opts)`, `conflicts(preset)`, `subscribe`, `version`. App instance: `commandRegistry`; React: `CommandRegistryContext`, `useCommandRegistry()`.
- Declare keys with `keys('Ctrl+K', 'Shift+1', 'O I', 'Numpad8')`; `keys.zzt`/`keys.kevedit` fall back to `keys.modern` when undefined (`[]` = unbound). **Letter case never implies Shift**: `keys('C')` is the plain C key; KevEdit's upper-case bindings are `keys('Shift+C')`. Digits match `event.code`, letters `event.key`, Alt chords `event.code`; Ctrl means Cmd on macOS for Cmd-native chords. Display with `formatKeySpec` / `formatKeys`; preset metadata `KEYMAP_PRESETS`.
- Scope rules: a command fires when its scope is the active scope; 'global' fires everywhere except 'dialog'/'playtest', never with text-editing chords inside inputs/code, never with plain printable keys outside 'board'. Board/global commands never take Enter/Space/Tab from a focused button-like control, nor arrows/Home/End/PgUp/PgDn inside ARIA arrow-key widgets (tablist, radiogroup, toolbar, menu, slider…).
- WP0a's commands (`app/coreCommands.ts`): `edit.undo`, `edit.redo`, `edit.historyJump` (args: index), `edit.history`, `view.commandPalette` (Ctrl+K, Ctrl+Shift+P), `app.escape` (Esc cascade, bubble phase), `view.cycleRegion`/`view.cycleRegionBack` (F6/Shift+F6), `cursor.move{Up,Down,Left,Right}`, `cursor.extend*`, `cursor.plotMove*` (ZZT), `cursor.rowStart/rowEnd/boardStart/boardEnd`, `board.followExit{North,South,West,East}` (Ctrl+arrows), `view.overlayLeader` (O) and `view.overlay.<key>` (O + letter; Ctrl+' is WP2's `view.grid`; id helper `overlayCommandId`). Everything else (Ctrl+P/Ctrl+G palette modes, PgUp/PgDn, tools, brush keys, file, play…) is registered by its owning WP — do not re-register WP0a ids.

### 4.8 Input (`ui/input`)
- `<InputDispatcher/>` is mounted once by `app/App.tsx`; do not add other window keydown listeners for commands.
- Scopes come from `data-scope` (`scopeProps(scope)`), editable targets ('text'), open modal dialogs, playtest status, pushed key layers, and ARIA roles (role=menu/menubar → 'popover'; listbox/tree/grid/treegrid → 'list'). Unscoped focus resolves to 'board'. The board viewport must carry `data-scope="board"` and `data-region="board"` and must not use role=listbox/menu (an explicit data-scope on the same element wins over an implied role scope).
- Regions for F6 / Esc: `regionProps(r)` with `REGION_CYCLE` names (`board`, `rightDock`, `code`, `drawer`, `leftDock`, `toolRail`, `topBar`, plus `help`, `statusBar`, `centerHeader`); `focusRegion`, `focusBoard`, `cycleRegion`, `currentRegion`.
- Key layers for transients that keep focus on the board (F-menus, which-key, context menus, Text mode typing, float scope keys): `useKeyLayer({ id, scope?, onKeyDown?, close? })` / `pushKeyLayer`; the topmost layer sees keys before commands, and Esc step 1 calls its `close`.
- Components that handle Esc themselves call `preventDefault()`; the cascade (`runEscapeCascade`) runs in the bubble phase only for unhandled Esc.
- Command hooks: `useRunCommand()`, `useCommandEnabled(id)`, `useCommandChecked(id)`, `useCommandKeys(id)`, `useCommandKeyLabel(id)`, `useRegistryVersion()`.

### 4.9 App and placeholders (`app/`)
- `bootstrap({ registry?, store? })` registers all commands, syncs `prefs.keyOverrides` into the registry and loads `createWorld()`; `main.tsx` calls it, then renders `<App/>` and eagerly loads `ui/styles/index.ts` / `ui/styles/global.css` (WP0b) via `import.meta.glob`.
- (Historical) Every WP folder's `index.ts` started as `makePlaceholder(...)` stubs; all were replaced and `app/Placeholder.tsx` was deleted during integration (§7).

## 4. Foundation contracts (wp0b-design)

Design system delivered by WP0b (reviewed). Import from these entry points only; never from `lucide-react` directly or from `src/ui/primitives/internal/*`.

**Styles: `src/ui/styles`** (`main.tsx` already loads `index.ts`, which imports `global.css` → `tokens.css` + fonts).
- CSS custom properties for every UI-SPEC §3 token: chrome colours (`--bg-*`, `--border-*`, `--text-*`, `--accent*`, `--focus`, `--block|error|warn|info|ok[-bg]`, `--style`, `--danger-fill[-hover|-press]`, plus `--text-on-fill`, `--border-input`, `--bg-kbd`, `--accent-60`), `--ega-0…15`, overlay tokens (`--ov-cursor-inner/-outer`, `--ov-cursor-draw`, `--ov-hover[-outer]`, `--ov-ghost-opacity`, `--ov-ants-on/-off/-dash`, `--ov-fill-preview[-edge]`, `--ov-grid-minor/-major`, `--ov-label-bg/-fg/-size/-radius/-padding`, `--ov-under`, `--ov-invalid`, `--ov-refused`, `--ov-outline`, `--ov-crosshair`, `--ov-stat-marker`, `--hud-bg`; the compound spec names `--ov-cursor|ghost|ants|grid|label` alias the main part), fonts (`--font-ui|mono|dos`), type as `font` shorthands (`font: var(--t-body)`; `--t-overline`/`--t-micro` also need `text-transform: uppercase; letter-spacing: var(--tracking-caps)`), `--sp-1…11`, `--radius-none|xs|sm|md|lg|pill`, `--size-*` (controls, rows, bars, docks, menus), `--e1|e2|e3|e-drawer|e-drawer-side|e-board-frame`, `--z-*` (§3.5 layers), `--dur-1…5`, `--dur-exit-1…4`, `--dur-dialog`, `--delay-dialog`, `--ease-out|in|inout|spring`, `--blink-half`, `--caret-half`, code-editor `--code-*` and syntax `--syn-*` colours, `--drop-veil`, `--playtest-scrim`, `--scrim`, `--spotlight-glow`.
- Reduced motion / contrast: `prefers-*` media queries, overridable by Settings with `<html data-motion="reduced|full">` and `<html data-contrast="more|normal">`. Under reduced motion `--motion` is 0 and long durations shrink to 120 ms; multiply every translate/scale delta (and transform transition durations) by `var(--motion)`.
- Global utility classes: `.zgc-sr-only`, `.zgc-dos` (exact 16/20 CP437 text), `.zgc-pixelated`.
- JS (`import { … } from 'src/ui/styles'` or `./tokens`): `CHROME_COLORS`, `OVERLAY_TOKENS` (canvas colours), `MOTION_MS` (all §3.6/§3.7/§22 timings in ms: `dur1…5`, `exit1…4`, `blinkHalf`, `tooltipDelay`, `toastInfo`, `hudRefusal`, `antsCycle`, `whichKeyDelay`, `locate*`, `undoFlash`, `refusalShake`, `statPop`, `saveDot`, `savedLabel`, …), `EASING`, `Z_LAYERS`, `SIZES`, `FONT_FAMILIES`, `DOS_FONT_SIZE_PX` (16), `DOS_LINE_HEIGHT_PX` (20), `DOS_CELL`, `readCssToken(name, el?)`, `prefersReducedMotion()`, `preloadDosFont(): Promise<boolean>`, `dosFontUrl`. EGA colours in JS come from `PALETTE_RGB` (`src/core/elements`), not from here.
- DOS font: family `"ZGC CP437"` (`--font-dos`, `--t-code`), TrueType generated by `node scripts/gen-web437.mjs` (`--check` verifies it is current); use only at 16 px / line-height 20.

**Icons: `src/ui/icons`** — Lucide wrapped with stroke 1.75, size 16 (`ICON_SIZE_RAIL` 18 on the rail): `defineIcon(lucide, name, fixed?)`, `TOOL_ICONS` (keys = `ToolId` + `rectFilled`), `LEVEL_ICONS` (`blocker` filled octagon, `error`, `warning`, `tidy`, `info`, `style`), and ~70 named `*Icon` exports (e.g. `PlayIcon`, `CloseIcon`, `CheckIcon`, `ChevronDownIcon`, `TrashIcon`, `UndoIcon`). Missing one? WP0b adds it; do not import `lucide-react` elsewhere.

**Primitives: `src/ui/primitives`** (all named exports from `index.ts`; props are documented in each file).
- Controls: `Button` (`variant primary|secondary|ghost|danger`, `size sm|md|lg|xl`, `icon`, `iconEnd`, `loading`, `disabled` + `disabledReason` → tooltip; disabled uses `aria-disabled`, so it stays focusable), `IconButton` (required `label`; `shortcut` → tooltip keycaps + `aria-keyshortcuts`; `pressed` / `active`; `variant 'rail'` + `cornerKey` for the ToolRail), `Input` (`label`, `hint`, `error`, `leading`, `trailing`, `mono`, `size md|lg`), `NumberField` (decimal or `$hex`/`0x` entry, `format 'dec'|'hex'`, `min/max/step/largeStep`, `clamp`, `stepper`; pure `parseNumberInput`, `formatNumberValue`, `evaluateNumberInput`, `clampNumber`), `Switch` (`checked`, `onChange`, `label`, `description`), `Segmented<T>` (radiogroup), `Tabs<T>` + `TabPanel` (`getTabId`, `getTabPanelId`), `Kbd` (`combo="Ctrl+K"` or `keys`; `formatKeyLabel`, `splitCombo`, `toAriaKeyShortcuts`), `Badge` (`preset ns|trick|unsafe|stat` or `tone/variant/shape`), `Meter` (role=meter + `aria-valuetext`; `meterLevel(value, max, warnAt?, blockAt?)`), `EmptyState`, `ResizeHandle` (`resizeFromDelta`), `Glyph`.
- Floating: `Tooltip` (wrap one element: `content`, `shortcut`, `side`), `Popover` (`anchor` = element | ref | `{ getBoundingClientRect }`), `Menu` (`items: MenuEntry[]` = items with `id/label/shortcut/icon/checked/radio/danger/disabled/submenu/onSelect/keepOpen`, separators, labels), `MenuButton`, `ContextMenu` + `useContextMenu()` (right-click, ContextMenu key, Shift+F10), `Dialog` (`title`, `description`, `footer`, `footerStart`, `width`, `initialFocus`, `role`), `ConfirmDialog` (`tone 'danger'` focuses Cancel), `Drawer` (non-modal region; extra attributes such as `{...regionProps('bottomDrawer')}` go to its root), `Toasts` (`toasts: ToastItem[]`, `onDismiss(id)`, max 3; `toastDuration`; `toToastItem(storeToast, runCommand)` maps a view-slice `Toast` to a `ToastItem`).
- Glyph (UI-SPEC C4): `<Glyph char attr scale? blink?: boolean | 'animate' | 'still' | 'bright' label? />` (default `'still'`; pass `blink="animate"` where the spec wants live blink — it uses `sharedBlinkClock()` from `src/render`), `drawGlyph(ctx, ch, attr, scale, blinkOn, dx?, dy?, mode?)`, `renderGlyphPixels(...)` (pure, for tests), `glyphAtlas` / `GlyphAtlas`, `deviceScaleFor(scale, dpr)`.
- Layers and keys: every open Tooltip/Popover/Menu/Dialog is in one stack. Escape closes only the topmost (document bubble listener, so it runs after the InputDispatcher's capture phase and before its bubble-phase Esc cascade, and it `preventDefault()`s). Outside presses close non-modal layers. Dialogs trap focus but let it into layers opened above them. Roots carry `data-zgc-layer="tooltip|popover|menu|dialog"` **and a WP0a focus scope**: menus/popovers `data-scope="popover"`, dialogs `data-scope="dialog"` (so the dispatcher never runs board keys while focus is inside, even if the dialog is not in `view.dialogs`). Arrow-key widgets (`Tabs`, `Segmented`, `ResizeHandle`) carry `data-scope="global"` so their arrows are not taken as board cursor moves. Helpers: `closeTopLayer(): boolean`, `hasOpenLayers(kinds?)`, `topLayerKind()`.
- Stacking: floating layers use the §3.5 z-values but get an inline z-index just above an open dialog (menus 61, tooltips 62). Full-window surfaces above 60 (the playtest overlay, z 70) must call `pushZFloor(70)` while shown (returns the unregister function) so menus/tooltips opened on them stay visible; `floatingZIndex(kind)` exposes the rule.
- Utilities: `Portal`, `useDevicePixelRatio`, `cx`, `computePosition`, `pointRect`.

**Open items for other WPs**
- WP0a: `view.toast()` defaults `durationMs` to 4000 for every kind; UI-SPEC §3.7 wants errors sticky and 6 s with an action. Leave `durationMs` undefined by default (then `toastDuration` applies) or default by kind.
- WP1 renders `<Toasts toasts={toasts.map((t) => toToastItem(t, run))} onDismiss={dismissToast} />` once, and uses `MenuButton`/`Menu` for the MenuBar (`onNavigateOut` moves between top-level menus).
- WP10: call `pushZFloor(Z_LAYERS.playtest)` while the playtest overlay is mounted.

## 5. Command ID catalogue (binding for every WP)

Every menu item and shortcut in UI-SPEC §2.4 and §20 maps to exactly one command ID owned by one WP. Register **exactly** these IDs (more are fine; use the same namespace style). WP1's MenuBar builds the menus in §2.4 from these IDs and silently skips an ID that is not registered or not enabled. Keys come from UI-SPEC §20 per preset. Already registered by WP0a (do not re-register): `edit.undo`, `edit.redo`, `edit.history`, `edit.historyJump`, `view.commandPalette`, `app.escape`, `view.cycleRegion(Back)`, `cursor.*`, `board.followExit*`, `view.overlayLeader`, `view.overlay.<key>`.

| WP | Command IDs |
|---|---|
| WP1 Shell | `board.switcher` (Shift+B / B / b), `view.gotoAnything` (Ctrl+P), `view.gotoCell` (Ctrl+G), `app.settings` (Ctrl+,), `view.focusMode` (Ctrl+\), `view.shortcutSheet` (?), `view.rulers`, `view.hoverCard`, `view.drawer.problems`, `view.drawer.references`, `view.drawer.history`, `view.drawer.find`, `view.toggleDrawer`, `app.home` |
| WP2 Board canvas | `view.zoomIn` (Ctrl+=), `view.zoomOut` (Ctrl+−), `view.zoomFit` (Ctrl+0), `view.zoom1x` … `view.zoom4x`, `view.grid` (Ctrl+'), `view.boardOrMap` (Shift+M; toggles `view.centerMode`), `edit.findOnBoard` (Ctrl+F) |
| WP3 Tools | `tool.select`, `tool.pencil`, `tool.eraser`, `tool.line`, `tool.rect`, `tool.fill`, `tool.eyedropper`, `tool.text`, `tool.hand` (V B E L R G I T H; Shift+1…9), `draw.toggleMode` (Tab), `draw.applyAtCursor` (Space), `draw.inspectAtCursor` (Enter), `draw.pickUp` (Insert), `draw.erase` (Del/Backspace), `draw.fill` (F / X / f), `draw.randomFill`, `menu.items` (F1), `menu.creatures` (F2), `menu.terrain` (F3), `draw.textMode` (F4), `edit.cut`, `edit.copy`, `edit.paste`, `edit.pasteInPlace`, `edit.duplicate`, `edit.delete`, `edit.selectAll`, `edit.selectSimilar`, `edit.selectFlood`, `edit.deselect`, `selection.move` (M), `selection.nudge{Up,Down,Left,Right}` (Alt+Arrows), `selection.outline`, `selection.fillWithBrush`, `selection.recolour`, `player.moveHere` |
| WP4 Palette | `brush.nextFg` (C), `brush.nextBg` (Shift+C), `brush.swapColours` (X), `brush.toggleBlink` (K), `brush.colourMatrix` (Shift+K), `brush.toggleZztColours` (D), `brush.nextSlot` (P), `brush.prevSlot` (Shift+P), `brush.slot0` … `brush.slot9` (0–9), `brush.acquire` (A), `brush.lockSlots`, `palette.focusSearch` (/), `palette.toggleFavourite` |
| WP5 Inspector | `inspector.tileTab`, `inspector.boardTab` (Shift+I / I / i), `inspector.statsTab` (Shift+S), `inspector.pin`, `board.settings` (opens Board tab) |
| WP6 Code | `code.toggle` (Ctrl+E), `code.maximize` (Alt+M), `code.nextBuffer`, `code.prevBuffer`, `code.closeBuffer` (Alt+W), `code.playMusic` (Alt+P), `code.textPreview` (Alt+V), `code.findReferences` (Shift+F12), `code.rename` (F2), `code.labelPick` (Alt+L), `code.insertChar` (Alt+A) — code-scope keys may be implemented as CodeMirror keymaps instead, but the IDs must exist for the palette |
| WP7 Boards & map | `board.prev` (PgUp), `board.next` (PgDn), `board.last` (`), `board.add`, `board.addLinked`, `board.duplicate`, `board.delete`, `board.clear` (Shift+Z / Z / z), `board.transfer` (Shift+T / T / t), `board.import`, `board.export`, `board.makeExitsTwoWay`, `world.settings` (Shift+W / — / w), `world.inventory`, `world.flags`, `view.map` (opens map; Shift+M is `view.boardOrMap`) |
| WP8 Files | `file.new` (Ctrl+Alt+N / N / n), `file.open` (Ctrl+O / L / l), `file.save` (Ctrl+S / S / s), `file.exportAs` (Ctrl+Shift+S), `file.exportClean`, `file.saveModePreserve`, `file.saveModeClean`, `file.importBrd`, `file.exportBrd`, `file.versionHistory`, `file.close` (menu / Q / —), `file.openRecent` (args: id) |
| WP9 Validation | `world.validate`, `problems.open`, `problems.next` (F8), `problems.prev` (Shift+F8), `problems.fixAllTidy`, `edit.findInWorld` (Ctrl+Shift+F) |
| WP10 Playtest | `playtest.board` (Ctrl+Enter, F5, Alt+T — toggles back when running), `playtest.world` (Ctrl+Shift+Enter), `playtest.cursor` (Alt+Enter), `playtest.with`, `playtest.restart`, `playtest.stop` |
| WP11 Help | `help.open` (Shift+H / H / h), `help.context` (Shift+F1), `help.elements`, `help.oopTutorial`, `help.oopReference`, `help.shortcuts`, `help.restartTutorial`, `help.licences` |

## 6. Composition contract (who mounts what)

WP1's `AppShell` composes the app from the components other WPs export (names already exported by the placeholders; keep them):

| Region | Mounted component (owner) | Notes |
|---|---|---|
| Home (when `view.screen === 'home'`) | `HomeScreen` (WP8) | replaces the editor layout |
| TopBar | WP1's own components; `PlayButton` calls `playtest.*` commands | |
| ToolRail | WP1 `ToolRail` (calls `tool.*` commands) | |
| CenterHeader | WP1 (`ToolOptionsBar` reads `editor.toolOptions`; zoom buttons call `view.zoom*` commands) | |
| Center | `BoardViewport` (WP2) when `view.centerMode === 'board'`, else `WorldMap` (WP7) | |
| LeftDock | `LeftDock` (WP4) — hosts tabs Elements (`ElementPalette`, WP4) and Boards (`BoardsTab`, WP7, imported from `src/ui/boards`) plus the pinned `BrushPanel` | |
| RightDock | `RightDock` (WP5) — tabs Tile/Board/Stats; renders `CodePanel` (WP6, imported from `src/ui/code`) in place of the tabs while `code.panelOpen` | |
| BottomDrawer | WP1 `BottomDrawer` with tabs: Problems → `ProblemsView` (WP9), References → `ReferencesView` (WP6), History → WP1's own `HistoryView`, Find → `FindView` (WP9, add the export) | |
| StatusBar | WP1 | meters from `validation.meters` |
| Floating | `PlaytestController` (headless) + `PlaytestOverlay` (WP10) when `playtest.status !== 'idle'`; `HelpDrawer`, `TutorialEngine`, `CoachCard`, `SpotlightRing`, `Celebration` (WP11); `OpenController` + `DropOverlay` (WP8); command palette, shortcut sheet, which-key, toasts, HUD (WP1) | |
| Dialogs | WP1 `DialogHost` renders `view.dialogs` by kind | see below |

**Dialogs.** Every dialog component takes `{ dialog: DialogState; onClose: () => void }` (`dialog.props` carries dialog-specific data; `onClose` calls `view.closeDialog(dialog.id)`), and is built on the WP0b `Dialog` primitive. Kind → component: `confirm` → WP0b `ConfirmDialog` (adapter in WP1); `settings`, `shortcutSheet` → WP1; `worldSettings`, `deleteBoard`, `clearBoard`, `transfer`, `brdImport` → WP7 (`WorldSettingsDialog`, `DeleteBoardDialog`, `ClearBoardDialog`, `TransferDialog`, `BrdImportDialog`); `newWorld`, `saveAs`, `sav`, `versionHistory` → WP8 (`NewWorldDialog`, `SaveAsDialog`, `SavDialog`, `VersionHistoryDialog`); `exportGate` → WP9 `ExportGateDialog`; `playWith` → WP10 `PlayWithDialog`; `welcome` → WP11 `WelcomeSheet`. Commands open dialogs with `view.openDialog({ kind, props })`. Other dialogs (e.g. WP6 `RenameDialog`) are rendered by their owner.

## 7. Integration notes

After all 11 UI packages landed. `npx tsc --noEmit` is clean, `npx vitest run` is green (146 files, 2534 tests) and `npx vite build` succeeds (one 1.9 MB JS chunk, so the bundle is not code-split yet).

**Changed**
- `app/Placeholder.tsx` and its CSS module were deleted; no placeholder is rendered anywhere. WP2's stand-in tools (`ui/board/fallbackTools.ts`), the extra pointer path that used them in `CanvasInputController` (WP3's `Stroke` joins cells now), and the F1/F2/F3 fallback registration in `ui/board/commands.ts` were removed as dead code.
- `ui/shell/drawerTabs.ts` imports `ProblemsView`, `FindView` (WP9) and `ReferencesView` (WP6) directly instead of looking them up by name.
- WP9's `PreflightSheet` is mounted in `AppShell` (editor only), and the Play split button carries `data-play-button` for it to anchor to. Before this, `guardPlaytest` always fell back to a toast.
- Key conflicts are resolved, so `registry.conflicts()` is empty in all three presets:
  - F8 / Shift+F8 belong to `problems.next` / `problems.prev` only. In the Code scope they delegate to WP6's `code.nextProblem` / `code.prevProblem`, which no longer have keys of their own.
  - Ctrl+' moved from WP0a's `view.overlay.grid` (O G stays) to WP2's `view.grid`, as the §5 catalogue says, so View › Grid shows its shortcut.
- Tests:
  - `app/App.test.tsx` was rewritten for the real shell: every region renders, nothing has `[data-placeholder]`, drawer tabs and the map render, key routing works, and the Code panel takes the inspector's place.
  - The jsdom app tests mark the first-run Welcome sheet as done, so its 900 ms timer can't take the keyboard during a slow run. This was the cause of the flaky `appShell.ui` test.
  - New tests:
    - `app/__tests__/commandCatalogue.test.ts`: every §5 ID is registered exactly once, and its catalogue is cross-checked against this file. It also checks that no preset has a key conflict and that every §2.4 menu item resolves to a registered command.
    - `app/__tests__/authorFlow.test.ts`: new world → Pencil places a Normal wall and an Object → the program is set through the code slice and WP6's `CodeSession` → a board is added and linked both ways → no Blockers → Save downloads the file, which re-parses with core `parseWorld` → undo/redo restore every step. Also: `public/samples/DEMO.ZZT` opens and preserve-saves byte-identically.

**Remaining**
- The package reports' "Requests" sections were not available to the integrator in full; open items found by reading the code are fixed above. Each package's own report lists what it cut.
- Needs real-browser checks (jsdom cannot cover them): in-game Ctrl+Enter returning from playtest and collecting saved games (WP10); File System Access save/open in Chromium; canvas pixel exactness at each DPR; the pre-flight sheet's position under the Play button.
- Bundle size: consider lazy-loading CodeMirror / the help content / the playtest overlay.

### 7.1 Stage 4 review fixes (2026-12-05)

A parallel fix round after the Stage 4 review, then an integration pass. `npx tsc --noEmit` is clean, `npx vitest run` is green (154 files, 2713 tests) and `npx vite build` succeeds. Only contract-level changes are listed; each group's report has the details.

**State (doc, history, editor, lock)**
- Multi-tab read-only (§15.3): new `state/slices/docLock.ts` (`isEditLocked`, `refuseIfEditLocked`, `HUD_EDIT_LOCKED`). While another tab holds the world's lock, `doc.apply` returns false with a HUD, **`doc.begin` now returns `boolean`** (false: nothing sealed, no transaction), and `doc.update` without a transaction is ignored. `selectIsEditLocked` is new; `selectIsBoardReadOnly` includes the lock. Callers that begin a transaction must check the result (CodeSession, tools' `Stroke`, floats, prompts do). Tools' `refuseIfReadOnly` and the inspector's `readOnly` include the lock.
- `history.undo` / `redo` / `jumpTo` act only on the editor screen and are refused in a locked tab; `edit.undo` / `edit.redo` / `edit.historyJump` are enabled only on the editor screen.
- **`ApplyOptions.boardMap`** (old index → new index or null): a change that renumbers boards passes it, and `worldChange(s, next, meta, boardMap?)` renumbers the editor's board references (`boardIndex`, `lastBoardIndex`, `inspected`, an open prompt's ref; a deleted board's reference is cleared, a deleted current board shows the board before it). `HistoryEntry.boardMap` stores the inverse so undo/redo renumber too; such entries never coalesce or fold into a placement prompt. Helpers: `boardIndexTable`, `invertBoardTable`, `remapEditorBoards`. Every board operation in `ui/boards/boardOps.ts` passes its `insertMap` / `deleteMap` / `moveMap` / `toTitleMap` as `boardMap` next to `meta`.
- `HistoryEntry.metaCursors` (+ exported `restoreMeta`): undo/redo of a board renumbering restores the entry's `cursorByBoard`. A coalesced entry takes the newest change's label. `Float.prevSelection`: cancelling a float restores the selection it lifted.
- **`state/pendingInput.ts`**: `registerPendingInput(flush)` / `flushPendingInput()`. The Code panel registers its controller's flush; `files.save`, `saveAs`, `exportClean` and `playtest.start` call `flushPendingInput()` first, so a file or test copy never misses the last ≤300 ms of typing.
- Files: `files.savedWorld` (saved state follows undo back to it); `save` / `saveAs` / `exportClean` return `{ status: 'blocked' }` in a read-only tab; `TabLock.probe(key, ms)`; `remapMeta` also renumbers ignored-diagnostic IDs and suppression keys. One download helper: `state/persistence/fileAccess.downloadBytes(bytes, name)` (`ui/playtest/download.ts` deleted).
- Playtest slice: `gamePaused: boolean | null` and `setGamePaused(runId, paused)`; `markGameKey` counts only direction keys (`isDirectionKey`). The cheat sheet's "Type it" uses `gamePaused` when known.
- Validation: `PlaytestGuardRequest.canPlayAnyway?: boolean | (() => boolean)` (playtest.start passes the forced-build answer); `ExportGateProps.retry` / `exportAnyway`; `state/validation/inspectorRequest.ts` (`requestInspectorField`, `takeInspectorFieldRequest`) for fixes that open an Inspector field; `state/validation/suppressions.ts`; `locateTargetFor` returns a 1-based code column (the command palette uses it too).
- Code slice: `remapBufferRef` follows a stat through an Expert reorder (and its undo) by position when the reorder rewrote the stat object; `CodeSession.push` returns `'locked'` in a read-only tab and never adopts another gesture's transaction.

**Core**
- `core/ops`: `swapTitleBoard(world, index)` (not used by the UI, which keeps `ui/boards` `moveBoardToTitle`: the chosen board moves to 0 and the old title screen becomes 1) and `reorderStat(board, from, to)` → `{ board, report: { indexMap, linksRenumbered, bindsRenumbered, codeMoves } }` (both indices ≥ 1).
- Validator: S-STEP-1 is a WARN for the Transporter (fix `stat-step-clamp`); L46 knows `ENERGIZE` / `ENERGISE`.
- Playtest protocol: page → host `zgc:paused { paused }` (from the "Pausing..." probe, after `zgc:started` in auto play), session event `'paused'`; `playtest.js` routes known emulator chatter to `console.debug`.
- `src/editor/byteString.ts`: `toByteString` / `fromByteString` without CodeMirror (`zztOop.ts` re-exports them). Code outside the Code panel must import them from here, or CodeMirror lands in the entry chunk.
- `src/render/support.ts`: the one `canUseCanvas()`; every canvas uses it.

**UI**
- Board ops: board 0's menu has "Use another board as title screen…" (`TitleScreenDialog`, `useAsTitleScreen`). Palette and canvas drops share `ui/palette/placement` (`ELEMENT_DRAG_TYPE` is the only drag MIME; the board's `ELEMENT_DRAG_MIME` aliases it; `readElementDrag`, `dropElementAt(get, element, x, y): boolean`); every palette placement goes through tools' `placeSingle(get, at, 'palette')`. The board adds `dropElementOnCell` + `DropConfirmPopover` for Unsafe elements in Expert.
- Tools' `Stroke` records the transaction it began; it never writes into, relabels, commits or cancels another one.
- Inspector: Expert "Move up/down in stat order" (`moveStatInOrder`, `canMoveStat`; Alt+↑/↓ in the Stats tab and the Tile ⋯ menu); `BoardPicker.openRequest` (P-PASS-2 "Choose destination…" opens the passage's Leads to picker).
- Shell: `ui/shell/dockAccess.ts` `revealLeftDock(get, { toggle? })` (brush chip, Shift+B, '/' open the left flyout while the Code panel squeezes the dock or below 1280 px); `ui/shell/helpSearch.ts` loads the command palette's '?' help search on demand; `ui/help/CommandKeys.tsx` holds `SpecKbd` / `CommandKeys`. App root: `App` wraps the dispatcher and shell in a `RegionBoundary`; `bootstrap` installs `installGlobalErrorToasts` (logs escaped errors, one "Something went wrong" toast per 10 s, ResizeObserver noise ignored).
- Board thumbnails: `ui/shell/BoardThumb` and `ui/inspector/widgets/BoardThumb` draw from `ui/boards/thumbnails` (`thumbnailService` / `useThumbnail`), one cache and the idle/stroke rule.

**Code splitting (§6 composition update).** The heavy panels are separate chunks loaded with `React.lazy` from their **leaf modules**, inside `Suspense` with the new `PanelLoading` primitive: `ui/code/LazyCodePanel` (`AppShell` maximised panel and `RightDock`; `preloadCodePanel()` warms it on idle), `ui/help/LazyHelpDrawer`, `ui/boards/map/LazyWorldMap`, `ui/playtest/LazyPlaytestOverlay`. `AppShell`, `RightDock`, `DialogHost`, `drawerTabs` and `LeftDock` import leaf files, never the `code`, `help`, `boards` or `playtest` barrels (a barrel import would pull the panel back into the entry). `vite.config.ts` sets `build.rolldownOptions.output.codeSplitting.groups` for `react` and `codemirror` vendor chunks. Entry download went from 1,982 kB / 645 kB gzip (one chunk) to about 1,368 kB / 448 kB gzip (index, shared, react, oop); CodeMirror (366 kB), the Code panel (87 kB), help content (90 kB + 33 kB drawer), the playtest overlay (36 kB) and the world map (22 kB) load on first use. jsdom tests that open these panels wait with `findByTestId`, or mock the `Lazy*` module. Vite still warns about the 687 kB index chunk (the editor UI itself); lazy dialogs would be the next split.

**Remaining**
- Optional: move `moveBoardToTitle` into `core/ops/boards.ts` beside `swapTitleBoard` (it duplicates the private `remapReferences` walk).
- The "Pausing..." probe also disappears while ZZT's "End this game?" prompt covers sidebar line 5, so "Type it" can be enabled during that prompt.
