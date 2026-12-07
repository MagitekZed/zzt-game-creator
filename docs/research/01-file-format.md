# 01 — ZZT 3.2 file formats: world (.ZZT), saved game (.SAV), board export (.BRD), high scores (.HI)

Status: implementation-ready. Every layout fact below was taken from the Reconstruction of ZZT source and then checked
by parsing the official `DEMO.ZZT` that ships with it (see section 13). Anything not confirmed is marked **UNVERIFIED**.

---

## 0. Sources and conventions

### 0.1 Sources

| Tag | Source | What it was used for |
|---|---|---|
| **[REC]** | Reconstruction of ZZT, `asiekierka/reconstruction-of-zzt`, branch `master`, commit `ef32f440c07e5abe52b924e1ea6b0417f8f1ac6c` (2025-06-30). Raw files at `https://raw.githubusercontent.com/asiekierka/reconstruction-of-zzt/master/SRC/<FILE>.PAS`. A local clone at the same commit now exists at `reference\reconstruction-of-zzt` and was used for the fact-check (see Verification log). The README says the build is byte-for-byte identical to the ZZT 3.2 executable and is built with **Turbo Pascal 5.5**. | Primary source for everything. |
| [REC-DEMO] | `RES/DEMO.ZZT` from the same repository (26,465 bytes, 16 boards). | Checking that the layout is right (section 13). |
| [WIKI] | Wiki of ZZT, "ZZT file format", `https://wiki.zzt.org/wiki/ZZT_file_format` (revision 778). | Secondary cross-check. |
| [KEV] | KevEdit, `https://github.com/cknave/kevedit`, branch `main`, `src/libzzt2/zzt.h` and `src/libzzt2/file.c`. | Secondary cross-check (an editor that already writes files ZZT accepts). |

Citation style: `GAME.PAS › BoardClose` means procedure `BoardClose` in `SRC/GAME.PAS` of [REC].

### 0.2 Compiler facts that shape the binary layout

| Fact | Evidence |
|---|---|
| All multi-byte integers are **little-endian** (x86). | Turbo Pascal on 8086. Matches [REC-DEMO] (for example `64 00` = Health 100 at 0x0F). |
| `byte` = 1 byte, unsigned 0..255. `char` = 1 byte. `boolean` = 1 byte (ZZT writes only 0 = false and 1 = true). `integer` = 2 bytes, **signed** −32768..32767. `pointer` / `^T` = 4 bytes (a real-mode far pointer). | Turbo Pascal 5.5 type sizes. They sum to exactly the record sizes confirmed against [REC-DEMO] (for example, a 33-byte stat). |
| **Records are packed.** Turbo Pascal 5.5 does not insert padding between record fields. Every record below is just its fields laid end to end in order. | `TBoardInfo.unkPad` is declared `array[70 .. 85]`. Its index range matches its packed byte offset (70), which suggests the reconstructor numbered it by offset. Parsing [REC-DEMO] with packed sizes consumes every board exactly. |
| **Range checking is off.** No unit has `{$R+}`, and `BUILD.BAT` runs `TPC /B /EBIN /GD /ISRC /USRC SRC\ZZT.PAS` with no `$R` switch, so Turbo Pascal's default `{$R-}` applies. An out-of-range array index or a byte wrap-around is **not** trapped: it silently reads or writes neighbouring memory. | `grep '{\$[A-Z]'` over all units finds only `$I-`, `$V-`, `$F+`/`$F-` and (in `ZZT.PAS`) `$M 49152,163840,655360`. |
| I/O checking is off (`{$I-}`) in GAME, EDITOR, ELEMENTS, OOP, TXTWIND, VIDEO and ZZT (every unit except GAMEVARS, INPUT, KEYS and SOUNDS, which do no file I/O of world data). Errors are polled with `IOResult` only where the code calls `DisplayIOError` (or `IOResult` directly, as in `HighScoresLoad`). | Unit headers (`grep '{\$[A-Z]'`); `GAME.PAS › DisplayIOError`. |

### 0.3 Turbo Pascal `string[N]` on disk

A `string[N]` takes exactly **N+1 bytes**:

| Byte | Content |
|---|---|
| 0 | Length `L`, 0..N (unsigned byte) |
| 1..L | The characters (raw CP437 bytes) |
| L+1..N | **Undefined.** Whatever was in memory. ZZT writes these bytes unchanged because it saves whole records with `Move`. |

* ZZT never reads past `L`: string comparison, display and concatenation all use the length byte. Bytes after `L` have no effect.
* Proof that the tail holds junk in real files: in [REC-DEMO] the world name is length 4 `"DEMO"`, yet the byte after it (0x22) is `0x36` (`'6'`), left over from an earlier value. The board-0 title tail is also non-zero.
* **`L` is never validated.** If `L > N`, Turbo Pascal string operations would read past the field into the next fields or records. A writer **must** keep `L ≤ N`. A reader should clamp or reject.
* **Recommendation for our writer:** fill bytes `L+1..N` with `0x00`. KevEdit also pads with zeros ([KEV] `_zzt_outspad`).

---

## 1. Pascal type declarations (verbatim from `GAMEVARS.PAS`)

```pascal
const
    MAX_STAT = 150;
    MAX_ELEMENT = 53;
    MAX_BOARD = 100;
    MAX_FLAG = 10;
    BOARD_WIDTH = 60;
    BOARD_HEIGHT = 25;
    WORLD_FILE_HEADER_SIZE = 512;
    HIGH_SCORE_COUNT = 30;
type
    TString50 = string[50];
    TTile = record
        Element: byte;
        Color: byte;
    end;
    TStat = record
        X, Y: byte;
        StepX, StepY: integer;
        Cycle: integer;
        P1, P2, P3: byte;
        Follower: integer;
        Leader: integer;
        Under: TTile;
        Data: ^string;
        DataPos: integer;
        DataLen: integer;
        unk1, unk2: pointer;
    end;
    TRleTile = record
        Count: byte;
        Tile: TTile;
    end;
    TBoardInfo = record
        MaxShots: byte;
        IsDark: boolean;
        NeighborBoards: array[0 .. 3] of byte;
        ReenterWhenZapped: boolean;
        Message: string[58];
        StartPlayerX: byte;
        StartPlayerY: byte;
        TimeLimitSec: integer;
        unkPad: array[70 .. 85] of byte;
    end;
    TWorldInfo = record
        Ammo: integer;
        Gems: integer;
        Keys: array [1..7] of boolean;
        Health: integer;
        CurrentBoard: integer;
        Torches: integer;
        TorchTicks: integer;
        EnergizerTicks: integer;
        unk1: integer;
        Score: integer;
        Name: string[20];
        Flags: array[1 .. MAX_FLAG] of string[20];
        BoardTimeSec: integer;
        BoardTimeHsec: integer;
        IsSave: boolean;
        unkPad: array[0 .. 13] of byte;
    end;
    TBoard = record                         { in-memory only }
        Name: TString50;
        Tiles: array[0 .. BOARD_WIDTH + 1] of array[0 .. BOARD_HEIGHT + 1] of TTile;
        StatCount: integer;
        Stats: array[0 .. MAX_STAT + 1] of TStat;
        Info: TBoardInfo;
    end;
    TWorld = record                         { in-memory only }
        BoardCount: integer;
        BoardData: array[0 .. MAX_BOARD] of pointer;
        BoardLen: array[0 .. MAX_BOARD] of integer;
        Info: TWorldInfo;
        EditorStatSettings: array[0 .. MAX_ELEMENT] of TEditorStatSetting;
    end;
    THighScoreEntry = record
        Name: TString50;
        Score: integer;
    end;
    THighScoreList = array[1 .. HIGH_SCORE_COUNT] of THighScoreEntry;
    TIoTmpBuf = array[0 .. 19999] of byte;
```

Notes:
* `TBoard` and `TWorld` are **never written to disk as records**. A board is serialized field by field by `BoardClose` (section 4). Of `TWorld`, only `BoardCount` and `Info` go to disk. `EditorStatSettings`, the remembered parameters of the built-in editor, is **not saved**.
* In memory, `Board.Tiles` is indexed `[x][y]` with x from 0..61 and y from 0..26, so the board edge ring is included and x is the **outer** index. The file stores only x 1..60 and y 1..25, in **row-major** order (x varies fastest). See 4.3.
* `TElementDef` (also in GAMEVARS) is the in-memory element property table `ElementDefs[0..53]`, built at startup by `ELEMENTS.PAS › InitElementDefs`. It is **not part of any file**. It matters here only because tile element bytes index into it (section 9).

### 1.1 Record sizes and field offsets

**`TTile`: 2 bytes**

| Off | Size | Type | Field |
|---|---|---|---|
| 0 | 1 | byte | Element (element ID, section 9) |
| 1 | 1 | byte | Color (VGA attribute: high nibble = background/blink, low nibble = foreground. For text elements 47–53 this byte holds the **character code**, see section 9) |

**`TRleTile`: 3 bytes.** The order on disk is Count, Element, Color.

| Off | Size | Type | Field |
|---|---|---|---|
| 0 | 1 | byte | Count |
| 1 | 1 | byte | Tile.Element |
| 2 | 1 | byte | Tile.Color |

**`TStat`: 33 bytes (0x21)**

| Off | Hex | Size | Type | Field |
|---|---|---|---|---|
| 0 | 0x00 | 1 | byte | X |
| 1 | 0x01 | 1 | byte | Y |
| 2 | 0x02 | 2 | int16 | StepX |
| 4 | 0x04 | 2 | int16 | StepY |
| 6 | 0x06 | 2 | int16 | Cycle |
| 8 | 0x08 | 1 | byte | P1 |
| 9 | 0x09 | 1 | byte | P2 |
| 10 | 0x0A | 1 | byte | P3 |
| 11 | 0x0B | 2 | int16 | Follower |
| 13 | 0x0D | 2 | int16 | Leader |
| 15 | 0x0F | 1 | byte | Under.Element |
| 16 | 0x10 | 1 | byte | Under.Color |
| 17 | 0x11 | 4 | pointer | Data (memory address of the code. Meaningless on disk) |
| 21 | 0x15 | 2 | int16 | DataPos |
| 23 | 0x17 | 2 | int16 | DataLen |
| 25 | 0x19 | 4 | pointer | unk1 (unused) |
| 29 | 0x1D | 4 | pointer | unk2 (unused) |
| 33 | 0x21 | — | — | end |

**`TBoardInfo`: 86 bytes (0x56)**

| Off | Hex | Size | Type | Field |
|---|---|---|---|---|
| 0 | 0x00 | 1 | byte | MaxShots |
| 1 | 0x01 | 1 | boolean | IsDark |
| 2 | 0x02 | 1 | byte | NeighborBoards[0] = **North** |
| 3 | 0x03 | 1 | byte | NeighborBoards[1] = **South** |
| 4 | 0x04 | 1 | byte | NeighborBoards[2] = **West** |
| 5 | 0x05 | 1 | byte | NeighborBoards[3] = **East** |
| 6 | 0x06 | 1 | boolean | ReenterWhenZapped |
| 7 | 0x07 | 1 | byte | Message length (0..58) |
| 8 | 0x08 | 58 | char[58] | Message characters |
| 66 | 0x42 | 1 | byte | StartPlayerX |
| 67 | 0x43 | 1 | byte | StartPlayerY |
| 68 | 0x44 | 2 | int16 | TimeLimitSec |
| 70 | 0x46 | 16 | byte[16] | unkPad (indices 70..85, unused) |
| 86 | 0x56 | — | — | end |

The neighbour order comes from `ELEMENTS.PAS › ElementBoardEdgeTouch`: `deltaY = -1` → index 0, `deltaY = 1` → 1, `deltaX = -1` → 2, otherwise → 3. The editor labels match: `EDITOR.PAS › NeighborBoardStrs` uses arrows #24 ↑, #25 ↓, #27 ←, #26 →.

**`TWorldInfo`: 275 bytes (0x113).** Record offsets are shown here. File offsets (= record offset + 4) are in section 3.

| Off | Size | Type | Field |
|---|---|---|---|
| 0 | 2 | int16 | Ammo |
| 2 | 2 | int16 | Gems |
| 4 | 7 | boolean[1..7] | Keys |
| 11 | 2 | int16 | Health |
| 13 | 2 | int16 | CurrentBoard |
| 15 | 2 | int16 | Torches |
| 17 | 2 | int16 | TorchTicks |
| 19 | 2 | int16 | EnergizerTicks |
| 21 | 2 | int16 | unk1 (unused) |
| 23 | 2 | int16 | Score |
| 25 | 21 | string[20] | Name |
| 46 | 210 | string[20] × 10 | Flags[1..10] |
| 256 | 2 | int16 | BoardTimeSec |
| 258 | 2 | int16 | BoardTimeHsec |
| 260 | 1 | boolean | IsSave |
| 261 | 14 | byte[0..13] | unkPad (unused) |
| 275 | — | — | end |

**`THighScoreEntry`: 53 bytes.** `THighScoreList`: 30 × 53 = **1590 bytes**. See section 8.

"Unused" here means nothing in the Reconstruction references these fields. A search of all ten `SRC/*.PAS` units for identifiers beginning with `unk` finds only declarations, never a read or a write. They still round-trip, because ZZT copies whole records.

---

## 2. Overall file layout (.ZZT and .SAV are the same format)

```
+--------------------------------------------+ 0x000
| World header (512 bytes, see section 3)    |
|   int16  WorldType = -1                     |
|   int16  BoardCount  (= number of boards-1) |
|   TWorldInfo (275 bytes)                    |
|   zero padding to 512                       |
+--------------------------------------------+ 0x200
| Board 0 (title screen)                      |
|   int16  BoardLen (bytes that follow)       |
|   BoardLen bytes of board data (section 4)  |
+--------------------------------------------+
| Board 1                                     |
|   int16  BoardLen                           |
|   board data                                |
+--------------------------------------------+
| ... boards 2 .. BoardCount, in index order  |
+--------------------------------------------+ EOF
```

* There is no board directory or offset table. To reach board *n*, walk the length prefixes from 0x200.
* There is no checksum, no total length field and no end marker. The only "magic number" is `FF FF` at offset 0.
* Bytes after the last board are never read. `WorldLoad` reads exactly `BoardCount+1` length-prefixed blocks.

---

## 3. World header (exactly 512 bytes)

### 3.1 Field table (file offsets)

| File off (dec) | Hex | Size | Type | Field | Meaning | Valid values / notes | ZZT default (`WorldCreate`) |
|---|---|---|---|---|---|---|---|
| 0 | 0x000 | 2 | int16 | *WorldType* (local `version` in `WorldSave`) | Format marker | ZZT 3.2 always writes **−1 (`FF FF`)**. See 3.2 for how other values load. | −1 |
| 2 | 0x002 | 2 | int16 | `World.BoardCount` | **Highest board index = number of boards − 1.** Board 0 is the title screen. 0 means the world has only the title screen. | 0..100 (`MAX_BOARD`). **Not validated** on load. | 0 |
| 4 | 0x004 | 2 | int16 | Info.Ammo | Player ammo | int16. The sidebar and gameplay assume ≥ 0. | 0 |
| 6 | 0x006 | 2 | int16 | Info.Gems | Player gems | int16. Byte 0x007 is also the alias for `Keys[0]`, see note K. | 0 |
| 8 | 0x008 | 1 | boolean | Info.Keys[1] | Blue key | 0/1 | 0 |
| 9 | 0x009 | 1 | boolean | Info.Keys[2] | Green key | 0/1 | 0 |
| 10 | 0x00A | 1 | boolean | Info.Keys[3] | Cyan key | 0/1 | 0 |
| 11 | 0x00B | 1 | boolean | Info.Keys[4] | Red key | 0/1 | 0 |
| 12 | 0x00C | 1 | boolean | Info.Keys[5] | Purple key | 0/1 | 0 |
| 13 | 0x00D | 1 | boolean | Info.Keys[6] | Yellow key | 0/1 | 0 |
| 14 | 0x00E | 1 | boolean | Info.Keys[7] | White key | 0/1 | 0 |
| 15 | 0x00F | 2 | int16 | Info.Health | Player health | Normally 1..; `DamageStat` subtracts 10 per hit. | 100 |
| 17 | 0x011 | 2 | int16 | Info.CurrentBoard | **.ZZT:** board where play starts. **.SAV:** board the player is on. | 0..BoardCount. **Not validated** (see 6.1). | 0 |
| 19 | 0x013 | 2 | int16 | Info.Torches | Torches held | int16 | 0 |
| 21 | 0x015 | 2 | int16 | Info.TorchTicks | Cycles left on a lit torch. 0 = no torch lit. Set to `TORCH_DURATION` = 200 when a torch is lit. | 0..200 | 0 |
| 23 | 0x017 | 2 | int16 | Info.EnergizerTicks | Cycles left of energizer invulnerability. Set to 75 on pickup (`ELEMENTS.PAS`, line `World.Info.EnergizerTicks := 75`). | 0..75 | 0 |
| 25 | 0x019 | 2 | int16 | Info.unk1 | Unused | Write 0. | not set |
| 27 | 0x01B | 2 | int16 | Info.Score | Score | int16 | 0 |
| 29 | 0x01D | 1 | byte | Info.Name length | — | 0..20 | 0 |
| 30 | 0x01E | 20 | char[20] | Info.Name chars | World name. See 3.3: **it must match the filename stem.** | | '' |
| 50 | 0x032 | 21 | string[20] | Info.Flags[1] | Flag slot 1 | '' = empty slot | '' |
| 71 | 0x047 | 21 | string[20] | Info.Flags[2] | | | '' |
| 92 | 0x05C | 21 | string[20] | Info.Flags[3] | | | '' |
| 113 | 0x071 | 21 | string[20] | Info.Flags[4] | | | '' |
| 134 | 0x086 | 21 | string[20] | Info.Flags[5] | | | '' |
| 155 | 0x09B | 21 | string[20] | Info.Flags[6] | | | '' |
| 176 | 0x0B0 | 21 | string[20] | Info.Flags[7] | | | '' |
| 197 | 0x0C5 | 21 | string[20] | Info.Flags[8] | | | '' |
| 218 | 0x0DA | 21 | string[20] | Info.Flags[9] | | | '' |
| 239 | 0x0EF | 21 | string[20] | Info.Flags[10] | | | '' |
| 260 | 0x104 | 2 | int16 | Info.BoardTimeSec | Seconds spent on the current board, counted against `TimeLimitSec` (incremented in `ELEMENTS.PAS › ElementPlayerTick` only while `TimeLimitSec > 0` and Health > 0). Reset to 0 by `BoardEnter`, and by `DamageStat` on a hit that leaves the player with Health > 0. | ≥ 0 | 0 |
| 262 | 0x106 | 2 | int16 | Info.BoardTimeHsec | Timestamp in hundredths of a second for the time-limit clock (`SOUNDS.PAS › SoundHasTimeElapsed(World.Info.BoardTimeHsec, 100)`). Its value is either system time `sec*100+hsec` (range 0..5999) when `UseSystemTimeForElapsed` is true, or `TimerTicks*6` otherwise. `UseSystemTimeForElapsed` starts false and is set true by `SoundCheckTimeIntr` if the DOS clock is seen to change its hundredths value; the `/T` switch forces it false (`ZZT.PAS`). | Write 0. | 0 |
| 264 | 0x108 | 1 | boolean | Info.IsSave | "This is a game in progress." See 3.4. | **0 for .ZZT**, 1 for .SAV | 0 (false) |
| 265 | 0x109 | 14 | byte[14] | Info.unkPad | Unused | Write 0. | not set |
| 279 | 0x117 | 233 | — | Header padding | `WorldSave` zero-fills the 512-byte buffer before writing, so these bytes are always 0 from ZZT. `WorldLoad` reads them and ignores them. | Write 0. | 0 |
| 512 | 0x200 | — | — | First board's length prefix | | | |

Flag *i* (1-based) starts at file offset `0x032 + 21·(i−1)`.

Note K (key aliasing): keys and doors compute the key index **differently**:

| Element | Index expression | Source |
|---|---|---|
| Key (8) | `Color mod 8`: the **foreground** nibble, mod 8 | `ELEMENTS.PAS › ElementKeyTouch: key := Board.Tiles[x][y].Color mod 8` |
| Door (9) | `(Color div 16) mod 8`: the **background** nibble, mod 8 | `ELEMENTS.PAS › ElementDoorTouch: key := (Board.Tiles[x][y].Color div 16) mod 8` |

Index 1..7 = Blue, Green, Cyan, Red, Purple, Yellow, White (`GAME.PAS › ColorNames: array[1 .. 7]`). A key whose **foreground** is 0 or 8 (black / dark grey), or a door whose **background** is 0 or 8, indexes `Keys[0]`. That slot is outside `1..7` and, with range checks off, hits the byte just before `Keys[1]`: **file offset 0x007, the high byte of Gems**. This is how the well-known "black key" / "black door" quirk shows up in the file format. Our editor should warn about it. (The message text then reads `ColorNames[0]`, which is also out of range.)

### 3.2 WorldType marker: how `WorldLoad` reads it (`GAME.PAS › WorldLoad`)

```pascal
BlockRead(f, IoTmpBuf^, WORLD_FILE_HEADER_SIZE);          { always reads 512 bytes }
Move(ptr^, World.BoardCount, 2); Advance 2;
if World.BoardCount < 0 then begin
    if World.BoardCount <> -1 then  -> "You need a newer version of ZZT!"; exit (load fails)
    else begin Move(ptr^, World.BoardCount, 2); Advance 2; end;
end;
Move(ptr^, World.Info, SizeOf(World.Info));               { 275 bytes }
```

| First int16 | Interpretation |
|---|---|
| −1 | ZZT 3.2 format. BoardCount is at offset 2 and TWorldInfo at offset 4. **The only value our tool writes.** |
| ≥ 0 | Older format with no type word. The first int16 **is** BoardCount and TWorldInfo starts at offset **2**. Boards still start at 512, because the header read is always 512 bytes. Which ZZT release wrote this layout is **UNVERIFIED**. |
| < −1 | Rejected. The sidebar shows "You need a newer version of ZZT!" and `WorldLoad` returns false. `WorldUnload` has already run by this point, so the previous world is gone from memory. |

### 3.3 `Info.Name`: semantics and requirements

`Name` is not only a display string. ZZT uses it as a **filename**:

* `EDITOR.PAS › HighScoresLoad/HighScoresSave` open `World.Info.Name + '.HI'`.
* `GAME.PAS › GameTitleLoop`, key **P**: `if World.Info.IsSave and not DebugEnabled then startPlay := WorldLoad(World.Info.Name, '.ZZT', false)`. So when `IsSave` is true (and debug mode is off), ZZT reloads the world from disk by its Name before play starts.
* `GAME.PAS › WorldLoad(..., titleOnly = true)` is used for the startup world given on the command line or in `ZZT.CFG` (the `if JustStarted then` block at the top of the body of `GAME.PAS › GamePlayLoop`; the default startup name is `'TOWN'`, `ZZT.PAS`, and a command-line argument has a trailing 4-character `.xxx` extension stripped). It forces `IsSave := true`, `BoardCount := 0` and `CurrentBoard := 0`, and loads only board 0. So pressing **P** on a world opened at startup **always** reloads `Name + '.ZZT'` (unless debug mode is on). If `Name` does not equal the file's stem, `WorldLoad` fails at `Reset`, the player gets a DOS error box, and the game does not start.
* The same applies to a world opened from the **W** menu once one game has been played: `GamePlayLoop` sets `IsSave := true` when play unpauses (3.4), so the **next** P on the title screen reloads `Name + '.ZZT'`.
* `GAME.PAS › GameWorldSave`: when ZZT saves with extension `.ZZT`, it sets `World.Info.Name := filename` (the 1–8 character name typed into the prompt). For `.SAV` it leaves Name unchanged, which is how a save remembers its world.
* ZZT's file-name prompt (`GAME.PAS › SidebarPromptString`, then `PromptString(..., width 8, PROMPT_ALPHANUM)`) accepts at most 8 characters from `A–Z` (upper-cased), `0–9` and `-`.

**Requirement for our writer:** `Name` = the output file's stem, upper-cased, ≤ 8 characters, characters in `[A-Z0-9-]`. Example: `MYWORLD.ZZT` gets Name `MYWORLD`. The field can hold 20 characters, but only a valid DOS 8.3 stem is useful.

### 3.4 `Info.IsSave`: semantics

* `WorldCreate` sets it false. `GamePlayLoop` sets it **true** whenever the player moves out of a pause (the `{ Unpause }` block: `World.Info.IsSave := true`), which first happens when the game's initial pause ends, so every in-progress game in memory has `IsSave = true`. `WorldLoad(..., titleOnly = true)` also forces it true (3.3).
* A `.SAV` therefore always has `IsSave = 1`. Saving happens with the **S** key in `ElementPlayerTick`, which only runs once play has been unpaused.
* Effects of `IsSave = true` after loading:
  * **Entering the built-in editor** (title key **E** → `EDITOR.PAS › EditorLoop`): the first statement is `if World.Info.IsSave or (WorldGetFlagPosition('SECRET') >= 0) then begin WorldUnload; WorldCreate; end;`. This is **unconditional** (no `DebugEnabled` exception) and **silent** (no message): the world in memory is discarded and the editor opens a blank new world. Consequence: a world opened at startup (command line / `ZZT.CFG`, which forces `IsSave := true`) can never be opened in the editor via E directly.
  * **Editor key L** (`EditorLoop`, `'L'` branch, after `GameWorldLoad('.ZZT')`): if `IsSave` or the `SECRET` flag is set **and debug mode is off**, the sidebar shows "Can not edit" / "a saved game!" (if `IsSave`) or "Can not edit" / "  <Name>!" (if only `SECRET`), then `PauseOnError; WorldUnload; WorldCreate`. With debug mode on, the world is opened for editing.
  * Title-screen **P** reloads `Name.ZZT` for a fresh game (3.3), unless debug mode is on.
* The `SECRET` check is `WorldGetFlagPosition('SECRET') >= 0`, an exact, case-sensitive match on a flag slot. A world can therefore ship with flag `SECRET` pre-set in the header to block ZZT's own editor; it has no other effect on play beyond occupying a flag slot.
* **Our writer:** `.ZZT` gets `IsSave = 0`.

### 3.5 Header fields as the *initial player state*

When a world is loaded from the **W** menu (`titleOnly = false`, `IsSave = 0`) and **P** is pressed, play starts from the in-memory `World.Info` as loaded, plus any changes made by title-screen objects, which run during the title loop. If the world must be reloaded via `Name`, play starts from the file as written. Either way, **Ammo, Gems, Keys, Health, Torches, TorchTicks, EnergizerTicks, Score and Flags in the file are the player's starting inventory and state.** `CurrentBoard` is the starting board: `GameTitleLoop` saves `ReturnBoardId := World.Info.CurrentBoard` before switching to board 0, then `P` runs `BoardChange(ReturnBoardId); BoardEnter`. `BoardTimeSec` is reset by `BoardEnter`.

Flags are compared **case-sensitively** (`OOP.PAS › WorldGetFlagPosition`: `World.Info.Flags[i] = name`). ZZT-OOP reads flag names with `OopReadWord` (`#set`, `#clear`, and `#if` via `OopCheckCondition`), which upper-cases each character and accepts only `A–Z`, `0–9`, `:` and `_`; a word whose first character is a digit comes back **empty**, and `OopWord` is `string[20]`. So a pre-set flag must be stored in **UPPER CASE**, consist only of `[A-Z0-9_:]`, not start with a digit, and be at most 20 characters, or no ZZT-OOP command can ever match it. `WorldSetFlag` does nothing if the flag is already set; otherwise it scans slots 1..9 for the first empty one and, if none of 1..9 is empty, writes slot 10 (overwriting whatever is there) (`while (i < MAX_FLAG) and (Length(World.Info.Flags[i]) <> 0) do i := i + 1`).

### 3.6 `WorldSave` exactly (`GAME.PAS › WorldSave`)

1. `BoardClose`: serialize the current board into `World.BoardData[CurrentBoard]` (section 4.8).
2. `FillChar(IoTmpBuf^, 512, 0)`.
3. Write int16 −1, then int16 `World.BoardCount`, then the 275-byte `World.Info` into that buffer.
4. `BlockWrite` the 512 bytes.
5. For `i := 0 to World.BoardCount`: write int16 `World.BoardLen[i]`, then `BoardLen[i]` bytes of `World.BoardData[i]`.
6. `BoardOpen(World.Info.CurrentBoard)` to restore the live board. On any I/O error the partial file is closed and **erased**.

### 3.7 `WorldLoad` exactly (`GAME.PAS › WorldLoad(filename, extension, titleOnly)`)

1. `Assign(f, filename + extension); Reset(f, 1)`. On error, show a DOS error and return false.
2. `WorldUnload`, which closes and frees the previous world.
3. Read 512 header bytes into `IoTmpBuf`. On error, show a DOS error and return false. A file shorter than 512 bytes fails here. This relies on Turbo Pascal's `BlockRead` raising an I/O error on a short read when no result variable is passed. That rule is documented for the Borland/Embarcadero Pascal line ("if the result parameter is omitted, an I/O error occurs if the number of records read is not equal to Count", Embarcadero docwiki `System.BlockRead`; reported as I/O error 100) and is described for Turbo Pascal in a 1990 comp.lang.pascal thread (https://groups.google.com/g/comp.lang.pascal/c/FYHNHcNjOpo). Under `{$I-}` the error is not fatal; it is left in `IOResult`, which `DisplayIOError` reads. The TP 5.5 manual itself was not consulted, so treat the error number as secondary.
   * Derived consequence for truncated **board** data (step 6, no `IOResult` check): the standard Turbo Pascal runtime skips every further I/O call while an I/O error is pending (secondary knowledge of the TP System unit, not checked in a TP 5.5 manual), so after the first short read the remaining `BlockRead`s do nothing, `GetMem` still allocates uninitialised blocks, and the pending error is consumed by the next `IOResult` check (in `HighScoresLoad` or a later file operation). **UNVERIFIED** in the engine.
4. Parse WorldType, BoardCount and Info (3.2).
5. If `titleOnly`: `BoardCount := 0; CurrentBoard := 0; IsSave := true`.
6. For `boardId := 0 to BoardCount`: `BlockRead` 2 bytes into `BoardLen[boardId]`, then `GetMem(BoardData[boardId], BoardLen[boardId])`, then `BlockRead` that many bytes. **Inside this loop no I/O result is checked and no value is validated.**
7. `Close(f)`, `BoardOpen(World.Info.CurrentBoard)`, `LoadedGameFileName := filename`, `HighScoresLoad`.

---

## 4. Board record

### 4.1 Layout inside the file

```
int16   BoardLen                      ; counts ONLY the bytes after this field
--- board data (BoardLen bytes) -------------------------------------------
+0      string[50]  Name               ; 51 bytes: len byte + 50 chars
+51     TRleTile[R] Tiles              ; R runs x 3 bytes, covering 1500 tiles
+51+3R  TBoardInfo  Info               ; 86 bytes
+137+3R int16       StatCount          ; number of stat records MINUS ONE
+139+3R repeated StatCount+1 times:
          TStat   (33 bytes)
          byte[DataLen] code           ; only if DataLen > 0
```

`R`, the number of runs, is not stored anywhere. The position of `Info` is found only by decoding runs until 1500 tiles are covered.

### 4.2 Size prefix (`BoardLen`)

* An int16 that counts **only the board data that follows it**, not the 2 prefix bytes. Source: `BoardClose` sets `World.BoardLen[...] := Ofs(ptr^) - Ofs(IoTmpBuf^)`, which is the number of bytes serialized into the buffer, and `WorldSave` writes this int16 before the data. Matches [WIKI] "excluding the two bytes from this value" and [REC-DEMO], where every parsed board ends exactly at the declared length.
* The loader trusts it completely (6.1).
* Board name: `string[50]` (51 bytes). ZZT's own editor prompt (`GAME.PAS › PopupPromptString`, width `TextWindowWidth - 16` = 34) allows at most 34 characters, but the engine accepts up to 50. Board names appear in the editor's board list and in passage/neighbour pickers.

### 4.3 Tile RLE: encoder exactly as `BoardClose` writes it

```pascal
ix := 1; iy := 1;
rle.Count := 1;
rle.Tile := Board.Tiles[ix][iy];
repeat
    ix := ix + 1;
    if ix > BOARD_WIDTH then begin ix := 1; iy := iy + 1; end;
    if (Board.Tiles[ix][iy].Color = rle.Tile.Color) and
       (Board.Tiles[ix][iy].Element = rle.Tile.Element) and
       (rle.Count < 255) and (iy <= BOARD_HEIGHT) then
        rle.Count := rle.Count + 1
    else begin
        write rle (3 bytes: Count, Element, Color);
        rle.Tile := Board.Tiles[ix][iy];
        rle.Count := 1;
    end;
until iy > BOARD_HEIGHT;
```

Equivalent definition for implementers:

1. Flatten the 60×25 playfield in **row-major order**: `for y = 1..25, for x = 1..60`. Linear index `i = (y-1)*60 + (x-1)`, from 0 to 1499.
2. Greedily cut it into maximal runs of consecutive tiles with an identical **(Element, Color)** pair. Both bytes must match: two Empty tiles with different Color bytes are different runs.
3. Cap each run at **255**. A longer stretch becomes 255, 255, …, remainder.
4. Emit `Count, Element, Color` for each run, in order.

Properties:
* **Runs cross row boundaries freely.** [REC-DEMO] has runs of 131 and 255.
* ZZT **never writes Count = 0** and never writes a run past tile 1500. The `iy <= BOARD_HEIGHT` test forces the final run to close at tile 1500. The Count is always 1..255 and the runs sum to exactly 1500.
* Edge tiles (x = 0 or 61, y = 0 or 26) are **never stored**. The encoder's last comparison reads `Tiles[1][26]`, an edge tile, but that tile can only end the run, never extend it.
* Our writer should use exactly this algorithm. It is the canonical encoding, so our output for a board will match ZZT's own byte for byte (apart from the pointer and string-tail junk ZZT writes, sections 0.3 and 4.7; to keep that junk on re-save, see 10.1).

### 4.4 Tile RLE: decoder exactly as `BoardOpen` reads it

```pascal
ix := 1; iy := 1;
rle.Count := 0;
repeat
    if rle.Count <= 0 then begin              { Count is a byte: this means "= 0" }
        read 3 bytes into rle;                 { Count, Element, Color }
    end;
    Board.Tiles[ix][iy] := rle.Tile;
    ix := ix + 1;
    if ix > BOARD_WIDTH then begin ix := 1; iy := iy + 1; end;
    rle.Count := rle.Count - 1;                { byte arithmetic, range checks off: 0 - 1 = 255 }
until iy > BOARD_HEIGHT;
```

| Situation | Behaviour (derived from the code above) |
|---|---|
| Count = 1..255 | Places Count tiles. |
| **Count = 0** | The tile is placed, then `Count - 1` wraps to 255 because the byte is unsigned and range checks are off. 255 more tiles follow, so **0 means 256 tiles**. ZZT's encoder never produces it. [WIKI] and [KEV] (`tiles += (number > 0) ? number : 256`) agree. Our **reader must accept it**. Our **writer must not produce it**: it is legal, but older tools crash on it according to [WIKI]. |
| Runs total **more** than 1500 (the last run overshoots) | The loop stops after tile 1500. The surplus is silently ignored, and the read pointer is already past that triple, so the following data still parses correctly. Tolerated. |
| Runs total **fewer** than 1500 | The decoder keeps reading the next bytes (Board Info, stats, …) as RLE triples, and everything after that is misparsed. Not detected. |
| Element byte > 53 | Stored without complaint. Later lookups `ElementDefs[Element]` index past the 54-entry table, including draw/tick/touch procedure pointers, so the result is undefined and likely to crash. See section 9. |

### 4.5 Board info (86 bytes, follows the RLE)

| Board-info off | Field | Type | Meaning / valid values | `BoardCreate` default |
|---|---|---|---|---|
| +0 | MaxShots | byte | Maximum number of player bullets on screen at once. **0 = the player can't shoot here.** (`ElementPlayerTick`: `if Board.Info.MaxShots = 0` → "Can't shoot in this place!"; otherwise counts player-sourced bullets `< MaxShots`.) 0..255. | **255** |
| +1 | IsDark | boolean | 1 = dark room (torches needed). | 0 |
| +2..+5 | NeighborBoards[0..3] | byte ×4 | Board entered when the player walks off the **N, S, W, E** edge. **0 = no exit**, so board 0 (the title) can never be a neighbour. | 0,0,0,0 |
| +6 | ReenterWhenZapped | boolean | 1 = when the player is hurt **and survives** (Health still > 0 after the 10-point hit), move them back to (StartPlayerX, StartPlayerY) and pause (`GAME.PAS › DamageStat`, inside `if World.Info.Health > 0`). A fatal hit does not move the player. | 0 |
| +7..+65 | Message | string[58] | The **currently flashing bottom-line message**, i.e. transient play state. `DisplayMessage` writes it, and `ElementMessageTimerTick` draws and clears it. It can be non-empty only in files saved while a message was showing. **Authored worlds: write length 0.** | '' |
| +66 | StartPlayerX | byte | 1-based X where the player entered this board. Overwritten by `BoardEnter` on every entry (start of play, passage, board edge), so in a fresh world it only matters for `.SAV` restores, where `BoardEnter` is not called. | not set by `BoardCreate` ([REC-DEMO] has 0) |
| +67 | StartPlayerY | byte | 1-based Y, as above. | not set |
| +68 | TimeLimitSec | int16 | Time limit in seconds. **0 = none.** Only values > 0 are active (`if Board.Info.TimeLimitSec > 0`, in `GameUpdateSidebar` and `ElementPlayerTick`). | 0 |
| +70..+85 | unkPad | byte ×16 | Unused. Write 0. | not set |

A neighbour (or passage destination) index **greater than `BoardCount`** is not rejected. `BoardOpen` has `if boardId > World.BoardCount then boardId := World.Info.CurrentBoard`, so `BoardChange` reopens the **current** board. For a neighbour this sends the player to the opposite edge of the same board if the entry tile is walkable (`ElementBoardEdgeTouch`). Our editor should flag any reference > BoardCount.

### 4.6 Stat count

* int16 at board-info end (+86). The loader runs `for ix := 0 to Board.StatCount`, so **StatCount + 1 records follow**. The count **excludes the player**, who is always record 0.
* Valid range is **0..150** (`MAX_STAT`). `AddStat` and the editor's `EditorPrepareModifyStatAtCursor` both refuse to add a stat unless `StatCount < MAX_STAT`. That gives at most 151 stat records including the player. [KEV] uses `ZZT_BOARD_MAX_PARAMS 151`.
* **Not validated on load.** In memory, `Board.Stats` is `array[0 .. MAX_STAT + 1]`, which is 152 slots:
  * StatCount = 151 still lands inside the array but breaks the engine's `≤ 150` assumption. The downstream effects are **UNVERIFIED**.
  * StatCount ≥ 152 writes past `Board.Stats`. In `TBoard`, `Info` comes right after `Stats`, so the board info just loaded gets overwritten, followed by whatever is after `Board` in memory.
  * StatCount < 0 loads **no** records, not even the player. `Stats[0]` keeps stale data from the previous board. Undefined.

### 4.7 Stat record (33 bytes) and its code

Field semantics on disk:

| Off | Field | Type | Meaning | Valid / required |
|---|---|---|---|---|
| 0 | X | byte | Column, **1-based** (1..60) | 1..60. Exception: the message-timer stat sits at (0,0), see below. Not validated. |
| 1 | Y | byte | Row, **1-based** (1..25) | 1..25 (same exception) |
| 2 | StepX | int16 | Direction or step vector. Meaning depends on the element (another doc). | usually −1..1 |
| 4 | StepY | int16 | | |
| 6 | Cycle | int16 | Tick period. The stat is ticked when `(Cycle <> 0) and (CurrentTick mod Cycle = statIndex mod Cycle)` (`GamePlayLoop`). **0 = never ticks.** | Normally ≥ 0 |
| 8 | P1 | byte | Element parameter 1 (for an object, its display character, per `ElementObjectDraw`) | |
| 9 | P2 | byte | Element parameter 2 (for an object, the lock flag: `OopSend` checks `P2 = 0`) | |
| 10 | P3 | byte | Element parameter 3 (for a passage, the destination board, per `BoardPassageTeleport`) | |
| 11 | Follower | int16 | Centipede link: stat index of the follower, **−1 = none** | −1 or 1..StatCount. Out-of-range values index other memory. |
| 13 | Leader | int16 | Centipede link: stat index of the leader. −1 = none. A segment with no leader is moved from −1 to −2 on its next tick, and at ≤ −2 it turns itself into a head (`ElementCentipedeSegmentTick`). | ≤ −1 or 1..StatCount |
| 15 | Under.Element | byte | Tile restored when the stat moves off or is removed (`MoveStat`, `RemoveStat`) | 0..53 |
| 16 | Under.Color | byte | | |
| 17 | Data | pointer | **Memory address of the code buffer at save time. Meaningless on disk.** See below. | Write 0 |
| 21 | DataPos | int16 | ZZT-OOP instruction pointer: byte offset into the code. **−1 = halted** (`OopError` and end of program set −1; `ElementObjectTick` only runs code when `DataPos >= 0`). Scrolls reset it to 0 when touched. | −1, or 0..DataLen. Out-of-range positive values just read as end of program (`OopReadChar` bounds-checks). |
| 23 | DataLen | int16 | **> 0:** length of this stat's code, which follows the record. **0:** no code. **< 0:** `#bind`, so the code is shared with stat number `−DataLen` (4.8). | |
| 25 | unk1 | pointer | Unused | Write 0 |
| 29 | unk2 | pointer | Unused | Write 0 |

Code bytes: when `DataLen > 0`, exactly `DataLen` bytes of code follow the 33-byte record directly, then the next record. When `DataLen ≤ 0`, nothing follows.

Loader (`GAME.PAS › BoardOpen`):

```pascal
for ix := 0 to Board.StatCount do
    with Board.Stats[ix] do begin
        Move(ptr^, Board.Stats[ix], SizeOf(TStat)); Advance 33;
        if DataLen > 0 then begin
            GetMem(Data, DataLen);  Move(ptr^, Data^, DataLen);  Advance DataLen;
        end else if DataLen < 0 then begin
            Data    := Board.Stats[-DataLen].Data;
            DataLen := Board.Stats[-DataLen].DataLen;
        end;
    end;
```

The `Data` pointer field:
* On load it is **overwritten** when `DataLen ≠ 0`. When `DataLen = 0`, the 4 file bytes are **kept as the in-memory pointer**. That pointer is harmless because nothing dereferences it at runtime: `OopReadChar` checks `position < DataLen`, `RemoveStat` frees only when `DataLen <> 0`, and `AddStat` with `Data <> nil` copies 0 bytes. The one exception is the built-in editor's `CopyStatDataToTextWindow`, which reads one byte through it (`for i := 0 to DataLen`). In real mode that cannot crash.
* On save, ZZT writes the **live pointer value**. `BoardClose` does `Move(Board.Stats[ix], ptr^, SizeOf(TStat))` and never clears `Data`. In [REC-DEMO] every code-bearing stat has a non-zero value, for example `07 00 D3 39` = offset 0x0007, segment 0x39D3, assuming the usual x86 far-pointer layout of offset word then segment word (inferred, not checked against a TP manual). **This contradicts [WIKI]** (section 12).
* **Our writer: always 0. Our reader: ignore.**
* Why 0 rather than arbitrary bytes (derived from the source, real-world occurrence **UNVERIFIED**): for a `DataLen = 0` stat the file bytes survive as the in-memory `Data`. `BoardClose` detects binds purely by `Board.Stats[iy].Data = Data` for every earlier stat `iy ≥ 1`, regardless of the earlier stat's `DataLen`. If a non-zero junk pointer in an earlier code-less stat happened to equal the heap address of a later stat's code, that later stat would be saved as `DataLen = −iy` and its code would be lost. `nil` (all zero) can never equal a live heap block, so writing 0 rules this out.

Player record (index 0):
* Always present. `X, Y` are the player's position, and the tile at (X,Y) **must be element 4 (Player)**. `BoardChange` forces this (element 4, colour `ElementDefs[E_PLAYER].Color`) immediately before its own `BoardClose`, and `GamePlayLoop` restores element 4 when it exits. Other callers of `BoardClose` (`WorldSave`, `WorldUnload`, `EditorAppendBoard`, `EditorTransferBoard`) do **not** force it; they save whatever tile is there. Every board in [REC-DEMO], including the title board 0, has tile `(4, 0x1F)` at the player's position. The player's behaviour comes from the tile's element (`ElementDefs[Board.Tiles[X][Y].Element].TickProc`), so a stat-0 position on a non-player tile leaves the player unable to act.
* On the title board (0), `GamePlayLoop` temporarily repaints the stat-0 tile as element 3 (Monitor) while the title runs, then restores element 4 afterwards. Store element 4 in the file.
* `BoardCreate` sets only X = 30, Y = 12 (`BOARD_WIDTH div 2`, `BOARD_HEIGHT div 2`), Cycle = 1, Under = (0,0), Data = nil and DataLen = 0. StepX/Y, P1–P3, Follower, Leader and DataPos keep stale memory, which is why ZZT-made files have junk in those fields for the player ([REC-DEMO]: StepX 144, StepY 22016, Follower 315, Leader −30208, DataPos 28752; [WIKI] notes this too). **Our writer:** Step 0/0, Cycle 1, P1–P3 0, Follower −1, Leader −1, DataPos 0, DataLen 0.
* Default player colour is `$1F` (`ElementDefs[4].Color := $1F`).

Message-timer stat: `DisplayMessage(ticks, message)` removes any existing stat at (0,0), then (if the message is non-empty) calls `AddStat(0, 0, E_MESSAGE_TIMER, 0, 1, StatTemplateDefault)` (element 2 at **(0,0)**, Cycle 1), sets its `P2 := ticks div (TickTimeDuration + 1)` (the number of remaining timer ticks, decremented by `ELEMENTS.PAS › ElementMessageTimerTick`, which acts only when the stat's `X = 0`), and stores the text in `Board.Info.Message`. If a board is saved while a message is showing, as happens in `.SAV` files, that stat is in the file. Tile (0,0) is an edge tile and is not stored, so whether the stat ticks after reload depends on leftover memory ([WIKI] describes the visible effect). **Our writer** never emits stats at (0,0) and always writes an empty Message (clean export; preserve mode keeps them until the 04 S-POS-2 tidy-up is applied). **Our reader** accepts a stat other than stat 0 at (0,0) and flags it as an **info** issue (`stat-message-timer`), not a warning: ZZT writes this stat itself and never trips on it, because `DisplayMessage` removes any stat at (0,0) before adding its own and the saved stat ticks only while the in-memory `Tiles[0][0]` is element 2 (4.9; 04 S-POS-2). Any other stat outside 1..60 × 1..25 stays an **error** (`stat-out-of-board`), and so does stat 0 (the player) at (0,0): `DisplayMessage` only ever adds the timer as a new stat (`AddStat`, L1157).

Other structural assumptions (derived, not validated by the loader):
* Each non-player stat sits on a tile whose element is the stat's element. Behaviour is looked up from the tile, not from the stat.
* Two stats on one tile: `GetStatIdAt` returns the **lowest** index, so the other stat can never be touched or found. Avoid this.
* Elements that need a stat but have none, such as an object tile without a stat: `GetStatIdAt` returns −1, and code like `ElementObjectDraw` then reads `Board.Stats[-1]`, which is out of bounds. Avoid this. The element doc covers which elements require stats.

### 4.8 `#bind`: negative DataLen

At runtime, `#bind` makes two stats share one code buffer: same `Data` pointer, same `DataLen`, separate `DataPos` (`OOP.PAS › OopExecute`, `BIND` branch).

Serialization (`BoardClose`):
```pascal
for ix := 0 to Board.StatCount do
    with Board.Stats[ix] do begin
        if DataLen > 0 then
            for iy := 1 to (ix - 1) do
                if Board.Stats[iy].Data = Data then
                    DataLen := -iy;          { no break: the LAST earlier match wins }
        write 33-byte record;
        if DataLen > 0 then write DataLen code bytes (and free the buffer);
    end;
```
* The code is written once, with the **lowest-index** stat that uses the buffer, because no earlier stat matches it.
* Every later sharer stores `DataLen = −k`, where `k` is an earlier stat index (1 ≤ k < own index). ZZT stores the highest such `k`, which may itself be a binder. That is fine, because the loader resolves records in order and stat `k` is already resolved when it is referenced.
* Stat 0 is never a bind target (`iy` starts at 1). `−0` would read as "no code" anyway.

Loader: `Data := Stats[−DataLen].Data; DataLen := Stats[−DataLen].DataLen`. **Not validated:**
* `−DataLen > own index` (a forward reference) picks up the **stale** pointer and length left in that slot from the previously loaded board. The result is garbage code, and possibly a crash or heap corruption when it is later freed.
* `−DataLen = own index` (a self reference): the record was just copied in from the file, so `Data` becomes the file's own 4 pointer bytes and `DataLen` stays the same negative value. With `DataLen < 0`, `OopReadChar` (`position < DataLen`) always returns `#0`, so the stat has no runnable code; but the junk `Data` pointer is non-nil, and `RemoveStat` (`DataLen <> 0`) would later `FreeMem` it with a negative size. Undefined.
* `−DataLen > 151` indexes outside `Board.Stats`.

**Our writer:** for a group of bound stats, store the code on the lowest-index member, and set every other member to `DataLen = −(index of that owner)`. Make sure the owner's index is lower and at least 1. Reordering stats (for example deleting one) means recomputing these references. ZZT does this naturally because it re-derives binds from pointer identity on every `BoardClose`.

### 4.9 Board edges

* The in-memory ring at x = 0, x = 61, y = 0 and y = 26 is element 1 (`E_BOARD_EDGE`) with colour 0 (`GAME.PAS` typed constant `TileBoardEdge: TTile = (Element: E_BOARD_EDGE; Color: $00)`). Only `BoardCreate` fills it; `BoardOpen` never touches it. The one other routine that writes into it is the message timer: `AddStat(0, 0, ...)` in `DisplayMessage` sets `Tiles[0][0]` to element 2 and remembers the edge tile as `Under`, and `RemoveStat` puts it back. It is **not stored in files**.
* Element 1 can also be placed **inside** the 60×25 playfield. It is stored like any other tile and behaves as an edge when touched (`ElementBoardEdgeTouch`). That is gameplay, not format.
* `BoardCreate` also draws a yellow `Normal` (element 22, colour `$0E`, `GAME.PAS` constant `TileBorder: TTile = (Element: E_NORMAL; Color: $0E)`) wall along x = 1, x = 60, y = 1 and y = 25 of a new board. That is ordinary stored tile data, not an edge.

### 4.10 Board size limit

* `BoardClose` serializes into `IoTmpBuf`, a `TIoTmpBuf = array[0 .. 19999] of byte` (**20,000 bytes**) allocated once with `New(IoTmpBuf)` in `ZZT.PAS`. **There is no bounds check anywhere** (search for `IoTmpBuf` and `20000`). `MemAvail` is only displayed in debug mode.
* So: **board data (BoardLen, excluding its 2-byte prefix) must be ≤ 20,000 bytes.**
  * A larger board **still loads**, because `BoardOpen` reads from its own heap block, not from `IoTmpBuf`.
  * The next `BoardClose` (leaving the board, saving the game, or any board change, including the one inside `WorldSave`) writes past the 20,000-byte buffer and corrupts the heap, which holds the other boards' data. What happens next is undefined.
  * Boards can **grow during play**: duplicators and shooting add stats (and bullets) with `AddStat`, and changed tiles fragment the RLE. So the safe authoring size is below 20,000. Our editor should show a size meter, warn when approaching 20,000, and refuse to export above it. The exact safety margin is a product decision, not a source fact. [KEV] uses the same constant (`ZZT_BOARD_MAX_FILESIZE 20000`).
* Size arithmetic for a board:
  * Fixed part: 51 (name) + 86 (info) + 2 (count) = **139 bytes**.
  * RLE part: 3 × runs. The minimum is 6 runs (5×255 + 225) = 18 bytes. The maximum is 1500 runs = 4,500 bytes.
  * Stats: 33 × (StatCount + 1), plus the code lengths of owners (binders add 0).
  * Smallest possible board: 139 + 18 + 33 = **190 bytes** (only if all 1500 tiles are one identical (Element, Color) pair, i.e. every tile is a player tile). A board with one player tile and everything else uniform needs at least 7 runs (e.g. player at tile 0: 1 + 6), so its minimum is 139 + 21 + 33 = **193 bytes**. Largest without code: 139 + 4,500 + 151 × 33 = **9,622 bytes**.

---

## 5. Text encoding

| Topic | Rule | Source |
|---|---|---|
| Character set | Raw bytes, shown by writing them straight into text-mode video memory (segment `B800h`/`B000h`), so they appear in the adapter's ROM font, which is code page 437 on standard IBM PC hardware. All 256 values are displayable glyphs. Our tool must store and edit **bytes**, mapping them to CP437 only for display and Unicode editing. | `VIDEO.PAS › VideoWriteText*` (inline asm `MOV DX, 0xB800/0xB000`) |
| Code line separator | **CR only (0x0D)**. The built-in editor ends **every** line, including the last one, with `#13` and sets `DataLen = Σ(len(line)+1)`. **LF (0x0A) is not special.** It is just a byte (the ◙ glyph). Our tool must convert newlines to a single 0x0D and must not emit 0x0A. | `EDITOR.PAS › EditorEditStatText`; `OOP.PAS › OopSkipLine`, `OopReadLineToEnd` (stop on `#13` or `#0`) |
| Trailing CR | Always end the code with 0x0D. The built-in editor's `CopyStatDataToTextWindow` reads `DataLen+1` bytes (`for i := 0 to DataLen`), one past the end, and only adds a line when it sees `#13`. An unterminated last line is therefore **dropped** when the object is opened in ZZT's editor. It runs fine during gameplay. | `GAME.PAS › CopyStatDataToTextWindow` |
| NUL byte | `OopReadChar` returns 0x00 at end of data, so a **0x00 inside code is treated as "end of program"** (`OopExecute`: `OopChar = #0` → `endOfProgram`, then `position := -1`). Never emit 0x00 in code. | `OOP.PAS › OopReadChar`, `OopExecute` |
| Object name line | `@name` is recognised only at **byte offset 0** of the code (`OopIterateStat` reads the first char; `OopExecute` reads the title from offset 0). | `OOP.PAS` |
| Labels | Found by searching for `#13 + ':' + label` (`OopSend` → `OopFindLabel(..., #13':')`), case-insensitively. The match counts only if the next character is not `A–Z` or `_`. Digits do **not** block a match, so `:touch2` matches a search for `touch`. A label on the **first** line (offset 0) has no preceding CR and **cannot be found** by `#send`. Zapped labels use the `#13#39` (`'`) prefix. | `OOP.PAS › OopFindString`, `OopFindLabel` |
| Code length | int16 DataLen, at most 32,767 in theory, but bounded in practice by the 20,000-byte board limit (4.10). | |
| Code line length | No storage limit. ZZT's editor accepts at most **42** characters per line (`TextWindowEdit`: `Length < TextWindowWidth - 8`, with `TextWindowWidth = 50` from `TextWindowInit(5, 3, 50, 18)` in `ZZT.PAS`). Text-window lines are `TTextWindowLine = string[50]`, so any displayed line, or any line loaded into ZZT's editor, is **truncated to 50 characters**. `OopReadLineToEnd` builds a Turbo Pascal `string`, which holds at most 255 characters. Recommendation: limit lines to 42 characters for parity with the built-in editor. How lines of 43–50 characters render is now settled from `TXTWIND.PAS › TextWindowInit`/`TextWindowDrawLine`: plain text starts at window column X+4, so characters 1–42 are clean, character 43 lands on the `«` selection-arrow column (X+46), and characters 44–50 overwrite the right frame and the screen beyond it (03-zzt-oop.md §13.3). | `TXTWIND.PAS`, `ZZT.PAS` |
| Code line count | ZZT's editor and text windows hold at most `MAX_TEXT_WINDOW_LINES = 1024` lines. | `TXTWIND.PAS` |

String field capacities:

| Field | Capacity | Built-in editor input limit | Notes |
|---|---|---|---|
| World Name | 20 | 8 (filename prompt) | Must equal the file stem (3.3) |
| Flag name | 20 | — (set by ZZT-OOP; `OopWord` is `string[20]`) | Upper case |
| Board Name | 50 | 34 (`PopupPromptString`) | |
| Board Message | 58 | — | Transient; write empty |
| High-score name | 50 | 34 (`PopupPromptString`) | |

---

## 6. Loader trust model: what is validated and what is not

### 6.1 Validation matrix

| Item | Checked by ZZT? | Effect of a bad value |
|---|---|---|
| File exists / opens | Yes (`DisplayIOError`) | Error box. Load fails. |
| File ≥ 512 bytes | Yes, indirectly (header `BlockRead` error; see the **UNVERIFIED** TP semantics in 3.7) | Load fails. |
| WorldType | Yes: −1 OK, ≥ 0 legacy, < −1 rejected | 3.2 |
| BoardCount 0..100 | **No** | Above 100: `BoardData[101..]` / `BoardLen[101..]` are written past their arrays, corrupting the following `TWorld` fields. Negative after the −1 marker: no boards are read, then `BoardOpen` uses stale pointers, so undefined or a crash. |
| CurrentBoard 0..BoardCount | **No** | The fallback in `BoardOpen` (`if boardId > BoardCount then boardId := CurrentBoard`) is the same bad value, so it reads an unloaded `BoardData` pointer: undefined or a crash. A negative value indexes before the array. |
| Board data truncated / file too short | **No** (no `IOResult` check inside the board loop) | Partially filled or garbage board buffers. Undefined. |
| BoardLen matches the content | **No** | Too small: `BoardOpen` reads past the heap block, and later boards are read from the wrong file offset, wrecking everything after. Too large: extra bytes are ignored and dropped on the next `BoardClose`. Negative or zero: a nonsense `GetMem` size or empty board, so undefined. |
| String length bytes ≤ capacity | **No** | String operations read past the field. Undefined. |
| RLE covers ≥ 1500 tiles | **No** | Misparse (4.4) |
| RLE overshoot / Count = 0 | Handled | 4.4 |
| Tile element ≤ 53 | **No** | Out-of-bounds `ElementDefs` lookup. Likely crash. |
| Neighbour / passage board ≤ BoardCount | Handled (fallback to current board) | 4.5 |
| StatCount 0..150 | **No** | 4.6 |
| Stat X/Y in range | **No** | Out-of-bounds `Board.Tiles` access when ticking or drawing. |
| Stat DataLen > 0 actually fits | **No** | Reads past the board block. |
| Bind target `1 ≤ −DataLen < own index` | **No** | 4.8 |
| DataPos range | Effectively yes (bounds-checked reads) | Out of range acts as end of program. |
| Follower / Leader range | **No** | Out-of-bounds `Board.Stats[...]` access. |
| Data pointer, unk1/unk2, all unkPad bytes, header padding, string tails | Never read | No effect. |
| Booleans other than 0/1 | Not checked | Whether Turbo Pascal 5.5 code treats 2..255 as true everywhere (for example `not IsDark` in the editor toggle) is **UNVERIFIED**. Write only 0 or 1. |

### 6.2 Fields that must be specific values vs. "write zero"

* **Must be exact:** WorldType = −1. BoardCount = (number of boards − 1). Every BoardLen = actual data length. Run totals = 1500. StatCount = (records − 1). DataLen = code length or a valid bind reference. Player stat at index 0, on a Player (4) tile.
* **Must be 0 or 1:** every boolean (Keys, IsSave, IsDark, ReenterWhenZapped).
* **Ignored by ZZT; write 0:** header bytes 0x117–0x1FF, `Info.unk1`, `Info.unkPad`, `BoardInfo.unkPad`, stat `Data`, `unk1` and `unk2`, and every string byte past its length.

---

## 7. Saved game (.SAV)

* **Byte-for-byte the same format as .ZZT.** It is written by the same `WorldSave` via `GameWorldSave('Save game:', SavedGameFileName, '.SAV')` when the player presses **S** (`ELEMENTS.PAS`, player key handler). The default name is `SAVED` (`ZZT.PAS`), with the same 8-character alphanumeric prompt.
* Content differences from a fresh world file:

| Field | In a .SAV |
|---|---|
| `IsSave` (0x108) | 1 (3.4) |
| `Name` (0x1D) | Unchanged from the source world. `GameWorldSave` updates Name only for `.ZZT`. This is how a save finds `NAME.ZZT` and `NAME.HI`. |
| `CurrentBoard` | The board the player is on |
| Ammo, Gems, Keys, Health, Torches, TorchTicks, EnergizerTicks, Score, Flags | Live values |
| BoardTimeSec / BoardTimeHsec | Live time-limit state |
| Every board | Its live state: all boards, including the title board, are saved |
| `StartPlayerX/Y` | Meaningful. Restore does **not** call `BoardEnter`. |
| `Board.Info.Message` + a stat at (0,0) of element 2 | Present if a message was flashing when the game was saved |
| Stat `DataPos` | Live instruction pointers (−1 = halted) |
| Stat code bytes | Can differ from the authored code. `#zap` overwrites a label's `:` with `'` **in the code buffer itself**, and `#restore` writes it back (`OOP.PAS › OopExecute`, `ZAP`/`RESTORE`). The modified buffer is what `BoardClose` saves. Bound stats share the change. |

* Restore (`GameTitleLoop`, key **R**): `GameWorldLoad('.SAV')` → `WorldLoad(name, '.SAV', false)`, then `ReturnBoardId := CurrentBoard`, `BoardChange(ReturnBoardId)`, and play starts **paused**, without `BoardEnter`.
* Our tool does not need to write .SAV files. To read one (for example to inspect a playtest), use the same parser.

---

## 8. Board export / import (.BRD) and high scores (.HI)

### 8.1 .BRD (`EDITOR.PAS › EditorTransferBoard`)

```
int16   BoardLen
byte[BoardLen]  board data   ; identical to one board record inside a world (section 4)
```

* **Export:** `BoardClose`, then `BlockWrite` the int16 `World.BoardLen[CurrentBoard]` and that many bytes, then `BoardOpen`. There is no header and no world info. The file is exactly `2 + BoardLen` bytes.
* **Import:** read the int16 and that many bytes into the **current** board slot, then `BoardOpen`, then set `Board.Info.NeighborBoards[0..3] := 0`. The neighbour reset is in memory and persists at the next `BoardClose`. Nothing else is fixed up: passage destinations (P3) and other board references are kept as they are. On a read error the slot is replaced by a blank `BoardCreate` board. Trailing bytes past BoardLen are ignored. The same validation gaps as 6.1 apply.
* File name: up to 8 characters from the same alphanumeric prompt, default `TEMP` (`ZZT.PAS`: `SavedBoardFileName := 'TEMP'`).

### 8.2 .HI (`EDITOR.PAS › HighScoresLoad / HighScoresSave / HighScoresAdd`)

* File name: `World.Info.Name + '.HI'`.
* Format: one Turbo Pascal typed-file record of `THighScoreList`, which is **exactly 1590 bytes**, with no header:

| Off within entry | Size | Field |
|---|---|---|
| 0 | 1 | Name length (0..50) |
| 1 | 50 | Name characters (the tail is undefined) |
| 51 | 2 | Score, int16 LE |

Entry *i* (1..30) starts at `53·(i−1)`.
* Ordered by descending score. `HighScoresAdd` inserts the new score at the first position where it is ≥ the existing score, and only when `score > 0`.
* An empty entry has name length 0. When the file is missing or unreadable, ZZT fills memory with Name '' and Score −1, and writes that list the first time a score is added. Only entries with a non-empty name are displayed.
* Our tool never needs to write .HI files. It may optionally delete or reset them for playtesting.

---

## 9. Element IDs (the `Element` byte of tiles and `Under`)

From `GAMEVARS.PAS` constants. `ElementDefs` has entries 0..53 (`MAX_ELEMENT`), so **valid tile element bytes are 0..53**. Behaviour belongs to the element doc.

| ID | Hex | Constant | | ID | Hex | Constant |
|---|---|---|---|---|---|---|
| 0 | 00 | E_EMPTY | | 27 | 1B | E_FAKE |
| 1 | 01 | E_BOARD_EDGE | | 28 | 1C | E_INVISIBLE |
| 2 | 02 | E_MESSAGE_TIMER (internal) | | 29 | 1D | E_BLINK_WALL |
| 3 | 03 | E_MONITOR (title-screen "player") | | 30 | 1E | E_TRANSPORTER |
| 4 | 04 | E_PLAYER | | 31 | 1F | E_LINE |
| 5 | 05 | E_AMMO | | 32 | 20 | E_RICOCHET |
| 6 | 06 | E_TORCH | | 33 | 21 | E_BLINK_RAY_EW |
| 7 | 07 | E_GEM | | 34 | 22 | E_BEAR |
| 8 | 08 | E_KEY | | 35 | 23 | E_RUFFIAN |
| 9 | 09 | E_DOOR | | 36 | 24 | E_OBJECT |
| 10 | 0A | E_SCROLL | | 37 | 25 | E_SLIME |
| 11 | 0B | E_PASSAGE | | 38 | 26 | E_SHARK |
| 12 | 0C | E_DUPLICATOR | | 39 | 27 | E_SPINNING_GUN |
| 13 | 0D | E_BOMB | | 40 | 28 | E_PUSHER |
| 14 | 0E | E_ENERGIZER | | 41 | 29 | E_LION |
| 15 | 0F | E_STAR | | 42 | 2A | E_TIGER |
| 16 | 10 | E_CONVEYOR_CW | | 43 | 2B | E_BLINK_RAY_NS |
| 17 | 11 | E_CONVEYOR_CCW | | 44 | 2C | E_CENTIPEDE_HEAD |
| 18 | 12 | E_BULLET | | 45 | 2D | E_CENTIPEDE_SEGMENT |
| 19 | 13 | E_WATER | | 46 | 2E | *(no constant; no definition)* |
| 20 | 14 | E_FOREST | | 47 | 2F | E_TEXT_BLUE |
| 21 | 15 | E_SOLID | | 48 | 30 | E_TEXT_GREEN |
| 22 | 16 | E_NORMAL | | 49 | 31 | E_TEXT_CYAN |
| 23 | 17 | E_BREAKABLE | | 50 | 32 | E_TEXT_RED |
| 24 | 18 | E_BOULDER | | 51 | 33 | E_TEXT_PURPLE |
| 25 | 19 | E_SLIDER_NS | | 52 | 34 | E_TEXT_YELLOW |
| 26 | 1A | E_SLIDER_EW | | 53 | 35 | E_TEXT_WHITE |

* **46** gets only the defaults from `InitElementDefs`: character ' ', colour `$FF`, cycle −1, default procedures, not walkable, no name. `ELEMENTS.PAS` never assigns `ElementDefs[46]`. Our editor should not place it.
* **Text elements 47–53:** the tile's `Color` byte is the **CP437 character code**. The displayed colour is fixed: `((Element − 47) + 1) * 16 + $0F`, i.e. bright-white text on background 1..6 (blue, green, cyan, red, purple, brown/"yellow"): $1F, $2F, $3F, $4F, $5F, $6F. Element 53 is shown as `$0F`, white on black. On a monochrome adapter (`VideoMonochrome`) elements 47–52 use `((Element − 47) + 1) * 16` with no `+ $0F` (`GAME.PAS › BoardDrawTile`).
* Values 54..255 are out of range (6.1).

---

## 10. Canonical writer checklist (what our tool emits)

1. Header: `FF FF`, then int16 `numBoards − 1` (1..101 boards). TWorldInfo fields as authored. Name = upper-case file stem (≤ 8, `[A-Z0-9-]`). Flags upper-case, `[A-Z0-9_:]`, not starting with a digit, ≤ 20 characters (3.5). IsSave 0. BoardTimeSec/Hsec 0. unk1 0, unkPad 0. Zeros up to 0x1FF.
2. Each board in index order: int16 length, then name (string tail zeroed), then the greedy row-major RLE (runs 1..255, never 0, total 1500), then board info (Message empty, StartPlayerX/Y = player position or 0, unkPad 0), then int16 `statCount − 1`, then stats.
3. Stat 0 = player, on an element-4 tile. Data/unk pointers 0. Follower/Leader −1 unless a centipede link is intended. DataPos 0 (or −1 to start halted).
4. Code: CP437 bytes, CR-only line breaks, ends with CR, no NUL or LF. Binds use `DataLen = −ownerIndex` with `1 ≤ ownerIndex < self`.
5. Limits checked before saving: BoardCount ≤ 100, StatCount ≤ 150, every board length ≤ 20,000 (warn earlier), every string length ≤ capacity, every element ≤ 53 (and ≠ 46), every board reference ≤ BoardCount, CurrentBoard ≤ BoardCount, no stat at (0,0), and no two stats on one tile. **The severity of each check (block, auto-fix or warn) is defined in `04-limits-and-quirks.md` §12, which takes precedence over this list.** In particular, element 46 (E-ID-2), a board reference > BoardCount (P-PASS-2, P-EXIT-1) and stacked stats (S-STACK-1) are warnings, not save blockers, because the engine handles them without memory corruption.

Reader checklist: accept RLE Count = 0 (= 256) and overshoot. Do not interpret pointers, pads and string tails, but **keep their raw bytes** (10.1). Accept the legacy header (first word ≥ 0) for import if wanted. Report every 6.1 violation as a diagnostic instead of crashing.

### 10.1 Lossless round-trip ("preserve" mode) versus clean export

The canonical writer above normalizes bytes that ZZT ignores. That is correct for new worlds and playtest copies, but a tool that must **open a real world and save it back unchanged** needs a second policy. Facts this relies on:

| Fact | Source |
|---|---|
| ZZT's RLE encoder is deterministic and greedy (4.3). Re-encoding the same 1500 tiles reproduces ZZT's own run bytes exactly. | `GAME.PAS › BoardClose` |
| Files written by other tools may hold **non-canonical but valid** RLE: Count 0 (= 256), runs split below the maximum, or a final run that overshoots tile 1500. `BoardOpen` accepts all of them; re-encoding would change the bytes and the BoardLen. | 4.4 |
| ZZT-written files contain bytes that no reader interprets: string tails (world name, flags, board name, message), non-zero `Data` pointers, `unk1`/`unk2`, the player stat's stale Step/P1–P3/Follower/Leader/DataPos, `Info.unk1`, `Info.unkPad`, `BoardInfo.unkPad`, and StartPlayerX/Y values. [REC-DEMO] has junk in several of these (section 13). | 0.3, 4.7, 13 |
| ZZT writes a bind as `DataLen = −k` with k = the **highest** earlier sharer (4.8); our canonical writer uses the owner index. Both load identically, but the bytes differ. | `GAME.PAS › BoardClose` |
| A board block may be longer than its parsed content (extra bytes are ignored by `BoardOpen`), and bytes after the last board are ignored by `WorldLoad`. | 6.1, 2 |
| Header bytes 0x117–0x1FF are zero in ZZT-written files, but `WorldLoad` ignores them, so files from other tools may differ. | 3.1 |

**Required model and save policy (design rule derived from the facts above):**

1. On load, keep the original file bytes. Per board keep the raw block (`BoardLen` + data); per string keep all N+1 bytes; per stat keep all 33 bytes; keep the 512-byte header and any bytes after the last board. Decode for editing, but never normalize on read: out-of-range booleans, lengths > capacity, element IDs > 53 and similar values must be representable in the model so they can be written back and flagged by the validator.
2. **Preserve save (default for "Save" of an opened file):**
   * A board whose decoded content is unchanged is written back from its raw block, byte for byte (including its BoardLen and any trailing surplus).
   * A modified board is re-serialized, but every field the user did not change keeps its raw bytes (string tails, pointers, pads, player-stat junk, StartPlayerX/Y, stat order, original bind `−k` values when the bind group and stat order are unchanged). If the tile grid is unchanged, keep the original RLE bytes; otherwise use the canonical encoder (4.3).
   * The header is the original 512 bytes with only the edited fields patched. Trailing bytes after the last board are kept.
   * The `04-limits-and-quirks.md` AUTO-FIX rules are **not** applied silently to untouched bytes in this mode. They are shown as one-click fixes. Rules that protect the engine (BLOCK) still block.
3. **Clean export** (explicit command, and always for playtest copies): the canonical writer of section 10 plus every AUTO-FIX rule in 04 §12.
4. Acceptance test: loading and preserve-saving `RES/DEMO.ZZT` (26,465 bytes) must give an identical file; so must a set of synthetic files with Count-0 runs, overshooting runs, junk string tails, legacy headers and surplus bytes.

A legacy-layout file (first int16 ≥ 0, see 3.2) can be preserved only by writing the same legacy layout back. ZZT 3.2 itself always writes the −1 layout, so converting it is a modification that the UI should announce.

---

## 11. Worked example: minimal valid one-board world

World `MINIMAL.ZZT`: one board (board 0, the title screen, also the start board since CurrentBoard = 0). The board is all Empty (element 0, colour 0) except the player at (30, 12). It has only the player stat. Total size **710 bytes (0x2C6)**. Board data length **196 bytes (0xC4)**.

RLE computation: the player's linear index is `(12−1)·60 + (30−1) = 689`. Tiles 0..688 are Empty (689 tiles = 255 + 255 + 179), tile 689 is the player, and tiles 690..1499 are Empty (810 tiles = 255 + 255 + 255 + 45). That makes 8 runs, or 24 bytes.

Board data length = 51 (name) + 24 (RLE) + 86 (info) + 2 (count) + 33 (one stat) = **196**.

### 11.1 Annotated layout

| File off | Bytes | Field | Value |
|---|---|---|---|
| 0x000 | `FF FF` | WorldType | −1 |
| 0x002 | `00 00` | BoardCount | 0 (1 board) |
| 0x004 | `00 00` | Ammo | 0 |
| 0x006 | `00 00` | Gems | 0 |
| 0x008 | `00 00 00 00 00 00 00` | Keys[1..7] | none |
| 0x00F | `64 00` | Health | 100 |
| 0x011 | `00 00` | CurrentBoard | 0 |
| 0x013 | `00 00` | Torches | 0 |
| 0x015 | `00 00` | TorchTicks | 0 |
| 0x017 | `00 00` | EnergizerTicks | 0 |
| 0x019 | `00 00` | unk1 | 0 |
| 0x01B | `00 00` | Score | 0 |
| 0x01D | `07` | Name length | 7 |
| 0x01E | `4D 49 4E 49 4D 41 4C` | Name chars | "MINIMAL" |
| 0x025 | 13 × `00` | Name unused capacity | |
| 0x032 | 210 × `00` | Flags[1..10] | all empty |
| 0x104 | `00 00` | BoardTimeSec | 0 |
| 0x106 | `00 00` | BoardTimeHsec | 0 |
| 0x108 | `00` | IsSave | false |
| 0x109 | 14 × `00` | Info.unkPad | |
| 0x117 | 233 × `00` | Header padding | |
| **0x200** | `C4 00` | Board 0 BoardLen | 196 |
| 0x202 | `0C` | Board name length | 12 |
| 0x203 | `54 69 74 6C 65 20 73 63 72 65 65 6E` | Board name | "Title screen" |
| 0x20F | 38 × `00` | Name unused capacity | |
| 0x235 | `FF 00 00` | RLE run 1 | 255 × Empty/0x00 |
| 0x238 | `FF 00 00` | RLE run 2 | 255 × Empty |
| 0x23B | `B3 00 00` | RLE run 3 | 179 × Empty (tiles 0..688 done) |
| 0x23E | `01 04 1F` | RLE run 4 | 1 × Player/0x1F (tile 689 = (30,12)) |
| 0x241 | `FF 00 00` | RLE run 5 | 255 × Empty |
| 0x244 | `FF 00 00` | RLE run 6 | 255 × Empty |
| 0x247 | `FF 00 00` | RLE run 7 | 255 × Empty |
| 0x24A | `2D 00 00` | RLE run 8 | 45 × Empty (total = 1500) |
| 0x24D | `FF` | MaxShots | 255 |
| 0x24E | `00` | IsDark | false |
| 0x24F | `00 00 00 00` | Neighbours N, S, W, E | none |
| 0x253 | `00` | ReenterWhenZapped | false |
| 0x254 | `00` | Message length | 0 |
| 0x255 | 58 × `00` | Message capacity | |
| 0x28F | `1E` | StartPlayerX | 30 |
| 0x290 | `0C` | StartPlayerY | 12 |
| 0x291 | `00 00` | TimeLimitSec | 0 (none) |
| 0x293 | 16 × `00` | BoardInfo.unkPad | |
| 0x2A3 | `00 00` | StatCount | 0 (1 record follows) |
| 0x2A5 | `1E` | Stat 0 X | 30 |
| 0x2A6 | `0C` | Stat 0 Y | 12 |
| 0x2A7 | `00 00` | StepX | 0 |
| 0x2A9 | `00 00` | StepY | 0 |
| 0x2AB | `01 00` | Cycle | 1 |
| 0x2AD | `00` | P1 | 0 |
| 0x2AE | `00` | P2 | 0 |
| 0x2AF | `00` | P3 | 0 |
| 0x2B0 | `FF FF` | Follower | −1 |
| 0x2B2 | `FF FF` | Leader | −1 |
| 0x2B4 | `00` | Under.Element | Empty |
| 0x2B5 | `00` | Under.Color | 0 |
| 0x2B6 | `00 00 00 00` | Data pointer | nil |
| 0x2BA | `00 00` | DataPos | 0 |
| 0x2BC | `00 00` | DataLen | 0 (no code) |
| 0x2BE | 8 × `00` | unk1, unk2 | |
| **0x2C6** | — | EOF | 710 bytes |

Cross-checks: 0x202 + 196 = 0x2C6 ✓. Board-info offsets: 0x24D + 66 = 0x28F (StartPlayerX) ✓, + 68 = 0x291 (TimeLimitSec) ✓, + 86 = 0x2A3 (StatCount) ✓. Stat ends at 0x2A5 + 33 = 0x2C6 ✓.

### 11.2 Hex dump (rows that are all zero, 0x030–0x1FF, are omitted)

```
0000: FF FF 00 00 00 00 00 00 00 00 00 00 00 00 00 64
0010: 00 00 00 00 00 00 00 00 00 00 00 00 00 07 4D 49
0020: 4E 49 4D 41 4C 00 00 00 00 00 00 00 00 00 00 00
  ... 0x030 - 0x1FF all 00 ...
0200: C4 00 0C 54 69 74 6C 65 20 73 63 72 65 65 6E 00
0210: 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00
0220: 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00
0230: 00 00 00 00 00 FF 00 00 FF 00 00 B3 00 00 01 04
0240: 1F FF 00 00 FF 00 00 FF 00 00 2D 00 00 FF 00 00
0250: 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00
0260: 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00
0270: 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00
0280: 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 1E
0290: 0C 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00
02A0: 00 00 00 00 00 1E 0C 00 00 00 00 01 00 00 00 00
02B0: FF FF FF FF 00 00 00 00 00 00 00 00 00 00 00 00
02C0: 00 00 00 00 00 00
```

I computed this by hand and then regenerated it with a scratch script (Python `struct`, nothing saved to disk) to confirm every byte.

Behaviour in ZZT 3.2: opened from the **W** menu, **P** starts play on board 0 at (30,12). Started from the command line (`ZZT MINIMAL`), the title-only load sets IsSave, so **P** reloads `MINIMAL.ZZT` by its Name. That works only because Name = "MINIMAL". This file has **not** been run in the real engine yet. A real-engine smoke test is the next step (see the UNVERIFIED list).

---

## 12. Disagreements with secondary sources (source wins)

| Secondary claim | What [REC] says | Evidence |
|---|---|---|
| [WIKI], stat "Pointer" field: "ZZT does not use this value when loading worlds, and always sets it to 0 when saving worlds." | The first half is mostly right: it is overwritten for DataLen ≠ 0, and kept but never dereferenced at runtime for DataLen = 0 (4.7). The second half is **wrong**: `BoardClose` copies the live `TStat` with `Move` and never clears `Data`, so the live heap pointer is saved. | `GAME.PAS › BoardClose`. [REC-DEMO]: all 9 stats with code across boards 2, 5 and 11 have non-zero pointers, for example `0x39D30007`. |
| [WIKI], stat X/Y: "Location coordinates are 1-based, unlike any other coordinates in the file." | `TBoardInfo.StartPlayerX/Y` are also 1-based player coordinates (set from `Board.Stats[0].X/Y` in `BoardEnter`). [KEV] treats them as 1-based too (decrements them on read). A minor wording issue. | `GAME.PAS › BoardEnter` |

Everything else checked in [WIKI] and [KEV] agrees with [REC]: the header offsets, the 512-byte header, "NumBoards" = count − 1, board size excluding its own prefix, RLE order Count/Element/Color with 0 = 256, the board-property offsets, StatCount excluding the player, the 33-byte stat with 8 bytes of padding, negative Length = bind index, the 20,000-byte board limit ([KEV]), and the 151-stat maximum ([KEV]).

---

## 13. Validation performed

* I parsed `RES/DEMO.ZZT` (26,465 bytes) with exactly the sizes and offsets above (header → 16 boards → RLE → 86-byte info → int16 count → 33-byte stats + code). **Every board's parsed length equals its BoardLen prefix, and parsing ends exactly at EOF.**
* Observations from that file: all RLE totals are exactly 1500. No run has Count 0. Maximum run 255. Runs cross rows. Header bytes 279..511 are all zero. Name = "DEMO" (with a junk tail byte). CurrentBoard = 1 (play starts on board 1, while board 0 is the title). The player tile is `(4, 0x1F)` on every board. Code uses CR only (no LF, no NUL) and ends with CR. Code-bearing stats have non-zero `Data` pointers. The player stat has junk in Step/P/Follower/Leader/DataPos/pad.

---

## 14. UNVERIFIED items

1. **Boolean bytes other than 0/1**: how ZZT 3.2's compiled code treats values 2..255 (for example `if` tests versus `not` toggles). The source does not say. Write only 0 or 1.
2. **Short reads** (partly resolved): that `BlockRead` without a result variable raises an I/O error on a short read is now confirmed by secondary documentation of the Borland/Embarcadero Pascal line and a 1990 comp.lang.pascal thread about Turbo Pascal (3.7). Still unconfirmed against the TP 5.5 manual: the exact error number (100 per the Delphi documentation) and the "later I/O calls are skipped while an error is pending" consequence for truncated board data.
3. **Legacy header layout** (first int16 ≥ 0, TWorldInfo at offset 2): the code path is verified, but which ZZT version produced such files is not.
4. **Practical total world size**: all boards live in the conventional-memory heap (`{$M 49152,163840,655360}` in `ZZT.PAS`). The largest total world that loads depends on free DOS memory and was not determined.
5. **StatCount = 151** (inside the 152-slot array but above `MAX_STAT`): downstream gameplay effects not determined. Values ≥ 152 corrupt `Board.Info` (verified from the `TBoard` field order); what lies beyond `Board` in memory was not determined.
6. **Far-pointer byte order** (offset word then segment word) in the `Data` field: inferred from the x86/Turbo Pascal convention and consistent with [REC-DEMO] values. It does not matter for loading.
7. ~~Text-window rendering of 43–50-character lines~~ **Resolved** from `TXTWIND.PAS` (see section 5 and 03-zzt-oop.md §13.3). The 255-character limit of `OopReadLineToEnd` is plain Turbo Pascal `string` (= `string[255]`) semantics, documented in 03-zzt-oop.md §1.5.
8. **Real-engine smoke test of the worked example** (section 11): not yet run in ZZT 3.2 under DOSBox or Zeta. The layout was validated only by parsing [REC-DEMO] and by self-consistency.

---

## Verification log

Adversarial fact-check performed against the local Reconstruction clone `reference\reconstruction-of-zzt` (commit `ef32f440c07e5abe52b924e1ea6b0417f8f1ac6c`, the same commit cited in 0.1). Every Pascal declaration in section 1, every offset in sections 1.1, 3.1, 4.1, 4.5, 4.7, 8.2 and 11, the RLE encoder/decoder (4.3, 4.4), `BoardOpen`/`BoardClose`/`BoardCreate`/`WorldCreate`/`WorldLoad`/`WorldSave`/`GameWorldSave`/`EditorTransferBoard`/`HighScoresLoad`/`HighScoresAdd`, the element ID table (section 9, against the `E_*` constants in `GAMEVARS.PAS`) and the text-window limits were re-read from source.

Independent re-parse of `RES/DEMO.ZZT` (own script, not the original author's): 26,465 bytes, WorldType −1, BoardCount 15 (16 boards), CurrentBoard 1, Name "DEMO" with tail byte `0x36`, header bytes 279..511 all zero, every board ends exactly at its BoardLen, parse ends exactly at EOF, every RLE totals 1500 with no zero counts, max run 255 (boards 1 and 12; board 0 max 131), StartPlayerX/Y 0 on every board, player tile `(4, 0x1F)` on every board, no negative DataLen (no binds) anywhere, 9 code-bearing stats on boards 2, 5 and 11 with non-zero Data pointers (e.g. `07 00 D3 39`), code CR-only, no NUL, ending in CR. Player stat junk confirmed: StepX 144, StepY 22016, Follower 315, Leader −30208, DataPos 28752 (also P1/P2/P3 = 83/2/18 and non-zero unk1/unk2 bytes). The worked example in section 11 was regenerated byte for byte with an independent script: 710 bytes, BoardLen 196, hex dump identical.

### Corrections

| # | Section | Was | Now | Source |
|---|---|---|---|---|
| 1 | 3.1 Note K | "A key or door uses index `Color mod 8`" | Keys use `Color mod 8` (foreground); **doors use `(Color div 16) mod 8` (background)**. A black/dark-grey-background door also aliases `Keys[0]` = file byte 0x007. | `ELEMENTS.PAS › ElementDoorTouch` |
| 2 | 3.4 | Editor refuses an `IsSave` world "unless debug mode is on (key L, and the start of EditorLoop)" | Start of `EditorLoop`: **unconditional, silent** `WorldUnload; WorldCreate` for `IsSave` or `SECRET` (no debug exception, no message). Only key **L** shows "Can not edit …" and honours `DebugEnabled`. | `EDITOR.PAS › EditorLoop` (body start; `'L'` branch) |
| 3 | 3.3 | P reloads `Name.ZZT` "if `World.Info.IsSave` is true" | Condition is `IsSave and not DebugEnabled`. | `GAME.PAS › GameTitleLoop`, `'P'` |
| 4 | 3.3 | Startup world path attributed to "`GameDrawSidebar` / `GamePlayLoop`" | It is the `JustStarted` block in the body of `GamePlayLoop` (not the nested `GameDrawSidebar`). Added: titleOnly also forces `BoardCount := 0`, `CurrentBoard := 0`; default startup name `TOWN`; extension stripping; W-menu worlds also reload by Name after the first game. | `GAME.PAS › GamePlayLoop`, `WorldLoad`; `ZZT.PAS` |
| 5 | 3.4 | IsSave set "the first time the player moves out of the initial pause" | Set on **every** unpause (first one is at game start); also forced by titleOnly load. | `GAME.PAS › GamePlayLoop` `{ Unpause }` block |
| 6 | 3.5 | Flags: only "must be UPPER CASE"; "if all 10 slots are full, it overwrites slot 10" | Added the `OopReadWord` charset `[A-Z0-9_:]`, digit-first names read as empty, 20-char `OopWord` limit; `WorldSetFlag` is a no-op if already set and writes slot 10 whenever slots 1..9 are all non-empty. | `OOP.PAS › OopReadWord`, `WorldSetFlag`, `OopCheckCondition` |
| 7 | 3.1 BoardTimeSec | "Reset to 0 by `BoardEnter` and on each hit" | Reset on hits only when the player survives; incremented only while `TimeLimitSec > 0` and Health > 0. | `GAME.PAS › DamageStat`, `BoardEnter`; `ELEMENTS.PAS › ElementPlayerTick` |
| 8 | 3.1 BoardTimeHsec | "…or `TimerTicks*6` in `/T` mode" | `TimerTicks*6` is the **default**; system time is used only after `SoundCheckTimeIntr` detects a hundredths-resolution clock; `/T` forces timer ticks. | `SOUNDS.PAS › SoundHasTimeElapsed`, `SoundCheckTimeIntr`, unit init; `ZZT.PAS` |
| 9 | 4.5 ReenterWhenZapped | "when the player is hurt, move them back…" | Only when the player survives the hit (Health > 0 afterwards). | `GAME.PAS › DamageStat` |
| 10 | 4.7 Player record | "`BoardChange` forces this before every `BoardClose`" | Only before `BoardChange`'s own `BoardClose`; `WorldSave`, `WorldUnload`, `EditorAppendBoard`, `EditorTransferBoard` call `BoardClose` directly without forcing it. | `GAME.PAS › BoardChange`, `WorldSave`, `WorldUnload`; `EDITOR.PAS` |
| 11 | 4.7 Message timer | "`P2` = remaining ticks" | `P2 := ticks div (TickTimeDuration + 1)`, Cycle 1, via `AddStat(0,0,E_MESSAGE_TIMER,0,1,StatTemplateDefault)`; the tick proc acts only when `X = 0`. | `GAME.PAS › DisplayMessage`; `ELEMENTS.PAS › ElementMessageTimerTick` |
| 12 | 4.8 | "`−DataLen ≥ own index` … picks up the stale pointer and length … from the previously loaded board" | True only for a **forward** reference. A **self** reference gets the file's own pointer bytes and keeps its negative DataLen (no runnable code; later `FreeMem` with negative size). | `GAME.PAS › BoardOpen` |
| 13 | 4.9 | "Only `BoardCreate` sets [the edge ring]" | Also `DisplayMessage`'s `AddStat(0,0,…)` writes element 2 into `Tiles[0][0]` (restored by `RemoveStat`). Added the `TileBoardEdge`/`TileBorder` typed-constant definitions. | `GAME.PAS` consts, `AddStat`, `RemoveStat`, `DisplayMessage` |
| 14 | 0.2 | `{$I-}` in "GAME, EDITOR, ELEMENTS, OOP and ZZT"; grep result described as "only `$I-`, `$F+/-`, `$V-` and `$M` in `ZZT.PAS`" | `{$I-}` is also in TXTWIND and VIDEO; directive list restated accurately (`$M` is the only one exclusive to ZZT.PAS). | Unit headers of all 11 `SRC/*.PAS` |
| 15 | 9 | Text colour "white text on a blue..yellow background" | Listed exact attributes `$1F..$6F` (background 6 is brown in text mode) and added the monochrome variant (no `+ $0F`). | `GAME.PAS › BoardDrawTile` |
| 16 | 4.10 | "Smallest possible board … 190 bytes" (unqualified) | 190 needs all 1500 tiles identical; a single-player-tile board needs ≥ 7 runs → 193 bytes. | Arithmetic from 4.3 |
| 17 | 4.7 (omission) | Writer rule "Data pointer always 0" given without rationale | Added the derived risk: `BoardClose` bind detection compares raw `Data` pointers of every earlier stat, so a non-zero junk pointer on a code-less stat could in principle steal a later stat's code (marked **UNVERIFIED** as to real-world occurrence). | `GAME.PAS › BoardClose`, `BoardOpen` |
| 18 | 10 (omission) | Writer checklist: "Flags upper-case" | Added charset / first-character / length rule for flags. | `OOP.PAS › OopReadWord` |
| 19 | 0.1 | "the local `reference\` folder does not exist" (researcher's summary) | Local clone exists at the same commit; noted in the source table. | Filesystem, `git log -1` |
| 20 | 3.7, 14 item 2 | Short-read behaviour of `BlockRead` **UNVERIFIED** | Confirmed from secondary Pascal documentation (Embarcadero `System.BlockRead`; 1990 comp.lang.pascal thread on TP). Added the derived "pending I/O error skips later reads" consequence for truncated boards (still **UNVERIFIED**). Index review, 2026-12-04. | `GAME.PAS › WorldLoad` (re-read: header `BlockRead` is followed by `DisplayIOError`; the board loop has no check) |
| 21 | 5, 14 item 7 | Rendering of 43–50-character lines **UNVERIFIED** | Resolved from `TXTWIND.PAS`: text at X+4, chars 1–42 clean, char 43 on the `«` column (X+46), 44+ over the frame (X+47). | `TXTWIND.PAS › TextWindowInit`, `TextWindowDrawLine` |
| 22 | 10 item 5 | Checklist implied every listed limit blocks saving | Severities defer to 04 §12 (element 46, dangling board references and stacked stats are warnings). Resolves a contradiction with 04. | 04-limits-and-quirks.md §12 |
| 23 | 10.1 (new) | No rule for re-saving an existing world unchanged; the writer zeroed junk bytes, contradicting the project goal of byte-exact round-trips and 04's "preserve on round-trip" note (W-HDR-9, E-COL-1) | Added "preserve" versus "clean export" policy, the list of bytes that must be kept, and a DEMO.ZZT byte-identity acceptance test. | `GAME.PAS › BoardClose`, `BoardOpen`, `WorldLoad`; [REC-DEMO] |
| 24 | 4.3 last bullet | Pointer and string-tail junk referenced as "section 7" (the `.SAV` section) | Points to 0.3 and 4.7, and to 10.1 for keeping the junk on re-save. | — |
| 25 | 4.7 Message timer | The reader "should flag" a stat at (0,0) (implemented as a warning, so a world ZZT saved mid-message opened with a problems notice) | Flagged as **info**: harmless and written by ZZT itself. Out-of-board stats elsewhere stay errors. Official-worlds review, 2026-12-06. | `GAME.PAS › DisplayMessage (L1149–1161)`, `BoardOpen (L216–268)`; `ELEMENTS.PAS › ElementMessageTimerTick (L62–78)` |

### Claims re-derived and confirmed unchanged

All record declarations and sizes (TTile 2, TRleTile 3, TStat 33, TBoardInfo 86, TWorldInfo 275, THighScoreEntry 53, list 1590); every world-header file offset (including flag offsets 0x032 + 21·(i−1) and padding 0x117..0x1FF = 233 bytes); WorldType handling (−1 / ≥ 0 legacy at offset 2 / < −1 rejected after `WorldUnload`); BoardLen excludes its prefix (`Ofs(ptr^) - Ofs(IoTmpBuf^)`); RLE encoder cap 255 and closing at tile 1500; decoder `Count = 0` ⇒ 256 and overshoot tolerance; neighbour order N, S, W, E (`ElementBoardEdgeTouch`, `NeighborBoardStrs` #24 #25 #27 #26); `BoardOpen` fallback for board ids > BoardCount; `BoardCreate` defaults (MaxShots 255, player at (30,12), Cycle 1, no StartPlayerX/Y); `WorldCreate` defaults (Health 100, unk1/unkPad not set, board 0 named "Title screen"); bind serialization (`for iy := 1 to ix-1`, last match wins) and loader resolution; `AddStat`/editor limit `StatCount < MAX_STAT`; `IoTmpBuf` = `array[0..19999]` with no bounds check; `EditorAppendBoard` limit `BoardCount < MAX_BOARD`; editor line limit 42 (`TextWindowWidth - 7` / `- 8`, width 50 from `TextWindowInit(5, 3, 50, 18)`); `TTextWindowLine = string[50]`; `MAX_TEXT_WINDOW_LINES = 1024`; `PopupPromptString` width 34; filename prompt 8 chars `[A-Z0-9-]` upper-cased; label search `#13':'` case-insensitive with A–Z/_ terminator test; `@name` only at offset 0; `#zap` writes `#39` over the `:` in the code buffer and `#restore` writes it back; NUL ⇒ end of program and `position := -1`; `.SAV` default name `SAVED`, `.BRD` default `TEMP`; `.BRD` import zeroes neighbours and falls back to `BoardCreate` on read error; `.HI` defaults (Name '', Score −1) and insertion rule (`score > 0`, first slot with `score >= existing`); element 46 left at `InitElementDefs` defaults; player colour `$1F`; energizer 75; `TORCH_DURATION` 200; `MaxShots = 0` ⇒ "Can't shoot in this place!".

### Not re-checked

* Section 12's quotations of [WIKI] and the [KEV] behaviours (`_zzt_outspad`, decrementing StartPlayerX/Y, `ZZT_BOARD_MAX_FILESIZE`, `ZZT_BOARD_MAX_PARAMS`) were not re-fetched; they are secondary sources and nothing in the implementer-facing spec depends on them.
* The items in section 14 remain **UNVERIFIED** (Turbo Pascal runtime semantics, real-engine smoke test).
