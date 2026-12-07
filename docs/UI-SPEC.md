# ZZT Game Creator: UI/UX Specification (V1)

Status: implementation-ready. Owner of this file: UX. Architecture and core contracts: `docs/DESIGN.md`. Engine facts: `docs/research/01–05`. Rule IDs (`B-SIZE-1`, `S-CNT-3`, `P-EXIT-2`, `L30` …) are the stable IDs from `04 §12` (authoritative for severity) and `03 §16`.

---

## Scoring and synthesis notes

Three independent proposals were scored 1–10 on five criteria.

| Proposal | Authenticity to ZZT authors | Newcomer learnability | V1 completeness | Implementability (React/canvas/CM6/Zustand) | Visual and interaction polish | **Total** |
|---|---|---|---|---|---|---|
| Power-user (keyboard-first) | 9 | 6 | 9 | 8 | 8 | **40** |
| Creative-tool (Aseprite/LDtk-style) | 8 | 8 | 9 | 8 | 9 | **42** |
| Newcomer (plain language, guided) | 7 | 10 | 8 | 8 | 8 | **41** |

- **Power-user** is the most exact about the engine (placement, erase, default colours, bind remapping, Esc cascade, key matching by `event.code`/`event.key`, preset diff table, export gate with expert overrides). It is weakest for newcomers: KevEdit preset by default, leader keys, no visible tool letters, dense chrome.
- **Creative-tool** has the clearest spatial model (visible tool rail, contextual tool-options bar, left Elements/Boards dock with pinned brush, right inspector, frame label and exit strips around the board, live fill/limit previews at the cursor, atlas with drag-to-link). Its weak points are a dock system that lets panels move between zones and a separate Wand tool, both of which add build cost.
- **Newcomer** has the best language, onboarding, Basic/Expert progressive disclosure and "trap defusers" (doorway in border walls, matching return passage, name = file name). It departs from ZZT in places (erase resets colour to `$00`, blockers also block playtest, rectangle-only selection).

**Chosen skeleton: Creative-tool's layout and direct-manipulation model**, simplified to fixed dock zones (panels cannot move between zones in V1) and with Wand folded into the Select tool.

**Grafted from Power-user:** focus scopes, input modality, the Esc cascade, board modes table, ZZT placement and erase semantics, default-colour (`ZZT colours`) logic and its eyedropper reversal, the pattern buffer model, the bitmask selection model, the full paste table for stats/code/binds/links, the analyser-in-a-worker design with stable IDs, the export gate with expert overrides, the `O` overlay leader key, key matching rules, preset differences, the reserved-keys list, and the contracts-first build plan.

**Grafted from Newcomer:** Basic/Expert mode, plain-language copy for every limit and term (glossary), the Home screen, the action-detected tutorial and contextual tips, the exits compass with "+ New board to the east" and "open a doorway", "Add matching passage there", the overlay bottom drawer (vertical space), the Simple colour view, `Ctrl+Enter` as the play/return toggle, paste via the `paste` event (no permission prompt), multi-tab locking.

### Conflicts resolved

| Conflict | Proposals | Decision | Why |
|---|---|---|---|
| Default keymap | PU: KevEdit · CT/NC: Modern | **Modern** default; **ZZT 3.2** and **KevEdit** presets chosen on the Welcome sheet or in Settings | Newcomers by default; veterans get muscle memory in one click |
| Tool keys in ZZT/KevEdit presets | PU: Shift+1…8 · CT: backquote chord · NC: Alt+letter | **Shift+1…9 in every preset** (by `event.code`); Modern also gets single letters | Alt+letters collide with browser menus; chords are slow |
| Space | PU: apply tool · CT: resolved by modality | Keyboard modality: **apply tool at cursor** (ZZT preset: ZZT's plot-or-erase). Mouse modality: **hold Space + drag pans** | Both habits work without a mode switch |
| Right mouse button | PU: eyedropper · CT: erase · NC: context menu | **Context menu** by default; Settings: Erase / Pick (zedit2) | Discoverable; experts opt in |
| Erase result | PU/CT: Empty keeps colour byte · NC: `$00` | **Keep colour (ZZT)** by default; Settings: Reset to `$00` | Matches ZZT and E-COL-1; invisible to newcomers anyway |
| Shift+click | PU: rectangle select · CT/NC: straight line | **Straight line from last point** (paint tools); Shift adds in Select | Universal paint-app convention |
| Selection shape | PU/CT: bitmask · NC: rectangle | **Bitmask** (rectangles, add/subtract, flood-select, select similar) | Needed for KevEdit x/X; one model |
| Wand tool | CT: separate tool | Folded into **Select** (double-click = flood-select, Shift+double-click = select similar) | One fewer tool |
| Painting masked by selection | CT: yes | **No** in V1 | Surprising for newcomers; `F` fills a selection instead |
| Code editor location | PU: 600 push drawer · CT: right-dock tab 480 · NC: replaces inspector 600 | **Code panel replaces the right dock**, 560 default, buffer chips, maximise | Keeps board visible; one place |
| Problems / References / History | PU: right tab · CT: bottom dock · NC: overlay drawer | **Bottom drawer that overlays** the lower canvas (does not shrink it) | 2× zoom needs 700 px of height at 1080p |
| Limit meters location | PU/NC: top bar · CT: status bar | **Status bar right** (always visible); Problems pill next to Play in the top bar | Top bar too crowded at 1280 |
| Stat limit in multi-cell ops | CT: paint up to limit · PU/NC: refuse whole op | Pencil/Tab-draw: paint until full then refuse further cells · Line/Rect/Fill/Paste: **refuse whole op**, preview shows the count first | Previewable ops stay atomic |
| Playtest with blockers | PU/CT: soft gate · NC: hard block | **Soft gate** ("Fix first" default / "Play anyway") | Emulator is sandboxed; only the file write is gated |
| Placement prompts | PU: ZZT prompt flow · NC: passage popover | Setting **Never / Essentials (default) / Always (ZZT preset default)** | ZZT flow for veterans, minimal for newcomers |
| `$FF` background | CT: free bg · PU: ZZT rule | `ZZT colours` on: **choice fg on black** (ZZT); off: exact | Authentic by default, overridable |
| Play shortcuts | PU: F5/Ctrl+F5/Alt+T · CT: F5/Alt+T/Alt+H · NC: Ctrl+Enter | **Ctrl+Enter** play board ⇄ return; **F5** play board (alias); **Ctrl+Shift+Enter** play world; **Alt+Enter** play from cursor; **Alt+T** play board/return (KevEdit/zedit2 habit) | Ctrl+F5 is a hard reload; Ctrl+Enter is one chord both ways |
| Overlay keys | PU: `o` leader · CT: Ctrl+Shift chords | **`O` leader** in all presets, with which-key popup | Ctrl+Shift+H/K/D are browser-reserved in Firefox/Chrome |
| History storage | PU/CT: patches | **World snapshots with structural sharing** | Required by `DESIGN.md §1.4` |
| Clear board | NC: keep title · ZZT: reset all | Keeps title/settings by default; checkbox "Also reset board settings (ZZT behaviour)" | Safer default, ZZT available |

---

## 1. Principles

1. **The board is sacred.** The tile layer is pixel-exact ZZT 3.2 (editor view by default). It is never tweened, scaled non-integer, blurred or recoloured. Everything editor-only (cursor, selection, markers, labels) lives on a separate overlay layer that can be switched off.
2. **Explain at the point of need.** Every refusal or guard rail explains itself where the user is looking (cursor HUD), with a "Why?" link. Every limit is a meter with a sentence. Every ZZT term has a plain-language tooltip.
3. **Only writing the .ZZT file is gated.** Editing, autosave and playtest always work. Export is blocked only by BLOCK-level rules, with a clear explanation and fixes.
4. **Newcomer by default, expert by setting.** Basic mode is the default; Expert mode reveals raw fields, rule IDs, stat indices, unsafe elements and overrides. Modern keymap by default; ZZT 3.2 and KevEdit presets one click away.
5. **ZZT semantics, never "fixed".** Placement, erase, fill matching, stat removal and colour defaults follow the engine routines named in `02 §13`, `05 A.1` and `DESIGN.md §3.8`. Where we go beyond ZZT (any CP437 char in text, no 256-cell fill queue, Esc never quits), it only removes an editor limitation.
6. **Nothing is lost.** Autosave always runs; every document change is undoable; preserve-mode saving keeps untouched bytes.
7. **Play is one chord away, and so is coming back** (`Ctrl+Enter` both ways).

### 1.1 Modes that change the UI

| Setting | Values (default **bold**) | Effect |
|---|---|---|
| Experience | **Basic** / Expert | Expert: Advanced sections open by default, rule IDs visible, stat-number overlay available, Full colour view by default, Unsafe elements placeable, "Export anyway" for overridable blockers, stat reordering, STYLE lint in Problems |
| Keymap preset | **Modern** / ZZT 3.2 / KevEdit | §20 |
| Placement prompts | Never / **Essentials** / Always (ZZT) | §10.4. Choosing the ZZT 3.2 preset sets Always (changeable) |
| Right mouse button | **Context menu** / Erase / Pick tile (zedit2) | §4.6 |
| Erase leaves | **Empty, colour kept (ZZT)** / Empty `$00` | §7.0 |

---

## 2. Layout

### 2.1 Regions (reference viewport 1920×960 CSS px; 1080p minus browser chrome)

```
┌ TopBar 44 ───────────────────────────────────────────────────────────────────────────────────┐
│ [☻] File Edit View Board World Help │ CASTLE.ZZT • │   ‹ [3 · Dungeon entrance ▾] ›   │ ⛔2 ▲5 │ [▶ Play ▾] │ ⌘K │ ? │ ⚙ │
├────┬─────────────────┬──────────────────────────────────────────────────────────┬────────────────┤
│Rail│ LeftDock 264    │ CenterHeader 40: [tool options …………]   [Board|Map] [Overlays▾] [−][2×▾][+][Fit] │ RightDock 340 │
│ 48 │ [Elements|Boards]│──────────────────────────────────────────────────────────│ [Tile|Board|Stats]│
│ ▢V │  search          │            #3 · Dungeon entrance  START  DARK  (frame label)│                │
│ ▢B │  tabs F1..F4 ★   │                  [ ↑ 2 · Forest path ]                      │  (Code panel    │
│ ▢E │  element list    │       1    5    10  …  60   (ruler 16)                      │   560 replaces  │
│ ▢L │                  │  [← 5]  ┌──────────── board 480s×350s ────────────┐ [7 →]   │   this column)  │
│ ▢R │─────────────────│         │                                         │          │                │
│ ▢G │ BRUSH (pinned)   │         └─────────────────────────────────────────┘          │  (Help drawer   │
│ ▢I │  preview, colour │                  [ + exit ] (ghost on hover)                 │   520 overlays) │
│ ▢T │  patterns+slots  │ ┌ BottomDrawer (overlay, closed): Problems·References·History·Find ┐ │                │
│ ▢H │                  │ └───────────────────────────────────────────────────────────────┘ │                │
├────┴─────────────────┴──────────────────────────────────────────────────────────┴────────────────┤
│ StatusBar 28: [DRAW] 12,7 Lion $0C Red on black · Stat 14 · Int 5 │ hint │ Autosaved 12:04 │ BYTES ▮ STATS ▮ BOARDS ▮ FLAGS ▮ │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
```

| Region | Default | Min–max | Collapsible | Notes |
|---|---|---|---|---|
| TopBar | h 44 | fixed | no | Hidden during playtest (replaced by the playtest bar) |
| ToolRail | w 48 | fixed | Focus mode only | 36×36 buttons, 4 px gap, groups split by 8 px + 16 px hairline |
| LeftDock | w 264 | 220–360 | yes (Ctrl+\ = Focus mode hides both docks) | Tabs **Elements \| Boards** (32 h). **Brush** section pinned to the bottom (≈ 248 h, collapsible to a 40 h strip) |
| CenterHeader | h 40 | fixed | no | Spans the canvas column only |
| Canvas well | flex | ≥ 536 w | — | Board, or the World map |
| RightDock | w 340 | 280–480 | yes, to a 28 px vertical tab "Inspector" | Tabs **Tile \| Board \| Stats** |
| Code panel | w 560 | 480–900 | closes | **Replaces** the RightDock column while open; maximise (Alt+M) fills the canvas column |
| Help drawer | w 520 | fixed | closes | Overlays the RightDock (and canvas if needed), under the TopBar; non-modal |
| BottomDrawer | h 240 | 160 to 60% of viewport | closed by default | Tabs **Problems \| References \| History \| Find**. Overlays the lower canvas; adds equal bottom scroll padding so Locate can bring a target above it |
| StatusBar | h 28 | fixed | no | |

**Resize handles:** 6 px hit area over a 1 px `--border-subtle` divider; on hover (after 80 ms) the divider becomes 2 px `--accent` at 60%. Double-click resets. Sizes persist in `prefs.layout`. Opening or closing a dock **never changes zoom** while zoom is manual; the well scrolls instead. When Fit is active, Fit is recomputed.

**Code panel squeeze:** if opening the Code panel would leave the canvas column < 536 px, the LeftDock auto-collapses to a **MiniToolbelt** (48 px strip under the rail: brush chip, fg/bg swatch pair, palette flyout button). It restores when the Code panel closes.

### 2.2 Breakpoints (browser content width)

| Class | Width | Changes |
|---|---|---|
| XL | ≥ 1680 | Defaults above |
| L | 1440–1679 | LeftDock 248, RightDock 320, wordmark hidden |
| M | 1280–1439 | LeftDock 232, RightDock 296. Meters shrink to label+value (no bar caption). MenuBar collapses into a single "Menu" button below 1366 |
| < 1280 | — | Non-blocking dismissible banner "ZZT Game Creator is designed for windows 1280 px or wider." Both docks become overlay flyouts (pinned off) |
| Height < 760 | — | CenterHeader merges into the TopBar right side; BottomDrawer default height 200 |

### 2.3 Board zoom (device-pixel exact)

- Zoom is an integer **device scale** `s ∈ {1,2,3,…}`. Board backing store = 480·s × 350·s device px; CSS size = `480·s/DPR × 350·s/DPR`; `image-rendering: pixelated`; translate snapped to whole device pixels.
- Offered steps: every `s` with CSS width between 240 and 1920. Labels show the CSS scale rounded to 0.01 and drop trailing zeros: DPR 1 → 1× 2× 3× 4×; DPR 1.25 → 0.8× 1.6× 2.4× 3.2× 4×; DPR 1.5 → 0.67× 1.33× 2× 2.67× …; DPR 2 → 0.5× 1× 1.5× 2× …
- **Fit** (default when a world opens; `Ctrl+0`) picks the largest step with `boardW + 88 ≤ wellW` and `boardH + 88 + 24 ≤ wellH` (88 = 16 px ruler + 28 px exit-chip zone on each side; +24 for the frame label). Fit re-evaluates on resize only while Fit is active.
- Worked examples: 1920×960 with both docks: 2× (960×700). 1440×900: 1× (Focus mode: 2× if height allows). MacBook DPR 2 at 1440×820: 1.5×.
- **Focus mode** (`Ctrl+\`) hides rail, both docks, rulers and exit chips (8 px margins). Panels slide out 240 ms `--ease-out`; return 170 ms `--ease-in`; canvas re-fits in the same frame.
- Re-check DPR on `matchMedia('(resolution: Xdppx)')` change (window dragged between monitors).

### 2.4 TopBar (left to right, 8 px gaps)

1. **App mark** 28×28, radius 6, bg `#0000AA`, CP437 ☻ (#2) white at 2×, drawn by the glyph renderer. Click → Home (world is autosaved, so no prompt).
2. **MenuBar**: File · Edit · View · Board · World · Help (13/500 `--text-2`, items 28 h, 8 px padding). Menus 240–320 w, rows 28 h, shortcut right-aligned in 12 px mono `--text-3`. All items come from the CommandRegistry (§24.1).
   - **File:** New world…, Open…, Open recent ▸, Save, Export as…, Export clean copy…, Save mode ▸ (Preserve / Clean), Import board (.BRD)…, Export board (.BRD)…, Version history…, Close world.
   - **Edit:** Undo, Redo, History, Cut, Copy, Paste, Paste in place, Duplicate, Delete, Select all, Select similar, Find on board…, Find in world…, Command palette, Settings.
   - **View:** Zoom ▸, Fit, Grid, Overlays ▸ (each toggle with its `O` key), Rulers, Board / Map, Focus mode, Bottom drawer ▸, Hover card.
   - **Board:** Board settings, Add board ▸, Duplicate board, Delete board…, Clear board…, Go to board…, Previous/Next board, Make all exits two-way, Play this board, Play from cursor.
   - **World:** World settings…, Starting inventory…, Flags…, Validate now, Problems, Play world, Play with…
   - **Help:** Help, Element reference, ZZT-OOP tutorial, ZZT-OOP reference, Keyboard shortcuts, Restart tutorial, Licences & credits.
3. **World chip** (pill h28): `CASTLE` mono 13/600 + `.ZZT` `--text-3` + 6 px status dot + 12 px status text (text hidden at M):

   | State | Dot | Text |
   |---|---|---|
   | Autosave write pending > 2 s | `--warn` | Saving… |
   | Autosaved, never written to a file | `--text-3` | Not saved to file yet |
   | No changes since last file write | `--ok` | Saved 12:04 |
   | Changes since last file write | `--accent` | 3 changes since save |

   Click opens the **Rename popover** (§15.4). Tooltip: "Your work is autosaved in this browser; Save writes the .ZZT file."
4. **BoardNav** (centred): `‹` 24×28 ghost · pill `[3 · Dungeon entrance ▾]` (max 360 w; index mono `--text-3`; title 13/500 ellipsis) · `›`. Pill opens the Board switcher (§13.3); arrows = PgUp/PgDn.
5. **ProblemsPill**: `⛔2 ✕3 ▲5` (non-zero counts only; green ✓ "No problems" otherwise). Click opens BottomDrawer › Problems.
6. **Play split button** (primary, h32): "▶ Play" = Play this board; 24 px caret opens the Play menu (§17.1).
7. **Palette button** (ghost, "Search… Ctrl K"; icon-only at M), **Help ?**, **Settings ⚙** (28×28 ghosts).

### 2.5 CenterHeader (40 h)

- **Left:** ToolOptionsBar (§7), contextual 28 h controls, 8 px gaps. On tool switch old content fades out 60 ms; new fades in 120 ms with translateY 4→0.
- **Right:** `[Board | Map]` segmented (Shift+M), **Overlays ▾** (eye icon; §5.3), Grid toggle, Zoom group `[−] [2× ▾] [+] [Fit]`.

### 2.6 ToolRail (48 w)

| # | Tool | Modern key | All presets | Icon (Lucide) |
|---|---|---|---|---|
| 1 | Pencil | B | Shift+1 | pencil |
| 2 | Eraser | E | Shift+2 | eraser |
| 3 | Straight line | L | Shift+3 | slash |
| 4 | Rectangle | R (again: outline/filled) | Shift+4 (again toggles) | square / square-filled |
| 5 | Fill | G (again: match mode) | Shift+5 (again toggles) | paint-bucket |
| 6 | Select | V | Shift+6 | mouse-pointer-square-dashed |
| 7 | Eyedropper | I (or hold Alt) | Shift+7 | pipette |
| 8 | Text | T (or F4 at cursor) | Shift+8 | type |
| 9 | Hand | H (or hold Space in mouse modality, or middle-drag) | Shift+9 | hand |

Order on the rail (groups): Select · Pencil, Eraser, Line, Rectangle, Fill, Eyedropper, Text · Hand. Each button: idle icon `--text-2`; hover `--bg-hover` + `--text-1` (80 ms); active `--accent-subtle` bg, `--accent` icon, 2 px `--accent` bar on the left edge; focus `--focus` ring. A 9 px mono key badge sits in the bottom-right corner (the active preset's key). Tooltip (right, 8 px offset): "Pencil — B · Shift+click draws a straight line". Below the tools: the **mode chip** area (`DRAW`, `TEXT`, `FLOAT`, `SEL 12×6`) and, when the LeftDock is collapsed, the brush chip.

### 2.7 StatusBar (28 h, 12 px)

Left → right: **mode chip** (18 h pill, 11/700 uppercase; §4.4) · **readout** (mono; §5.4) · **hint** (`--text-3`, tool-specific, e.g. "Click to paint · Alt pick · Shift+click line"; transient HUD messages also echo here) · **autosave text** ("Autosaved 12:04:31", "Autosaving…" with ≥ 300 ms spinner, red "Browser storage is full — save to a file now") · **LimitMeters** (§14.2; each 112 w at XL) · **zoom** · **keymap preset** chip (click opens Settings › Keyboard).

---

## 3. Visual design tokens

### 3.1 Colour — chrome ("Graphite", dark only in V1)

| Token | Value | Use |
|---|---|---|
| `--bg-app` | `#0E0F13` | App background, TopBar |
| `--bg-panel` | `#16181E` | Docks, StatusBar, CenterHeader |
| `--bg-raised` | `#1D2028` | Cards, menus, popovers, tooltips, panel headers |
| `--bg-input` | `#111318` | Inputs, segmented tracks |
| `--bg-hover` | `#242833` | Hovered rows/buttons |
| `--bg-active` | `#2C3140` | Selected rows, pressed |
| `--bg-well` | `#1A1C22` | Canvas well (lighter than black so the board reads as an object) |
| `--bg-code` | `#101217` | Code editor surface |
| `--border-subtle` | `#262A34` | Dividers, hairlines |
| `--border-strong` | `#363B48` | Inputs, buttons, keycaps, board frame |
| `--text-1` | `#E8EAF0` | Primary (14.7:1 on panel) |
| `--text-2` | `#A4AAB8` | Secondary (7.6:1) |
| `--text-3` | `#7E8597` | Tertiary/captions ≥ 11 px (4.8:1) |
| `--text-disabled` | `#4F5563` | Disabled |
| `--text-inverse` | `#0E0F13` | On light fills |
| `--accent` | `#9B8CFF` | Focus, selection indicators, active tool, links, cursors (6.4:1 on panel) |
| `--accent-fill` / `-hover` / `-press` | `#6D5DF5` / `#7C6DFF` / `#5B4BE0` | Primary buttons with white text (4.6:1) |
| `--accent-subtle` | `rgba(155,140,255,.16)` | Selected tab/tool background |
| `--focus` | `#B4A9FF` | 2 px focus ring, 2 px offset |
| `--block` / `--block-bg` | `#FF5C6C` / `rgba(255,92,108,.14)` | Blocker |
| `--error` / `--error-bg` | `#FF8A4C` / `.14` | Code that errors in ZZT |
| `--warn` / `--warn-bg` | `#F5B83D` / `.14` | Warning |
| `--info` / `--info-bg` | `#6CB4FF` / `.14` | Info |
| `--style` | `#8FA3C7` | Lint STYLE |
| `--ok` / `--ok-bg` | `#3DD6B5` / `.14` | Success, tidy-ups |
| `--danger-fill` / hover | `#D64555` / `#E45363` | Destructive primary buttons |

`prefers-contrast: more`: `--border-subtle #3A3F4C`, `--border-strong #4A5060`, `--text-3 #A4AAB8`.

### 3.2 Colour — EGA (board, swatches, glyph previews, never chrome)

`--ega-0…15` = `#000000 #0000AA #00AA00 #00AAAA #AA0000 #AA00AA #AA5500 #AAAAAA #555555 #5555FF #55FF55 #55FFFF #FF5555 #FF55FF #FFFF55 #FFFFFF`.

Display names (match ZZT-OOP for 9–15): Black, Dark blue, Dark green, Dark cyan, Dark red, Dark purple, Brown, Light grey, Dark grey, **Blue, Green, Cyan, Red, Purple, Yellow, White**. Tooltips for 9–15 add "OOP: BLUE".

### 3.3 Overlay tokens (overlay canvas, device pixels)

| Token | Value |
|---|---|
| `--ov-cursor` | Inner 1 px `#FFFFFF` at cell+1, outer 1 px `#000000` at cell+2 (readable on all 16 colours) |
| `--ov-cursor-draw` | Inner ring 2 px `#9B8CFF` |
| `--ov-hover` | 1 px `rgba(255,255,255,.7)` + outer 1 px `rgba(0,0,0,.7)` |
| `--ov-ghost` | Brush tile at 65% opacity |
| `--ov-ants` | 1 px, 4 on / 4 off device px, `#FFF` over `#000`; **no fill tint** (colours stay true) |
| `--ov-fill-preview` | `rgba(155,140,255,.30)` + 1 px `--accent` boundary |
| `--ov-grid` | minor `rgba(255,255,255,.07)`, every 5th/10th `.14` |
| `--ov-label` | bg `rgba(0,0,0,.78)`, text `#FFF`, 10 px mono, radius 3, padding 1×4 |
| `--ov-under` | `#FFD24A` |
| `--ov-invalid` | 45° stripes 2 px `#FF55FF` at 45% + "?" (element > 53, stat element without stat) |
| `--ov-refused` | 1 px `--block` X |

All overlay strokes on the board are double-outlined (1 px black outside) so they stay visible on any EGA colour.

### 3.4 Typography

- **UI:** "Inter Variable" (self-hosted, OFL), fallback `system-ui, "Segoe UI", sans-serif`. `font-variant-numeric: tabular-nums` on every number.
- **Mono:** "JetBrains Mono" (OFL), fallback `"Cascadia Mono", Consolas, ui-monospace` — hex, coordinates, rule IDs, keycaps.
- **DOS:** "Web437 IBM VGA 8x16" (CC BY-SA 4.0, VileR/int10h) at **exactly 16 px**, line-height 20 — code editor and DOM CP437 text. `font-display: block`, preloaded.
- **CP437 glyphs in chrome** (palette rows, swatches, pickers, badges) are always drawn by the shared `Glyph` component from the EGA 8×14 bitmap at integer scale — never a web font — so they match the board.

| Token | Size/line, weight | Use |
|---|---|---|
| `--t-display` | 28/36, 700 | Home hero |
| `--t-title` | 20/28, 600 | Dialog titles |
| `--t-heading` | 15/20, 600 | Panel titles, inspector element name |
| `--t-body-lg` | 15/22, 400 | Home, onboarding, help prose |
| `--t-body` | **13/18, 400** | Default UI |
| `--t-strong` | 13/18, 600 | |
| `--t-label` | 12/16, 500 | Field labels, dense lists, StatusBar |
| `--t-caption` | 11/14, 500 | Helper text, metadata |
| `--t-overline` | 11/14, 600, uppercase, +0.06em | Section headers (`--text-3`) |
| `--t-micro` | 10/12, 600, uppercase, +0.06em | Meter labels, overlay chips |
| `--t-mono` | 12/16, 400 | Hex, IDs, coordinates |
| `--t-code` | 16/20 Web437 | Code editor |

### 3.5 Spacing, radii, sizes, elevation, layers

- **Spacing (4 px base):** `--sp-1` 2 · `--sp-2` 4 · `--sp-3` 6 · `--sp-4` 8 · `--sp-5` 12 · `--sp-6` 16 · `--sp-7` 20 · `--sp-8` 24 · `--sp-9` 32 · `--sp-10` 40 · `--sp-11` 48. Panel padding 12; section gap 16.
- **Radii:** 0 canvas/glyph wells/emulator (pixel art is never rounded) · 2 colour cells, small chips · 4 inputs, small buttons, keycaps, tooltips · 6 buttons, cards, menus, popovers · 8 dialogs, coach card · 999 pills.
- **Sizes:** control 28 (panels), 32 (prominent/dialog), rows dense 24 / default 28 / comfortable 32, TopBar 44, StatusBar 28, icons 16 (panels) / 18 (rail), minimum target 24×24.
- **Elevation:** E1 `0 1px 0 rgba(0,0,0,.4)` bars · E2 `0 8px 24px rgba(0,0,0,.45), 0 0 0 1px #363B48` popovers/menus · E3 `0 16px 48px rgba(0,0,0,.55), 0 0 0 1px #363B48` dialogs · drawer `0 -8px 24px rgba(0,0,0,.45)` · board frame `0 0 0 1px #000, 0 0 0 2px #363B48, 0 12px 32px rgba(0,0,0,.5)` (drawn outside the 480×350 area).
- **Z-layers:** board 0 · overlay canvas 1 · canvas HUD/chips 10 · docks 20 · bottom drawer 30 · help drawer 35 · menus/popovers 40 · which-key 45 · tooltips 50 · dialog scrim 59 / dialog 60 · playtest 70 · toasts 80 · drop overlay 90.

### 3.6 Motion tokens

| Token | Value | Use |
|---|---|---|
| `--dur-1` | 80 ms | Hover/press colour, tool highlight |
| `--dur-2` | 120 ms | Tooltips, toggles, tab underline, popover open |
| `--dur-3` | 180 ms | Menus, toasts in, dialogs scrim |
| `--dur-4` | 240 ms | Panels, drawers, dialogs, pan-to-locate |
| `--dur-5` | 400 ms | Emphasis (locate, celebration) |
| `--ease-out` | `cubic-bezier(0.2,0,0,1)` | Entrances, moves |
| `--ease-in` | `cubic-bezier(0.4,0,1,1)` | Exits (≈ 70% of entrance duration) |
| `--ease-inout` | `cubic-bezier(0.4,0,0.2,1)` | Repositioning |
| `--ease-spring` | `cubic-bezier(0.34,1.56,0.64,1)` | Checkmarks, stat-marker pop |
| `--blink-half` | 267 ms | EGA blink phase (0.534 s cycle, matches Zeta) |
| `--caret-half` | 530 ms | Text caret |

Hard rule: board pixels never animate; zoom snaps; pans animate only in whole device pixels. No UI sounds in V1 (only `#play` preview and the emulator make sound).

### 3.7 Primitive component styles

| Primitive | Spec |
|---|---|
| Button | Inter 13/500. sm h24 px8 · md h28 px10 (panels) · lg h32 px12 · xl h40 px16 at 14 px. Primary `--accent-fill` + white; Secondary `--bg-hover` + 1 px `--border-strong`; Ghost transparent `--text-2`, hover `--bg-hover`; Danger `--danger-fill` + white. Pressed darkens (no translate). Disabled 40% opacity, tooltip explains why |
| Focus ring | `outline: 2px solid var(--focus); outline-offset: 2px` on `:focus-visible` only |
| Input | h28 (panels) / h32 (dialogs), `--bg-input`, 1 px `#2A2E38`, radius 4, padding 0 8. Focus border `--accent`. Invalid: `--block` border + 12 px caption below. Numeric inputs accept decimal or `$hex` |
| Switch | 28×16, 12 px knob, 120 ms `--ease-out` |
| Segmented | h28, track `--bg-input`, selected `--bg-active` |
| Tabs | 32 h, 13/500; selected `--text-1` + 2 px `--accent` underline sliding 120 ms |
| Keycap (`Kbd`) | JetBrains Mono 11, h18, padding 0 4, radius 4, bg `#1A1D24`, 1 px `--border-strong`, 2 px bottom border |
| Tooltip | `--bg-raised`, 12/16, padding 4×8, max-w 280, 400 ms delay (instant if another closed < 800 ms ago), opacity+translateY 2→0 in 120 ms, out instantly; shows name + keycap; also appears on keyboard focus |
| Badge | 11/500 pills h16. `NS` (Non-standard) `--info` outline · `Trick` `--warn` outline · `Unsafe` `--block-bg` fill + `--block` text · `S` (uses a stat) 14 px circle |
| Meter | label `--t-micro`, value 12 mono, bar 3 px radius 2; fill `--text-2` → `--warn` → `--block` |
| Toast | bottom-centre 8 px above StatusBar, max-w 360, `--bg-raised` E2; in translateY 8→0 + fade 180 ms `--ease-out`; out 120 ms; info 4 s, with action 6 s, errors persist; hover or focus pauses (read again whenever a toast leaves, so a clicked action or ✕ never leaves the stack paused); max 3 stacked |
| HUD pill | Canvas-anchored message 12 px right/below the cursor cell: 11 px on `rgba(0,0,0,.82)`, radius 4, padding 2×6; lives 1600 ms (refusals) or while a gesture lasts |
| Icons | Lucide, stroke 1.75, `currentColor` |

---

## 4. Interaction model

### 4.1 Focus scopes

Scopes, highest priority first: **Modal dialog** → **Playtest** → **Popover/menu** → **Code editor** → **Text input** (any `<input>`/`<textarea>`) → **List** (Boards, Stats, Problems, Recent, palette list) → **Atlas** → **Board** (canvas) → **Global**.

- **Global chords** (Ctrl/Alt/F-key chords in §20.1) work in every scope except Modal and Playtest (which have their own lists). Inside Text input and Code only chords that are not text-editing chords fire.
- **Single-letter keys** fire only in Board scope. Lists use letters for type-ahead.
- The focused region shows a 1 px `--accent` inset line on its edge. **F6 / Shift+F6** cycle regions: Board → RightDock → BottomDrawer (if open) → LeftDock → ToolRail → TopBar.
- One `InputDispatcher` (capture-phase `keydown` on `window`) resolves the scope stack and calls the CommandRegistry. It calls `preventDefault()` only when a command handles the key.

### 4.2 Input modality and cursors

- Two pointers exist: the **keyboard cursor** (ZZT style, one per board, remembered per board, starts at (30,12)) and the **mouse hover cell**.
- **Modality** is set by the last input: arrows, numpad 8/4/6/2, Space (in keyboard modality), Tab, Enter, F1–F4 → `keyboard`; pointer movement > 4 px over the canvas → `mouse`. In mouse modality the keyboard cursor is drawn dimmed (40% opacity) but keeps its position; in keyboard modality the hover outline hides.
- **Cursor follows clicks** (setting, default on): when a pointer tool acts, the keyboard cursor moves to the last cell acted on.
- The **status readout** shows whichever moved most recently (compare last pointermove vs last cursor keydown timestamps).
- The **Tile inspector** follows the *inspected cell* (§10.1), never raw hover, so it does not jitter.

### 4.3 Esc cascade

Each Esc does the first applicable thing:

1. Close the topmost transient: which-key popup, autocomplete, tooltip-card, popover, menu, context menu.
2. Cancel the gesture in progress: shape drag/anchor, float (content restored byte-exactly), placement prompt (Always mode: placed stat removed, no history entry).
3. Clear the selection.
4. Leave Text mode, then Draw mode.
5. Close the BottomDrawer if it has focus; close the Help drawer if it has focus.
6. If focus is outside the board, return it to the board.
7. Otherwise nothing; StatusBar hint: "Esc never quits · File ▸ Close world".

### 4.4 Board modes

| Mode | Enter | Exit | Cursor visual | Mode chip |
|---|---|---|---|---|
| Normal | default | — | `--ov-cursor` | — |
| **Draw** | Tab | Tab / Esc | inner ring 2 px `--accent` | `DRAW` (filled `--accent`, `--text-inverse`) with a 4 px dot pulsing opacity 1↔.4 over 1060 ms (static under reduced motion) |
| **Text** | F4 / Text tool click | F4 / Esc / click outside (ZZT preset: also Enter) | 2 px caret at the cell bottom, blinking 530/530 | `TEXT` + swatch of the text colour |
| Selection | drag, Shift+arrows (Modern/KevEdit), Ctrl+Shift+arrows (ZZT), `x`, Ctrl+A | Esc | marching ants | `SEL 12×6` (outlined) |
| **Float** | Ctrl+V, M (Modern) / m (KevEdit), drag inside selection, Alt+arrows | Enter / click outside / tool switch commits; Esc cancels | ants + floated tiles | `FLOAT` (`--warn` outline) |
| Shape anchor | Space with Line or Rectangle (keyboard) | second Space commits / Esc | 3×3 px anchor dot + live preview | `LINE` / `RECT` |
| Placement prompt | §10.4 | Enter through fields / Esc | — | `PLACING Lion` |

Chips are 18 h pills, 11/700 uppercase, shown in the StatusBar and under the ToolRail.

### 4.5 Keyboard cursor movement

Arrows / numpad 8/4/6/2 move one cell, clamped to 1..60 × 1..25; auto-repeat honoured. Home/End → x = 1 / 60; Ctrl+Home / Ctrl+End → (1,1) / (60,25). In Draw mode every cell entered is plotted with the brush (ZZT semantics, §7.0). Setting "ZZT cursor" replaces the box with ┼ (#197) in `$0F` blinking at 267/267.

### 4.6 Mouse model (any tool)

| Input | Action |
|---|---|
| LMB | Active tool |
| Shift+LMB (Pencil, Eraser) | Straight line from the last placed cell |
| Shift+LMB / Alt+LMB (Select) | Add / subtract |
| **Alt+LMB** (paint tools) | Temporary eyedropper (tile + stat template); returns to the tool |
| Alt+Shift+LMB | Pick colour only |
| **Ctrl+LMB** | Move cursor there and inspect; never applies the tool |
| Double-click (Select or Eyedropper) on Object/Scroll | Open its code |
| Ctrl+double-click (any tool) on Object/Scroll | Open its code |
| **RMB** | Context menu (default) · Erase · Pick tile (zedit2), per Settings. With Erase/Pick set, Shift+RMB opens the context menu |
| MMB drag · Space+drag (mouse modality) | Pan |
| Wheel · Shift+wheel · Ctrl+wheel / pinch | Pan vertical · pan horizontal · zoom one step anchored at the pointer cell (accumulate |deltaY| ≥ 60 per step, 150 ms cooldown) |
| Drag an element row from the palette onto the canvas | Places it at the drop cell (sets the brush too) |

### 4.7 Canvas context menu (220 w, 28 h rows, shortcuts right-aligned)

Inspect (Ctrl+click) · Edit code… (Ctrl+E; objects/scrolls) · Go to destination (passages) · Follow exit (edge cells) · Pick up as brush (Alt+click) · Copy tile · Select similar · Select in Stats · Find references to @name (objects) · Move player here · Play from here (Alt+Enter) · Delete (Del). With a selection under the pointer: Cut, Copy, Paste, Paste in place, Delete, Fill with brush (F), Recolour with brush colour, Duplicate (Ctrl+D) are added at the top.

---

## 5. Board view

### 5.1 Rendering rules (core `render/`; `02 §10–16, §21`)

- Editor-mode element definitions by default: Invisible wall drawn as ░ (#176) in its colour; darkness off; DrawProcs at **tick 0** (spinning gun ↑, CW conveyor │, CCW conveyor `\`, transporter first frame, star │).
- Empty is always a space with attribute `$0F` (its stored colour is not drawn).
- Text elements 47–53: glyph = the colour byte; attribute from the element.
- Line wall (31) joins are recomputed for the 4 neighbours of every changed cell.
- Attribute bit 7 = **blink**: glyph visible 267 ms, hidden 267 ms (hard steps). Backgrounds are 0–7.
- **Rendering never mutates the document** (Star/Scroll colour cycling, player colour reset stay preview-only).
- Invalid content (element > 53, stat element without a stat, stacked stats) renders the element's default glyph and the overlay adds the `--ov-invalid` hatch plus "?".
- One shared **BlinkClock** drives the board, brush preview, glyph sprites with blink and the text-window preview; paused when `document.hidden`.
- Redraw strategy: dirty cells + their 4 neighbours; a list of blink cells is redrawn on each phase change (or two prebuilt bitmaps swapped).

### 5.2 Frame label, rulers, exit chips

- **Frame label** 4 px above the board's top-left: `#3 · Dungeon entrance` (12/500 `--text-2`) + badges (10/600 pills, 16 h): `TITLE SCREEN` (board 0, tooltip "Objects here run while ZZT's title menu shows"), `START`, `DARK`, `⏱ 120 s`, `CAN'T SHOOT` (MaxShots 0), `SHOTS 3` (if ≠ 255). Click → RightDock › Board tab. Double-click → inline rename (50-char field with counter; Esc cancels and never clears).
- **Rulers** (on by default at ≥ 2×; `O R`): 16 px strips top and left, `--bg-panel`; 1 px tick per cell; 10 px mono `--text-3` labels at 1, 5, 10 … 60 / 1, 5 … 25 (multiples of 10 only below 2×). The cursor's column/row gets a 2 px `--accent` tick and a `--text-1` label.
- **Exit chips** in a 28 px zone outside each ruler. Pill 20 h, 11/500. N/S centred `↑ 2 · Forest path` (max 240 w, title ellipsis); W/E vertically centred compact `← 5` / `7 →` (tooltip with title).

  | State | Look |
  |---|---|
  | Two-way | `--bg-raised`, `--border-strong` border, `--text-2` |
  | One-way (P-EXIT-2) | `--warn` border + `→` icon; tooltip "Board 5 doesn't lead back · click ⇄ to make two-way" with an inline ⇄ button |
  | Destination missing (P-EXIT-1) | `--block` border, text `↑ #87 (missing)` |
  | No exit | hidden; hovering within 48 px of that edge shows a ghost dashed `+ Exit` chip that opens the BoardPicker (with "+ New board here") |

  Click a chip → go to that board. Alt+click → edit the exit (BoardPicker). Keyboard: Ctrl+Arrow follows the exit; toward an edge with no exit a ghost chip "No exit north · set it in Board (Shift+I)" shows 1200 ms.
- **Blocked edge entries** (`O X`, on by default when the board has exits): 2 px `--warn` ticks outside the edge at entry cells a player would bounce from (P-EXIT-3).

### 5.3 Overlays (Overlays ▾ popover 300 w with switches and one-line descriptions; View menu; `O` leader)

| `O` + | Overlay | Default | Rendering |
|---|---|---|---|
| `I` | Invisible walls as ░ (editor view). Off = game view (space) | **On** | Renderer def swap |
| `S` | Stat markers | **On** | Top-left triangle in `--accent`, legs `max(3, 2·zoom)` device px, 1 px black edge; pops in (scale 0→1, 160 ms `--ease-spring`) when created. Expert at ≥ 3×: stat index (9 px mono) top-right |
| `U` | Stats under tiles | Off (On in Expert) | Bottom-right triangle in Under's fg colour (`--ov-under` if fg is 0), only when Under ≠ Empty `$00` |
| `E` | Coloured empties | Off | Glyph 250 `·` in the stored attribute at 55% for Empty tiles with colour ∉ {`$00`, `$0F`} |
| `N` | Object names | On at ≥ 2× (hover-only below) | `--ov-label` pill above the tile: `@guard`; overlapping pills collapse to hover-only |
| `P` | Passage destinations | **On** | Pill `→ 4` below the passage; hover expands `→ 4 · Cave`; dashed `--warn` border if no colour-matching passage exists there (P-PASS-4) |
| `H` | **All hidden things** (U, E, N, P, S together) | — | Master toggle (KevEdit Ctrl-O spirit) |
| `M` | Problem markers | **On** | Top-right corner flag, 4×4 device px × max(1, zoom/2): Blocker filled square `--block`; Error/Warning triangle `--error`/`--warn`; Info not shown |
| `D` | Dark preview | Off | ZZT lighting: unlit cells ░ `$07`; Player, Torch, Passage visible |
| `T` | Torch lit (with dark preview) | Off | Lights ellipse dx² + 2dy² < 50 around stat 0 |
| `B` | Blink: **Animate** → Still → Bright backgrounds ("Not how ZZT looks") | Animate (Still under reduced motion) | Still = glyph always shown + 1 device-px dotted `--warn` underline |
| `A` | Animate ticks (preview only) | Off | Cycles tick-animated DrawProcs at 1 tick / 110 ms; never mutates data |
| `G` (also Ctrl+') | Grid | Off | Between-pixel lines at ≥ 2× only (disabled with tooltip at 1×) |
| `R` | Rulers | On at ≥ 2× | §5.2 |
| `X` | Blocked edge entries | On if exits | §5.2 |
| `C` | Crosshair | Off | Hovered row/column tinted `rgba(255,255,255,.06)` |
| `L` | Player start ring | On | 1 px dashed `--accent` ring around stat 0 |

`O` arms the leader: StatusBar shows `O…`; after 250 ms the which-key popup appears (bottom-centre of the canvas, `--bg-raised`, 11 px rows listing every key + label + on/off state). The next key fires and disarms; Esc or any unlisted key disarms.

### 5.4 Hover readout (StatusBar, mono 12, `--text-2` with values `--text-1`)

```
12,7  Lion  [■] $0C Red on black  Stat 14 · Cyc 2 · Int 5  Under Empty $00
```

| Tile | Extra |
|---|---|
| Object | `@guard · 412 B` (effective name) |
| Passage | `→ 4 Cave` |
| Text | `Text white on blue · 'A' (65)` |
| Empty with colour | `Empty · hidden colour $1E` |
| Blinking | colour name ends with `blink` |
| Statless | no stat fields |

Coordinates are 1-based like ZZT. When narrow, fields drop in order: Under → params → cycle. The same string (without hex in Basic) feeds the screen-reader live region (§23).

### 5.5 Hover card (setting, default **on** in Basic, off in Expert)

After the mouse rests 600 ms on a cell (vanishes on any movement): 260 w, radius 8, E2, offset +16/+20 from the pointer, flipped at edges. Contents: glyph at 3×, element name + ID (Expert), colour names with hex, stat #/cycle/named params/Under, code size for objects/scrolls, the first problem (icon + plain title). Everything on it is also available in the StatusBar or Inspector.

### 5.6 Board-switch feedback

Switching boards is instant (no pixel transition). A **board toast** pill top-left of the well (8 px inset): `Board 4 · Crystal cave` (13/600): fade in 120 ms, hold 1200 ms, fade out 300 ms. Frame label and exit chips crossfade 120 ms.

---

## 6. Brush, colour, patterns and slots

### 6.1 Model

- **Brush** = `{ element, colour, stat?: StatTemplate, char? (text only), source }`. `StatTemplate = { cycle, p1, p2, p3, stepX, stepY, code?: ByteString, codeSource?: '#7 @guard' }`. Under, Leader/Follower, DataPos are never carried by a brush.
- **Choice colour** = `{ fg 0–15, bg 0–7, blink }` (ZZT's `cursorColor`, extended). Starts at Yellow on black (`$0E`).
- **ZZT colours** toggle (`D` in Modern/ZZT, `d` in KevEdit; default **on**) decides the colour a newly chosen element gets:

| Element default colour (`02 §2`) | ZZT colours **on** (ZZT 3.2 `EditorLoop` rules) | **off** (exact) |
|---|---|---|
| `$FF` choice-on-black (walls, gem, key, bomb, object, conveyors, slime, gun, pusher, centipedes, transporter, blink wall, patterns) | choice fg (any of 0–15) on black, no blink | fg/bg/blink as chosen |
| `$FE` white-on-choice (Door, Passage) | white on `(fg & 7)` (Blue → `$1F`) | as chosen |
| Fixed (Ammo `$03`, Torch `$06`, Energizer `$05`, Scroll `$0F`, Duplicator `$0F`, Water `$F9` literal, Forest `$20`, Ricochet `$0A`, Bear `$06`, Ruffian `$0D`, Shark `$07`, Lion `$0C`, Tiger `$0B`) | the fixed value (lock icon) | as chosen; brush shows a `custom colour` badge |
| Player `$1F` | locked; Expert can unlock ("ZZT resets the player to white on blue when play starts") | — |
| Text 47–53 | element from the text colour (§6.5); colour byte = the character | same |
| Empty | picker sets the hidden colour ("affects #put/#change matching") | same |

- The colour picker always edits the **current brush colour exactly**. Choosing an element (palette, F-menu, slot) **re-derives** the brush colour from the choice colour with the table above. In ZZT-colours mode, controls the rule ignores dim to 40% with a hover explanation.
- **Eyedropper reversal:** picking a `$FE` tile sets choice fg = `bg | 8` (pick a blue door `$1F`, place a key → blue key). Other tiles copy fg/bg/blink as stored.
- **Hint line** under the picker (12 px `--text-2`), e.g. `Door → $6F white on brown (ZZT rule) · D for exact` or `Lion always uses $0C in ZZT · D to override`.

### 6.2 Brush section (pinned at the bottom of the LeftDock, ≈ 248 h)

```
┌ BRUSH ─────────────────────────────── [ZZT colours D] [⇄ X] ┐
│ [glyph 3× 48×56]  Lion  #41                 $0C              │
│                   Red on black · ZZT colour 🔒               │
│                   Intelligence 5/9 · Cyc 2 ▸  (template)      │
│ FG ▢▢▢▢▢▢▢▢ / ▢▢▢▢▢▢▢▢        (Simple: 7 bright swatches)    │
│ BG ▢▢▢▢▢▢▢▢   [Blink K]  [More colours ▸]                    │
│ PATTERNS 1█ 2▓ 3▒ 4␣ 5╬ │ SLOTS 6 7 8 9 0 …                   │
└──────────────────────────────────────────────────────────────┘
```

- **Preview**: 48×56 well, checkerboard behind Empty, glyph at 3× (24×42), blinking if blink is set.
- Name 15/600; colour line `$0C · Red on black` (12 mono `--text-2`); **template line** (stat elements): named params + cycle; click opens the **Brush template popover** (296 w, title "New Lions use…", same widgets as §10.2). A code-bearing brush shows `Object with code (12 lines) · from #7 @guard [Clear code]` and the option **Share code between copies (bind)**, off by default; the size meter reflects it live.
- Text brushes show a **Character** field (CP437 picker) instead of the template line.

### 6.3 Colour picker

- **Header:** `COLOUR` overline, `$4E` (12 mono), "Yellow on dark red" (12 `--text-2`), buttons Swap (⇄) and Matrix (▦).
- **Simple view** (Basic default): seven 28×28 swatches for colours 9–15, each drawing the brush glyph in that colour on black (or, for doors/passages, white on the dark counterpart with labels "Blue door"). Link "More colours ▸" switches to Full.
- **Full view** (Expert default): FG 2 rows × 8 swatches of 26×22 (24 px pitch), BG 1 row × 8, `[Blink]` chip, recent colours row of 8 (14×14). Selected FG: 2 px white inner + 1 px black outer ring + "F" tag; selected BG "B" tag. Tooltip "12 · Red (OOP: RED)".
- **Colour matrix popover** (▦, `Shift+K` Modern, `k` KevEdit): 16 columns (fg) × 8 rows (bg) of 24×28 cells each drawing the brush glyph (▒ if Empty) in that combination; fg header, bg labels, blink toggle on top. Arrows move, Enter applies, Esc closes. Anchored 12 px from the keyboard cursor (keyboard) or below the swatch (mouse).
- **Swap** (Modern `X`, KevEdit `r`): new fg = old bg; new bg = old fg & 7; if old fg ≥ 8 → toast "Backgrounds can only use the 8 dark colours."
- **Keys** (Modern): `C` next fg (0–15, wraps), `Shift+C` next bg, `K` blink, `X` swap, `D` ZZT colours, `Shift+K` matrix. ZZT preset: `C` cycles 9–15 only (ZZT formula). KevEdit: `c`, `C`, `v`, `r`, `d`, `k`.
- Key colours: foreground 0/8 on a Key shows a warning (E-KEY-1, black key).

### 6.4 Patterns and slots

- **Patterns 1–5** (always present, element-only, drawn in the derived colour): Solid █, Normal ▓, Breakable ▒, Empty (dotted ␣ outline), Line wall ╬. Chips 28×32, glyph at 2×.
- **Slots 6, 7, 8, 9, 0** (and more: 10 recent slots total; the first five shown, the rest in a "▸" flyout): full brushes (tile + stat template + code), most recent first, de-duplicated by content hash. A stat brush shows a 5 px dot bottom-right; a code brush shows `{}`.
- **Auto-push:** every brush change from palette, F-menu, eyedropper, Enter/Insert pick-up pushes into the slots (dedupe moves to front). **Lock** (pin icon on hover; KevEdit `/`) freezes the slots: dashed outlines, `--warn` lock icon. **Acquire** (Modern `A`, KevEdit `a`) pushes the tile under the cursor even when locked.
- **Keys:** Modern: `P`/`Shift+P` step through [patterns 1–5, slots]; digits `1–9,0` select (digits by `event.code`). ZZT preset: `P` cycles 6 entries (5 patterns + the most recent slot, ZZT's "copied tile"); no digits. KevEdit: `p`/`P`, `0–9`, `a`, `/`.
- Selected chip: 2 px `--accent` ring. Selecting a slot sets the brush and highlights the matching palette row.

### 6.5 Text colours

Seven text styles map to elements 47–53: White on blue, green, cyan, red, purple, brown, and White on black. From a choice fg: 9–15 map directly to 47–53; 1–7 map as fg+8; 0 and 8 map to white on black (53).

---

## 7. Tools

### 7.0 Shared placement and erase semantics (core `ops.placeElement` / `eraseTile`; `02 §13.5`, `05 A.1.3`)

1. **The player cell is protected.** No tool overwrites or erases it. The cursor ring shakes (§22) and the HUD says "The player stays — use Move player (F1 Z) to move it." A **Player brush** moves stat 0 (`movePlayer`, F1-Z semantics); dragging moves it continuously, only the release commits.
2. **Replacing a non-player stat** removes it first (`removeStat`: Under restored, later indices shift, links and binds renumbered).
3. A **statless element** writes element + colour.
4. A **stat element** creates a stat from the brush template. On a `PlaceableOnTop` tile (Water, Fake) the stat sits on top: Under = that tile, colour = `(brush & $0F) | (dest & $70)` (blink dropped); HUD adds "on Water". Otherwise the target becomes Empty (colour kept) and that becomes Under.
5. **Erase** (Eraser, Del, Delete selection): remove the non-player stat (Under restored), then the cell becomes Empty **keeping the colour byte** (Setting "Erase leaves: Empty `$00`" writes `$00`). The player cell is skipped.
6. **Stat ceiling (150 + player):**
   - Incremental gestures (Pencil drag, Tab-draw, Space): cells after the 150th stat are refused; each refused cell flashes `--ov-refused` (fade 400 ms); HUD "Stat limit: 150 + player · Why?".
   - Previewable gestures (Line, Rectangle, Fill, Paste): the HUD shows the count during preview (`+18 stats · 37/150`); if over, the preview turns `--block` and release/commit is refused as a whole: "Needs 23 stats; 9 free."
7. Painting an identical tile+template is a no-op and creates no history.
8. **One gesture = one undo step**, labelled ("Draw 34 Solid walls", "Fill 312 tiles (Water)").

### 7.1 Pencil (B / Shift+1)

| Input | Effect |
|---|---|
| Click / drag | Places the brush in every cell crossed; pointer samples joined by Bresenham (4-connected when the brush is Line wall, 8-connected otherwise); each cell at most once per stroke |
| Shift+click | Straight line from the last placed cell |
| Space (keyboard) | Modern/KevEdit: place at cursor. ZZT preset: plot if Empty (or PlaceableOnTop for a stat brush), else erase (ZZT Space rule) |
| Tab | Draw mode: every cursor move places |
| Single click of Object/Scroll/Passage | Triggers the placement prompt per setting (§10.4) |

Options bar: **Affect** `[Tile · Colour only · Element only]` (Colour only rewrites the colour byte, keeps stats; Element only keeps the colour byte unless a fixed colour applies).

### 7.2 Eraser (E / Shift+2)

Click/drag erases (§7.0.5). Options: **Erase leaves** `[Keep colour (ZZT) · Empty $00]` (mirrors the global setting). Over the player cell the cursor is `not-allowed` and the ghost is a 1 px `--block` outline. Keyboard: Del at the cursor.

### 7.3 Straight line (L / Shift+3)

Press-drag-release with a live ghost along the path; Shift snaps to 0/45/90°. Keyboard: Space sets the anchor, arrows preview, Space commits, Esc cancels. Options: `[Auto · 4-connected · 8-connected]` (Auto = 4 for Line wall, 8 otherwise). HUD: `18 tiles · +18 stats · 37/150`. Named "Straight line" so it is never confused with the Line wall element.

### 7.4 Rectangle (R / Shift+4)

Drag corner to corner; `[Outline · Filled]` (R or Shift+4 again toggles; Alt during the drag inverts for that drag). Shift = square in cells. Keyboard two-step as Line. HUD `12 × 5 · 60 tiles · +60 stats`.

### 7.5 Fill (G / Shift+5)

- Click = 4-way flood fill. Modes `[ZZT match · Same element]` (G or Shift+5 again toggles): **ZZT match** = same element and colour byte, except a start on Empty matches Empty of any colour (`EditorFloodFill`); **Same element** ignores colour. Shift+click = fill all matching cells on the board (non-contiguous). No 256-cell queue limit. Never crosses or replaces the player.
- **Hover preview** (setting, default on): after 150 ms still, the region is tinted `--ov-fill-preview` with a boundary outline; HUD `312 tiles`, and for stat brushes `+312 stats — 113 free` in `--block` (click then refuses and the HUD shakes).
- Keyboard: Space with Fill active; Modern `F` (fill at cursor, or fill the selection if one exists); ZZT `X`; KevEdit `f`. **Random fill** (Modern/KevEdit `Shift+F`): each cell of the selection (or flood region) gets a uniformly random brush from slots 6–0 that hold brushes (KevEdit F).

### 7.6 Select (V / Shift+6)

- Drag = rectangle (cell-snapped, `W×H` chip at its bottom-right). Shift+drag adds; Alt+drag subtracts. Options `[Replace · Add · Subtract]`.
- Click without drag = select that cell and inspect it. **Double-click** = flood-select (ZZT match) — or open code if it is an Object/Scroll. **Shift+double-click** = select similar (same element and colour, whole board; KevEdit X).
- When the mask is a single rectangle, 8 handles (8×8 CSS, `--accent` fill, 1 px black border) resize it.
- **Drag inside the selection** lifts it into a float (move). **Alt+drag inside** floats a copy. Dragging the player cell alone moves the player.
- Keyboard: Shift+arrows extend from an anchor (the cursor at the first Shift+arrow) in Modern/KevEdit; Ctrl+Shift+arrows in ZZT. Space with Select: first Space sets an anchor, arrows move, second Space sets the corner. Ctrl+A all; Esc clears.
- Options bar while a selection exists: `[Copy] [Cut] [Delete] [Fill F] [Outline]` and readout `12 × 5 · 60 cells · 4 stats`. **Outline** places the brush on the mask's 4-neighbour boundary cells (KevEdit-style `e` in KevEdit preset).

### 7.7 Eyedropper (I / Shift+7 / hold Alt)

Click picks the tile and its **stat template** (cycle, P1–P3, step, code by value with source note) into the brush and pushes a slot; Alt+Shift+click (or option `[Tile + stat · Colour only]`) picks colour only (with the `$FE` reversal, §6.1). After a pick the tool returns to Pencil (setting "Stay on eyedropper"). Insert picks up at the keyboard cursor in all presets; Enter picks up too in ZZT/KevEdit presets. Cursor: pipette (hotspot bottom-left) with a 24 px loupe of the cell at 3× to its right.

### 7.8 Text (T / Shift+8 / F4)

- Click places the caret; F4 starts text at the keyboard cursor.
- Printable keys write text elements: element from the current text colour (§6.5), colour byte = the CP437 code of the character; caret moves right; stops at column 60 with a 2 px caret bump. Unicode with a CP437 equivalent (é, £, ░) is converted; anything else shakes the caret (4 px, 160 ms) and says "'€' isn't in ZZT's character set".
- **Alt+A** opens the CP437 picker (all 0–255; ZZT's editor allowed 32–127). **Alt+C** cycles the text colour. Options bar: 7 text-colour swatches each showing "A" as rendered, `[Enter: new line · exit]`.
- Enter: Modern/KevEdit new line at the start column; ZZT exits Text mode. Backspace clears the cell to the left (erase semantics) and moves there; Del clears at the caret; arrows move. The player cell is skipped (it flashes a 1 px `--accent` outline 200 ms).
- Ctrl+V of plain text while in Text mode types it line by line.
- One undo step per text session (enter → leave text mode, or 2 s idle).

### 7.9 Hand (H / Shift+9)

Drag pans. Cursor grab/grabbing. Space+drag (mouse modality) and middle-drag pan with any tool.

### 7.10 Element quick place (F1/F2/F3), Enter, Insert

- F1/F2/F3 open the ElementMenuPopover (§9.2). In keyboard modality (or the ZZT preset) the chosen element is **placed at the cursor** and becomes the brush; in mouse modality it only sets the brush.
- **Enter:** inspect the tile at the cursor (Tile tab, focus first field); Object/Scroll opens code. ZZT/KevEdit presets also pick it up into the brush (ZZT "copied tile").
- **Insert:** pick up only.
- **Del/Backspace:** erase at cursor, or delete the selection.

---

## 8. Selection and clipboard

### 8.1 Model

A **Selection** is a 60×25 bitmask (`Uint8Array(1500)`) plus bounds. A **Clip** (core `copyRegion`) holds `w×h`, a mask, per masked cell `{element, colour}`, and every stat whose X/Y falls inside: all semantic fields, Under, code **by value**, original index order, bind relationships (inside/outside the clip, owner signature = board + @name + code hash), Leader/Follower links, and source `{worldId, boardIndex}`. Raw pointer/pad bytes are not carried.

### 8.2 Operations

| Operation | Key | Effect |
|---|---|---|
| Copy | Ctrl+C | Clip of the masked cells. **The player is never copied as stat 0**: its cell is recorded as the player's Under tile |
| Cut | Ctrl+X | Copy, then Delete |
| Delete | Del / Backspace | Erase semantics on every masked cell; player skipped |
| Fill selection | F (Modern) / f (KevEdit) | Brush into every masked cell (atomic budget check) |
| Random fill | Shift+F | §7.5 |
| Outline | context menu / KevEdit `e` | Brush into the mask's 4-neighbour boundary |
| Move | M (Modern) / m (KevEdit) / drag inside / Alt+arrows | Lift into a float. Vacated stat cells reveal their Under; vacated statless cells get the erase rule. **Stat indices are preserved** (tick phase unchanged, S-CYC-4) |
| Duplicate | Ctrl+D / Alt+drag inside | Float of a copy offset +1,+1 |
| Paste | Ctrl+V | Float with its top-left at the keyboard cursor (keyboard modality) or hovered cell (mouse), clamped so ≥ 1 cell is on the board |
| Paste in place | Ctrl+Shift+V | Float at the original coordinates |
| Select all / similar / flood | Ctrl+A / Shift+double-click, KevEdit X / double-click, KevEdit x | §7.6 |
| Find on board | Ctrl+F | Popover (360 w): element, colour, `@name`, code text filters → selects all matches; Enter cycles through them with Locate |

### 8.3 Float

- Rendered at full opacity with ants; HUD pill at its top-right (28 h): `FLOAT 12×6 · 3 stats · 4 cells clipped` + toggles **Skip empty tiles** (`T` in float scope; Empty-with-no-stat clip cells don't overwrite) and **Under: Keep copied / Use destination** (`U` in float scope) + ✓ / ✕.
- Arrows ±1, Shift+arrows ±5 (in float scope arrows move the float, not the cursor), mouse drag moves; Enter / Space / click outside / tool switch commit; Esc cancels (paste discarded, move restored byte-exactly).
- Ctrl+V while floating commits and starts a new float of the same clip at the cursor (stamping).
- Cells outside the board are clipped on commit (counted in the HUD).

### 8.4 What happens to stats, code and binds on paste/commit

| Item | Same board | Other board / world |
|---|---|---|
| Player cell in the target | Never overwritten; that clip cell is skipped (toast gives count) | Same |
| Stat 0 in the clip | Pasted as its Under tile; toast "The player wasn't copied; each board has exactly one. [Move player here]" | Same |
| Stats | Target's non-player stat removed first; new stats **appended** in the clip's original relative order (keeps relative timing) | Same |
| Under | Keep copied (default) or Use destination (float toggle; MoveStat-style colour merge for PlaceableOnTop) | Same |
| Code | Each pasted stat gets its own copy unless bound (below) | Same |
| Bind group entirely inside the clip | A **new** group among the copies; owner = lowest new index | Same |
| Bound member whose owner is outside the clip | Stays bound to the existing owner if it still exists with identical code (valid: owner index < appended index). Toast "3 pasted objects share code with @guard. [Make independent copies]" | Gets its own copy. Toast "3 objects got their own copy of shared code (+1,204 B each)" |
| Leader/Follower | Links with both ends in the clip are remapped; links leaving the clip become −1 | Same |
| Passage P3 | Kept | Kept; if P3 > last board index → P-PASS-2 raised immediately with a "Choose destination" fix |
| @names | Kept; duplicates allowed (L68 STYLE note) | Same |
| DataPos | Kept | Kept |
| **Stat budget** | Commit refused if it would exceed 150: float chip turns `--block` "Needs 12 stats · 4 free" with actions **Paste only tiles without stats** (stat cells left untouched) / Esc | Same |
| **Board bytes** | Meter shows the projected size live; over 20,000 the chip turns red; commit allowed, raising a Blocker | Same |
| Undo | One step: "Paste 12×5 (4 stats)" / "Move 12×5" | Same |

### 8.5 System clipboard

- **Write** (on copy/cut): the internal clipboard (source of truth for this tab) + `localStorage['zgc.clip']` mirror (cross-tab) + system clipboard via the `copy` event's `clipboardData`: `text/html` = `<pre data-zgc-clip="base64(json)">ART</pre>` and `text/plain` = ART (CP437 → Unicode glyph rows joined by `\n`). Where `ClipboardItem.supports('web application/x-zgc-tiles+json')` is true, also write that format.
- **Read** from the `paste` event's `clipboardData` (never `navigator.clipboard.read`, which prompts). Order: `data-zgc-clip` → custom web format → internal/localStorage clip → `text/plain`.
- **Plain text** becomes a **text float**: each character a text tile in the current text colour, newline = next row, cut at 60 × 25, unmappable characters skipped (toast count).

---

## 9. Element palette and F-menus

### 9.1 Elements tab (LeftDock)

- **Search** (h28, placeholder "Search elements  /"; Modern `/` focuses it). Matches display names, ZZT names, OOP kind words (`spinninggun`), and synonyms ("wall" → Solid/Normal/Breakable/Fake/Invisible/Line; "enemy" → creatures; "door", "exit", "teleport" → Door/Passage/Transporter). A non-empty query searches **every category** from any tab (★ included), caption "Results from every category": best matches first, ties prefer the active tab, then catalogue order; results are grouped under the category names (Items, Creatures, Terrain, Text) with one trailing "Not in ZZT's editor" group. No match: "No element matches '<q>'." with `Try: wall · creature · door` chips that set the query.
- **Category tabs** (28 h segmented): `★` · `Items F1` · `Creatures F2` · `Terrain F3` · `Text F4` · `All`. ←/→ switch when the list is focused (list view). The list/grid **view toggle** (icon button "Grid view", pressed state) sits at the end of the search row, beside the search field; the choice lasts for the session. The six category tabs have their row to themselves and wrap onto a second line in a narrow dock or at a larger UI scale, so they are never scrolled or clipped.
- **Rows** 32 h: 20×28 glyph box (black background, element's default glyph in its derived placement colour), 8 px gap, display name (13), `S` badge when it uses a stat (tooltip "Active tile: uses 1 of the board's 150 stat slots"), other badges, ZZT shortcut keycap right-aligned, ☆ on hover (favourite). Selected: `--bg-active` + 2 px `--accent` left bar. Grid view shows the same options as 36×44 tiles in 6 columns (glyph box, shortcut key, corner dots for stat use and badges, small ☆), group headers spanning the row; in grid view ←/→ move between tiles and ↑/↓ move by a row (crossing group boundaries at the same column), and categories switch on the tab strip.
- **Group headers** use ZZT's `CategoryName` strings exactly (`Items:`, `Conveyors:`, `Creatures:`, `Beasts:`, `Centipedes`, `Terrains:`, `Walls:`), `--t-overline`, 24 h. Order inside a category = ascending element ID (ZZT's menus).
- **"Not in ZZT's editor (n)"** collapsed disclosure at the bottom of each category, caption "ZZT's own editor can't place these. Some are tricks; some can crash ZZT."

| Category | Standard (shortcut) | Not in ZZT's editor |
|---|---|---|
| Items | Player Z (moves the player), Ammo A, Torch T, Gem G, Key K, Door D, Scroll S●, Passage P●, Duplicator U●, Bomb B●, Energizer E; *Conveyors:* Clockwise 1●, Counter 2● | Star● `NS`, Bullet● `NS` |
| Creatures | Bear B●, Ruffian R●, Object O●, Slime V●, Shark Y●, Spinning gun G●, Pusher P●; *Beasts:* Lion L●, Tiger T●; *Centipedes* Head H●, Segment S● | — |
| Terrain | *Terrains:* Water W, Forest F; *Walls:* Solid S, Normal N, Breakable B, Boulder O, Slider ↕ 1, Slider ↔ 2, Fake A, Invisible I, Blink wall L●, Transporter T●, Ricochet R | Empty (coloured) `NS`, Line wall `NS` (tooltip "ZZT offers this as pattern 5"), Board edge `Trick` ("acts as an exit inside the board"), Blink ray ═ (33) `NS`, Blink ray ║ (43) `NS`, Unnamed (46) `Trick`; Expert only: Message timer (2) `Unsafe`, Monitor (3) `Unsafe` |
| Text | 7 rows (White on blue … White on black) with an "Aa" sample; choosing one activates the Text tool in that colour; row "Insert character… Alt+A" | — |
| ★ | Favourites (drag to reorder) then Recent (last 12 elements placed) | — |

- Placing an `Unsafe` element requires Expert mode and a confirmation popover showing the element's own note plus "Place anyway?" (e.g. "An engine helper. In the playfield it is an inert invisible wall; only ZZT's own timer at (0,0) does anything. Place anyway?"). Dropping one on the canvas asks the same way (DropConfirmPopover at the drop cell); outside Expert it is refused with a HUD.
- **Interactions:** click = set brush (no placement); double-click = set and place at the keyboard cursor; Enter = set; Shift+Enter = set and place; a shortcut letter while the list is focused jumps to that row in the current tab; `*` toggles favourite; drag onto the canvas places at the drop cell; Player row arms a one-shot "move player" pointer (☻ ghost follows, click moves, Esc cancels).
- **Element card** after 500 ms hover (280 w, right of the row): glyph at 4×, plain description (e.g. Gem: "Collectible. +1 gem, +1 health, +10 score. Bullets destroy it."), "Uses a stat: no", colour rule ("Colour: you choose" / "Always red ($0C)"), "ZZT-OOP name: GEM", "Shortcut: F1 then G", "More in Help" link. Expert adds ID, cycle, P1/P2/P3 prompt names.

### 9.2 F1/F2/F3 ElementMenuPopover (Board scope)

- 240 w, rows 24 h (keycap · glyph · name), header `F2 · Creatures`, footer "More… (opens the palette tab)". Same contents and order as the palette, **standard elements only** (keeps ZZT's letter space clean).
- Anchored 12 px right of the keyboard cursor cell (vertically centred, flipped/clamped) in keyboard modality; next to the palette tabs in mouse modality.
- Next key: a listed letter (case-insensitive) chooses (place at cursor + set brush in keyboard modality/ZZT preset; set brush only in mouse modality) and closes; `Z` in F1 moves the player; F1/F2/F3 switch category in place; arrows + Enter and clicks work; an unlisted key shakes the popover and keeps it open; Esc closes. F4 toggles Text mode (no popover).
- Animation: opacity 0→1 and scale .97→1 from the anchor cell, 120 ms `--ease-out`; close 80 ms.

---

## 10. Inspector (RightDock: Tile · Board · Stats)

### 10.1 Tile tab

**Inspected cell** is set by: keyboard cursor movement (keyboard modality, setting "Inspector follows the keyboard cursor", default on), Ctrl+click, Select-tool click, Enter, single-click placement of a stat element, a Stats-row click, a problem/reference Locate. The pin button locks it until unpinned. An inspected stat follows its stat through every change (reorder, Move, Cut + Paste, board renumbering, undo/redo); when its board is deleted, or a version restore (or undo / redo across one) replaces the world with one that does not hold it, the Tile tab says "No longer in the world" ("The inspected stat went with a deleted board or a version restore. Undo or Redo brings it back."), showing nothing of another board (never the cell of the board that has its number now), and Undo brings the stat back (Redo, when it was an Undo that took it away: the undo of a version restore or of an added board). An inspected cell without a stat of its own to follow (Ctrl+click, a Select-tool click, the cursor-follow or a Locate on a tile, or the player) keeps its board number like the view does; across a version restore (or undo / redo / a jump across one) it stays only when it is on the board shown, also once Undo, Redo or the jump has moved the view to the change's board, and is cleared otherwise (the Tile tab shows its empty state; Ctrl+E then opens nothing of another board). After an automatic change the header background flashes `--accent-subtle` 0→1→0 over 600 ms without moving focus.

Layout (12 px padding, 16 px section gap):

1. **Header** (72 h): glyph at 3× in a 40×64 well; element name (15/600); sub-line mono 12 `--text-2`: `(12, 7) · Stat 14 of 38` (Basic: "Active tile"); badges `NS`, `⛓ Shared ×3`, `🔒 Locked`, `⊘ Off-board`, `⧉ Stacked (#7 · #12)` (chips switch between stacked stats, plus WARN banner); buttons Locate (crosshair), Help `?`, Pin, ⋯ (Pick up as brush, Copy, Select in Stats, Find references, Move up/down in stat order (Expert; tooltip "Order sets tick phase"), Delete stat).
2. **Problem strip** (if any): 28 h rows: icon, plain message, `[Fix]`.
3. **Behaviour** — element parameters in plain language (§10.2).
4. **Appearance** — colour field (20×20 swatch + `$0C` + name; opens a compact picker/matrix); Object character; Text tiles: Character + Text colour select.
5. **Program** (Object, Scroll): effective @name (`@my door` → shows `MY` with an O-NAME warning), first 6 lines in Web437 at 13 px read-only, `37 lines · 1,204 B · 2 warnings` (the program's blockers, errors and warnings: its lint findings plus the validator's findings about its code, ignored ones left out like every other count, tidy-ups and notes not counted; a bound member shows its group's program), `[Edit program  Ctrl+E]` (primary) and `[Templates ▾]` (Objects only; the §11.10 templates): fills an empty program or replaces a non-empty one ("Replaces the current program"), as one undoable change with an Undo toast, then opens the program in the Code panel; disabled on read-only boards.
6. **Speed (cycle)**: stepper 0–32767 + presets menu `Very fast 1 · Fast 2 · Normal 3 · Slow 6 · Very slow 12 · Default (n)`. Helper "Acts once every 3 ticks (≈ 0.33 s at normal speed). 1 is fastest." 0 → warning "Never acts" (S-CYC-1); Transporter 0 → Blocker (S-CYC-3); Player locked at 1 (WARN if ≠ 1, BLOCK at 0).
7. **Floor underneath (Under)**: mini tile + name + `$00`, `[Change…]` popover (Basic: Empty, Water, Fake; Expert: any statless element + colour). Caption "Shown when this tile moves away or is removed." Rules S-UNDER-1/2/3 inline.
8. **Advanced** (collapsed in Basic, open in Expert; open state remembered): two-column raw grid — X, Y (editing moves the stat), StepX, StepY, Cycle, P1, P2, P3 (0–255), Follower, Leader (−1 or index + "Go"), Under element, Under colour, DataPos (0 / −1 "starts halted" / n), Code ("Owns 341 B" / "Shares code with #4 @guard" + Go), raw pad/pointer bytes read-only hex "kept for byte-exact re-save". Numbers accept dec or `$hex`. Each failing field shows its rule chip (Expert) and a caption in its severity colour. **Bind field**: `[Unbind (copy code)]`, `Bind to…` (picker of objects with code) — creates linked clones that store code once.

**Statless tile:** header "No settings" + Element dropdown (changes the element in place, keeps colour; choosing a stat element adds its default stat) + colour + one-line description. **Stat element missing its stat:** BLOCK banner "This Lion has no data. Touching it would corrupt ZZT's memory. [Add default stat]". **Multi-cell selection:** "12 × 5 · 60 cells · 4 stats (3 Lion, 1 Object)" + `[Fill with brush] [Recolour…] [Delete] [Copy]`; when all stats share an element, shared params are editable (mixed values show "—"). **Empty state:** ☻ at 4× + "Ctrl+click a tile, or press Enter at the cursor, to inspect it. Tiles you place appear here automatically."

### 10.2 Parameter widgets and per-element editors

| Widget | Spec |
|---|---|
| **ParamSlider** | 9 segments (18×16, 2 px gaps, 178 w) storing **0–8** and labelled ZZT's **1–9**; value "5 / 9" right; raw caption "P1 = 4" (Expert). End labels from the prompt suffix (`;SF` Slow…Fast, `;FS` Fast…Slow) else 1…9. Keys: ←/→ ±1, **digits 1–9 set value = digit−1** (ZZT), Home/End = 0/8. Out-of-range stored values (e.g. 12) show hatched segments, "Custom: 12", a number field and a warning chip with the 04 §5.13 explanation (e.g. "Bear sensitivity ≥ 9: never moves") |
| **DirectionPad** | 3×3 of 28×28 buttons (↑ ← → ↓); centre "Idle" only where meaningful (Object walk); selected `--accent-fill`; arrow keys choose; meaning label ("Pushes north") |
| **CharPicker** | Field: glyph 2× + "Char 2 · ☻ · $02". Popover 376 w: 16×16 grid of 20×28 cells (glyph 2× in `$0F`), header shows hovered glyph at 4× with dec/hex, recent 16. Arrows (↑/↓ = ±16), typing a character jumps, typing 3 digits within 800 ms jumps by code, Enter picks, Esc cancels. In code contexts 0, 10, 13 are disabled with a tooltip |
| **BoardPicker** | Combobox h28; popover 360 w: search, rows 40 h (48×35 thumbnail, `3 · Dungeon entrance`, badges START/TITLE/DARK); top row "None" (exits) or `0 · Title screen ⚠` (passages, P-PASS-3); footer `+ New board…` (creates and selects). Typing digits matches indices first. **Esc cancels and never clears** |
| **BulletType** | Segmented `[Bullets │ Stars]` (P2 bit 7) |
| **BindBanner** | 36 h `--warn-bg`: "Shares code with @guard and 2 others — edits change all 3. [Make independent copy]" |

| Element | Controls (plain label → storage) | Notes |
|---|---|---|
| Player (4) | Position (read-only) + `[Move player… (F1 Z)]`; Speed locked at 1 | S-PLR rules |
| Scroll (10) | `[Edit text]` (code panel, scroll mode), `[Preview window]` | "Scrolls change colour in play and vanish after reading." |
| Passage (11) | **Leads to** BoardPicker → P3. **Arrival:** "Player arrives at the purple passage at (54, 20) on board 4" (column-major, last match) with Locate, or "No matching passage — the player appears at board 4's player position. [Add matching passage]" (P-PASS-4). `[Go to destination]` | P3 > last board → P-PASS-2 |
| Duplicator (12) | **Copies from** DirectionPad (Step) with caption "Copies the tile to the north and places the copy to the south"; **Speed** slider Slow…Fast (P2) | P2 ≥ 9 Blocker (Expert-overridable) |
| Bomb (13) | — ; Advanced: Fuse (P1) | P1 ≠ 0 warns "starts lit" |
| Conveyors (16, 17) | — (Speed only) | |
| Star (15, NS) | Direction (Step), Lifetime (P2) | P2 = 0 WARN |
| Bullet (18, NS) | Source `[Player │ Enemy]` (P1), Direction (Step) | |
| Blink wall (29) | **Start delay** (P1 slider), **Period** (P2 slider), **Fires** DirectionPad (Step). Inspecting previews the ray on the overlay (dashed `--accent` cells), following ELEMENTS.PAS `ElementBlinkWallTick`. The ray covers Empty cells. The wall's own current ray also counts as Empty: the unbroken run of rays in its colour and orientation (═ east–west, ║ north–south) that starts next to the wall. Any other ray tile stops it. A destructible tile other than the player is destroyed (a statless tile becomes Empty; a stat is removed and leaves its Under), and the ray continues if that leaves Empty. The player is hurt (−10 health). If it survives on a board with **Return to entrance when hurt** (Re-enter when zapped), it jumps back to where it entered the board, its cell is emptied and the ray continues. Otherwise it is pushed sideways if it can be: an east–west ray tries north, then south. A north–south ray moves it east when the east *or* the west cell is Empty (a ZZT quirk: it lands on the east tile even when only the west one is Empty). The ray then continues if the player's old cell is left Empty. A boxed-in player loses all its health and stops the ray. The board edge or any other tile stops it | |
| Transporter (30) | **Direction** (no idle) | Cycle ≥ 1 (S-CYC-3) |
| Bear (34) | **Sensitivity** (P1): "Moves toward you when you're within (9 − setting) rows or columns." | default P1 = 8 |
| Ruffian (35) | **Intelligence** (P1), **Resting time** (P2) | |
| Object (36) | **Character** CharPicker (P1); **Program**; **Locked at start** switch (P2 ≠ 0; warns "won't respond to touch or messages"); Advanced: Walk direction (Step, idle allowed); Speed default 3 | default P1 = 1 |
| Slime (37) | **Spread speed** (P2, Fast…Slow) | |
| Shark (38), Lion (41) | **Intelligence** (P1): "Higher = chases you more." | |
| Spinning gun (39), Tiger (42) | **Intelligence** (P1), **Firing rate** (P2 bits 0–6), **Fires** BulletType (P2 bit 7) | |
| Pusher (40) | **Pushes** DirectionPad (Step) | Step 0 WARN |
| Centipede head (44) | **Intelligence** (P1), **Deviance** (P2: "Higher = more random turns"); Advanced: Leader/Follower + "Normalize links" fix (S-CENT-5) | |
| Centipede segment (45) | — ; Advanced: Leader/Follower; info "Becomes a head if no head reaches it" (S-CENT-6) | |

**New-placement defaults** are ZZT's `EditorStatSettings` (P1 = 4, P2 = 4, Step north; Object P1 = 1; Bear P1 = 8; `02 §13.2`). The last values used per element become that element's brush template (ZZT behaviour), persisted per world in editor metadata (IndexedDB, never in the .ZZT). "Reset to ZZT defaults" link in the Brush template popover.

### 10.3 Board tab

| Field | Control | Rules / copy |
|---|---|---|
| Title | Input, counter `23 / 50`; `--warn` above 42 ("ZZT's editor allowed 34; long titles are cut in some lists"); hard cap 50 | Empty → WARN; caption "Only editors show this; players never see board titles." |
| Player can shoot | Switch (MaxShots > 0) + **Bullets on screen at once** stepper 1–255 ("255 (no limit)") | Expert shows raw MaxShots 0–255 |
| Dark room | Switch + eye button (toggles `O D`) | Caption "Players need a torch. Only the player, torches and passages show in the dark." WARN on board 0 |
| Return to entrance when hurt | Switch (Re-enter when zapped) | Caption "When hurt, the player jumps back to where they entered this board." |
| Time limit | Stepper 0–32767 s + `mm:ss`; "0 = none" | When > 0: "At 10 s left ZZT warns. At 0 the player loses 10 health and the timer restarts." |
| **Exits** | **ExitCompass** 288×216: centre = this board's 120×50 thumbnail; N/S/W/E BoardPicker buttons (120×28) with status glyph ⇄ two-way (`--text-2`), → one-way (`--warn`) + "Make two-way", ✕ missing (`--block`). Under an empty side: **"+ New board to the east"** (creates a ZZT default board linked both ways) with checkbox **"Open a doorway in both border walls"** (default on in Basic): clears 3 cells (rows 12–14 for E/W, columns 29–31 for N/S) on both boards' shared edges. | Choosing a destination asks inline "Also set board 4's West exit to here? [Yes] [One-way]" (Yes default, remembered). If the destination's opposite exit already leads elsewhere: confirm "Board 7's south exit leads to 2 · Lake. Replace with 3?". Footer `[Make all exits two-way]` |
| Message (imported only) | Read-only text + `[Clear]` | B-INFO-6 tidy-up |
| Player start | Read-only `(30, 12)` + Locate | |
| Size | Bytes and Stats meters + "Breakdown" link (§14.2) | |
| Actions | `[Duplicate] [Export .BRD] [Import .BRD…] [Clear board…] [Delete board…]` | §13.2 |

### 10.4 Placement prompts (Setting: Never / **Essentials** / Always (ZZT))

- **Essentials:** single-click (not drag) placement of a **Passage** opens the **Passage destination popover** anchored to the tile (title "Where does this passage lead?", BoardPicker, checkbox **"Add a matching passage there"** — default on in Basic, off in Expert — placing the same colour at the same coordinates on the destination or the nearest Empty cell; toast "Added a matching passage on board 4 at (30, 12). [Go there]"). Esc keeps the passage with P3 = 0 (warns P-PASS-3). Placing an **Object** focuses the Tile tab with a HUD hint "Enter to write its program" (Setting "Open code after placing an object or scroll", default off; ZZT preset on). Placing a **Scroll** behaves the same.
- **Always (ZZT):** after placing any stat element from an F-menu or palette, the Tile tab shows a 36 h `--accent-subtle` banner "**Placing Lion** — Enter: next · Esc: cancel placement". Fields are visited in ZZT's order P1 → code → P2 → bullet type → direction → board; the current field has a 2 px `--accent` left border; Enter moves on; after the last field focus returns to the board and the banner collapses (160 ms). **Esc at any step removes the placed stat and adds no history** (ZZT); a passage with no destination chosen is removed (ZZT).
- **Never:** no prompts; defaults/templates apply silently.

### 10.5 Stats tab

- **Header:** meter `37 / 150 active tiles (+ player)`, filter field (accepts `lion`, `@guard`, `cyc:0`, `code>1000`, `x:12`), element filter, switches "Only with problems", "Show off-board stats".
- **Table** (28 h rows): `#` (36, mono; Basic hides it behind a "Show order" toggle) · glyph (24) · Name (flex: Objects **@guard** with element muted; Passages "Passage → 4"; others element) · `X,Y` (56 mono) · Speed (40) · `P1 P2 P3` (Expert, 3×28) · Code (52, "1.2k") · flags (⛓ ⇢ 🔒 ⧉ ⊘, severity icon).
- Row #0 (player) pinned; message timer at (0,0) greyed "engine stat — dropped on clean export"; off-board stats in an "Off-board" group with a Blocker chip (S-POS-1) and `[Fix]`.
- Header click sorts the **view only** (chip "Sorted view — real order unchanged"); stat order changes only via explicit Move up/down (Expert; Alt+↑/↓; not stat 0).
- Click: select + Locate + inspect. Double-click: open code (objects/scrolls) or focus the first Inspector field. Keys: ↑/↓, Enter (jump), Ctrl+E (code), Del (delete; confirm if it has code), Alt+↑/↓ (Expert reorder), type-ahead filters. The active row is the inspected stat's; while that stat is out of the world (cut, erased, lifted by a Move, its board deleted) no row is active and Enter, Ctrl+E, Del and Alt+↑/↓ do nothing (↑/↓ starts again at the first row).
- **Empty state:** "Only the player so far. Creatures, objects, passages and other active tiles appear here."

---

## 11. ZZT-OOP code editor (CodeMirror 6)

### 11.1 Code panel (replaces the RightDock column; 560 w, 480–900)

```
┌ CODE ─────────────────────────────────────────────── ⋯ ✕ ┐
│ [#7 @guard ×] [#12 Scroll ×]                              │ 28  buffer chips
│ ☻ @guard · (34,12) · Speed [3] · Char [☻] · 🔒 · ⌖ · 👁 · ? │ 44  header
│ ⚠ Shared by 3 objects — edits apply to all [Unbind this one] │ 32 bind banner (conditional)
│  1 ▸│@guard                                    ┊42      │50│ Outline 160 (toggle)
│  2  │#end                                      ┊        │  │
│  3 ▶│:touch                                    ┊        │  │
├─────────────────────────────────────────────────────────────┤
│ Problems in this program (2)                    ▾        120 │ collapsible
├─────────────────────────────────────────────────────────────┤
│ Text window preview (Alt+V)                        400×252  │ collapsible
├─────────────────────────────────────────────────────────────┤
│ Ln 14, Col 31 · line 31/42 · 37 lines · 1,204 B · Board 14,302 / 20,000 B · CR ✓ │ 24
└─────────────────────────────────────────────────────────────┘
```

- **Open:** Ctrl+E (inspected object/scroll), Enter on an object/scroll, double-click, Inspector button, Stats Ctrl+E, a reference row. Opening another program adds a buffer chip (max 8; LRU closes, parked chips first); members of one bind group share one chip, which moves to the member last opened or followed (so the header and "Unbind this one" act on that object). Alt+PgUp/PgDn switch buffers; Alt+W closes the buffer; Ctrl+E or ✕ closes the panel. "Follow selection" pin (default off): Ctrl+click on another object retargets the current buffer.
- **A chip follows its program** wherever it goes (stat reorder, Move, Cut + Paste on another board, board insert/delete/move/title swap, a bind group's code passing to another member, undo/redo). While the program is not in the world (erased, cut, lifted by a Move, its board deleted) the chip is **parked**: greyed, titled "@name (no longer in the world)"; the editor stays (read-only, with the text it had; the program's last text when it left while its tab was not shown, with another tab shown or the panel closed, also when the program changed meanwhile; never the empty-program starter) under a notice saying how the program comes back (Undo or Redo, placing the move, pasting the cut), and nothing can be typed into it; Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z there are the app's Undo and Redo, and lines ignored in Problems or with "Ignore on this line" keep their ⊘ mark (the ignores wait with the program). When the object is still there but runs another program now (it was bound to another object, or the change that gave it this program was undone) the notice says so instead and offers **[Show its current program]**. It returns with the program without taking keyboard focus (only opening or choosing a tab focuses the editor); ✕ closes it. A tab on an object whose #bind is invalid (no program of its own) follows that object.
- **Maximise** (Alt+M): the panel fills the canvas column; the board shows as a 1× mini-preview pinned top-left of the well, still live.
- **Esc** (with no CM widget open) returns focus to the board; the panel stays open.
- Header: glyph 2×, `@guard` 15/600 (or "Object at (12, 7)"), coordinates mono, inline Speed stepper, Char button, Locked chip (P2 ≠ 0), Locate, Preview toggle, Help.

### 11.2 Surface and text model

- `--bg-code`, font Web437 16/20 (Setting "Code font: DOS VGA 8×16 / Modern (JetBrains Mono 14/20 with Web437 fallback)").
- Gutter: line numbers 11 px Inter `--text-3` (32 w, 1-based) + 14 px marker column (lint icons, ▶ on `#play` lines, ▸ on label lines, `≡` on `$` lines).
- **Guides:** after column 42 a 1 px dashed `rgba(245,184,61,.5)` line (tooltip "Text windows show 42 characters cleanly"); after column 50 a solid `rgba(255,92,108,.6)` line ("Lines are cut at 50"). Text-line characters 43–50 get `rgba(245,184,61,.14)` background; 51+ get `rgba(255,92,108,.18)` + strikethrough. Hyperlink text measures from after `;` (amber at 37). A plain line that the linter finds is always the only line of its turn goes to the message bar, which shows all 50 characters, so it gets no amber background (core `messageBarLineNumbers`, the same test as L80). **No typing cap** (unlike ZZT's 42).
- Active line `#171A21`; selection `rgba(155,140,255,.28)`; caret 2 px `#E8EAF0`.
- **Bytes model:** code is a CP437 `ByteString`; the editor shows Unicode with 0x01–0x1F and 0x7F as their glyphs (☺ ☻ ♥ … ⌂). Lines separate on CR; saved with CR only plus trailing CR (O-CODE-1/2 tidy-ups; StatusBar `CR ✓`). Existing LF and NUL bytes appear as atomic red chips `␊` (L01) and `␀` (L02) that keep the exact bytes until fixed; typing/pasting LF or NUL is converted (toast). Tab shows as `→` (L05).

### 11.3 Syntax highlighting (tokenisation mirrors `03 §18.1`; every colour ≥ 4.5:1 on `#101217`)

| Token | Style |
|---|---|
| `@name` (line 1) | `#FFD580` 600; on other lines `#6B7385` + L10 |
| `:label` | `#7EE7C1` 600; built-in event labels (touch shot bombed thud energize) also get an "event" gutter dot |
| `'comment` | `#8A91A1` italic; a zapped label targeted by `#restore` also gets a dotted `#7EE7C1` underline at 40% and a 9 px "zapped" tag |
| `#command` | `#B4A6FF` |
| send target / label reference / `target:` prefix | `#5FE0C8` / `#FFD580` |
| `/dir` `?dir`, directions, modifiers | `#6CB6FF` (`/` `?` at 600) |
| kinds | `#A6E37A` |
| colour words | `--text-1` with an inline 8×8 EGA swatch before the word |
| counters | `#F7C873` |
| flags | `#FF9ECF` |
| numbers | `#F78C6C` |
| `$centred` | `#FFFFFF` 600 |
| `!label;text` | label `#5FE0C8` underlined, `;` muted, text default |
| `#play` string | notes `#A6E37A`, durations `#6CB6FF`, octave ± `#F78C6C`, drums `#FF9ECF`, rests `#6B7385` |
| plain text (what players read) | `#E8EAF0` |

### 11.4 Autocomplete (Ctrl+Space; auto after `#`, `/`, `?`, `!`, `:` after a name, and in command argument positions by grammar)

- Vocabularies (`03 §18.2`): commands + `then`, directions with modifiers, conditions + world flags, colours, kinds, counters, targets (`all others self` + @names on the board), labels (own; target's after `name:`; built-in events; `restart`), `#play` palette.
- Popup 280 w, ≤ 8 rows × 24 h: kind icon, word in code font, right detail in 11 px `--text-3` (e.g. `command · ends turn`), 2-line description footer from Help. Labels/targets show a reference count. Hyperlink targets insert **upper-case** (L82). Tab/Enter accept.
- **Hover docs** (320 w card): grammar (`#put <dir> <kind>`), one-line meaning, "Ends turn: no", quirk notes. **F1** opens Help at that command (LANGREF).

### 11.5 Live lint (worker; `03 §16`; 250 ms after typing)

- Squiggles: ERROR 2 px wavy `--error`; WARNING wavy `--warn`; STYLE 1 px dotted `--style` (STYLE shown in code always; in Problems only in Expert). Gutter icons same shapes/colours.
- Hover card (360 w): plain title ("`#opne` isn't a command or a label here"), **What ZZT does** ("stops this object with ERR: Bad command OPNE"), rule chip (Expert), quick fixes, "Why?" → Help › Engine rules.
- **Quick fixes (Ctrl+.)**: convert LF → CR (L01), strip NUL (L02), upper-case hyperlink target (L82), "Did you mean ALLIGNED (ZZT's spelling)?" (L46), change to a near label (edit distance ≤ 2), create missing label stub (L30), add `#end` before label, **Ignore on this line** (WARNING/STYLE only; stored in editor metadata keyed by the program's identity + rule + line hash, never in program bytes, so it follows the program through moves, stat reorders, other boards and bind groups and never attaches to another program; faint ⊘ in the gutter).
- **Ctrl+. on a ⊘ line** offers **Stop ignoring on this line** (also when there is no other quick fix), for lines ignored in the Code panel or in Problems.
- **Read-only program** (a read-only tab, §15.3, or an opaque board, §19): the text stays focusable and selectable (caret, selection, copy, Find work); typing, deleting, paste, drop and quick fixes are refused with a HUD that says why (the lock text, or "This board could not be read completely, so it cannot be edited.").
- F8/Shift+F8 inside code move between diagnostics. "Problems in this program" strip (collapsible, 24 h rows) lists them.

### 11.6 Navigation, outline, references, rename

- **Outline** (toggle in ⋯, 160 w): Name · Events · Labels (with incoming reference counts `×3`) · Zapped (struck through) · Sends out (`DOOR:OPEN`) · Flags (set/clear/if). Click jumps; the label containing the caret is highlighted. **Alt+L** opens a label quick-pick.
- **Go to label/definition:** Ctrl+click or **Alt+G** (jumps into another object's code for `target:label`).
- **Find all references (Shift+F12)** on a label, send, @name or flag → BottomDrawer › References: grouped by object (and board, for flags, which are world-scoped), rows `@guard · line 14 · #send door:open` with the match highlighted; scope toggle `This board | World`. Click opens the code at that line (highlight 1200 ms) and pulses the object on the canvas. `← Back` returns.
- **Rename (F2)** on a label or @name: dialog with a diff preview "Change 6 occurrences in 3 objects", one undo step.
- **Find/replace:** Ctrl+F opens CM6's search panel (replace included). Find in world: Ctrl+Shift+F → BottomDrawer › Find.

### 11.7 Counters vs limits

Status line `Ln 14, Col 31 · line 31/42 · 37 lines · 1,204 B · Board 14,302 / 20,000 B`. "line N/42" turns `--warn` above 42 and `--block` above 50 (`/37` on hyperlink lines). The board figure uses meter colours. Bytes are counted bind-aware (shared code counted once).

### 11.8 `#play` preview

- ▶ widget (16×16) in the gutter of every `#play` line. **Alt+P** plays the line at the caret, or all consecutive `#play` lines up to the next turn-ending command (queue semantics: notes beyond 127 dropped, chip L103 with struck-through preview).
- WebAudio square wave, ZZT frequency table, 1 tick ≈ 55 ms, duration 0 = 256 ticks (L100 warning), drums from the 1 ms-entry tables (`03 §14`). Volume from settings (default 20%). Starts only after a user gesture.
- While playing the current note token gets `--accent-subtle`; ▶ becomes ■; Esc or Alt+P stops.

### 11.9 Text window preview (Alt+V)

Renders the turn containing the caret exactly as ZZT draws it, on canvas with the EGA font at 1×: 50×18 window, title from `@name`, `$1E`/`$1F` colours, `$` lines centred, `!` lines with ► markers. A one-line turn renders as the bottom message bar. Updates 150 ms after the caret moves. Clicking a hyperlink in the preview jumps to its label.

### 11.10 Templates and empty program

Empty program shows ghost text (not inserted) `@Guide / #end / :touch / Hello! Welcome to my world.` with `[Insert starter]` (Tab also accepts) and `[Templates ▾]`: **Talker**, **Door guard** (checks a flag, opens), **Walker** (`/n/e/s/w` loop), **Shop** (hyperlinks + `#take`), **Pusher puzzle trigger**. Every template must lint clean.

### 11.11 Undo integration

While CM has focus, Ctrl+Z/Ctrl+Shift+Z use CM's own history. Every change flows into the store after 300 ms idle (live lint and meters) inside one open transaction labelled "Edit program: @guard", **sealed** on blur, buffer switch, panel close or 2 s idle after blur. A global undo of that entry reverts the whole session and resets CM's state.

---

## 12. World settings (dialog 720×560, left nav 160; Modern Shift+W, KevEdit w, World menu)

1. **General** — **World name / file name**: mono 16, forced uppercase, 1–8 characters from `A–Z 0–9 -` (`_` allowed with WARN), illegal keystrokes rejected with a 1200 ms caption flash "Letters, digits and – only"; live line "Saves as **CASTLE.ZZT**"; helper "ZZT finds worlds by file name, so the world name and the file name are always the same." W-NAME-3 warns on official names (TOWN, DEMO, CAVES, DUNGEONS, CITY, BEST, TOUR). **Starting board** BoardPicker (title screen warns W-HDR-2 "The world starts on the title screen"). **Saving an opened world**: radio `Keep original bytes where unchanged (recommended)` / `Rewrite cleanly`.
2. **Starting inventory** — Health (default 100; ≤ 0 warns "game over at once"), Ammo, Gems, Torches, Score (int16 steppers; negatives warn). **Keys**: 7 toggle tiles 40×40 drawing ♀ in EGA 9–15 with names (Blue…White); on = `--bg-active` + 2 px ring.
3. **Flags** — 10 slot inputs, uppercased, ≤ 20 chars `[A-Z0-9_:]`, no leading digit (O-FLAG-2). Counter `3 / 10 set at start`. Below: "Flags your code uses (12)" with per-flag reference counts (link → References). More than 10 distinct shows a warning card: "ZZT holds 10 flags at once; an 11th silently replaces the 10th." (O-FLAG-1).
4. **Advanced** (Expert) — Lit torch at start (TorchTicks), Energizer at start (both WARN ≠ 0); **Protect from ZZT's built-in editor (SECRET flag)** (uses a flag slot; INFO W-HDR-8); Memory target profile (MS-DOS 6.22 plain 391,650 B default; HIMEM/EMM386; DOSBox; Zeta) with world-size meter; **Allow risky exports** (§14.5).

Footer: `[Cancel] [Save settings]` — one undo step "Edit world settings". Esc = Cancel (confirm if dirty).

---

## 13. Boards and world map

### 13.1 Boards tab (LeftDock)

- **Toolbar:** `[+ Add ▾]` split (Board with walls — ZZT default; Empty board; Duplicate current; Import .BRD…), filter field, compact toggle.
- **Rows** 64 h (compact 28 h): thumbnail 120×50 (2 px per tile, 1 px `--border-subtle`), `3` mono `--text-3` + title (13/500 ellipsis, full title tooltip), meta 11 px `--text-3` `38 stats · 14.3 KB`, badges `START`, `☾`, `⏱60`, `⊘ shots`, problem icon + count; a 2 px size bar across the row bottom (bytes / 20,000, meter colours).
- Board 0 pinned at the top labelled "Title screen" with a divider; not draggable or deletable; its ⋯ menu has "Use another board as title screen…" (confirm explains exits can't target #0).
- Current board: `--bg-active` + 2 px `--accent` left bar. Hover `--bg-hover` shows a 6-dot drag handle and ⋯.
- **Keys:** ↑/↓, Enter open, F2 rename inline, Del delete, Alt+↑/↓ move, Ctrl+D duplicate, Insert add after, Shift+F10 / right-click context menu (Open, Rename, Board settings, Duplicate, Insert after, Set as starting board, Export .BRD, Import .BRD (replace), Find links to this board, Delete…).
- **Drag to reorder:** 2 px `--accent` insertion line, auto-scroll near edges.
- **Footer:** `14 / 101 boards`. Add disabled at 101 (tooltip "ZZT allows 101 boards including the title screen", W-BC-1).
- **Thumbnails:** worker + OffscreenCanvas; per glyph precomputed lit-pixel coverage; thumbnail pixel = fg if coverage ≥ 0.375 else bg; Empty black; dark boards rendered lit; cached per board revision; re-rendered 300–500 ms after idle, never during a stroke.

### 13.2 Board operations (all undoable; core `ops` fixes every reference)

| Operation | Behaviour |
|---|---|
| Add | ZZT `BoardCreate`: yellow `$0E` Normal border, player (30,12) `$1F`, MaxShots 255. Inserted after current, titled "Untitled N" with inline rename focused |
| Duplicate | After the source; **exits cleared** on the copy; passages kept. Toast "Exits on the copy were cleared to avoid one-way links. [Keep them]". The copy's objects are new objects: ignored findings and "Ignore on this line" of the original do not apply to them; when the original has some, a toast offers "[Copy N ignores]" (exact, stat by stat, onto the copy's objects that are still in the world: nothing once the duplicate is undone; not undoable, like Ignore) |
| Reorder | Renumbers passages P3, exits, starting board. Toast "Moved 'Cave' to 5 · updated 3 passages, 2 exits [Undo]" |
| Delete | Dialog 480 w: "Delete board 7 'Lake'? 3 passages and 2 exits lead here. Exits become 'no exit'. Passages: [Clear to 0 · Title ▾ / pick board…]. Later boards move up one; every link is updated. You can undo this." `[Cancel]` (default focus) `[Delete board]` (danger). Snapshot taken first. The ignored findings of the board's tiles go with it; those about its objects and their programs wait (listed under Problems › Ignored as no longer in the world, like after Clear board, Replace with .BRD, erasing and cutting: §14.3), so Undo or restoring a version from before the delete brings them back attached. |
| Import .BRD | Dialog `[Add as new board]` (default) / `[Replace current board]`. Exits reset to 0 (ZZT). Validated immediately; toast "Imported 'Cave'. 2 passages point to boards that don't exist here. [Review]" |
| Export .BRD | Stem = title sanitised to 8 `[A-Z0-9-]`, editable |
| Clear board | Dialog "Clear board 3 'Cave'? Removes every tile and 37 stats. The player returns to (30,12). Title and settings are kept." Checkbox "Also reset board settings (ZZT behaviour)". Default focus Cancel (ZZT defaulted to No). Snapshot first |

### 13.3 Board switcher (BoardNav pill; ZZT `B`, KevEdit `b`, Modern Shift+B focuses the Boards tab)

Popover 520 w anchored under the pill: 36 h search input; rows 40 h (60×25 thumbnail at 1 px/tile, `3 · Cave`, badges). Typing digits matches indices first. Last row `+ Add new board…` (ZZT). Enter opens, Esc closes. **Backquote** (`` ` ``) switches straight to the last-visited board in all presets. PgUp/PgDn previous/next; Ctrl+Arrows follow exits.

### 13.4 World map (Shift+M or `[Board | Map]`)

- **Canvas:** pan (drag empty space, wheel) and zoom 25–200% (thumbnails stay pixelated); background `--bg-well` with a 24 px dot grid `rgba(255,255,255,.04)`; `F` fit.
- **Nodes:** 180×75 thumbnail (3 px/tile) + 20 px label `3 · Dungeon entrance` (12/500), radius 6, 1 px `--border-subtle`; selected 2 px `--accent`; badges START (`--ok`), TITLE (muted), DARK (moon), problem dot + count.
- **Layout:** BFS from the starting board along exits on a grid (pitch 220×120; N = up). Collisions go to the nearest free cell with a bent, dashed `--warn` connector ("non-grid link"). Exit-unreachable components cluster to the right; boards with no exits sit on a bottom shelf "Not linked by exits"; board 0 pinned top-left. Boards unreachable from the start through exits **and** passages are dimmed 50% with an "Unreachable" chip. Dragged positions persist in editor metadata (never in the .ZZT); `[Re-layout]` resets.
- **Edges:** exits as 2 px lines between node edges — two-way `--text-2`, one-way `--warn` with a 6 px arrowhead, dangling `--block` stub. Passages as 1.5 px dashed (5/3) Bézier curves from the passage's scaled position on the source thumbnail to the receiving passage on the destination (column-major, last match), stroked in the passage's background colour brightened (`bg|8`) with a 1 px black casing and arrowhead; no match → dashed red ending in a ⚠ dot at the node centre.
- **Direct manipulation:** hovering a node shows a 16 px `+` handle at each edge midpoint; drag a handle onto another node to create an exit (two-way by default; Alt = one-way; confirm if it would replace an existing exit); drop on empty space to create "New board here" linked both ways (with the doorway option from §10.3).
- **Interaction:** click selects (RightDock shows that board's Board tab); double-click / Enter opens the board (crossfade 180 ms); arrows move selection spatially; `E` then an arrow creates an exit in that direction; Del removes the selected edge (confirm); hover tooltip for nodes (title, stats n/150, bytes, dark, exits) and edges ("Passage (12,5) $1F → 7 Lake · arrives at (40,3)"); right-click = board context menu; Esc returns to Board view.
- **Toggles:** `[Exits] [Passages] [Labels] [Problems]`.
- **Empty state** (one play board): node + "Connect boards with exits (Board tab) or passages to see your world map here. [+ Add board]".

---

## 14. Validation UX

### 14.1 One analyser feeds everything

- `ValidatorWorker` runs core `validateBoard` (150 ms after the last edit to a board), `validateWorld` (500 ms idle) and `lintStat` for every object/scroll on changed boards. It never blocks typing. Diagnostics carry **stable IDs** so lists keep scroll/focus and ignores survive edits: findings about a program (lint, O-*) are keyed by the program's identity + code-line hash, findings about a stat's own record (S-*, P-PASS-*, and E-SPEC / E-ID-2 / B-SIZE-2 when they are about a stat) by the stat's identity, both of which follow the stat or program through moves, reorders and board renumbering; B-SIZE-1 (the board's size) by rule + board; tile, world and player findings by rule + board + x,y (the stat index is part of the ID only for the player).
- The same results drive: Problems drawer, code squiggles, canvas markers (`O M`), board-row and map-node dots, Stats-row icons, Inspector problem strips, meters, ProblemsPill, export gate and playtest pre-flight.
- While stale, the Problems header shows "Checking…" with a 10 px spinner (after 300 ms). Rows diff by ID; no flicker.

| UI level | Icon (shape, never colour alone) | Colour | Source | Effect |
|---|---|---|---|---|
| **Blocker** | filled octagon | `--block` | 04 BLOCK (lint L112 is merged into B-SIZE-1) | Blocks writing .ZZT; soft gate on playtest |
| **Error** | circle with × | `--error` | 03 ERROR lint | Exports fine; ZZT shows `ERR:` or the line can never work |
| **Warning** | triangle | `--warn` | 04 WARN, 03 WARNING | Ignorable per item |
| **Tidy-up** | wrench | `--ok` | 04 AUTO-FIX | Applied silently to new/edited data, clean export and playtest copies; in preserve mode listed with `[Apply]` and `[Apply all tidy-ups (n)]` |
| **Info** | circle-i | `--info` | 04 INFO; 03 STYLE (dotted circle `--style`, Expert only in Problems) | — |

### 14.2 Limit meters (StatusBar right)

Each meter 112 w × 28: `--t-micro` label, 12 px mono value, 3 px bar (radius 2). Bar fill `--text-2` → `--warn` → `--block`; colour change 180 ms; crossing into warn/block: value scales 1→1.12→1 over 240 ms once (and one 3 px shake on reaching full). Click opens the **MeterPopover** (320 w) with all meters and plain-language copy; Board bytes also shows the breakdown `139 base · 3 runs × … · 33 stats × 33 = 1,089 · code 10,238`, the top 5 objects by code size (links), and B-SIZE-2 growth hints. Thresholds editable in Settings.

| Meter | Value | Warn | Full / Blocker | Popover copy |
|---|---|---|---|---|
| BYTES (current board; ZZT's exact greedy RLE, bind-aware) | `14.9k / 20k` | ≥ 19,000 | > 20,000 Blocker | "ZZT keeps each board in a 20,000-byte buffer. Object code uses most of it. Over the limit ZZT corrupts memory, so saving is blocked." |
| STATS (current board, non-player) | `37 / 150` (tooltip "+ player = 151") | ≥ 140 | 150 full (tools refuse); > 150 Blocker (imports only) | "Things that move, shoot or have settings each use a slot. Keep about 10 free: bullets and messages need slots during play." |
| BOARDS | `14 / 101` | ≥ 96 | 101: Add disabled | "Including the title screen." |
| FLAGS (distinct names set anywhere + presets) | `7 / 10` | ≥ 9 | > 10 Warning (O-FLAG-1) | "Flags are the world's yes/no memory. ZZT holds 10 at once." |
| WORLD (popover only) | `142 KB` = 512 + Σ(2 + BoardLen) | > profile heap estimate | > 420 KB strong warning (W-MEM-1) | "Worlds under ~300 KB run on almost any DOS setup." |

At M breakpoint meters show label + value only; below 1366 they collapse into one "Limits" chip showing the worst state.

### 14.3 Problems (BottomDrawer tab; F8 / Shift+F8 next/previous; ProblemsPill click)

- **Toolbar:** scope `[This board | All boards]`; filter chips with counts `Blockers 2 · Errors 5 · Warnings 12 · Tidy-ups 8 · Info 3` (+ Style in Expert); search; `[Apply all tidy-ups]`.
- **Groups:** sticky headers by board ("3 · The Cave (5)"), then severity, then position; "Ignored (3)" collapsed at the end.
- **Row** (32 h): 16 px icon · plain title (13, ≤ 2 lines) · location mono caption (`B3 (12,7) @guard:14`) · rule chip (Expert) · on hover `[Locate] [Fix]` (primary when available) `[Explain] [Ignore]` (warnings/info only).
- **Expanded (chevron / Explain):** 2–4 lines "What happens in ZZT" + how to fix + "Learn more" (Help › Engine rules › rule).
- **Locate** (Enter / click): board/tile problems switch board, move the cursor, inspect, and play the locate flash; code problems open the program at the line; world problems open World settings with the field focused.
- **Ignore** stores the diagnostic ID in editor metadata (per world). On a lint finding, Ignore and Unignore act on all its `#n` siblings (the same rule on identical lines of that program), like the Code panel's line suppressions.
- **Ignored (n)** also lists the lint findings hidden by the Code panel's **Ignore on this line** (§11.5); Unignore there removes those line suppressions. Ignores (of either kind) whose object or program is no longer in the world (erased, cut, cleared, replaced, or its board deleted) wait for that same object or program to come back (Undo or Redo, the first Paste of what was cut while that Cut is not undone, also on another board, a version restore; never another object, even an identical copy: a second Paste of a Cut, or a Paste after undoing it, is a copy) and are listed there too, as "<rule title> (no longer in the world)" with "Last on B3 (12,7) @guard:2" when this session's history still has it (the board's current number and the program line the ignore is about; "Last on a deleted board (Lake) @guard:2", with no Locate, when its board has been deleted since; "No longer in the world · @guard:2", with no Locate, when it was last seen before a version was restored, since the restored version's boards may be numbered differently; just "No longer in the world" when history no longer has it); an **Ignore on this line** key adds " · Ignore on this line", so two ignores of one program can be told apart; while a Move or a pasted Cut floats they are not listed. A Paste that puts none of the cut objects back (they would land on the player, or **Paste only tiles without stats**) does not use up the Cut. Unignore forgets one; the toolbar's **[Forget ignores no longer in the world (n)]** forgets all (not undoable, like Ignore).
- **Read-only tab** (§15.3 Multi-tab): Ignore and Unignore are disabled (lock tooltip) and Del is refused with the lock HUD.
- **Copy samples:** B-SIZE-1 "'Throne room' is too big for ZZT (21,304 of 20,000 bytes)." · P-EXIT-2 "Exit east to 'Cave' is one-way: Cave doesn't lead back. [Make two-way]" · P-PASS-4 "No matching passage on 'Cave'. [Add matching passage]" · P-EXIT-3 "3 entry cells on Cave's west edge are walls: players bounce back. [Open a doorway]" · S-PAIR "A scroll without its data at (12, 7). Touching it would corrupt ZZT's memory. [Give it its data]" · W-HDR-2 "The world starts on the title screen. [Choose starting board]".
- **Empty state:** `--ok` check "No problems. ZZT will load this world."

### 14.4 Edit-time guards (feedback at the cursor)

| Situation | Feedback |
|---|---|
| Stat ceiling | Refused-cell X (400 ms) + HUD "Stat limit: 150 + player · Why?" (§7.0) |
| Overwrite/erase the player | Cursor shake + HUD "The player stays — use Move player (F1 Z)." |
| Over 20,000 bytes after an edit | Meter red + one-time toast "Board 3 is over ZZT's 20,000-byte limit — saving is blocked until it shrinks. [Breakdown]" |
| Passage placed with no destination | Popover or Inspector focuses Destination; WARN marker |
| Board limit | Add disabled with tooltip |
| Illegal character in a name field | Keystroke rejected + caption flash |

### 14.5 Export gate

- **Trigger:** Ctrl+S / Export with ≥ 1 Blocker.
- **Dialog** 560 w, octagon icon, title **"Can't save CASTLE.ZZT yet"**. Body: "2 problems would make ZZT crash or fail to load. Your work is safe — it's autosaved in this browser (3 s ago)." Up to 6 blocker rows (scroll beyond), each with `[Locate] [Fix]`.
- **Buttons:** `[Fix automatically (n)]` (if every blocker has a fix) · `[Show in Problems]` (primary if none fixable) · `[Close]` · `[Export anyway]` — **Expert + "Allow risky exports" only**, and only when every blocker is an expert-overridable rule (S-CNT-3, S-CYC-2, S-ORPHAN-2, S-PAIR creature cases, Duplicator P2 ≥ 9, message timer E-SPEC); danger style; requires the checkbox "I understand ZZT may crash".
- **Clean export** applies tidy-ups silently, then one info toast "Normalised 6 things for ZZT (e.g. CR line endings) [Details]".

---

## 15. Files and persistence

### 15.1 Home (no world open; app mark click)

- Container max-w 1040, centred, 48 px top padding.
- **Recovery banner** (if the last session didn't close cleanly and the autosave is newer than the last file write; `--warn-bg` 56 h): "CASTLE has changes from 14:32 that were never saved to a file. [Restore] [Open last saved file] [Discard]".
- **Hero row:** left column (440 w): "ZZT Game Creator" (`--t-display`), "Build worlds for ZZT, the 1991 classic. Play them in the real ZZT engine, right here." (`--t-body-lg`, `--text-2`), button stack (8 px gaps): **Start the 5-minute tutorial** (primary xl; accent ring on first run), **New world** (secondary xl, Ctrl+Alt+N), **Open a .ZZT file…** (secondary xl, Ctrl+O), link "Open the demo world", then the link "Get the original ZZT worlds" + external-link icon (see below). Disclosure "What is ZZT?" (three sentences, then a short paragraph on the original worlds: "ZZT's original worlds (Town, Caves, Dungeons and Underground City, plus a Tour) are distributed by Epic at no cost, and the Museum of ZZT hosts Epic's complete archive. Download the archive and unzip it, then choose Open a .ZZT file here and pick TOWN.ZZT or any of the others."). Right: a 480×350 crisp canvas rendering a bundled attract board with live blink.
- **Original worlds link:** the original worlds are linked, never bundled: Epic's 1997 licence allows passing them on only as the complete, unaltered archive (noted in Licences / THIRD_PARTY_NOTICES.md). A plain `<a>` styled like "Open the demo world", directly under it in the hero's link stack, with a trailing external-link icon (1em, `aria-hidden`). Target `https://museumofzzt.com/file/view/zzt/` (Museum of ZZT, "ZZT v3.2 (Registered)": the download and its file list), `target="_blank"`, `rel="noopener noreferrer"`. Accessible name (starts with the visible text): "Get the original ZZT worlds from the Museum of ZZT (external site, opens in a new tab)". Copy never calls the worlds "free", "freeware" or "public domain": Epic's licence says the program is not public domain, free software or freeware but is distributed at no cost, and forbids describing it as freeware, public domain software "or the like". Say "at no cost". The download is a .zip; opening or dropping one explains how to unzip it (§15.3).
- **Continue card** (if a world was open last session): 120×50 thumbnail, "Continue **CASTLE** · edited 3 min ago · changes kept in this browser" `[Continue]`.
- **Example game card** (always shown; styled like the Continue card): overline "Example game", title "Inkwell: The Unfinished Map" (`--t-title`), a two-sentence pitch (`--t-body`, `--text-2`, max 62ch), and a button stack on the right: **Play Inkwell** (primary, play icon) opens the bundled `samples/INKWELL.ZZT` and runs Play world from start; **Open Inkwell in the editor** (secondary) only opens it. A failed download shows "Couldn't load the example game" and starts nothing. The world is built from source by `src/examples/inkwell` with the app's own core; its golden test keeps the shipped file byte-identical. Below 720 px the buttons stack under the text.
- **Recent worlds** grid, cards 240 w (4 per row, 16 gap): 240×175 start-board thumbnail, name mono 13/600, "12 boards · edited 3 h ago · saved yesterday", source icon (linked file vs browser-only), ⋯ (Open, Download .ZZT, Remove from list, Delete from this browser — danger, confirm "Deletes the copy stored in this browser. Files on disk are untouched."). Hover border → `--accent` 60% in 120 ms. Arrow keys + Enter.
- Empty recents: CP437 box-drawn frame "No worlds yet. Start with the tutorial; it takes about 5 minutes."
- Footer: credits (Tim Sweeney/Epic MegaGames, the Reconstruction of ZZT, Zeta, VileR/int10h fonts) + "Licences".

### 15.2 New world (dialog 520 w; Ctrl+Alt+N, ZZT `N`, KevEdit `n`)

- **World name** field (§12 rules; autofocused; live "Saves as **CASTLE.ZZT**"; placeholder "e.g. CASTLE").
- **Starting point** radio cards 160×120 with thumbnails: **Title screen + first board** (default; board 1 = ZZT default board, start board 1) · **Starter adventure** (3 linked boards with open doorways, key + door, a lion, a talking object) · **Blank** (Expert; title screen only → ZZT immediately adds board 1).
- Checkbox "Write the world name on the title screen" (default on; Text white on blue, centred on row 8).
- `[Cancel] [Create world]` (disabled until the name has ≥ 1 char). Opens board 1 at Fit with Pencil + Solid wall in Yellow. No confirmation about the current world (it is autosaved; toast "CASTLE is in Recent worlds").

### 15.3 Open and drag-drop

- `showOpenFilePicker` (`.zzt .brd .sav`) with `<input type=file>` fallback. Parsing in a worker; a 2 px indeterminate bar under the TopBar only if > 300 ms.
- **Drop anywhere:** veil `rgba(14,15,19,.88)` + 2 px dashed `--accent` border inset 16 px, radius 12; centred card 360 w: "Drop to open **CASTLE.ZZT**" / "Drop to add **CAVE.BRD** as a new board" / "A zip archive: unzip it first, then open a .ZZT file from it **ZZT.ZIP**" (by extension: only the name is known during a drag) / "Not a ZZT file (.zzt, .brd, .sav)". Fade 120 ms. A .BRD dropped on the canvas asks "Replace this board / Add as new board".
- **Outcomes:** clean → toast "Opened CASTLE.ZZT · 12 boards". With diagnostics → 36 h banner "Opened with 3 problems ZZT may trip on. [Review]". Legacy header → info banner "Older ZZT file layout. Saving converts it to the 3.2 layout." IsSave = 1 or SECRET flag → info banner "This world was protected from ZZT's own editor. You can edit it here; the protection stays unless you remove it in World settings." **.SAV** → dialog "This is a saved game, not a world. It contains a game in progress (player position, bullets in flight, inventory). Open a copy as a world?" `[Open as world]` asks for a name, clears IsSave, offers tidy-ups (S-POS-2, S-CODE-4). **Zip archive** (`.zip`, or a file of any name starting with the zip signature `PK\x03\x04`) → §19 "This is a zip archive", never the generic "isn't a ZZT file". Unreadable → §19.
- **Multi-tab:** BroadcastChannel lock per world. A second tab opens read-only with banner "CASTLE is open in another tab. [Edit here instead]" (taking the lock makes the other tab read-only).

### 15.4 Save, export, naming

- **Ctrl+S** (ZZT `S`, KevEdit `s`): validate → export gate if Blockers (§14.5) → if a writable handle exists and its stem equals the world name, write in place (**preserve** mode for opened files, clean for new worlds; `requestPermission` inside the gesture) → otherwise **Save as**.
- **Save as / Export as (Ctrl+Shift+S):** dialog 480 w: name field, mode `Preserve (untouched bytes stay identical)` / `Clean (canonical; applies tidy-ups)`, destination `Choose location…` (`showSaveFilePicker({suggestedName: NAME + '.ZZT'})`) / `Download`. If the user renames in the OS dialog: a valid 8.3 stem is adopted as the world name (toast "World name changed to DUNGEON to match the file"); an invalid one is not written: dialog "ZZT can't load 'My Castle.zzt'. Names must be 1–8 letters, digits or '-'. [Choose again]".
- **No File System Access (Firefox/Safari):** the primary action reads **Download .ZZT**; first download shows a sticky toast "If your browser saves it as 'CASTLE (1).ZZT', rename it to CASTLE.ZZT. ZZT loads worlds by name." The world chip tracks "since last download".
- **Rename popover** (world chip): same name field; renaming a world that has a file handle asks "Your world is now CAVES2. Save as CAVES2.ZZT (a new file)?".
- **Success:** toast "Saved CASTLE.ZZT · 84 KB (preserve mode, 3 boards rewritten)"; world chip dot scales 1→1.6→1 (400 ms) and morphs to a check for 1600 ms; StatusBar "Saved to file 12:04".
- **Export clean copy…** writes a separate clean file. **Export .BRD / Import .BRD** per §13.2 (ZZT `T`, KevEdit `t`, Modern Shift+T opens a Transfer dialog with Import/Export tabs).

### 15.5 Autosave, snapshots, recovery

- **Autosave** to IndexedDB (worker): 800 ms after each committed transaction, at least every 5 s during continuous editing, and on `visibilitychange: hidden` / `pagehide`. Stores the world (raw bytes kept for preserve mode, and the stats' editor identities, which never reach a .ZZT) + editor metadata (layout, atlas positions, suppressions, ignored IDs, brush templates, favourites, playtest options, cursor per board).
- **Snapshots:** every 5 min of active editing and before destructive ops (delete board, clear board, .BRD replace, import, restore); 20 per world, oldest dropped. **File › Version history** (dialog 720×520): list (time, board count, start-board thumbnail) + preview grid; `[Restore as new world]` `[Restore here]` (undoable) `[Download .ZZT]`.
- **Crash detection:** `sessionStorage` heartbeat + `cleanExit` flag set on `pagehide`; on launch, a stale flag + newer autosave → recovery banner on Home.
- **beforeunload** prompts only while an autosave write is pending (setting: also when unsaved-to-file changes exist, default off).
- **Storage full:** persistent `--block-bg` banner "Browser storage is full — autosave paused. Save a .ZZT now. [Save] [Manage storage]" and the Save action pulses.
- **File handles** persist in IndexedDB; reopening shows a one-click banner "Allow access to CASTLE.ZZT to save in place" (permission needs a gesture).

---

## 16. Undo, history, command palette

### 16.1 Undo/redo

- Every document change goes through `doc.apply(label, fn)` or a transaction (`begin` → `update`* → `commit`); history stores **World snapshots with structural sharing** (`DESIGN.md §1.4`) plus `{label, boardIndex, view: {cursor, selection, zoomScroll}, ts}`.
- **Coalescing:** one pointer gesture or Tab-draw run (ended by Tab or 800 ms idle) = 1 entry; one form field = 1 entry per focus session (edits to the same field within 800 ms merge); text session = 1; code session = 1 (§11.11); each board/world operation = 1.
- Depth 500 entries or ~64 MB estimated (oldest dropped).
- Ctrl+Z; Ctrl+Shift+Z / Ctrl+Y redo (ZZT preset: in code Ctrl+Y deletes a line, so redo there is Ctrl+Shift+Z only).
- **Undo on another board** switches to it instantly, moves the cursor to the affected bounds, flashes them (§22) and says "Undid: Paint 14 tiles" in the StatusBar.
- **History** (BottomDrawer tab; Edit › History): 28 h rows (type icon, label, board badge, relative time), newest first; current position `--bg-active`; redo-able rows at 50%; click jumps; "Clear history" in ⋯ (confirm).

### 16.2 Command palette (Ctrl+K, Ctrl+Shift+P)

- 600 w, top at 15vh, radius 8, E3; 44 h input (15 px); 36 h rows (icon, title, category `--text-3`, keycaps right); ≤ 10 visible; empty input shows 8 recent commands. Enter 150 ms (opacity + translateY −8→0); exit 100 ms.
- Fuzzy across: commands (default `>`), `#` boards, `@` objects (world), `:` labels (board), `!` problems, `?` help topics, `=12,7` go to cell, `/` elements ("Brush: Lion"), settings ("Expert mode", "Keymap: KevEdit").
- **Ctrl+P** opens it in Go-to mode (`#` + `@` + `:`). **Ctrl+G** opens it with `=`, validating 1–60, 1–25.
- Every command comes from the **CommandRegistry**, which also feeds menus, tooltips, the shortcut sheet and Settings › Keyboard.

---

## 17. Playtest

### 17.1 Entry points (Play split button caret menu, Board/World menus, palette)

| Command | Keys | Built by `buildPlaytest` (`05 B.3.5`) |
|---|---|---|
| **Play this board** (main button) | **Ctrl+Enter**, F5, Alt+T | Temp copy `ZGCTEST`: CurrentBoard = this board, IsSave 0 |
| Play world from start | Ctrl+Shift+Enter | Header start board, title screen then auto-P |
| Play from cursor `(12, 7)` (label updates live) | Alt+Enter | As board + `movePlayer` to the cursor (disabled on the player cell; tooltip when it would remove a stat: "The lion at (12, 7) is removed for this test only") |
| Play with… | menu / palette | Setup dialog (§17.4) |

**Pre-flight (non-blocking):** validation runs; Blockers show a 480 w sheet under the Play button "ZZT may crash during this test: Board 3 is over 20,000 bytes." `[Fix first]` (default) `[Play anyway]`. Warnings never interrupt. Cursor-start notes ("The cursor is on a wall — you may not be able to move.") appear as a 3 s chip in the overlay.

### 17.2 Overlay (full window, z 70)

- **Open:** scrim `#050608` 0→.94 over 200 ms; frame scales .98→1 + fades over 220 ms `--ease-out`, starting 80 ms in. A fresh same-origin iframe (`public/playtest/`) is created at t = 0 and posted `{type:'start', worldBytes, cfgBytes, stem:'ZGCTEST', autoP, delayMs, volume, blink}`.
- **Top bar** (44 h, `--bg-panel`): left "PLAYTEST" chip (`--accent-subtle`) + "CASTLE · from 3 Dungeon entrance · (12, 7)"; centre **status chip** (24 h); right `[Restart F5]` `[🔊 ──○── 20%]` `[1× 2× Fit]` `[Cheat sheet]` toggle `[Back to editor  Ctrl+Enter]` (primary).
- **Emulator:** 640×350 at the largest device-integer scale that fits beside the 300 px cheat sheet (1080p → 2× = 1280×700); square corners, 1 px `#000` frame, centred.
- **Boot steps** (status chip, 120 ms stagger, ✓ each): "Building test copy…" → "Starting ZZT…" → "Pressing P in 1.0 s" (1000 ms progress ring) → "Playing · from board 3" (flashes `--ok` once, 400 ms).
- **First run only:** coach chip over the emulator bottom "ZZT starts paused. Press an arrow key to begin (you'll take one step)." — disappears on the first key. If auto-P is off or injection fails: pill "Press P to play" pulsing opacity .6↔1 over 1200 ms (static under reduced motion).
- **Focus veil:** if the emulator canvas loses focus, `rgba(0,0,0,.55)` veil "Click the game to play".
- **Key routing:** the iframe page captures **Ctrl+Enter / Alt+T** (return) and **F5** (restart) in the capture phase and forwards them by `postMessage`; every other key (including Esc) goes to ZZT.
- **Errors:** "ZZT couldn't start: <reason>" `[Retry] [Download test copy (.ZZT)] [Back to editor]`. Assets offline: "Playtest needs the ZZT engine files (≈ 2 MB). Reconnect once; they'll be cached." Audio blocked: chip "Click to enable sound".

### 17.3 Cheat sheet (right, 300 w; collapsed below 1600 px width; toggle button)

- **Keys:** Arrows move · Shift+Arrows shoot · Space shoots the way you last moved · T torch · P pause · B sound · H help · S save game · Esc or Q then Y quits. Rendered as 2-column keycap rows.
- **Debug prompt (press `?`, type, Enter; 11 characters max):** HEALTH +50 · AMMO +5 · KEYS all 7 · TORCHES +3 · GEMS +5 · TIME +30 s · DARK / -DARK · ZAP clears around you · +NAME / -NAME set or clear a flag (text field) · +DEBUG memory readout. Each row has `[Type it]`: injects `?`, the characters and Enter **one key at a time, 100 ms apart** (`05 B.3.2`), with a progress underline. Without injection support (`emu._zzt_key` capability check fails) the button copies the text and a toast says "Press ? in the game, then type HEALTH".
- **Good to know:** "Starting paused: your first move also steps one tile." · "To restart from the title: Esc, Y, then P — or press F5." · "Boards remember changes until the game restarts." · "Edge exits don't pause; passages do." · "Test copy is named ZGCTEST; saved games stay in this session."

### 17.4 Play with… (dialog 480 w)

Start `World start · This board · Cursor (12, 7)` · overrides (blank = world default): Health, Ammo, Gems, Torches, Score, 7 key chips, flags (multi-select of the world's flags + free entry, max 10) · options: Auto-press P after [1000] ms (600–3000), Hide ZZT's built-in editor (CFG `*`, default on), Blink, Volume, Remember these (default on; per world) · caption "Only for this test. Your world isn't changed." · `[Play]` (Enter).

### 17.5 Return

Ctrl+Enter / Alt+T / button: frame fades 1→0 and scales 1→.98 over 140 ms `--ease-in`, scrim fades 160 ms, iframe destroyed (Zeta has no teardown), focus returns to the board with the cursor, selection, zoom and scroll exactly as before (the editor state was never touched). If ZZT wrote `SAVED.SAV`, a toast offers `[Download SAVED.SAV]`. Total time under 250 ms.

---

## 18. Help and onboarding

### 18.1 Help drawer (520 w; Modern Shift+H, ZZT `H`, KevEdit `h`, Help `?` button; Shift+F1 context help)

- Header: 36 h search across all topics; breadcrumb back button.
- Nav column (160 w): Getting started · Editor (Tools, Keyboard map for the current preset) · Elements (Items, Creatures, Terrain, A–Z; from ITEM/CREATURE/TERRAIN.HLP + our Engine facts cards) · ZZT-OOP (Tutorial LANGTUT, Language LANG, Reference LANGREF, Commands A–Z) · Playing ZZT (GAME) · Board info (INFO) · Limits explained · Engine rules (by rule ID) · Glossary · About & licences.
- **HLP rendering** (Reconstruction MIT `.HLP` files): modern view — `$` lines centred headings 15/600, `!label;text` lines as links with ►, `:label;` lines as anchors, CP437 glyphs in Web437; toggle **"View as in ZZT"** renders the authentic blue text window on canvas.
- **Element pages** add an Engine facts card: glyph 3×, behaviour flags, colour rule, stat fields with meanings, OOP kind word, quirks (e.g. "Lion intelligence ≥ 9 always seeks"), related rule IDs.
- **About & licences** renders `THIRD_PARTY_NOTICES.md`. Its links open in a new tab (`target="_blank"`, `rel="noreferrer noopener"`) and are marked like the Home link (§15.1): a trailing external-link icon (1em, `aria-hidden`) and an accessible name that starts with the visible text: "Museum of ZZT (external site, opens in a new tab)" (a link that isn't an http(s) address: "… (opens in a new tab)").
- **Context entry points:** F1 in code (command under the caret), Shift+F1 on the canvas (element at cursor/hover), `?` on an Inspector row or palette card, "Learn more" on a problem.
- **Shortcut sheet** (`?` in Board scope): modal 960×640, three columns of key groups, search, preset switcher at the top; keycaps per §3.7.

### 18.2 Glossary (dotted underline `--text-3`; 280 w card after 400 ms)

Stat / active tile: "Tiles that move, think or remember settings carry a stat. A board holds 150 plus the player." · Speed (cycle): "How often it acts: every N game ticks." · Floor underneath (Under): "What appears when this tile moves or is removed." · Title screen: "Board 0, shown behind ZZT's menu. Its creatures and objects run there." · Flag: "A named yes/no the whole world remembers. Only 10 at once." · Passage: "Teleports to another board's passage of the same colour." · Exit: "Walking off an edge goes to the linked board." · Bind: "Objects sharing one program." · Tick: "One step of game time (about 1/9 s at normal speed)."

### 18.3 First run: Welcome sheet (560 w, modal, shown once)

Title "Make a world for the real ZZT". Three large radio cards:

1. **Take the 5-minute tutorial** (default focus) → creates `MYFIRST` and starts the tour.
2. **I've used ZZT or KevEdit** → pick a preset: two cards with 4-line differences (e.g. "Shift+arrows: draws / selects", "X: flood fill / flood-select", "C: colours 9–15 / all 16") + footnote "Esc never quits. Undo is Ctrl+Z. Press ? for every key." Also sets Placement prompts to Always for ZZT.
3. **Open a .ZZT file.**

Link "Skip — just let me draw" (opens New world).

### 18.4 Tutorial (action-detected; ~5 minutes)

- **Coach card:** bottom-left of the well, 16 px inset, 340 w, radius 8, E3: caption "Step 2 of 6", title 15/600, 1–2 sentence body (`--t-body-lg`), instruction line with keycaps/icons, `[Show me]` `[Skip step]`, 4 px progress bar, minimise to a pill "Tutorial 2/6 ▸", "Skip tutorial" always visible.
- **Spotlight:** non-blocking — target gets a 2 px `--accent` ring + `0 0 0 4px rgba(155,140,255,.35)` glow pulsing .35↔.7 over 1200 ms. Nothing is masked. If the user stalls 20 s, the card border pulses once and `[Show me]` becomes primary; Show me rings each target in sequence 600 ms apart (palette row, keycap hint, canvas region).
- Steps complete when the user **does** the thing (detectors subscribe to committed transactions/playtest/file events). No Next buttons except step 1.

| # | Card | Done when |
|---|---|---|
| 1 | **Meet your board.** "60 × 25 tiles, drawn exactly like ZZT. ☻ is you." `[Next]` | Next |
| 2 | **Draw walls.** "Pick Solid wall (or press F3 then S) and drag on the board. Keyboard fans: Tab, then arrows." | ≥ 8 wall tiles placed |
| 3 | **Treasure behind a door.** "Place a gem, then a key and a door of the same colour." | Gem placed, and a key whose colour fg & 7 = a door's background |
| 4 | **Someone who talks.** "Press F2 then O to place an Object, then Enter to give it words." Code panel offers the ghost starter (Tab accepts). | An object has `:touch` followed by a text line |
| 5 | **Play it!** "Press Ctrl+Enter. Arrow keys move; walk into your character. Ctrl+Enter comes back." | Returned from a playtest that ran ≥ 5 s |
| 6 | **Save it.** "Press Ctrl+S. The file name is the world's name in ZZT — 8 letters max." | Save/download succeeded |
| Bonus | **A second room.** "Board tab → Exits → East → New board. We'll open a doorway." | Two-way exit exists |

- **Step complete:** checkbox scales .6→1.1→1 over 260 ms `--ease-spring`, title gets a left-to-right strikethrough (200 ms), next card slides up 12 px + fades in over 220 ms after 300 ms.
- **Finish:** 16 CP437 particles (♦ ♥ ☺ ♣ in EGA 9–15) burst from the Play button (900 ms, ±120 px, gravity, fade last 300 ms; static badge under reduced motion); card "You made a ZZT world!" with links: ZZT-OOP tutorial, Explore the demo world, Keyboard shortcuts, `[Keep building]`.
- **Empty-board hint** (first 3 sessions, no tutorial running): faint 12 px `--text-3` line under the board: "Pick an element on the left, then click to paint · F1–F3 ZZT menus · Tab draw · Ctrl+Enter play · ? keys" (fades after the first paint, 180 ms).

### 18.5 Contextual tips (once each; Settings "Show tips")

Triggers: first stat element placed (active tiles and the 150 budget) · first passage (same-colour matching; destination) · first dark board (torches) · first meter ≥ 75% · first code error · first existing .ZZT opened (preserve mode in one sentence) · first one-way exit. Card 300 w anchored to the relevant UI, `[Got it]`, in 180 ms `--ease-out` translateY 6→0.

---

## 19. Empty, error and edge states

| Where | State | Copy / visual |
|---|---|---|
| App | No world | Home (§15.1) |
| Canvas | New board, first sessions | Empty-board hint (§18.4) |
| Elements search | No match | "No element matches 'xyz'." + chips "Try: wall · creature · door" |
| Tile tab | Nothing inspected | §10.1 empty state |
| Stats | Player only | §10.5 |
| Problems | None | `--ok` check "No problems. ZZT will load this world." |
| History | Empty | "Nothing to undo yet." |
| References | None | "No references to :OPEN on this board. [Search world]" |
| Find | No match | "Nothing matches on this board." |
| Code | Empty program | Ghost starter + `[Insert starter] [Templates ▾]` |
| World map | One play board | §13.4 |
| Recent worlds | None | §15.1 |
| Flags | None set | 10 ghost slots showing "—" |
| Palette / command palette | No results | "No commands match 'xyz'." |
| Open | Not a world (first int16 < −1, < 512 bytes) | Dialog "This doesn't look like a ZZT world" + disclosure "First bytes FE FF (ZZT 3.2 worlds start with FF FF)". `[Choose another file]` |
| Open | Super ZZT (−2) | "Made for Super ZZT, which this editor doesn't support." |
| Open | Zip archive (`.zip`, or starts with `PK\x03\x04` under any name) | Dialog "This is a zip archive": "ZZT.ZIP is a zip archive. Unzip it first, then open TOWN.ZZT or another .ZZT file from it." Names a world the archive's directory lists (TOWN.ZZT first, else the first .ZZT; "or another .ZZT file" only when it lists several), else a .BRD/.SAV ("…then open CAVE.BRD from it."); "ZZT.ZIP is a zip archive with no ZZT files in it (.ZZT, .BRD or .SAV)." when it lists none; "…then open a .ZZT file from it." when the directory can't be read. Nothing is unpacked. `[Choose another file]` |
| Open | Other extension | "Not a ZZT file": "PHOTO.PNG isn't a ZZT file. ZZT worlds end in .ZZT; boards end in .BRD and saved games in .SAV." `[Choose another file]` |
| Open | Truncated board | Dialog "Board 12 is cut short (expected 3,412 B, found 1,020)." `[Open readable boards] [Cancel]`; opaque boards render a hatched placeholder and can't be edited |
| Open | Invalid tiles/stats | Opens; `--ov-invalid` hatch; Blockers listed |
| Save | FS write denied | Toast "Couldn't write CASTLE.ZZT (permission). [Download instead]" |
| Storage | IndexedDB quota | §15.5 banner |
| Clipboard | Custom format unavailable | Silent fallback; tooltip on Paste "Cross-tab paste of tiles needs Chrome or Edge; text paste works everywhere." |
| Viewport | < 1280 | §2.2 banner |
| Multi-tab | World open elsewhere | §15.3 banner |
| Playtest | Engine/emulator failure | §17.2 |

Long titles/names: ellipsis everywhere with full text in tooltips (titles cap 50, @names show their effective name, stems 8).

---

## 20. Keyboard shortcut map

### 20.0 Matching rules

- Letters and symbols match `event.key` (follow the layout: `C` is the key labelled C on AZERTY). Digits and Shift+digits match `event.code` (physical). Alt chords match `event.code` (macOS Option changes `key`). Nothing matches while `isComposing`.
- Auto-repeat only for movement/nudge keys; toggles ignore `event.repeat`.
- `preventDefault()` only when a command handles the key. **Verify per browser** (Chrome, Edge, Firefox, Safari): F1, F3, F4, F5, F6, Ctrl+K/P/O/S/E/G/F/D, Alt+T, Alt+Enter. If one can't be captured, the palette and menus are the fallback and Settings › Keyboard shows a ⚠ next to it.
- On macOS, Ctrl in this table means **Cmd** for chords that are Cmd-native (Z, Y, S, O, C, X, V, A, K, P, F, G, E, D, comma, =, −, 0, Enter); Alt = Option.

### 20.1 Global (all presets; in text fields and code only non-editing chords)

| Action | Keys |
|---|---|
| Command palette | **Ctrl+K**, Ctrl+Shift+P |
| Go to board / @object / :label | Ctrl+P |
| Go to cell | Ctrl+G |
| Undo / Redo | Ctrl+Z / Ctrl+Shift+Z, Ctrl+Y |
| Save / Export as / Open / New world | Ctrl+S / Ctrl+Shift+S / Ctrl+O / Ctrl+Alt+N |
| Find in world | Ctrl+Shift+F |
| Open/close code for inspected object or scroll | Ctrl+E |
| **Play this board ⇄ back to editor** | **Ctrl+Enter** (also F5, Alt+T) |
| Play world from start | Ctrl+Shift+Enter |
| Play from cursor | Alt+Enter |
| Next / previous problem | F8 / Shift+F8 |
| Cycle regions | F6 / Shift+F6 |
| Context help | Shift+F1 |
| Focus mode | Ctrl+\ |
| Zoom in / out / fit | Ctrl+= / Ctrl+− / Ctrl+0 |
| Grid | Ctrl+' |
| Settings | Ctrl+, |
| Cancel / back to board | Esc (cascade §4.3) |

### 20.2 Board scope by preset

| Action | **Modern** (default) | **ZZT 3.2** | **KevEdit** |
|---|---|---|---|
| Move cursor | Arrows, numpad 8/4/6/2 | same | same |
| Cursor to row ends / corners | Home/End · Ctrl+Home/End | same | same |
| Shift+Arrows | Extend selection | **Plot, then move** | Extend selection |
| Ctrl+Shift+Arrows | — | Extend selection | — |
| Alt+Arrows | Nudge selection (lifts) | same | same |
| Space | Apply tool at cursor (keyboard modality) | Plot if Empty, else erase | Apply tool |
| Tab | Draw mode | same | same |
| Enter | Inspect (+ open code for object/scroll) | Inspect/edit + pick up | Inspect + pick up |
| Insert | Pick up | same | same |
| Del / Backspace | Erase at cursor / delete selection | same | same |
| F1 / F2 / F3 / F4 | Items / Creatures / Terrain menu / Text mode | same | same |
| Tools | **V B E L R G I T H**; Shift+1…9 | Shift+1…9 | Shift+1…9 |
| Fill at cursor / fill selection | F | **X** | f |
| Random fill | Shift+F | — | F (Shift+f) |
| Flood-select / select similar | double-click (Select) / Shift+double-click | — | x / X |
| Move (lift) selection | M | — | m |
| Outline selection with brush | context menu | — | e |
| Next fg / next bg | C / Shift+C | C (9–15 only) | c / C |
| Swap fg/bg · blink · matrix · ZZT colours | X · K · Shift+K · D | — · — · — · D | r · v · k · d |
| Pattern/slot cycle | P / Shift+P | P (6 entries) | p / P |
| Select slot | 1–9, 0 | — | 0–9 |
| Acquire into slots · lock slots | A · pin icon | — | a · / |
| Focus element search | / | — | — |
| Prev / next board | PgUp / PgDn | same | same |
| Follow exit | Ctrl+Arrows | same | same |
| Last board | ` | ` | ` |
| Board switcher | Shift+B (Boards tab) | B | b |
| Board tab | Shift+I | I | i |
| World settings | Shift+W | — (menu) | w |
| Stats tab | Shift+S | — (menu) | Shift+S |
| Transfer .BRD | Shift+T | T | t |
| Clear board (confirm, default No) | Shift+Z | Z | z |
| New / Load / Save | Ctrl+Alt+N / Ctrl+O / Ctrl+S | N / L / S | n / l / s |
| Help | Shift+H | H | h |
| Close world → Home (confirm) | menu | Q | — |
| World map | Shift+M | Shift+M | Shift+M |
| Overlay leader | O + key (§5.3) | same | same |
| Shortcut sheet | ? | ? | ? |
| Copy / Cut / Paste / Paste in place / Duplicate / All | Ctrl+C / X / V / Shift+V / D / A | same | same |
| Find on board | Ctrl+F | same | same |

**Float scope** (overrides board keys while floating): Arrows ±1 · Shift+Arrows ±5 · Enter/Space commit · Esc cancel · T skip empty tiles · U under mode · Ctrl+V stamp.
**Text mode:** printable keys type · Backspace/Del · Arrows · Enter (Modern/KevEdit new line; ZZT exit) · Alt+A CP437 picker · Alt+C text colour · F4/Esc exit.
**Shape anchor:** Space commit · arrows preview · Esc cancel.

### 20.3 Code scope

| Action | Keys |
|---|---|
| Autocomplete | Ctrl+Space |
| Quick fix | Ctrl+. |
| CP437 insert | Alt+A |
| Play `#play` | Alt+P |
| Text window preview | Alt+V |
| Find references | Shift+F12 |
| Go to label/definition | Ctrl+click, Alt+G |
| Label quick-pick | Alt+L |
| Rename label/@name | F2 |
| Help on token | F1 |
| Next/prev diagnostic | F8 / Shift+F8 |
| Find / replace | Ctrl+F |
| Toggle `'` prefix | Ctrl+/ (warns when it turns `:label` into a zapped `'label`) |
| Move line | Alt+↑/↓ |
| Maximise | Alt+M |
| Next/prev buffer · close buffer | Alt+PgDn/PgUp · Alt+W |
| Accept ghost text/completion | Tab (otherwise Tab leaves the editor; no focus trap) |
| Focus board · close panel | Esc · Ctrl+E |

### 20.4 Lists, inspector, atlas, playtest

- **Lists:** ↑/↓ Home End · Enter · type-ahead · Del · F2 · Alt+↑/↓ · Ctrl+D · Insert · Shift+F10.
- **Inspector/forms:** Tab/Shift+Tab fields · Enter commits (and advances in a placement prompt) · Esc back to board (cancels a prompt) · sliders ←/→, 1–9, Home/End · DirectionPad arrows.
- **Atlas:** Arrows · Enter · E + arrow (new exit) · Del · +/− zoom · F fit · Esc.
- **Playtest:** everything to ZZT except Ctrl+Enter / Alt+T (return) and F5 (restart).

### 20.5 Never bound (browser/OS-reserved)

Ctrl+N/T/W, Ctrl+Shift+N/T/W, Ctrl+Tab, Ctrl+1–9, Ctrl+Shift+I/J/C/K/H/B/D/O, Ctrl+L, Ctrl+H (outside code), Alt+←/→, Alt+F/E/V/S/B/D/H (menu accelerators/address bar), Alt+F4, F7 (caret browsing), F11, F12, Shift+Esc. Avoid Ctrl+Alt+letter in text scopes (AltGr). KevEdit's Ctrl-S/Ctrl-O/Ctrl-T map to Shift+S / `O H` / Enter.

Settings › Keyboard lists every command per scope with the active preset's binding, lets users rebind with conflict detection (`--warn` highlight), and reset per preset.

---

## 21. Settings dialog (Ctrl+, · 720×560, left nav)

| Section | Settings (default **bold**) |
|---|---|
| General | Experience **Basic**/Expert · UI scale **100**/112.5/125% (root font scaling; board zoom independent) · Show tips **on** · Hover card **on (Basic)** · Restart tutorial |
| Keyboard | Preset **Modern**/ZZT 3.2/KevEdit · per-command rebinding table with scope filter, conflict highlight, reset · "ZZT cursor (┼)" off · Cursor follows clicks **on** · Inspector follows keyboard cursor **on** |
| Editing | Right mouse button **Context menu**/Erase/Pick · Erase leaves **colour kept (ZZT)**/`$00` · Placement prompts Never/**Essentials**/Always · Open code after placing object/scroll off (ZZT preset on) · Stay on eyedropper off · Fill hover preview **on** · Add matching passage **on (Basic)** · Open doorway for new linked boards **on** |
| View | Default overlays (each) · Blink **Auto** (Still under reduced motion, else Animate) / Animate / Still · Rulers at ≥ 2× **on** · Board-switch crossfade off · Reduced motion: **Follow system**/Always/Never |
| Code | Code font **DOS VGA 8×16**/Modern · `#play` volume **20%** · Show STYLE lint (Expert) |
| Validation | Meter thresholds (bytes warn 19,000; stats warn 140; boards warn 96; flags warn 9) · Allow risky exports (Expert) · Memory target profile |
| Playtest | Auto-press P **on**, delay **1000** ms · Volume **20%** · Hide ZZT's built-in editor **on** · Remember overrides **on** |
| Storage | Snapshots kept **20** · Prompt on close with unsaved-to-file changes off · Manage stored worlds (sizes, delete) |

All settings persist in `prefs` (IndexedDB) and are searchable from the command palette.

---

## 22. Motion catalogue

| Moment | Choreography |
|---|---|
| Hover / press | Background colour 80 ms linear; pressed darkens |
| Tool switch | Rail highlight 80 ms; options crossfade 60 ms out / 120 ms in with 4 px rise |
| Popover / menu / F-menu / pickers | Open: opacity 0→1 + scale .97→1 from the anchor, 120 ms `--ease-out`; close: opacity 80 ms `--ease-in` |
| Which-key | After 250 ms: opacity + translateY 4→0, 120 ms |
| Dock tab switch | Content crossfade 120 ms (no slide) |
| Panels / drawers / Code panel | Width or translate 240 ms `--ease-out` in, 170 ms `--ease-in` out. The canvas re-centres at t = 0 (board never visibly slides) |
| Dialog | Scrim 0→.55 over 180 ms; panel opacity + scale .98→1 over 200 ms `--ease-out` starting 40 ms after scrim; close 140 ms `--ease-in` |
| Toast | §3.7 |
| **Locate** (problem, stat, reference, find) | If off-screen: scroll into view 240 ms `--ease-inout` (whole device px). Then a 2 px `--accent` ring shrinks from cell + 24 device px to the cell bounds (280 ms `--ease-out`), holds 300 ms, then 2 opacity pulses 1→.3→1 (450 ms each), then removed |
| Undo/redo flash | Affected bounds get a 1 px `--accent` outline fading .9→0 over 400 ms `--ease-in` |
| Refusal shake (player, limit, unknown F-menu key) | translateX 0 → −3 → 3 → −2 → 0 px over 150 ms linear on the cursor ring, HUD or popover |
| Refused cell | `--ov-refused` X opacity 1→0, 400 ms |
| Stat created | Marker scale 0→1, 160 ms `--ease-spring` |
| Meter crosses threshold | Bar colour 180 ms; value scale 1→1.12→1, 240 ms once; reaching full adds one 3 px shake |
| New Blocker | ProblemsPill scale 1→1.15→1, 240 ms once |
| Save success | Dot scale 1→1.6→1 (400 ms) morphing to a check (120 ms `--ease-spring`), "Saved" 1600 ms |
| Marching ants | `lineDashOffset` 0→8 device px every 640 ms linear (only while a selection exists) |
| Fill / shape preview | Instant (live feedback) |
| Board switch | 0 ms for pixels; board toast + chips crossfade per §5.6 |
| Playtest in / out | §17.2 / §17.5 |
| Tutorial | §18.4 |
| ZZT blink / caret / ZZT cursor | Hard steps 267/267 ms, 530/530 ms |

**`prefers-reduced-motion`** (or Settings): transforms removed; transitions opacity-only ≤ 120 ms; Locate = static 2 px ring 1200 ms then 200 ms fade; ants static dashed; shake → 2 px `--block` outline flash 300 ms; playtest overlay appears instantly; caret and keyboard cursor steady; no particles; DRAW dot static; **board blink defaults to Still** (overridable).

---

## 23. Accessibility

- **Keyboard-complete:** every feature reachable without a mouse — board (ZZT cursor model), palette (listbox), inspector, code, boards list, atlas (spatial arrows, E+arrow), playtest. No focus traps (Tab leaves the code editor unless accepting a completion; dialogs trap focus intentionally and Esc closes them).
- **Roles:** board `role="application"` with `aria-roledescription="ZZT board"` and description "Arrow keys move. Tab toggles drawing. F6 moves to panels. Esc returns here."; ToolRail `role="toolbar"` (roving tabindex); palette `listbox`; colour swatches `radiogroup` (labels "Foreground 12, Red (OOP: RED)"); tabs `tablist`; Problems `tree`; Stats/Boards `grid`; meters `meter` with `aria-valuetext`.
- **Screen readers:** a polite live region announces the keyboard-cursor tile (throttled 250 ms, last only): "12, 7. Lion, red on black. Active tile 14." Mode changes ("Draw mode on"), selection size, tool changes, toasts and HUD refusals are announced. Settings can turn cursor announcements off.
- **Never colour alone:** severity = shape + text; canvas markers use shape; swatches have names and a check on the selected cell; meters show numbers.
- **Contrast:** chrome text ≥ 4.5:1 (disabled excepted), meaningful icons/borders ≥ 3:1; `prefers-contrast: more` honoured (§3.1). Overlay strokes double-outlined.
- **Targets:** ≥ 24×24 or a 24 px pitch (swatches 26×22 on 24 pitch, slots 28×32, rail 36×36).
- **Blink (WCAG 2.2.2):** `O B` turns it off/Still; Still by default under reduced motion.
- **Zoom:** UI rem-based, works at 200% browser zoom (docks scroll); UI scale setting; board zoom independent.
- **Audio:** only after a user gesture, always with a visible mute/volume control.
- **Hover-only info:** everything shown on hover (cards, tooltips) is also available in the StatusBar, Inspector or via focus.
- **Wording:** errors name the thing and the fix; engine terms have glossary tooltips; Basic hides hex/rule IDs but never hides the meaning.

---

## 24. Architecture for parallel build

### 24.1 Contracts delivered first (week 0; one owner each)

| # | Contract | Location | Shape |
|---|---|---|---|
| C1 | World model + core APIs | `src/core/**` (`DESIGN.md §3`) | `World`, `Board`, `Stat`; `placeElement`, `eraseTile`, `removeStat`, `movePlayer`, `floodFill`, `drawLine`, `drawRect`, `copyRegion`, `pasteClip`, `typeText`, board ops, `validateBoard/World`, `lintStat`, `findReferences`, `boardByteSize`, `buildPlaytest`, `parseWorld/serializeWorld`, `parseBrd/serializeBrd` |
| C2 | Store skeleton + `apply`/transaction API + selectors | `src/state/store.ts` | §24.2; every slice stubbed with types and no-op actions on day 1 |
| C3 | CommandRegistry + InputDispatcher + keymap tables | `src/state/commands.ts`, `src/ui/input/` | `Command = { id, title, category, scope: Scope, run(ctx), enabled?(ctx), checked?(ctx), keys: { modern?: KeySpec[], zzt?: KeySpec[], kevedit?: KeySpec[] }, palette?: boolean }`; `KeySpec = { key?: string, code?: string, ctrl?, shift?, alt?, meta?, leader?: 'O' }` |
| C4 | Glyph renderer | `src/render/` | `drawGlyph(ctx, ch, attr, scale, blinkOn)`; `<Glyph char attr scale blink? />` (cached bitmap atlas); `BlinkClock.subscribe(cb)` |
| C5 | Design-system primitives + `tokens.css` | `src/ui/primitives/` | §3 |
| C6 | Diagnostics feed | `src/state/validation/` | `UiDiagnostic = Diagnostic & { id: string; level: 'blocker'|'error'|'warning'|'tidy'|'info'|'style'; title: string; fixes: FixRef[]; codeRef?: {board, stat, line, col} }` |

Rules: React components never implement engine rules — they call C1 through store actions. Every user-visible action is a Command (menus, palette, keys, tooltips stay consistent). Cursor/hover never trigger React renders (the overlay canvas subscribes imperatively).

### 24.2 Zustand store (one store, slices; `subscribeWithSelector`)

| Slice | State | Actions |
|---|---|---|
| `doc` | `world: World`, `worldId: string`, `rev: number`, `boardRevs: number[]`, `meta: EditorMeta` (atlasPositions, suppressions, ignoredDiagnostics, elementTemplates, favourites, recentElements, playtestOptions, cursorByBoard, origin {fileName, mode: 'preserve'\|'clean'}), `txn: Transaction \| null` | `loadWorld(world, meta?, origin)` · `apply(label, fn: (w: World) => World, opts?: {boardIndex?, coalesceKey?})` · `begin(label, coalesceKey?)` · `update(fn)` · `commit()` · `cancel()` · `setMeta(fn) → boolean` |
| `history` | `past: HistoryEntry[]`, `future: HistoryEntry[]` where `HistoryEntry = { label, world: World, meta?, boardIndex, view: ViewSnapshot, ts }` | `undo()` · `redo()` · `jumpTo(i)` · `clear()` |
| `editor` | `boardIndex`, `lastBoardIndex`, `cursor: {x,y}` (mirrors `meta.cursorByBoard`), `modality: 'keyboard'\|'mouse'`, `mode: 'normal'\|'draw'\|'text'`, `tool: ToolId`, `toolOptions: ToolOptions`, `brush: Brush`, `choice: {fg,bg,blink}`, `zztColours: boolean`, `slots: (Brush\|null)[10]`, `slotIndex`, `slotsLocked`, `selection: Selection\|null`, `float: Float\|null`, `shapeAnchor`, `textCaret`, `inspected: CellRef\|null`, `inspectorPinned`, `placementPrompt: PromptState\|null`, `leader: 'O'\|null` | `switchBoard(i, {via})` · `goLastBoard()` · `moveCursor(dx,dy)` · `setCursor(x,y)` · `setModality(m)` · `setMode(m)` · `setTool(t)` · `setToolOption(k,v)` · `setBrush(b, source)` · `setElement(id)` (derives colour) · `pickTile(x,y,{colourOnly})` · `setChoice(c)` · `cycleFg(dir)` · `cycleBg(dir)` · `swapColours()` · `toggleBlink()` · `toggleZztColours()` · `selectSlot(i)` · `cycleSlot(dir)` · `acquire()` · `toggleSlotLock()` · `setSelection(sel)` · `selectFlood(x,y,mode)` · `selectSimilar(x,y)` · `clearSelection()` · `liftFloat({copy})` · `pasteFloat(clip,{inPlace})` · `moveFloat(dx,dy)` · `setFloatOption(k,v)` · `commitFloat()` · `cancelFloat()` · `inspect(ref)` · `pinInspector(b)` · `startPrompt(ref)` / `advancePrompt()` / `cancelPrompt()` |
| `code` | `buffers: {boardIndex, statIndex, pid?, sid?, parked?, label?}[]` (each buffer follows its program's identity; parked while it is not in the world), `active`, `maximized`, `outlineOpen`, `previewOpen`, `followSelection` | `openCode(ref)` · `closeBuffer(i)` · `closePanel()` · `setActive(i)` · `toggle(k)` |
| `view` | `zoomStep`, `fit`, `scroll`, `overlays: OverlayFlags`, `centerMode: 'board'\|'map'`, `layout: {leftWidth, leftTab, leftCollapsed, rightWidth, rightTab: 'tile'\|'board'\|'stats', rightCollapsed, codeWidth, drawer: {open, tab, height}, focusMode, helpOpen, helpTopic}`, `dialogs: DialogState[]`, `toasts: Toast[]`, `hud: HudMessage\|null`, `paletteOpen`, `flash: FlashRequest\|null` | `setZoom(step)` · `fitZoom()` · `toggleOverlay(k)` · `setCenterMode(m)` · `setLayout(patch)` · `openDrawer(tab)` · `openHelp(topic)` · `openDialog(d)` · `closeDialog(id)` · `toast(t)` · `showHud(msg)` · `locate(target)` (switch board, set cursor, inspect, flash) |
| `pointer` (separate vanilla store, not React-subscribed) | `hover: {x,y}\|null`, `lastPointerTs`, `lastKeyTs`, `dragging` | `setHover` · `markKey` |
| `validation` | `byBoard: Record<number, UiDiagnostic[]>`, `world: UiDiagnostic[]`, `oop: Record<string, UiDiagnostic[]>`, `meters: Meters`, `stale: boolean` | `receive(results)` (worker) · `ignore(id)` · `unignore(id)` · `applyFix(id)` · `applyAllTidyUps()` · `validateNow()` |
| `files` | `handle?`, `handleState: 'none'\|'granted'\|'prompt'`, `saveMode`, `savedRev`, `savedAt`, `autosave: {state: 'idle'\|'pending'\|'writing'\|'error', at}`, `recent: RecentEntry[]`, `snapshots`, `lock: 'owner'\|'readonly'` | `newWorld(opts)` · `open(fileOrHandle)` · `save()` · `saveAs(opts)` · `exportClean()` · `importBrd(file, mode)` · `exportBrd(i)` · `restoreSnapshot(id, mode)` · `recover()` · `discardRecovery()` · `takeLock()` |
| `playtest` | `status: 'idle'\|'building'\|'booting'\|'running'\|'error'`, `origin: {kind:'world'\|'board'\|'cursor', boardIndex, x?, y?}`, `options: PlaytestOptions`, `step`, `error?` | `start(kind)` · `restart()` · `stop()` · `setOptions(p)` · `injectCheat(text)` |
| `prefs` (persisted) | §21 settings + `layout` defaults + `onboarding: {welcomeDone, tourStep, completed[], tipsSeen[], sessions}` | `set(k,v)` · `resetKeymap(preset)` · `bind(commandId, keys)` |

Selectors live next to slices (`selectCurrentBoard`, `selectInspectedStat`, `selectBrushColour`, `selectMeters`, `selectBlockers`). Persistence middleware: `prefs` → IndexedDB; `doc` → AutosaveService (debounced, worker).

### 24.3 Work packages and components

Each row: component — responsibility — props — store reads — actions/commands it calls.

**WP0 Foundation** (first; unblocks all): C1–C6, `tokens.css`, primitives (`Button`, `IconButton`, `Input`, `NumberField` (dec/`$hex`), `Switch`, `Segmented`, `Tabs`, `Tooltip`, `Popover`, `Menu`, `ContextMenu`, `Dialog`, `ConfirmDialog`, `Drawer`, `Toasts`, `Kbd`, `Meter`, `Badge`, `EmptyState`, `Glyph`, `ResizeHandle`).

**WP1 Shell**

| Component | Responsibility | Props | Reads | Calls |
|---|---|---|---|---|
| `AppShell` | Region grid, breakpoints, Focus mode, Home vs editor | — | `view.layout`, `files`, `playtest.status` | `setLayout` |
| `TopBar` / `MenuBar` | Menus from registry | — | registry | `command.run` |
| `WorldChip` + `RenamePopover` | Name, save state, rename rules | — | `doc.world.info.name`, `files` | `doc.apply`, `files.saveAs` |
| `BoardNav` + `BoardSwitcher` | §13.3 | — | `editor.boardIndex`, boards | `switchBoard`, `goLastBoard` |
| `ProblemsPill` | Counts | — | `validation` | `openDrawer('problems')` |
| `PlayButton` + `PlayMenu` | §17.1, pre-flight | — | `validation`, `editor.cursor` | `playtest.start` |
| `ToolRail` | Tools, mode chips, MiniToolbelt host | — | `editor.tool`, `editor.mode`, `prefs.keymap` | `setTool` |
| `CenterHeader` (`ToolOptionsBar`, `ViewSwitch`, `OverlaysPopover`, `ZoomControl`) | §2.5, §7 options | — | `editor.tool/toolOptions`, `view` | `setToolOption`, `toggleOverlay`, `setZoom`, `fitZoom` |
| `StatusBar` (`ModeChip`, `CursorReadout`, `AutosaveIndicator`, `LimitMeters`, `MeterPopover`) | §2.7, §14.2 | — | `editor` (narrow), `pointer` (imperative), `validation.meters`, `files.autosave` | `openDialog` |
| `BottomDrawer` | Tabs host (Problems, References, History, Find) | — | `view.layout.drawer` | `setLayout` |
| `CommandPalette`, `ShortcutSheet`, `WhichKey` | §16.2, §18.1, §5.3 | — | registry, `prefs.keymap`, `editor.leader` | `command.run` |
| `SettingsDialog` (`KeymapEditor`) | §21 | — | `prefs` | `prefs.set`, `prefs.bind` |
| `InputDispatcher` | Capture keydown, scope stack, leader, modality | — | everything via registry `ctx` | `command.run`, `setModality`, `pointer.markKey` |

**WP2 Board canvas**

| Component | Responsibility | Props | Reads | Calls |
|---|---|---|---|---|
| `BoardViewport` | Well, scroll/pan, DPR-exact zoom maths, Fit, rulers, frame label, exit chips, board toast, empty hint | — | `view.zoomStep/fit/scroll`, board info | `setZoom`, `switchBoard` |
| `BoardCanvas` | Authentic layer: `renderBoardCells` → blit, dirty cells + 4 neighbours, blink list | `board`, `mode: 'editor'\|'game'`, `dark`, `torch`, `blinkMode`, `tick` | — | — |
| `OverlayCanvas` | Cursor, hover, ghost, ants, float, shape/fill previews, markers, labels, refused X, flashes — imperative via `store.subscribe` | `scale`, `dpr` | `editor`, `pointer`, `validation`, `view.overlays`, `view.flash` | — |
| `CanvasInputController` | Pointer → tool state machines (pointer capture, coalesced events, Bresenham joins), wheel/pinch, context menu, palette drop | — | `editor.tool`, `prefs.rightButton` | tool modules, `setHover` |
| `ExitChips`, `FrameLabel`, `HoverCard`, `ToolHud`, `FloatHud` | §5.2, §5.5, §8.3 | board info / hover cell | `view.hud`, `editor.float` | `commitFloat`, `cancelFloat`, `setFloatOption` |
| `ElementMenuPopover` | F1–F3 | `category`, `anchor` | element defs | `setElement`, place via tool API |
| `FindOnBoardPopover` | Ctrl+F | — | board | `setSelection`, `locate` |

**WP3 Tools, ops wiring, clipboard** (non-visual; pairs with WP2)

| Module | Responsibility |
|---|---|
| `tools/{pencil,eraser,line,rect,fill,select,eyedropper,text,hand}.ts` | Each exports `{ onPointerDown, onPointerMove, onPointerUp, onKey, preview(): Preview, hint(): string }`; emits `doc.begin/update/commit` with ZZT semantics via C1; budget pre-checks (§7.0) |
| `keyboardDrawing.ts` | Space/Tab/Shift+arrows/Enter/Insert/Del per preset (§20.2) |
| `placementPrompt.ts` | §10.4 state machine |
| `clipboardService.ts` | Copy/cut/paste events, formats and fallbacks (§8.5), clip encode/decode |
| `selectionService.ts` | Masks, flood/similar select, outline, fill/random fill |
| `historyService.ts` | Snapshot stack, coalescing, undo navigation (`view.locate`) |

**WP4 Brush and palette (LeftDock)**

| Component | Responsibility | Props | Reads | Calls |
|---|---|---|---|---|
| `LeftDock` | Tabs Elements/Boards + pinned Brush, MiniToolbelt | — | `view.layout` | `setLayout` |
| `ElementPalette` (`ElementSearch`, `CategoryTabs`, `ElementRow`, `ElementCard`) | §9.1 | — | element defs, `editor.brush`, `doc.meta.favourites/recentElements`, `prefs.experience` | `setElement`, `doc.setMeta` |
| `BrushPanel` (`BrushPreview`, `BrushTemplatePopover`, `ColourPicker` Simple/Full, `ColourMatrixPopover`, `PatternSlots`) | §6 | — | `editor.brush/choice/zztColours/slots` | colour/slot actions |
| `CP437Picker` | Shared picker | `value`, `onPick`, `disabled?: number[]` | — | — |

**WP5 Inspector (RightDock)**

| Component | Responsibility | Props | Reads | Calls |
|---|---|---|---|---|
| `RightDock` | Tabs Tile/Board/Stats; swaps to Code panel | — | `view.layout.rightTab`, `code.buffers` | `setLayout` |
| `TileInspector` (`InspectorHeader`, `ProblemStrip`, `BehaviourSection`, `AppearanceSection`, `ProgramSummary`, `CycleField`, `UnderField`, `AdvancedStatFields`, `BindField`, `SelectionSummary`) | §10.1 | — | `editor.inspected`, board/stat, `validation`, `prefs.experience` | `doc.apply` (setStat ops), `openCode`, `locate`, `pinInspector` |
| `StatEditorRegistry` | Maps element ID → editor (§10.2 table) | `stat`, `onChange(patch)` | element defs | — |
| `ParamSlider`, `DirectionPad`, `CharPicker`, `BoardPicker`, `BulletTypeToggle`, `BindBanner`, `PassageArrivalInfo` | §10.2 | value/onChange | boards (BoardPicker), thumbnails | `doc.apply` (BoardPicker "+ New board") |
| `PlacementPromptBanner`, `PassageDestinationPopover` | §10.4 | `ref` | `editor.placementPrompt` | `advancePrompt`, `cancelPrompt`, `doc.apply` |
| `BoardInfoPanel` (`ExitCompass`) | §10.3 | `boardIndex` | board info, thumbnails | `doc.apply` (setExit, makeReciprocalExit, addBoard+link, openDoorway) |
| `StatsList` | §10.5 | — | current board stats, `validation` | `locate`, `openCode`, `doc.apply` |

**WP6 Code**

| Component | Responsibility | Props | Reads | Calls |
|---|---|---|---|---|
| `CodePanel` (`CodeBufferChips`, `CodeHeader`, `CodeProblemsStrip`, `CodeStatusLine`) | §11.1, §11.7 | — | `code`, stat | `doc.begin/update/commit`, `closeBuffer` |
| `ZztOopEditor` | CM6 instance: `zztLanguage`, `zztHighlight`, `zztCompletion`, `zztLint` (worker bridge), `zztGuides`, `cp437Chips` (LF/NUL/Tab atomic), `playGutter`, `suppressions`, `hoverDocs` | `code: ByteString`, `context: {world, boardIndex, statIndex}`, `onChange` | — | — |
| `LabelOutline`, `TextWindowPreview`, `MusicPlayer`, `ReferencesView`, `RenameDialog`, `TemplatePicker` | §11.6–11.10 | ref/query | `validation.oop`, `findReferences` | `locate`, `openCode`, `doc.apply` |

**WP7 Boards and map**

| Component | Responsibility | Reads | Calls |
|---|---|---|---|
| `BoardsTab` (`BoardRow`, `AddBoardMenu`, `BoardContextMenu`) | §13.1 | boards, `boardRevs`, `validation` | `switchBoard`, board ops via `doc.apply` |
| `ThumbnailService` (worker, OffscreenCanvas, coverage table, per-revision cache) + `useThumbnail(boardIndex, scale)` | §13.1 | `boardRevs` | — |
| `DeleteBoardDialog`, `ClearBoardDialog`, `TransferDialog`, `BrdImportDialog` | §13.2 | boards | `doc.apply`, `files.importBrd/exportBrd` |
| `WorldMap` (`MapLayout` pure fn, `MapNode`, `MapEdges`, `EdgeHandle`, `UnlinkedShelf`) | §13.4 | world, `meta.atlasPositions` | `doc.setMeta`, `doc.apply` (link/unlink/add), `switchBoard`, `setCenterMode` |
| `WorldSettingsDialog` | §12 | `world.info` | `doc.apply` (one transaction) |

**WP8 Files and persistence**

| Component | Responsibility | Reads | Calls |
|---|---|---|---|
| `HomeScreen` (`HeroAttract`, `ContinueCard`, `RecentWorldsGrid`, `RecoveryBanner`) | §15.1 | `files.recent`, recovery state | `files.*`, `prefs` |
| `NewWorldDialog`, `SaveAsDialog`, `SavDialog`, `VersionHistoryDialog`, `OpenController`, `DropOverlay` | §15.2–15.5 | `files` | `files.*` |
| `FileService` (FS Access / download, preserve/clean via C1), `AutosaveService` (IDB worker, snapshots, heartbeat), `TabLock` (BroadcastChannel) | — | `doc`, `files` | — |

**WP9 Validation**

| Component | Responsibility | Reads | Calls |
|---|---|---|---|
| `ValidatorWorker` + `validationBridge` | §14.1 (debounces, stable IDs, level mapping, merges L112 into B-SIZE-1, meters incl. bind-aware bytes) | `doc.rev`, `boardRevs` | `validation.receive` |
| `FixRegistry` | Maps `fixId` → `applyFix` / UI actions (Make two-way, Add matching passage, Open doorway, Add default stat…) | — | `doc.apply` |
| `ProblemsView` (`ProblemRow`, `FilterChips`), `ExportGateDialog`, `PreflightSheet` | §14.3, §14.5, §17.1 | `validation` | `locate`, `applyFix`, `ignore` |

**WP10 Playtest**

| Component | Responsibility | Reads | Calls |
|---|---|---|---|
| `PlaytestController` | `buildPlaytest` in a worker, iframe lifecycle, postMessage protocol (`start`, `status`, `error`, `key`, `return`, `restart`, `saved`), cheat injection 100 ms apart, capability check | `playtest`, `doc.world` | `playtest.*` |
| `PlaytestOverlay` (`PlaytestBar`, `EmulatorFrame`, `StatusChip`, `FocusVeil`, `CheatSheet`), `PlayWithDialog` | §17 | `playtest` | `stop`, `restart`, `injectCheat`, `setOptions` |
| `public/playtest/index.html` | Zeta host; capture-phase forwarding of Ctrl+Enter, Alt+T, F5 | — | — |

**WP11 Help and onboarding**

| Component | Responsibility | Reads | Calls |
|---|---|---|---|
| `HelpDrawer` (`HlpRenderer`, `HlpCanvasView`, `ElementFactsCard`, `GlossaryTerm`) | §18.1–18.2 | `view.helpTopic` | `openHelp` |
| `WelcomeSheet` | §18.3 | `prefs.onboarding` | `prefs.set`, `files.newWorld` |
| `TutorialEngine` (detectors subscribe to commits/playtest/file events), `CoachCard`, `SpotlightRing`, `Celebration`, `TipService` | §18.4–18.5 | `doc`, `playtest`, `files`, `prefs.onboarding` | `prefs.set` |

**Dependencies:** WP0 first (1 week). WP2 + WP3 pair closely (shared tool/preview interface). WP1, WP4, WP5, WP6, WP7, WP8, WP9, WP11 build in parallel against the WP0 stubs. WP10 needs only `buildPlaytest` and `public/playtest/`. Every WP registers its commands in the CommandRegistry on day 1 (stubs allowed) so menus, palette and the shortcut sheet are complete early.

---

## 25. Implementation notes (gotchas)

1. **Crisp pixels:** integer device scale; backing store 480·s × 350·s; CSS size `/DPR`; translate rounded to `1/DPR`; never `transform: scale` the board. The overlay canvas is at device resolution so 1 px strokes stay 1 device px.
2. **Renderer purity:** DrawProcs are pure `(tile, stat, tick) → (glyph, attr)`; Star/Scroll/Player colour effects never write back.
3. **Blink:** one clock (267 ms phase) for the board, brush preview, `Glyph`s and text-window preview; redraw only blink cells or swap two prebuilt bitmaps; pause when hidden.
4. **Pointer painting:** pointer capture + `getCoalescedEvents()`; Bresenham joins; dedupe cells per stroke; strokes are one open transaction (`begin` on down, `update` per cell, `commit` on up).
5. **History:** World snapshots with structural sharing; a tile edit copies only that board's two `Uint8Array(1500)`; store a `ViewSnapshot` so undo can navigate.
6. **Stat removal** always via core `removeStat` (index shift, Leader/Follower −1/renumber, bind renumber, code ownership to first remaining sharer).
7. **Board size meter** uses core `boardByteSize` (ZZT greedy RLE crossing rows, ≤ 255 per run, bind-aware code); recompute per edit (1500 cells is < 0.1 ms).
8. **Code bytes:** CM holds Unicode; map CP437 0x01–0x1F/0x7F to glyphs; CR as line separator; LF/NUL as atomic replacement decorations that preserve bytes; Tab shown as `→`.
9. **Validation/lint/thumbnails/autosave in workers**; diagnostics with stable IDs; structured-clone only the changed board (send `boardRevs`).
10. **Keys:** digits by `code`, letters by `key`; ignore `isComposing`; `preventDefault` only when handled; F1/F3/F4/F5 need it on keydown; test Alt+T (Firefox Tools menu) and Ctrl+E/G/D per browser.
11. **Clipboard:** read via the `paste` event; write via the `copy` event (`text/html` with `data-zgc-clip`, `text/plain`); custom web format only where `ClipboardItem.supports` says so; in-memory clip is the source of truth.
12. **File System Access:** Chromium only; feature-detect; `requestPermission` inside a gesture; handles persist in IndexedDB; Firefox/Safari always download.
13. **Playtest:** one fresh iframe per run (Zeta has no teardown); pin the Zeta version; `emu._zzt_key` is internal — capability-check and fall back to "Press P"; inject keys one at a time ≥ 100 ms apart; never autosave or mutate the document when building the copy.
14. **Preserve mode:** never normalise on read; tidy-ups apply only to touched data (or on clean export/playtest); editor metadata lives in IndexedDB, **never in the .ZZT**.
15. **Stat order:** never reorder implicitly; pastes append; sorting in lists is view-only.
16. **Fonts:** board/chrome glyphs from the pcface EGA 8×14 bitmap (CC BY-SA, credit VileR); Web437 VGA 8×16 preloaded with `font-display: block` for code and HLP text; credits in `THIRD_PARTY_NOTICES.md`.

---

## 26. Out of scope for V1

- Gradient fill, image→ZZT conversion, flip/mirror/rotate of selections, painting masked by selection, object library (ZZL), music composer beyond `#play` preview.
- Panels movable between dock zones; light theme; custom charset/palette preview; Super ZZT; ClassicZoo/Weave extensions.
- Editing `.HLP` files (ZZT `!`), high-score editing, `.SAV` editing (open as a world copy only), capturing emulator state back into the editor, external DOSBox/Zeta launchers.
- Multiple worlds open in one tab, collaboration, localisation, touch/mobile layouts, UI sound effects.
