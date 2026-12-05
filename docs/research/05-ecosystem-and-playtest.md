# 05 — Ecosystem, playtesting in the real engine, rendering assets, and the Reconstruction of ZZT

Research for **ZZT Game Creator**: a modern authoring tool that emits worlds which the *original* ZZT 3.2 engine loads and plays unchanged. This document covers:

- **Part A**: existing editors and tools, the UX ZZT authors expect, and the pain points a modern editor can fix.
- **Part B**: playtesting in the real engine. This covers legal sources for ZZT 3.2, the ZZT.EXE command line, starting on a chosen board or position, and the emulators (Zeta, DOSBox family, js-dos).
- **Part C**: rendering assets, meaning the CP437 8x14 and 8x16 fonts and the exact 16-colour palette.
- **Part D**: the Reconstruction of ZZT itself.
- **Part E**: concrete recommendations.
- **Part F**: disagreements between sources, and items marked UNVERIFIED.

Related documents in this folder: `01-file-format.md` (byte layout of .ZZT/.SAV/.BRD/.HI) and `02-elements.md` (element table and built-in editor metadata). This document repeats only the header offsets that playtesting needs.

---

## 0. Sources and conventions

### 0.1 Citation keys

| Key | Source |
|---|---|
| **REC:*FILE* › *Identifier*** | Reconstruction of ZZT, `https://github.com/asiekierka/reconstruction-of-zzt`, branch `master`, file `SRC/FILE` (or other path), procedure/identifier named. Read verbatim via `raw.githubusercontent.com`. |
| **REC:README** | `README.MD` of the Reconstruction repository. |
| **ZETA:*path*** | Zeta source, `https://github.com/asiekierka/zeta`, branch `main`. MIT. |
| **ZETA-SITE** | `https://zeta.asie.pl/` (downloads, licence, changelog). |
| **MOZ-SRC:*path*** | Museum of ZZT source, `https://github.com/DrDos0016/museum-of-zzt` (MIT), branch `master`. |
| **MOZ-ABOUT** | `https://museumofzzt.com/about-zzt` |
| **MOZ-MAKE** | `https://museumofzzt.com/article/view/1303/make-your-own-zzt-worlds/` |
| **MOZ-ZIP** | `https://museumofzzt.com/file/z/zzt.zip` (file entry "ZZT v3.2 (Registered)") |
| **KEV:*path*** | KevEdit source, `https://github.com/cknave/kevedit`, branch `main`. GPL-2.0. |
| **ZE2:*path*** | zedit2 source, `https://github.com/DrLancer-X/zedit2`. Mainly `resources/help/index.html`. |
| **EPIC-1997** | Epic MegaGames' archived ZZT pages: `https://web.archive.org/web/1999/http://www.epicgames.com/zzt_info.htm` and `.../zzt_game.htm`. The frameset is at `.../web/19991010013339/http://www.epicgames.com/zzt.htm`, linked from REC:README. |
| **MW-ZZT** | ModdingWiki, `https://moddingwiki.shikadi.net/wiki/ZZT_Format` |
| **JSDOS** | `https://js-dos.com/` pages `dos-api.html`, `player-api.html`, `run-without-bundle.html`, `command-interface.html`. Also npm `js-dos` and `https://github.com/caiiiycuk/js-dos`. |
| **STAGING** | DOSBox Staging: man page `https://www.mankier.com/1/dosbox`, `src/dos/programs/autotype.cpp`, and the README licence badge at `https://github.com/dosbox-staging/dosbox-staging`. |
| **INT10H** | The Ultimate Oldschool PC Font Pack, `https://int10h.org/oldschool-pc-fonts/` (readme, fontlist and download pages). |
| **PCFACE** | `https://github.com/susam/pcface` README, and npm `pcface@0.3.0` served via jsDelivr. |

### 0.2 Conventions

- **UNVERIFIED** marks a claim not confirmed against a primary source.
- "Derived" means computed or inferred from cited source code. The reasoning is shown.
- Byte offsets are decimal unless prefixed `0x`.
- Pascal snippets are short quotes from the MIT-licensed Reconstruction.

---

# Part A — Existing editors and tools

## A.1 ZZT 3.2's built-in editor (authoritative: `REC:EDITOR.PAS › EditorLoop`)

### A.1.1 Getting into the editor

| Fact | Source |
|---|---|
| Opened with **E** on the title screen. The **E** entry is shown and accepted only if `EditorEnabled`. | REC:GAME.PAS › GamePlayLoop (sidebar), GameTitleLoop (`'E': if EditorEnabled`) |
| `EditorEnabled` is true unless line 1 of `ZZT.CFG` starts with `*`. The `*` is then stripped and the rest of the line is the startup world. | REC:ZZT.PAS › GameConfigure |
| On entry, if `World.Info.IsSave` is set or the flag `SECRET` exists, the loaded world is discarded and a new blank world is created. | REC:EDITOR.PAS › EditorLoop (first statement) |
| Derived consequence: the start-up title-only load forces `IsSave := true` (B.3.3). So pressing **E** straight after launch opens a **blank** world. Load a world first with **W** on the title screen (a full load keeps the file's `IsSave = 0`), or press **L** inside the editor. | REC:GAME.PAS › WorldLoad (`titleOnly` branch), GameWorldLoad; REC:EDITOR.PAS › EditorLoop |
| Loading (**L**) a world with `IsSave` or flag `SECRET` shows "Can not edit" / "a saved game!" (or "Can not edit" / "  *NAME*!") on two sidebar lines and resets to a new world, **unless** `DebugEnabled` is set (see B.3.4, `+DEBUG`). | REC:EDITOR.PAS › EditorLoop `'L'` |
| Initial state: cursor at (30,12), drawing off, pattern 1 (Solid), colour `$0E` (yellow). The "copied tile" is Empty with colour `$0F`. | REC:EDITOR.PAS › EditorLoop |
| On entry the element table is switched to editor mode, and back to game mode on exit. In editor mode Invisible walls (28) are visible because their character becomes `#176` (default colour mode becomes `COLOR_CHOICE_ON_BLACK`), and darkness is forced off (`ForceDarknessOff := true`). | REC:ELEMENTS.PAS › InitElementsEditor, InitElementsGame |
| If the world has only the title board, the editor immediately asks for a new board ("Room's Title:"). | REC:EDITOR.PAS › EditorLoop, EditorAppendBoard |

### A.1.2 Screen layout

The board occupies columns 0–59 of the 80x25 text screen. The sidebar occupies columns 60–79. The sidebar shows the editor's key legend, the 5 patterns plus the copied-tile slot on row 22, colour swatches 9–15 on row 22, and a mode line on row 24 ("Drawing on", "Text entry" or "Drawing off"). Source: REC:EDITOR.PAS › EditorDrawSidebar, EditorUpdateSidebar.

### A.1.3 Complete key reference

These are all the keys `EditorLoop` handles (`case UpCase(InputKeyPressed) of …`).

| Key | Action | Notes from source |
|---|---|---|
| Arrows (also keypad 8/4/6/2) | Move cursor | Clamped to 1..60 x 1..25. Digits 8/4/6/2 act as arrows in `InputUpdate` (REC:INPUT.PAS). |
| **Shift**+arrows | Plot the current pattern at the cursor, then move | Because `InputDeltaX/Y ≠ 0`, the "place" branch is always taken (see Space). |
| **Space** | Plot / erase toggle | Plots if the tile is Empty. Plots onto a `PlaceableOnTop` tile only when placing a copied stat. Otherwise it **erases**: it sets `Element := 0` and keeps the old colour. |
| **Tab** | Toggle drawing mode | Off↔On. From text-entry mode it switches to Off. In drawing mode the pattern is plotted on every loop iteration. |
| **F1 / F2 / F3** | Item / Creature / Terrain menu | A menu appears in the sidebar. The next key is matched against `ElementDefs[].EditorShortcut`. See A.1.6. |
| **F4** | Toggle text-entry mode | See A.1.5. |
| **P** | Next pattern | Cycles 1..6: Solid, Normal, Breakable, Empty, Line, then the copied-tile slot. |
| **C** | Next colour | Cycles foreground `$09..$0F` only. See A.1.4. |
| **Enter** | Edit the stat under the cursor, or pick up the tile | If a stat is there, `EditorEditStat` runs and the result is copied into the copied-tile slot along with the stat. Otherwise the tile (without stat) becomes the copied tile. |
| **X** | Flood fill | `EditorFloodFill` fills from the cursor with the current pattern over tiles matching the start tile (any colour if the start tile is Empty). Uses a 256-entry circular queue with byte indices. |
| **B** | Switch boards | List of board names plus "Add new board" (which asks for confirmation, then for a title). |
| **I** | Board information | See A.1.8. |
| **T** | Transfer board | Import or Export a `.BRD`. On import the four exits are reset to 0. |
| **Z** | Clear board (confirm, default No) | Removes all stats except the player, then calls `BoardCreate`, which also **blanks the board title** and resets the board info (MaxShots 255, not dark, exits 0, no re-enter, no time limit) and puts the player back at (30,12) (REC:GAME.PAS › BoardCreate). |
| **N** | New world (confirm, then offers to save) | |
| **L** | Load world | Offers "Save first?" if modified, then shows a file list of `*.ZZT`. |
| **S** | Save world | Asks for a filename (8-character field, `PROMPT_ALPHANUM`). Saving also sets `World.Info.Name := filename`. |
| **Q** / **Esc** | Quit editor | Offers to save if modified. On exit it sets `World.Info.Name := LoadedGameFileName`. |
| **H** | Help | `editor.hlp` from ZZT.DAT. |
| **!** | Edit a `.HLP` text file | Uses the same text editor as object code. |
| **?** | Debug or cheat prompt (`GameDebugPrompt`) | Same as in game. See B.3.5. |
| **`** (backquote) | Redraw screen | |

All rows: REC:EDITOR.PAS › EditorLoop. The Shift-detection code is in REC:INPUT.PAS › InputUpdate. The documented subset of these keys also appears in `REC:DOC/EDITOR.HLP`.

### A.1.4 Colour selection (built-in editor)

- `cursorColor` starts at `$0E`. Each **C** press adds 1. When the low nibble is `$F`, it wraps to `(cursorColor div $10)*$10 + 9`. The background nibble is always 0, so **only bright foregrounds 9–15 on black are reachable** (REC:EDITOR.PAS › EditorLoop `'C'`).
- The colour written when placing depends on the element's default `Color` (REC:EDITOR.PAS › EditorLoop F1/F2/F3 branch; constants in REC:GAMEVARS.PAS):

| `ElementDefs[e].Color` | Colour written | Example with cursor `$09` | Used by (3.2 defaults) |
|---|---|---|---|
| `COLOR_CHOICE_ON_BLACK` (`$FF`, the default) | `cursorColor` | `$09` | Every element without an explicit colour (walls, keys, gems, objects, …) |
| `COLOR_WHITE_ON_CHOICE` (`$FE`) | `cursorColor*$10 − $71` | `$1F` (white on blue) | Door (9), Passage (11) |
| `COLOR_CHOICE_ON_CHOICE` (`$FD`) | `(cursorColor−8)*$11 + 8` | `$19` | none in 3.2 |
| any other value | that fixed value | — | e.g. Ammo `$03`, Torch `$06`, Water `$F9`, Forest `$20` |

- Patterns (Solid/Normal/Breakable/Empty/Line) are always written with `cursorColor`. An "erased" tile keeps its old colour as an Empty with that colour byte. This is why later editors offer "show empties as text" views (ZE2 help, *View › Show empties as text*).

### A.1.5 Text entry (F4)

- Each printable key `#32..#127` writes a text element: `Element := (cursorColor − 9) + E_TEXT_MIN`, `Color := ord(key)`. The colour chooses which of the 7 text elements is used (47 blue … 53 white). The tile's colour byte holds the **character code**. Then the cursor moves right (REC:EDITOR.PAS › EditorLoop, `drawMode = TextEntry`).
- **Backspace** clears the tile to the left and moves the cursor onto it. **Enter** or **Esc** leaves text mode.
- Characters `#128..#255` and `#0..#31` cannot be typed in this mode.

### A.1.6 F1/F2/F3 element menus

The menu lists elements in **element-ID order**. A heading is printed whenever an element has a `CategoryName`. Shortcut matching is case-insensitive. Source: REC:EDITOR.PAS › EditorLoop (menu loop) and REC:ELEMENTS.PAS › InitElementDefs. `02-elements.md` §6 has the full metadata.

| Menu | Heading → entries (shortcut, element ID) |
|---|---|
| **F1 Items** | *Items:* Player **Z** (4), Ammo **A** (5), Torch **T** (6), Gem **G** (7), Key **K** (8), Door **D** (9), Scroll **S** (10), Passage **P** (11), Duplicator **U** (12), Bomb **B** (13), Energizer **E** (14); *Conveyors:* Clockwise **1** (16), Counter **2** (17) |
| **F2 Creatures** | *Creatures:* Bear **B** (34), Ruffian **R** (35), Object **O** (36), Slime **V** (37), Shark **Y** (38), Spinning gun **G** (39), Pusher **P** (40); *Beasts:* Lion **L** (41), Tiger **T** (42); *Centipedes* Head **H** (44), Segment **S** (45) |
| **F3 Terrain** | *Terrains:* Water **W** (19), Forest **F** (20); *Walls:* Solid **S** (21), Normal **N** (22), Breakable **B** (23), Boulder **O** (24), Slider (NS) **1** (25), Slider (EW) **2** (26), Fake **A** (27), Invisible **I** (28), Blink wall **L** (29), Transporter **T** (30), Ricochet **R** (32) |

**Not placeable from any menu**: Empty (0) and Line (31), which exist only as patterns; Board edge (1); Messenger (2; source identifier `E_MESSAGE_TIMER`, no `Name` in `InitElementDefs`); Monitor (3); Star (15); Bullet (18); Blink ray (33, 43); and the text elements (47–53), which are F4 only. Source: these elements have no `EditorCategory` in REC:ELEMENTS.PAS › InitElementDefs.

Placement rules (REC:EDITOR.PAS › EditorLoop):

- **Player (Z)** moves stat 0 to the cursor: `EditorPrepareModifyTile` followed by `MoveStat(0, x, y)`. The player tile can never be overwritten, because `BoardPrepareTileForPlacement` returns false for stat 0 (REC:GAME.PAS).
- **Elements with `Cycle = −1`** (no stat) are placed directly and become the copied tile.
- **Stat elements** are added with `AddStat(…, StatTemplateDefault)` (all fields 0, Follower/Leader −1). They get the element's default cycle. Each of P1, P2, Step, P3 is seeded from `World.EditorStatSettings[e]` **only if** the element has the matching prompt (`Param1Name`, `Param2Name`, `ParamDirName`, `ParamBoardName`); otherwise it stays 0. The stat editor then runs. **Esc** cancels the placement by removing the stat.
- Placement is refused when `Board.StatCount ≥ MAX_STAT` (150) (`EditorPrepareModifyStatAtCursor`). So the limit is 151 stats including the player.

### A.1.7 Stat editing (`EditorEditStat`)

The sidebar shows the category name and element name. It then runs the parameter prompts that exist for that element, in this order (REC:EDITOR.PAS › EditorEditStatSettings; prompt procedures in REC:GAME.PAS):

| Order | Shown if element has | Prompt widget | Range / behaviour |
|---|---|---|---|
| 1 | `Param1Name` (without `ParamTextName`) | `SidebarPromptSlider` | Positions 0..8, labelled `1....:....9` unless the name ends in `;XY` (e.g. `;SF` = Slow..Fast). Keys 1–9 set the value directly, ←/→ step, Enter or Esc ends. |
| 1′ | `Param1Name` **and** `ParamTextName` (Object) | `SidebarPromptCharacter` | Picks the object's character. ←/→ ±1, Tab +9, wraps mod 256. A P1 of 0 is first replaced by the remembered setting. |
| 2 | `ParamTextName` (Scroll, Object) | Full-screen text editor (`EditorEditStatText` → `TextWindowEdit`) | See A.1.9. |
| 3 | `Param2Name` | Slider on `P2 mod $80` | Bit 7 of P2 is preserved. |
| 4 | `ParamBulletTypeName` (Tiger, Spinning gun) | `SidebarPromptChoice` "Bullets Stars" | Stored in P2 bit 7. |
| 5 | `ParamDirName` | `SidebarPromptDirection` ↑ ↓ ← → | Only the 4 cardinal directions (StepX/StepY ∈ {−1,0,1}, never idle). |
| 6 | `ParamBoardName` (Passage) | Board list (`EditorSelectBoard`) | Choosing "Add new board" creates one. P3 = destination. Board 0 is listed as "None" and **cannot be chosen**: a result of 0 (choosing it, or Esc) is turned into Esc, so a new passage is removed again. |

Values chosen in the editor are remembered per element in `World.EditorStatSettings`. That array lives in memory only. `WorldSave` writes just the header and boards, so the settings are not saved (REC:GAME.PAS › WorldSave; REC:GAMEVARS.PAS › TWorld). Defaults: P1=4, P2=4, P3=0, Step=(0,−1); Object P1=1; Bear P1=8 (REC:ELEMENTS.PAS › InitEditorStatSettings).

**Not editable in the built-in editor:** cycle, arbitrary StepX/StepY, P1/P2 outside 0..8, leader/follower, `Under`, instruction pointer, or stats on tiles that do not normally have them.

### A.1.8 Board information screen (I)

Source: REC:EDITOR.PAS › EditorEditBoardInfo. The window is titled "Board Information" and has these lines:

| # | Line | Edit action |
|---|---|---|
| 1 | `Title: …` | `PopupPromptString('New title for board:')` (input field width `TextWindowWidth − 16` = **34**, `PROMPT_ANY`). The field starts **empty** (`PopupPromptString` sets `buffer := ''` before `PromptString`), so pressing **Esc** "restores" the empty string and **erases the title**. |
| 2 | `Can fire: N shots.` | Numeric sidebar prompt "Maximum shots?" (8-character `PROMPT_NUMERIC` field) → `MaxShots` (a byte) |
| 3 | `Board is dark: Yes/No` | Toggle |
| 4–7 | `Board ↑ / ↓ / ← / →: <name or None>` | Board list. "Add new board" creates a board. |
| 8 | `Re-enter when zapped: Yes/No` | Toggle |
| 9 | `Time limit, 0=None: N sec.` | Numeric sidebar prompt "Time limit?" (8-character `PROMPT_NUMERIC` field) → `TimeLimitSec` |
| 10 | `Quit!` | Close |

There is **no world-info screen**. Starting health, ammo, keys, flags and the starting board cannot be set directly. The starting board saved is whichever board is open when you save, because `WorldSave` writes `World.Info.CurrentBoard` (REC:GAME.PAS › WorldSave; this behaviour is also described in ZE2 help, *World settings › Starting board*).

### A.1.9 The built-in text/code editor (objects, scrolls, `!` files)

- Sidebar legend: Return = insert line, Ctrl-Y = delete line, cursor keys, Insert = insert mode, Delete = delete char, Escape = exit (REC:EDITOR.PAS › EditorOpenEditTextWindow).
- Limits: **1024 lines** (`MAX_TEXT_WINDOW_LINES`). Typing is refused once a line reaches `TextWindowWidth − 8` = **42** characters. Each line is stored as `string[50]` (`TTextWindowLine`) (REC:TXTWIND.PAS).
- Loading code into the window (`REC:GAME.PAS › CopyStatDataToTextWindow`) splits on CR. Each segment goes through `TextWindowAppend(state, dataStr)` into a `string[50]`. The loop is `for i := 0 to DataLen`, so it reads **DataLen + 1** bytes (one byte past the end of the code). Derived consequences:
  1. Lines longer than 50 characters, written by external editors, are **truncated** if the object is opened in the built-in editor.
  2. Text after the last CR is **not appended**, so a program without a trailing CR loses its last line when edited (unless the stray byte read past the end happens to be CR).
  zedit2 has an option to always add a trailing newline (ZE2 help, *Code editor configuration*).
- When the editor exits, a trailing empty line is dropped. The code is rebuilt with a CR after every line (REC:EDITOR.PAS › EditorEditStatText; REC:TXTWIND.PAS › TextWindowEdit).

### A.1.10 Workflow summary

Title screen → **E** → draw with patterns, menus and text → **I** for board settings → **B** to add or switch boards → place passages and link exits → **S** to save → **Q** to quit → **P** on the title screen to play.

After quitting the editor, the in-memory world has `IsSave = false`. **P** therefore plays it directly from memory, starting on the board that was open when you left the editor (REC:GAME.PAS › GameTitleLoop `'P'`: `startPlay := true` when `not World.Info.IsSave`; `ReturnBoardId := World.Info.CurrentBoard` after `EditorLoop`).

### A.1.11 Built-in editor defects and limits (source-backed)

| Issue | Evidence |
|---|---|
| Only 7 colours (bright on black). No dark colours, backgrounds or blink. | A.1.4. Also MOZ-MAKE: "lacks access to all sixteen colors". |
| Cannot place bullets, stars, blink rays, board edges or messengers. Cannot set starting health or ammo. | A.1.6, A.1.8; MOZ-MAKE |
| Parameters limited to slider positions 0..8. Cycle not editable. | A.1.7 |
| No undo, no block select/copy/paste, no mouse, no search. | No such handlers in REC:EDITOR.PAS › EditorLoop |
| Editing an object that shares code via `#bind` frees the **shared** buffer. `EditorEditStatText` calls `FreeMem(Data, DataLen)` even though `BoardOpen` made bound stats share one `Data` pointer. | REC:EDITOR.PAS › EditorEditStatText; REC:GAME.PAS › BoardOpen (`DataLen < 0` branch). This is *derived*. It is a plausible cause of the "erase objects' code or corrupt boards" data loss reported in MOZ-MAKE, but the causal link is **UNVERIFIED**. |
| Code lines over 50 characters truncated. The final line is lost when there is no trailing CR. | A.1.9 |
| `BoardClose` serialises into the 20,000-byte `IoTmpBuf` without a bounds check, so oversize boards corrupt memory. | REC:GAMEVARS.PAS `TIoTmpBuf = array[0..19999] of byte`; REC:GAME.PAS › BoardClose. zedit2 warns above 20,000 bytes per board and 430,000 bytes per world (ZE2 help, *Editor overview*). The world figure is zedit2's heuristic (**UNVERIFIED**). |
| Filenames limited to 8 characters. Board titles can be typed up to 34 characters (storage is 50). | REC:GAME.PAS › SidebarPromptString (width 8), PopupPromptString |
| Save-locked or `SECRET` worlds cannot be edited (a DRM-style trick). | A.1.1 |
| Pressing **Esc** at the board-title prompt erases the title. | A.1.8; REC:GAME.PAS › PopupPromptString, PromptString |
| Flood fill (**X**) with the copied-stat pattern is broken: `EditorPlaceTile(x, y)` calls `EditorPrepareModifyStatAtCursor`, which prepares the **cursor** tile, not (x, y), and then calls `AddStat(x, y, …)` without clearing (x, y). | REC:EDITOR.PAS › EditorPlaceTile, EditorPrepareModifyStatAtCursor, EditorFloodFill. This is *derived* from the code. The exact on-screen result is **UNVERIFIED**. |

## A.2 KevEdit

| Item | Fact | Source |
|---|---|---|
| What | The first and most popular unofficial ZZT editor. Its interface is close to ZZT's own. Developed 2000–2005 by Kevin Vance and Ryan Phillips. Maintained on GitHub by Kevin Vance since 2023. | KEV:README.md; REC:README ("currently the recommended solution"); MOZ-MAKE |
| Licence | GPL-2.0 | KEV:README.md, GitHub licence metadata |
| Version | 1.2.1, released 2023-11-17 | GitHub releases API |
| Platforms | DOS (32-bit), Windows and Linux (64-bit), macOS (x86_64 and arm64). C + SDL2. | KEV:README.md |
| Key features | Resizable **backbuffer** (pattern buffer): **p/P** cycle, **a** acquire, **<**/**>** resize, **/** lock, **0–9** select. All 16 foregrounds (**c**) and 8 backgrounds (**C**), **r** reverse, **k** colour dialog, **v** blink toggle, **d** default-colour mode. Shift+arrows selects a block; **Ctrl-C/V/X** copy, paste, cut. **f/F** fill and random fill, **g** gradient. **x/X** flood-select and select-similar. **PgUp/PgDn** previous/next board. **Ctrl+arrows** jump to linked boards. **w** world info (starting inventory, keys, flags, name). **i** board info. **Ctrl-T** tile info. **Ctrl-S** stats list. **Ctrl-O** reveal hidden objects. **o** object library (ZZL). **Alt-T** runs ZZT. **F1/F2/F3** menus like ZZT. **F4** text entry. | KEV:docs/kkeys.hlp |
| Object editor | Syntax colouring, copy/paste, word wrap aware of ZZT commands (max line length adjustable, 42 down to 1), Ctrl-A character insertion, ZZM music import (Alt-M), **music playback test** (Ctrl-T and Alt-T), F1 context help on the `#command` under the cursor, load/save text files. | KEV:docs/kobjedit.hlp |
| Stats editor | Up/Down to select a field, Left/Right to adjust, Enter to type a value. Can reach stats beyond the board edge via the stats list. Supports 16-bit Step/Cycle and signed values (1.1.2, 1.2.1). | KEV:docs/kstats.hlp, docs/knew.hlp |
| World-name semantics | Documents that **P** after quitting reloads `<worldname>.zzt`. See B.5. | KEV:docs/kwldinfo.hlp |
| Run ZZT | `runzzt()`: DOS builds use the bundled `zlaunch`. Non-DOS builds write a DOSBox config that IMGMOUNTs C: and MOUNTs the world directory as D:, then run `dosbox -conf <tmp>/…`. | KEV:src/kevedit/misc.c › runzzt; KEV:src/zlaunch/dosbox.c |
| Extras | Custom charset and palette loading for display (1.2.0). 151 stats per board (1.1.0). Crash-safe backup on save (1.1.0). In 1.2.0 the **R** key changed from "run game" to "reverse colours". | KEV:docs/knew.hlp |

## A.3 zedit2

| Item | Fact | Source |
|---|---|---|
| What | GUI (Swing) editor for ZZT and Super ZZT by Lancer-X ("Mahou Shoujo ☆ Magical Moestar"). Aimed at power users. Can deliberately build worlds that crash ZZT, with warnings. | ZE2:README.md, help; MOZ-MAKE |
| Licence / tech | Code **MIT**. Bundled font `Px437_IBM_EGA8.ttf` is CC BY-SA (VileR). Java, JDK ≥ 11, IntelliJ project. The author states it is no longer maintained. Older builds at `zedit2.skyend.net`. | ZE2:README.md |
| Key features | **Mouse drawing** (left plots, right picks up, wheel zooms). **Board atlas**: stitches linked boards into one canvas, adding a board in the void auto-links neighbours. **Add boards in a W×H grid**. **Board list** with bulk edits, reorder and delete, plus automatic fix-up of exits and passages. **Reciprocal exit** checkboxes. **Stats list**, sortable, finds off-board stats. **Advanced tile editor**: any stat field, stat stacking, stats on non-stat tiles. **Blocks**: copy, repeated copy, move, clear, flip, mirror, paint, cross-world copy. **Extended buffers** (Ctrl-0..9). **Gradient fill**. **Image → ZZT conversion** (file or clipboard). **Show modes**: stats, objects, invisibles, empties, fakes, empties as text. **Screenshots**. **Limit checks on save**. **Configurable keys and F3–F10 menus** (presets based on ZZT and KevEdit). Charset/palette loading for preview. | ZE2 help |
| World settings | Explicit **Starting board**, world name (auto = filename), counters, keys, flags, "Savegame/Locked" byte | ZE2 help, *World settings* |
| **Test world** (Alt-T) | Saves a temp copy (`__TEST.ZZT`, or `__TEST2.ZZT` etc. if taken) into a configured test directory containing ZZT and the emulator, then runs a configured command. Options: start on the current board; **inject 'P' after N ms** (for use with Zeta `-t`); inject Enter (Super ZZT); pass `-l charset/palette`; pass `-b` when blinking is off. Deletes the temp world afterwards. | ZE2 help, *World testing configuration* |

## A.4 Other tools

| Tool | Kind | Relevance to a 3.2-exact editor | Source |
|---|---|---|---|
| **ClassicZoo** (asie) | Engine fork of the Reconstruction with a stronger built-in editor: syntax highlighting, copy/paste, docs. Raised limits (256 boards, 64 KB boards, multi-MB worlds). MIT. | Its *extended limits* produce worlds 3.2 cannot load. Not a playtest target. It shows what a modernised editor looks like. | `https://asie.itch.io/classiczoo` |
| **Weave**, plus **Loom/ZLoom** | Engine fork with extra ZZT-OOP commands. Loom and ZLoom are its KevEdit and zedit2 variants. | Not compatible. In 3.2 an unknown `#word` is tried as `#send word` and then raises "Bad command …" (REC:OOP.PAS › OopExecute). | MOZ-MAKE |
| **ZCode** | VS Code extension (marketplace `CadenceCode.vscode-zzt-viewer`, display name "ZCode", v2.5.0). Opens and edits worlds and bundles web releases for itch.io. Licence **UNVERIFIED**. | Shows demand for code-centric editing. | MOZ-MAKE; VS Marketplace query |
| **Museum of ZZT web utilities** | Local File Viewer (browser viewer of boards and code), ASCII chart, audio (ZZM) player, high-score editor. Site source is MIT. | The only established *web* tools found. They view, not edit. Renderer palette and charset code are a reference. | MOZ-MAKE; MOZ-SRC:museum_site/static/js/file-viewer/* |
| **Zookeeper** | Python library for parsing ZZT files (Museum of ZZT) | Format reference | MOZ-MAKE (listed under Essentials) |
| **zztjs**, **zzt-js**, **ZZT Ultra (HTML5)**, **dragonpup**, **FreeZZT/frezed**, **Freeze**, **Zap** (VB6) | Engine reimplementations or other editors | Reimplementations are **not** the real engine, so they are unsuitable for exact playtesting | GitHub search (bstreiff/zztjs, MaudDibb/zzt-js, Appetite4/git-ZZTUltra_html5, iamgreaser/dragonpup, isaacbrodsky/freeze, SaxxonPike/Zap); chiselapp FreeZZT |

**Web-based editors:** this search found no maintained, browser-based editor that writes 3.2-compatible worlds. Web tooling today is viewers (Museum of ZZT), players (Zeta HTML5) and engine reimplementations. This was a point-in-time search, so the claim is **UNVERIFIED** as exhaustive.

## A.5 UX conventions ZZT authors expect

Derived from A.1–A.3. Treat these as defaults to keep, even when adding mouse and GUI affordances.

| Convention | Origin |
|---|---|
| Screen: 80x25 CP437 cells, the 60x25 board on the left and a sidebar on the right. 8x14 EGA look. | ZZT; KevEdit; Zeta |
| Arrows move; **Space** plots or erases; **Tab** toggles draw mode; **Shift+arrows** draw (ZZT) or select (KevEdit) | ZZT, KevEdit |
| **F1/F2/F3** Item/Creature/Terrain menus with ZZT's single-letter shortcuts (F2 **O** = object, F3 **S** = solid wall …). **F4** text entry. | ZZT (A.1.6); KevEdit keeps them; zedit2 offers presets |
| **Enter** edits the tile under the cursor *and* copies it to the buffer. **Insert** picks up only (KevEdit, zedit2). | All three |
| **C** colour, **P** pattern, **B** boards, **I** board info, **S/L** save/load, **Q** quit, **H** help, **!** text editor, **T** transfer, **X** (ZZT) or **f** (KevEdit) flood fill | ZZT, KevEdit |
| A pattern buffer or backbuffer of recently used tiles | ZZT (5 + 1), KevEdit (resizable), zedit2 (buffers) |
| A sidebar or dialog stat editor with sliders, a character picker and a direction picker | ZZT, KevEdit |
| A ZZT-OOP code editor with command help on F1 and music preview | KevEdit |
| World name defaults to the filename. A world-info screen sets the starting board, inventory and flags. | KevEdit, zedit2 |
| One-key test in Zeta (**Alt-T** in both KevEdit and zedit2) | KevEdit, zedit2 |

## A.6 Pain points → what a modern editor should solve

| Pain point | Evidence | Modern solution |
|---|---|---|
| Accidental data loss (code erased, boards corrupted) | MOZ-MAKE; A.1.11 | Immutable document model, **undo/redo**, autosave history, never round-trip code through 50-char lines |
| Limited colours and elements | A.1.4, A.1.6 | Full 16 fg × 8 bg (+ blink) picker, every element placeable, with "non-standard" badges where ZZT's editor couldn't place it |
| Hard limits discovered only at runtime (`MAX_STAT` = 150, i.e. 150 stats plus the player = 151; 20,000-byte boards; 10 flags; `MAX_BOARD` = 100, i.e. boards 0..100 = 101) | REC:GAMEVARS.PAS (`MAX_STAT`, `TIoTmpBuf`, `MAX_FLAG`, `MAX_BOARD`) | Live budget meters per board and world. Block saves that exceed hard limits. |
| ZZT-OOP errors only show up in play ("ERROR: Bad command …") | REC:OOP.PAS › OopError, OopExecute | Linter: unknown commands or labels, `#send` targets, flag-count limit, **`#put` can never target row 25** (REC:OOP.PAS › OopExecute `'PUT'`: `(Y + deltaY) < BOARD_HEIGHT`), lines over 50 characters |
| World name ≠ filename breaks "play again" | KEV kwldinfo.hlp; REC:GAME.PAS › GameTitleLoop | Keep `Info.Name` locked to the export filename by default, with a warning when they diverge |
| Starting board is implicit | A.1.8 | Explicit "Start board" control |
| Navigating many boards; exits not reciprocal | ZE2 atlas and reciprocal exits | Atlas or map view, auto-reciprocal links, board reorder with reference fix-up |
| Hidden things (invisible walls, coloured empties, stats under tiles, off-board stats) | ZE2 *Show* modes, KEV Ctrl-O | Overlay toggles and a stats inspector |
| No mouse, block editing, gradients or image import | A.1.11 | Mouse painting, selection, copy/paste, gradient, image→ANSI conversion |
| Slow testing loop | KEV Alt-T, ZE2 Test world | **One-click playtest in the real engine** from any board, position and inventory (Part B) |

---

# Part B — Playtesting in the real engine

## B.1 Legal status and where to obtain ZZT 3.2

| Source | What it is | Terms | Notes |
|---|---|---|---|
| **Epic MegaGames, 1997** | Epic's ZZT page offered "Download the FULL version of ZZT now!" at `ftp://ftp.epicgames.com/games/zzt.zip`. Tim Sweeney's note on the same site says the source was lost in a crash. | No licence text was found on those pages. Secondary sources (Wikipedia/Wikimili) say the full version was made free on **1997-10-10** (**UNVERIFIED** date). The zip contains a `license.txt` whose content was **not** checked. | EPIC-1997; web search results |
| **Museum of ZZT `zzt.zip`** "ZZT v3.2 (Registered)" | Original EXE, DAT and worlds (TOWN, CAVES, DUNGEONS, CITY, TOUR, DEMO, …). Release date given as 1992-05-21. | The page states no licence. | MOZ-ZIP |
| **Reconstruction of ZZT, binary release** `RecOfZZT.zip` | ZZT.EXE byte-identical to 3.2, ZZT.DAT rebuilt from `DOC/*.HLP`, DEMO.ZZT, ZZT.CFG | **MIT**, "Based on a reconstruction of code from ZZT, Copyright 1991 Epic MegaGames, **used with permission**." | GitHub release v1.0 (2020-03-15); also linked from ZETA-SITE as the recommended file for distribution "including usage with the HTML5 port". MOZ-ABOUT says its MIT licence lets people include it freely with their worlds. |

**Recommendation:** bundle **only** the Reconstruction's `ZZT.EXE` and `ZZT.DAT` (and its `LICENSE.TXT` notice) with ZZT Game Creator for playtesting. Do not redistribute Epic's original worlds. Users can fetch `zzt.zip` themselves if they want them.

Differences between the Reconstruction's ZZT.DAT and the original, per REC:README and the repo tree:
- It adds `LICENSE.HLP`.
- It omits `END1–4.MSG`, the shareware exit nags.
- `ORDER.HLP`, which the in-game **F** key opens, is not among the `DOC/` files. When a name is not in ZZT.DAT, `TextWindowOpenFile` falls back to reading that file from the current directory, and `TextWindowDisplayFile` only opens a window when lines were loaded (REC:TXTWIND.PAS). The derived consequence is that **F** shows nothing unless an `ORDER.HLP` text file sits in the current directory. Whether the original DAT contains `ORDER.HLP` is **UNVERIFIED**.

None of this affects gameplay logic.

"Registered" in 3.2 is only the second line of `ZZT.CFG`. When it is non-empty, the configuration banner shows "Version 3.2" instead of "Shareware version 3.2", and the exit screen prints a thank-you instead of `GamePrintRegisterMessage` (REC:ZZT.PAS).

## B.2 ZZT.EXE command line and ZZT.CFG (authoritative: `REC:ZZT.PAS`)

Start-up order: `GameConfigure` reads ZZT.CFG and runs the input/video prompts, **then** `ParseArguments` runs. Command-line arguments therefore override ZZT.CFG.

### B.2.1 Arguments (`ParseArguments`)

| Argument | Effect | Source |
|---|---|---|
| `/T` (only the 2nd character is checked, upper-cased; `/t`, `/Txyz` also match) | `SoundTimeCheckCounter := 0; UseSystemTimeForElapsed := false`. This skips the start-up timer auto-detection (`SoundCheckTimeIntr`) and forces elapsed time to come from the INT 1Ch tick counter (`TimerTicks * 6` hundredths). | REC:ZZT.PAS; REC:SOUNDS.PAS › SoundHasTimeElapsed, SoundCheckTimeIntr |
| `/R` | `ResetConfig := true`. **Unused in 3.2** ("remnant from ZZT 3.0"). | REC:ZZT.PAS; REC:GAMEVARS.PAS comment |
| `/<other>` | Ignored | REC:ZZT.PAS |
| any other argument | `StartupWorldFileName := arg`. If `Length > 4` and the 4th-from-last character is `.`, the last 4 characters are stripped (**any** 3-letter extension). `.ZZT` is always appended at load. The last such argument wins. Stored in a `TString50`. | REC:ZZT.PAS; REC:GAME.PAS › GamePlayLoop (`WorldLoad(StartupWorldFileName, '.ZZT', true)`) |

Consequences:
- `ZZT FOO.SAV` loads **FOO.ZZT**. A `.SAV` file cannot be auto-loaded from the command line.
- A path such as `C:\X\FOO` works for the title load. **P** then reloads `World.Info.Name + '.ZZT'` from the *current directory* (B.5). The world must therefore live in the current directory.

### B.2.2 ZZT.CFG (`GameConfigure`)

| Line | Meaning |
|---|---|
| 1 | Startup world name (without extension). A leading `*` disables the editor (`EditorEnabled := false`) and is stripped. An empty line keeps the default `TOWN`. |
| 2 | Registration string. Non-empty means "registered" (cosmetic only, see B.1). |

The Reconstruction ships `ZZT.CFG` = `DEMO\r\nREGISTERED\r\n` (REC:RES/ZZT.CFG). Default world when there is no CFG and no argument: `TOWN` (REC:ZZT.PAS main block).

## B.3 What happens between launch and gameplay

### B.3.1 Start-up sequence

| Step | What ZZT does | Input required | Source |
|---|---|---|---|
| 1 | Reads ZZT.CFG; `InputInitDevices` detects joystick and mouse | — | REC:ZZT.PAS › GameConfigure; REC:INPUT.PAS |
| 2 | Prompt `Game controller:  K)eyboard,  J)oystick,  M)ouse?` (the J part only if a joystick was detected). The code shows it only if a joystick **or mouse** was detected, but `InputInitMouse` ends with `InputInitMouse := true` (overwriting the INT 33h result), so the mouse always counts as present and **this prompt always appears in 3.2**, on any machine or emulator. | **K** (or J/M). **Esc aborts ZZT.** Other keys are ignored. Read with `Crt.ReadKey`. | REC:INPUT.PAS › InputConfigure, InputInitMouse, InputInitDevices |
| 3 | **Unless the BIOS video mode is 7 (MDA):** prompt `Video mode: C)olor, M)onochrome?` | **C**. **Esc aborts ZZT.** Other keys are ignored. | REC:VIDEO.PAS › VideoConfigure |
| 4 | Parses arguments. `VideoInstall(80, Blue)`: INT 10h AX=1201h BL=30h (350 scan lines), then `TextMode(CO80)` | — | REC:ZZT.PAS; REC:VIDEO.PAS › VideoInstall |
| 5 | `GameTitleLoop` → `GamePlayLoop` with `JustStarted`. **About screen** (`ABOUT.HLP` text window). It is skipped if `ABOUT.HLP` is in neither ZZT.DAT nor the current directory. | **Enter** or **Esc** | REC:GAME.PAS › GamePlayLoop, GameAboutScreen; REC:TXTWIND.PAS › TextWindowDisplayFile |
| 6 | `WorldLoad(StartupWorldFileName, '.ZZT', titleOnly=true)`. On failure → `WorldCreate`. Then `BoardChange(0)`, which shows the title screen with the monitor. | — | REC:GAME.PAS |
| 7 | Title commands: **W** world list, **P** play, **R** restore `.SAV`, **A** about, **H** high scores, **E** editor (if enabled), **S** speed, **\|** debug prompt, **Q/Esc** quit | **P** | REC:GAME.PAS › GameTitleLoop |

So the minimal key script to reach gameplay is **K, C, Enter, P**. A stray **K** at step 3 is harmless, because VideoConfigure accepts only C, M and Esc. A stray **C** at step 2 is harmless, because InputConfigure accepts only K, J (if a joystick is present), M and Esc. The title loop reacts only to the keys in `ElementMonitorTick`'s set (Esc, A, E, H, N, P, Q, R, S, W, `|`). N exits the monitor loop but has no handler, so it does nothing (REC:ELEMENTS.PAS › ElementMonitorTick).

Step 2 always appears, under any emulator (see above). Zeta additionally reports a joystick as connected (`vfsg_has_feature` returns true for ids 1 and 2 in ZETA:web/src/emulator.js), so the prompt also lists J)oystick there. Zeta's `skip_kc` option (web) and `-t` option (native) send exactly **K, C, Enter** (`_zzt_key(107,0x25)`, `(99,0x2E)`, `(13,0x1C)`), all at once right after the engine is loaded (ZETA:web/src/emulator.js; ZETA:src/frontend_posix.c). K and C are consumed by `ReadKey` in steps 2–3, and the Enter waits in the BIOS buffer for the about screen.

### B.3.2 Key-buffer quirk: inject keys one at a time

`REC:INPUT.PAS › InputUpdate` drains the whole BIOS keyboard buffer into `InputKeyBuffer`. It returns the first character and then keeps only `Copy(InputKeyBuffer, Length(InputKeyBuffer) − 1, 1)`, which is a single character. In general, with N ≥ 2 characters buffered, the call returns character 1 and keeps only character N−1 for the next call. If 3 keys are queued, the 3rd is lost. If 2 keys are queued, the first is effectively returned twice and the second is lost. Extended keys count as one character, because a `#0` prefix plus scan code is stored as `Chr(scan or $80)`. **Derived rule:** injected keys that ZZT reads through `InputUpdate` (about screen, title screen, gameplay) must arrive **one at a time, separated by a delay**. The K and C at steps 2–3 are read with `Crt.ReadKey` and are not affected. zedit2 likewise injects **P** after a configurable delay (ZE2 help).

### B.3.3 How **P** loads the world, and how to choose the starting board

From REC:GAME.PAS › WorldLoad and GameTitleLoop:

1. The start-up `titleOnly` load reads the 512-byte header (including `World.Info`) and board 0 only. It then forces `BoardCount := 0`, `CurrentBoard := 0` and `IsSave := true`.
2. On **P**: `if World.Info.IsSave and not DebugEnabled then startPlay := WorldLoad(World.Info.Name, '.ZZT', false)`. **The file reloaded is named after the world name stored in the header, not the filename that was opened.** KEV:docs/kwldinfo.hlp documents the same behaviour, and 01-file-format.md §3.3 covers it too.
3. `ReturnBoardId := World.Info.CurrentBoard` comes from the reloaded header. Then `BoardChange(ReturnBoardId); BoardEnter`.
4. `BoardEnter` sets the board's re-entry point to stat 0's position (`StartPlayerX/Y`), shows the dark-room hint if relevant, and resets `BoardTimeSec := 0`.
5. `GameStateElement := E_PLAYER; GamePaused := true; GamePlayLoop(true)`. Play starts **paused**: the player blinks and "Pausing..." is shown. While paused, a direction key first calls the target tile's `TouchProc`. Play resumes **only if the target tile is `Walkable`**, and then the player **moves one step** onto it (`MoveStat(0, …)`). So unpausing always costs one step, and a player boxed in by non-walkable tiles cannot unpause by moving (REC:GAME.PAS › GamePlayLoop, `if GamePaused` branch). Unpausing sets `World.Info.IsSave := true` in memory, so after quitting to the title, **P** reloads from disk again. A playtest can therefore be restarted by pressing **Q** (answer **Y** to "End this game?") then **P**.

**Header offsets used for playtesting** (file offsets; derived from `REC:GAMEVARS.PAS › TWorldInfo` and `REC:GAME.PAS › WorldSave` (int16 version, int16 BoardCount, then `World.Info`); cross-checked with MW-ZZT and `01-file-format.md` §3.1):

| Offset | Field | Playtest use |
|---|---|---|
| 0 | Version marker (int16) = −1 (`FF FF`) | Written by `WorldSave` |
| 2 | BoardCount (int16) = number of boards − 1 | |
| 4 / 6 | Ammo / Gems (int16) | Starting inventory |
| 8–14 | Keys[1..7] (boolean) | Starting keys (blue … white) |
| 15 | Health (int16) | Must be > 0 (health ≤ 0 means immediate game over) |
| **17** | **CurrentBoard** (int16) | **Board where play starts** |
| 19 | Torches (int16) | |
| 21 | TorchTicks (int16) | Write 0 for a clean start (non-zero = a torch already lit) |
| 23 | EnergizerTicks (int16) | Write 0 for a clean start |
| 25 | unk1 (int16, unused) | 0 |
| 27 | Score (int16) | |
| **29 / 30–49** | **Name** (length byte + 20 chars) | **Must equal the playtest file's base name** |
| 50 + 21·(i−1) | Flags[i], i = 1..10 (`string[20]`, so 50..259) | Pre-set flags |
| 260 / 262 | BoardTimeSec / BoardTimeHsec (int16) | 0. `BoardEnter` resets BoardTimeSec anyway. |
| **264** | **IsSave** (boolean) | **0** for a .ZZT |
| 265–278 | unkPad (14 bytes) | 0 |
| 279–511 | Rest of the 512-byte header | 0 (`WorldSave` zero-fills with `FillChar`) |

Re-derived from `TWorldInfo` field order and sizes (integer = 2, boolean = 1, `string[20]` = 21; record size 275), plus 4 bytes (version and BoardCount) in front. Every offset above matches the earlier table.

### B.3.4 Techniques for "playtest from here", compared

| Technique | Works? | How | Caveats |
|---|---|---|---|
| **Header `CurrentBoard` in a temporary copy** | **Yes, recommended** | Write the board index at offset 17 of a temporary copy | The title screen still appears first and **P** is needed. Name and file stem must match. |
| **Move stat 0 on the target board** (start position) | **Yes** | In the copy, apply exactly what the built-in editor does for F1-**Z**: `BoardPrepareTileForPlacement(x,y)` then `MoveStat(0,x,y)` (REC:EDITOR.PAS; REC:GAME.PAS). This removes any non-player stat at the target and clears the target to Empty unless the element is `PlaceableOnTop`. `Under` takes the target tile, the old position gets the old `Under`, and the colour rules follow `MoveStat`. | `BoardEnter` makes this the re-entry point. Refuse targets outside 1..60 × 1..25. If a stat is removed, reproduce `RemoveStat` exactly: later stats shift down one index, and every `Leader`/`Follower` pointing at the removed index becomes −1 while those above it are decremented. **Also recompute `#bind` links**: on disk a bound stat stores `DataLen = −(index of the stat whose code it shares)` (REC:GAME.PAS › BoardClose/BoardOpen), so the shift invalidates those indices. If the removed stat owned code that others are bound to, the code must move to the first remaining sharer. |
| **Header inventory, keys, flags, score** | **Yes** | Overwrite the fields in the table above in the copy | Test-only. Never write them into the user's real world unless asked. |
| **Write a .SAV and use R** | Possible but clumsy | `.SAV` has the same format with `IsSave = 1` (01-file-format.md §7). **R** lists `*.SAV`, and selecting one starts play on `CurrentBoard` **without** calling `BoardEnter` (REC:GAME.PAS › GameTitleLoop `'R'`). | Cannot be named on the command line (B.2.1). Needs list navigation, and the list order (`FindFirst`) is **UNVERIFIED** under emulators. Useful for "resume from a captured save state". |
| **Run the built-in editor, then P** | Yes (in-memory) | Plays from memory starting on the board that was open | Not applicable, because we don't use the built-in editor |
| `+DEBUG` flag | No benefit | `DebugEnabled` makes **P** skip the reload, but after a `titleOnly` load only board 0 is in memory | Avoid |
| **In-game `?` debug prompt** (title screen: `\|`; editor: `?`) | Yes, for testers | Input field is 11 characters (`PROMPT_ANY`) and is upper-cased. A leading `+` or `-` sets or clears the flag named by the rest of the input (`WorldSetFlag` / `WorldClearFlag`, using one of the 10 flag slots). The rest of the input is **then also** checked as a command. Commands: `HEALTH` (+50), `AMMO` (+5), `KEYS` (all 7), `TORCHES` (+3), `TIME` (BoardTimeSec −30, i.e. 30 s more time), `GEMS` (+5), `DARK` (board becomes dark; `+DARK` is the same and also sets flag DARK), `-DARK` (board becomes lit; also clears flag DARK), `ZAP` (damages, then empties, the 4 neighbours of the player). After every entry `DebugEnabled := (flag DEBUG is set)`, so `+DEBUG` turns debug mode on (free memory shown in the sidebar as `m<bytes>`) and `-DEBUG` turns it off. Flags set this way live in `World.Info.Flags` and are saved with the game. | Real 3.2 feature (REC:GAME.PAS › GameDebugPrompt, GameUpdateSidebar; ELEMENTS.PAS › ElementPlayerTick `'?'`; GAME.PAS › GameTitleLoop `'\|'`). `DARK` is **not** a toggle. Show a cheat-sheet in the playtest UI. |

### B.3.5 Playtest-copy recipe (what the editor does on "Playtest")

1. Clone the in-memory world model. Never modify the user's document.
2. Choose an 8.3-safe stem, e.g. `ZGCTEST` (A–Z/0–9, ≤ 8 characters). Set header **Name** = `ZGCTEST`.
3. Set **CurrentBoard** = the chosen board, and **IsSave** = 0.
4. Optionally: move stat 0 to the chosen (x, y) on that board (B.3.4), and apply inventory, keys and flag overrides with Health ≥ 1. Zero `TorchTicks` and `EnergizerTicks` (offsets 21 and 23) unless the test deliberately starts with a lit torch or active energizer. Remember the first move after **P** both unpauses and steps the player one tile (B.3.3 step 5).
5. Serialise with the normal writer, enforcing the per-board 20,000-byte limit (01-file-format.md §4.10).
6. Emulator file system: `ZZT.EXE`, `ZZT.DAT` (Reconstruction), `ZGCTEST.ZZT`, and `ZZT.CFG` = `ZGCTEST\r\nREGISTERED\r\n`. Prefixing line 1 with `*` hides the built-in editor so testers can't open it. Including a CFG makes start-up deterministic and mirrors the Reconstruction's own CFG.
7. Run `ZZT.EXE ZGCTEST.ZZT`. Inject **K, C, Enter**, then after a delay **P** (B.3.2).
8. Optionally afterwards: read back `SAVED.SAV` (default save name, REC:ZZT.PAS `SavedGameFileName := 'SAVED'`) and `ZGCTEST.HI` from the emulator so the user can inspect them.

## B.4 Emulators

### B.4.1 Zeta (asie) — recommended

| Item | Fact | Source |
|---|---|---|
| What | "a small emulator, implementing a fraction of a DOS-compatible environment just large enough to run ZZT and Super ZZT". It executes the real `ZZT.EXE`. | ZETA:README.md |
| Licence | **MIT**, © 2018–2026 Adrian Siekierka. Relicensed to MIT in beta 24. The author offers other terms on request. | ZETA:LICENSE; ZETA-SITE |
| Current builds | Desktop 1.2.1 (Win32/Win64 1.2.1a, Linux x64/AArch64, macOS unsigned). **HTML5 build: `zeta86-1.2.0-web.zip`**. Source `zeta86-1.2.1-src.tar.xz`. The primary Git repository is on Codeberg (linked from ZETA-SITE). The GitHub mirror has releases only up to 1.1.4. | ZETA-SITE; GitHub releases API |
| Web build artefacts | `zeta_loader.js` loads `zeta_native.js` (Emscripten `MODULARIZE`, `EXPORT_NAME="ZetaNative"`, separate `.wasm` since `SINGLE_FILE` is not set), `uzip.min.js` and `zeta.min.js` from `options.path`. It also uses `loading.png`. | ZETA:web/res/zeta_loader.js; ZETA:meson.build; ZETA:web/src/index.js |
| Museum of ZZT | Uses a dedicated build, **zeta-z2** ("The Museum of ZZT build of the 'Zeta' specialized emulation core") | `https://github.com/asiekierka/zeta-z2` |

**Web API** (`ZetaLoad(options, callback)`; callback `(emulator, error)`; from ZETA:web/res/README.md and web/src/index.js):

| Option | Meaning |
|---|---|
| `render.canvas` (required) | Canvas element, at least 640x350. Integer scaling is automatic; CSS only scales the texture. |
| `path` (required) | URL directory of the Zeta engine files |
| `files` (required) | Array of entries. `{type:"zip", url, filenameMapper?, filenameFilter?}`, `{type:"file", url, filename}`, or **`{type:"array", filename, data}`** (in-memory bytes). Entries are `readonly` by default, use upper-case 8.3 names, and are matched case-insensitively. |
| `arg` | Argument string for `ZZT.EXE`. Ignored if `commands` is given. If absent, Zeta passes the first `*.zzt` it finds. |
| `commands` | Run executables in order, e.g. a font TSR then ZZT. The last one is the engine. |
| `storage` | `{type:"auto"\|"localstorage"\|"indexeddb", database}`. If omitted, writes go to RAM only. |
| `engine.skip_kc` | Press **K, C, Enter** at start |
| `engine.charset` / `lock_charset`, `engine.palette` / `lock_palette` | Initial charset (**8x14 only**, filename or `.chr` byte array) and palette (filename, or `{min, max, colors[16]}` with RGB triples or `#RRGGBB` strings), optionally locked |
| `render.type` | `"auto"` (preferred) or `"canvas"` |
| `render.charset_override` | URL of a PNG (16x16 characters) that overrides the engine's charset for display |
| `engine.memory_limit` (64–640 KB), `engine.extended_memory_limit` | Memory limits |
| `render.blink_cycle_duration` | Default **0.534 s**. `0` disables blinking (low colours). `−1` disables blinking with high-intensity backgrounds. |
| `render.style` | "1991", "1994", "1999" or "2002" rendering presets |
| `audio.{bufferSize, sampleRate, noteDelay, volume}` | Audio settings. Zeta's own default volume is **0.05** (`volume \|\| .05` in zeta.min.js, so 0 also means the default; playtest.js calls `setVolume` explicitly for that reason). 0.2 is the Museum of ZZT's configured value, not Zeta's default. |

Public methods: `getFile(name)`, `listFiles()`, `loadCharset()`, `loadPalette()`, `setBlinkCycleDuration()`, `setVolume()`. DOM event: `zetaResolutionChanged`. F11 opens an options menu (MOZ-SRC play-zeta.html).

**Key injection is not part of the documented API.** The emulator object exposes the WASM module as `emulator.emu`, and `skip_kc` itself calls `emu._zzt_key(charCode, scanCode)` / `emu._zzt_keyup(scanCode)` (ZETA:web/src/emulator.js). For **P**: `_zzt_key(112, 0x19)` (scancode from ZETA:web/src/keymap.js: `qwertyuiop` start at 16, so `p` = 25 = 0x19). Relying on this underscore-prefixed internal is **UNVERIFIED as a stable API**. Pin the Zeta version. The fallback is to ask the user to press **P**. Keyboard events are only taken while the canvas is focused (`event.target == element`), and Zeta sets `canvas.contentEditable = true`.

**Native CLI** (`zeta86`; ZETA:src/frontend_posix.c › posix_zzt_help):

| Flag | Meaning |
|---|---|
| `-b` | Disable blinking, enable bright backgrounds |
| `-d` | Developer mode |
| `-D <ms>` | Per-note delay (fractions allowed) |
| `-e <cmd>` (repeatable) | Execute a command. By default `ZZT.EXE` or `SUPERZ.EXE` runs. |
| `-h` | Help |
| `-l <type:format:file>` (repeatable) | Load asset: `charset:chr` (8x*N*, 256 chars) or `palette:pal` / `palette:pld`. Prefix the type with `!` to lock it. |
| `-m <KB>` / `-M <KB>` | Memory / extended-memory limit |
| **`-t`** | **World testing mode: skip K, C, ENTER** |
| `-V <0-100>` | Starting volume |
| `[world file]` | Passed to ZZT if it exists in the VFS |

The VFS root is the **current working directory** (`init_posix_vfs("", developer_mode)`). ZZT.EXE must be there. There is no CLI option to press **P**. zedit2 sends it to the Zeta window after a delay (ZE2 help).

**How the Museum of ZZT embeds it** (MOZ-SRC:museum_site/templates/museum_site/play-zeta.html; templatetags/site_tags.py › zeta_load):
- `<canvas id="zzt_canvas" width=640 height=350>`, with `/static/zeta86/zeta_loader.js` loaded and `ZetaLoad(config, cb)` called.
- The config sets `path: "/static/zeta86/"` and `files` = an engine zip (e.g. `zzt.zip`, chosen per config) plus `{type:"zip", url:<world download URL>}` for each world zip. It sets `storage: {type:"auto", database:<per-config save-storage id>}` and `render.canvas` (passed as a selector string), plus charset, palette, blink and audio from a DB config. One example is blink 0.534 with buffer 2048 at 48 kHz, note delay 1, volume 0.20 (MOZ-SRC:museum_site/fixtures/zeta_config.json).
- The page offers zoom 1x/2x by resizing the canvas, a pop-out window, fullscreen, and "Set screenshot" via `canvas.toDataURL()`.

### B.4.2 DOSBox family

| Emulator | Licence | Useful for us | Source |
|---|---|---|---|
| **DOSBox** 0.74-3 | GPL-2.0 | `dosbox -c "<cmd>" … -exit`. Effectively unmaintained (0.74-3 was a security release). | dosbox.com; SourceForge `COPYING` |
| **DOSBox Staging** | GPL-2.0-or-later | `--working-dir`, `--noprimaryconf`, `--nolocalconf`, repeated `-c <cmd>`, `--exit` (exit after `-c` commands and autoexec), `--machine ega\|svga_s3…`, `--set section.prop=value`. **`AUTOTYPE [-w WAIT] [-p PACE] BUTTONS`** types keys into the running program. WAIT ≤ 30 s (default 2). PACE ≤ 10 s (default 0.5). `,` adds an extra pace delay. | STAGING |
| **DOSBox-X** | GPL-2.0 | Has an `AUTOTYPE` command ported from Staging. Its flags are assumed to match Staging (**UNVERIFIED**). | `src/dos/dos_programs.cpp` in joncampbell123/dosbox-x |

The Museum of ZZT discourages DOSBox for ZZT play, citing input and audio problems (MOZ-ABOUT). REC:README lists DOSBox as an acceptable alternative. See Part F.

Example one-shot launch with DOSBox Staging (temp dir `T` holds ZZT.EXE, ZZT.DAT, ZZT.CFG, ZGCTEST.ZZT):

```
dosbox --noprimaryconf --nolocalconf --working-dir "T" ^
  -c "mount c \"T\"" -c "c:" ^
  -c "autotype -w 2 -p 0.6 k c enter , p" ^
  -c "zzt ZGCTEST" --exit
```

The button names (`k`, `c`, `enter`, `p`) follow the examples in the AUTOTYPE help text. The exact timing needed to land **P** after the title screen appears is **UNVERIFIED**. Make WAIT and PACE user-tunable.

### B.4.3 js-dos

| Item | Fact | Source |
|---|---|---|
| Licence | **GPL-2.0** (npm `js-dos`; DOSBox-based) | npm registry metadata |
| Version | npm `latest` = **8.5.4**. The repo's default branch is `8.xx`. Backends are `dosbox` and `dosboxX`. | npm; GitHub API; JSDOS player-api |
| Usage | CDN: `https://v8.js-dos.com/latest/js-dos.css` and `.../js-dos.js`, then `Dos(element, options)` | JSDOS dos-api |
| No-bundle mounting | `dosboxConf` string (with `[autoexec]`, e.g. `mount c .` / `c:`) plus **`initFs: [{ path, contents: Uint8Array }, …]`** | JSDOS run-without-bundle |
| Options | `url`, `dosboxConf`, `jsdosConf`, `initFs`, `autoStart`, `backend`, `backendLocked`, `workerThread`, `kiosk` (hides UI), `pathPrefix` (where emulator files are deployed; for self-hosting), `fsChanges`, `onEvent` | JSDOS player-api |
| Command interface | Received through `onEvent("ci-ready", ci)`. Methods include `simulateKeyPress(...codes)`, `sendKeyEvent(code, pressed)`, `fsReadFile`, `fsWriteFile`, `screenshot`, `pause`/`resume`, `mute`, `exit`, `persist`. Key codes: Latin letters and digits use their ASCII values; Enter = 257, Esc = 256, ↑ = 265, ← = 263. | JSDOS command-interface |
| Caveats | Heavier than Zeta (a full DOSBox). Has cloud and UI features to disable (`kiosk`, `setNoCloud`). Assets load from the js-dos CDN unless `pathPrefix` points to self-hosted files. The exact npm `dist` paths are **UNVERIFIED**. Embedding a GPL-2.0 library in our web app may oblige us to license the combined distributed JavaScript under the GPL. That is a **legal assessment to confirm**, not a fact. | — |

### B.4.4 Comparison

| | Zeta (web) | Zeta (native) | DOSBox Staging | js-dos |
|---|---|---|---|---|
| Runs the real ZZT.EXE | Yes | Yes | Yes | Yes |
| Licence | MIT | MIT | GPL-2.0+ | GPL-2.0 |
| Embeddable in a browser | **Yes** | — | No | Yes |
| Feed world bytes without a server | **`{type:"array"}`** | Temp dir | Temp dir | `initFs` |
| Start-up keys K, C, Enter | `skip_kc` | `-t` | AUTOTYPE | `simulateKeyPress` |
| Inject **P** | Internal `_zzt_key` | None (OS-level injection, as zedit2 does) | AUTOTYPE | `simulateKeyPress` |
| Read saves back | `getFile` | Temp dir | Temp dir | `fsReadFile` |
| Community default for ZZT | **Yes** (Museum of ZZT, REC:README) | Yes | Discouraged by MOZ-ABOUT | — |

## B.5 Recommended integration

### B.5.1 Best in-browser path: embedded Zeta web build

1. Vendor `zeta86-1.2.0-web.zip` (MIT) and the Reconstruction's `ZZT.EXE` and `ZZT.DAT` (MIT) as static assets. Show both licences on the About/Licenses page.
2. Host Zeta in a **same-origin `<iframe>` playtest page**. Zeta installs global key listeners and has no documented teardown, so **reload the iframe for every playtest** and pass the world bytes in with `postMessage`.
3. In the iframe:

```js
// playtest.html (inside iframe). `msg` comes from the editor via postMessage.
function startPlaytest(msg /* { worldBytes: Uint8Array, stem: "ZGCTEST", autoP: true } */) {
  const canvas = document.getElementById("zeta_canvas");           // <canvas width=640 height=350>
  const cfg = new TextEncoder().encode(`*${msg.stem}\r\nREGISTERED\r\n`);
  ZetaLoad({
    render: { canvas },
    path: "./zeta/",                                                // zeta_loader.js, zeta_native.js/.wasm, zeta.min.js, uzip.min.js, loading.png
    arg: msg.stem + ".ZZT",
    engine: { skip_kc: true },                                      // K, C, Enter
    files: [
      { type: "file",  url: "./engine/ZZT.EXE", filename: "ZZT.EXE" },
      { type: "file",  url: "./engine/ZZT.DAT", filename: "ZZT.DAT" },
      { type: "array", filename: "ZZT.CFG", data: cfg },
      { type: "array", filename: msg.stem + ".ZZT", data: msg.worldBytes },
    ],
    // no `storage`: saves and high scores stay in RAM for this session only
  }, (zeta, err) => {
    if (!zeta) { parent.postMessage({ type: "playtest-error", err: String(err) }, "*"); return; }
    canvas.focus();
    if (msg.autoP) setTimeout(() => {           // delay so Enter and P are not buffered together (B.3.2)
      zeta.emu._zzt_key(112, 0x19);             // 'p' (internal API, pin the Zeta version)
      zeta.emu._zzt_keyup(0x19);
    }, 1000);                                   // tune; expose as a setting like zedit2 does
    window.zeta = zeta;                         // for "Import save": zeta.getFile("SAVED.SAV")
  });
}
```

4. The editor builds `worldBytes` with the playtest-copy recipe (B.3.5). It offers **Playtest world** (start board as authored), **Playtest from this board**, and **Playtest from here** (cursor position), with an optional "start with inventory/flags" panel.
5. Show a side panel listing ZZT's in-game keys and the `?` cheat commands (B.3.4).

### B.5.2 Best desktop path

- If the app is a desktop wrapper (Electron or Tauri), **reuse the same embedded Zeta web playtest**. Behaviour is identical and there is nothing extra to install.
- Also offer **"Open in external Zeta"**: write the four files into a fresh temp directory and spawn `zeta86 -t ZGCTEST.ZZT` with `cwd` = that directory. The user presses **P**; Zeta has no CLI option for it. Clean up the directory when the process exits, as zedit2 does.
- Optionally offer **"Open in DOSBox Staging"** using the AUTOTYPE command line in B.4.2 for fully automatic start. It is GPL, but it runs as a separate program and is not linked, so it is not bundled.
- js-dos is a fallback only if a full DOSBox inside the browser is needed. Check the GPL implications first.

---

# Part C — Rendering assets

## C.1 Geometry ZZT actually uses

- ZZT calls INT 10h **AX=1201h, BL=30h** (select **350** scan lines for text modes) before `TextMode(CO80)` (REC:VIDEO.PAS › VideoInstall). On EGA with an Enhanced Color Display that is 80x25 text with **8x14** cells, **640x350** pixels. On VGA the call gives 350-line text with 14-scan-line cells and the BIOS uses its own 8x14 ROM font; whether the VGA cell is 8 or 9 pixels wide in this mode is **UNVERIFIED** (02-elements.md §14.5). Render **8x14 / 640x350** as the reference look, which is also what Zeta draws. Whether the VGA 8x14 glyphs differ visibly from EGA 8x14 for ZZT's characters is **UNVERIFIED** (INT10H lists both "IBM EGA 8x14" and "IBM VGA 8x14" as separate fonts).
- Zeta renders 640x350 with an EGA 8x14 font (`fonts/pc_ega.png`, built via `font2raw.py … 8 14`; ZETA:meson.build). Museum of ZZT canvases are 640x350.
- ZZT never disables blinking: VIDEO.PAS has no INT 10h AX=1003h call. **Attribute bit 7 = blink.** Backgrounds are limited to colours 0–7. The editor's default preview must therefore blink. A "high-intensity background" mode is non-authentic and preview-only (Zeta `-b`, zedit2 "Blinking" off).
- Layout: board view = columns 0–59, sidebar = 60–79 (REC:GAME.PAS, sidebar writes at x ≥ 60).

## C.2 Font sources (CP437, 8x14 and 8x16)

| Source | Format | Licence | Fit |
|---|---|---|---|
| **int10h Ultimate Oldschool PC Font Pack v2.2**: "IBM EGA 8x14", "IBM VGA 8x14", "IBM VGA 8x16" (also 9x14, 9x16, -2x) | `.ttf` (Px437/PxPlus outlines, Mx mixed), `.fon`, `.otb` bitmap, `.woff` "Web437" webfonts. Archives `oldschool_pc_font_pack_v2.2_FULL.zip` (all formats) and `…_web.zip` (.woff). | **CC BY-SA 4.0**. Attribution "VileR" plus a link to int10h.org. Adaptations must stay CC BY-SA. The author's view: raw bitmap typefaces are not copyrightable in the US; the font *files* are. | Best-documented source. Use Web437 `.woff` for UI text (code editor, menus) and convert to raw bitmaps for the canvas. |
| **pcface** (npm `pcface@0.3.0`, MIT code) | Ready-made JS arrays: `out/oldschool-ega-8x14/fontlist.js` (`PC_FACE_OLDSCHOOL_EGA_8X14_FONT_LIST`, 256 × 14 row bytes, bit 7 = leftmost pixel) and `out/oldschool-vga-8x16/…`. Also `fontmap.js`. | Bitmap arrays derived from int10h: **GPL-3.0 or CC BY-SA 4.0**, your choice. Modern DOS 8x16 arrays (not IBM-exact): MIT or CC0. | **Fastest route to exact EGA 8x14 bitmaps in JS.** Choose CC BY-SA 4.0 and credit VileR and pcface. |
| **Zeta `fonts/pc_ega.png`** | 256x112 PNG, 32 x 8 grid of 8x14 glyphs. `font2raw.py` is called with format `a`; its pixel convention is **UNVERIFIED**, so read the script before converting. | Inside the MIT-licensed Zeta repo. No separate font licence is stated. That the underlying IBM glyphs are uncopyrightable is **UNVERIFIED** legal reasoning. | MIT alternative, and it is exactly what the playtest emulator renders |
| Museum of ZZT `file-viewer/res/charset/cp437.png` | PNG atlas | MIT repo | Alternative (dimensions not checked) |
| KevEdit `src/display/default.chr` | Raw CHR | GPL-2.0 repo | Avoid (copyleft) |
| Modern DOS 8x16 (via pcface) | Arrays | CC0 / MIT | Public domain, but **not** IBM-identical and only 8x16 |

## C.3 Getting glyphs into a canvas renderer

**Canonical in-memory format:** `Uint8Array(256 * cellH)`, glyph-major, one byte per row, **bit 7 = leftmost pixel**. This is the same layout as MegaZeux/Zeta `.chr` files ("8x[height], 256 chars", ZETA frontend help) and as pcface arrays. A user-supplied custom charset can later be loaded into the preview from a `.chr` without conversion. The real 3.2 engine cannot load custom charsets by itself.

Loading:
- **pcface**: `const font = Uint8Array.from(PC_FACE_OLDSCHOOL_EGA_8X14_FONT_LIST.flat());`
- **PNG atlas** (Zeta or MoZ): draw it to an offscreen canvas, then `getImageData`. Glyph `i` is at `((i % 32) * 8, Math.floor(i / 32) * 14)`. Set bit `7 − x` of row `y` when the pixel is "on".
- **int10h `.fon` or `.otb`**: convert offline once (e.g. with pcface's Python CLI, `pcface -s 14 Px437_IBM_EGA_8x14.ttf out/ega-8x14/`) and commit the resulting `.chr`/JSON with its CC BY-SA notice.

**Renderer** (a software blit into one `ImageData`, then integer upscale with CSS `image-rendering: pixelated`):

```js
// cells: Uint16Array(80*25), value = (attr << 8) | char. font: Uint8Array(256*cellH). blinkOn: current blink phase.
const RGB = [0x000000,0x0000AA,0x00AA00,0x00AAAA,0xAA0000,0xAA00AA,0xAA5500,0xAAAAAA,
             0x555555,0x5555FF,0x55FF55,0x55FFFF,0xFF5555,0xFF55FF,0xFFFF55,0xFFFFFF];
const ABGR = RGB.map(c => 0xFF000000 | ((c & 0xFF) << 16) | (c & 0xFF00) | (c >>> 16)); // little-endian ImageData

function blitScreen(ctx, cells, font, cellH, blinkOn) {
  const W = 80 * 8, H = 25 * cellH;
  const img = ctx.createImageData(W, H), px = new Uint32Array(img.data.buffer);
  for (let cy = 0; cy < 25; cy++) for (let cx = 0; cx < 80; cx++) {
    const v = cells[cy * 80 + cx], ch = v & 0xFF, attr = v >>> 8;
    const bg = ABGR[(attr >> 4) & 7];
    const fg = ((attr & 0x80) && !blinkOn) ? bg : ABGR[attr & 0x0F];   // blink bit hides the glyph in the off phase
    for (let r = 0; r < cellH; r++) {
      const bits = font[ch * cellH + r];
      let o = (cy * cellH + r) * W + cx * 8;
      for (let b = 7; b >= 0; b--) px[o++] = (bits >> b) & 1 ? fg : bg;
    }
  }
  ctx.putImageData(img, 0, 0);
}
```

A full 640x350 redraw is 224,000 pixel writes, which is cheap. Redraw dirty cells only if needed. A WebGL alternative uploads the font as a 1-bit texture plus a per-cell `(char, attr)` texture and does the lookup in a fragment shader. Blink period: Zeta defaults to a 0.534 s full cycle (ZETA:web/res/README.md). The exact hardware rate in 350-line mode is **UNVERIFIED**.

For text shown *outside* the canvas (code editor, element lists), use the int10h **Web437_IBM_EGA_8x14** webfont with CP437→Unicode mapping. Control codes 0x01–0x1F must map to their graphic glyphs (☺ ☻ ♥ …). Map back to CP437 bytes when saving.

## C.4 The 16-colour palette

Values below are Zeta's default palette. `zzt_load_palette_default` builds the 64-entry EGA DAC with primary bits = `0xAA` and secondary bits = `0x55`, and maps the 16 attributes through `ega_palette_lut = {0,1,2,3,4,5,20,7,56,57,58,59,60,61,62,63}` (ZETA:src/zzt.c). The values computed from that code match the canonical CGA/EGA RGBI palette.

| Idx | Name | ZZT key/door name (REC:GAME.PAS `ColorNames`, idx 9–15) | EGA DAC # | Hex | R,G,B | 6-bit VGA DAC (R,G,B) |
|---|---|---|---|---|---|---|
| 0 | Black | — | 0 | `#000000` | 0,0,0 | 00,00,00 |
| 1 | Blue | — | 1 | `#0000AA` | 0,0,170 | 00,00,2A |
| 2 | Green | — | 2 | `#00AA00` | 0,170,0 | 00,2A,00 |
| 3 | Cyan | — | 3 | `#00AAAA` | 0,170,170 | 00,2A,2A |
| 4 | Red | — | 4 | `#AA0000` | 170,0,0 | 2A,00,00 |
| 5 | Magenta | — | 5 | `#AA00AA` | 170,0,170 | 2A,00,2A |
| 6 | Brown | — | 20 | `#AA5500` | 170,85,0 | 2A,15,00 |
| 7 | Light grey | — | 7 | `#AAAAAA` | 170,170,170 | 2A,2A,2A |
| 8 | Dark grey | — | 56 | `#555555` | 85,85,85 | 15,15,15 |
| 9 | Light blue | Blue | 57 | `#5555FF` | 85,85,255 | 15,15,3F |
| 10 | Light green | Green | 58 | `#55FF55` | 85,255,85 | 15,3F,15 |
| 11 | Light cyan | Cyan | 59 | `#55FFFF` | 85,255,255 | 15,3F,3F |
| 12 | Light red | Red | 60 | `#FF5555` | 255,85,85 | 3F,15,15 |
| 13 | Light magenta | Purple | 61 | `#FF55FF` | 255,85,255 | 3F,15,3F |
| 14 | Yellow | Yellow | 62 | `#FFFF55` | 255,255,85 | 3F,3F,15 |
| 15 | White | White | 63 | `#FFFFFF` | 255,255,255 | 3F,3F,3F |

- The 6-bit column is derived: `0xAA ↔ 0x2A`, `0x55 ↔ 0x15`, `0xFF ↔ 0x3F`, using Zeta's `x*255/63` conversion in `zzt_load_ega_palette`. Emulators that scale with `x<<2` instead give `0x54/0xA8/0xFC`. **Use the 0x55/0xAA/0xFF values** so the editor matches the Zeta playtest.
- Zeta also has non-default styles: "1991" (IBM 5153 CGA monitor colours) and "2002" (a "bad" Windows-style palette) (ZETA:src/zzt.c). Do not use them as the default.

---

# Part D — The Reconstruction of ZZT

| Item | Fact | Source |
|---|---|---|
| What | Reverse-engineered recreation of the Turbo Pascal source of **ZZT 3.2**, "the last official release". Built with Turbo Pascal 5.5 plus LZEXE 0.91, it produces a ZZT.EXE "byte-for-byte identical" to 3.2's. | REC:README |
| Licence | **MIT**, © 2020 Adrian Siekierka, "Based on a reconstruction of code from ZZT, Copyright 1991 Epic MegaGames, used with permission." Exceptions: `TOOLS/LZEXE.DOC` and `TOOLS/LZEXE.EXE` (Fabrice Bellard's freeware, not for sale; the README adds that as of May 2025 this LZEXE version appears to have MIT-licensed source code); `MISC/relocfix.py` (0-clause BSD). | REC:LICENSE.TXT; REC:README |
| Release | GitHub release **v1.0** (2020-03-15) with `RecOfZZT.zip` (ZZT.EXE, ZZT.DAT, DEMO.ZZT, ZZT.CFG, LICENSE.TXT; per BUILD.BAT's DIST step) | GitHub releases API; REC:BUILD.BAT |
| Version string | `GameVersion := '3.2'` | REC:ZZT.PAS › GameConfigure |
| `unk*` identifiers | Unused variables kept for byte-identical layout. They matter in serialised records such as `TStat`. | REC:README |
| Free Pascal | Possible with changes: i8086 Large model, `-Mtp -WmLarge`, rewrite of `inline()` code in VIDEO.PAS, a SOUNDS.PAS patch. The binary grows by about 40 KB. | REC:README |

**Source tree** (from the GitHub tree API; one line per file):

| Path | Contents |
|---|---|
| `SRC/ZZT.PAS` | Main program. `ParseArguments` (`/T`, `/R`, world name), `GameConfigure` (ZZT.CFG, controller and video prompts, start-up banner), world-description table for the W menu, start-up and shutdown. |
| `SRC/GAMEVARS.PAS` | Global constants (MAX_STAT 150, MAX_BOARD 100, MAX_FLAG 10, board 60x25, header 512, element IDs 0–53), records (`TTile`, `TStat`, `TBoardInfo`, `TWorldInfo`, `TBoard`, `TWorld`, `TElementDef`), and global state |
| `SRC/GAME.PAS` | Engine core: board RLE (`BoardClose`/`BoardOpen`), `WorldLoad`/`WorldSave`, `WorldCreate`/`BoardCreate`, tile drawing and transitions, sidebar prompts, stat management (`AddStat`, `RemoveStat`, `MoveStat`), damage and shooting, `GamePlayLoop` (tick scheduler), `GameTitleLoop`, debug prompt, `ColorNames` |
| `SRC/ELEMENTS.PAS` | Per-element Tick/Touch/Draw procedures (player, creatures, conveyors, bombs, transporters, …), `ElementMove`/`ElementPushablePush`, `InitElementDefs` (element table, editor categories and shortcuts, parameter prompts, editor patterns), `InitEditorStatSettings` |
| `SRC/OOP.PAS` | ZZT-OOP interpreter: tokenizer, directions, conditions, label search, `#send`, flags (`WorldSetFlag`, …), `OopExecute` (all commands) |
| `SRC/EDITOR.PAS` | Built-in world editor (`EditorLoop` and helpers), board info and transfer, stat editing, flood fill, high-score load, save and display, board selector |
| `SRC/TXTWIND.PAS` | Text windows: scrolling viewer, selection and hyperlinks, the line editor used for code and `.HLP`, ZZT.DAT resource loading, printing |
| `SRC/SOUNDS.PAS` | PC-speaker sound queue, note and drum tables, `#play` string parser (`SoundParse`), INT 1Ch timer handler, elapsed-time logic (`SoundHasTimeElapsed`) |
| `SRC/INPUT.PAS` | Keyboard, joystick and mouse input (`InputUpdate` and its 2-key buffer quirk), joystick calibration, controller prompt |
| `SRC/VIDEO.PAS` | Text-mode output (CO80, CO40, BW80, BW40 writers in inline machine code), `VideoConfigure` (colour/mono prompt), `VideoInstall` (350-line mode), cursor and border control |
| `SRC/KEYS.PAS` | Shift, Ctrl, Alt and NumLock state via INT 16h AH=02h |
| `DOC/*.HLP` | Help text packed into ZZT.DAT: ABOUT, GAME, EDITOR, CREATURE, ITEM, TERRAIN, INFO, LANG, LANGREF, LANGTUT, plus LICENSE (new). END1–4.MSG are not present. |
| `RES/DEMO.ZZT`, `RES/ZZT.CFG` | Official demo world. CFG = `DEMO` / `REGISTERED`. |
| `TOOLS/DATPACK.PAS` | Builds or extracts ZZT.DAT (`/C` create, used by BUILD.BAT) |
| `TOOLS/LZEXE.EXE`, `LZEXE.DOC` | EXE compressor used to match the original binary |
| `MISC/relocfix.py` | Fixes relocation-table segments after LZEXE decompression (not part of the build) |
| `BUILD.BAT` | Builds DATPACK, then ZZT.DAT, then ZZT.EXE (`TPC /B /GD`), runs LZEXE, and copies to `DIST/` |
| `LICENSE.TXT`, `README.MD`, `.gitignore` | Licence and docs |

---

# Part E — Recommendations

1. **Engine for playtesting:** the Reconstruction's `ZZT.EXE` and `ZZT.DAT` (MIT, byte-identical to 3.2), bundled with the app along with its licence text. Do not bundle Epic's original worlds.
2. **In-browser playtest:** **Zeta web 1.2.0** (MIT) in a reload-per-run iframe, fed with `{type:"array"}` files, `skip_kc: true`, and a delayed **P** via `emu._zzt_key(112, 0x19)` behind a setting. Fall back to "press P" if the internal call breaks. Read back saves with `getFile`. Pin the Zeta version and keep a smoke test that boots `DEMO.ZZT`.
3. **Desktop playtest:** reuse the embedded Zeta web build. Offer "Open in Zeta" (`zeta86 -t STEM.ZZT`, cwd = temp dir) and optionally "Open in DOSBox Staging" with AUTOTYPE. Treat js-dos only as a GPL fallback.
4. **Playtest-from-here:** generate a temporary copy with header Name = file stem, CurrentBoard = chosen board, IsSave = 0, stat 0 moved using the built-in editor's placement semantics, and optional inventory, key and flag overrides. Add a `ZZT.CFG` (`*STEM` / `REGISTERED`). Never touch the user's document.
5. **Exporter invariants** (the "P reload" trap): default `Info.Name` = export filename stem (≤ 8 characters, 8.3-safe), `IsSave = 0`, explicit start board, and a warning when name ≠ filename.
6. **Rendering:** 80x25 cells of **8x14**, 640x350 base, integer scaling, blink on by default (0.534 s cycle to match Zeta). Use the **EGA 8x14** glyphs from **pcface** (`oldschool-ega-8x14`, CC BY-SA 4.0, credit VileR/int10h and pcface) or Zeta's `pc_ega.png` (MIT repo). Offer VGA 8x16 (`oldschool-vga-8x16`) only as an optional zoomed UI font. Palette = C.4 hex values.
7. **UX:** keep ZZT and KevEdit keyboard conventions (A.5). Add mouse, undo/redo, selection and copy/paste, a full colour picker, an atlas view, auto-reciprocal exits, a stats inspector, limit meters (151 stats, 20,000-byte boards, 10 flags, 101 boards), and a ZZT-OOP linter (unknown commands and labels, `#put` on row 25, lines over 50 characters, missing trailing CR).
8. **Licensing hygiene:** do not copy KevEdit (GPL) code or assets. zedit2 code is MIT, but reimplement rather than copy. Keep CC BY-SA font files as separate assets with their notice.

---

# Part F — Disagreements and UNVERIFIED items

### F.1 Disagreements and clarifications between sources

| Topic | Source A | Source B | Resolution |
|---|---|---|---|
| Is ZZT freeware? | EPIC-1997 offers "the FULL version" as a free download; Wikipedia/Wikimili give 1997-10-10 | MOZ-ABOUT never calls ZZT freeware; MOZ-ZIP states no licence | No explicit licence text verified. Use the MIT Reconstruction for redistribution. |
| Is DOSBox recommended? | REC:README lists DOSBox among "recommended" ways | MOZ-ABOUT: DOSBox "is discouraged", citing input and audio problems | Prefer Zeta. Keep DOSBox as an optional external launcher. |
| Board title length | KEV kbrdinfo.hlp: "up to 34 characters" | REC:GAMEVARS.PAS: `Name: TString50` (50) | Both true. 34 is the built-in editor's input width (`TextWindowWidth − 16`); 50 is the storage size. |
| Stats per board | MW-ZZT: 151 including the player; KevEdit "151 stats" | REC:GAMEVARS.PAS `MAX_STAT = 150` | Consistent. StatCount ≤ 150 means stats 0..150, which is 151 including the player. |
| Board name shown in game? | ZE2 help: "never shown in-game" | REC: `Board.Name` is used only by serialisation, `BoardCreate`/`WorldCreate` and the editor | Agrees with source. |

### F.2 UNVERIFIED items

- The 1997-10-10 freeware date, and the contents of `license.txt` inside Museum of ZZT's `zzt.zip`.
- Whether the original 3.2 ZZT.DAT contains `ORDER.HLP`.
- That editing `#bind`-shared code is *the* cause of the reported built-in-editor data loss (the code path is verified; causality is not).
- zedit2's 430,000-byte world-size heuristic.
- Stability of Zeta's internal `emu._zzt_key` / `_zzt_keyup`, and the right delay before injecting **P**.
- DOSBox-X AUTOTYPE flag compatibility with Staging, and AUTOTYPE timing for ZZT.
- `FindFirst` ordering of `.SAV` files under emulators.
- js-dos npm `dist` file paths and import style. Only the CDN global `Dos(...)` was verified.
- The GPL impact of embedding js-dos (legal assessment needed).
- ZCode's licence.
- Visible differences between VGA 8x14 and EGA 8x14 glyphs, and the hardware blink rate in 350-line mode.
- The pixel encoding of Zeta's `pc_ega.png` (`font2raw.py` format `a`). The dimensions of MoZ `cp437.png`.
- That no maintained web-based 3.2 editor exists (this was a point-in-time search).
- The visible result of the built-in editor's flood fill with a copied stat (A.1.11). The code path is verified, but the outcome was not run.
- Part A.2–A.4 (KevEdit, zedit2, other tools), B.1 (Epic/MoZ distribution facts and release dates), B.4.2–B.4.3 (DOSBox family, js-dos) and Part C.2 (font licences) come from secondary sources. The verification pass did **not** re-check them, apart from the AUTOTYPE limits.

---

## Verification log

An adversarial fact-check against the Reconstruction source, read locally from `reference/reconstruction-of-zzt` (branch `master`, commit `ef32f44`, 2025-06-30). It also checked Zeta `main` (`web/src/emulator.js`, `web/src/index.js`, `web/src/keymap.js`, `web/res/README.md`, `web/res/zeta_loader.js`, `src/zzt.c`, `src/frontend_posix.c`) and DOSBox Staging `src/dos/programs/autotype.cpp`.

### Corrections

| # | Location | Was | Now | Source |
|---|---|---|---|---|
| 1 | B.3.1 step 2, and the Zeta paragraph after the table | The controller prompt appears "only if a joystick or mouse was detected", and "always appears under Zeta" because Zeta reports both devices. | The prompt **always** appears in 3.2 on any machine, because `InputInitMouse` ends with `InputInitMouse := true`, overriding the INT 33h result. Zeta only adds the J)oystick option. | REC:INPUT.PAS › InputInitMouse, InputConfigure |
| 2 | B.3.4 debug-prompt row | "`DARK` / `-DARK` (toggle board darkness)"; "`+FLAG` / `-FLAG`" listed as separate commands | `DARK` sets dark and `-DARK` clears it (not a toggle). Any `+`/`-` prefix sets or clears a flag of that name **and** then runs the word as a command. Added the 11-character limit, `DebugEnabled` re-evaluated after each entry, the `m<MemAvail>` sidebar display, and the title-screen key `\|`. | REC:GAME.PAS › GameDebugPrompt, GameUpdateSidebar, GameTitleLoop |
| 3 | B.3.3 step 5 | Play is paused "until a direction key is pressed" | Unpause happens only when the target tile is `Walkable`, and the player then moves one step. The target's `TouchProc` is called first. Restarting with Q needs a Y confirmation. | REC:GAME.PAS › GamePlayLoop; REC:ELEMENTS.PAS › GamePromptEndPlay |
| 4 | A.1.1 `'L'` row | Cross-reference "(see B.3.5)" for `DebugEnabled`; message given as a single string | Reference points to B.3.4 (`+DEBUG`). The message is split over two sidebar lines. | REC:EDITOR.PAS › EditorLoop `'L'` |
| 5 | A.1.3 **Z** row | "Removes all stats except the player and recreates the board" | Also blanks the board title and resets board info and the player position via `BoardCreate`. The confirmation defaults to No. | REC:EDITOR.PAS › EditorLoop `'Z'`; REC:GAME.PAS › BoardCreate |
| 6 | A.1.6 stat placement | P1/P2/P3/Step "are seeded from `World.EditorStatSettings[e]`" | Each field is seeded only if the element has the matching prompt name. Otherwise it stays 0 from `StatTemplateDefault`. | REC:EDITOR.PAS › EditorLoop F1–F3 branch; REC:GAME.PAS `StatTemplateDefault` |
| 7 | A.1.7 row 6 (Passage) | Not stated | Board 0 cannot be chosen as a destination. A result of 0 becomes Esc, and a new passage is then removed. | REC:EDITOR.PAS › EditorEditStatSettings, EditorSelectBoard |
| 8 | A.1.8 rows 1, 2, 9 | Title: "PopupPromptString (width 34)"; shots and time: "Numeric prompt" | The title field starts empty, so Esc erases the title. Shots and time use 8-character `PROMPT_NUMERIC` sidebar prompts ("Maximum shots?", "Time limit?"). | REC:GAME.PAS › PopupPromptString, PromptString, SidebarPromptString; REC:EDITOR.PAS › EditorEditBoardInfo |
| 9 | A.1.9 | The loader splits on CR | The loader reads `DataLen + 1` bytes (`for i := 0 to DataLen`), one byte past the end. | REC:GAME.PAS › CopyStatDataToTextWindow |
| 10 | A.1.11 | — | Added two source-backed defects: Esc erases the board title, and flood fill with a copied stat prepares the cursor tile instead of the fill tile. | REC:EDITOR.PAS › EditorPlaceTile, EditorPrepareModifyStatAtCursor, EditorFloodFill |
| 11 | A.6 limits row | "150 stats … 101 boards" | Stated as `MAX_STAT` = 150, so 151 stats including the player, and `MAX_BOARD` = 100, so 101 boards. This makes it consistent with Part E and F.1. | REC:GAMEVARS.PAS |
| 12 | B.1 ORDER.HLP bullet | "**F** shows nothing" | F shows nothing unless an `ORDER.HLP` file exists in the current directory, because there is a disk fallback. | REC:TXTWIND.PAS › TextWindowOpenFile, TextWindowDisplayFile |
| 13 | B.3.3 header table | Listed only selected fields | Added offset 0 (version −1), 2 (BoardCount), 21 (TorchTicks), 23 (EnergizerTicks), 25 (unk1), 260/262 (BoardTime), 265–278 (unkPad) and 279–511 (zero-fill). All the original offsets (4, 6, 8–14, 15, 17, 19, 27, 29/30–49, 50+21(i−1), 264) were re-derived and are **correct**. | REC:GAMEVARS.PAS › TWorldInfo; REC:GAME.PAS › WorldSave |
| 14 | B.3.4 "Move stat 0" row | No guidance for when the move removes a stat | Added the `RemoveStat` re-indexing of Leader/Follower, and the need to recompute `#bind` negative `DataLen` indices in the written file. | REC:GAME.PAS › RemoveStat, BoardClose, BoardOpen |
| 15 | B.3.5 step 4 | — | Zero TorchTicks and EnergizerTicks. The first move unpauses and steps. | REC:GAMEVARS.PAS; REC:GAME.PAS › GamePlayLoop |
| 16 | B.3.2 | Covered the 2-key and 3-key cases only | Added the general rule (return char 1, keep char N−1) and the encoding of extended keys. | REC:INPUT.PAS › InputUpdate |
| 17 | B.3.1 note after the table | Only a stray K was covered | Added that a stray C at step 2 is ignored, and the exact key set the title screen reacts to (N is a no-op). | REC:INPUT.PAS › InputConfigure; REC:ELEMENTS.PAS › ElementMonitorTick |
| 18 | B.4.1 Web API table | `charset` was not restricted; `render.type` and `render.charset_override` were missing | The charset is 8x14 only, the palette object format is given, and the two missing options are added. | ZETA:web/res/README.md |
| 19 | B.4.1 native CLI | `init_posix_vfs("")` | `init_posix_vfs("", developer_mode)` | ZETA:src/frontend_posix.c |
| 20 | Part D licence row | — | Added the README's 2025 note on LZEXE's licence. | REC:README.MD |
| 21 | A.1.6 | Element 2 called "Messenger" without qualification | Notes that the source identifier is `E_MESSAGE_TIMER` and that the element has no `Name`. | REC:GAMEVARS.PAS; REC:ELEMENTS.PAS › InitElementDefs |
| 22 | C.1 | "80x25 text with 8x14 cells, 640x350 pixels, on EGA and VGA" | VGA cell width in 350-line mode marked **UNVERIFIED**, matching 02-elements.md §14.5 (cross-document contradiction found during the index review, 2026-12-04). The rendering recommendation (8x14, 640x350) is unchanged. | REC:VIDEO.PAS › VideoInstall; 02-elements.md §14.5 |

### Re-derived and confirmed unchanged

- **ZZT.PAS:**
  - The order `GameConfigure` → `ParseArguments`.
  - `/T` and `/R` semantics; `/T` uses `TimerTicks * 6` on INT 1Ch (REC:SOUNDS.PAS).
  - Extension stripping (`Length > 4` and the char at `Length−3` is `.`); `StartupWorldFileName: TString50`.
  - CFG line 1 `*` handling and line 2 registration.
  - `RES/ZZT.CFG` = `DEMO\r\nREGISTERED\r\n`.
  - The banner and exit-message strings.
  - `SavedGameFileName := 'SAVED'`; `GameVersion := '3.2'`.
- **VIDEO.PAS:**
  - AX=1201h/BL=30h before `TextMode(CO80)`.
  - No AX=1003h call, so blink stays enabled.
  - The `LastMode = 7` test.
  - VideoConfigure accepts only C, M and Esc.
- **GAME.PAS:**
  - `WorldLoad`: the `titleOnly` branch forces BoardCount 0, CurrentBoard 0 and IsSave true.
  - `GameTitleLoop`: `'P'` reloads `World.Info.Name + '.ZZT'`, and `'R'` skips `BoardEnter`.
  - `BoardEnter` behaviour.
  - `GameWorldSave` sets `Info.Name` only for `.ZZT`.
  - `BoardPrepareTileForPlacement`, `MoveStat` colour rules, `AddStat` and `RemoveStat`.
  - `PopupPromptString` width `TextWindowWidth − 16` = 34 (`TextWindowInit(5, 3, 50, 18)`).
  - `PROMPT_ALPHANUM` (A–Z, 0–9, `-`).
  - `ColorNames` (Blue, Green, Cyan, Red, Purple, Yellow, White = colours 9–15).
  - `BoardClose` writes into the 20,000-byte `IoTmpBuf` with no bounds check.
  - The `#bind` sharing in `BoardOpen` (`DataLen < 0`) and the `FreeMem` of the shared buffer in `EditorEditStatText`.
- **EDITOR.PAS:**
  - All keys in A.1.3 and their behaviour.
  - Initial cursor (30,12), pattern 1, colour `$0E`, copied tile Empty/`$0F`.
  - Colour cycling (9–15 only) and the three placement colour formulas.
  - Text entry: elements 47–53, the char stored in the colour byte, `#32..#127`.
  - Sidebar rows 21, 22 and 24.
  - F1/F2/F3 menu contents, order, headings and shortcuts, checked against every `InitElementDefs` entry (including `Centipedes` having no colon).
  - The order of stat prompts and the P2 bit-7 handling.
  - `EditorStatSettings` defaults (4/4/0/(0,−1), Object P1=1, Bear P1=8) and that they are not saved.
  - Board-info lines and labels.
  - Transfer resets exits on import.
  - The `StatCount < MAX_STAT` guard.
  - The text-editor legend.
  - High scores use `World.Info.Name + '.HI'`.
- **TXTWIND.PAS:**
  - `MAX_TEXT_WINDOW_LINES` = 1024 and `string[50]` lines.
  - Typing stops at length `TextWindowWidth − 8` = 42 in insert mode, and at `charPos < 43` in overwrite mode.
  - A trailing empty line is dropped on exit.
- **OOP.PAS:** the `#PUT` bound `(Y + deltaY) < BOARD_HEIGHT`; an unknown `#word` goes to `OopSend`, then raises "Bad command".
- **KEYS.PAS:** INT 16h AH=02h. **TOOLS/DATPACK.PAS:** `/C` and `/X`. **BUILD.BAT:** the DIST contents.
- **Zeta:**
  - `skip_kc` / `-t` key codes.
  - `p` = scancode 0x19 (`qwertyuiop` from 16).
  - `vfsg_has_feature` returns true for ids 1 and 2.
  - `{type:"array"}` with `readonly` defaulting to true, upper-case and 8.3 matching.
  - `arg` defaults to the first `*.zzt`.
  - `emulator.emu`, `getFile` and `listFiles`.
  - F11 menu; the `event.target` check and `contentEditable`.
  - Blink 0.534 s; volume 0.2; the loader script list.
  - The CLI flag list.
  - `ega_palette_lut` {0,1,2,3,4,5,20,7,56..63}, with DAC bits 0xAA/0x55 and `*255/63`; the palette hex values were recomputed and match.
- **DOSBox Staging AUTOTYPE:** WAIT default 2 s, maximum 30 s; PACE default 0.5 s, maximum 10 s.

### Not re-checked (secondary sources)

KevEdit and zedit2 feature lists, ClassicZoo, Weave and ZCode, Epic and Museum of ZZT distribution facts, the release dates of the Reconstruction and Zeta builds, js-dos API details, DOSBox-X, and the int10h and pcface font licences. They stay as the original researcher cited them.
