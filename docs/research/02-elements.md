# 02 — ZZT 3.2 element reference (IDs 0–53)

Scope: the full ZZT 3.2 element table, how each element is drawn, what the built-in editor writes when it places each element, how tile colours work, how dark boards are drawn, and the colour names and palette. Use it to build an editor that writes `.ZZT` files the real ZZT 3.2 engine plays exactly, and to draw tiles exactly as the engine does.

---

## 0. Sources and conventions

**Primary source:** *Reconstruction of ZZT* (asiekierka, MIT licence), `master` branch, `SRC/`:
https://github.com/asiekierka/reconstruction-of-zzt/tree/master/SRC. All of the files below were fetched from `https://raw.githubusercontent.com/asiekierka/reconstruction-of-zzt/master/SRC/<FILE>`:

| File | Used for |
|---|---|
| `GAMEVARS.PAS` | Element ID constants (`E_*`), `TElementDef` / `TStat` / `TEditorStatSetting` records, colour constants (`COLOR_*`), torch constants |
| `ELEMENTS.PAS` | `InitElementDefs` (the element table), every `Element*Draw` / `*Tick` / `*Touch` procedure, `InitElementsEditor`, `InitElementsGame`, `InitEditorStatSettings`, `DrawPlayerSurroundings` |
| `GAME.PAS` | `BoardDrawTile` (the renderer), `ColorNames`, `LineChars`, `NeighborDeltaX/Y`, `StatTemplateDefault`, `AddStat`, `MoveStat`, `GetStatIdAt`, `BoardPrepareTileForPlacement`, `SidebarPrompt*`, `BoardShoot`, `GamePlayLoop` |
| `EDITOR.PAS` | `EditorLoop` (F1/F2/F3 element menus, placement, text entry, patterns, colour cycling), `EditorEditStat`, `EditorPlaceTile` |
| `OOP.PAS` | `OopParseTile`, `OopStringToWord`, `GetColorForTileMatch`, `OopPlaceTile` (colour names and ZZT-OOP kinds) |
| `VIDEO.PAS` | `VideoWriteTextCO80` / `BW80`, `VideoInstall` (attribute byte, blink, monochrome, 350-line mode, border) |
| `ZZT.PAS` | Startup (`VideoInstall(80, Blue)`, `TickSpeed := 4`) |

*Fact-check note:* every source claim in this document was re-checked against the local copy of the Reconstruction at `reference\reconstruction-of-zzt\SRC` (git commit `ef32f440c07e5abe52b924e1ea6b0417f8f1ac6c`, `master`). See the Verification log at the end.

**Secondary sources** (each use is cited where it appears):
- Wiki of ZZT, "Water": https://wiki.zzt.org/wiki/Water
- Wiki of ZZT, "ZZT file format": https://wiki.zzt.org/wiki/ZZT_file_format
- Wikipedia, "Color Graphics Adapter": https://en.wikipedia.org/wiki/Color_Graphics_Adapter
- Wikipedia, "Enhanced Graphics Adapter": https://en.wikipedia.org/wiki/Enhanced_Graphics_Adapter
- Wikipedia, "Code page 437": https://en.wikipedia.org/wiki/Code_page_437
- Ralf Brown's Interrupt List, INT 10h AH=12h BL=30h: https://mirror.cs.msu.ru/oldlinux.org/Linux.old/docs/interrupts/int-html/rb-0167.htm

**Conventions**
- `$xx` is Turbo Pascal hexadecimal, and `#nnn` is a Pascal character literal in decimal. "Glyph" is the CP437 rendering, with its Unicode code point.
- Board coordinates are 1-based: x = 1..60 and y = 1..25. Tile (x, y) is drawn at screen column x−1, row y−1 (`BoardDrawTile`: `VideoWriteText(x - 1, y - 1, …)`).
- Facts not confirmed from a source are marked **UNVERIFIED**. Behaviour I worked out by reading the code, rather than seeing stated anywhere, is labelled **(derived)**.

---

## 1. The element definition record and its defaults

`TElementDef` (GAMEVARS.PAS) has these fields, in declaration order: `Character: char; Color: byte; Destructible, Pushable, VisibleInDark, PlaceableOnTop, Walkable, HasDrawProc: boolean; DrawProc; Cycle: integer; TickProc; TouchProc; EditorCategory: integer; EditorShortcut: char; Name, CategoryName, Param1Name, Param2Name, ParamBulletTypeName, ParamBoardName, ParamDirName, ParamTextName: string[20]; ScoreValue: integer`.

Every element 0..`MAX_ELEMENT` (= 53) is first reset to these defaults (ELEMENTS.PAS `InitElementDefs`, the opening `for i := 0 to MAX_ELEMENT` loop). The per-element assignments then override only some fields.

| Field | Default |
|---|---|
| Character | `' '` (32) |
| Color | `COLOR_CHOICE_ON_BLACK` (`$FF`) |
| Destructible, Pushable, VisibleInDark, PlaceableOnTop, Walkable, HasDrawProc | `false` |
| Cycle | `-1` (no stat) |
| TickProc / DrawProc / TouchProc | `ElementDefaultTick` (no-op) / `ElementDefaultDraw` (returns `'?'`) / `ElementDefaultTouch` (no-op) |
| EditorCategory | `0` (not in any F1/F2/F3 menu) |
| EditorShortcut | `#0` |
| Name, CategoryName, all Param*Name | `''` |
| ScoreValue | `0` |

Editor categories (GAMEVARS.PAS): `CATEGORY_ITEM = 1` (F1), `CATEGORY_CREATURE = 2` (F2), `CATEGORY_TERRAIN = 3` (F3).

Element 46 has no constant in GAMEVARS.PAS. The constants jump from `E_CENTIPEDE_SEGMENT = 45` to `E_TEXT_BLUE = 47`, and no `ElementDefs[46]` assignment exists, so element 46 keeps all the defaults above. Elements 47–53 (text) and 33 and 43 (blink rays, which only get a `Character`) are also mostly defaults. Text elements are not drawn through `Character` at all (see §11).

---

## 2. Special colour constants

Defined in GAMEVARS.PAS:

| Constant | Value | Meaning |
|---|---|---|
| `COLOR_SPECIAL_MIN` | `$F0` | Any `ElementDefs[].Color` ≥ `$F0` counts as "not a fixed colour" in ZZT-OOP (`GetColorForTileMatch`, `OopPlaceTile`, `#CHANGE`). |
| `COLOR_CHOICE_ON_BLACK` | `$FF` | Foreground = the colour chosen by the user or script; background black. |
| `COLOR_WHITE_ON_CHOICE` | `$FE` | Foreground white (`$F`); background = the chosen colour's dark counterpart. Used by Door (9) and Passage (11). |
| `COLOR_CHOICE_ON_CHOICE` | `$FD` | Background = chosen colour − 8, foreground = chosen colour. **No element uses it in ZZT 3.2** (it is never assigned in `InitElementDefs`). |

**Important:** `ElementDefs[].Color` is never used to draw an existing tile. `BoardDrawTile` always draws with the tile's stored colour byte (§10). The definition colour is used only when a tile is created: editor placement, ZZT-OOP `#put`/`#change`/`#become`/`#die` (`OopPlaceTile`), `BoardShoot` (bullets and stars get `ElementDefs[element].Color` = `$0F`), and the player tile resets to `ElementDefs[E_PLAYER].Color` (`$1F`).

### 2.1 Built-in editor: colour written when placing (EDITOR.PAS `EditorLoop`, F1/F2/F3 branch)

The editor's current colour `cursorColor` is always one of `$09..$0F`. It starts at `$0E` and the `C` key cycles it: `if (cursorColor mod $10) <> $0F then cursorColor := cursorColor + 1 else cursorColor := ((cursorColor div $10) * $10) + 9`.

```pascal
if ElementDefs[iElem].Color = COLOR_CHOICE_ON_BLACK then elemMenuColor := cursorColor
else if ElementDefs[iElem].Color = COLOR_WHITE_ON_CHOICE then elemMenuColor := (cursorColor * $10) - $71
else if ElementDefs[iElem].Color = COLOR_CHOICE_ON_CHOICE then elemMenuColor := ((cursorColor - 8) * $11) + 8
else elemMenuColor := ElementDefs[iElem].Color;
```

Any other value, including Water's `$F9` (which is ≥ `$F0` but not `$FD`–`$FF`), is written literally.

| cursorColor | Editor name (`ColorNames[cursorColor-8]`) | `$FF` → | `$FE` → | `$FD` → |
|---|---|---|---|---|
| `$09` | Blue | `$09` | `$1F` | `$19` |
| `$0A` | Green | `$0A` | `$2F` | `$2A` |
| `$0B` | Cyan | `$0B` | `$3F` | `$3B` |
| `$0C` | Red | `$0C` | `$4F` | `$4C` |
| `$0D` | Purple | `$0D` | `$5F` | `$5D` |
| `$0E` | Yellow | `$0E` | `$6F` | `$6E` |
| `$0F` | White | `$0F` | `$7F` | `$7F` |

(The table values are derived arithmetic from the formulas above.)

Pattern tiles (Solid, Normal, Breakable, Empty, Line; §13.6) are written with `Color := cursorColor` directly (`EditorPlaceTile`).

### 2.2 Built-in editor: colour of the sample glyph in the F1/F2/F3 menu

This is the glyph at screen column 78 in the sidebar menu, which has a blue background:

| Def colour | Menu attribute |
|---|---|
| `$FF` | `(cursorColor mod $10) + $10` (chosen colour on blue) |
| `$FE` | `(cursorColor * $10) - $71` (same as placement) |
| `$FD` | `((cursorColor - 8) * $11) + 8` (same as placement) |
| `(Color and $70) = 0` | `(Color mod $10) + $10` (the fixed foreground on blue), e.g. Ammo `$03` → `$13` |
| otherwise | `Color` literal (Forest `$20`, Water `$F9`) |

The menu glyph is always `ElementDefs[].Character`; DrawProcs are not used in the menu.

### 2.3 ZZT-OOP interpretation

See §17. In short: a def colour < `$F0` means "always use this fixed colour". `$FE` means "white on the chosen colour". Any other value ≥ `$F0` (`$FF`, `$FD`, and also Water `$F9`) means "use the chosen foreground colour".

---

## 3. Master table A — identity and default appearance

Columns: **Char** is `ElementDefs[].Character` (decimal / hex / CP437 glyph). **Color** is `ElementDefs[].Color`. **Stat?** says whether the element normally carries a stat (rule in §8).

| ID | Hex | Constant (GAMEVARS.PAS) | Name (`ElementDefs[].Name`) | Char dec | Char hex | Glyph | Color | Stat? |
|---|---|---|---|---|---|---|---|---|
| 0 | `$00` | `E_EMPTY` | `Empty` | 32 | `$20` | (space) | `$70` (but always drawn `$0F` space, §10) | No |
| 1 | `$01` | `E_BOARD_EDGE` | *(empty)* | 32 | `$20` | (space) | `$FF` | No |
| 2 | `$02` | `E_MESSAGE_TIMER` | *(empty)* | 32 | `$20` | (space) | `$FF` | Engine-only stat at (0,0) |
| 3 | `$03` | `E_MONITOR` | `Monitor` | 32 | `$20` | (space) | `$07` | Runtime only (title screen; occupies stat 0) |
| 4 | `$04` | `E_PLAYER` | `Player` | 2 | `$02` | ☻ U+263B | `$1F` | Yes (always stat 0) |
| 5 | `$05` | `E_AMMO` | `Ammo` | 132 | `$84` | ä U+00E4 | `$03` | No |
| 6 | `$06` | `E_TORCH` | `Torch` | 157 | `$9D` | ¥ U+00A5 | `$06` | No |
| 7 | `$07` | `E_GEM` | `Gem` | 4 | `$04` | ♦ U+2666 | `$FF` | No |
| 8 | `$08` | `E_KEY` | `Key` | 12 | `$0C` | ♀ U+2640 | `$FF` | No |
| 9 | `$09` | `E_DOOR` | `Door` | 10 | `$0A` | ◙ U+25D9 | `$FE` | No |
| 10 | `$0A` | `E_SCROLL` | `Scroll` | 232 | `$E8` | Φ U+03A6 | `$0F` | Yes |
| 11 | `$0B` | `E_PASSAGE` | `Passage` | 240 | `$F0` | ≡ U+2261 | `$FE` | Yes (Cycle 0) |
| 12 | `$0C` | `E_DUPLICATOR` | `Duplicator` | 250 | `$FA` | · U+00B7 | `$0F` | Yes |
| 13 | `$0D` | `E_BOMB` | `Bomb` | 11 | `$0B` | ♂ U+2642 | `$FF` | Yes |
| 14 | `$0E` | `E_ENERGIZER` | `Energizer` | 127 | `$7F` | ⌂ U+2302 | `$05` | No |
| 15 | `$0F` | `E_STAR` | `Star` | 83 | `$53` | `S` | `$0F` | Yes |
| 16 | `$10` | `E_CONVEYOR_CW` | `Clockwise` | 47 | `$2F` | `/` | `$FF` | Yes |
| 17 | `$11` | `E_CONVEYOR_CCW` | `Counter` | 92 | `$5C` | `\` | `$FF` | Yes |
| 18 | `$12` | `E_BULLET` | `Bullet` | 248 | `$F8` | ° U+00B0 | `$0F` | Yes |
| 19 | `$13` | `E_WATER` | `Water` | 176 | `$B0` | ░ U+2591 | `$F9` | No |
| 20 | `$14` | `E_FOREST` | `Forest` | 176 | `$B0` | ░ U+2591 | `$20` | No |
| 21 | `$15` | `E_SOLID` | `Solid` | 219 | `$DB` | █ U+2588 | `$FF` | No |
| 22 | `$16` | `E_NORMAL` | `Normal` | 178 | `$B2` | ▓ U+2593 | `$FF` | No |
| 23 | `$17` | `E_BREAKABLE` | `Breakable` | 177 | `$B1` | ▒ U+2592 | `$FF` | No |
| 24 | `$18` | `E_BOULDER` | `Boulder` | 254 | `$FE` | ■ U+25A0 | `$FF` | No |
| 25 | `$19` | `E_SLIDER_NS` | `Slider (NS)` | 18 | `$12` | ↕ U+2195 | `$FF` | No |
| 26 | `$1A` | `E_SLIDER_EW` | `Slider (EW)` | 29 | `$1D` | ↔ U+2194 | `$FF` | No |
| 27 | `$1B` | `E_FAKE` | `Fake` | 178 | `$B2` | ▓ U+2593 | `$FF` | No |
| 28 | `$1C` | `E_INVISIBLE` | `Invisible` | 32 (game) / 176 (editor, §7) | `$20` / `$B0` | (space) / ░ | `$FF` | No |
| 29 | `$1D` | `E_BLINK_WALL` | `Blink wall` | 206 | `$CE` | ╬ U+256C | `$FF` | Yes |
| 30 | `$1E` | `E_TRANSPORTER` | `Transporter` | 197 | `$C5` | ┼ U+253C | `$FF` | Yes |
| 31 | `$1F` | `E_LINE` | `Line` | 206 | `$CE` | ╬ U+256C | `$FF` | No |
| 32 | `$20` | `E_RICOCHET` | `Ricochet` | 42 | `$2A` | `*` | `$0A` | No |
| 33 | `$21` | `E_BLINK_RAY_EW` | *(empty)* | 205 | `$CD` | ═ U+2550 | `$FF` | No |
| 34 | `$22` | `E_BEAR` | `Bear` | 153 | `$99` | Ö U+00D6 | `$06` | Yes |
| 35 | `$23` | `E_RUFFIAN` | `Ruffian` | 5 | `$05` | ♣ U+2663 | `$0D` | Yes |
| 36 | `$24` | `E_OBJECT` | `Object` | 2 | `$02` | ☻ U+263B | `$FF` | Yes |
| 37 | `$25` | `E_SLIME` | `Slime` | 42 | `$2A` | `*` | `$FF` | Yes |
| 38 | `$26` | `E_SHARK` | `Shark` | 94 | `$5E` | `^` | `$07` | Yes |
| 39 | `$27` | `E_SPINNING_GUN` | `Spinning gun` | 24 | `$18` | ↑ U+2191 | `$FF` | Yes |
| 40 | `$28` | `E_PUSHER` | `Pusher` | 16 | `$10` | ► U+25BA | `$FF` | Yes |
| 41 | `$29` | `E_LION` | `Lion` | 234 | `$EA` | Ω U+03A9 | `$0C` | Yes |
| 42 | `$2A` | `E_TIGER` | `Tiger` | 227 | `$E3` | π U+03C0 | `$0B` | Yes |
| 43 | `$2B` | `E_BLINK_RAY_NS` | *(empty)* | 186 | `$BA` | ║ U+2551 | `$FF` | No |
| 44 | `$2C` | `E_CENTIPEDE_HEAD` | `Head` | 233 | `$E9` | Θ U+0398 | `$FF` | Yes |
| 45 | `$2D` | `E_CENTIPEDE_SEGMENT` | `Segment` | 79 | `$4F` | `O` | `$FF` | Yes |
| 46 | `$2E` | *(none)* | *(empty)* | 32 | `$20` | (space) | `$FF` | No |
| 47 | `$2F` | `E_TEXT_BLUE` (= `E_TEXT_MIN`) | *(empty)* | 32 (unused) | `$20` | — | `$FF` (unused) | No |
| 48 | `$30` | `E_TEXT_GREEN` | *(empty)* | 32 (unused) | `$20` | — | `$FF` (unused) | No |
| 49 | `$31` | `E_TEXT_CYAN` | *(empty)* | 32 (unused) | `$20` | — | `$FF` (unused) | No |
| 50 | `$32` | `E_TEXT_RED` | *(empty)* | 32 (unused) | `$20` | — | `$FF` (unused) | No |
| 51 | `$33` | `E_TEXT_PURPLE` | *(empty)* | 32 (unused) | `$20` | — | `$FF` (unused) | No |
| 52 | `$34` | `E_TEXT_YELLOW` | *(empty)* | 32 (unused) | `$20` | — | `$FF` (unused) | No |
| 53 | `$35` | `E_TEXT_WHITE` | *(empty)* | 32 (unused) | `$20` | — | `$FF` (unused) | No |

Glyph sources: the Wikipedia CP437 table for the control-range glyphs (0x01, 0x02, 0x04, 0x05, 0x0A, 0x0B, 0x0C, 0x10, 0x12, 0x18, 0x1D, 0x7F, 0xFA). Python's `cp437` codec for bytes ≥ 0x80.

Cross-check: every Cycle and default colour in the Wiki of ZZT "ZZT file format" element table agrees with the source values above.

---

## 4. Master table B — behaviour flags, cycle and score

D = Destructible, P = Pushable, VID = VisibleInDark, POT = PlaceableOnTop, W = Walkable, HDP = HasDrawProc. **Y** = true, blank = false. "(explicit)" means the source assigns `false` explicitly; it is still false.

| ID | Name | D | P | VID | POT | W | HDP | Cycle | ScoreValue |
|---|---|---|---|---|---|---|---|---|---|
| 0 | Empty | | **Y** | | | **Y** | | -1 | 0 |
| 1 | (board edge) | | | | | | | -1 | 0 |
| 2 | (message timer) | | | | | | | -1 | 0 |
| 3 | Monitor | | | | | | | 1 | 0 |
| 4 | Player | **Y** | **Y** | **Y** | | | | 1 | 0 |
| 5 | Ammo | | **Y** | | | | | -1 | 0 |
| 6 | Torch | | | **Y** | | | | -1 | 0 |
| 7 | Gem | **Y** | **Y** | | | | | -1 | 0 |
| 8 | Key | | **Y** | | | | | -1 | 0 |
| 9 | Door | | | | | | | -1 | 0 |
| 10 | Scroll | | **Y** | | | | | 1 | 0 |
| 11 | Passage | | | **Y** | | | | 0 | 0 |
| 12 | Duplicator | | | | | | **Y** | 2 | 0 |
| 13 | Bomb | | **Y** | | | | **Y** | 6 | 0 |
| 14 | Energizer | | | | | | | -1 | 0 |
| 15 | Star | (explicit) | | | | | **Y** | 1 | 0 |
| 16 | Clockwise | | | | | | **Y** | 3 | 0 |
| 17 | Counter | | | | | | **Y** | 2 | 0 |
| 18 | Bullet | **Y** | | | | | | 1 | 0 |
| 19 | Water | | | | **Y** | | | -1 | 0 |
| 20 | Forest | | | | | (explicit) | | -1 | 0 |
| 21 | Solid | | | | | | | -1 | 0 |
| 22 | Normal | | | | | | | -1 | 0 |
| 23 | Breakable | (explicit) | | | | | | -1 | 0 |
| 24 | Boulder | | **Y** | | | | | -1 | 0 |
| 25 | Slider (NS) | | | | | | | -1 | 0 |
| 26 | Slider (EW) | | | | | | | -1 | 0 |
| 27 | Fake | | | | **Y** | **Y** | | -1 | 0 |
| 28 | Invisible | | | | | | | -1 | 0 |
| 29 | Blink wall | | | | | | **Y** | 1 | 0 |
| 30 | Transporter | | | | | | **Y** | 2 | 0 |
| 31 | Line | | | | | | **Y** | -1 | 0 |
| 32 | Ricochet | | | | | | | -1 | 0 |
| 33 | (blink ray EW) | | | | | | | -1 | 0 |
| 34 | Bear | **Y** | **Y** | | | | | 3 | 1 |
| 35 | Ruffian | **Y** | **Y** | | | | | 1 | 2 |
| 36 | Object | | | | | | **Y** | 3 | 0 |
| 37 | Slime | (explicit) | | | | | | 3 | 0 |
| 38 | Shark | (explicit) | | | | | | 3 | 0 |
| 39 | Spinning gun | | | | | | **Y** | 2 | 0 |
| 40 | Pusher | | | | | | **Y** | 4 | 0 |
| 41 | Lion | **Y** | **Y** | | | | | 2 | 1 |
| 42 | Tiger | **Y** | **Y** | | | | | 2 | 2 |
| 43 | (blink ray NS) | | | | | | | -1 | 0 |
| 44 | Head | **Y** | | | | | | 2 | 1 |
| 45 | Segment | **Y** | | | | | | 2 | 3 |
| 46 | (unnamed) | | | | | | | -1 | 0 |
| 47–53 | (text) | | | | | | | -1 | 0 |

Notes (all from ELEMENTS.PAS unless stated):
- Sliders have `Pushable = false`. They are pushed by a special case in `ElementPushablePush`: `((Element = E_SLIDER_NS) and (deltaX = 0)) or ((Element = E_SLIDER_EW) and (deltaY = 0)) or ElementDefs[Element].Pushable`.
- Breakable is not Destructible. It is destroyed through explicit `E_BREAKABLE` checks: `BoardShoot` (GAME.PAS, point-blank shot), `ElementBulletTick` (a bullet hitting it), `ElementStarTick`, `ElementBearTick` (bears attack breakables), and bomb explosions (`DrawPlayerSurroundings`, §12).
- `ScoreValue` is added in three places:
  1. `ElementBulletTick` (ELEMENTS.PAS): whenever a bullet hits a tile it may attack, i.e. `(iElem = E_BREAKABLE) or (Destructible and ((iElem = E_PLAYER) or (P1 = 0)))` (P1 = 0 means a player-fired bullet), it does `Score := Score + ElementDefs[iElem].ScoreValue` before `BoardAttack`. **Shooting a Lion, Tiger, Bear, Ruffian, Head or Segment therefore scores its ScoreValue without any energizer.**
  2. `BoardAttack` (GAME.PAS), when the attacker is the player (stat 0) and the player is energized: the target's ScoreValue.
  3. `BoardAttack`, when the target tile is the player and the player is energized: `ElementDefs[Board.Tiles[Board.Stats[attackerStatId].X][...Y].Element].ScoreValue`. **(derived)** This is read *after* `DamageStat(attackerStatId)` has already removed that stat, so it looks at whichever stat shifted into that slot.
  The +10 for a Gem is hard-coded in `ElementGemTouch` and is not a ScoreValue.

---

## 5. Master table C — procedures

Procedure names are the identifiers in ELEMENTS.PAS. "default" means `ElementDefaultTick`, `ElementDefaultTouch` or `ElementDefaultDraw`.

| ID | Name | TickProc | TouchProc | DrawProc (used only if HasDrawProc) |
|---|---|---|---|---|
| 0 | Empty | default | default | — |
| 1 | (board edge) | default | `ElementBoardEdgeTouch` | — |
| 2 | (message timer) | `ElementMessageTimerTick` | default | — |
| 3 | Monitor | `ElementMonitorTick` | default | — |
| 4 | Player | `ElementPlayerTick` | default | — |
| 5 | Ammo | default | `ElementAmmoTouch` | — |
| 6 | Torch | default | `ElementTorchTouch` | — |
| 7 | Gem | default | `ElementGemTouch` | — |
| 8 | Key | default | `ElementKeyTouch` | — |
| 9 | Door | default | `ElementDoorTouch` | — |
| 10 | Scroll | `ElementScrollTick` | `ElementScrollTouch` | — |
| 11 | Passage | default | `ElementPassageTouch` | — |
| 12 | Duplicator | `ElementDuplicatorTick` | default | `ElementDuplicatorDraw` |
| 13 | Bomb | `ElementBombTick` | `ElementBombTouch` | `ElementBombDraw` |
| 14 | Energizer | default | `ElementEnergizerTouch` | — |
| 15 | Star | `ElementStarTick` | `ElementDamagingTouch` | `ElementStarDraw` |
| 16 | Clockwise | `ElementConveyorCWTick` | default | `ElementConveyorCWDraw` |
| 17 | Counter | `ElementConveyorCCWTick` | default | `ElementConveyorCCWDraw` |
| 18 | Bullet | `ElementBulletTick` | `ElementDamagingTouch` | — |
| 19 | Water | default | `ElementWaterTouch` | — |
| 20 | Forest | default | `ElementForestTouch` | — |
| 21 | Solid | default | default | — |
| 22 | Normal | default | default | — |
| 23 | Breakable | default | default | — |
| 24 | Boulder | default | `ElementPushableTouch` | — |
| 25 | Slider (NS) | default | `ElementPushableTouch` | — |
| 26 | Slider (EW) | default | `ElementPushableTouch` | — |
| 27 | Fake | default | `ElementFakeTouch` | — |
| 28 | Invisible | default | `ElementInvisibleTouch` | — |
| 29 | Blink wall | `ElementBlinkWallTick` | default | `ElementBlinkWallDraw` |
| 30 | Transporter | `ElementTransporterTick` | `ElementTransporterTouch` | `ElementTransporterDraw` |
| 31 | Line | default | default | `ElementLineDraw` |
| 32 | Ricochet | default | default | — |
| 33 | (blink ray EW) | default | default | — |
| 34 | Bear | `ElementBearTick` | `ElementDamagingTouch` | — |
| 35 | Ruffian | `ElementRuffianTick` | `ElementDamagingTouch` | — |
| 36 | Object | `ElementObjectTick` | `ElementObjectTouch` | `ElementObjectDraw` |
| 37 | Slime | `ElementSlimeTick` | `ElementSlimeTouch` | — |
| 38 | Shark | `ElementSharkTick` | default | — |
| 39 | Spinning gun | `ElementSpinningGunTick` | default | `ElementSpinningGunDraw` |
| 40 | Pusher | `ElementPusherTick` | default | `ElementPusherDraw` |
| 41 | Lion | `ElementLionTick` | `ElementDamagingTouch` | — |
| 42 | Tiger | `ElementTigerTick` | `ElementDamagingTouch` | — |
| 43 | (blink ray NS) | default | default | — |
| 44 | Head | `ElementCentipedeHeadTick` | `ElementDamagingTouch` | — |
| 45 | Segment | `ElementCentipedeSegmentTick` | `ElementDamagingTouch` | — |
| 46 | (unnamed) | default | default | — |
| 47–53 | (text) | default | default | — (special text path in `BoardDrawTile`) |

Notes: Shark, Spinning gun, Pusher and Player have no damaging touch (default). Tick behaviour is covered in other research documents. This document only uses it where it changes what is drawn (§12).

---

## 6. Master table D — built-in editor metadata

Category: 1 = Item (F1), 2 = Creature (F2), 3 = Terrain (F3), 0 = not in a menu. Blank = `''` (not editable in the built-in editor). Strings are exact, including the trailing `?` and the `;SF`/`;FS` slider suffix (§13.3).

| ID | Name | Cat | Key | CategoryName | Param1Name | Param2Name | ParamBulletTypeName | ParamBoardName | ParamDirName | ParamTextName |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | Empty | 0 | #0 | | | | | | | |
| 1 | — | 0 | #0 | | | | | | | |
| 2 | — | 0 | #0 | | | | | | | |
| 3 | Monitor | 0 | #0 | | | | | | | |
| 4 | Player | 1 | `Z` | `Items:` | | | | | | |
| 5 | Ammo | 1 | `A` | | | | | | | |
| 6 | Torch | 1 | `T` | | | | | | | |
| 7 | Gem | 1 | `G` | | | | | | | |
| 8 | Key | 1 | `K` | | | | | | | |
| 9 | Door | 1 | `D` | | | | | | | |
| 10 | Scroll | 1 | `S` | | | | | | | `Edit text of scroll` |
| 11 | Passage | 1 | `P` | | | | | `Room thru passage?` | | |
| 12 | Duplicator | 1 | `U` | | | `Duplication rate?;SF` | | | `Source direction?` | |
| 13 | Bomb | 1 | `B` | | | | | | | |
| 14 | Energizer | 1 | `E` | | | | | | | |
| 15 | Star | 0 | #0 | | | | | | | |
| 16 | Clockwise | 1 | `1` | `Conveyors:` | | | | | | |
| 17 | Counter | 1 | `2` | | | | | | | |
| 18 | Bullet | 0 | #0 | | | | | | | |
| 19 | Water | 3 | `W` | `Terrains:` | | | | | | |
| 20 | Forest | 3 | `F` | | | | | | | |
| 21 | Solid | 3 | `S` | `Walls:` | | | | | | |
| 22 | Normal | 3 | `N` | | | | | | | |
| 23 | Breakable | 3 | `B` | | | | | | | |
| 24 | Boulder | 3 | `O` | | | | | | | |
| 25 | Slider (NS) | 3 | `1` | | | | | | | |
| 26 | Slider (EW) | 3 | `2` | | | | | | | |
| 27 | Fake | 3 | `A` | | | | | | | |
| 28 | Invisible | 3 | `I` | | | | | | | |
| 29 | Blink wall | 3 | `L` | | `Starting time` | `Period` | | | `Wall direction` | |
| 30 | Transporter | 3 | `T` | | | | | | `Direction?` | |
| 31 | Line | 0 | #0 | | | | | | | |
| 32 | Ricochet | 3 | `R` | | | | | | | |
| 33 | — | 0 | #0 | | | | | | | |
| 34 | Bear | 2 | `B` | `Creatures:` | `Sensitivity?` | | | | | |
| 35 | Ruffian | 2 | `R` | | `Intelligence?` | `Resting time?` | | | | |
| 36 | Object | 2 | `O` | | `Character?` | | | | | `Edit Program` |
| 37 | Slime | 2 | `V` | | | `Movement speed?;FS` | | | | |
| 38 | Shark | 2 | `Y` | | `Intelligence?` | | | | | |
| 39 | Spinning gun | 2 | `G` | | `Intelligence?` | `Firing rate?` | `Firing type?` | | | |
| 40 | Pusher | 2 | `P` | | | | | | `Push direction?` | |
| 41 | Lion | 2 | `L` | `Beasts:` | `Intelligence?` | | | | | |
| 42 | Tiger | 2 | `T` | | `Intelligence?` | `Firing rate?` | `Firing type?` | | | |
| 43 | — | 0 | #0 | | | | | | | |
| 44 | Head | 2 | `H` | `Centipedes` *(no colon in source)* | `Intelligence?` | `Deviance?` | | | | |
| 45 | Segment | 2 | `S` | | | | | | | |
| 46–53 | — | 0 | #0 | | | | | | | |

Line (31) has no category. The built-in editor reaches it only as pattern #5 (§13.6).

### 6.1 F1/F2/F3 menu layout (EDITOR.PAS `EditorLoop`, `KEY_F1, KEY_F2, KEY_F3`)

The menu loops `iElem := 0 to MAX_ELEMENT` and lists every element whose `EditorCategory` matches the selected category, in **ascending ID order**, starting at screen row 3. When an element has a non-empty `CategoryName`, a blank line and then the header (column 65, attr `$1E`) are printed before it. Each row is: key box `' ' + EditorShortcut + ' '` at column 61 (attr alternates `$30`/`$70` by row parity: `((i mod 2) shl 6) + $30`), Name at column 65 (attr `$1F`), and the sample glyph at column 78 (§2.2). The editor then waits for one key and places every element in that category whose `EditorShortcut = UpCase(key)` (loop `iElem := 1 to MAX_ELEMENT`). No shortcut is repeated within a category.

| F1 Items | F2 Creatures | F3 Terrain |
|---|---|---|
| *Items:* Z Player, A Ammo, T Torch, G Gem, K Key, D Door, S Scroll, P Passage, U Duplicator, B Bomb, E Energizer; *Conveyors:* 1 Clockwise, 2 Counter | *Creatures:* B Bear, R Ruffian, O Object, V Slime, Y Shark, G Spinning gun, P Pusher; *Beasts:* L Lion, T Tiger; *Centipedes* H Head, S Segment | *Terrains:* W Water, F Forest; *Walls:* S Solid, N Normal, B Breakable, O Boulder, 1 Slider (NS), 2 Slider (EW), A Fake, I Invisible, L Blink wall, T Transporter, R Ricochet |

When editing a stat (`EditorEditStat`), the category header shown is the `CategoryName` of the highest-ID element ≤ this element that is in the same category and has a non-empty `CategoryName`.

---

## 7. Editor-time versus game-time definitions

ELEMENTS.PAS:

```pascal
procedure InitElementsEditor;
	begin
		InitElementDefs;
		ElementDefs[28].Character := #176;
		ElementDefs[28].Color := COLOR_CHOICE_ON_BLACK;
		ForceDarknessOff := true;
	end;

procedure InitElementsGame;
	begin
		InitElementDefs;
		ForceDarknessOff := false;
	end;
```

- In the built-in editor, **Invisible (28) is drawn as ░ (176)** in its tile colour. In the game it is drawn as a space in its tile colour.
- In the editor, `ForceDarknessOff = true`, so dark boards are drawn fully lit (§15).
- In the editor, `CurrentTick := 0` at the start of `EditorLoop` and it is never advanced there. All tick-animated DrawProcs therefore show their frame for tick 0 (§11.2).
- The game mutates `ElementDefs[E_PLAYER].Character` at runtime (☻ ↔ ☺ while energized; §12). `EditorLoop` ends with `InitElementsGame`, and the editor begins with `InitElementsEditor`, which resets it.

---

## 8. Which elements carry a stat

Rule used by both the built-in editor (`if ElementDefs[iElem].Cycle = -1 then <plain tile> else AddStat(...)`) and ZZT-OOP (`OopPlaceTile`: `if ElementDefs[tile.Element].Cycle >= 0 then AddStat(...)`): **an element gets a stat if and only if its default `Cycle ≥ 0`.**

| Stat elements (Cycle ≥ 0) | Cycle |
|---|---|
| 3 Monitor | 1 (runtime/title only; see below) |
| 4 Player | 1 (always stat 0) |
| 10 Scroll | 1 |
| 11 Passage | **0** (has a stat, never ticks: `GamePlayLoop` ticks only if `Cycle <> 0`) |
| 12 Duplicator | 2 (rewritten at runtime to `(9 - P2) * 3`; §12) |
| 13 Bomb | 6 |
| 15 Star | 1 |
| 16 Clockwise | 3 |
| 17 Counter | 2 |
| 18 Bullet | 1 |
| 29 Blink wall | 1 |
| 30 Transporter | 2 |
| 34 Bear | 3 |
| 35 Ruffian | 1 |
| 36 Object | 3 |
| 37 Slime | 3 |
| 38 Shark | 3 |
| 39 Spinning gun | 2 |
| 40 Pusher | 4 |
| 41 Lion | 2 |
| 42 Tiger | 2 |
| 44 Head | 2 |
| 45 Segment | 2 |

Special cases:
- **2 Message timer** has Cycle −1 but is created by `DisplayMessage` (GAME.PAS) as `AddStat(0, 0, E_MESSAGE_TIMER, 0, 1, StatTemplateDefault)`. That is a stat at board coordinate (0,0), on the edge, with Cycle 1 and `P2 = ticks div (TickTimeDuration + 1)`. It can therefore appear in saved games. It is never placed inside the board.
- **3 Monitor** is written to the stat-0 tile on the title screen by `GamePlayLoop` (`Board.Tiles[...].Element := GameStateElement`). The tile is reset to `E_PLAYER` when the loop ends and in `BoardChange`. **(derived)** Monitor tiles do not appear in boards ZZT writes.
- The following elements' Draw, Touch or Tick procedures read `Board.Stats[GetStatIdAt(x, y)]`, so **they require a stat**: Scroll (touch), Passage (touch reads `P3`), Duplicator (draw), Bomb (draw, touch), Transporter (draw, touch), Object (draw, touch), Pusher (draw). For a tile without a stat, see §14.

---

## 9. Board tile storage (short summary; the file layout is covered elsewhere)

- `TTile = record Element: byte; Color: byte; end;` (GAMEVARS.PAS). The board's tiles array is `array[0..61] of array[0..26] of TTile`. Column 0 and 61 and row 0 and 26 are board edges (`TileBoardEdge = (Element: E_BOARD_EDGE; Color: $00)`, GAME.PAS).
- In files, tiles 1..60 × 1..25 are run-length encoded, row by row (x fastest), as `TRleTile = (Count: byte; Tile: TTile)`, i.e. bytes `Count, Element, Color`. `BoardClose` (GAME.PAS) writes `Count` 1..255. **(derived)** `BoardOpen` reads a new run only when `rle.Count <= 0`; because `Count` is a byte, a run with `Count = 0` places its tile and then decrements to 255, so it is read as 256 tiles. An editor must never write `Count = 0`.
- `BoardOpen` only fills x = 1..60, y = 1..25. The edge ring (x = 0/61, y = 0/26) keeps the `TileBoardEdge` values written by `BoardCreate`.
- A new board (`BoardCreate`) is all Empty with colour `$00`, ringed by a border of Normal walls coloured `$0E` (`TileBorder`), with the player at (30, 12) coloured `$1F`.

---

## 10. The renderer: `BoardDrawTile` (GAME.PAS), exactly

```pascal
procedure BoardDrawTile(x, y: integer);
	var ch: byte;
	begin
		with Board.Tiles[x][y] do begin
			if not Board.Info.IsDark
				or (ElementDefs[Board.Tiles[x][y].Element].VisibleInDark)
				or ((World.Info.TorchTicks > 0)
					and ((Sqr(Board.Stats[0].X - x) + Sqr(Board.Stats[0].Y - y) * 2) < TORCH_DIST_SQR))
				or ForceDarknessOff then
			begin
				if Element = E_EMPTY then
					VideoWriteText(x - 1, y - 1, $0F, ' ')
				else if ElementDefs[Element].HasDrawProc then begin
					ElementDefs[Element].DrawProc(x, y, ch);
					VideoWriteText(x - 1, y - 1, Color, Chr(ch));
				end else if Element < E_TEXT_MIN then
					VideoWriteText(x - 1, y - 1, Color, ElementDefs[Element].Character)
				else begin
					if Element = E_TEXT_WHITE then
						VideoWriteText(x - 1, y - 1, $0F, Chr(Board.Tiles[x][y].Color))
					else if VideoMonochrome then
						VideoWriteText(x - 1, y - 1, ((Element - E_TEXT_MIN) + 1) * 16, Chr(Board.Tiles[x][y].Color))
					else
						VideoWriteText(x - 1, y - 1, (((Element - E_TEXT_MIN) + 1) * 16) + $F, Chr(Board.Tiles[x][y].Color));
				end
			end else begin
				VideoWriteText(x - 1, y - 1, $07, #176);   { darkness }
			end;
		end;
	end;
```

What this means for an editor's renderer:
1. **Darkness test first** (§15). If the tile is not lit, it is drawn as `#176` ░ with attribute `$07`, whatever the element.
2. **Empty is always drawn as a space with attribute `$0F`.** Its stored colour byte has no visual effect. The colour is still stored and saved, and ZZT-OOP `#put … empty` writes `$70` (Empty's def colour, §17).
3. **HasDrawProc elements:** glyph = DrawProc result, attribute = the tile colour **read after** the DrawProc runs. This matters for Star, whose DrawProc changes the colour (§11).
4. **Other elements < 47:** glyph = `ElementDefs[e].Character`, attribute = tile colour.
5. **Text elements ≥ 47:** glyph = the tile's colour byte; attribute fixed per element (§16).
6. Board edges (x = 0 or 61, y = 0 or 26) are never drawn; only x = 1..60 and y = 1..25 are drawn. An Element 1, 2, 3 or 46 placed *inside* the board by a file editor is drawn as `Character` = space in the tile's colour, so only the background colour shows **(derived)**.
7. Element IDs > 53 index past `ElementDefs` (no bounds check in the source). **UNVERIFIED** what is displayed; it may crash. An editor must never write them.

---

## 11. Every DrawProc, exactly

`CurrentTick` is a global integer. During play it is set to `Random(100)` when play starts or resumes (`GamePlayLoop`), then increments by 1 each game cycle and wraps from 421 back to 1: `CurrentTick := CurrentTick + 1; if CurrentTick > 420 then CurrentTick := 1`. In the built-in editor it is 0 and constant.

### 11.1 Line (31): `ElementLineDraw` — joins neighbouring lines

```pascal
v := 1; shift := 1;
for i := 0 to 3 do begin
	case Board.Tiles[x + NeighborDeltaX[i]][y + NeighborDeltaY[i]].Element of
		E_LINE, E_BOARD_EDGE: v := v + shift;
	end;
	shift := shift shl 1;
end;
ch := Ord(LineChars[v]);
```
`NeighborDeltaX = (0, 0, -1, 1)`, `NeighborDeltaY = (-1, 1, 0, 0)`, so bit 1 = North, 2 = South, 4 = West, 8 = East. `LineChars = #249#208#210#186#181#188#187#185#198#200#201#204#205#202#203#206` (GAME.PAS). **Only Line (31) and Board edge (1) neighbours count.** Walls, blink rays and other elements do not. Lines at the edge of the board therefore connect outward to the invisible edge.

| Mask (N=1,S=2,W=4,E=8) | Neighbours | Char | Glyph |
|---|---|---|---|
| 0 | none | 249 | ∙ |
| 1 | N | 208 | ╨ |
| 2 | S | 210 | ╥ |
| 3 | N S | 186 | ║ |
| 4 | W | 181 | ╡ |
| 5 | N W | 188 | ╝ |
| 6 | S W | 187 | ╗ |
| 7 | N S W | 185 | ╣ |
| 8 | E | 198 | ╞ |
| 9 | N E | 200 | ╚ |
| 10 | S E | 201 | ╔ |
| 11 | N S E | 204 | ╠ |
| 12 | W E | 205 | ═ |
| 13 | N W E | 202 | ╩ |
| 14 | S W E | 203 | ╦ |
| 15 | N S W E | 206 | ╬ |

Static, but it depends on the neighbours. The engine only recomputes a line when that tile is redrawn. The editor redraws a tile and its 4 neighbours whenever it modifies a tile (`EditorDrawTileAndNeighborsAt`). A modern editor should redraw the 4-neighbourhood of any changed tile.

### 11.2 Tick-animated DrawProcs (time-dependent; read `CurrentTick`)

| Element | Procedure | Formula | Frames (in order as CurrentTick rises) | Frame when CurrentTick = 0 (built-in editor) |
|---|---|---|---|---|
| 39 Spinning gun | `ElementSpinningGunDraw` | `case CurrentTick mod 8 of 0,1: 24; 2,3: 26; 4,5: 25; else 27` | ↑ ↑ → → ↓ ↓ ← ← (clockwise, 2 ticks per frame) | ↑ (24) |
| 16 Clockwise conveyor | `ElementConveyorCWDraw` | `case (CurrentTick div ElementDefs[E_CONVEYOR_CW].Cycle) mod 4 of 0: 179; 1: 47; 2: 196; else 92` (def Cycle = 3) | │ / ─ \ (3 ticks per frame) | │ (179) |
| 17 Counter conveyor | `ElementConveyorCCWDraw` | `case (CurrentTick div ElementDefs[E_CONVEYOR_CCW].Cycle) mod 4 of 3: 179; 2: 47; 1: 196; else 92` (def Cycle = 2) | \ ─ / │ (2 ticks per frame) | \ (92) |
| 30 Transporter | `ElementTransporterDraw` | `if StepX = 0 then TransporterNSChars[StepY*2 + 3 + (CurrentTick div Cycle) mod 4] else TransporterEWChars[StepX*2 + 3 + (CurrentTick div Cycle) mod 4]` (stat's own Cycle) | see the table below | first frame of each sequence |
| 15 Star | `ElementStarDraw` | `ch := StarAnimChars[(CurrentTick mod 4) + 1]`, then the colour changes (below) | │ / ─ \ | │ (179) |

Notes:
- Conveyors use the **element definition's** Cycle (3 / 2), not the stat's Cycle. Transporters use **the stat's** Cycle. **(derived)** A transporter stat with Cycle 0 makes the expression `CurrentTick div 0` a Turbo Pascal integer division by zero (normally runtime error 200). **UNVERIFIED** in the real engine. The editor should forbid transporter Cycle 0.
- In play, these tiles are only *redrawn* when something calls `BoardDrawTile` on them. Spinning gun, conveyors and transporters call `BoardDrawTile(X, Y)` at the start of their own tick, so the visible frame changes only on ticks where that stat runs (every `Cycle` ticks).

Transporter strings (ELEMENTS.PAS constants, 1-based): `TransporterNSChars = '^~^-v_v-'`, `TransporterEWChars = '(<(' + #179 + ')>)' + #179`.

| Stat Step | Table used | Indices | 4-frame sequence |
|---|---|---|---|
| StepX = 0, StepY = −1 (north) | NS | 1–4 | `^` `~` `^` `-` |
| StepX = 0, StepY = +1 (south) | NS | 5–8 | `v` `_` `v` `-` |
| StepX = 0, StepY = 0 | NS | 3–6 | `^` `-` `v` `_` **(derived)** |
| StepX = −1 (west) | EW | 1–4 | `(` `<` `(` `│` |
| StepX = +1 (east) | EW | 5–8 | `)` `>` `)` `│` |
| StepX or StepY outside −1..1 | — | out of range | reads memory past the string; **UNVERIFIED**, avoid |

Frame index = `(CurrentTick div Cycle) mod 4`. If StepX ≠ 0, the EW table is used even when StepY ≠ 0.

**Star colour side effect** (`ElementStarDraw`):
```pascal
ch := Ord(StarAnimChars[(CurrentTick mod 4) + 1]);   { StarAnimChars = #179'/'#196'\' }
Board.Tiles[x][y].Color := Board.Tiles[x][y].Color + 1;
if Board.Tiles[x][y].Color > 15 then Board.Tiles[x][y].Color := 9;
```
Each draw increments the stored colour byte and wraps to 9 above 15, so once it reaches `$09..$0F` a star cycles through `$09..$0F` on black. The increment is byte arithmetic with no range check **(derived)**:
- Starting colour `$0F..$FE` (anything with a background, or white) becomes `$09` on its first draw.
- Starting colour `$FF` wraps to `$00` (black on black, so 0 is not > 15) and then counts up `$01, $02, …`.
- Starting colours `$00..$08` count up through the dark colours (`$01..$08`) before entering `$09..$0F`.
Stars created by the engine (`BoardShoot`) start at `$0F`, so they go straight to `$09`. A preview renderer must **not** permanently change the document's colour when drawing. Stars cannot be placed from the built-in editor menus (Category 0) but can exist in files and saved games.

### 11.3 State-dependent DrawProcs (read the tile's stat; static in a file, animate in play)

| Element | Procedure | Rule | Glyphs |
|---|---|---|---|
| 13 Bomb | `ElementBombDraw` | `if P1 <= 1 then ch := 11 else ch := 48 + P1` | P1 0 or 1 → ♂ (11). P1 2..9 → `'2'`..`'9'` (the countdown digit). **(derived)** P1 ≥ 10 → `Chr((48 + P1) mod 256)`, e.g. 10 → `:`. A placed or inactive bomb has P1 = 0. Touching it sets P1 := 9, and each bomb tick then decrements it. |
| 12 Duplicator | `ElementDuplicatorDraw` | `case P1 of 1: 250; 2: 249; 3: 248; 4: 111; 5: 79; else 250` | 0 → `·`, 1 → `·`, 2 → `∙`, 3 → `°`, 4 → `o`, 5 → `O`, ≥ 6 → `·`. In play P1 counts 0→5 one step per duplicator tick, then resets to 0. |
| 36 Object | `ElementObjectDraw` | `ch := Board.Stats[GetStatIdAt(x, y)].P1` | Any of 0..255. P1 is the object's character (`#char` sets it only if 1..255). |
| 40 Pusher | `ElementPusherDraw` | `if StepX = 1 then 16 else if StepX = -1 then 17 else if StepY = -1 then 30 else 31` | east ► (16), west ◄ (17), north ▲ (30), otherwise ▼ (31). Stationary (0,0) also gives ▼ **(derived)**. |
| 29 Blink wall | `ElementBlinkWallDraw` | `ch := 206` | Always ╬ (static). The blinking effect comes from the wall's tick spawning and removing ray tiles (33 ═ / 43 ║) coloured like the wall (§12). |

### 11.4 Animated versus static summary

| Category | Elements |
|---|---|
| **Time-animated by DrawProc** (depends on `CurrentTick`) | 15 Star (glyph + colour), 16 Clockwise, 17 Counter, 30 Transporter, 39 Spinning gun |
| **Animated by tick procedures changing stored state** (static when loaded from a file) | 4 Player (energized flashing), 10 Scroll (colour cycling), 12 Duplicator (P1 frames), 13 Bomb (countdown), 29 Blink wall (rays appear and disappear), 36 Object (`#char`, movement), 2 Message timer (bottom-row message colour cycling), plus all moving creatures |
| **Neighbour-dependent, otherwise static** | 31 Line |
| **Hardware-animated** | Any tile whose colour byte has bit 7 set blinks (§14). This includes default Water `$F9`. |
| **Static** | Everything else |

---

## 12. Other visual effects done outside DrawProcs (for a playtest preview or an exact renderer)

| Effect | Source | Exact behaviour |
|---|---|---|
| Player normal look | `ElementPlayerTick` | If not energized and (tile colour ≠ `$1F` or `ElementDefs[E_PLAYER].Character ≠ #2`), it forces colour `$1F` and char #2 ☻ and redraws. **(derived)** Any other player colour stored in a file is overwritten on the player's first tick. |
| Player energized | `ElementPlayerTick` | Each player tick toggles `ElementDefs[E_PLAYER].Character` between #2 ☻ and #1 ☺. The colour is `$0F` if `CurrentTick` is odd, else `(((CurrentTick mod 7) + 1) * 16) + $0F` (white on colours 1..7). When the energizer runs out, the colour becomes `ElementDefs[E_PLAYER].Color` (`$1F`). |
| Player hurt | `DamageStat` (GAME.PAS) | Player tile colour := `$70 + (ElementDefs[E_PLAYER].Color mod $10)` = `$7F`, until the next player tick restores `$1F`. |
| Paused (after entering a board) | `GamePlayLoop` | The player position alternates between `ElementDefs[E_PLAYER].Color`/`Character` and a space with `$0F`, toggling when `SoundHasTimeElapsed(TickTimeCounter, 25)`. |
| Scroll colour cycling | `ElementScrollTick` | Each scroll tick (Cycle 1): `Color := Color + 1; if Color > $0F then Color := $09`, then redraw. Same byte-wrap behaviour as Star (§11.2): `$FF` → `$00`, and `$00..$08` count up through dark colours first **(derived)**. |
| Blink wall rays | `ElementBlinkWallTick` | Spawns Element 33 (═, when StepX ≠ 0) or 43 (║) tiles with the **wall's colour** along `StepX/StepY` until blocked. It removes them on the next phase. Timing uses P1 (start delay), P2 (period) and P3 (counter). |
| Bomb explosion | `DrawPlayerSurroundings(x, y, 1)` then `(x, y, 2)` | Phase 1 (when the bomb's P1 reaches 1), for every cell inside the torch-shaped ellipse (§15) around the bomb: if the element has a non-empty `ParamTextName` (Scroll or Object) and a stat with id > 0, it is sent `BOMBED`; if the element is Destructible or is a Star, it is damaged (`BoardDamageTile`, which hurts the player); then if the cell is Empty or Breakable it becomes Breakable with colour `$09 + Random(7)`. Phase 2 (P1 reaches 0, bomb stat removed) turns **every** Breakable in the ellipse into Empty, keeping the colour byte. So pre-existing breakable walls in range are destroyed. |
| Board message | `ElementMessageTimerTick` | Draws `' ' + Board.Info.Message + ' '` at screen row 24, column `(60 - Length(msg)) div 2`, with attribute `9 + (P2 mod 7)`. P2 counts down each tick, then the message is removed and the border redrawn. |
| Board transition | `TransitionDrawBoardChange` | Fills the board in random order (`TransitionTable`) with █ in `$05`, then redraws all tiles in random order. |
| Darkness | `BoardDrawTile` | ░ (176) with `$07`. See §15. |

---

## 13. What the built-in editor writes when placing each element

### 13.1 Mechanism (EDITOR.PAS `EditorLoop`, `KEY_F1..F3` branch)

1. **Player (`Z`):** `if EditorPrepareModifyTile(cursorX, cursorY) then MoveStat(0, cursorX, cursorY)`. This moves stat 0; no new stat is created.
2. **Cycle = −1 (no stat):** `EditorSetAndCopyTile(cursorX, cursorY, iElem, elemMenuColor)`. This sets `Element` and `Color` (colour per §2.1) and makes the tile the "copied" tile.
3. **Cycle ≥ 0 (stat):** `AddStat(cursorX, cursorY, iElem, elemMenuColor, ElementDefs[iElem].Cycle, StatTemplateDefault)`. Then, **only for the fields whose Param name is non-empty**:
   ```pascal
   if Length(ElementDefs[iElem].Param1Name) <> 0 then P1 := World.EditorStatSettings[iElem].P1;
   if Length(ElementDefs[iElem].Param2Name) <> 0 then P2 := World.EditorStatSettings[iElem].P2;
   if Length(ElementDefs[iElem].ParamDirName) <> 0 then begin
       StepX := World.EditorStatSettings[iElem].StepX; StepY := World.EditorStatSettings[iElem].StepY; end;
   if Length(ElementDefs[iElem].ParamBoardName) <> 0 then P3 := World.EditorStatSettings[iElem].P3;
   ```
   Then `EditorEditStat(Board.StatCount)` runs the prompts. If the user presses **Escape** in any prompt, `RemoveStat(Board.StatCount)` cancels the placement.
   - The editor refuses a new stat once `Board.StatCount >= MAX_STAT` (150) (`EditorPrepareModifyStatAtCursor`).
   - `ParamBulletTypeName` has no separate default. It is bit 7 of P2, which comes from the P2 setting.

`StatTemplateDefault` (GAME.PAS): `X: 0; Y: 0; StepX: 0; StepY: 0; Cycle: 0; P1: 0; P2: 0; P3: 0; Follower: -1; Leader: -1`. `AddStat` then sets `X, Y`, `Cycle := tcycle` (the def Cycle), `Under := Board.Tiles[tx][ty]` (the tile underneath, §13.5) and `DataPos := 0`. Data is nil and DataLen 0, since the template has no data.

`World.EditorStatSettings` is initialised by `InitEditorStatSettings` (ELEMENTS.PAS), which `WorldCreate` calls: **all elements P1 = 4, P2 = 4, P3 = 0, StepX = 0, StepY = −1; then Object P1 = 1 and Bear P1 = 8.** These settings live in memory only. They are **not** in the world file and are not reset by `WorldLoad`. When a prompt is confirmed, the value is written back (`if selected then World.EditorStatSettings[element].Px := …`), so the next placement of the same element reuses the last values.

### 13.2 Resulting fields for a first placement in a session

All other stat fields: Follower = −1, Leader = −1, DataPos = 0, no code. Colour per §2.1 (C = cursorColor `$09..$0F`).

| ID | Element | Colour written | Cycle | P1 | P2 | P3 | StepX, StepY | Prompts, in order |
|---|---|---|---|---|---|---|---|---|
| 4 | Player | unchanged (moves stat 0) | — | — | — | — | — | none |
| 5 | Ammo | `$03` | no stat | | | | | none |
| 6 | Torch | `$06` | no stat | | | | | none |
| 7 | Gem | C | no stat | | | | | none |
| 8 | Key | C | no stat | | | | | none |
| 9 | Door | white on (C−8): `$1F..$7F` | no stat | | | | | none |
| 10 | Scroll | `$0F` | 1 | 0 | 0 | 0 | 0, 0 | text editor "Edit text of scroll" |
| 11 | Passage | white on (C−8) | 0 | 0 | 0 | `EditorStatSettings[11].P3` (initially 0) | 0, 0 | board picker "Room thru passage?". Picking board 0 ("None"/title) counts as Escape and the passage is removed. Picking past the last board appends a new board. |
| 12 | Duplicator | `$0F` | 2 | 0 | 4 | 0 | 0, −1 (north) | "Duplication rate?" slider (S…F), then "Source direction?" |
| 13 | Bomb | C | 6 | 0 | 0 | 0 | 0, 0 | none |
| 14 | Energizer | `$05` | no stat | | | | | none |
| 16 | Clockwise | C | 3 | 0 | 0 | 0 | 0, 0 | none |
| 17 | Counter | C | 2 | 0 | 0 | 0 | 0, 0 | none |
| 34 | Bear | `$06` | 3 | 8 | 0 | 0 | 0, 0 | "Sensitivity?" |
| 35 | Ruffian | `$0D` | 1 | 4 | 4 | 0 | 0, 0 | "Intelligence?", "Resting time?" |
| 36 | Object | C | 3 | 1 (☺) | 0 | 0 | 0, 0 | "Character?" (character picker), then the "Edit Program" text editor |
| 37 | Slime | C | 3 | 0 | 4 | 0 | 0, 0 | "Movement speed?" slider (F…S) |
| 38 | Shark | `$07` | 3 | 4 | 0 | 0 | 0, 0 | "Intelligence?" |
| 39 | Spinning gun | C | 2 | 4 | 4 (bit 7 = 0 → Bullets) | 0 | 0, 0 | "Intelligence?", "Firing rate?", "Firing type?" (Bullets / Stars) |
| 40 | Pusher | C | 4 | 0 | 0 | 0 | 0, −1 (north) | "Push direction?" |
| 41 | Lion | `$0C` | 2 | 4 | 0 | 0 | 0, 0 | "Intelligence?" |
| 42 | Tiger | `$0B` | 2 | 4 | 4 (Bullets) | 0 | 0, 0 | "Intelligence?", "Firing rate?", "Firing type?" |
| 44 | Head | C | 2 | 4 | 4 | 0 | 0, 0 | "Intelligence?", "Deviance?" |
| 45 | Segment | C | 2 | 0 | 0 | 0 | 0, 0 | none |
| 19 | Water | `$F9` | no stat | | | | | none |
| 20 | Forest | `$20` | no stat | | | | | none |
| 21 | Solid | C | no stat | | | | | none |
| 22 | Normal | C | no stat | | | | | none |
| 23 | Breakable | C | no stat | | | | | none |
| 24 | Boulder | C | no stat | | | | | none |
| 25 | Slider (NS) | C | no stat | | | | | none |
| 26 | Slider (EW) | C | no stat | | | | | none |
| 27 | Fake | C | no stat | | | | | none |
| 28 | Invisible | C | no stat | | | | | none |
| 29 | Blink wall | C | 1 | 4 | 4 | 0 | 0, −1 (north) | "Starting time", "Period", "Wall direction" |
| 30 | Transporter | C | 2 | 0 | 0 | 0 | 0, −1 (north) | "Direction?" |
| 32 | Ricochet | `$0A` | no stat | | | | | none |

Prompt order in `EditorEditStatSettings`: Param1 (slider, or the character picker if ParamTextName is non-empty), then ParamText (text editor), Param2 (slider), ParamBulletType (choice), ParamDir (direction), ParamBoard (board picker). Each prompt runs only if the previous one was not escaped. `EditorEditStat` calls it twice: once with `selected = false` to display the current values, then with `selected = true` to edit interactively.

The built-in editor never prompts for the stat's Cycle, Follower, Leader, Under or P3 (except Passage). A stat placed **from the F1/F2/F3 menu** always gets the def Cycle. A stat placed **from the copied slot** (pattern 6, after `Enter` on a stat) is `AddStat(x, y, copiedTile.Element, copiedTile.Color, copiedStat.Cycle, copiedStat)` (EDITOR.PAS `EditorPlaceTile`): it keeps the copied stat's Cycle, P1–P3, StepX/StepY, Follower, Leader and a fresh copy of its code (`AddStat` copies `template.Data`), so a non-default Cycle in a loaded file propagates through copy/paste.

### 13.3 Prompt value encodings (GAME.PAS)

- **Slider** (`SidebarPromptSlider`): stores **0..8**, displayed as positions 1..9 on a ruler `startChar + '....:....' + endChar`. Keys `'1'..'9'` set `value := Ord(key) - 49` (so `'1'` → 0, `'9'` → 8). Left and right move within 0..8. If the prompt string's third-last character is `';'`, the last two characters are the ruler end labels and are removed from the displayed prompt (`;SF` gives `S....:....F`, `;FS` gives `F....:....S`). Otherwise the labels are `1` and `9`. The ▼ (`#31`) marker is drawn at column `x + value + 1` on the row above the ruler (ruler on row `y + 2`, marker on `y + 1`). So the default 4 sits in the middle, over the `:` (the 5th position, selected with key `'5'`).
- **Param2 with bullet type** (Spinning gun, Tiger): the slider edits `P2 mod $80` and stores `P2 := (P2 and $80) + promptByte`. The choice "Firing type?" with options `'Bullets Stars'` stores `P2 := (P2 mod $80) + (choice * $80)`. So bit 7 of P2 is 0 for bullets and 1 for stars, and bits 0–6 are the rate 0..8.
- **Character picker** (`SidebarPromptCharacter`): any byte 0..255, scrolled with left/right. Tab adds 9. The value wraps mod 256. For Object: `if P1 = 0 then P1 := World.EditorStatSettings[element].P1` before prompting.
- **Direction** (`SidebarPromptDirection`): a 4-way choice ↑ ↓ ← → mapped through `NeighborDeltaX/Y` to (0,−1), (0,1), (−1,0), (1,0). The initial choice is north if StepY = −1, south if StepY = 1, west if StepX = −1, otherwise east.

### 13.4 Duplicator cycle at runtime

`ElementDuplicatorTick` ends with `Cycle := (9 - P2) * 3`. The stored Cycle 2 is therefore replaced on the first tick: P2 0..8 gives Cycle 27..3. The editor need not write anything special, but a preview should know this.

### 13.5 Placing onto existing tiles (`BoardPrepareTileForPlacement`, `AddStat`, GAME.PAS)

- `BoardPrepareTileForPlacement(x, y)`: if a non-player stat is there, it is removed (`RemoveStat` restores that stat's Under tile). If there is no stat and the element is **not** PlaceableOnTop, `Element := E_EMPTY` and **the Color byte is left unchanged**. If stat 0 (the player) is there, it returns false and nothing is placed.
- `AddStat` colour merge: `if ElementDefs[Board.Tiles[tx][ty].Element].PlaceableOnTop then Color := (color and $0F) + (Board.Tiles[tx][ty].Color and $70) else Color := color`. A stat placed on **Water or Fake** therefore keeps that tile's background colour (bits 4–6; **the blink bit 7 is dropped**), and `Under` records the water or fake tile. Otherwise `Under` is an Empty tile carrying the previous colour byte.
- Plain (statless) placement overwrites Element and Color entirely.

### 13.6 Patterns, colour cycling, copy, erase, text entry

- `EditorPatternCount = 5`; `EditorPatterns = [E_SOLID, E_NORMAL, E_BREAKABLE, E_EMPTY, E_LINE]` (ELEMENTS.PAS `InitElementDefs`). `P` cycles `cursorPattern` 1..6, where 6 is the "copied tile/stat" slot. Pattern placement: `Element := EditorPatterns[cursorPattern]; Color := cursorColor`. The sidebar shows the pattern glyphs █ ▓ ▒ (space) ╬ in `$0F`. The copied slot is drawn with its DrawProc or Character in its colour.
- `Enter` on a stat tile opens `EditorEditStat` (re-prompt) and copies the stat. On a plain tile, it copies the tile.
- `Space` (or Shift+arrow) runs `EditorPlaceTile` (the current pattern, or the copied tile/stat when `cursorPattern` = 6) if the tile is Empty, if the cursor is moving, or if the tile is PlaceableOnTop and a copied stat is selected (stat placed on top). Otherwise it erases the tile: `EditorPrepareModifyTile` (removes any non-player stat), then `Element := 0` with the colour byte unchanged.
- **F4 text entry:** for keys `#32..#127`: `Element := (cursorColor - 9) + E_TEXT_MIN; Color := Ord(key)`, then the cursor moves right. Text colour therefore follows the editor colour: Blue → 47, Green → 48, Cyan → 49, Red → 50, Purple → 51, Yellow → 52, White → 53.
- In the built-in editor, the cursor is `#197` ┼ in `$0F`, blinking.

---

## 14. Tile colour byte and how ZZT displays it

### 14.1 Layout

The colour byte is written to the text-mode attribute byte **unchanged** for all non-text elements. `VideoWriteTextCO80` (VIDEO.PAS) loads `color` into BH and the character into BL, and stores the word BX into video memory at `$B800` (colour) or `$B000` (mono adapter).

| Bits | Meaning (standard CGA/EGA/VGA text attribute) |
|---|---|
| 0–3 | Foreground colour 0–15 |
| 4–6 | Background colour 0–7 |
| 7 | **Blink** (in ZZT 3.2's video setup, see below) |

`Color mod $10` = foreground, `(Color shr 4) and 7` = background, `Color and $80` = blink.

### 14.2 The high bit

- VIDEO.PAS never issues the BIOS call that turns blink off. Its only explicit INT 10h calls are AX=`$1201`/BL=`$30` (scan-line select, in `VideoInstall` and `VideoUninstall`) and AH=`$01` (cursor shape). Mode sets go through Turbo Pascal's `Crt.TextMode`. The only video-port write is the border colour to `$3D9` (`VideoSetBorderColor`; `ZZT.PAS` also writes 0 there on exit). A grep of all of `SRC/*.PAS` finds no other video BIOS call or port write. ZZT 3.2 therefore runs in the adapter's mode-set default, where **bit 7 means "blink"**, not "bright background". In that mode the background can only be colours 0–7. Bit 7 makes the cell's foreground blink: it alternates between the glyph drawn in the foreground colour and the cell showing only the background (Wikipedia, Color Graphics Adapter: "the fourth bit of the background color does not set intensity, but sets the blink attribute"; it can be turned off "by setting a hardware register", which ZZT does not do).
- Secondary confirmation: the Wiki of ZZT Water article describes the default `$F9` as "blinking blue on light gray" (https://wiki.zzt.org/wiki/Water). The same article says default-colour sharks on default water appear as solid blocks "unless blinking is turned off". By the source, a shark's colour on water is `($07 and $0F) + ($F9 and $70)` = `$77` (`AddStat`/`MoveStat` drop bit 7), grey on grey, which is a solid block **whether or not** blink is enabled. See §20.
- **Renderer rule for fidelity:** background = `(c shr 4) and 7`. If `c and $80` is set, blink the foreground (show the glyph, then show the background only). Offer an optional "high-intensity background" view (background = `c shr 4`, 0–15) for authors used to KevEdit-style displays, but keep blink as the default.
- The real hardware blink rate is **UNVERIFIED** (commonly cited as toggling every 16 video frames). Use Zeta's default **0.534 s full blink cycle** (glyph shown about 0.267 s, hidden about 0.267 s; `render.blink_cycle_duration`, see 05-ecosystem-and-playtest.md B.4.1 and C.3), so that the editor preview matches the playtest emulator. (This replaces an earlier placeholder of "about 2 toggles per second", which disagreed with 05.)

### 14.3 Engine-side colour handling that affects what you see

- **Moving a stat** (`MoveStat`, GAME.PAS): when a non-player stat moves onto Empty, its new colour is `own and $0F` (black background). Onto any other tile (for example water or fake it is standing over) it becomes `(own and $0F) + (dest and $70)`: it keeps the destination's background and drops blink. The player keeps its full colour byte.
- **Text elements** ignore the colour byte as a colour (§16).
- **Empty** always displays as `$0F` space; **darkness** as `$07` ░.

### 14.4 Monochrome mode (`VideoWriteTextBW80` / `BW40`, VIDEO.PAS)

Chosen when the user picks M)onochrome at startup or runs in mode 7. Each attribute is reduced to:
```pascal
if (color and $08) = $08 then begin
	if (color and $F0) = 0 then color := $0F else color := $7F;
end else begin
	if (color and $07) <> 0 then color := $07 else color := $70;
end;
```
In monochrome, text elements 47–52 are drawn with attribute `((e - 47) + 1) * 16` (`$10..$60`, black foreground), which this mapping turns into `$70` (inverse). Element 53 uses `$0F`.

### 14.5 Display mode

- `VideoInstall` (VIDEO.PAS) calls INT 10h with AX = `$1201`, BL = `$30` (select **350** scan lines for text modes at the next mode set), then `TextMode(CO80)`. Ralf Brown's Interrupt List confirms AL=01h = 350 lines for BL=30h, and titles the function "ALTERNATE FUNCTION SELECT (**VGA**) - SELECT VERTICAL RESOLUTION": it is a **VGA BIOS function**. On a plain EGA or CGA BIOS the call is not defined and the text resolution is whatever the adapter/monitor default is (Wikipedia, Enhanced Graphics Adapter: EGA with an Enhanced Color Display uses 640×350 with an 8×14 cell). On VGA, the call gives 350-line text with a 14-scan-line cell; whether the cell is 8 or 9 pixels wide is **UNVERIFIED**. Render 8×14 (640×350) as the reference look.
- `ZZT.PAS` calls `VideoInstall(80, Blue)` (`Blue` = 1, Crt unit). `VideoInstall` does `TextBackground(Blue)` before and after `TextMode`, then `ClrScr`, so the whole screen is first cleared with a blue background **(derived)**; the board area is then overwritten by tile drawing. It then writes 1 to port `$3D9` (`VideoSetBorderColor`). Port `$3D9` is the **CGA** colour-select register, where it sets the border colour. Whether EGA/VGA hardware shows a blue border from this write is **UNVERIFIED** (those adapters set the overscan colour through the Attribute Controller, not `$3D9`).
- The screen is 80×25. The board occupies columns 0–59 and rows 0–24. The sidebar occupies columns 60–79 (blue background, `SidebarClearLine` writes `$11`).

---

## 15. Dark boards

**Lighting test** (`BoardDrawTile`): a tile is drawn normally if **any** of these is true. Otherwise it is drawn as `#176` ░ with attribute `$07` (light grey on black).
1. `not Board.Info.IsDark`
2. `ElementDefs[element].VisibleInDark`: **only Player (4), Torch (6) and Passage (11)**
3. `World.Info.TorchTicks > 0` and `(px − x)² + 2·(py − y)² < TORCH_DIST_SQR` (= 50), where (px, py) = `Board.Stats[0]`
4. `ForceDarknessOff`: true in the built-in editor (`InitElementsEditor`), so the editor shows dark boards fully

Unlit Empty tiles also show as ░ `$07`.

**Torch shape** (`TORCH_DIST_SQR = 50`, from GAMEVARS.PAS). This is the derived set of offsets (dx, dy) with dx² + 2dy² < 50, 107 cells including the player (`@`):

```
dy=-4  .....#########.....   dx -4..+4
dy=-3  ....###########....   dx -5..+5
dy=-2  ...#############...   dx -6..+6
dy=-1  ...#############...   dx -6..+6
dy= 0  ..#######@#######..   dx -7..+7
dy=+1  ...#############...   dx -6..+6
dy=+2  ...#############...   dx -6..+6
dy=+3  ....###########....   dx -5..+5
dy=+4  .....#########.....   dx -4..+4
```
(The columns shown span dx −9..+9. No cell at |dy| ≥ 5 is lit.)

Other constants (GAMEVARS.PAS): `TORCH_DURATION = 200` ticks, `TORCH_DX = 8`, `TORCH_DY = 5`. The DX/DY values only bound the redraw rectangles. `DrawPlayerSurroundings` redraws x ± 9 and y ± 6 (clipped to the board). `MoveStat` redraws x ± 11 and y ± 8, but only cells whose lit state changed when the player steps one tile. The lit *shape* is the ellipse above. A bomb explosion uses the same ellipse centred on the bomb (`DrawPlayerSurroundings` with `bombPhase > 0`).

Editor implication: offer a "preview darkness" toggle that applies rules 1–3. For example, show a torch ellipse around the player's start position, or render everything except Player, Torch and Passage as ░ `$07`.

---

## 16. Text elements (IDs 47–53)

- **Storage:** the tile's `Element` (47..53) selects the colour. The tile's `Color` byte **is the character code** (0..255) (`BoardDrawTile`: `Chr(Board.Tiles[x][y].Color)`). The built-in editor's F4 mode only writes codes 32..127 (`InputKeyPressed >= #32 and < #128`), but the engine draws any byte.
- **Attribute drawn (colour display):** `((e - 47) + 1) * 16 + $0F` for 47..52, i.e. **white text on that background**. Element 53 is special-cased to `$0F` (**white on black**).

| ID | Constant | Editor colour that creates it (§13.6) | Attribute (colour) | Look | Attribute (monochrome, before BW mapping) |
|---|---|---|---|---|---|
| 47 | `E_TEXT_BLUE` | Blue `$09` | `$1F` | white on blue | `$10` |
| 48 | `E_TEXT_GREEN` | Green `$0A` | `$2F` | white on green | `$20` |
| 49 | `E_TEXT_CYAN` | Cyan `$0B` | `$3F` | white on cyan | `$30` |
| 50 | `E_TEXT_RED` | Red `$0C` | `$4F` | white on red | `$40` |
| 51 | `E_TEXT_PURPLE` | Purple `$0D` | `$5F` | white on magenta | `$50` |
| 52 | `E_TEXT_YELLOW` | Yellow `$0E` | `$6F` | white on brown (colour 6) | `$60` |
| 53 | `E_TEXT_WHITE` | White `$0F` | `$0F` | white on black | `$0F` |

- Text tiles are not walkable, pushable or destructible, have no stat, and use the default Touch (they block movement silently). Their `Name` is empty, so ZZT-OOP cannot name them (§17).
- The darkness test applies: text is not VisibleInDark.
- The wiki labels 52 "Text (Brown)" and 53 "Text (Black)" by background colour (https://wiki.zzt.org/wiki/ZZT_file_format), while the source constants are `E_TEXT_YELLOW` and `E_TEXT_WHITE`, named after the editor colour that creates them. Both describe the same rendering. This is a naming difference only.

---

## 17. Colour names and ZZT-OOP

### 17.1 Names

`ColorNames: array[1..7] of string[8] = ('Blue', 'Green', 'Cyan', 'Red', 'Purple', 'Yellow', 'White')` (GAME.PAS). Uses:
- **ZZT-OOP colours** (`OopParseTile`, OOP.PAS): the word `ColorNames[i]` (uppercased by `OopStringToWord`) sets `tile.Color := i + $08`, so BLUE = 9, GREEN = 10, CYAN = 11, RED = 12, PURPLE = 13, YELLOW = 14, WHITE = 15. These are the only colour words. There are no words for dark colours or backgrounds.
- **Keys:** `key := Color mod 8` (`ElementKeyTouch`) → "You now have the <ColorNames[key]> key." or, if already owned, "You already have a <name> key!". A key whose foreground is 0 or 8 gives key index 0, outside both `World.Info.Keys[1..7]` and `ColorNames[1..7]` (no range checking: the units never enable `{$R+}` and `BUILD.BAT` passes no `/$R+`). **(derived from the `TWorldInfo` layout in GAMEVARS.PAS: `Ammo: integer; Gems: integer; Keys: array[1..7] of boolean`)** `Keys[0]` is the high byte of `World.Info.Gems`. So a black key is "already owned" when Gems ≥ 256; otherwise picking it up writes 1 into that byte, i.e. Gems becomes `(Gems mod 256) + 256`. The Wiki of ZZT "Key" page confirms the observable result: black/dark-grey keys add 256 gems, fail if you already have 256 or more gems, and print a garbled colour name (https://wiki.zzt.org/wiki/Key). The exact garbled text (`ColorNames[0]`, the bytes before the `ColorNames` typed constant) is **UNVERIFIED** in the engine, but can be derived: in GAME.PAS the typed constant declared immediately before `ColorNames: array[1..7] of string[8]` is `ProgressAnimStrings: array[0..7] of string[5] = (…, '....-', '....\')` (6 bytes per entry). Assuming Turbo Pascal stores typed constants contiguously in declaration order (no padding is needed: the preceding constants total 8 + 48 bytes), the 9 bytes of `ColorNames[0]` are the last 3 bytes of `'....-'` and all 6 bytes of `'....\'`. Its length byte is therefore `'.'` = 46, and its first characters are `.-`, `#5`, `....\`, followed by the bytes of `ColorNames[1..]` (length bytes included). The 46-character name makes the message `'You now have the ' + name + ' key.'` 68 characters long, which `DisplayMessage` cuts to 58 when it stores it in `Board.Info.Message` (`string[58]`), so the trailing " key." is lost. **(derived; the typed-constant layout is UNVERIFIED)**. The editor should warn about these keys.
- **Doors:** `key := (Color div 16) mod 8` (`ElementDoorTouch`, the background colour) → "The <name> door is now open." / "The <name> door is locked!". **(derived)** A door with background 0 (or 8, i.e. blink + black) uses `Keys[0]` too: it opens when Gems ≥ 256 and then clears that byte (Gems becomes `Gems mod 256`). Not confirmed by the wiki page; **UNVERIFIED** in the real engine.
- **Editor sidebar:** `ColorNames[cursorColor - 8]`.
- **Game sidebar key display:** owned key i is drawn as ♀ with attribute `$18 + i` (colours 9..15 on blue).

Note that index 6 is called "Yellow" and 7 "White", although dark colours 6 and 7 display as brown and light grey (§18). Doors with a brown or light-grey background are called "Yellow door" and "White door".

### 17.2 Kind names (the `Name` field as a ZZT-OOP word)

`OopParseTile` compares the parsed word with `OopStringToWord(ElementDefs[i].Name)` for i = 0..53. `OopStringToWord` keeps A–Z and 0–9, uppercases a–z, and **drops every other character** (spaces, parentheses).

| ID | OOP kind word | ID | OOP kind word | ID | OOP kind word |
|---|---|---|---|---|---|
| 0 | `EMPTY` | 16 | `CLOCKWISE` | 31 | `LINE` |
| 3 | `MONITOR` | 17 | `COUNTER` | 32 | `RICOCHET` |
| 4 | `PLAYER` | 18 | `BULLET` | 34 | `BEAR` |
| 5 | `AMMO` | 19 | `WATER` | 35 | `RUFFIAN` |
| 6 | `TORCH` | 20 | `FOREST` | 36 | `OBJECT` |
| 7 | `GEM` | 21 | `SOLID` | 37 | `SLIME` |
| 8 | `KEY` | 22 | `NORMAL` | 38 | `SHARK` |
| 9 | `DOOR` | 23 | `BREAKABLE` | 39 | `SPINNINGGUN` |
| 10 | `SCROLL` | 24 | `BOULDER` | 40 | `PUSHER` |
| 11 | `PASSAGE` | 25 | `SLIDERNS` | 41 | `LION` |
| 12 | `DUPLICATOR` | 26 | `SLIDEREW` | 42 | `TIGER` |
| 13 | `BOMB` | 27 | `FAKE` | 44 | `HEAD` |
| 14 | `ENERGIZER` | 28 | `INVISIBLE` | 45 | `SEGMENT` |
| 15 | `STAR` | 29 | `BLINKWALL` | | |
| | | 30 | `TRANSPORTER` | | |

Elements 1, 2, 33, 43, 46 and 47–53 have an empty Name and cannot be named. **(derived)** If the parsed word is empty (for example the kind position holds something starting with a digit, since `OopReadWord` returns `''` for words starting with 0–9), the first empty-named element, **1 (board edge)**, matches.

### 17.3 How colours combine with kinds (OOP.PAS)

`GetColorForTileMatch` is used by `#if any`/`#change`-style searches (`FindTileOnBoard`). A colour given in the search must equal:
```pascal
if ElementDefs[tile.Element].Color < COLOR_SPECIAL_MIN then  ElementDefs[tile.Element].Color and $07
else if ElementDefs[tile.Element].Color = COLOR_WHITE_ON_CHOICE then ((tile.Color shr 4) and $0F) + 8
else tile.Color and $0F
```
**(derived)**
- Fixed-colour elements return 0..7, which can never equal 9..15. A colour-qualified search for Empty, Monitor, Player, Ammo, Torch, Scroll, Duplicator, Energizer, Star, Bullet, Forest, Ricochet, Bear, Ruffian, Shark, Lion or Tiger never matches (all 17 elements whose def colour is < `$F0`; Player's `$1F` is one of them).
- Door and Passage match on `((tile.Color shr 4) and $0F) + 8`, i.e. bits 4–7 of the colour byte **including the blink bit**, plus 8. A non-blinking door with background 1..7 gives 9..15. A door with bit 7 set gives 16..23 and can never match a colour word **(derived)**.
- Everything else, including Water `$F9`, matches on the foreground colour.

`OopPlaceTile` (`#put`, `#change`, `#become`, `#die`):
```pascal
color := tile.Color;
if ElementDefs[tile.Element].Color < COLOR_SPECIAL_MIN then color := ElementDefs[tile.Element].Color
else begin
	if color = 0 then color := Board.Tiles[x][y].Color;
	if color = 0 then color := $0F;
	if ElementDefs[tile.Element].Color = COLOR_WHITE_ON_CHOICE then color := ((color - 8) * $10) + $0F;
end;
```
The rest of `OopPlaceTile`: it does nothing at all if the target tile is the Player. If the target already holds the same element, only its colour byte is changed (no stat is added, removed or reset). Otherwise it calls `BoardDamageTile` on the target, then either `AddStat(x, y, element, color, def Cycle, StatTemplateDefault)` (def Cycle ≥ 0) or writes Element and Color directly. `color` is a byte, so `((color - 8) * $10) + $0F` wraps mod 256 **(derived)**: e.g. a door placed with no colour onto a tile coloured `$1F` gets `$7F`.

`#put` (OOP.PAS) first requires a non-idle direction, then only places if `X+dx` is in 1..60 and `Y+dy` is in **1..24** (`(Y + deltaY) < BOARD_HEIGHT`), so an object can never `#put` onto row 25 **(derived)**. Before placing it pushes a non-walkable target (`ElementPushablePush`).

So a fixed-colour element always gets its def colour (`#put n empty` writes `$70`; `#die` uses a replacement tile of Empty `$0F`, but `OopPlaceTile` replaces that with Empty's def colour, so it leaves Empty `$70`). A "choice" element with no colour given takes the destination tile's existing colour byte, or `$0F` if that is 0. **Water placed by OOP is therefore never `$F9`.** The Wiki of ZZT Water article agrees: "Water does not assume either color when placed programmatically because its default color value of 0xF9 is greater than 0xF0". `#change` additionally sets the target colour to the def colour when none is given and the def colour is < `$F0`.

---

## 18. The 16 colours (RGB for rendering)

ZZT itself contains no RGB values; the colours come from the display hardware. Default EGA/VGA text palette (Wikipedia, Color Graphics Adapter and Enhanced Graphics Adapter, "Default EGA 16-color palette, matching CGA colors"):

| Index | Standard name | RGB hex | EGA 64-colour palette entry | ZZT `ColorNames` (OOP word for 9–15; key/door name for 1–7) |
|---|---|---|---|---|
| 0 | Black | `#000000` | 0 | — |
| 1 | Blue | `#0000AA` | 1 | Blue (keys/doors) |
| 2 | Green | `#00AA00` | 2 | Green (keys/doors) |
| 3 | Cyan | `#00AAAA` | 3 | Cyan (keys/doors) |
| 4 | Red | `#AA0000` | 4 | Red (keys/doors) |
| 5 | Magenta | `#AA00AA` | 5 | Purple (keys/doors) |
| 6 | Brown | `#AA5500` | 20 | Yellow (keys/doors) |
| 7 | Light grey | `#AAAAAA` | 7 | White (keys/doors) |
| 8 | Dark grey | `#555555` | 56 | — |
| 9 | Light blue | `#5555FF` | 57 | `BLUE` |
| 10 | Light green | `#55FF55` | 58 | `GREEN` |
| 11 | Light cyan | `#55FFFF` | 59 | `CYAN` |
| 12 | Light red | `#FF5555` | 60 | `RED` |
| 13 | Light magenta | `#FF55FF` | 61 | `PURPLE` |
| 14 | Yellow | `#FFFF55` | 62 | `YELLOW` |
| 15 | White | `#FFFFFF` | 63 | `WHITE` |

Colour 6 is brown (`#AA5500`), not dark yellow. CGA monitors reduce its green component, and EGA's default palette maps index 6 to EGA colour 20 (Wikipedia, Color Graphics Adapter / Enhanced Graphics Adapter).

---

## 19. Stat-dependent draw procedures on tiles without a stat (edge case)

**(derived, UNVERIFIED in practice)** `GetStatIdAt` returns −1 when no stat is at (x, y). Bomb, Duplicator, Object, Pusher and Transporter draw procedures then read `Board.Stats[-1]` with no range check (the units do not enable `{$R+}`). That reads the 33 bytes before `Stats[0]` in the `TBoard` record: the last 31 bytes of `Tiles` (the board-edge column x = 61, y = 11..26, normally `Element 1, Color 0`), then `StatCount`. By that layout, Stats[−1] would read as X = 0, Y = 1, StepX = StepY = Cycle = 256, P1 = 0, P2 = 1, P3 = 0. The draw would then be: Bomb ♂ (11), Duplicator · (250), Object `Chr(0)`, Pusher ▼ (31), Transporter an out-of-range string index (garbage). Touching a stat-less Passage, Scroll, Bomb, Object or Transporter likewise acts on `Stats[-1]`.

**Recommendation:** the editor must never write these elements without a stat. When importing a file that has them, flag the tiles and show a placeholder rather than trying to imitate garbage.

---

## 20. Disagreements and open items

| Item | Reconstruction source | Secondary source | Resolution |
|---|---|---|---|
| Names of 1, 2, 33, 43, 46, 47–53 | `Name = ''` for all of them (`InitElementDefs` never sets them) | Wiki of ZZT file-format table labels them "Board Edge", "Messenger", "Blink Ray (Horizontal/Vertical)", "Text (Blue)" … "Text (Brown)", "Text (Black)" | Wiki labels are descriptive only. The engine name is empty, which matters for ZZT-OOP (§17.2). |
| Text 52/53 naming | Constants `E_TEXT_YELLOW` / `E_TEXT_WHITE` | Wiki: "Text (Brown)" / "Text (Black)" | Same rendering (`$6F` white on brown, `$0F` white on black). Naming only. |
| Editor colour choice for special colours | The editor derives colours for `$FF`, `$FE` **and** `$FD` from `cursorColor`. Other values (incl. `$F9`) are used literally. | The Wiki file-format page says "the editor only lets you choose the colour if the default is 0xFF". | The source wins: `$FE` elements (Door, Passage) also take their background from `cursorColor`. |
| Water default colour | `$F9` | Wiki Water: "blinking blue on light gray (0xF9)". DEMO.ZZT uses `$9F`. | Agree. Blink confirmed (§14.2). |
| All default Cycle / Color values | §3–4 | Wiki file-format table | All agree (re-checked during fact-check). |
| Sharks on default water | `AddStat` / `MoveStat` give a `$07` shark on `$F9` water the colour `$77` (bit 7 dropped): solid grey block regardless of blink | Wiki Water: solid blocks "unless blinking is turned off" | Source wins: the blink caveat does not follow from the code. The block look is unconditional in ZZT 3.2. |
| Black keys | `Keys[0]` aliases the high byte of `World.Info.Gems` (derived from `TWorldInfo` layout) | Wiki Key: black keys add 256 gems, fail at ≥ 256 gems, garbled name | Agree. |

**UNVERIFIED items** (do not rely on them without testing in real ZZT 3.2):
1. Behaviour of element IDs > 53 in a file (§10 item 7).
2. Transporter with stat Cycle 0 (division by zero), or with StepX/StepY outside −1..1 (§11.2).
3. Exact on-screen result of stat-dependent elements without a stat (§19).
4. Keys or doors whose colour index is 0 (§17.1): the key behaviour (+256 gems) is now confirmed by the Wiki of ZZT; the exact garbled colour name and the black-door behaviour remain unverified.
5. Hardware blink rate, VGA cell width in 350-line mode, and whether the `$3D9` border write has any effect on EGA/VGA (§14.2, §14.5).
6. That Monitor (3) never appears in files ZZT writes (§8). This is derived from the code path, not tested.

---

## 21. Implementation checklist for the editor renderer

1. Keep an element table exactly as in §3–6 (IDs 0–53). Expose **editor-mode** defs (Invisible = ░) and **game-mode** defs (Invisible = space) separately.
2. Draw with the algorithm in §10. Empty is always `$0F` space. Text glyph = colour byte. Text attribute is from §16.
3. Implement the DrawProcs in §11 with a `tick` parameter. Use tick 0 for a static view that matches the built-in editor (↑, │, \, first transporter frame, │ star), and optionally animate 1..420. **Never let a preview change stored data**: Star colour cycling, Player colour, Scroll colour.
4. Redraw the 4 neighbours of any changed tile, for Line joins.
5. Show bit 7 as blink by default, with background limited to 0–7 (§14).
6. Offer an optional darkness preview using §15. Turn it off for editing, as ZZT does.
7. On placement, write the colours and stat fields of §13.2 (or let the user override them, but keep ZZT's encodings: sliders 0–8, bit 7 of P2 = stars, StepX/StepY ∈ {−1, 0, 1}).
8. Never write stat-required elements without a stat, IDs > 53, or Transporter Cycle 0. Warn about keys and doors with colour index 0.
9. Write RLE runs with `Count` 1..255 only. A `Count` of 0 is read as 256 tiles (§9).

---

## Verification log

Adversarial fact-check of this document against the Reconstruction of ZZT source (local copy `reference\reconstruction-of-zzt\SRC`, commit `ef32f440c07e5abe52b924e1ea6b0417f8f1ac6c`), plus the Wiki of ZZT and Ralf Brown's Interrupt List where noted.

**Re-derived and confirmed unchanged:** every row of master tables A–D (§3–6): Character, Color, all six flags, Cycle, ScoreValue, Tick/Touch/Draw procedures, EditorCategory, EditorShortcut and all Name/CategoryName/Param*Name strings against `InitElementDefs`. Also confirmed: the default record (§1); colour constants (§2); editor placement and menu colour formulas and the derived table (§2.1–2.2); `InitElementsEditor`/`InitElementsGame` and `InitEditorStatSettings` (P1 = 4, P2 = 4, P3 = 0, step (0,−1); Object P1 = 1; Bear P1 = 8); `BoardDrawTile` (§10); `LineChars`, `NeighborDeltaX/Y` and the line mask table (§11.1); every DrawProc formula and the transporter/star/conveyor/spinning-gun frame tables (§11.2–11.3); `CurrentTick` handling (`Random(100)`, wrap 420 → 1, editor fixed at 0); `StatTemplateDefault`, `AddStat`, `MoveStat`, `BoardPrepareTileForPlacement`, `DamageStat` (`$7F`), `DisplayMessage`; the placement table §13.2; prompt order and encodings (§13.3); `BoardCreate` (player at (30,12), border Normal `$0E`); `VideoWriteTextBW80` mapping; torch constants, ellipse and the 107-cell count; text attributes; `ColorNames`; the OOP kind-word table; `GetColorForTileMatch`; the `Stats[-1]` byte layout of §19 (TStat = 33 bytes; values X = 0, Y = 1, StepX = StepY = Cycle = 256, P1 = 0, P2 = 1, P3 = 0); and the Wiki file-format element table (all Cycle/colour values match).

**Corrections and additions:**

| # | Section | Was | Now | Source |
|---|---|---|---|---|
| 1 | §4 notes | "`ScoreValue` is added only when an energized player touches the element, or the element touches an energized player (`BoardAttack`)" | ScoreValue is also added by `ElementBulletTick` whenever a bullet hits a target it may attack, with no energizer needed (shooting creatures scores). The energized-target case reads the attacker slot after the attacker stat was removed (derived). | ELEMENTS.PAS `ElementBulletTick`; GAME.PAS `BoardAttack` |
| 2 | §4 notes | Breakable destroyed via "`BoardShoot`, `ElementStarTick`" | Also `ElementBulletTick`, `ElementBearTick` and bomb explosions | ELEMENTS.PAS `ElementBulletTick`, `ElementBearTick`, `DrawPlayerSurroundings` |
| 3 | §11.2 Star | "Any starting colour ≥ `$0F` … becomes `$09` on its first draw"; star "cycles through `$09..$0F`" | `$0F..$FE` → `$09`; `$FF` wraps to `$00` (byte overflow) and counts up; `$00..$08` pass through dark colours first | ELEMENTS.PAS `ElementStarDraw` (`Color := Color + 1` on a byte) |
| 4 | §12 Scroll | Formula only | Added the same byte-wrap caveat | ELEMENTS.PAS `ElementScrollTick` |
| 5 | §12 Bomb explosion | "Empty and Breakable tiles become Breakable … Phase 2 turns those Breakables back into Empty" | Phase 1 also sends `BOMBED` to Scroll/Object stats and damages Destructible elements and Stars (hurts the player). Phase 2 clears **every** Breakable in the ellipse, so it destroys existing breakable walls. | ELEMENTS.PAS `DrawPlayerSurroundings`, `ElementBombTick` |
| 6 | §13.2 | "Cycle is always the def Cycle" | True only for menu placement. Copied-slot placement keeps the copied stat's Cycle and all of its fields. | EDITOR.PAS `EditorPlaceTile`; GAME.PAS `AddStat` |
| 7 | §13.3 | Default slider value "is shown as '5'" | The ▼ marker sits over the `:` (5th position, key `'5'`); no digit is displayed | GAME.PAS `SidebarPromptSlider` |
| 8 | §14.5 | INT 10h AX=1201h BL=30h: "On EGA this gives … 640×350" | The call is a VGA-only BIOS function. On EGA, 640×350 8×14 is the adapter default with an Enhanced Color Display (from Wikipedia, not from the call). | Ralf Brown's Interrupt List (rb-0167) title "(VGA)"; VIDEO.PAS `VideoInstall` |
| 9 | §14.5 | `$3D9` write "sets the overscan/border colour to 1 (blue)" | `$3D9` is the CGA colour-select register. The effect on EGA/VGA is **UNVERIFIED**. Also added that `TextBackground(Blue)` + `ClrScr` clears the screen to a blue background. | VIDEO.PAS `VideoInstall`, `VideoSetBorderColor` |
| 10 | §17.1 Keys/doors | Colour index 0: "result is UNVERIFIED/undefined" | `Keys[0]` aliases the high byte of `World.Info.Gems` (derived from the record layout; no range checks). Black keys add 256 gems and fail at ≥ 256 gems, which the Wiki of ZZT confirms. The black-door behaviour (opens at ≥ 256 gems, then drops 256) is derived and **UNVERIFIED**. Added the exact messages. | GAMEVARS.PAS `TWorldInfo`; ELEMENTS.PAS `ElementKeyTouch`, `ElementDoorTouch`; https://wiki.zzt.org/wiki/Key |
| 11 | §17.3 | Never-matching fixed-colour list omitted **Player** | Player (`$1F` < `$F0`) added; the list is now all 17 fixed-colour elements | OOP.PAS `GetColorForTileMatch`; ELEMENTS.PAS `InitElementDefs` |
| 12 | §17.3 | "Door and Passage match on their background colour + 8" | They match on bits 4–7 **including blink** + 8; blinking doors (16..23) never match | OOP.PAS `GetColorForTileMatch` |
| 13 | §17.3 | `OopPlaceTile` partly described | Added: no-op on the Player tile; same element → colour only; `BoardDamageTile` then stat/plain placement; byte wrap of the `$FE` formula; `#put` cannot reach row 25 and pushes first; `#die`'s replacement tile is Empty `$0F` but ends up `$70` | OOP.PAS `OopPlaceTile`, `OopExecute` (`PUT`, `DIE`) |
| 14 | §14.2 / §20 | Quoted the wiki's "solid blocks unless blinking is turned off" as confirmation | A shark on default water is `$77` (bit 7 dropped), so it is solid regardless of blink. Recorded as a wiki/source disagreement. | GAME.PAS `AddStat`, `MoveStat`; https://wiki.zzt.org/wiki/Water |
| 15 | §9 | "`Count` is 1..255 (`BoardClose`/`BoardOpen`)" | `BoardClose` writes 1..255. `BoardOpen` reads `Count = 0` as 256 (derived, byte wrap). Edge ring is kept from `BoardCreate`. Added checklist item 9. | GAME.PAS `BoardClose`, `BoardOpen`, `BoardCreate` |
| 16 | §6.1 | Header position unspecified | Header at column 65; menu starts at row 3 | EDITOR.PAS `EditorLoop` (`KEY_F1..F3`) |
| 17 | §0 | Sources fetched from GitHub only | Noted the local copy and commit used for verification | — |
| 18 | §14.2 | Blink placeholder "about 2 toggles per second" | Use Zeta's 0.534 s full cycle, matching 05 (cross-document contradiction found during the index review, 2026-12-04). Hardware rate still **UNVERIFIED**. | 05-ecosystem-and-playtest.md B.4.1 (ZETA:web/res/README.md) |
| 19 | §17.1 | Garbled black-key colour name: no detail | Derived `ColorNames[0]` from the preceding typed constant `ProgressAnimStrings` (length byte `'.'` = 46; text starts `.-`#5`....\`); the message is truncated to 58 characters. Layout assumption flagged **UNVERIFIED**. | GAME.PAS interface `const` block (`ProgressAnimColors`, `ProgressAnimStrings`, `ColorNames`); ELEMENTS.PAS `ElementKeyTouch` |
