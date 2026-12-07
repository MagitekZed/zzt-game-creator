# 04 — ZZT 3.2 limits, invariants and engine quirks (editor validation reference)

This document lists every hard limit, structural invariant and engine quirk that a ZZT 3.2 world editor has to **enforce**, **warn about**, or **repair** so that the worlds it writes load and play correctly in the real engine. For each item it gives the value, where the value comes from, what the real engine does when the rule is broken, and what our editor should do.

Companion documents: `01-file-format.md` (byte layout and field offsets) and `02-elements.md` (element table, rendering). This document does not repeat their byte layouts. It concentrates on validity and behaviour.

---

## 0. Conventions

### 0.1 Severity levels for editor behaviour

| Level | Meaning for the implementer |
|---|---|
| **BLOCK** | Refuse to export or save a `.ZZT` until fixed. The real engine reads or writes out-of-bounds memory, crashes, hangs, or cannot load or start the world. |
| **AUTO-FIX** | The editor silently (or with an info toast) normalizes the value on save. There is exactly one correct value, and the user never needs to see the raw field. |
| **WARN** | Legal for the engine but almost always a mistake, or a known trick with side effects. Show it in a problems panel and let the user suppress it per item. |
| **INFO** | Behaviour the editor UI should explain (tooltips, playtest notes). Nothing to fix. |

**Scope of AUTO-FIX:** it applies to data the user creates or edits, to "clean export" and to playtest copies. When an existing world is re-saved in **preserve** mode (01-file-format.md §10.1), bytes the user did not touch are written back unchanged, and AUTO-FIX items are shown as one-click fixes rather than applied silently. BLOCK rules apply in every mode.

Rule IDs (`W-`, `B-`, `S-`, `E-`, `P-`, `O-`, `R-`, `F-`, `X-`) are stable, so the validator can refer to them. Section 12 lists all of them in one table.

### 0.2 Source keys

| Key | Source |
|---|---|
| [REC] | asiekierka, *Reconstruction of ZZT* (byte-exact ZZT 3.2 source), commit `ef32f440c07e5abe52b924e1ea6b0417f8f1ac6c`. Cited as `FILE.PAS › Procedure (Lstart–Lend)`. Line numbers are from that commit. https://github.com/asiekierka/reconstruction-of-zzt/tree/master/SRC |
| [KEV] | KevEdit, commit `39e1bbaa75ac2eb62e3eb61aa8d1e13c0af67bfb`, https://github.com/cknave/kevedit |
| [WIKI-SIZE] | https://wiki.zzt.org/wiki/Size_limits (now a redirect to https://wiki.zzt.org/wiki/Memory_limits; figures re-checked there 2026-12-04) |
| [WIKI-BOARD] | https://wiki.zzt.org/wiki/Board |
| [WIKI-FMT] | https://wiki.zzt.org/wiki/ZZT_file_format |
| [MOZ-OOPS] | Museum of ZZT, "ZZT Oops - Common Mistakes By Beginners", https://museumofzzt.com/article/458/zzt-oops-common-mistakes-by-beginners |

Fact-check note: every [REC] citation in this document was re-checked against a local copy of the Reconstruction at the same commit (`reference/reconstruction-of-zzt`, `git log` = `ef32f440…`), so the line numbers apply unchanged. The KevEdit citations were re-checked against the raw files at the pinned commit. See the Verification log at the end.

"**Derived**" means the conclusion follows directly from reading [REC] but was not observed in a running engine. "**UNVERIFIED**" means I could not confirm the item from any source (section 14).

### 0.3 Vocabulary

* **StatCount** is the 16-bit field stored on disk. The board has `StatCount + 1` stats, numbered 0..StatCount. Stat 0 is the player.
* **Statted element**: an element whose default `ElementDefs[e].Cycle ≥ 0`. Both the built-in editor and ZZT-OOP give such an element a stat when they place it (`EDITOR.PAS › EditorLoop (L861–884)`, `OOP.PAS › OopPlaceTile (L430–435)`).
* **Serialized size** or **BoardLen** is the length of a board's data block, excluding its own 2-byte length prefix.

---

## 1. Why every rule matters: the engine trusts its input

| Fact | Source | Consequence for us |
|---|---|---|
| No `{$R+}` appears in any `SRC/*.PAS` file or in `BUILD.BAT` (`TPC /B /EBIN /GD /ISRC /USRC SRC\ZZT.PAS`). Turbo Pascal compiles with range checking **off** by default. | [REC] all units, `BUILD.BAT` | Every array index is unchecked: `ElementDefs[element]`, `Board.Tiles[x][y]`, `Board.Stats[i]`, `World.BoardData[i]`, `World.Info.Keys[k]`. A bad value **silently reads or writes neighbouring memory**. Nothing is reported. |
| `{$I-}` appears at the top of EDITOR, ELEMENTS, GAME, OOP, TXTWIND, VIDEO and ZZT (not in GAMEVARS, INPUT, KEYS or SOUNDS, which do no file I/O). I/O errors are seen only where `IOResult`/`DisplayIOError` is checked explicitly. | [REC] (grep of `{$I-}` over `SRC/*.PAS`) | A truncated file is not detected inside the board-reading loop (`GAME.PAS › WorldLoad (L743–748)`). |
| `{$M 49152,163840,655360}`: 48 KiB stack, 160 KiB minimum heap, up to 640 KiB heap. | `ZZT.PAS (L27)` | All boards of a world live on the heap at once (3.5). |
| No `HeapError` handler is installed anywhere (searched all units for `HeapError`). | [REC] | When `GetMem`/`New` cannot allocate, the Turbo Pascal runtime aborts the program. The usual TP message is "Runtime error 203" (heap overflow). The exact message is **UNVERIFIED** for ZZT. |
| Integer `div` by a zero stat field is possible in exactly one place: `ElementTransporterDraw` divides by the transporter's `Cycle`. | `ELEMENTS.PAS (L659–667)`. All `div`/`mod` uses were searched. | A transporter with `Cycle = 0` crashes the engine (TP "Runtime error 200", division by zero; the message is **UNVERIFIED**) as soon as it is drawn, both in the game and in ZZT's built-in editor (rule S-CYC-3). |
| `GetStatIdAt(x, y)` returns **−1** when no stat is at (x,y). Many element procedures then use `Board.Stats[GetStatIdAt(x,y)]` without checking. | `GAME.PAS › GetStatIdAt (L971–984)` | `Board.Stats[-1]` is the 33 bytes just before stat 0. In the `TBoard` record these are the last 31 bytes of `Tiles` (column x = 61 of the in-memory edge ring, `Tiles[61][11].Color` through `Tiles[61][26]`) followed by the 2 bytes of `StatCount`. Reads give the values in the table below. **Writes corrupt the edge ring (and, for `RemoveStat(-1)`, the whole stat array).** (Derived from the `TBoard`/`TStat` field order in `GAMEVARS.PAS (L80–92, L130–136)`; Turbo Pascal records are byte-packed.) |
| What `Board.Stats[-1]` reads as while the edge ring is intact (every ring tile = element 1, colour 0). Derived, not observed. | `TStat` offsets: X 0, Y 1, StepX 2, StepY 4, Cycle 6, P1 8, P2 9, P3 10, Follower 11, Leader 13, Under 15, Data 17, DataPos 21, DataLen 23, unk1 25, unk2 29 | X = 0, Y = 1, StepX = StepY = **256**, Cycle = **256**, P1 = 0, P2 = 1, P3 = **0**, Follower = Leader = 1, Under = (1, 0), Data = `0001:0001`, DataPos = 1, DataLen = **1**, last 2 bytes = StatCount. Consequences used below: a stat-less passage goes to board 0; a stat-less transporter does **not** divide by zero (Cycle 256); a stat-less object draws character 0. |
| `RemoveStat(-1)` (reached from a stat-less scroll being touched, a stat-less slime being touched, or `DamageStat(-1)` from a blink wall hitting a stat-less Player tile). | `GAME.PAS › RemoveStat (L927–969)` | Derived: `DataLen = 1` ⇒ `FreeMem(0001:0001, 1)` on a pointer that is not a heap block (TP runtime behaviour **UNVERIFIED**: probably "Runtime error 204" or heap corruption); every stat's positive Follower/Leader is decremented; then `for i := 0 to StatCount do Stats[i-1] := Stats[i]` shifts **every stat down one slot** (stat 0 lands on the edge ring and `StatCount`, stat 1 becomes the new stat 0) and `StatCount` (just overwritten) is decremented. Catastrophic. |
| `TBoard` = `Name`, `Tiles[0..61][0..26]`, `StatCount`, `Stats[0..151]`, `Info`. `TWorld` (`BoardCount`, `BoardData[0..100]`, `BoardLen[0..100]`, `Info`, …) is the next declared global after `Board`. | `GAMEVARS.PAS (L130–143, L161–162)` | Overflowing `Stats` destroys `Board.Info` and probably then `World` (board pointers). That `World` immediately follows `Board` in memory assumes Turbo Pascal lays out unit globals in declaration order (**UNVERIFIED**). |

**Design consequence:** the editor's validator is the only safety net. Every BLOCK rule below protects against undefined behaviour in the real engine, not merely against "wrong gameplay".

---

## 2. Quick reference: hard numbers

| Quantity | Value | Source |
|---|---|---|
| Boards per world | **101** (indices 0..100; board 0 is the title screen). Header `BoardCount` = highest index ≤ **100**. | `GAMEVARS.PAS › MAX_BOARD = 100`; `TWorld.BoardData[0..MAX_BOARD]`; `EDITOR.PAS › EditorAppendBoard (L53)` `if World.BoardCount < MAX_BOARD` |
| Stats per board that the engine and ZZT's editor will create | **150 non-player + the player = 151** (StatCount ≤ 150) | `GAMEVARS.PAS › MAX_STAT = 150`; `GAME.PAS › AddStat (L900)` `if Board.StatCount < MAX_STAT`; `EDITOR.PAS › EditorPrepareModifyStatAtCursor (L219)` |
| Stat slots in memory | 152 (`Stats[0..MAX_STAT+1]`), so StatCount = 151 still fits; **≥ 152 overflows** | `GAMEVARS.PAS (L134)` |
| Playfield | 60 × 25 (x 1..60, y 1..25) | `BOARD_WIDTH = 60`, `BOARD_HEIGHT = 25` |
| In-memory tile array incl. edge ring | 62 × 27 (x 0..61, y 0..26) | `TBoard.Tiles` |
| Max serialized board size | **20,000 bytes** (excluding the 2-byte length prefix) | `GAMEVARS.PAS (L149)` `TIoTmpBuf = array[0 .. 19999] of byte`; `GAME.PAS › BoardClose` has no bounds check |
| Theoretical max BoardLen field | Declared signed (`integer`, so 32,767 as a signed value), **but** every consumer (`GetMem`, `BlockRead`, `FreeMem`, `Move`) takes a `Word` size, so with range checks off a stored value 32,768..65,535 behaves as an unsigned size (derived). [WIKI-SIZE] gives 65,535; KevEdit refuses to save > 65,535. Turbo Pascal 5.5's largest single `GetMem` block (about 65,520 bytes) is **UNVERIFIED**. Irrelevant in practice: anything > 20,000 is already B-SIZE-1. | `TWorld.BoardLen: array of integer` (`GAMEVARS.PAS L140`); `GAME.PAS › WorldLoad (L745–747)` |
| Board title | 50 chars (`TString50`). ZZT's editor lets you type 34. KevEdit allows 42. | `TBoard.Name`; `GAME.PAS › PopupPromptString (L1067)` width `TextWindowWidth - 16` = 34; [KEV] `infobox.c (L284–290)` |
| Board message | 58 chars | `TBoardInfo.Message: string[58]` |
| World name | 20 chars in the field, but it **must equal the DOS file name (≤ 8 chars)** (W-NAME) | `TWorldInfo.Name: string[20]` |
| Flags | **10** slots × **20** chars | `MAX_FLAG = 10`; `Flags: array[1..MAX_FLAG] of string[20]` |
| ZZT-OOP word (command, label, flag, @name, target) | 20 significant chars; characters A–Z 0–9 `:` `_`; cannot start with a digit | `OopWord: string[20]`; `OOP.PAS › OopReadWord (L61–79)` |
| Text-window line | 50 chars stored; ZZT's editor allows 42 per line | `TXTWIND.PAS › TTextWindowLine = string[50]`; `TextWindowEdit (L481–494)` (`TextWindowWidth - 8` = 42) |
| Text-window lines | 1024 (in-game append is **unchecked**) | `TXTWIND.PAS › MAX_TEXT_WINDOW_LINES = 1024`; `TextWindowAppend (L212–219)` |
| Hyperlink label | 20 chars | `TXTWIND.PAS › TextWindowSelect (L278)` `pointerStr: string[20]` |
| ZZT-OOP commands per object per tick | 33 | `OOP.PAS › OopExecute (L823)` `(insCount > 32)` |
| Max object code (one object, otherwise minimal board) | ≈ 19,771 bytes (derived: 20,000 − 229, see 4.2) | arithmetic from `BoardClose` |
| `DataLen` field type | signed 16-bit | `TStat.DataLen: integer` |
| Element IDs | **0..53** (46 is unused) | `MAX_ELEMENT = 53`; `ElementDefs[0..MAX_ELEMENT]` |
| Torch | 200 player ticks; lit area dx² + 2·dy² < 50 | `TORCH_DURATION = 200`, `TORCH_DIST_SQR = 50` |
| Energizer | 75 player ticks | `ELEMENTS.PAS › ElementEnergizerTouch (L715)` |
| Time limit | `TimeLimitSec` signed 16-bit. > 0 enables it; recommended range 1..32767 | `GAME.PAS › GameUpdateSidebar (L1097)`, `ELEMENTS.PAS › ElementPlayerTick (L1481)` |
| Max shots | 0..255 (byte). 0 = cannot shoot. Default 255 | `TBoardInfo.MaxShots: byte`; `BoardCreate (L284)` |
| Tick counter | `CurrentTick` 1..420, wrapping 420 → 1. It is re-seeded to `Random(100)` (0..99) every time `GamePlayLoop` starts and on every unpause, so absolute tick phase is not reproducible. | `GAME.PAS › GamePlayLoop (L1515, L1564, L1584–1586)` |
| Header block | 512 bytes | `WORLD_FILE_HEADER_SIZE = 512` |
| `.BRD` / `.ZZT` / `.SAV` / `.HI` file names | DOS 8.3. ZZT's own prompts allow only A–Z 0–9 `-`, max 8 chars | `GAME.PAS › SidebarPromptString (L639)` width 8, `PROMPT_ALPHANUM (L591–597)` |

---

## 3. World-level rules

### 3.1 Board count

| ID | Rule | Source | Engine behaviour if violated | Editor |
|---|---|---|---|---|
| W-BC-1 | `BoardCount` (highest board index) must be **0..100**. | `TWorld.BoardData/BoardLen[0..100]`; `WorldLoad (L743)` loops `for boardId := 0 to World.BoardCount` with no check | > 100: `BoardLen[101..]` is written past its array into `World.Info` (Ammo, Gems, …), and `BoardData[101..]` past its array into `BoardLen[0..]` (`TWorld` field order: BoardCount, BoardData, BoardLen, Info), so board 0's length and the header data are overwritten: memory corruption. Negative (after the −1 marker): no board is read and `BoardOpen` uses stale pointers. | **BLOCK** (cap the UI at 101 boards) |
| W-BC-2 | The file must contain exactly `BoardCount + 1` board blocks, each exactly `BoardLen` bytes long. | `WorldLoad (L743–748)` reads `BoardLen` then `BoardLen` bytes, with no `IOResult` check inside the loop | Truncated: garbage board buffers. Wrong length: every later board is misaligned. Trailing bytes after the last board are ignored. | **BLOCK** (our writer computes lengths, so this is a self-test) |
| W-BC-3 | `BoardLen` must be ≥ the parsed content and ≤ 20,000 (B-SIZE-1). | `BoardOpen` parses sequentially with no end check | Too short: `BoardOpen` reads past the heap block. ≤ 0: nonsense `GetMem`. | **BLOCK** |

### 3.2 Header fields

| ID | Field | Rule / meaning | Source | Editor |
|---|---|---|---|---|
| W-HDR-1 | WorldType (first int16) | Must be **−1**. Values < −1 print "You need a newer version of ZZT!" and abort the load. Values ≥ 0 are treated as an older header layout that has **no** marker (that first int16 is the board count, and `World.Info` starts at offset 2). | `GAME.PAS › WorldLoad (L720–732)` | **AUTO-FIX** (always write −1) |
| W-HDR-2 | `CurrentBoard` | **This is the starting board.** On Play, `ReturnBoardId := World.Info.CurrentBoard`, then `BoardChange(ReturnBoardId)` + `BoardEnter`. It must be **0..BoardCount**. | `GAME.PAS › GameTitleLoop (L1629–1645)`; `WorldLoad (L752)` `BoardOpen(World.Info.CurrentBoard)` | Out of range: **BLOCK**. `BoardOpen`'s fallback (`if boardId > BoardCount then boardId := CurrentBoard`) re-uses the same bad value and reads an unloaded pointer (`GAME.PAS › BoardOpen (L222–225)`). A **negative** value is not caught by the fallback at all (`>` test only) and indexes `BoardData[-n]`. Note that a command-line/`ZZT.CFG` start loads title-only with CurrentBoard forced to 0, so a bad value only bites when Play reloads the full file. Value 0: **WARN** "game starts on the title screen board". Expose it in the UI as "Starting board". |
| W-HDR-3 | `IsSave` | Must be **0** in a `.ZZT`. If non-zero: ZZT's built-in editor refuses the file ("Can not edit a saved game!"), and Play reloads `<Name>.ZZT` from disk before starting. | `EDITOR.PAS (L620–624, L736–749)`; `GAME.PAS › GameTitleLoop (L1636–1638)` | **AUTO-FIX** to 0 |
| W-HDR-4 | `Name` | Must equal the file's base name (W-NAME). | 3.3 | **AUTO-FIX** |
| W-HDR-5 | Ammo, Gems, Health, Torches, Score, Keys[1..7] | These are the **player's starting inventory**. `WorldCreate` defaults: Health 100, everything else 0, no keys. | `GAME.PAS › WorldCreate (L337–351)` | Expose as "Starting inventory". **WARN** if Health ≤ 0 (`ElementPlayerTick (L1340–1350)` shows "Game over" immediately). **WARN** if Ammo < 0: shooting is blocked only when `Ammo = 0` (`L1362`), so negative ammo shoots without limit (derived). **WARN** on any negative counter. **AUTO-FIX** Keys to 0/1. |
| W-HDR-6 | TorchTicks, EnergizerTicks | Starting lit-torch and energizer time. Non-zero is legal but unusual. | `ElementPlayerTick (L1459–1479)` | **WARN** if ≠ 0 |
| W-HDR-7 | BoardTimeSec, BoardTimeHsec | Runtime timers. `BoardTimeHsec` is a wall-clock timestamp (0..5999 hundredths) used by `SoundHasTimeElapsed`. | `SOUNDS.PAS › SoundHasTimeElapsed (L156–178)`; `BoardEnter` resets BoardTimeSec | **AUTO-FIX** both to 0 in `.ZZT` |
| W-HDR-8 | Flags[1..10] | Preset flags are legal; they are global world state. See O-FLAG for the format. A preset **`SECRET`** flag makes ZZT's built-in editor refuse the world: loading it with the editor's **L** command shows "Can not edit" / "<Name>!" and replaces it with a blank world (skipped when the `DEBUG` flag is set); pressing **E** from the title with such a world loaded silently starts a blank world (`WorldUnload; WorldCreate`), with **no** debug exception. | `EDITOR.PAS (L620–624, L736–749)` | **INFO** (offer it as an explicit "protect from ZZT's built-in editor" option); validate with O-FLAG |
| W-HDR-9 | `unk1`, `unkPad`, bytes 279..511 | Ignored by the engine. `WorldSave` zero-fills the 512-byte block before writing `World.Info`. | `GAME.PAS › WorldSave (L780)` | **AUTO-FIX** to 0 (or preserve on round-trip; both are safe) |

### 3.3 World name versus file name (W-NAME)

| Fact | Source |
|---|---|
| When ZZT starts it always loads a startup world: `TOWN` by default (`ZZT.PAS L150`), or the name from the command line or `ZZT.CFG`. It loads **only board 0** with `WorldLoad(..., titleOnly = true)`, which sets `BoardCount := 0`, `CurrentBoard := 0` and **`IsSave := true`**. | `GAME.PAS › GamePlayLoop (L1488–1498)`, `WorldLoad (L737–741)`; `ZZT.PAS › GameConfigure (L67–79)`, `ParseArguments (L46–51)` |
| When Play is pressed and `IsSave` is true (and debug is off), ZZT runs `WorldLoad(World.Info.Name, '.ZZT', false)`, so it **reloads the world from disk by the name stored in the header**. | `GAME.PAS › GameTitleLoop (L1635–1645)` |
| `IsSave` is also set to true on the first unpause of every game. So after any game ends, the next Play reloads by name, even if the world was opened through the "W" menu. | `GAME.PAS › GamePlayLoop (L1566)` |
| ZZT's own save sets `World.Info.Name := filename` when the extension is `.ZZT`. | `GAME.PAS › GameWorldSave (L823–824)` |
| High scores are stored in `<Name>.HI`. | `EDITOR.PAS › HighScoresLoad/Save (L943, L961)` |
| The "W" world list hides the file name and shows a fixed description for TOWN, DEMO, CAVES, DUNGEONS, CITY, BEST and TOUR. | `ZZT.PAS (L130–144)`, `GAME.PAS › GameWorldLoad (L846–850)` |
| The title sidebar shows `Name` at column 69 (11 characters fit before column 80). An empty name shows "Untitled". | `GAME.PAS › GameDrawSidebar (L1462–1465)` |

Consequences: if `Name` ≠ the file's base name, the world either fails to start (DOS error box; the file is not found) or **silently starts a different world** whose file has that name. [WIKI-FMT] notes the same.

| ID | Rule | Editor |
|---|---|---|
| W-NAME-1 | `Name` = upper-case base name of the output file, 1..8 characters. | **AUTO-FIX** on every save or export. If the user renames the file, rewrite `Name`. |
| W-NAME-2 | The file base name should use A–Z 0–9 `-` (what ZZT's own prompt accepts) and be ≤ 8 characters (DOS 8.3). `_` is DOS-legal but cannot be typed into ZZT's prompts. | **BLOCK** names longer than 8 characters or containing DOS-illegal characters. **WARN** on `_` and other characters outside A–Z 0–9 `-`. |
| W-NAME-3 | A base name that is one of TOWN, DEMO, CAVES, DUNGEONS, CITY, BEST or TOUR shows the official description **instead of the file name** in the "W" menu, and in a ZZT install the world shares the official world's `<STEM>.HI` (`EDITOR.PAS (L943, L961)` open `Name + '.HI'`). The in-browser playtest runs a copy named `ZGCTEST`, so it never touches that file. | **WARN** for a world that has no file name yet and whose Name is official (saving would use it as the file name; the editor's name fields also warn when such a name is picked). **INFO** when the file already has that name (opened from or saved as `<STEM>.ZZT`, such as the official world itself). |

### 3.4 Board block integrity

See W-BC-2 and W-BC-3 above, and B-RLE in 4.3. Our writer produces each block exactly the way `BoardClose` would (01-file-format §4).

### 3.5 Memory: how large a world can be

**How the engine uses the heap** (derived from [REC]):

| Allocation | Size | When | Source |
|---|---|---|---|
| `IoTmpBuf` | 20,000 bytes, for the whole session | Startup | `ZZT.PAS (L161)` `New(IoTmpBuf)` |
| Every board's serialized block | `BoardLen[i]` each, **all boards at once** | `WorldLoad` and every `BoardClose` | `GAME.PAS › WorldLoad (L745–747)`, `BoardClose (L210–213)` |
| The current board's object code, **again**, unpacked | one `GetMem(DataLen)` per stat with `DataLen > 0` | Every `BoardOpen` | `GAME.PAS › BoardOpen (L257–260)` |
| Code copied by duplicators and by ZZT's editor's copy/paste | `DataLen` per copy | `AddStat` with a template that has `Data <> nil` | `GAME.PAS › AddStat (L911–914)` |
| Text-window lines | one `New` of a `string[50]` (51 bytes) per displayed line | Scrolls, object messages, help | `TXTWIND.PAS › TextWindowAppend (L216)` |

So the peak heap need is roughly Σ BoardLen (all boards) + the largest per-board total of code + 20,000 + text windows + allocator overhead. Turbo Pascal 5.5's allocation granularity is **UNVERIFIED**; assume each block may round up by up to 8 bytes. `BoardClose` frees the old block before allocating the new one, so fragmentation (rather than total free memory) can make an allocation fail. That is derived and untested.

When an allocation fails, the program aborts (no `HeapError` handler; see 1). This can happen while loading the world, on any board change (`BoardClose` + `BoardOpen`), when saving, when a duplicator copies an object, or when a long scroll is shown.

**Measured free memory** (from [WIKI-SIZE], secondary): with an empty default world, ZZT 3.2's debug memory readout (`?` then `+DEBUG`; this displays `MemAvail`, `GAME.PAS (L1142–1145)`) reports roughly 315,762 (FreeDOS 1.4), 391,650 (MS-DOS 6.22), 432,770 (MS-DOS 6.22 + HIMEM + EMM386), 448,931 (DOSBox 0.74-3) and 549,906 (Zeta 1.1.2) bytes. [WIKI-SIZE]'s rule-of-thumb total world sizes: under 300 KB runs nearly everywhere; under 350 KB runs on most game-tuned DOS setups; under 400 KB runs on maximized setups; above about 420 KB fails on most real configurations. [MOZ-OOPS] gives similar guidance (300–400 KB).

| ID | Rule | Editor |
|---|---|---|
| W-MEM-1 | Estimated heap need (formula above) versus the user-selected target profile (default: "MS-DOS 6.22 plain", 391,650 bytes from [WIKI-SIZE]). | **WARN** above the target. **WARN (strong)** above 420 KB file size. The thresholds are project choices built on secondary data. |
| W-MEM-2 | Show total world file size = 512 + Σ(2 + BoardLen). | **INFO** (status bar) |
| W-MEM-3 | Boards with duplicators next to code-bearing objects, or objects that `#put`/`#become` objects, grow at run time (5.1, 4.2). | **WARN** (linter) |

---

## 4. Board-level rules

### 4.1 Geometry and the edge ring

* The playfield is x 1..60, y 1..25. The engine keeps a ring of element 1 (Board edge, colour 0) at x = 0, x = 61, y = 0 and y = 26 in memory. That ring is **never stored in files** and **never reloaded**: only `BoardCreate` writes it (`GAME.PAS (L291–298)`), and `BoardOpen` writes only x 1..60, y 1..25 (`L230–245`). The ring is what stops creatures and bullets from leaving the array.
* Quirk (derived): anything that changes an edge-ring tile at run time changes it for **every board for the rest of the session**, because the ring is global and never reset by loading (not by `BoardOpen`, not by `WorldLoad`). Only `BoardCreate` rewrites it, and that runs from `WorldCreate`, `EditorAppendBoard`, the editor's **Z** (clear board) and a failed `.BRD` import. Examples: `DisplayMessage` turns `Tiles[0][0]` into element 2 (Message timer) while a message is shown, and `RemoveStat` restores it only if the timer expires on the same board; leaving a board mid-message leaves `Tiles[0][0]` = element 2 in memory (`GAME.PAS › DisplayMessage (L1149–1161)`, `AddStat (L907, L920)`; see S-POS-2). The `ZAP` cheat when the player is on row 1, column 1, row 25 or column 60 (`GAME.PAS › GameDebugPrompt (L1397–1402)`), and stats with edge coordinates (S-POS). [WIKI-BOARD] notes that holes in the perimeter let entities escape and corrupt memory.
* `BoardCreate` (a new board in ZZT's editor) puts a yellow Normal wall (element 22, colour `$0E`) on rows 1 and 25 and columns 1 and 60, puts the player at (30,12), and sets MaxShots = 255 (`GAME.PAS (L278–325)`). It does **not** initialize `StartPlayerX/Y` or `unkPad`, nor stat 0's StepX/StepY, P1–P3, Follower, Leader, DataPos or unk pointers (they keep stale memory; it sets only X, Y, Cycle 1, Under (0,0), Data nil, DataLen 0). Our "new board" should copy the visible defaults and write the player position into StartPlayerX/Y (B-INFO-7).

### 4.2 Serialized board size (B-SIZE)

**How the engine measures it.** `BoardClose` writes into `IoTmpBuf` and then sets `BoardLen := Ofs(ptr^) - Ofs(IoTmpBuf^)` (`GAME.PAS › BoardClose (L152–214)`). Exactly:

```
BoardLen = 51                         { Name: length byte + 50 chars }
         + 3 × R                      { R = number of RLE runs, ZZT encoder: run ≤ 255, runs cross rows }
         + 86                         { TBoardInfo }
         + 2                          { StatCount }
         + Σ over stats i=0..StatCount ( 33 + (DataLen_i if DataLen_i > 0 after bind detection, else 0) )
         = 139 + 3R + 33·(StatCount+1) + Σ(owned code bytes)
```

* Bound stats (sharing one code buffer through `#bind`) count their code **once**, on the lowest-index sharer (`BoardClose (L192–208)`).
* `R` must be computed with **ZZT's own encoder** (01-file-format §4.3): runs of identical (element, colour) in row-major order, x 1..60 then y 1..25, maximum 255, never 0, crossing row boundaries. Otherwise our size meter will not match the engine.
* Extremes (derived): minimum R = 6. A board with only a player and one object on empty floor has R ≥ 8 → 229 bytes without code → **max single-object code ≈ 19,771 bytes**. Largest possible board with no code: 139 + 4,500 + 151 × 33 = 9,622 bytes. So the 20,000-byte limit is reached only through code.

| ID | Rule | Source | Engine behaviour if violated | Editor |
|---|---|---|---|---|
| B-SIZE-1 | BoardLen ≤ **20,000**. | `TIoTmpBuf = array[0..19999]`; no bounds check in `BoardClose`; [KEV] `zzt.h (L33)` `ZZT_BOARD_MAX_FILESIZE 20000`; [WIKI-SIZE] | The board **loads** (it is read into its own heap block). On the first `BoardClose` (leaving the board, saving, or any board change, including the one inside `WorldSave`), ZZT writes past the 20,000-byte buffer into neighbouring heap blocks, which hold other boards' data. Undefined; typically corruption or a crash. | **BLOCK** |
| B-SIZE-2 | Leave headroom for run-time growth. Every bullet, star, message timer (one per board while a message is shown), duplicated creature or `#put`/`#become`/`#change` stat adds 33 bytes. A duplicated **object** adds 33 + its full code length, because `AddStat` copies the code into a new buffer that `BoardClose` cannot recognise as shared. Tile changes (bombs paint random-coloured breakables, scroll/star colour cycling) add RLE runs (+3 bytes each). | `AddStat (L911–914)`, `ElementDuplicatorTick (L981–988)`, `DrawPlayerSurroundings (L1288–1291)`, `ElementScrollTick`, `ElementStarDraw` | Same as B-SIZE-1, but only at run time. | **WARN** above 19,000 bytes (project default, configurable). **WARN** for a duplicator whose source tile is an object with code. |
| B-SIZE-3 | Show the live size meter, as KevEdit does (red above 20,000; [KEV] `dialogs/infobox.c (L267–275)`). | — | — | **INFO** |

### 4.3 Tile RLE (B-RLE)

| ID | Rule | Source | Editor |
|---|---|---|---|
| B-RLE-1 | Runs must cover **exactly 1,500 tiles**. The decoder stops at tile 1,500 and discards the rest of an overshooting run. Too few runs: the decoder consumes `Info` bytes as runs and the board is garbage. | `GAME.PAS › BoardOpen (L230–245)` | **BLOCK** (writer self-test) |
| B-RLE-2 | A run count of **0 means 256** to the decoder (the byte wraps from 0 to 255 after the first tile). ZZT's own encoder never writes 0. [WIKI-FMT] warns that some old external editors crash on it. | `BoardOpen (L234–244)` (`rle.Count := rle.Count - 1` on a byte, range checks off); `BoardClose (L175)` `rle.Count < 255`; [KEV] `file.c (L284)` decodes 0 as 256 | **AUTO-FIX**: write only 1..255. Accept 0 (= 256) on import. |

### 4.4 Board info fields

| ID | Field | Rule / semantics | Source | Editor |
|---|---|---|---|---|
| B-INFO-1 | Title (`Name`, string[50]) | Shown only in editors and board lists (never in play). Hard limit 50. ZZT's editor accepts 34 typed characters; KevEdit accepts 42 "because longer titles display poorly". | `GAME.PAS (L1067)`; [KEV] `infobox.c (L286–290)` | **BLOCK** > 50. **WARN** > 42. **WARN** if empty. ZZT's editor forces a title only for a **new** board (`EditorAppendBoard (L63–65)`); its **Z** (Clear board) command leaves the board untitled (`EDITOR.PAS (L762–767)` → `BoardCreate` sets `Name := ''`, `GAME.PAS (L282)`), and so does an empty answer to Board Info's "New title for board" prompt (`EDITOR.PAS (L301–303)`; `PopupPromptString` clears the buffer first, `GAME.PAS (L1066)`, so Esc also leaves it empty) |
| B-INFO-2 | MaxShots (byte) | Player bullets (stats on Bullet tiles with `P1 = 0`) on the board must be < MaxShots before another can be fired. 0 = "Can't shoot in this place!". 255 = the default. | `ELEMENTS.PAS › ElementPlayerTick (L1358–1384)` | Range 0..255 (by type). **INFO** |
| B-INFO-3 | IsDark (boolean) | See 9.5. Write 0/1 only (01-file-format §6.1). | `BoardDrawTile (L371–376)` | **AUTO-FIX** to 0/1. **WARN** if board 0 is dark (the title screen renders mostly dark). |
| B-INFO-4 | NeighborBoards[0..3] (byte; order **N, S, W, E**) | 0 = no exit, so **board 0 can never be an edge destination**. A value > BoardCount falls back to the current board (acts like a self-link: the player wraps to the opposite edge). | `ELEMENTS.PAS › ElementBoardEdgeTouch (L1222–1236)`; `GAME.PAS › BoardOpen (L222–223)` | See P-EXIT (section 7) |
| B-INFO-5 | ReenterWhenZapped (boolean) | See 9.7. | `GAME.PAS › DamageStat (L1179–1193)` | **AUTO-FIX** to 0/1 |
| B-INFO-6 | Message (string[58]) | Displayed only by a message-timer stat (element 2 at (0,0)) ticking. In a world file it is normally empty and otherwise ignored ([WIKI-FMT] agrees). Without a saved timer stat it is never displayed; the next `DisplayMessage` overwrites it. With one, it shows again only when the board is entered while the in-memory `Tiles[0][0]` still holds element 2 (left there after the player left some board mid-message; `BoardOpen` never writes the ring), for the timer's remaining P2 ticks (S-POS-2). On board 0 the title screen removes the timer before it ticks (`GamePlayLoop (L1503–1506)`). | `ELEMENTS.PAS › ElementMessageTimerTick (L62–78)`; `GAME.PAS › DisplayMessage (L1149–1161)`, `BoardOpen (L216–268)` | **BLOCK** > 58. **AUTO-FIX** to empty when exporting `.ZZT` (with info) |
| B-INFO-7 | StartPlayerX/Y (bytes, 1-based) | Overwritten with the player's position by `BoardEnter` every time the board is entered by passage, edge or game start. Used by Re-enter-when-zapped. The stored value matters only when **restoring a .SAV**, because the restore path does not call `BoardEnter`. | `GAME.PAS › BoardEnter (L1309–1310)`, `GameTitleLoop 'R' (L1659–1664)`; [WIKI-FMT] agrees | **AUTO-FIX** to stat 0's X/Y |
| B-INFO-8 | TimeLimitSec (int16) | > 0 enables the limit; ≤ 0 = none. See 9.6. | `ElementPlayerTick (L1481–1493)` | **BLOCK** values outside −32768..32767 (by type). **WARN** if negative. UI range 0..32767 ([WIKI-BOARD] gives 0–32767) |
| B-INFO-9 | unkPad (16 bytes) | Ignored by the engine. | `GAMEVARS.PAS (L106)` | **AUTO-FIX** to 0 |

---

## 5. Stats

### 5.1 Stat count and what happens at the limit (S-CNT)

**Fact 1.** `AddStat` silently does nothing when `StatCount ≥ 150` (`GAME.PAS › AddStat (L900)`). ZZT's editor refuses to place statted elements at 150 (`EDITOR.PAS (L217–223)`). The duplicator's own check is `StatCount < MAX_STAT + 24` = 174, but it calls `AddStat`, so the effective limit is still 150 (`ELEMENTS.PAS (L983–984)`).

**Fact 2 (important, derived).** Several callers do not check whether `AddStat` succeeded. They then write fields of `Board.Stats[Board.StatCount]`, the **last existing stat**:

| Caller | Fields clobbered on the last stat when the board is full | Source |
|---|---|---|
| `BoardShoot` (player, tigers, spinning guns, `#shoot`, `#throwstar`) | `P1 := source`, `StepX/StepY := direction`, `P2 := 100`. Also reports success, so player ammo is still decremented. | `GAME.PAS (L1251–1258)`, `ElementPlayerTick (L1375–1377)` |
| `DisplayMessage` (every engine message and every one-line object message) | `P2 := ticks div (TickTimeDuration+1)`. `Board.Info.Message` is set, but no timer exists, so nothing is shown. | `GAME.PAS (L1156–1160)` |
| `ElementSlimeTick` (slime spreading) | `P2 := slime's P2` | `ELEMENTS.PAS (L749–751)` |

So once a board reaches 150, firing a bullet can, for example, turn the last object into a locked object (`P2 ≠ 0` = locked) walking in the bullet's direction. In addition, `OopPlaceTile` (`#put`/`#become`/`#change` to a statted kind) calls `BoardDamageTile` on the target first and then `AddStat`. If the target had no stat it becomes **Empty** (colour kept) and the `AddStat` fails, so the tile is simply erased. If the target had a stat, `DamageStat` removes it first, which frees a slot, so that placement succeeds (`OOP.PAS (L426–436)`, `GAME.PAS › BoardDamageTile (L1211–1222)`). [MOZ-OOPS] describes the visible symptoms (bullets, duplicators and messages stop working) and advises leaving a buffer.

| ID | Rule | Source | Engine behaviour | Editor |
|---|---|---|---|---|
| S-CNT-1 | StatCount ≥ 0 (a player stat must exist). | `BoardOpen (L253)` `for ix := 0 to Board.StatCount` | −1: no stat is read. Stat 0 keeps the previous board's stale record (position, pointers). | **BLOCK** |
| S-CNT-2 | StatCount ≤ 151 (array capacity). | `Stats[0..MAX_STAT+1]` | ≥ 152 overwrites `Board.Info`, then whatever follows `Board` (section 1). | **BLOCK** |
| S-CNT-3 | StatCount ≤ 150 (what ZZT itself ever creates). | `AddStat`, `EditorPrepareModifyStatAtCursor` | 151 fits in memory, but every `AddStat` fails and triggers Fact 2 immediately. [KEV] permits it: `tiles.c (L296–297)` sets `maxparams = ZZT_BOARD_MAX_PARAMS (151) + 1`. | **BLOCK** by default (expert override → WARN) |
| S-CNT-4 | Headroom: StatCount + (expected run-time stats) ≤ 150. Run-time stats are 1 message timer, up to MaxShots player bullets, enemy bullets and stars, duplicator and slime output, and `#put` stats. | Fact 2 | Clobbered stats, missing messages | **WARN** at StatCount ≥ 140 (project default, configurable). Show "stats: n/150" in the status bar. |

### 5.2 Stat 0 is the player (S-PLR)

The engine never searches for the player. Everything uses `Board.Stats[0]` (seek, torch light, attacks, passages, edges, the sidebar). Behaviour comes from the **tile** at the stat's position: `ElementDefs[Board.Tiles[X][Y].Element].TickProc(statId)` (`GAME.PAS › GamePlayLoop (L1570–1577)`).

| ID | Rule | Source | Engine behaviour if violated | Editor |
|---|---|---|---|---|
| S-PLR-1 | Stat 0 exists on every board, including board 0. | S-CNT-1 | | **BLOCK** |
| S-PLR-2 | Stat 0 is at 1 ≤ X ≤ 60, 1 ≤ Y ≤ 25. | `Tiles` indexing | Edge or out-of-array coordinates: the player sits on the edge ring or on out-of-bounds memory. | **BLOCK** |
| S-PLR-3 | The tile at (stat0.X, stat0.Y) is element **4 (Player)**. Colour `$1F` is what `BoardChange` writes. | `GAME.PAS › BoardChange (L272–273)` forces it **when leaving** a board, not when entering. `GamePlayLoop (L1500–1501)` forces it at game start. | Entering such a board **by an edge**: `MoveStat(0, entry)` moves *whatever element is at the stat's position* to the entry tile (`MoveStat (L1026)`), so the player stat ends up on a non-player tile, never ticks, and the game is soft-locked. Entering by **passage** recovers, because the pause-mode movement code re-creates the Player tile (`GamePlayLoop (L1548–1559)`). | **AUTO-FIX** (set the tile to (4, `$1F`)) |
| S-PLR-4 | Stat 0's `Cycle` is 1. | `BoardCreate (L320)` | 0 on a play board: the player can make exactly one move (pause mode), then never ticks again: no movement, torch, energizer or time-limit processing, so a soft-lock. 0 on **board 0**: the title screen's Monitor never ticks, so **no title-screen key works and ZZT appears hung** (`ElementMonitorTick (L1497–1501)` is the only thing that leaves the title loop). Values > 1 slow the player, and on board 0 make title keys unreliable. | Board 0: **BLOCK** on 0. Other boards: **BLOCK** on 0. **WARN** on any value ≠ 1 |
| S-PLR-5 | Stat 0 fields that the player does not use (Step, P1–P3, Follower, Leader, DataPos, DataLen = 0, pointers). ZZT leaves junk in them (01-file-format §4.7). | | `DataLen ≠ 0` on stat 0: ZZT never creates it. `DataLen < 0` would reference a later stat (S-CODE-2). | **AUTO-FIX**: Step 0/0, P 0, Follower/Leader −1, DataPos 0, DataLen 0, pointers 0 |
| S-PLR-6 | Stat 0's Under should be a floor tile (Empty, Fake, Water…). It is what appears when the player first moves away (game start or edge entry, where the tile under stat 0 is the Player tile and `MoveStat` runs). | `MoveStat (L1016–1027)` | Passage arrival ignores Under (sets the old player tile to Empty, colour 0) (`BoardPassageTeleport (L1341–1342)`). The first step off the arrival passage uses the pause-mode branch that writes a Player tile **without** updating Under (`GamePlayLoop (L1550–1558)`), so the stored Under reappears only when the player leaves the *second* tile (derived). | Same rules as S-UNDER |

### 5.3 Extra Player tiles (S-PLR-DUP)

| Case | Engine behaviour (derived) | Editor |
|---|---|---|
| A Player tile **with** a stat index > 0 ("player clone") | Runs `ElementPlayerTick` with the same keyboard input in the same tick. It does **not** move itself: the movement call inside the tick is `MoveStat(0, X + InputDeltaX, Y + InputDeltaY)` evaluated with the **clone's** X/Y (`with Board.Stats[statId]`), so pressing a direction touches the tile next to the clone and then moves the **real player (stat 0)** onto it (derived; `ELEMENTS.PAS › ElementPlayerTick (L1391–1400)`). Shots are fired from the clone's position (`L1375`). Each clone **also** decrements TorchTicks and EnergizerTicks and handles the time limit, so torches and energizers run out faster. Damage to a clone removes it (`DamageStat`: only stat 0 loses health, `GAME.PAS L1163–1209`). Enemies and objects seek only stat 0. | **WARN** "player clone" (a documented community technique; allow it) |
| A Player tile **without** a stat ("fake player") | Inert visually, but treated as the player by creature attacks (`BoardAttack` → `BoardDamageTile` → no stat → the tile becomes Empty; the attacker also dies). **Hazards:** a blink-wall ray hitting it calls `MoveStat(-1, …)` and loops `DamageStat(-1)` while health > 0; each call is `RemoveStat(-1)` (section 1) and health never drops, so it corrupts memory and **hangs** (`ElementBlinkWallTick (L837–855)`). The same ray loop on a **clone** removes the clone and then keeps removing whatever stat now has that index, forever (hang). A conveyor turning next to a fake player calls `MoveStat(-1, …)` because Player is pushable and its Cycle is > −1 (`ElementConveyorTick (L482–491)`). | **WARN** (strong); list the hazards |

### 5.4 Which elements must and must not have stats (S-PAIR)

Rule used by ZZT's editor and ZZT-OOP: **element e gets a stat ⇔ `ElementDefs[e].Cycle ≥ 0`** (02-elements §8). The table adds what happens in the real engine when the pairing is broken. "Stats[-1]" means the garbage record described in section 1.

| ID | Name | Default Cycle | Needs stat | If the tile has **no** stat (derived) | Recommended |
|---|---|---|---|---|---|
| 0 | Empty | −1 | no | — | — |
| 1 | Board edge | −1 | no | — (special, E-SPEC) | — |
| 2 | Message timer | −1 (created with Cycle 1 at (0,0)) | special | Inert, invisible, solid | E-SPEC |
| 3 | Monitor | 1 | special | Inert invisible solid (no draw or touch) | E-SPEC |
| 4 | Player | 1 | yes (stat 0) | Fake player, S-PLR-DUP | WARN |
| 5–9 | Ammo, Torch, Gem, Key, Door | −1 | no | — | — |
| 10 | Scroll | 1 | **yes** | Touch writes `Stats[-1].DataPos := 0` (punches an Empty hole into the edge ring at (61,22)), runs `OopExecute(-1, …)` on 1 byte read from address `0001:0001`, then calls `RemoveStat(-1)`: **catastrophic corruption** (section 1; `ElementScrollTouch (L1021–1040)`). A conveyor moving it calls `MoveStat(-1)`. | **BLOCK** (auto-fix: add a stat) |
| 11 | Passage | 0 | **yes** | Touch teleports to `Stats[-1].P3`. Derived: this byte is the colour of in-memory edge tile (61,16), normally 0, so the destination is usually board 0 (the title screen). | **BLOCK** (auto-fix) |
| 12 | Duplicator | 2 | **yes** | Draw reads `Stats[-1].P1` (normally 0, glyph 250). Never ticks. | **BLOCK** (auto-fix) |
| 13 | Bomb | 6 | **yes** | Touch **writes** `Stats[-1].P1 := 9`, i.e. the colour byte of in-memory edge tile (61,15) (it does not reach `StatCount`), shows "Bomb activated!", and from then on every stat-less bomb draws as `9`. Later touches try to push the tile at (0,1). Conveyor → `MoveStat(-1)`. | **BLOCK** (auto-fix) |
| 14 | Energizer | −1 | no | — | — |
| 15 | Star | 1 | yes | Inert. Its draw cycles the tile colour; touching it damages the player. | **WARN** (auto-fix offered) |
| 16, 17 | Conveyor CW/CCW | 3, 2 | yes | Inert. Animated using the element's default cycle. | **WARN** (auto-fix offered) |
| 18 | Bullet | 1 | yes | Inert; touching it damages the player. | **WARN** |
| 19–28 | Water … Invisible | −1 | no | — | — |
| 29 | Blink wall | 1 | yes | Inert (fixed glyph) | **WARN** |
| 30 | Transporter | 2 | **yes** | Draw divides by `Stats[-1].Cycle`, which reads 256 with an intact ring (no crash, but the glyph index `StepX*2+3+…` = 515.. is far outside the 8-character string: garbage glyph). It would crash only if the ring bytes there had been changed so that the value is 0. Touch compares the entry direction with `Stats[-1].Step` (256) and does nothing: it behaves as a wall. | **BLOCK** (auto-fix) |
| 31 | Line | −1 | no | — | — |
| 32 | Ricochet | −1 | no | — | — |
| 33, 43 | Blink ray EW/NS | −1 | no | — | E-SPEC |
| 34, 35, 41, 42 | Bear, Ruffian, Lion, Tiger | 3, 1, 2, 2 | yes | Inert "statue"; touching damages the player. **Pushable**, so a conveyor calls `MoveStat(-1)` → corruption. | **BLOCK** (auto-fix; expert override → WARN) |
| 36 | Object | 3 | **yes** | Draw reads `Stats[-1].P1` (normally 0: blank glyph). Touch calls `OopSend(-(-1), 'TOUCH')` = `OopSend(1, …)`, a *positive* id, so stat **1** jumps to its `:touch` label **even if stat 1 is locked** (`OopSend (L497–513)`). A bullet hitting it sends SHOT to stat 1 the same way (`ElementBulletTick (L382–385)`). | **BLOCK** (auto-fix) |
| 37 | Slime | 3 | **yes** | Touch calls `DamageStat(GetStatIdAt(x,y))` = `DamageStat(-1)` → `RemoveStat(-1)`: **catastrophic corruption** (section 1; `ElementSlimeTouch (L768–778)`). Never spreads. | **BLOCK** (auto-fix) |
| 38, 39, 40, 44, 45 | Shark, Spinning gun, Pusher, Head, Segment | 3, 2, 4, 2, 2 | yes | Inert (pusher draw reads `Stats[-1]` Step = 256 and shows the down arrow). Head/Segment touch damages the player and erases the tile. Not pushable. | **WARN** (auto-fix offered) |
| 46 | (unused) | −1 | no | Invisible solid (E-SPEC) | — |
| 47–53 | Text | −1 | no | — | — |

Sources: cycles `ELEMENTS.PAS › InitElementDefs (L1518–1950)`; stat-reading procedures `ElementBombDraw/Touch (L546–594)`, `ElementTransporterMove/Draw (L596–667)`, `ElementDuplicatorDraw (L920–930)`, `ElementObjectDraw/Touch (L949–961)`, `ElementSlimeTouch (L768–778)`, `ElementPusherDraw (L1124–1136)`, `ElementScrollTouch (L1021–1040)`, `GAME.PAS › BoardPassageTeleport (L1331)`, `ElementConveyorTick (L482–491)`. Pushable flags from `InitElementDefs`: Empty, Player, Ammo, Gem, Key, Scroll, Bomb, Boulder, Bear, Ruffian, Lion, Tiger (sliders are pushed through a special case in `ElementPushablePush (L899–900)`). The specific garbage values (for example "passage goes to board 0") are derived from the record layout (section 1 table) and were not tested.

**Auto-fix for a missing stat:** add a stat exactly as ZZT's editor would (`EDITOR.PAS (L861–884)`): `Cycle = ElementDefs[e].Cycle`, the template default (`StatTemplateDefault`: all 0, Follower = Leader = −1), and P1/P2/Step/P3 from the editor's per-element defaults (02-elements §13).

### 5.5 A stat on a tile of the wrong element (S-ORPHAN)

* Ticking dispatches on the **tile** element, so a stat on, say, a Normal wall runs `ElementDefaultTick` (nothing). It still uses a stat slot and still affects `GetStatIdAt`, `ElementMove` (a pushed tile drags the stat along) and `RemoveStat` (restores Under over whatever is there) (`GAME.PAS (L1570–1573)`, `ELEMENTS.PAS › ElementMove (L878–892)`).
* A stat on a tile whose element is **> 53** calls a garbage `TickProc` pointer, which is a crash (E-ID-1).
* A stat with index > 0 on a **Player** tile is a clone (S-PLR-DUP).
* A stat on a **Monitor** tile (element 3) on a play board exits gameplay to the title screen on any of Esc, A, E, H, N, P, Q, R, S, W or `|` (`ElementMonitorTick (L1497–1501)`). Note that P (pause) and S (save) are among them.

| ID | Rule | Editor |
|---|---|---|
| S-ORPHAN-1 | Every stat with index > 0 sits on a tile whose element is statted (Cycle ≥ 0). Exception: the message-timer stat (S-POS-2). | **WARN** with fixes: "remove stat" or "change tile". |
| S-ORPHAN-2 | No stat on a Monitor tile on any board. | **BLOCK** (expert override → WARN) |

### 5.6 Multiple stats on one tile (S-STACK)

`GetStatIdAt` returns the **lowest** index (`GAME.PAS (L971–984)`). Higher-index stats on the same tile still tick (as the tile's element, `GamePlayLoop (L1573)`), but they can never be touched, shot, found by `#send` through position lookups, or edited in ZZT's editor. When either stat moves away or is removed, `MoveStat`/`RemoveStat` put back **that stat's own** saved Under (`GAME.PAS (L1027, L945)`), and the stat left behind ticks as whatever that tile is: on floor it is an orphan (S-ORPHAN-1); when the Under is a statted element (typically a creature saved under the upper stat), the left-behind stat **becomes that element** (two Lion stats stacked on one Lion tile, the upper one with Under = Bear: once the upper Lion walks off, a Bear tile appears there and the lower stat acts as a Bear). The validator explains both outcomes per stack and does not report S-UNDER-2 for a statted Under on a stacked tile, because a stat is still there to own it. ZZT's editor never creates stacks, because `BoardPrepareTileForPlacement` removes the existing stat first (`GAME.PAS (L986–1004)`).

| ID | Rule | Editor |
|---|---|---|
| S-STACK-1 | At most one stat per (X,Y). | **WARN** (block new placements that would stack; allow imported stacks with a warning) |

### 5.7 Stat coordinates (S-POS)

X and Y are bytes. Tile addressing is `Tiles[x][y]` with x 0..61 and y 0..26 inside the array.

| ID | Rule | Engine behaviour if violated | Editor |
|---|---|---|---|
| S-POS-1 | Every stat has 1 ≤ X ≤ 60 and 1 ≤ Y ≤ 25. | `Tiles[x][y]` is at byte offset `(x·27 + y)·2`, so Y > 26 (with X ≤ 60) silently aliases a tile in the next column; X > 61 (or X = 61 with Y > 26) reads and writes past `Board.Tiles` into `StatCount`, `Stats`, `Info` and then `World`. X ∈ {0,61} or Y ∈ {0,26}: the stat sits on the edge ring; moving it rewrites ring tiles for the rest of the session (4.1). | **BLOCK** |
| S-POS-2 | Exception: element 2 (Message timer) at exactly (0,0). ZZT saves it if a board is closed while a message is shown (always possible in `.SAV`s; possible in `.ZZT`s saved by ZZT's editor after the title screen ran objects, see X-ZZTED-7). After a reload its tick depends on whatever element is in memory at `Tiles[0][0]` (the ring is never reloaded, 4.1). If that is the Board edge (as after a fresh start), the stat lingers, inert, until the next `DisplayMessage` on that board removes it (`GAME.PAS (L1151–1154)`). If it is element 2 (left there by a message that was on screen when some board was exited, which is the very situation that saves such a stat), the stat runs `ElementMessageTimerTick`, re-shows the stored `Message` for its remaining P2 ticks and then removes itself (`ELEMENTS.PAS (L62–78)`). On board 0 the title screen's `DisplayMessage(0, '')` removes it before it ticks (`GamePlayLoop (L1503–1506)`). Derived. Harmless either way: ZZT writes the stat itself and never trips on it. | — | Import: accept; the file parser reports it as an **info** issue (`stat-message-timer`, 01 §4.7), so opening such a world shows no problems notice. Export of `.ZZT`: **AUTO-FIX** (drop the stat and clear Message) with an info note. |

### 5.8 Cycle (S-CYC)

The main loop ticks stat i when `(Cycle <> 0) and (CurrentTick mod Cycle = i mod Cycle)`, with `CurrentTick` running 1..420 and re-seeded to `Random(100)` on every entry to the play loop and every unpause (`GAME.PAS (L1515, L1564, L1572, L1584–1586)`).

| ID | Rule | Notes | Editor |
|---|---|---|---|
| S-CYC-1 | Cycle 0 = never ticks. Correct (and the default) only for Passages. | A frozen creature or object is legal and sometimes intended. | **WARN** if 0 on anything except a passage (and see S-PLR-4) |
| S-CYC-2 | Negative cycle. Derived from Turbo Pascal `mod` (the remainder takes the dividend's sign): it behaves like the absolute value of Cycle. | No use case | **BLOCK** (expert override → WARN) |
| S-CYC-3 | Transporter Cycle ≠ 0 (division by zero when drawn). | `ElementTransporterDraw (L663–665)` | **BLOCK** |
| S-CYC-4 | The stat index sets the tick phase (`i mod Cycle`), so reordering stats changes relative timing. | Gameplay-visible | **INFO**. Our editor must preserve stat order on round-trip and never sort stats silently. |
| S-CYC-5 | A duplicator overwrites its own Cycle with `(9 - P2) * 3` on every tick (S-PARAM). | `L1006` | **INFO** |
| S-CYC-6 | Values > 420 tick at most once per 420-tick wrap (and never if `i mod Cycle` is never reached). Derived. | | **WARN** if > 420 |

### 5.9 Step values (S-STEP)

StepX and StepY are int16. For walking objects, bullets, stars, ruffians, centipede heads, pushers, transporters, duplicators and blink walls, the engine reads or moves to `X ± StepX`, `Y ± StepY`, and scans along the step. **Only the one-tile edge ring stops movement**, so steps of magnitude ≥ 2 can jump over it into memory outside `Tiles` ([WIKI-BOARD]: altered steps can "phase through" the barrier). The duplicator even writes a new stat at `X − StepX, Y − StepY` (`L984`). The blink-wall ray loop writes ray tiles until it hits something that is not Empty (`L858–868`).

| ID | Rule | Editor |
|---|---|---|
| S-STEP-1 | For every stat: −1 ≤ StepX ≤ 1 and −1 ≤ StepY ≤ 1. | **BLOCK** for elements that index the board with their step (Bullet 18, Duplicator 12, Pusher 40, Blink wall 29, Object 36, Ruffian 35, Head 44, Segment 45). **WARN** for the Transporter 30 ("never transports"; fix: clamp the step). **AUTO-FIX** to 0/0 for elements that ignore Step. *Corrections from the engine source (the validator follows them):* the **Star** (15) is not a step user: `ElementStarTick` (`L681–684`) overwrites Step with `CalcDirectionSeek` before every use, so a stored star step is never read. The **Transporter** (30) is not a BLOCK: `ElementTransporterMove` (`L596–644`) only compares its StepX/StepY with the entering mover's ±1 delta and walks with the mover's delta, and `ElementTransporterDraw` (`L659–667`) uses the step only as a glyph index, so a bigger step just never matches (the transporter is inert) and nothing outside the board is read or written. |
| S-STEP-2 | Diagonal steps (both non-zero) are never produced by ZZT for these elements: ZZT-OOP directions are cardinal or idle (`OopParseDirection (L114–173)`), and the editor offers 4 directions (`SidebarPromptDirection (L542–557)`). | **WARN** |
| S-STEP-3 | Transporter, pusher, duplicator and blink wall need a non-zero cardinal step to function. Step (0,0) is harmless but inert (transporter: no entry direction matches; duplicator: copies onto itself and fails). | **WARN** |

### 5.10 Under tile (S-UNDER)

`Under` is restored when the stat moves or is removed (`MoveStat (L1016–1027)`, `RemoveStat (L945)`). `AddStat` sets it to the current tile (`L907`), so ZZT-placed stats have Under = Empty, Water or Fake (only `PlaceableOnTop` tiles survive `BoardPrepareTileForPlacement`). [KEV] uses the same set (`tiles.c (L266–284)`).

| ID | Rule | Engine behaviour if violated | Editor |
|---|---|---|---|
| S-UNDER-1 | Under element ≤ 53. | A garbage element appears when the stat moves (E-ID-1). | **BLOCK** |
| S-UNDER-2 | Under is not a statted element (Cycle ≥ 0). | When the stat moves, a stat-less statted tile appears (5.4 hazards, for example a stat-less bomb or scroll). | **BLOCK** (auto-fix: Empty, colour 0) |
| S-UNDER-3 | Under is not Board edge (1). | Leaves a working "board edge" hole in the playfield when the stat moves. Legal trick. | **WARN** |
| S-UNDER-4 | Under ∉ {Empty, Water, Fake}. | Legal (for example an object "hiding" a wall that reappears when it moves). | **INFO** |
| S-UNDER-5 | Under **colour matters**: `#become`/`#put` without a colour take the colour of the tile they replace (O-KIND-3). | — | Preserve; never normalize |

### 5.11 Centipede Leader/Follower links (S-CENT)

How the engine uses them (`ELEMENTS.PAS › ElementCentipedeHeadTick (L198–305)`, `ElementCentipedeSegmentTick (L307–317)`, `GAME.PAS › RemoveStat (L949–963)`):

* After a head moves, it walks its chain: `repeat … if Follower < 0 then (try to adopt); if Follower > 0 then (drag follower to the tile just vacated); statId := Follower until statId = -1`. Any chain member whose Follower is negative tries to adopt a **segment whose `Leader < 0`** at one of three tiles around the tile it just vacated (tx,ty): straight behind it, then either side (`(tx−ix,ty−iy)`, `(tx−iy,ty−ix)`, `(tx+iy,ty+ix)`, `ELEMENTS.PAS L270–302`). Adoption copies the head's P1/P2 into the segment. Note the loop only ends at exactly −1: a Follower of 0 continues with stat 0, and a Follower ≤ −2 continues with `Stats[-2]`… (garbage).
* A segment with `Leader = -1` changes to −2 on its next tick, and at ≤ −2 its tile becomes a Head. So unattached segments become heads after two of their ticks, unless a head adopts them first.
* `RemoveStat` decrements the Follower and Leader indices above the removed index, and sets references to the removed stat to −1, for stats **1..StatCount** (stat 0 is skipped). This is done for all those stats, not just centipedes.

| ID | Rule | Engine behaviour if violated (derived) | Editor |
|---|---|---|---|
| S-CENT-1 | Each Follower and Leader is −1 or 1..StatCount. Never 0, never the stat itself. (Exception: a segment's Leader ≤ −2 is a legal transient meaning "becomes a head on its next tick"; it appears in `.SAV`s.) | Follower = 0: the head's chain loop continues **with stat 0 (the player)**, which can adopt adjacent segments as the player's followers; a head about to bite the player also turns the tile at `Stats[Follower]` (the player's own tile) into a Head (`L255–261`). Follower ≤ −2: the loop continues with `Stats[-2]`, `Stats[-3]`… (garbage reads and writes). Leader = 0 or any ≥ 0 value on an unlinked segment: the segment never becomes a head and is never adopted, so it is stuck forever. Out-of-range: reads and writes outside `Stats`. | **BLOCK** (auto-fix to −1) |
| S-CENT-2 | Links are mutual: A.Follower = B ⇔ B.Leader = A, and each stat is the Follower of at most one stat. | A head drags any stat its Follower names, wherever it is (`MoveStat(Follower, tx, ty)`), including non-centipedes. | **BLOCK** (auto-fix to −1) |
| S-CENT-3 | Chains are acyclic. | `repeat … until statId = -1` and the reversal loop `while Follower > 0` never terminate, so **the engine hangs**. | **BLOCK** |
| S-CENT-4 | Non-centipede stats have Follower = Leader = −1. | Harmless unless something links to them. | **AUTO-FIX** |
| S-CENT-5 | Recommended canonical form: every head and segment written with **Leader = Follower = −1**. This is what ZZT's editor (`StatTemplateDefault`, `GAME.PAS (L102–106)`) and KevEdit (`params.c (L153–154)`; [WIKI-FMT]) write. The engine links the chain on the head's first moves. | Matches what the ZZT editor produces. | **AUTO-FIX** option "normalize centipedes" (default on for newly placed centipedes; imported valid links are kept) |
| S-CENT-6 | A segment that no head will reach (not orthogonally adjacent along a chain to a head) becomes a head after two of its own ticks. | Gameplay-visible | **INFO** (show "will become a head") |

### 5.12 Code, bind and instruction pointer (S-CODE)

| ID | Rule | Source | Engine behaviour if violated | Editor |
|---|---|---|---|---|
| S-CODE-1 | DataLen ≥ 0, or a bind reference. Positive DataLen = exactly that many code bytes follow the record. | `BoardOpen (L257–264)` | — | Writer self-test |
| S-CODE-2 | Bind: DataLen = −k with **1 ≤ k < own index**. The code owner is the lowest index in the group. ZZT itself writes k = the **highest** earlier stat (index ≥ 1) sharing the pointer, which may itself be a binder; both forms load identically because `BoardOpen` resolves in order (01-file-format §4.8). | `BoardOpen (L261–263)`, `BoardClose (L194–199)` | k > own index: copies a stale pointer and length left in that slot by an earlier board, so garbage code and a possible corrupting `FreeMem` later. k = own index: the stat keeps the raw file pointer and a **negative** in-memory DataLen (no code runs; `RemoveStat`'s `FreeMem(Data, DataLen)` then frees a bogus block of ~65 K). k > 151 or DataLen = −32768: wild memory. | **BLOCK**. The writer re-derives binds (01-file-format §4.8). |
| S-CODE-3 | Only stats that run code should have code: Object (36) and Scroll (10). | `ElementObjectTick`, `ElementScrollTouch`; only objects and scrolls have `ParamTextName` | Code on other elements is dead data that still counts toward B-SIZE. | **WARN** |
| S-CODE-4 | DataPos: 0 = start; −1 = halted ("pre-#ended", [WIKI-FMT]). Any value ≥ DataLen reads as end of program. Values < −1 also halt (the tick runs code only if `DataPos >= 0`). | `ElementObjectTick (L937–938)`, `OopReadChar (L52–57)` | Mid-line positions resume mid-line (legal; this is how ZZT saves a running object). | **AUTO-FIX** new objects to 0. **WARN** if not 0 or −1 in a `.ZZT`. Scrolls are reset to 0 on touch, so their value is irrelevant. |
| S-CODE-5 | Pointer fields (`Data`, `unk1`, `unk2`). | `BoardOpen`; 01-file-format §4.7 | When DataLen = 0, the file value is kept as the in-memory pointer. Nothing reads code through it (all reads are bounded by DataLen = 0), but `BoardClose`'s bind detection compares raw `Data` pointers, so a junk value could in principle equal a later stat's live code pointer and turn that stat into a bind (01-file-format §4.7). | **AUTO-FIX** to 0 |
| S-CODE-6 | Editing the code of a stat in a bind group: the code is shared by everyone in the group. | `OOP.PAS › #BIND (L791–799)`; `#ZAP`/`#RESTORE` patch the shared buffer in place (`L702–724`) | ZZT's own editor frees the shared buffer when you edit one member (X-ZZTED-2). | UI must say "edits all N bound objects" or offer "unbind (copy code)". |
| S-CODE-7 | Deleting the owner of a bind group: ownership must pass to the next member (copy the code to it) and the remaining references must be renumbered. | S-CODE-2 | Otherwise the remaining members lose their code or point forward. [KEV] resets the bind index of members to 0 when the bound-to stat is removed (`tiles.c (L237–240)`). Whether KevEdit moves the code first is **UNVERIFIED**. | Implement transfer |

### 5.13 Per-element parameter ranges (S-PARAM)

"ZZT editor range" is what ZZT's UI can produce: sliders give 0..8 (`SidebarPromptSlider (L485–494)`), the bullet-type choice sets bit 7 of P2, and directions are the 4 cardinal unit vectors. "Engine-safe" is what does not break memory. Everything not listed as BLOCK is legal for the engine and only changes behaviour.

| Element | Field: meaning | ZZT editor range | Engine-safe / effect outside the editor range (derived from the tick code) | Editor |
|---|---|---|---|---|
| Duplicator (12) | P1: animation phase. Fires when P1 > 4. | 0 (template) | Any byte. Values > 4 fire on the next tick. Draw shows glyphs 250, 249, 248, 111 (`o`), 79 (`O`) for P1 = 1..5; every other value (including 0) draws 250 like phase 1 (`L920–930, L968–972`). | WARN if > 5 |
| Duplicator (12) | P2: rate. On each tick `Cycle := (9 - P2) * 3`. | 0..8 (Cycle 27..3) | **P2 = 9 → Cycle 0 → the duplicator stops forever after its first tick.** P2 ≥ 10 → negative cycle (S-CYC-2). | **BLOCK** P2 ≥ 9 (expert override → WARN) |
| Duplicator (12) | Step: source direction (copies from X+Step to X−Step) | 4 cardinal | S-STEP-1. If the player stands on the output tile (X−Step), the duplicator instead calls the source tile's touch procedure as if the player touched it (`L973–975`), so for example a duplicated gem is collected. If the source tile holds stat 0 (the player), nothing is copied (`L981–994`). | S-STEP |
| Transporter (30) | Step: direction | 4 cardinal | S-STEP-1 (WARN, not BLOCK: a step outside −1..1 never matches a mover's delta, so the transporter never transports). The draw indexes an 8-character string with `Step*2+3+…`, so other values pick garbage glyphs (`L663–665`). | S-STEP |
| Transporter (30) | Cycle | 2 | **≠ 0** (S-CYC-3) | **BLOCK** 0 |
| Transporter (30) | Destination search | — | Only triggers when the mover's direction equals the transporter's Step. The search walks along Step until it meets a **Board edge** element (the ring, or an edge tile placed in the playfield). Candidate tiles are the tile immediately beyond the entered transporter and the tile immediately beyond any transporter facing the opposite way (−Step). A candidate that is not walkable is pushed first (`ElementPushablePush`); the first candidate that is then walkable is the destination. With no valid destination, nothing happens (`ElementTransporterMove (L596–644)`). Without an intact ring or edge tile in its path, the loop never ends (derived). | INFO |
| Bomb (13) | P1: 0 = unlit; 1..9 = countdown | 0 | P1 ≥ 2 in a file = **already lit**: it ticks down and explodes when P1 reaches 1. P1 = 1 in a file: the next tick takes it to 0, which runs the clean-up branch, so the bomb **vanishes without exploding**. P1 > 9: a longer fuse; the glyph is `48 + P1` (`ElementBombTick (L555–580)`, `ElementBombDraw (L546–553)`). | **WARN** if P1 ≠ 0 |
| Blink wall (29) | P1: start delay; P2: period; P3: run-time counter (0 → reset to P1+1 on the first tick) | P1, P2 0..8; P3 0 | Any byte. P3 ≠ 0 in a file starts mid-cycle (`L810–811`). | **AUTO-FIX** P3 to 0 for new walls. WARN if imported P3 ≠ 0 |
| Object (36) | P1: character | 1 (default), any 0..255 | 0 draws a blank glyph | INFO |
| Object (36) | P2: lock flag (0 = unlocked; any non-zero = locked) | 0 | A locked object ignores TOUCH/SHOT/BOMBED/THUD and messages from other objects (`OopSend (L497–513)`). | **WARN** if ≠ 0 ("starts locked") |
| Object (36) | Step: `#walk` direction | 0/0 | Non-zero = walks from the first tick. S-STEP. | WARN if non-zero |
| Passage (11) | P3: destination board | 1..BoardCount (the editor cannot pick 0) | P-PASS | P-PASS |
| Lion (41), Shark (38) | P1: intelligence (`P1 < Random(10)` → random move) | 0..8 | P1 ≥ 9 → always seeks | INFO |
| Tiger (42), Spinning gun (39) | P1: intelligence; P2 bits 0–6: firing rate; P2 bit 7: stars instead of bullets | 0..8; bit 7 | Rate is compared as `Random(10)*3 <= rate` (tiger) and `Random(9) < rate` (gun). Larger values = fire every chance (`L113, L426`). | INFO |
| Ruffian (35) | P1: intelligence; P2: resting time | 0..8 | **P2 ≥ 9 → never starts moving** (`(P2 + 8) <= Random(17)` is never true) (`L135`) | WARN |
| Bear (34) | P1: sensitivity (default 8) | 0..8 | **P1 ≥ 9 → never moves** (`Difference <= 8 - P1` is never true) (`L172, L178`) | WARN |
| Centipede head (44) | P1: intelligence; P2: deviance | 0..8 | Any byte | INFO |
| Slime (37) | P1: counter; P2: speed (spreads when P1 ≥ P2) | P1 0, P2 0..8 | P1 > P2 spreads on the next tick | INFO |
| Star (15) | P2: lifetime in ticks (decremented each tick; dies at ≤ 0) | (not placeable) | P2 = 0 underflows to 255 → lives 255 more ticks (byte arithmetic, derived) (`L680–682`) | WARN if a placed star has P2 = 0 |
| Bullet (18) | P1: 0 = player bullet (counts toward MaxShots, hurts creatures); 1 = enemy | (not placeable) | Any non-zero acts as an enemy bullet (`L350`) | INFO |
| Message timer (2) | P2: remaining display ticks | (not placeable) | — | S-POS-2 |

---

## 6. Element IDs and tile content

### 6.1 Valid element IDs (E-ID)

| ID | Rule | Source | Engine behaviour if violated | Editor |
|---|---|---|---|---|
| E-ID-1 | Every tile element and every Under element is **0..53**. | `ElementDefs: array[0..MAX_ELEMENT]` | ID ≥ 54 reads `ElementDefs` out of bounds. The draw, touch and tick procedure **pointers are garbage**, so drawing (if the garbage `HasDrawProc` is true), touching or ticking such a tile jumps to a random address, which is a crash. Walkable, pushable and similar flags are garbage too. [KEV] defines IDs `0x37..0x3D` for *Super ZZT*-style text only; they are not valid in ZZT 3.2. | **BLOCK** |
| E-ID-2 | Element 46 has no specific definition: it keeps only the defaults that `InitElementDefs` gives every index first (Character ' ', Color `$FF` = choice-on-black, Cycle −1, not walkable, not pushable, empty Name, default tick/touch/draw). | `ELEMENTS.PAS › InitElementDefs (L1522–1547)`; no `ElementDefs[46]` assignment follows | An invisible solid wall that ZZT-OOP cannot name. | **WARN** |

### 6.2 Special elements that ZZT's editor cannot place (E-SPEC)

| Element | Behaviour inside the playfield | Editor |
|---|---|---|
| 1 Board edge | Touching it runs `ElementBoardEdgeTouch` with the toucher's direction, which performs a **board transition** through the matching NeighborBoards entry (an exit in mid-board; a known trick). The entry point is computed from **stat 0's** position, not the edge tile's. With exit 0, nothing happens and it acts as a solid wall. It also ends transporter searches (`L615`) and counts as a connection for adjacent Line tiles (`ElementLineDraw (L398–411)`). | **WARN** (allow; show which exit it uses) |
| 2 Message timer | A stat with X ≠ 0 does nothing (`case X of 0:` only, `L65–75`). Without a stat: invisible wall. | **BLOCK** in the playfield (expert → WARN) |
| 3 Monitor | With a stat: exits the game on common keys (S-ORPHAN-2). Without one: invisible wall. | **BLOCK** with a stat. **WARN** without. |
| 15 Star, 18 Bullet | Need a stat (5.4). They start moving and acting on game start. | **WARN** |
| 33, 43 Blink rays | Statless solid tiles. A blink wall erases rays of its own colour in its direction (`L821–829`). | **INFO** |
| 46 | See E-ID-2 | WARN |

### 6.3 Empty-tile and Under colours are meaningful (E-COL)

ZZT's editor erases by setting the element to Empty **without resetting the colour** (`BoardPrepareTileForPlacement (L996–997)`). That colour is invisible (Empty always draws as `$0F` space, `BoardDrawTile (L378–379)`), but `OopPlaceTile` uses it. When `#put`, `#become` or `#change` names a kind with a "choice" default colour (≥ `$F0`, for example Object, Boulder, Slime, Pusher, Invisible) and gives no colour, the new tile takes the **colour of the tile being replaced**, and only if that is 0 does it use `$0F` (`OOP.PAS (L415–420)`; `COLOR_SPECIAL_MIN = $F0`). For "white on choice" kinds (Passage, Door, `$FE`) that colour is then converted with `((color − 8) × $10) + $0F` (`L422–423`). Further details (derived from `OopPlaceTile (L407–440)`):

* Kinds with a **fixed** default colour (< `$F0`, for example Ammo `$03`, Torch `$06`, Player `$1F`, Lion `$0C`) always get that colour; a colour word in the command is ignored.
* For `#become`, the object's stat is removed first, so "the tile being replaced" is the object's **Under** tile.
* `#die` and `#become empty` place Empty with its fixed default colour `$70`, so they leave an Empty tile whose hidden colour is `$70`. A later colourless `#put`/`#become` of a choice-colour kind on that spot comes out black on grey.
* If the target already has the same element, only its colour is changed.
* A Player tile is never replaced.

| ID | Rule | Editor |
|---|---|---|
| E-COL-1 | Never normalize the colours of Empty tiles or of Under. Round-trip them byte-exactly. Offer an explicit, opt-in "compact empties" action (it reduces RLE size) that explains the gameplay effect. | **INFO** / design rule |

### 6.4 Key and door colours (E-KEY)

Key index = `Color mod 8` (`ElementKeyTouch (L1046)`). Door index = `(Color div 16) mod 8` (`ElementDoorTouch (L1101)`). `World.Info.Keys` is `array[1..7]`, so index 0 reads `Keys[0]`, the byte just before `Keys`. That is the **high byte of `Gems`** (from the `TWorldInfo` field order). Derived result (assuming Turbo Pascal tests a boolean byte as "non-zero = true", **UNVERIFIED** for this compiler): picking up a "black" key (foreground colour 0 or 8) writes 1 into the high byte of Gems, which adds 256 gems if 0 ≤ gems < 256; with gems ≥ 256 or negative it reports "You already have a … key!". Opening a "black" door (background 0 or 8) requires the high byte to be non-zero (gems ≥ 256, or negative) and then zeroes it, so gems become `gems mod 256` for positive values. The message text uses `ColorNames[0]`, which is out of range, so it shows garbage. This is the well-known "black key" glitch.

| ID | Rule | Editor |
|---|---|---|
| E-KEY-1 | Key with `Color mod 8 = 0`, or door with `(Color div 16) mod 8 = 0`. | **WARN** (an intentional trick in some worlds) |

### 6.5 Text elements (47–53)

The colour byte is the **character** displayed. The element selects the background colour (white text, element 53, uses `$0F`) (`BoardDrawTile (L385–393)`). They have no stat, are not walkable, and ZZT-OOP cannot name them (empty `Name`). Any character 0..255 is legal. **INFO.**

---

## 7. Passages and board exits

### 7.1 Passages (P-PASS)

Engine behaviour (`ELEMENTS.PAS › ElementPassageTouch (L1090–1095)` → `GAME.PAS › BoardPassageTeleport (L1321–1352)`):

1. `BoardChange(Board.Stats[GetStatIdAt(x,y)].P3)`: the current board is serialized and the destination opened. P3 > BoardCount → `BoardOpen` re-opens the **current** board (`L222–223`).
2. On the destination, find a Passage whose **full colour byte** (foreground, background and blink bit) equals the touched passage's. The scan is `for ix := 1 to 60 do for iy := 1 to 25` (**column-major**), and the **last** match wins: the match in the right-most column, and within that column the bottom-most one (largest Y).
3. The destination's stored player tile is set to **Empty, colour 0** (its Under is discarded). If a match was found, stat 0 moves onto the passage tile (the passage tile stays; the player stands "on" it). If not, the player stays at the destination board's stored player position.
4. The game **pauses** (the player blinks until a key is pressed), then `BoardEnter` runs (9.3).

| ID | Rule | Editor |
|---|---|---|
| P-PASS-1 | The passage tile has a stat (5.4). | **BLOCK** (auto-fix) |
| P-PASS-2 | P3 ≤ BoardCount. | **WARN** "destination does not exist; the player will be teleported within this board". Offer an auto-fix to a chosen board. [KEV] clamps dangling links to 0 on board import (`board.c (L260–285)`, `misc.c (L675–676, L705–706)`). |
| P-PASS-3 | P3 = 0 → the destination is the **title screen board**. ZZT's editor shows 0 as "None" and cannot select it (`EDITOR.PAS (L474–487)`), but the engine accepts it. Note that `#become passage` / `#put … passage` create passages with P3 = 0 ([MOZ-OOPS]; `OopPlaceTile` uses `StatTemplateDefault`). | **WARN** |
| P-PASS-4 | The destination board contains at least one passage with the identical colour byte. | **WARN** "no matching passage; the player appears at board N's player position". **Board 0:** checked only if play can enter board 0: the start board is 0, a passage stat on another board has P3 = 0, or a program on another board can create a passage (a `#put`, `#become` or second `#change` kind that places `passage`, see P-PASS-3, read as ZZT tokenises it: words after the command do not matter, since ZZT skips the rest of the line, `OOP.PAS (L812–813)`. Not a `#change` from passage to passage, which only recolours: `OOP.PAS › OopPlaceTile (L426–431)`; not `#put` with an always-(0,0) direction, Bad #PUT `(L742–744)`; not `#become` in a scroll, whose new stat is removed at once, `ELEMENTS.PAS › ElementScrollTouch (L1036–1039)`). Board 0's own programs do not count: they run on the title screen too (`GameTitleLoop` ticks board 0 with the Monitor as stat 0, `GAME.PAS (L1620–1622, L1565–1575)`), but a passage they create stays on board 0 and is no way in from another board. Otherwise board 0 is only the title screen, where stat 0 is the Monitor and no player touches a passage (`GameTitleLoop (L1610–1645)`; checkExits exempts board 0 the same way). Ignored edge case: a duplicator whose output tile holds a Player calls the touch procedure of the tile it copies from, as if the player had touched it (`ELEMENTS.PAS (L973–975)`), so on a title screen with an extra Player tile (S-PLR-DUP; stat 0's own tile is the Monitor there) a passage next to such a duplicator could still fire. |
| P-PASS-5 | More than one matching passage on the destination. | **INFO**: show which one will be used, by the column-major rule. Note the disagreement with [MOZ-OOPS] in section 13. Board 0: as P-PASS-4. |
| P-PASS-6 | P3 = the current board (a teleport within the board). | **INFO** |

### 7.2 Board-edge exits (P-EXIT)

Engine behaviour (`ELEMENTS.PAS › ElementBoardEdgeTouch (L1214–1258)`):

* The entry point keeps the player's X (north/south exits) or Y (west/east exits). The entry row or column is 25 when going north, 1 south, 60 west and 1 east.
* If `NeighborBoards[dir] = 0`: nothing (a wall).
* Otherwise: `BoardChange(dest)`. If the entry tile is not the player, its **touch procedure runs on the destination board** (picking up an item, opening a door, pushing a boulder, sending TOUCH to an object…). Then, if the entry tile is walkable (or is the player), the player is moved there, the transition is drawn and `BoardEnter` runs. **If not, ZZT switches back to the original board**. The destination keeps the side effects of the touch, and `BoardEnter` is not run. Edge transitions do **not** pause the game.
* dest > BoardCount → the current board is reopened, so the player wraps to the opposite edge of the same board. A deliberate self-link does the same.

| ID | Rule | Editor |
|---|---|---|
| P-EXIT-1 | Each NeighborBoards entry is 0 or 1..BoardCount. | **WARN** if > BoardCount (it behaves as a wrap). Auto-fix option: set to 0. |
| P-EXIT-2 | Exits are one-way. A link A→B with no B→A is legal but usually a mistake ([MOZ-OOPS], [WIKI-BOARD]). | **WARN** (with a "make reciprocal" fix, like KevEdit's `*`) |
| P-EXIT-3 | For each entry tile along the destination edge: if it is not walkable (and is not something whose touch makes it walkable), the player bounces back at that point. | **INFO** (overlay of blocked entry cells) |
| P-EXIT-4 | No exit can lead to board 0 (0 = none). | **INFO** |

---

## 8. ZZT-OOP limits that affect validity

ZZT-OOP semantics belong in the ZZT-OOP document. This section lists only the size, format and naming limits an editor or linter must enforce.

### 8.1 Code buffer (O-CODE)

| ID | Rule | Source | Editor |
|---|---|---|---|
| O-CODE-1 | Lines end with **CR (byte 13) only**. LF bytes are not line breaks to ZZT: they appear as character 10 in text and break label matching (labels are found as `#13':'`). | `OOP.PAS › OopSkipLine (L107–112)`, `OopSend (L507)`; `EDITOR.PAS › EditorEditStatText (L385–387)` writes `#13` | **AUTO-FIX** (convert CRLF/LF to CR on save) |
| O-CODE-2 | End code with a CR. The engine does not need it, but ZZT's built-in editor (`CopyStatDataToTextWindow (L885–894)`) appends a line only when it reaches a CR, and it reads one byte past the end. So the final unterminated line can be lost or garbled if the world is later opened in ZZT's editor. | `GAME.PAS (L873–896)` | **AUTO-FIX** |
| O-CODE-3 | Code size per object ≤ 20,000 − (rest of the board) (B-SIZE). The theoretical field limit is 32,767. | 4.2 | **BLOCK** through B-SIZE-1 |
| O-CODE-4 | Code is raw CP437 bytes. Byte 0 is never written by ZZT. An embedded 0 is **indistinguishable from end-of-data**: `OopReadChar` returns #0 both for a real 0 byte and past the end, and the interpreter treats #0 as end of program. At the start of an instruction it halts the object (`endOfProgram`, then `position := -1`, like `#end`); inside a text line it ends the line; it stops `OopSkipLine` and `OopReadLineToEnd`; it terminates a word. So everything after a 0 byte is effectively unreachable except by label search. | `OopReadChar (L49–59)`, `OopExecute (L817–829)`, `OopSkipLine (L107–112)`, `OopReadLineToEnd (L474–485)` | **BLOCK** byte 0 in object/scroll code (offer to strip). **WARN** on byte 10 |

### 8.2 Object names (O-NAME)

| ID | Rule | Source | Editor |
|---|---|---|---|
| O-NAME-1 | `@name` must be the very first byte of the code (position 0). | `OopIterateStat (L244–251)` | **WARN** if an `@` line appears elsewhere (it is skipped as a no-op, `L569–570`) |
| O-NAME-2 | The addressable name is the first ZZT-OOP word after `@`: A–Z 0–9 `:` `_`, upper-cased, **stopping at the first other character** (so "@my door" is addressable as `MY`), **truncated to 20 characters**, and **empty if it starts with a digit** (then it is matched only by an *empty* target, e.g. `#send :label`, which reaches every object whose effective name is empty; derived from `OopIterateStat (L243–256)`). A `:` inside a name makes it unaddressable, because a target is split at the first `:`. | `OopReadWord (L61–79)`, `OopFindLabel (L272–283)` | **WARN** for each case. Show the effective name. |
| O-NAME-3 | The text-window title is the whole rest of the `@` line, up to 50 characters. | `OopExecute (L831–841)` (`name: TString50`) | **WARN** > 50 |
| O-NAME-4 | Reserved target words: `ALL`, `OTHERS`, `SELF`. An object with one of these names cannot be addressed individually. | `OopIterateStat (L225–241)` | **WARN** |

### 8.3 Labels (O-LABEL)

| ID | Rule | Source | Editor |
|---|---|---|---|
| O-LABEL-1 | A label is found only as CR + `:` + name. **A label on the first line of the code (position 0) can never be the target of a send**: it is reachable only by starting or restarting at position 0. | `OopSend (L507)` uses prefix `#13':'`; `OopFindString (L182–215)` | **WARN** |
| O-LABEL-2 | Sent label names are truncated to 20 characters, and matching is case-insensitive. A label whose name is longer than 20 characters is unreachable when its 21st character is a letter or `_`. | `OopFindLabel (L267)` `objectMessage: string[20]`; `OopFindString (L194, L202)` | **WARN** > 20 |
| O-LABEL-3 | A match is accepted when the character after the name is **not** A–Z, a–z or `_`. So digits, spaces and punctuation still match, and the **first** such label in the code wins. Example: `#send touch` goes to `:touch2` if `:touch2` comes before `:touch`. | `OopFindString (L199–207)` | **WARN** when a label is the prefix of an earlier label followed by a non-letter, non-`_` character |
| O-LABEL-4 | Built-in event labels: TOUCH, SHOT, BOMBED, THUD, ENERGIZE. `RESTART` as a label name jumps to position 0 without searching. | `ElementObjectTouch (L960)`, `ElementBulletTick (L384)`, `DrawPlayerSurroundings (L1282)`, `ElementObjectTick (L944)`, `ElementEnergizerTouch (L723)`, `OopFindLabel (L289–290)` | **INFO** (autocomplete) |
| O-LABEL-5 | Hyperlink lines `!label;text`: the label part is at most 20 characters (`pointerStr: string[20]` is filled with the first 20 characters after `!` *before* the `;` is looked for). Object windows send that label to the object (`hyperlinkAsSelect = true`). `!-file;text` opens a help file: `.HLP` is appended when the name has no `.`; the name is looked up in ZZT.DAT first and then on disk; a leading `*` forces the disk file (`TextWindowOpenFile (L518–598)`). (Inside help files, which use `hyperlinkAsSelect = false`, the in-window jump builds `':' + label` in the same 20-character string, so only 19 label characters count there.) | `TextWindowSelect (L273–334)`, `OopExecute (L843–849)` | **WARN** > 20. **WARN** if a `!-` target is not a ZZT.DAT entry (the world must ship that file). |

### 8.4 Flags (O-FLAG)

| ID | Rule | Source | Editor |
|---|---|---|---|
| O-FLAG-1 | At most 10 flags are set at once. **Setting an 11th overwrites slot 10** (no error). | `WorldSetFlag (L314–324)` | Linter **WARN** when the set of flag names a world can `#set` exceeds 10 (static count of distinct names, plus preset flags) |
| O-FLAG-2 | Flag names are ZZT-OOP words: upper case, A–Z 0–9 `:` `_`, 1..20 characters, not starting with a digit. Comparison is exact and case-sensitive. ZZT-OOP always upper-cases words, so a preset header flag in lower case can never be tested or cleared from code. | `WorldGetFlagPosition (L303–312)`, `OopReadWord` | Preset flags: **AUTO-FIX** to upper case. **BLOCK** > 20. **WARN** on invalid characters. |
| O-FLAG-3 | Words that `#if` treats as conditions (`NOT`, `ALLIGNED`, `CONTACT`, `BLOCKED`, `ENERGIZED`, `ANY`) cannot be tested as flags. Note that the keyword is spelled **ALLIGNED** in ZZT 3.2, and [MOZ-OOPS] confirms the spelling. | `OopCheckCondition (L449–469)` | **WARN** on `#set` of these words |
| O-FLAG-4 | `SECRET` blocks ZZT's built-in editor (W-HDR-8). | | INFO |

### 8.5 Text windows and messages (O-TEXT)

| ID | Rule | Source | Editor |
|---|---|---|---|
| O-TEXT-1 | Each displayed line is stored as `string[50]`; longer lines are truncated to 50 (Turbo Pascal string assignment). Lines are drawn starting at screen column 9 (X+4), the `«` selection arrow of the current line is at column 51 (X+46) and the window's right border is column 52 (X+47). So characters 1–42 are clean, the 43rd lands on the arrow column, and characters past the 43rd overwrite the border (derived from `TextWindowInit(5, 3, 50, 18)`, `ZZT.PAS (L160)`, and `TextWindowInit`/`TextWindowDrawLine (L147–188, L634–658)`; same geometry as 03-zzt-oop.md §13.2–13.3). ZZT's editor and KevEdit cap lines at 42. | `TXTWIND.PAS` | **WARN** > 42. **WARN (strong)** > 50 |
| O-TEXT-2 | Hyperlink lines show text starting 5 columns further right (X+9), so 37 characters of `text` are clean and the 38th lands on the `«` arrow column; more overwrite the border. | `TextWindowDrawLine (L167–171)` | **WARN** when `!label;text` text exceeds the visible width |
| O-TEXT-3 | A single text window holds at most **1024 lines**. `TextWindowAppend` does not check the limit, so line 1025 is written past the `Lines` array into the rest of the window record (`Hyperlink`, `Title`, …) and then beyond it. That record is a local variable of `OopExecute`, so it lives on the stack. The result is undefined, most likely a crash (derived). Lines accumulate until execution stops for this tick: end of code, `#end`, `#idle`, `#go`, a successful `#try`, `/dir` or `?dir`, `#shoot`, `#throwstar`, `#die`/`#become`, or the 33-command limit (`OopExecute (L823)`). Labels, `#set`, `#give`, `#walk`, `#send`/`#restart` jumps and similar do not stop accumulation. | `TextWindowAppend (L212–219)`; `OopExecute (L814–823)` | **BLOCK** if any object or scroll could display more than 1024 lines (conservatively: total text and blank lines in the code > 1024 → WARN; a confirmed single run > 1024 → BLOCK) |
| O-TEXT-4 | A text run of exactly one line becomes a bottom-row message instead of a window. It is truncated to 50 characters by the window line type before it reaches `Board.Info.Message` (`string[58]`). An empty code line adds a blank window line only when at least one line is already collected, so blank lines *before* the text are ignored, but a blank line *after* a single text line makes it a 2-line window (`OopExecute (L814–816)`). | `OopExecute (L850–852)` | **WARN** > 50 for one-line messages |
| O-TEXT-5 | Window title (from `@name`) ≤ 50 characters. | `TTextWindowLine` | see O-NAME-3 |

### 8.6 Execution limits and engine quirks the linter should know (O-EXEC)

| ID | Item | Source | Editor |
|---|---|---|---|
| O-EXEC-1 | At most 33 `#commands` run per object per tick. `#if` and the command it guards count as 2. Text lines do not count. | `OopExecute (L604, L823)` | INFO |
| O-EXEC-2 | `#put` refuses target row 25 (`(Y + deltaY) < BOARD_HEIGHT`) but accepts column 60. | `OopExecute (L747–750)` | **WARN** when a `#put` can target row 25 |
| O-EXEC-3 | `#char n` accepts only 1..255. `#cycle n` accepts only n > 0 (no upper bound). | `L777–786` | **WARN** on 0 or out-of-range literals |
| O-EXEC-4 | `#give`/`#take` work on 16-bit signed counters (Health, Ammo, Gems, Torches, Score, Time). The test `(counter + n) >= 0` is applied to **both**. If it fails, the counter is unchanged and the rest of the line runs as a command. For `#take` this is the documented "not enough" case. For `#give` it happens when the 16-bit sum wraps past 32,767 (Turbo Pascal integer arithmetic does not check overflow), so a `#give` that would overflow **fails like a `#take`** (derived). **`TIME` is the elapsed-seconds counter**, so `#give time n` *reduces* the remaining time and `#take time n` adds to it. | `OopExecute (L655–691)` | **INFO** (tooltip). **WARN** on `#give time` |
| O-EXEC-5 | A kind word that is **empty** (missing, or starting with a digit) does not raise an error. It matches element **1 (Board edge)**, because the first element whose name reduces to the empty string is 1. So `#become`, `#put dir` or a `#change` with a missing second kind places board-edge tiles (derived). The same happens when only a colour is given (`#become red`, `#put n blue`): the colour word is consumed and the following word is empty. | `OopParseTile (L358–375)`, `OopStringToWord`; elements 1, 2, 33, 43, 46–53 have empty names | Linter **WARN** (rule L34 in 03-zzt-oop.md), suppressible: it is almost always a mistake, but placing board-edge tiles is a legitimate trick (E-SPEC), so it must not block. |
| O-EXEC-6 | Kind names are element names with spaces and punctuation removed: `SLIDERNS`, `SLIDEREW`, `BLINKWALL`, `SPINNINGGUN`, `CLOCKWISE`, `COUNTER`, `HEAD`, `SEGMENT`, `MONITOR`, `PLAYER`, and so on. `#put`/`#become monitor` creates the game-exiting stat (S-ORPHAN-2). | `OopStringToWord (L334–348)`, `InitElementDefs` | **WARN** on monitor/player/edge kinds |
| O-EXEC-7 | `#bind` frees the binder's own code even if that code is shared with others (`FreeMem(Data, DataLen)`), leaving those others with a dangling pointer (derived). The target is the **lowest-index** stat (from 1) with that name, which can be the binder itself: `#bind` to its own name frees its code and keeps the freed pointer. `#bind all`/`others`/`self` use the special target rules. | `L791–799`, `OopIterateStat (L217–260)` | **WARN** when an object that is itself a bind target also executes `#bind` |

---

## 9. Run-time behaviours the editor must model or explain

### 9.1 The title screen (board 0) (R-TITLE)

| Behaviour | Source |
|---|---|
| Board 0 is always shown first. When the world is the startup world (command line, `ZZT.CFG`, or the default `TOWN`), **only board 0 is loaded** (titleOnly), and Play reloads the full file by `Name` (W-NAME). | `GAME.PAS (L1488–1498, L1620)` |
| While the title is shown, **every stat on board 0 ticks**: objects run their code (they can show text windows, play music, move, set flags), creatures move, and duplicators duplicate. | `GamePlayLoop (L1570–1577)`, with `GameStateElement = E_MONITOR` |
| Stat 0's tile is replaced by element 3 (Monitor: character ' ', colour `$07`, effectively invisible). Its tick is the only thing that reads the title-screen keys (S-PLR-4). Creatures "seeking the player" head for stat 0's position, but they cannot hurt the Monitor (it is neither Player nor destructible). | `GamePlayLoop (L1500–1501)`, `ElementMonitorTick` |
| `DisplayMessage(0, '')` at title start removes any message timer. | `L1503–1506` |
| Board 0 can never be an edge destination (NeighborBoards 0 = none). It **is** reachable by a passage with P3 = 0. | `ElementBoardEdgeTouch (L1236)`, `BoardPassageTeleport` |
| If the header's start board is 0, play begins on the title board itself. | `GameTitleLoop (L1638–1645)` |
| A world opened through the "W" menu (not reloaded by name on Play): board 0's state as modified by title-screen ticking is serialized when play starts, and is what a later passage to board 0 shows. | `BoardChange` in `GameTitleLoop 'P'` |

| ID | Rule | Editor |
|---|---|---|
| R-TITLE-1 | Board 0's stat 0 Cycle ≠ 0. | **BLOCK** (S-PLR-4) |
| R-TITLE-2 | Board 0 dark. | **WARN** (B-INFO-3) |
| R-TITLE-3 | Board 0 contains objects or creatures. | **INFO**: "these run during the title screen". Note that flags set by title objects persist into the world state (X-ZZTED-7). |
| R-TITLE-4 | The start board (header CurrentBoard) = 0. | **WARN** (W-HDR-2) |

### 9.2 Starting play (R-START)

The `P` key runs: (reload by name if `IsSave`) → `BoardChange(ReturnBoardId)` → `BoardEnter` → `GameStateElement := E_PLAYER` → the game starts **paused** (`GamePaused := true`): the player blinks, and the first arrow key moves the player and unpauses (`GameTitleLoop (L1635–1683)`, `GamePlayLoop (L1519–1567)`). Restoring a `.SAV` (`R`) also starts paused but skips `BoardEnter`. **INFO.**

### 9.3 Entering a board (R-ENTER)

`BoardEnter` (`GAME.PAS (L1307–1319)`) does only this: StartPlayerX/Y := the player's position; on a dark board, show the "Room is dark - you need to light a torch!" hint (once per ZZT session; the flag is reset only by `WorldCreate` → `ResetMessageNotShownFlags`); BoardTimeSec := 0; update the sidebar. **There is no "on enter" event for objects, and boards are not reset**: a board keeps whatever state it had when the player last left it, for the whole session (until the world is reloaded from disk). Passage entry pauses; edge entry does not (7.1, 7.2). **INFO.**

### 9.4 Re-serialization on every board change (R-SER)

`BoardChange` = force the Player tile at stat 0 → `BoardClose` → `BoardOpen` (`GAME.PAS (L270–276)`). `BoardClose`:

1. RLE-encodes the 60×25 tiles with runs ≤ 255 that cross rows (live state: moved creatures, opened doors, picked-up items).
2. Copies `Board.Info` verbatim (including the current Message and StartPlayerX/Y).
3. Writes every stat **including run-time stats** (bullets in flight, the message timer at (0,0)). Code is written once per shared buffer; sharers get `DataLen = −k`. The **live heap pointer** is written into the Data field.
4. Frees the code buffers and replaces the board's stored block.

Consequences: the 20,000-byte limit is enforced at this moment, not at load (B-SIZE-1). The player leaves a Player tile at its last position on every board it has visited (it is cleared or moved again on re-entry). `#zap`ped labels, moved creatures and object positions persist. **INFO.**

### 9.5 Dark boards and torches (R-DARK)

* The lighting rules and torch shape are in 02-elements §15: lit if not dark, or element ∈ {Player, Torch, Passage}, or TorchTicks > 0 and dx² + 2·dy² < 50 around stat 0 (`BoardDrawTile (L371–376)`).
* A torch can be lit only on a dark board ("Don't need torch - room is not dark!") and only when no torch is already burning. It lasts 200 **player ticks** (each player clone also decrements it). TorchTicks is world-global, so a torch keeps burning across boards (`ElementPlayerTick (L1408–1468)`).
* ZZT's own editor ignores darkness (`ForceDarknessOff := true`, `InitElementsEditor (L1952–1958)`), and shows Invisible walls as ░ in the editor only.

| ID | Rule | Editor |
|---|---|---|
| R-DARK-1 | Offer a "preview as the player sees it" toggle with a torch radius around the player. | INFO |
| R-DARK-2 | A dark board with no reachable torches and a world starting with 0 torches. | **WARN** (heuristic) |

### 9.6 Time limits (R-TIME)

When `TimeLimitSec > 0` and Health > 0, each elapsed second (100 hundredths, wall clock, through `SoundHasTimeElapsed`) during a **player tick** increments BoardTimeSec. At `TimeLimitSec − 10`, "Running out of time!" is shown. When BoardTimeSec > TimeLimitSec, the player takes 10 damage (`DamageStat(0)`), which resets BoardTimeSec to 0, and the countdown restarts (`ElementPlayerTick (L1481–1493)`, `DamageStat (L1178)`). Time does not run while paused. The sidebar shows `TimeLimitSec − BoardTimeSec`. See also O-EXEC-4 (`#give time`). **INFO.**

### 9.7 Re-enter when zapped (R-REENTER)

When the player takes engine damage (`DamageStat(0)`: creature attacks, bullets, stars, time-out) and survives, and the board's flag is set, then: the player's current tile becomes **Empty** (Under is discarded), the stat jumps to StartPlayerX/Y (the entry point recorded by the last `BoardEnter`) **without checking or changing that tile**, and the game pauses (`GAME.PAS (L1177–1194)`). `#take health` does not trigger this (it does not call `DamageStat`). A blink ray first damages the player like any destructible tile (`BoardDamageTile` → `DamageStat(0)`, `ElementBlinkWallTick (L834–835)`). On a re-enter board a player that survives this hit is sent to the start point and its cell is emptied, so the ray simply continues. Otherwise the ray pushes the player aside if it can (L837–849). A crush (the player is still on the cell and cannot be pushed aside) calls `DamageStat` in a `while Health > 0` loop and is **always fatal** (L851–855). On a re-enter board a crush happens only when the first hit has already killed the player (derived). **INFO.** (B-INFO-7 keeps StartPlayerX/Y sane in our files.)

### 9.8 Tick timing (R-TICK)

`CurrentTick` runs 1..420 and wraps; it restarts at `Random(100)` whenever play (or the title loop) starts and on every unpause. Stat i ticks when `CurrentTick mod Cycle = i mod Cycle`. The tick length is `TickSpeed × 2` hundredths of a second (the title-screen "Game speed" slider) (`GamePlayLoop (L1511, L1580–1590)`). The stat order on a board therefore affects gameplay (S-CYC-4). **INFO.**

---

## 10. Save and load quirks (F-)

| ID | Item | Source | Editor |
|---|---|---|---|
| F-1 | `.SAV` = the same format as `.ZZT`, with IsSave = 1 (set on the first unpause). Saving keeps `Name` (`GameWorldSave` changes Name only for `.ZZT`). | `GAME.PAS (L815–827, L1566)` | Import `.SAV` read-only, or convert it with an explicit warning: a `.SAV` contains run-time state (bullets, message timer, mid-code DataPos, current inventory). |
| F-2 | ZZT's editor refuses to edit a file with IsSave ≠ 0 or flag `SECRET`. Loading it with the editor's **L** shows "Can not edit a saved game!" / "Can not edit <Name>!" and blanks the world, unless the `DEBUG` flag is set. Pressing **E** on the title **always** replaces such a world with a blank one, debug or not (`WorldUnload; WorldCreate`). This includes every world started from the command line, `ZZT.CFG` or the default `TOWN` (titleOnly forces IsSave), and any world after a game has been played (the first unpause sets IsSave). | `EDITOR.PAS (L620–624, L736–749)`; `GAME.PAS L740, L1566` | INFO (playtest notes) |
| F-3 | Restoring a save does not call `BoardEnter` (StartPlayerX/Y come from the file; BoardTimeSec continues from the file). | `GameTitleLoop 'R' (L1659–1664)` | INFO |
| F-4 | A save made while the player is boxed in can be unplayable. Saving is always allowed ([MOZ-OOPS]). | `ElementPlayerTick 'S' (L1434–1436)` | INFO |
| F-5 | On load failure caused by a bad header (WorldType < −1), the previous world has already been freed (`WorldUnload` runs before the header is read). | `WorldLoad (L715–727)` | INFO |
| F-6 | Board export/import (`.BRD` = 2-byte length + board block). ZZT's import resets all four exits to 0 but **keeps passage destinations**, which may then point at the wrong boards or past BoardCount. | `EDITOR.PAS › EditorTransferBoard (L528–586)` | Our `.BRD` import: apply P-PASS-2 and P-EXIT-1 immediately. |
| F-7 | The world file is read in one pass. Data after the last board is ignored. Header bytes 279..511 are ignored and written back as zeros. | `WorldLoad`, `WorldSave` | INFO |

---

## 11. Editor-introduced corruption and what other editors do (X-)

### 11.1 ZZT 3.2's built-in editor (derived from [REC] unless noted)

| ID | Defect | Source | Consequence | Our editor |
|---|---|---|---|---|
| X-ZZTED-1 | The copy/paste buffer keeps a raw `Data` pointer. After the original is deleted, or after switching boards (`BoardClose` frees all code), pasting copies **freed memory** as the new object's code. | `EditorEditStat (L518–523)` (`copiedStat := Board.Stats[statId]`), `EditorPlaceTile (L233–236)`, `AddStat (L911–914)` | Garbage code in pasted objects | Our clipboard holds code by value |
| X-ZZTED-2 | Editing the code of one member of a bind group frees the **shared** buffer (`FreeMem(Data, DataLen)`) and allocates a new one only for that stat. The other members keep a dangling pointer. | `EditorEditStatText (L366–375)` | Corrupted code for the other members; heap corruption on the next `BoardClose` | S-CODE-6 |
| X-ZZTED-3 | Opening code in the editor: lines > 50 characters are truncated, a final line without a CR is dropped or garbled (one byte is read past the end), and more than 1024 lines overflow the window. | `CopyStatDataToTextWindow (L873–896)`, `TextWindowAppend` | Code damage merely from opening and closing an object | O-CODE-2, O-TEXT-1/3 (so our files survive a later trip through ZZT's editor) |
| X-ZZTED-4 | "Add new board" for a passage or exit when the world already has 101 boards: `EditorAppendBoard` silently does nothing, but P3 or the exit is still set to 101. | `EditorEditStatSettings (L474–484)`, `EditorEditBoardInfo (L317–326)`, `EditorAppendBoard (L53)` | Dangling links (P-PASS-2, P-EXIT-1) | Validator |
| X-ZZTED-5 | The start board = whichever board was being edited when the world was saved ([MOZ-OOPS] agrees). | `WorldSave` writes `World.Info.CurrentBoard` | Worlds that start on the wrong board or on the title screen | W-HDR-2 (an explicit field) |
| X-ZZTED-6 | `BoardCreate` leaves StartPlayerX/Y and `unkPad` stale, and erasing leaves stale colours on Empty tiles. | `GAME.PAS (L278–325, L996–997)` | Harmless, but bytes differ between "identical" boards. Empty colours matter (E-COL-1). | B-INFO-7. Preserve Empty colours. |
| X-ZZTED-7 | When the world was opened through **W** and then **E** is pressed, the editor edits the **live** state after the title screen ran: objects' DataPos, moved creatures, flags set by title objects (saved into the header), and possibly a message-timer stat at (0,0). | `EditorLoop (L620–643)` resets only if IsSave or SECRET | Worlds saved with run-time state baked in | Our editor never ticks the world. On import, offer "reset run-time state" (S-POS-2, S-CODE-4, W-HDR-7). |
| X-ZZTED-8 | The flood-fill queue is `array[0..255]` indexed by byte counters, so large fills wrap the queue. | `EditorFloodFill (L588–618)` | Incomplete or odd fills (cosmetic) | n/a |
| X-ZZTED-9 | MaxShots and the time limit are parsed with `Val` into byte and integer fields from up to 8 typed digits. Out-of-range input behaviour is **UNVERIFIED**. | `EditorEditBoardInfo (L307–337)` | Possibly wrong values | Our UI uses bounded numeric inputs |
| X-ZZTED-10 | ZZT writes live heap pointers into the stat Data field and junk into the player stat's unused fields. | `BoardClose`; 01-file-format §4.7 | Harmless | S-CODE-5, S-PLR-5 |
| X-ZZTED-11 | Pressing Esc in the board-exit selector of the Board Information window **clears that exit to 0**, because `EditorSelectBoard` returns 0 on Escape and the result is stored unconditionally. | `EditorEditBoardInfo (L317–327)`, `EditorSelectBoard (L1106–1109)` | Exits silently lost | Our UI: Esc = cancel |
| X-ZZTED-12 | Placing a copied *statted* tile checks and clears the **cursor** tile (`EditorPrepareModifyStatAtCursor` uses `cursorX/cursorY`), not the tile actually being placed. Flood fill (`X`) with a copied stat therefore runs the clear step on the cursor tile again and again (removing the stat just placed there) and calls `AddStat` on fill tiles that were never cleared. Filling over statted tiles leaves stacked stats (derived; the exact outcome depends on the fill order). | `EditorPlaceTile (L225–245)`, `EditorPrepareModifyStatAtCursor (L217–223)`, `EditorFloodFill (L588–618)` | S-STACK, S-ORPHAN in imported worlds | Validator |

### 11.2 KevEdit ([KEV])

| Behaviour | Source |
|---|---|
| Board size shown in **red when > 20,000 bytes** (a display warning; saving is not blocked). Saving is refused only when a board exceeds 65,535 bytes. | `src/dialogs/infobox.c (L267–275)`; `src/libzzt2/file.c (L400–403)` |
| Stat limit: `maxparams = ZZT_BOARD_MAX_PARAMS (151) + 1` "for the player", so up to 151 non-player stats, one more than ZZT's own 150 (S-CNT-3). [MOZ-OOPS] says KevEdit "counts out of 150, ignoring the player"; the exact KevEdit UI behaviour is **UNVERIFIED**. | `src/libzzt2/tiles.c (L296–297, L461–464)`; `zzt.h (L41)` |
| Board title and message editing capped at **42** characters (the real limits are 50 and 58). | `infobox.c (L284–301)` |
| Dangling exits and passage destinations clamped to 0 on world or board import. | `board.c (L260–285)`, `misc.c (L675–676, L705–706)` |
| New stats get Leader = Follower = −1, bind 0. Under = the existing tile if it is Empty, Fake or Water, otherwise Empty `$0F`. | `params.c (L153–161)`, `tiles.c (L266–284)` |
| Removing a stat renumbers Leader/Follower/bind references, and resets references to the removed stat (bind → 0). | `tiles.c (L223–264)` |
| Reads RLE count 0 as 256. Preserves the stat pointer bytes ("magic") as read. | `file.c (L284, L332–335, L455–458)` |
| Reciprocal exit link command (`*`) ([MOZ-OOPS]). | secondary |

---

## 12. Consolidated validation checklist

Severity: B = BLOCK, F = AUTO-FIX, W = WARN, I = INFO. "Fix" names the automatic or offered repair.

| ID | Check | Sev | Fix |
|---|---|---|---|
| W-BC-1 | 0 ≤ BoardCount ≤ 100 | B | — |
| W-BC-2/3 | Exactly BoardCount+1 blocks, exact lengths | B | writer |
| W-HDR-1 | WorldType = −1 | F | write −1 |
| W-HDR-2 | 0 ≤ start board ≤ BoardCount; ≠ 0 | B / W | pick board |
| W-HDR-3 | IsSave = 0 in `.ZZT` | F | 0 |
| W-HDR-5 | Starting Health > 0; no negative counters; Keys 0/1 | W / F | — |
| W-HDR-6 | TorchTicks, EnergizerTicks = 0 | W | — |
| W-HDR-7 | BoardTimeSec = BoardTimeHsec = 0 | F | 0 |
| W-HDR-9 | Unused header bytes zero | F | 0 |
| W-NAME-1 | Name = file base name (upper case) | F | rewrite |
| W-NAME-2 | File base name 1..8 characters, DOS-legal; A–Z 0–9 `-` preferred | B / W | — |
| W-NAME-3 | Not an official world name (W for a world not saved yet; I once the file has the name) | W / I | — |
| W-MEM-1 | Estimated heap need ≤ target profile; file ≤ ~420 KB | W | — |
| B-SIZE-1 | Every board ≤ 20,000 bytes | B | — |
| B-SIZE-2 | Headroom (default warn > 19,000; duplicator next to coded object) | W | — |
| B-RLE-1 | Runs total 1500 | B | writer |
| B-RLE-2 | Run counts 1..255 | F | writer |
| B-INFO-1 | Title ≤ 50 (B); ≤ 42 (W); non-empty (W) | B / W | truncate |
| B-INFO-3/5 | Booleans 0/1 | F | — |
| B-INFO-3 | Board 0 not dark | W | — |
| B-INFO-6 | Message ≤ 58; empty in `.ZZT` | B / F | clear |
| B-INFO-7 | StartPlayerX/Y = player position | F | set |
| B-INFO-8 | TimeLimitSec ≥ 0 | W | — |
| B-INFO-9 | Board unkPad zero | F | 0 |
| S-CNT-1/2 | 0 ≤ StatCount ≤ 151 | B | — |
| S-CNT-3 | StatCount ≤ 150 | B (expert W) | — |
| S-CNT-4 | StatCount ≤ 140 (headroom, configurable) | W | — |
| S-PLR-2 | Stat 0 inside 1..60 × 1..25 | B | — |
| S-PLR-3 | Tile under stat 0 = Player | F | set (4, `$1F`) |
| S-PLR-4 | Stat 0 Cycle ≠ 0 (all boards, especially board 0); = 1 | B / W | set 1 |
| S-PLR-5 | Stat 0 unused fields canonical | F | — |
| S-PLR-DUP | Extra Player tiles (with or without a stat) | W | — |
| S-PAIR | Statted element without a stat (see the 5.4 table for B vs W; BLOCK for Scroll, Passage, Duplicator, Bomb, Transporter, Object, Slime, Bear/Ruffian/Lion/Tiger) | B / W | add a default stat |
| S-ORPHAN-1 | Stat on a non-statted element | W | remove the stat or change the tile |
| S-ORPHAN-2 | Stat on a Monitor tile | B | remove |
| S-STACK-1 | ≤ 1 stat per tile | W | — |
| S-POS-1 | Stat coordinates inside 1..60 × 1..25 | B | — |
| S-POS-2 | Message timer at (0,0) in `.ZZT` | F | drop |
| S-CYC-1 | Cycle 0 on a non-passage | W | — |
| S-CYC-2 | Negative cycle | B (expert W) | — |
| S-CYC-3 | Transporter Cycle ≠ 0 | B | set 2 |
| S-CYC-6 | Cycle > 420 | W | — |
| S-STEP-1 | −1 ≤ StepX ≤ 1 and −1 ≤ StepY ≤ 1 (for elements that use Step; not the Star, whose step is never read) | B / F; W for the Transporter (never transports) | clamp |
| S-STEP-2/3 | Diagonal steps; (0,0) step on transporter, pusher, duplicator, blink wall | W | — |
| S-UNDER-1 | Under element ≤ 53 | B | — |
| S-UNDER-2 | Under not a statted element | B | Empty |
| S-UNDER-3 | Under ≠ Board edge | W | — |
| S-CENT-1/2/3 | Links valid, mutual, acyclic | B | −1 |
| S-CENT-4/5 | Canonical −1 links | F | −1 |
| S-CODE-2 | Bind target 1 ≤ k < own index | B | writer re-derives |
| S-CODE-3 | Code only on Object or Scroll | W | — |
| S-CODE-4 | DataPos 0 or −1 in `.ZZT` | W / F | 0 |
| S-CODE-5 | Pointer fields 0 | F | 0 |
| S-PARAM | Duplicator P2 ≤ 8 (B); bomb P1 = 0 (W); object P2 = 0 (W); ruffian P2 ≤ 8 (W); bear P1 ≤ 8 (W); star P2 ≠ 0 (W); blink wall P3 = 0 (F/W) | mixed | — |
| E-ID-1 | Element and Under IDs ≤ 53 | B | — |
| E-ID-2 | Element 46 | W | — |
| E-SPEC | Monitor, message timer, edge, star, bullet in the playfield | B / W | — |
| E-COL-1 | Preserve Empty and Under colours | rule | — |
| E-KEY-1 | Black key or door | W | — |
| P-PASS-1 | Passage has a stat | B | add |
| P-PASS-2 | P3 ≤ BoardCount | W | choose |
| P-PASS-3 | P3 ≠ 0 | W | — |
| P-PASS-4 | A matching passage colour exists on the destination (board 0 only if play can enter it) | W | — |
| P-PASS-5 | Show which passage receives the player (board 0 only if play can enter it) | I | — |
| P-EXIT-1 | Exit ≤ BoardCount | W | set 0 |
| P-EXIT-2 | Exits are reciprocal | W | make reciprocal |
| O-CODE-1 | CR-only line endings | F | convert |
| O-CODE-2 | Trailing CR | F | append |
| O-CODE-4 | No byte 0 in code (acts as end of program) (B); no byte 10 (W) | B / W | strip 0 |
| O-NAME-1..4 | @name position, effective name, ≤ 50 title, not ALL/OTHERS/SELF | W | — |
| O-LABEL-1..3, 5 | First-line label, > 20 characters, prefix collisions, hyperlink label > 20 | W | — |
| O-FLAG-1 | ≤ 10 distinct flags in use | W | — |
| O-FLAG-2 | Preset flags upper case, ≤ 20, valid characters | F / B / W | upper-case |
| O-FLAG-3 | `#set` of condition words | W | — |
| O-TEXT-1 | Lines ≤ 42 (W); ≤ 50 (strong W) | W | — |
| O-TEXT-3 | ≤ 1024 lines per text window | B / W | — |
| O-TEXT-4 | One-line message ≤ 50 | W | — |
| O-EXEC-2 | `#put` into row 25 | W | — |
| O-EXEC-5 | Empty kind word in `#put`/`#become`/`#change` | W (linter, L34) | — |
| O-EXEC-6/7 | Monitor/player/edge kinds; `#bind` by a bind target | W | — |
| R-TITLE-3 | Board 0 has active stats | I | — |
| R-DARK-2 | Dark board without torches | W | — |

---

## 13. Disagreements between sources (source wins)

| Secondary claim | What [REC] shows | Evidence |
|---|---|---|
| [MOZ-OOPS]: with several matching passages, ZZT uses the last one when scanning "left to right from the top row to the bottom" (row-major). | The scan is **column-major**: `for ix := 1 to BOARD_WIDTH do for iy := 1 to BOARD_HEIGHT do … newX := ix; newY := iy`. The chosen passage is the one in the **right-most** column, and the bottom-most one (largest Y) within that column. Example: passages at (10,20) and (50,5) → row-major picks (10,20); ZZT picks (50,5). | `GAME.PAS › BoardPassageTeleport (L1333–1339)` |
| [WIKI-FMT]: the stat pointer field is always set to 0 when saving. | ZZT copies the live `Data` pointer (01-file-format §12 has the same finding). | `GAME.PAS › BoardClose (L200)` |
| Secondary summaries say duplicators use a stat limit of 174. | The duplicator's own test is `StatCount < MAX_STAT + 24` (174), but it then calls `AddStat`, which refuses at 150. The **effective limit is 150**. | `ELEMENTS.PAS (L983–987)`, `GAME.PAS (L900)` |
| [WIKI-BOARD]: "can contain up to 150 stats"; [MOZ-OOPS]: "151 stat elements, including the player". | Consistent: 150 non-player (MAX_STAT) + the player. The array has one spare slot (StatCount 151 fits in memory), and [KEV] allows it (S-CNT-3). | `GAMEVARS.PAS (L30, L134)` |
| [MOZ-OOPS] (paraphrased): at the stat limit, bullets, duplicators and messages simply stop working. | They stop, **and** shooting, messages and slime overwrite fields of the last stat on the board (5.1, Fact 2). This adds to the secondary account rather than contradicting it. | `GAME.PAS (L1251–1257, L1157–1159)`, `ELEMENTS.PAS (L749–751)` |
| [WIKI-SIZE] (Memory limits page): "maximum theoretical size of a board is 65535 bytes". | `TWorld.BoardLen` is a *signed* `integer`, but `GetMem`/`BlockRead`/`FreeMem` take it as an unsigned `Word`, so 65,535 is the practical ceiling of the field. Not a real contradiction; recorded because the declared type suggests 32,767. Both are far above the 20,000-byte B-SIZE-1 limit. | `GAMEVARS.PAS (L140)`, `GAME.PAS › WorldLoad (L745–747)` |
| [WIKI-FMT]: the board Message "will only be displayed if ZZT's in-memory play state … also had an on-screen message". | Consistent with [REC]: the saved message-timer stat ticks only if the in-memory `Tiles[0][0]` is element 2 (S-POS-2). | `ELEMENTS.PAS (L62–78)`, `GAME.PAS (L1149–1161)` |
| A summary tool initially reported [MOZ-OOPS] as saying the keyword is spelled "aligned". | The article (quoted directly) and [REC] agree: **`ALLIGNED`**. Recorded so nobody "fixes" the spelling. | `OOP.PAS (L452)` |

All other secondary statements used here agree with [REC]: the 20,000-byte board limit (excluding the prefix), the start board = header CurrentBoard, StartPlayerX/Y mattering only for restored saves, run count 0 = 256, exits being one-way, board 0 not reachable by an edge, the `.HI` file and reload-by-name behaviour, the 1024-line text window, and `SECRET`/IsSave blocking ZZT's editor.

---

## 14. UNVERIFIED items

1. The exact Turbo Pascal runtime messages ("Runtime error 203" for heap exhaustion, "Runtime error 200" for division by zero) as displayed by ZZT 3.2. The *abort* follows from the absence of a `HeapError` handler and from TP semantics; the message text was not observed.
2. That Turbo Pascal 5.5 places `World` immediately after `Board` in the data segment (declaration order). This matters only for describing *what* a stat overflow corrupts, not *whether* it corrupts.
3. Turbo Pascal 5.5 heap allocation granularity and per-block overhead (used in the W-MEM-1 estimate).
4. Behaviour of `Val` when ZZT's editor receives out-of-range numbers for MaxShots or the time limit (X-ZZTED-9).
5. The free-memory figures and world-size ballparks are from [WIKI-SIZE] and [MOZ-OOPS] (secondary measurements), not from [REC].
6. KevEdit's exact on-screen stat-count wording or limit (S-CNT-3); only the `maxparams` code was read. Whether KevEdit transfers code when a bind owner is deleted (S-CODE-7).
7. All items marked "derived" (for example the garbage values read through `Board.Stats[-1]`, the black-key gem arithmetic, `#give` overflow failing, negative-cycle timing, the empty kind word → Board edge, and edge-ring persistence) follow from the source but were not tested in ZZT 3.2. **Recommended:** a playtest suite in Zeta or DOSBox with one tiny world per "derived" rule before relying on any of them for anything other than *preventing* the situation.
8. ~~The visible text-window width~~ Geometry re-derived from `TXTWIND.PAS › TextWindowInit` and `TextWindowDrawLine` during the index review (42 clean characters, 43rd on the arrow column, 44th on the border; 37/38 for hyperlink text). Only the on-screen observation is still missing.
9. What Turbo Pascal 5.5 does on `FreeMem` of a pointer that is not a heap block (reached by `RemoveStat(-1)`, section 1): "Runtime error 204" or silent free-list corruption.
10. Whether Turbo Pascal 5.5 tests a `boolean` byte as "non-zero = true" or "= 1" (affects the exact black-key/black-door arithmetic in E-KEY).
11. The largest single `GetMem` block in Turbo Pascal 5.5 (about 65,520 bytes), relevant only to BoardLen values above 32,767.

Not used: https://tcrf.net/Bugs:ZZT appeared in search results, but its fetched content contained instructions aimed at automated agents instead of bug descriptions, so nothing from it is cited here.

---

## 15. Sources

* Reconstruction of ZZT, commit `ef32f440c07e5abe52b924e1ea6b0417f8f1ac6c`: `SRC/GAMEVARS.PAS`, `SRC/GAME.PAS`, `SRC/ELEMENTS.PAS`, `SRC/EDITOR.PAS`, `SRC/OOP.PAS`, `SRC/TXTWIND.PAS`, `SRC/SOUNDS.PAS`, `SRC/ZZT.PAS`, `BUILD.BAT`, `README.MD`. https://github.com/asiekierka/reconstruction-of-zzt
* KevEdit, commit `39e1bbaa75ac2eb62e3eb61aa8d1e13c0af67bfb`: `src/libzzt2/zzt.h`, `file.c`, `board.c`, `tiles.c`, `params.c`; `src/dialogs/infobox.c`; `src/kevedit/misc.c`. https://github.com/cknave/kevedit
* Wiki of ZZT: [Size limits](https://wiki.zzt.org/wiki/Size_limits), [Board](https://wiki.zzt.org/wiki/Board), [ZZT file format](https://wiki.zzt.org/wiki/ZZT_file_format)
* Museum of ZZT: [ZZT Oops - Common Mistakes By Beginners](https://museumofzzt.com/article/458/zzt-oops-common-mistakes-by-beginners)
* Companion documents: `docs/research/01-file-format.md`, `docs/research/02-elements.md`

---

## Verification log

Adversarial fact-check, 2026-12-04. Every byte offset, constant, table value, identifier and behavioural claim was re-derived from the Reconstruction source at commit `ef32f440…` (local copy `reference/reconstruction-of-zzt`, same commit, so the line numbers match). KevEdit citations were re-read from the raw files at commit `39e1bba`. [WIKI-SIZE]/Memory limits, [WIKI-FMT] and [MOZ-OOPS] were re-fetched for the secondary claims. "Derived" below means read from the source, not run in the engine.

### Corrections

| # | Where | Was | Now | Source |
|---|---|---|---|---|
| 1 | §1 | `{$I-}` "in every unit" | Only in EDITOR, ELEMENTS, GAME, OOP, TXTWIND, VIDEO, ZZT. Not in GAMEVARS, INPUT, KEYS, SOUNDS. | grep `{$I-}` over `SRC/*.PAS` |
| 2 | §1 | `Stats[-1]` described only as "garbage" | Added the byte map of `Stats[-1]` with an intact ring (Cycle = StepX = StepY = 256, P3 = 0, DataLen = 1, Data = `0001:0001`, …) and the derived effect of `RemoveStat(-1)` (shifts every stat down one slot). | `GAMEVARS.PAS (L80–92, L130–136)`, `GAME.PAS › RemoveStat (L927–969)`, `BoardCreate (L291–298)` |
| 3 | §2 | Theoretical max BoardLen = 32,767 (signed) | The field is signed, but every consumer takes it as `Word`, so the practical ceiling is 65,535. Added to §13 as a wiki/source note. | `GAMEVARS.PAS L140`, `GAME.PAS › WorldLoad (L745–747)` |
| 4 | §2, §5.8, §9.8 | `CurrentTick` 1..420 | It also restarts at `Random(100)` (0..99) on play-loop entry and on every unpause. | `GAME.PAS (L1515, L1564)` |
| 5 | W-BC-1 | BoardCount > 100 writes `BoardData[101..]`/`BoardLen[101..]` "into World.Info" | `BoardData[101..]` overwrites `BoardLen[0..]`; `BoardLen[101..]` overwrites `World.Info`. | `TWorld` field order, `GAMEVARS.PAS (L137–143)` |
| 6 | W-HDR-2 | Only the "> BoardCount" case was described | Added: a negative CurrentBoard escapes the `BoardOpen` fallback (`>` test only); a title-only start masks a bad value until Play. | `GAME.PAS › BoardOpen (L222–223)`, `WorldLoad (L737–741)` |
| 7 | W-HDR-8, F-2 | SECRET/IsSave refusal "unless debug is on" (for both paths) | The debug exception applies only to the editor's **L** load. **E** from the title always blanks such a world. | `EDITOR.PAS (L620–624)` vs `(L736–749)` |
| 8 | §3.3, §9.1, F-2 | Title-only load happens with command-line/`ZZT.CFG` worlds | It also happens for the default startup world `TOWN`. | `ZZT.PAS (L150)`, `GAME.PAS (L1488–1498)` |
| 9 | §4.1 | "Only `WorldCreate` → `BoardCreate` resets the ring"; `BoardCreate` leaves only StartPlayerX/Y and unkPad stale | `BoardCreate` also runs from `EditorAppendBoard`, editor **Z** and a failed `.BRD` import. Added the `Tiles[0][0]` = element 2 residue. `BoardCreate` also leaves stat 0's Step, P1–P3, Follower, Leader, DataPos and unk fields stale. | `GAME.PAS (L278–325, L1149–1161)`, `EDITOR.PAS (L51–69, L762–771, L553–556)` |
| 10 | §5.1 | `OopPlaceTile` at the stat limit "leaves Empty" | It leaves Empty only when the target had no stat. A statted target is removed first, which frees a slot, so that placement succeeds. | `OOP.PAS (L426–436)`, `GAME.PAS › BoardDamageTile (L1211–1222)` |
| 11 | S-PLR-6 | Under "is what appears when the player first moves away" | Not true after passage arrival: the first step uses the pause-mode branch, which does not touch Under. | `GAME.PAS (L1341–1342, L1548–1559)` |
| 12 | §5.3 | A player clone "moves, shoots and lights torches like the player" | A clone's tick moves **stat 0** to the tile next to the clone (`MoveStat(0, X+dx, Y+dy)` evaluated with the clone's X/Y). Shots come from the clone. | `ELEMENTS.PAS › ElementPlayerTick (L1375, L1391–1400)` |
| 13 | §5.3 | Blink-ray hazard listed for fake players only | Added: a blink ray on a clone also hangs (it keeps removing whatever stat has that index). | `ELEMENTS.PAS (L837–855)` |
| 14 | §5.4 Bomb | Stat-less bomb touch "corrupts the tile array and StatCount area" | It writes only the colour of edge tile (61,15) (P1 is byte 8 of `Stats[-1]`). Afterwards stat-less bombs draw as `9`. | `ELEMENTS.PAS (L546–553, L582–594)` |
| 15 | §5.4 Transporter | Stat-less draw "crashes if it reads 0" | With an intact ring `Stats[-1].Cycle` = 256, so there is no crash, only a garbage glyph. Touch does nothing (it acts as a wall). Severity BLOCK kept. | `ELEMENTS.PAS (L596–605, L659–667)` |
| 16 | §5.4 Slime | Stat-less slime "inert", **WARN** | Touch → `DamageStat(-1)` → `RemoveStat(-1)`: catastrophic. Now **BLOCK**. | `ELEMENTS.PAS › ElementSlimeTouch (L768–778)` |
| 17 | §5.4 Object | Touch sends TOUCH to stat 1 | Clarified: this ignores stat 1's lock (positive id). Bullets send SHOT to stat 1 the same way. | `OOP.PAS › OopSend (L497–513)`, `ELEMENTS.PAS (L382–385, L954–961)` |
| 18 | §5.4 Scroll | "memory corruption" | Detailed: it punches an Empty hole in the ring at (61,22), executes 1 byte from `0001:0001`, then calls `RemoveStat(-1)`. | `ELEMENTS.PAS (L1021–1040)` |
| 19 | S-POS-1 | "X > 61 or Y > 26: outside `Board.Tiles`" | Y > 26 aliases into the next column, which is still inside the array. Only X > 61 (or X = 61 with Y > 26) leaves the array. | `TBoard.Tiles` layout |
| 20 | S-POS-2 | A saved message timer "normally" lingers inert | It depends on `Tiles[0][0]`. If that is element 2 (common after leaving a board mid-message), the old message re-displays and the timer finishes. | `ELEMENTS.PAS (L62–78)`, `GAME.PAS (L907, L920, L1149–1161)` |
| 21 | §5.11 | A head "adopts an orthogonally adjacent segment"; `RemoveStat` relinks "all stats" | Adoption is done by any chain member, at the tile behind or beside the tile it just vacated. `RemoveStat` relinks stats 1..StatCount (stat 0 is skipped). Added: Follower ≤ −2 continues into `Stats[-2]`; a segment's Leader ≤ −2 is a legal transient. | `ELEMENTS.PAS (L244–317)`, `GAME.PAS (L949–963)` |
| 22 | S-CODE-2 | k ≥ own index "copies a stale pointer from the previous board" | That is true only for k > own index. For k = own index the stat keeps the file pointer and a negative DataLen. Noted that ZZT writes k = the highest earlier sharer. | `GAME.PAS (L192–199, L261–263)` |
| 23 | S-CODE-5 | The pointer field "is never dereferenced" | Added: it is compared in `BoardClose` bind detection (cross-reference to 01 §4.7). | `GAME.PAS (L194–198)` |
| 24 | S-PARAM Duplicator P1 | "others look like phase 0" | All other values (including 0) draw glyph 250, the same as phase 1. Glyphs listed. | `ELEMENTS.PAS (L920–930)` |
| 25 | S-PARAM Transporter | "lands on the first walkable tile after a transporter facing the opposite way" | Candidates are the tile directly beyond the entered transporter and the tile beyond each opposite-facing transporter. A non-walkable candidate is pushed first. The search ends at any Board-edge element. It only triggers when the direction equals Step. | `ELEMENTS.PAS (L596–644)` |
| 26 | E-ID-2 | "`InitElementDefs` never sets index 46" | Index 46 gets the loop defaults (including Color `$FF`) and no specific assignment. | `ELEMENTS.PAS (L1522–1547)` |
| 27 | E-SPEC edge | — (omission) | The entry point comes from stat 0's position. An edge tile also stops transporter searches and joins Line drawing. | `ELEMENTS.PAS (L398–411, L615, L1220–1234)` |
| 28 | E-COL | Choice-colour rule only | Added: fixed-colour kinds ignore a colour word; the white-on-choice transform; `#become` uses the Under colour; `#die`/`#become empty` leave Empty with hidden colour `$70`. | `OOP.PAS (L407–440, L787–790, L855–860)`, `ELEMENTS.PAS (L1549–1550)` |
| 29 | E-KEY | Black key/door arithmetic for gems < 256 / ≥ 256 | Added the negative-gems case and flagged the TP boolean-test assumption **UNVERIFIED**. | `ELEMENTS.PAS (L1042–1058, L1097–1116)` |
| 30 | §7.1, §13 | The winning passage is "the lowest one" in its column | Reworded as the bottom-most (largest Y) to remove the ambiguity. | `GAME.PAS (L1334–1339)` |
| 31 | O-CODE-4 | An embedded byte 0 "is read as an ordinary character"; WARN | Byte 0 is treated exactly like end-of-data: it halts the object (`position := -1`), ends text lines, stops line skips. Now **BLOCK**. | `OOP.PAS (L49–59, L107–112, L474–485, L817–829)` |
| 32 | O-NAME-2 | A digit-initial name is "unaddressable" | It is reachable by an empty target (`#send :label`). Derived. | `OOP.PAS (L243–256, L282)` |
| 33 | O-LABEL-5 | Label ≤ 20 characters; "ZZT.DAT or current directory" | The 20 characters are taken before the `;` search. Added the `.HLP` suffix and `*` (force disk) rules, and that help-file internal jumps use only 19 characters. | `TXTWIND.PAS (L293–331, L518–598)` |
| 34 | O-TEXT-3 | Stop list: movement, `#end`, `#idle`, `#die`/`#become`, limit | Completed: `#go`, successful `#try`, `/`, `?`, `#shoot`, `#throwstar`, end of code. `#walk`/`#send`/`#restart` do not stop. | `OOP.PAS (L571–823)` |
| 35 | O-TEXT-4 | — (omission) | A blank line after a single text line produces a 2-line window. Leading blank lines are ignored. | `OOP.PAS (L814–816)` |
| 36 | O-EXEC-5 | Empty kind word = missing or digit-initial | Added the colour-only case (`#become red`). | `OOP.PAS (L358–375)` |
| 37 | O-EXEC-7 | — (omission) | `#bind` targets the lowest-index stat with the name, which may be the binder itself (it frees its own code). | `OOP.PAS (L791–799)`, `OopIterateStat` |
| 38 | §9.7 | Blink-ray crushes listed as a re-enter-when-zapped trigger | A crush loops `DamageStat` until health ≤ 0, so it is always fatal. Removed it from the trigger list and added a note. | `ELEMENTS.PAS (L851–855)` |
| 39 | §11.1 | — (omissions) | Added X-ZZTED-11 (Esc in the exit selector clears the exit) and X-ZZTED-12 (pasting a copied stat clears the cursor tile, not the target, during flood fill). | `EDITOR.PAS (L217–245, L317–327, L588–618, L1106–1109)` |
| 40 | §0.2 | [WIKI-SIZE] URL | It now redirects to Memory_limits. The figures 315,762 / 391,650 / 432,770 / 448,931 / 549,906 and the 300/350/400/420 KB guidance were re-confirmed there. | https://wiki.zzt.org/wiki/Memory_limits |
| 41 | §12 | S-PAIR and O-CODE-4 rows | Updated to match 16 and 31. | — |
| 42 | O-EXEC-5, §12 | Empty kind word: "**BLOCK** in the linter (this is never intended)" | Linter **WARN** (03-zzt-oop.md rule L34). Cross-document contradiction found during the index review (2026-12-04); 03's severity policy forbids an ERROR on code ZZT runs as written, and board-edge placement is a deliberate trick (E-SPEC). | `OOP.PAS › OopParseTile (L358–375)`; 03 §16.1 |
| 43 | O-TEXT-1, O-TEXT-2, §14 item 8 | "43 visible characters"; "about 38" for hyperlinks | Stated both limits exactly: 42 clean + 1 on the arrow column (plain); 37 clean + 1 (hyperlink). Now consistent with 03 §13.3. | `TXTWIND.PAS › TextWindowInit (L634–658)`, `TextWindowDrawLine (L147–188)` |
| 44 | W-HDR-9, S-CODE-5, S-PLR-5, B-INFO-7 (scope note) | AUTO-FIX rules read as always applied on save | AUTO-FIX applies to new or modified data and to "clean export"; when re-saving an opened world in preserve mode, untouched bytes are kept and the fixes are offered instead (01-file-format.md §10.1). | 01-file-format.md §10.1 |
| 45 | §9.7 | A crush on a re-enter board "moves the player to the start point after each hit" | Corrected (2026-12-05). The ray's first `BoardDamageTile` already sends a surviving player to the start point and empties its cell, so the ray continues and no crush happens. A crush is still always fatal. It is reached on a re-enter board only when the first hit was fatal. | `ELEMENTS.PAS (L834–855)`, `GAME.PAS (L1177–1194)` |
| 46 | S-POS-2, 01 §4.7 | The saved message timer was a parser **warning**, so a world ZZT saved mid-message (the official TOWN) opened with a "problems" notice | Parser **info** (`stat-message-timer`): ZZT writes it and never trips on it (`DisplayMessage` removes any (0,0) stat before adding one; the stat ticks only while `Tiles[0][0]` is element 2). S-POS-2 still tidies it. Added the title-screen removal. Official-worlds review, 2026-12-06. | `GAME.PAS (L1149–1161, L216–268, L1503–1506)`, `ELEMENTS.PAS (L62–78)` |
| 47 | W-NAME-3 | **WARN** whenever the name is official; the W list "shows the description instead of your title" | **INFO** once the file has the name (the official world itself), **WARN** only for a world not saved yet whose Name is official. The W list replaces the **file name**, never a title; the `.HI` file is `Name + '.HI'`; the playtest copy is `ZGCTEST`. 2026-12-06. | `ZZT.PAS (L130–144)`, `GAME.PAS › GameWorldLoad (L846–851)`, `EDITOR.PAS › HighScoresLoad (L943)` |
| 48 | P-PASS-4/5 | Checked on board 0 like any board | Skipped on board 0 unless play can enter it (start board 0, a passage to 0, or a program on another board that can create a passage, found from the engine's own tokenising so that trailing words after the command still count; a `#change` from passage to passage only recolours and a scroll's `#become` does not last, so neither counts, as for lint L54 and L95). On the title screen stat 0 is the Monitor. 2026-12-06. | `GAME.PAS › GameTitleLoop (L1610–1645)`, `OOP.PAS › OopPlaceTile (L407–436)`, `OopExecute (L812–813)`, `ELEMENTS.PAS › ElementScrollTouch (L1036–1039)` |
| 49 | B-INFO-1 | ZZT's editor "forces a non-empty title" | Only for a new board. Clear board (**Z**) and an empty answer to the rename prompt leave a board untitled. 2026-12-06. | `EDITOR.PAS (L51–67, L301–303, L762–767)`, `GAME.PAS (L282, L1066)` |
| 50 | B-INFO-6 | "Displayed only by a message-timer stat" (no condition given) | States when that happens: a saved timer, and `Tiles[0][0]` = element 2 on entry; never on the title screen. 2026-12-06. | `GAME.PAS (L216–268, L1503–1506)`, `ELEMENTS.PAS (L62–78)` |
| 51 | §5.6 S-STACK | When either stat moves or dies, "the other is left on the restored Under tile (an orphan)" | The restored tile is the leaving stat's own Under; when that is a statted element the left-behind stat becomes that element (seen in two official worlds: creatures stacked on creatures with a different creature saved underneath). 2026-12-06. | `GAME.PAS › MoveStat (L1006–1027)`, `RemoveStat (L945)`, `GetStatIdAt (L971–984)`, `GamePlayLoop (L1573)` |

### Re-verified without change (sample of the load-bearing items)

* **Constants:** MAX_STAT 150, MAX_ELEMENT 53, MAX_BOARD 100, MAX_FLAG 10, 60×25, header 512, TORCH_DURATION 200, TORCH_DIST_SQR 50, energizer 75, `TIoTmpBuf` = `array[0..19999]`, `MAX_TEXT_WINDOW_LINES` 1024, `TTextWindowLine` = `string[50]`, `OopWord` = `string[20]`, `COLOR_SPECIAL_MIN` `$F0`.
* **Board size formula:** 51 + 3R + 86 + 2 + Σ(33 + owned code). TStat = 33 and TBoardInfo = 86 bytes, recomputed from the field lists. Minimum R = 6. The 229-byte / 19,771-byte and 9,622-byte extremes are correct.
* **RLE:** run count 0 = 256; the encoder caps runs at 255 and lets them cross rows.
* **Player and stats:** neighbour order N, S, W, E; the entry rows/columns 25/1/60/1; passage column-major last-match; `AddStat` limit `< MAX_STAT`; duplicator `< MAX_STAT + 24`; duplicator Cycle = `(9 − P2)·3`.
* **Behaviour formulas:** bear `8 − P1`; ruffian `(P2 + 8) <= Random(17)`; lion/shark `P1 < Random(10)`; tiger `Random(10)·3 <= rate`; gun `Random(9) < rate`; bomb P1 states; star P2 byte underflow; blink wall P3 reset `P1 + 1`.
* **Monitor and labels:** the Monitor exit key set; `ALLIGNED` spelling; 33-command limit (`insCount > 32`); label search with `#13':'`, case-insensitive, rejecting a following A–Z or `_`.
* **Flags:** an 11th flag overwrites slot 10.
* **`#put`:** refuses row 25; `#char` accepts 1..255; `#cycle` accepts > 0; `#give`/`#take` test `>= 0`; TIME = BoardTimeSec.
* **Text window:** geometry (text from column 9, border at column 52, 43 visible characters, 38 for hyperlinks); editor caps lines at 42 (`Width − 7` / `− 8`); board-title prompt is 34 characters; file prompt is 8 characters `[A-Z0-9-]`.
* **Header:** WorldType handling; `WorldSave` zero-fills the header (bytes 279..511 are 0); IsSave is set on unpause and by title-only loads; `GameWorldSave` renames only for `.ZZT`; `.BRD` import zeroes the exits; the W-list descriptions.
* **KevEdit:**
  * `ZZT_BOARD_MAX_FILESIZE` 20000 (zzt.h L33); `ZZT_BOARD_MAX_PARAMS` 151 (L41); `maxparams = 151 + 1` (tiles.c L296–297).
  * The size label turns red above 20,000 (infobox.c L271); titles and messages are capped at 42 (L284–301); saving is refused above 65,535 (file.c L400–403); a run count of 0 is read as 256 (file.c L284).
  * New stats get Leader = Follower = −1 and Under = Empty `$0F` (params.c L153–161).
  * Removing a stat relinks references and resets a removed bind target to 0 (tiles.c L223–264); dangling links are clamped (board.c L260–285).
* **Secondary sources:** [MOZ-OOPS] does say the passage scan is row-major (disagreement stands); [WIKI-FMT] does say the pointer is saved as 0 (disagreement stands).
