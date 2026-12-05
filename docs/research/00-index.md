# 00 — Research index, key facts, contradictions and open questions

This is the entry point to the ZZT Game Creator research set. The project builds a modern **authoring tool** whose output the **original ZZT 3.2 engine** loads and plays unchanged. It does not reimplement the game. Every fact in the set comes from the *Reconstruction of ZZT* (asiekierka, commit `ef32f440c07e5abe52b924e1ea6b0417f8f1ac6c`, local copy at `reference\reconstruction-of-zzt`), which builds a byte-identical ZZT 3.2 executable. Secondary sources (Wiki of ZZT, Museum of ZZT, KevEdit, Zeta) are used only for cross-checks. Where they disagree with the source, the source wins and the disagreement is recorded.

Status: all five documents were adversarially fact-checked against the local source (see each document's Verification log). This index was written after a completeness review, recorded in its own Verification log at the end. Seven cross-document contradictions were found and resolved (section 4), and one design gap was filled: lossless round-trip, 01 §10.1.

---

## 1. The documents

| File | Read it for |
|---|---|
| [01-file-format.md](01-file-format.md) | Byte layout of `.ZZT`, `.SAV`, `.BRD`, `.HI`; reader and writer rules; round-trip policy |
| [02-elements.md](02-elements.md) | The 54-entry element table, the exact tile renderer, built-in editor placement defaults, colours, darkness, palette |
| [03-zzt-oop.md](03-zzt-oop.md) | ZZT-OOP exactly as `OOP.PAS` runs it, the quirk list (Q1–Q43) and lint rules (L01–L113) |
| [04-limits-and-quirks.md](04-limits-and-quirks.md) | Every limit and invariant with its engine failure mode and the editor's response (BLOCK / AUTO-FIX / WARN / INFO), plus a consolidated validation checklist |
| [05-ecosystem-and-playtest.md](05-ecosystem-and-playtest.md) | Existing editors and author expectations, real-engine playtesting (Zeta, DOSBox), fonts and palette assets, licensing |

**01-file-format.md.** This is the byte-level specification. It quotes the Pascal type declarations from `GAMEVARS.PAS` and derives every record size and offset: `TStat` 33 bytes, `TBoardInfo` 86, `TWorldInfo` 275, 512-byte header. The derivations were confirmed by parsing the Reconstruction's `DEMO.ZZT` to the exact end of file. It gives the RLE encoder and decoder exactly as `BoardClose`/`BoardOpen` implement them, the `#bind` negative-`DataLen` scheme, the 20,000-byte board limit and its size formula, and text encoding (CP437, CR-only code). It has a loader "trust matrix" that lists what ZZT validates (almost nothing). It covers the meaning of `Info.Name` (it must equal the file stem, because **P** reloads the world by name) and `IsSave`, the `.SAV`/`.BRD`/`.HI` formats, a canonical writer checklist, a new **preserve-versus-clean-export** round-trip policy (§10.1), and a hand-checked 710-byte minimal world with a hex dump.

**02-elements.md.** This is the element reference and the renderer specification. Master tables A–D give, for IDs 0–53: character, default colour, behaviour flags, cycle, score value, tick/touch/draw procedure names and built-in editor metadata (menus, shortcuts, prompt names). It reproduces `BoardDrawTile` exactly and specifies every DrawProc: line joining, the conveyor, spinning-gun, transporter and star animations as functions of `CurrentTick`, and the state-dependent bomb, duplicator, object and pusher glyphs. It also covers the editor-mode versus game-mode differences (Invisible drawn as ░, darkness forced off, tick fixed at 0), the attribute byte and blink bit, monochrome mapping, the dark-board torch ellipse, text elements 47–53, colour names and how colours combine with ZZT-OOP kinds, what the built-in editor writes when placing each element (§13.2), and the 16-colour RGB palette.

**03-zzt-oop.md.** This specifies ZZT-OOP as the interpreter actually behaves. It covers the lexical layer (`OopReadWord`, `OopReadValue`, three distinct character classes) and line dispatch by first byte. It gives the execution model: tick scheduling, the 33-command limit, what ends a turn, and the after-loop sequence. It lists all 27 commands with grammar and edge cases, the implicit send for unknown words, directions with modifiers, conditions, kinds and colour matching, counters, message delivery, label matching, locking, `#zap`/`#restore` (including their target bugs), flags, `@name` rules, text-window geometry and hyperlinks, and `#play` notation with durations, pitches, drums and queueing. It closes with 43 author-facing quirks and a severity-graded lint rule table (ERROR / WARNING / STYLE, with context level P/B/W), plus highlighter and autocomplete vocabularies.

**04-limits-and-quirks.md.** This is the validator's specification. It explains why every rule matters: range checking is off and nothing is validated, so bad data silently corrupts memory. It lists the hard numbers, then rules with stable IDs (W-, B-, S-, E-, P-, O-, R-, F-, X-) for world header, name versus file name, memory budget, board size, RLE, board info, stats, the player stat, element/stat pairing and the `Stats[-1]` hazard, stacking, coordinates, cycles, steps, Under tiles, centipede links, code and binds, per-element parameter ranges, passages and edge exits, and ZZT-OOP size limits. It also covers run-time behaviours the UI must explain (title screen, entering boards, re-serialization, darkness, time limits) and defects introduced by ZZT's own editor and by KevEdit. §12 is the consolidated checklist with severities. **§12 is authoritative for severity** where other documents list the same check.

**05-ecosystem-and-playtest.md.** This covers the tools around ZZT and how to playtest in the real engine. Part A documents ZZT's built-in editor key by key (screen layout, colour rules, stat prompts, board-info screen, code editor and its defects), plus KevEdit, zedit2 and other tools, the UX conventions authors expect, and the pain points a modern editor should fix. Part B covers legal sources: redistribute the MIT Reconstruction `ZZT.EXE`/`ZZT.DAT`. It also covers the `ZZT.EXE` command line and `ZZT.CFG`, the exact start-up key sequence (K, C, Enter, then P, injected one at a time), how to start play on a chosen board and position via a temporary copy, and the emulators (embedded Zeta web build recommended; DOSBox Staging AUTOTYPE; js-dos as a GPL fallback). Part C covers fonts (EGA 8x14 sources and licences), a canvas renderer sketch and the exact palette. Part D describes the Reconstruction itself. Part E gives the recommendations.

### 1.1 Where to look, per deliverable

| Deliverable | Primary sections | Also needed |
|---|---|---|
| 1. Byte-exact `.ZZT`/`.BRD` reader and writer that round-trips real worlds | 01 §0.3, §1–§4, §6, §8, §10, **§10.1**, §11 | 04 §3, §4.2–4.4, §5.12 (binds), §12; 02 §16 (text tiles store a character in the colour byte) |
| 2. Static tile renderer identical to ZZT 3.2 | 02 §7, §10, §11, §14–§16, §18, §21 | 05 C.1–C.4 (fonts, blit, palette); 04 §5.4 (stat-less tiles), §6.2 |
| 3. ZZT-OOP highlighter, autocomplete, linter | 03 §1–§2, §4–§13, §16, §18 | 02 §17 (kinds, colours); 04 §8 (size limits) |
| 4. Editor: stat and parameter editing, board info, world info, limit meters | 02 §6, §13; 04 §2, §3.2, §4.4, §5.13, §12; 05 A.1.7–A.1.8, A.5–A.6 | 01 §3.1 (header fields), §4.5 (board info), §4.7 (stat fields) |
| 5. Real-engine playtesting | 05 B.2–B.5, E | 01 §3.3–3.4 (Name/IsSave); 04 §9.1–9.2 |

---

## 2. Key facts at a glance

All values were re-checked against the source by the document authors. Citations are in the linked sections.

### 2.1 File layout (01 §2–§4)

| Item | Value |
|---|---|
| Byte order | Little-endian. `integer` = int16 signed. Records packed (no padding). `string[N]` = N+1 bytes (length byte + N; the tail is junk). |
| Overall file | 512-byte header, then boards 0..BoardCount in order, each `int16 BoardLen` + `BoardLen` bytes. No directory, checksum or end marker. Bytes after the last board are ignored. |
| `.SAV` | Same format as `.ZZT`, with `IsSave = 1` and live state. |
| `.BRD` | `int16 BoardLen` + one board block. Nothing else. Import zeroes the 4 exits but keeps passage destinations. |
| `.HI` | 30 × 53 bytes = 1590 (string[50] name + int16 score), file `<Name>.HI`. |

**World header (file offsets, 01 §3.1):**

| Off | Size | Field | Notes |
|---|---|---|---|
| 0x000 | 2 | WorldType | Always **−1** (`FF FF`). Below −1 is rejected. 0 or more is the legacy layout (no marker). |
| 0x002 | 2 | BoardCount | **number of boards − 1**, 0..100 |
| 0x004 | 2 | Ammo | starting inventory |
| 0x006 | 2 | Gems | high byte 0x007 aliases `Keys[0]` (black key/door quirk) |
| 0x008 | 7 | Keys[1..7] | Blue, Green, Cyan, Red, Purple, Yellow, White; booleans 0/1 |
| 0x00F | 2 | Health | default 100 |
| 0x011 | 2 | CurrentBoard | **starting board** |
| 0x013 | 2 | Torches | |
| 0x015 | 2 | TorchTicks | 0 = none lit (lit torch = 200) |
| 0x017 | 2 | EnergizerTicks | 0 (pickup = 75) |
| 0x019 | 2 | unk1 | 0 |
| 0x01B | 2 | Score | |
| 0x01D | 21 | Name (string[20]) | **= upper-case file stem, ≤ 8 chars, `[A-Z0-9-]`** |
| 0x032 | 210 | Flags[1..10] (string[20] each) | flag *i* at `0x032 + 21·(i−1)`; upper case, `[A-Z0-9_:]`, not digit-first |
| 0x104 | 2 | BoardTimeSec | 0 |
| 0x106 | 2 | BoardTimeHsec | 0 |
| 0x108 | 1 | IsSave | **0 for `.ZZT`** |
| 0x109 | 14 | unkPad | 0 |
| 0x117–0x1FF | 233 | padding | 0 (ZZT zero-fills) |

**Board block (01 §4.1):** `string[50]` name (51) → RLE runs (3 bytes each) → `TBoardInfo` (86) → `int16 StatCount` (= records − 1) → (StatCount+1) × [33-byte stat + `DataLen` code bytes if `DataLen > 0`].

**TBoardInfo (86 bytes):** +0 MaxShots (0 = can't shoot, default 255) · +1 IsDark · +2..+5 exits **N, S, W, E** (0 = none) · +6 ReenterWhenZapped · +7 Message string[58] (write empty) · +66 StartPlayerX · +67 StartPlayerY · +68 int16 TimeLimitSec (0 = none) · +70..+85 unkPad.

**TStat (33 bytes):** +0 X · +1 Y (1-based) · +2 StepX · +4 StepY · +6 Cycle (0 = never ticks) · +8 P1 · +9 P2 · +10 P3 · +11 Follower · +13 Leader (−1 = none) · +15 Under.Element · +16 Under.Color · +17 Data pointer (meaningless on disk) · +21 DataPos (−1 = halted) · +23 DataLen (> 0 code follows; < 0 = `#bind` to stat −DataLen) · +25 unk1 · +29 unk2.

### 2.2 RLE rules (01 §4.3–4.4)

* Order: `for y = 1..25, for x = 1..60` (row-major, x fastest). Triple = **Count, Element, Color**.
* Greedy maximal runs of identical (Element, Color); **both** bytes must match. Runs **cross row boundaries**. Count **1..255** on write. Runs total **exactly 1500**.
* Reader: **Count 0 = 256 tiles**; an overshooting last run is truncated at 1500 and tolerated. Too few tiles misparses everything that follows. Never write Count 0.
* Edge ring (x = 0/61, y = 0/26) is never stored.

### 2.3 Limits (04 §2; 01 §4.10)

| Limit | Value |
|---|---|
| Boards | **101** (0..100; board 0 = title screen) |
| Stats per board | **151 including the player** (StatCount ≤ 150, `MAX_STAT`). Memory has 152 slots; 152 or more corrupts memory. |
| Board size | **BoardLen ≤ 20,000 bytes** (excluding its 2-byte prefix). No bounds check: an oversize board corrupts memory at the next `BoardClose`. Formula: `139 + 3·runs + 33·(StatCount+1) + owned code bytes`. Without code the maximum is 9,622, so only code can reach 20,000. |
| Element IDs | **0..53** (54 IDs). **46 is undefined.** Above 53 indexes past `ElementDefs` and crashes. |
| Flags | **10** slots × 20 chars. An 11th `#set` overwrites slot 10. |
| ZZT-OOP word | 20 significant chars, `A–Z 0–9 : _`, cannot start with a digit; covers commands, labels, flags, names and `target:label` tokens |
| Commands per object per tick | 33 (`insCount > 32`) |
| Text window | 1024 lines (in-game append unchecked); lines stored as `string[50]`; 42 clean characters (37 for hyperlink text); ZZT's editor caps lines at 42 |
| String fields | world Name 20 (but must be the ≤ 8-char stem); board title 50 (ZZT editor: 34); board message 58; window title 50 |
| Code | CR (0x0D) line ends only, ends with CR, no NUL (= end of program), no LF; `@name` only at byte 0; labels found as `#13 ':' name`, case-insensitive, accepted when the next char is not `A–Z`/`_` |
| Counters | int16 signed; `#give` overflow and `#take` underflow fail and run the else-command |
| Timing | `CurrentTick` 1..420 (re-seeded `Random(100)` at play start and unpause); stat *i* ticks when `CurrentTick mod Cycle = i mod Cycle`; tick length `TickSpeed × 2` hundredths of a second (default speed 4 → 8). Torch 200 player ticks, lit where `dx² + 2·dy² < 50`; energizer 75. One-line message lasts 22 ticks at default speed. |
| Memory | All boards stay in the conventional-memory heap. Secondary rule of thumb: worlds under about 300 KB run nearly everywhere; above about 420 KB fail on most setups (04 §3.5). |

### 2.4 Rendering (02 §10–§18; 05 C)

* Screen 80×25, board at columns 0–59 / rows 0–24 (tile (x, y) → cell (x−1, y−1)), sidebar 60–79. Reference look **8x14 cells, 640x350**.
* **Empty is always a space with attribute `$0F`**, whatever its stored colour. The stored colour still matters to ZZT-OOP (04 E-COL-1).
* Unlit tile on a dark board: ░ (176) with `$07`. Only Player, Torch and Passage are visible in the dark. ZZT's editor shows dark boards lit.
* HasDrawProc elements: glyph from the DrawProc, attribute = tile colour. Static editor view uses **tick 0** frames: spinning gun ↑ (24), CW conveyor │ (179), CCW conveyor \ (92), star │, transporter first frame. Line (31) joins only to Line and Board-edge neighbours (16-entry `LineChars`). Bomb, duplicator, object and pusher glyphs come from the stat (object glyph = P1).
* Text elements 47–53: **glyph = the colour byte**, attribute `((e−47)+1)·16 + $0F` (`$1F..$6F`, white on blue … brown); 53 = `$0F`.
* Invisible (28) is ░ in the editor and a space in the game.
* Attribute bit 7 = **blink**, not bright background (ZZT never disables blink). Background colours are 0–7 only. Blink cycle **0.534 s** (Zeta default; the hardware rate is unverified).
* Palette: `000000 0000AA 00AA00 00AAAA AA0000 AA00AA AA5500 AAAAAA 555555 5555FF 55FF55 55FFFF FF5555 FF55FF FFFF55 FFFFFF`.
* Never let a preview mutate stored data: star DrawProc, scroll tick and player tick change colours in the engine.

### 2.5 ZZT-OOP (03)

* 27 commands: `become bind change char clear cycle die end endgame give go idle if lock play put restart restore send set shoot take throwstar try unlock walk zap`, plus the noise word `then`. Any other `#word` is a send; with no `:` and no matching label it raises `ERR: Bad command`.
* Directions: `n north s south e east w west i idle seek flow rnd rndns rndne`, modifiers `cw ccw opp rndp`. Conditions: `not alligned` (two Ls) `contact blocked energized any`, else a flag. Counters: `health ammo gems torches score time`. Colours: `blue green cyan red purple yellow white` (= 9..15).
* Built-in labels: `touch shot bombed thud energize`; `restart` = position 0.
* Hyperlink targets and `RESTART` are case-sensitive and must be upper case; `#put` can never reach row 25; empty kind = board edge.

### 2.6 Playtesting (05 B)

* Bundle the Reconstruction's MIT `ZZT.EXE` + `ZZT.DAT`. Run in the embedded **Zeta web build** (MIT) with `files: [{type:"array"}]`.
* Temporary copy: Name = stem (for example `ZGCTEST`), `IsSave = 0`, `CurrentBoard` = chosen board, optional stat-0 move and inventory overrides; `ZZT.CFG` = `*ZGCTEST\r\nREGISTERED\r\n`.
* Start-up keys **K, C, Enter** (Zeta `skip_kc` / `-t`), then **P** after a delay. Keys read through `InputUpdate` must arrive one at a time. Play starts paused; the first move unpauses and steps one tile.

---

## 3. Severity and precedence rules across documents

* **Severity** of any validation check: 04 §12 wins (BLOCK / AUTO-FIX / WARN / INFO). The linter severity of ZZT-OOP rules: 03 §16 wins (ERROR / WARNING / STYLE).
* **AUTO-FIX scope:** applies to new or edited data, "clean export" and playtest copies. In **preserve** mode (re-saving an opened world), untouched bytes are written back unchanged and AUTO-FIX items are offered, not applied (01 §10.1, 04 §0.1).
* **Byte layout:** 01 wins. **Element data and rendering:** 02 wins. **Engine-run tooling facts** (emulators, keys, assets): 05.

---

## 4. Cross-document contradictions found and how they were resolved

| # | Topic | Conflict | Resolution | Edited |
|---|---|---|---|---|
| 1 | Empty kind word (`#put n`, `#become`, `#change gem`) | 03 L34: WARNING (suppressible). 04 O-EXEC-5: "BLOCK in the linter". | **WARNING.** 03's policy forbids an ERROR on code ZZT runs as written, and placing board-edge tiles is a recognised trick (04 E-SPEC). | 04 O-EXEC-5, §12, log #42 |
| 2 | Visible text-window width | 03: 42 clean characters (37 for hyperlinks). 04: "43 visible before the border" (38 for hyperlinks). | Both are right. Re-derived from `TXTWIND.PAS › TextWindowInit/TextWindowDrawLine`: chars 1–42 clean, char 43 on the `«` arrow column, char 44 onward over the frame. Use 42 / 37 as warning thresholds. | 04 O-TEXT-1/2, §14 #8, log #43; 01 §5 |
| 3 | Blink rate placeholder | 02: "about 2 toggles per second". 05: Zeta 0.534 s full cycle. | **0.534 s full cycle**, so the editor matches the playtest emulator. The hardware rate stays unverified. | 02 §14.2, log #18 |
| 4 | VGA cell size | 02: VGA 8 or 9 pixels wide **UNVERIFIED**. 05: "8x14 … on EGA and VGA". | Unverified for VGA; render 8x14 / 640x350 (EGA, and what Zeta draws). | 05 C.1, log #22 |
| 5 | Re-saving real worlds | Goal 1 requires unchanged round-trips. 01's writer zeroes pointers, pads and string tails; 04 W-HDR-9 says "preserve on round-trip". No document defined how. | New **01 §10.1**: preserve mode (raw blocks reused for unchanged boards, raw field bytes kept, original RLE and bind `−k` values kept) versus clean export (canonical writer + AUTO-FIX). Acceptance test: DEMO.ZZT re-saves byte-identical. | 01 §10.1, log #23; 04 §0.1, log #44 |
| 6 | Save-blocking limits | 01 §10 item 5 listed element 46, dangling board references and stacked stats among "limits enforced before saving". 04 rates them WARN. | 04 §12 is authoritative; 01 now defers to it. | 01 §10, log #22 |
| 7 | StartPlayerX/Y on write | 01 §10: "player position or 0". 04 B-INFO-7: AUTO-FIX to stat 0's position. | Clean export: the player position (04). Preserve mode: keep the stored bytes. `BoardEnter` overwrites them on every entry anyway. | covered by §10.1 (no further edit) |

Checked and **consistent** across documents (no change needed): header offsets (01 §3.1 = 05 B.3.3); element names, colours and cycles (02 §3–4 = 03 §8.1); stat limit 150 + player (all five documents); board limit 20,000 and its formula (01, 03, 04); RLE rules; `#bind` serialization; neighbour order N, S, W, E; passage destination column-major last match (04 §7.1); text-element attributes; key/door index formulas and the `Keys[0]` = high byte of Gems alias; message timer `P2 = ticks div (TickTimeDuration+1)`; built-in editor prompt order and slider encodings (02 §13 = 05 A.1.7); the palette (02 §18 = 05 C.4).

Disagreements with **secondary** sources, already resolved in favour of the source in the individual documents: the Wiki says ZZT saves the stat pointer as 0 (it saves the live pointer; 01 §12, 04 §13). Museum of ZZT says the passage scan is row-major (it is column-major; 04 §13). The Wiki says the `#if` command takes no `#` (both forms work; 03 §17.1). The Wiki says `#give`/`#take` parse in 32 bits (the variable is a 16-bit integer, overflow unverified; 03 §17.1). The Wiki says sharks on default water look solid "unless blinking is off" (they are `$77`, solid regardless; 02 §20). The Wiki says the editor lets you choose only `$FF` colours (`$FE` and `$FD` also follow the cursor colour; 02 §20). A summary claims a duplicator limit of 174 (the effective limit is 150; 04 §13).

---

## 5. Open questions

None of these blocks the five deliverables, because each concerns behaviour our editor **prevents** (it blocks or warns before the situation can arise) or a tooling detail with a fallback. Items marked ★ should be settled early with a small real-engine test suite (one tiny world per item, run in Zeta), because they affect a default or a user-visible message.

### 5.1 Needs a run in the real engine

| # | Question | Where | Effect on implementation |
|---|---|---|---|
| ★1 | Smoke test: does the hand-built `MINIMAL.ZZT` (01 §11), and a world written by our writer, load and play in ZZT 3.2 under Zeta? | 01 §14 #8 | Gate for the writer. The layout is already validated by parsing DEMO.ZZT. |
| ★2 | Preserve-mode round-trip of `DEMO.ZZT` and of worlds from KevEdit and zedit2 produces identical bytes. | 01 §10.1 | Acceptance test for deliverable 1 (a test of our code, not of ZZT). |
| 3 | Numbers above 32767 in ZZT-OOP (`Val` overflow into a 16-bit integer). | 03 §1.4, L37 | Linter warns either way. |
| 4 | `#play` durations above 255, and `B#` / `C!` (believed silent); exact Hz at octave boundaries. | 03 §14 | Music preview only. |
| 5 | Transporter with Cycle 0 (division by zero), element IDs above 53, stat-less statted elements (`Stats[-1]`), StatCount 151, black doors, booleans other than 0/1, negative cycles. | 02 §20, 04 §5, §14 | Editor blocks or warns; exact failure text unknown. |
| 6 | Stat-slot shift after `#change`/`#die` during execution (Q8, Q26), error repeating every tick (Q14), scroll crash cases (Q27), messages writing into the last stat at 150 stats (Q29). | 03 §17.2 | Linter warnings already defined. |
| 7 | Hardware blink rate; VGA cell width in 350-line mode; whether the `$3D9` border write shows on EGA/VGA. | 02 §14, 05 C | Cosmetic; defaults chosen. |
| 8 | Exact garbled text of the black-key message (`ColorNames[0]`), derived as a 46-character string starting `.-` (02 §17.1). | 02 §17.1 | Cosmetic. |
| 9 | Turbo Pascal runtime messages (errors 200, 203, 204) and behaviour after a truncated board read. | 01 §3.7, 04 §14 | Explanatory text only. |

### 5.2 Memory and compiler layout

| # | Question | Where |
|---|---|---|
| 10 | Largest world that loads (heap size depends on DOS setup; secondary figures only) and the TP 5.5 heap allocation granularity. | 01 §14 #4, 04 §3.5 |
| 11 | Whether Turbo Pascal places `World` right after `Board`, and typed constants contiguously (affects only descriptions of what overflows corrupt). | 04 §14 #2, 02 §17.1 |

### 5.3 Tooling, assets and legal

| # | Question | Where | Fallback |
|---|---|---|---|
| ★12 | Stability of Zeta's internal `emu._zzt_key` / `_zzt_keyup`, and the delay needed before injecting **P**. | 05 B.4.1, B.5.1 | Pin the Zeta version; expose the delay; ask the user to press P. |
| 13 | DOSBox Staging / DOSBox-X AUTOTYPE timing and flag compatibility. | 05 B.4.2 | User-tunable WAIT/PACE. |
| ★14 | Font asset choice and licence: pcface EGA 8x14 (CC BY-SA 4.0 option) versus Zeta `pc_ega.png` (MIT repo, pixel format unverified). | 05 C.2 | Product/legal decision. |
| 15 | GPL impact of embedding js-dos; 1997 freeware date; contents of Epic's `license.txt`; whether the original ZZT.DAT has `ORDER.HLP`; ZCode licence. | 05 F.2 | Not needed if we use Zeta + the Reconstruction. |
| 16 | `FindFirst` order of `.SAV` files under emulators (only for a "restore save" playtest mode). | 05 B.3.4 | Not needed for the recommended flow. |

### 5.4 Product decisions (not source facts)

* Warning thresholds: board size (default warn above 19,000 bytes), stat headroom (default warn at 140), world memory profile (default "MS-DOS 6.22 plain", 391,650 bytes free) (04 B-SIZE-2, S-CNT-4, W-MEM-1).
* Whether "expert override" lets users save worlds that break BLOCK rules marked "(expert → WARN)" in 04 §12.
* Whether to offer a legacy-header (pre-3.2 layout) writer for preserve mode, or always convert to the 3.2 layout with a notice (01 §10.1).

---

## Verification log

Completeness and consistency review, 2026-12-04, performed for this index. All five documents were read in full. The following were re-checked directly in the local Reconstruction source (`reference\reconstruction-of-zzt\SRC`, commit `ef32f44…`):

| Check | Source | Result |
|---|---|---|
| Text-window geometry (contradiction 2) | `TXTWIND.PAS › TextWindowInit` (inner width = Width − 5 = 45; arrows at index 1 and 45 of the inner string), `TextWindowDrawLine` (text at X+4, hyperlink text at X+9, `$` centring `X + (50 − L) div 2`) | 42/37 clean, 43rd/38th on the arrow column. 03 was exact; 04 reworded. |
| `WorldLoad` I/O checking | `GAME.PAS › WorldLoad` | `DisplayIOError` after `Reset` and after the header `BlockRead`; none in the board loop. Matches 01 §3.7. Short-read semantics confirmed from secondary Pascal documentation (Embarcadero docwiki `System.BlockRead`; comp.lang.pascal 1990 thread), recorded in 01. |
| Typed constants before `ColorNames` | `GAME.PAS` interface `const` block: `ProgressAnimColors` (8 bytes), `ProgressAnimStrings` (8 × string[5]), then `ColorNames` | Derivation of the black-key name added to 02 §17.1 (layout assumption unverified). |
| Key-touch message construction | `ELEMENTS.PAS › ElementKeyTouch` | `'You now have the ' + ColorNames[key] + ' key.'` via `DisplayMessage(200, …)`; confirms the 58-character truncation argument. |

Edits made to other documents (each is logged in that document's own Verification log): 01 (#20–#23: short reads, line rendering, checklist severity deferral, new §10.1 round-trip policy, a section cross-reference fix in §4.3); 02 (#18 blink cycle, #19 black-key name); 04 (§0.1 AUTO-FIX scope note; #42 empty-kind severity, #43 text width, #44 AUTO-FIX scope); 05 (#22 VGA cell width). 03 needed no change.
